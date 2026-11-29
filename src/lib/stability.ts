import { ConversationTurn, PersonaStabilityConfig, StoryMemoryState } from './types';

export const LIVE_MODEL_CONTEXT_LIMIT = 128_000;
export const LEGACY_MAX_CONTEXT_LIMIT = 131_072;

export const DEFAULT_STABILITY_CONFIG: PersonaStabilityConfig = {
  autoRollingRefresh: true,
  rollingRefreshThreshold: 58_000,
  autoReanchorTurnInterval: 14,
  verbatimTurnWindow: 14,
  antiRepetitionEnabled: true,
};

export const EMPTY_STORY_MEMORY: StoryMemoryState = {
  summary: '',
  summarizedUpToTurnId: null,
  summarizedTurnCount: 0,
  updatedAt: null,
  isLockedByUser: true,
};

export function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function normalizeStabilityConfig(raw: any): PersonaStabilityConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_STABILITY_CONFIG };
  }
  return {
    autoRollingRefresh:
      typeof raw.autoRollingRefresh === 'boolean'
        ? raw.autoRollingRefresh
        : DEFAULT_STABILITY_CONFIG.autoRollingRefresh,
    rollingRefreshThreshold: clampNumber(
      Number(raw.rollingRefreshThreshold),
      30_000,
      95_000,
      DEFAULT_STABILITY_CONFIG.rollingRefreshThreshold
    ),
    autoReanchorTurnInterval: clampNumber(
      Number(raw.autoReanchorTurnInterval),
      0,
      40,
      DEFAULT_STABILITY_CONFIG.autoReanchorTurnInterval
    ),
    verbatimTurnWindow: clampNumber(
      Number(raw.verbatimTurnWindow),
      6,
      30,
      DEFAULT_STABILITY_CONFIG.verbatimTurnWindow
    ),
    antiRepetitionEnabled:
      typeof raw.antiRepetitionEnabled === 'boolean'
        ? raw.antiRepetitionEnabled
        : DEFAULT_STABILITY_CONFIG.antiRepetitionEnabled,
  };
}

export function normalizeStoryMemory(raw: any): StoryMemoryState {
  if (!raw || typeof raw !== 'object') {
    return { ...EMPTY_STORY_MEMORY };
  }
  return {
    summary: typeof raw.summary === 'string' ? raw.summary : '',
    summarizedUpToTurnId:
      typeof raw.summarizedUpToTurnId === 'string' && raw.summarizedUpToTurnId.trim()
        ? raw.summarizedUpToTurnId.trim()
        : null,
    summarizedTurnCount:
      typeof raw.summarizedTurnCount === 'number' && Number.isFinite(raw.summarizedTurnCount)
        ? Math.max(0, Math.round(raw.summarizedTurnCount))
        : 0,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
    isLockedByUser:
      typeof raw.isLockedByUser === 'boolean' ? raw.isLockedByUser : true,
  };
}

/**
 * Partition finalized conversation turns into older turns suitable for Flash memory
 * compaction and recent turns kept verbatim inside the Live prompt window.
 */
export function partitionTurnsForContext(
  turns: ConversationTurn[],
  verbatimTurnWindow: number
): { agedTurns: ConversationTurn[]; recentTurns: ConversationTurn[] } {
  const safeWindow = clampNumber(verbatimTurnWindow, 6, 30, DEFAULT_STABILITY_CONFIG.verbatimTurnWindow);
  const conversational = turns.filter(
    (t) =>
      (t.role === 'user' || (t.role === 'agent' && (Boolean(t.text.trim()) || !t.isFinal)))
  );
  if (conversational.length <= safeWindow) {
    return { agedTurns: [], recentTurns: conversational };
  }
  const splitIndex = conversational.length - safeWindow;
  return {
    agedTurns: conversational.slice(0, splitIndex),
    recentTurns: conversational.slice(splitIndex),
  };
}

/**
 * Determine which aged turns have not yet been merged into StoryMemoryState.
 */
export function getUnsummarizedAgedTurns(
  agedTurns: ConversationTurn[],
  memory: StoryMemoryState
): ConversationTurn[] {
  if (agedTurns.length === 0) return [];
  if (!memory.summarizedUpToTurnId) return agedTurns;
  const idx = agedTurns.findIndex((t) => t.id === memory.summarizedUpToTurnId);
  if (idx === -1) {
    return agedTurns;
  }
  return agedTurns.slice(idx + 1);
}

interface ExtractedOpener {
  kind: 'tag' | 'phrase';
  key: string;
  label: string;
  stripEndIndex: number;
}

const LAUGH_TAG_STEMS = new Set([
  'laugh',
  'laughs',
  'laughter',
  'giggle',
  'giggles',
  'giggling',
  'chuckle',
  'chuckles',
  'snicker',
  'snickers',
  'cackle',
]);

function normalizeTagKey(rawTagInner: string): string {
  const cleaned = rawTagInner
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';
  if (LAUGH_TAG_STEMS.has(cleaned)) return 'tag:laughter';
  return `tag:${cleaned}`;
}

export function extractLeadingOpener(text: string): ExtractedOpener | null {
  const trimmedStart = text.trimStart();
  if (!trimmedStart) return null;
  const leadingWhitespaceLen = text.length - trimmedStart.length;

  // 1. Leading stage / audio expression tags: <laughter>, [giggle], (sighs), *chuckles*
  const tagMatch = /^(<[^>\n]{1,32}>|\[[^\]\n]{1,32}\]|\([^)\n]{1,32}\)|\*[^*\n]{1,32}\*)([\s,.:;!?-]*)/.exec(
    trimmedStart
  );
  if (tagMatch) {
    const fullTag = tagMatch[1];
    const inner = fullTag.slice(1, -1);
    const key = normalizeTagKey(inner);
    if (key) {
      return {
        kind: 'tag',
        key,
        label: fullTag,
        stripEndIndex: leadingWhitespaceLen + tagMatch[0].length,
      };
    }
  }

  // 2. Leading repeated phrase / stutter stem (first 2-3 words)
  const wordRegex = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;
  const words: Array<{ raw: string; end: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = wordRegex.exec(trimmedStart)) !== null && words.length < 4) {
    words.push({ raw: match[0], end: match.index + match[0].length });
  }

  if (words.length >= 2) {
    const stemWords = words.slice(0, Math.min(3, words.length));
    const normalizedStem = stemWords
      .map((w) => w.raw.toLowerCase())
      .join(' ')
      .trim();

    if (normalizedStem.length >= 6) {
      const lastWordEnd = stemWords[stemWords.length - 1].end;
      const tailSlice = trimmedStart.slice(lastWordEnd);
      const trailingPunctMatch = /^[\s,.:;!?…—-]*/.exec(tailSlice);
      const stripLen = lastWordEnd + (trailingPunctMatch ? trailingPunctMatch[0].length : 0);
      return {
        kind: 'phrase',
        key: `phrase:${normalizedStem}`,
        label: trimmedStart.slice(0, lastWordEnd),
        stripEndIndex: leadingWhitespaceLen + stripLen,
      };
    }
  }

  return null;
}

export function stripRepeatedOpenerFromText(text: string, stripEndIndex: number): string {
  const remainder = text.slice(stripEndIndex).trimStart();
  if (!remainder) {
    return text.trim();
  }
  // Uppercase first alphabetic character cleanly when a sentence boundary was stripped
  return remainder.replace(/^([a-z])/, (c) => c.toUpperCase());
}

export interface OpenerLoopResult {
  triggered: boolean;
  openerKey: string;
  openerLabel: string;
  cleanedText: string;
}

/**
 * Checks whether the latest finalized agent turn completes a 3-consecutive-reply
 * identical opener loop (e.g. 3x `<laughter>` or 3x identical opening stem).
 */
export function detectThreeTurnOpenerLoop(
  allTurns: ConversationTurn[],
  targetTurnId: string
): OpenerLoopResult | null {
  const finalizedAgentTurns = allTurns.filter(
    (t) => t.role === 'agent' && t.text.trim().length > 0 && (t.id === targetTurnId || t.isFinal !== false)
  );
  const idx = finalizedAgentTurns.findIndex((t) => t.id === targetTurnId);
  if (idx < 2) return null;

  const prev2 = finalizedAgentTurns[idx - 2];
  const prev1 = finalizedAgentTurns[idx - 1];
  const current = finalizedAgentTurns[idx];

  const o2 = extractLeadingOpener(prev2.text);
  const o1 = extractLeadingOpener(prev1.text);
  const o0 = extractLeadingOpener(current.text);

  if (!o2 || !o1 || !o0) return null;
  if (o2.kind !== o1.kind || o1.kind !== o0.kind) return null;
  if (o2.key !== o1.key || o1.key !== o0.key) return null;

  const cleanedText = stripRepeatedOpenerFromText(current.text, o0.stripEndIndex);
  return {
    triggered: true,
    openerKey: o0.key,
    openerLabel: o0.label,
    cleanedText: cleanedText || current.text.trim(),
  };
}
