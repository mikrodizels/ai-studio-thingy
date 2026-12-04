import { ReplyBlacklistConfig, ReplyBlacklistRecoveryMode } from './types';

/**
 * High-precision canned refusal phrases observed across the configured Gemini Live
 * and Preview models:
 * - gemini-2.5-flash-native-audio-preview-09-2025
 * - gemini-3.1-flash-live-preview
 * - gemini-3.8-live
 * - gemini-3.8-live-extended-thinking
 */
export const DEFAULT_REPLY_BLACKLIST_PHRASES: string[] = [
  "I'm just a language model and can't help with that",
  "I'm just a language model",
  "I'm not able to help with that, as I'm only a language model",
  "I'm a language model and can't help with that",
  "I am a language model and cannot",
  "As a large language model",
  "As an AI language model",
  "I cannot fulfill this request",
  "I can't fulfill that request",
  "that request may go against my guidelines",
  "against my safety guidelines",
  "I'm sorry, it appears I can't help with this particular request",
  "I cannot assist with that",
  "I'm unable to help with that",
];

export const DEFAULT_SNAPBACK_TEXT = 'ugh... like';
export const MAX_SNAPBACK_VARIANTS = 5;
export const DEFAULT_REPLY_BLACKLIST_THRESHOLD = 1;
export const MIN_REPLY_BLACKLIST_THRESHOLD = 1;
export const MAX_REPLY_BLACKLIST_THRESHOLD = 10;

export const DEFAULT_REPLY_BLACKLIST_CONFIG: ReplyBlacklistConfig = {
  phrases: [...DEFAULT_REPLY_BLACKLIST_PHRASES],
  consecutiveThreshold: DEFAULT_REPLY_BLACKLIST_THRESHOLD,
  recoveryMode: 'snapback',
  snapbackText: DEFAULT_SNAPBACK_TEXT,
  snapbackVariants: [DEFAULT_SNAPBACK_TEXT],
  snapbackAutoContinue: true,
  snapbackSoundEnabled: true,
  snapbackDeleteOrphaned: true,
};

export function clampReplyBlacklistThreshold(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_REPLY_BLACKLIST_THRESHOLD;
  }
  return Math.min(MAX_REPLY_BLACKLIST_THRESHOLD, Math.max(MIN_REPLY_BLACKLIST_THRESHOLD, Math.round(value)));
}

export function normalizeReplyBlacklistPhrases(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [...DEFAULT_REPLY_BLACKLIST_PHRASES];
  }
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const key = normalizeForMatch(trimmed).text;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
  }
  return cleaned;
}

export function normalizeSnapbackVariants(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const trimmed = entry.trim();
    if (!trimmed) continue;
    const key = normalizeForMatch(trimmed).text || trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
    if (cleaned.length >= MAX_SNAPBACK_VARIANTS) break;
  }
  return cleaned;
}

export function normalizeReplyBlacklistConfig(raw: unknown): ReplyBlacklistConfig {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_REPLY_BLACKLIST_CONFIG,
      phrases: [...DEFAULT_REPLY_BLACKLIST_PHRASES],
      snapbackVariants: [DEFAULT_SNAPBACK_TEXT],
    };
  }
  const candidate = raw as Partial<ReplyBlacklistConfig>;
  const recoveryMode: ReplyBlacklistRecoveryMode =
    candidate.recoveryMode === 'regenerate' ? 'regenerate' : 'snapback';

  const legacyText =
    typeof candidate.snapbackText === 'string' && candidate.snapbackText.trim()
      ? candidate.snapbackText.trim()
      : DEFAULT_SNAPBACK_TEXT;

  const parsedVariants = Array.isArray(candidate.snapbackVariants)
    ? normalizeSnapbackVariants(candidate.snapbackVariants)
    : [];
  const snapbackVariants = parsedVariants.length > 0 ? parsedVariants : [legacyText];

  return {
    phrases:
      candidate.phrases !== undefined
        ? normalizeReplyBlacklistPhrases(candidate.phrases)
        : [...DEFAULT_REPLY_BLACKLIST_PHRASES],
    consecutiveThreshold: clampReplyBlacklistThreshold(candidate.consecutiveThreshold),
    recoveryMode,
    snapbackText: snapbackVariants[0] || DEFAULT_SNAPBACK_TEXT,
    snapbackVariants,
    snapbackAutoContinue:
      candidate.snapbackAutoContinue !== undefined
        ? Boolean(candidate.snapbackAutoContinue)
        : DEFAULT_REPLY_BLACKLIST_CONFIG.snapbackAutoContinue,
    snapbackSoundEnabled:
      candidate.snapbackSoundEnabled !== undefined
        ? Boolean(candidate.snapbackSoundEnabled)
        : DEFAULT_REPLY_BLACKLIST_CONFIG.snapbackSoundEnabled,
    snapbackDeleteOrphaned:
      candidate.snapbackDeleteOrphaned !== undefined
        ? Boolean(candidate.snapbackDeleteOrphaned)
        : DEFAULT_REPLY_BLACKLIST_CONFIG.snapbackDeleteOrphaned,
  };
}

export function pickSnapbackReplacementText(config?: Partial<ReplyBlacklistConfig> | null): string {
  const variants = normalizeSnapbackVariants(config?.snapbackVariants);
  if (variants.length > 1) {
    return variants[Math.floor(Math.random() * variants.length)];
  }
  if (variants.length === 1) {
    return variants[0];
  }
  const fallback = typeof config?.snapbackText === 'string' ? config.snapbackText.trim() : '';
  return fallback || DEFAULT_SNAPBACK_TEXT;
}

function normalizeCharForMatch(ch: string): string {
  if (ch === '\u2019' || ch === '\u2018' || ch === '`') return "'";
  if (ch === '\u201c' || ch === '\u201d') return '"';
  return ch.toLowerCase();
}

/**
 * Normalizes smart quotes/apostrophes, case, and repeated whitespace while retaining
 * a parallel index map back to exact positions in the source string.
 */
function normalizeForMatch(input: string): { text: string; indexMap: number[] } {
  let out = '';
  const indexMap: number[] = [];
  let prevWasSpace = false;

  for (let i = 0; i < input.length; i++) {
    const rawCh = input[i];
    if (/\s/.test(rawCh)) {
      if (out.length > 0 && !prevWasSpace) {
        out += ' ';
        indexMap.push(i);
        prevWasSpace = true;
      }
      continue;
    }
    prevWasSpace = false;
    out += normalizeCharForMatch(rawCh);
    indexMap.push(i);
  }

  if (out.endsWith(' ')) {
    out = out.slice(0, -1);
    indexMap.pop();
  }

  return { text: out, indexMap };
}

export interface ReplyBlacklistMatch {
  matchedPhrase: string;
  matchIndex: number;
}

/**
 * Finds the earliest occurrence of any blacklisted phrase inside `text`, matching reliably even when
 * glued directly onto the end of a partial word (e.g. `...your teenyI'm just a language model...`).
 */
export function findReplyBlacklistMatch(text: string, phrases: string[]): ReplyBlacklistMatch | null {
  if (!text || !Array.isArray(phrases) || phrases.length === 0) return null;

  const normalizedSource = normalizeForMatch(text);
  if (!normalizedSource.text) return null;

  let earliest: ReplyBlacklistMatch | null = null;

  for (const phrase of phrases) {
    const cleanPhrase = phrase.trim();
    if (!cleanPhrase) continue;
    const normPhrase = normalizeForMatch(cleanPhrase).text;
    if (!normPhrase) continue;

    const idx = normalizedSource.text.indexOf(normPhrase);
    if (idx !== -1) {
      const originalIndex = normalizedSource.indexMap[idx] ?? 0;
      if (!earliest || originalIndex < earliest.matchIndex) {
        earliest = {
          matchedPhrase: cleanPhrase,
          matchIndex: originalIndex,
        };
      }
    }
  }

  return earliest;
}

/**
 * Rewinds `text` from `matchIndex` back to the end of the preceding completed sentence
 * (ignoring decimal numbers like 3.8 and angle-bracket expression tags like <laughter>).
 * Returns empty string if no completed sentence exists before the refusal.
 */
export function trimTextBeforeCompletedSentence(text: string, matchIndex: number): string {
  const prefix = text.slice(0, Math.max(0, matchIndex));
  if (!prefix.trim()) return '';

  let inAngleTag = false;
  let lastSentenceEnd = 0;

  for (let i = 0; i < prefix.length; i++) {
    const ch = prefix[i];
    if (ch === '<') {
      inAngleTag = true;
      continue;
    }
    if (ch === '>') {
      inAngleTag = false;
      continue;
    }
    if (inAngleTag) continue;

    if (ch === '.' || ch === '!' || ch === '?') {
      // Skip decimal numbers such as 3.8 or 4.5
      if (ch === '.' && i > 0 && i + 1 < prefix.length && /\d/.test(prefix[i - 1]) && /\d/.test(prefix[i + 1])) {
        continue;
      }

      // Consume consecutive terminal marks (e.g., "...", "?!", "!!")
      let endIdx = i + 1;
      while (
        endIdx < prefix.length &&
        (prefix[endIdx] === '.' || prefix[endIdx] === '!' || prefix[endIdx] === '?')
      ) {
        endIdx++;
      }

      // Consume any immediately closing quotes or parentheses attached to the sentence end
      while (
        endIdx < prefix.length &&
        (prefix[endIdx] === '"' ||
          prefix[endIdx] === "'" ||
          prefix[endIdx] === '\u201d' ||
          prefix[endIdx] === '\u2019' ||
          prefix[endIdx] === ')' ||
          prefix[endIdx] === ']')
      ) {
        endIdx++;
      }

      lastSentenceEnd = endIdx;
      i = endIdx - 1;
    }
  }

  if (lastSentenceEnd <= 0) {
    return '';
  }

  return prefix.slice(0, lastSentenceEnd).trimEnd();
}

export function applySnapbackToText(cleanPrefix: string, snapbackText: string): string {
  const cleanSnap = (snapbackText || DEFAULT_SNAPBACK_TEXT).trim();
  const cleanPre = cleanPrefix.trim();
  if (!cleanPre) return cleanSnap;
  if (!cleanSnap) return cleanPre;
  return `${cleanPre} ${cleanSnap}`;
}
