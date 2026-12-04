import { ConversationTurn, PersonaStabilityConfig, StoryMemoryState } from './types';

export const LIVE_MODEL_CONTEXT_LIMIT = 128_000;
export const LEGACY_MAX_CONTEXT_LIMIT = 131_072;

export const MIN_LOOP_GUARD_REPLY_COUNT = 3;
export const MAX_LOOP_GUARD_REPLY_COUNT = 6;
export const MIN_LOOP_GUARD_CHARS = 5;
export const MAX_LOOP_GUARD_CHARS = 40;

export const DEFAULT_STABILITY_CONFIG: PersonaStabilityConfig = {
  autoRollingRefresh: true,
  rollingRefreshThreshold: 58_000,
  autoReanchorTurnInterval: 14,
  verbatimTurnWindow: 14,
  antiRepetitionEnabled: true,
  loopGuardReplyCount: 3,
  loopGuardMinChars: 35,
  loopGuardSoundEnabled: true,
};

export const EMPTY_STORY_MEMORY: StoryMemoryState = {
  isEnabled: true,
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
    loopGuardReplyCount: clampNumber(
      Number(raw.loopGuardReplyCount),
      MIN_LOOP_GUARD_REPLY_COUNT,
      MAX_LOOP_GUARD_REPLY_COUNT,
      DEFAULT_STABILITY_CONFIG.loopGuardReplyCount
    ),
    loopGuardMinChars: clampNumber(
      Number(raw.loopGuardMinChars),
      MIN_LOOP_GUARD_CHARS,
      MAX_LOOP_GUARD_CHARS,
      DEFAULT_STABILITY_CONFIG.loopGuardMinChars
    ),
    loopGuardSoundEnabled:
      typeof raw.loopGuardSoundEnabled === 'boolean'
        ? raw.loopGuardSoundEnabled
        : DEFAULT_STABILITY_CONFIG.loopGuardSoundEnabled,
  };
}

export function normalizeStoryMemory(raw: any): StoryMemoryState {
  if (!raw || typeof raw !== 'object') {
    return { ...EMPTY_STORY_MEMORY };
  }
  return {
    isEnabled: typeof raw.isEnabled === 'boolean' ? raw.isEnabled : true,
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

function getCommonSubstringsOfLength(lowers: string[], len: number): string[] {
  if (len <= 0 || lowers.length === 0) return [];

  // Use shortest reply as anchor to minimize candidate set
  let shortest = lowers[0];
  for (let i = 1; i < lowers.length; i++) {
    if (lowers[i].length < shortest.length) {
      shortest = lowers[i];
    }
  }
  if (shortest.length < len) return [];

  let candidates = new Set<string>();
  for (let i = 0; i <= shortest.length - len; i++) {
    candidates.add(shortest.slice(i, i + len));
  }

  for (let sIdx = 0; sIdx < lowers.length; sIdx++) {
    const str = lowers[sIdx];
    if (str === shortest) continue;
    const nextCandidates = new Set<string>();
    for (let i = 0; i <= str.length - len; i++) {
      const sub = str.slice(i, i + len);
      if (candidates.has(sub)) {
        nextCandidates.add(sub);
      }
    }
    candidates = nextCandidates;
    if (candidates.size === 0) return [];
  }

  return Array.from(candidates);
}

function findLongestConsecutiveLoop(lowers: string[], minChars: number): string | null {
  if (lowers.length < 2) return null;
  let minLen = Infinity;
  for (const s of lowers) {
    if (s.length < minLen) minLen = s.length;
  }
  if (!Number.isFinite(minLen) || minLen < minChars) return null;

  let lo = minChars;
  let hi = minLen;
  let bestLen = 0;
  let bestMatches: string[] = [];

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const matches = getCommonSubstringsOfLength(lowers, mid);
    if (matches.length > 0) {
      bestLen = mid;
      bestMatches = matches;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (bestLen < minChars || bestMatches.length === 0) return null;

  const pickBestTrimmed = (candidates: string[]): string | null => {
    let chosen: string | null = null;
    for (const raw of candidates) {
      const trimmed = raw.trim();
      if (trimmed.length >= minChars) {
        if (!chosen || trimmed.length > chosen.length) {
          chosen = trimmed;
        }
      }
    }
    return chosen;
  };

  let resolved = pickBestTrimmed(bestMatches);
  if (resolved) return resolved;

  // Fallback in rare boundary-whitespace tie where maxLen is M..M+2 with padding spaces
  for (let fallbackLen = bestLen - 1; fallbackLen >= minChars; fallbackLen--) {
    resolved = pickBestTrimmed(getCommonSubstringsOfLength(lowers, fallbackLen));
    if (resolved) return resolved;
  }

  return null;
}

function removeLoopSubstringFromText(text: string, loopLower: string): {
  cleanedText: string;
  removedOriginal: string | null;
} {
  if (!text || !loopLower) {
    return { cleanedText: text, removedOriginal: null };
  }

  const lower = text.toLowerCase();
  const loopLen = loopLower.length;
  let cursor = 0;
  let idx = lower.indexOf(loopLower, cursor);
  if (idx === -1) {
    return { cleanedText: text, removedOriginal: null };
  }

  const removedOriginal = text.slice(idx, idx + loopLen);
  const parts: string[] = [];
  let removedAtStart = idx === 0 || text.slice(0, idx).trim().length === 0;

  while (idx !== -1) {
    parts.push(text.slice(cursor, idx));
    cursor = idx + loopLen;
    idx = lower.indexOf(loopLower, cursor);
  }
  parts.push(text.slice(cursor));

  let result = parts.join(' ');

  // Clean up spacing and stray punctuation left by surgical removal
  result = result
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([,;:])\s*([,;:])+/g, '$1')
    .replace(/(^|\s)[,;:]+\s*/g, '$1')
    .trim();

  if (removedAtStart && result) {
    result = result.replace(/^([a-z])/, (c) => c.toUpperCase());
  }

  return {
    cleanedText: result,
    removedOriginal,
  };
}

export interface LoopGuardUpdate {
  turnId: string;
  cleanedText: string;
}

export interface LoopGuardResult {
  triggered: boolean;
  removedLoopText: string;
  replyCount: number;
  firstTurnId: string;
  updates: LoopGuardUpdate[];
}

/**
 * Checks whether the last N consecutive finalized agent replies share any consecutive
 * character run (case-insensitive) of length >= minChars. When triggered, removes the
 * longest shared run from replies #2..#N while keeping reply #1 untouched.
 */
export function detectAndRemoveConsecutiveLoop(
  allTurns: ConversationTurn[],
  targetTurnId: string,
  replyCount: number = DEFAULT_STABILITY_CONFIG.loopGuardReplyCount,
  minChars: number = DEFAULT_STABILITY_CONFIG.loopGuardMinChars
): LoopGuardResult | null {
  const safeCount = clampNumber(
    replyCount,
    MIN_LOOP_GUARD_REPLY_COUNT,
    MAX_LOOP_GUARD_REPLY_COUNT,
    DEFAULT_STABILITY_CONFIG.loopGuardReplyCount
  );
  const safeMinChars = clampNumber(
    minChars,
    MIN_LOOP_GUARD_CHARS,
    MAX_LOOP_GUARD_CHARS,
    DEFAULT_STABILITY_CONFIG.loopGuardMinChars
  );

  const finalizedAgentTurns = allTurns.filter(
    (t) =>
      t.role === 'agent' &&
      t.text.trim().length > 0 &&
      (t.id === targetTurnId || t.isFinal !== false)
  );
  const targetIdx = finalizedAgentTurns.findIndex((t) => t.id === targetTurnId);
  if (targetIdx < safeCount - 1) return null;

  const streak = finalizedAgentTurns.slice(targetIdx - (safeCount - 1), targetIdx + 1);
  const lowers = streak.map((t) => t.text.toLowerCase());
  const matchedLower = findLongestConsecutiveLoop(lowers, safeMinChars);
  if (!matchedLower) return null;

  const updates: LoopGuardUpdate[] = [];
  let displayRemovedText = matchedLower;

  // Keep streak[0] intact; remove the detected loop from replies #2..#N
  for (let i = 1; i < streak.length; i++) {
    const turn = streak[i];
    const { cleanedText, removedOriginal } = removeLoopSubstringFromText(turn.text, matchedLower);
    if (removedOriginal !== null) {
      if (i === streak.length - 1 && removedOriginal.trim()) {
        displayRemovedText = removedOriginal.trim();
      }
      updates.push({
        turnId: turn.id,
        cleanedText,
      });
    }
  }

  if (updates.length === 0) return null;

  return {
    triggered: true,
    removedLoopText: displayRemovedText,
    replyCount: safeCount,
    firstTurnId: streak[0].id,
    updates,
  };
}
