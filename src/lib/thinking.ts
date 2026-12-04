export const DEFAULT_LIVE_MODEL = 'gemini-3.1-flash-live-preview';

export const LIVE_MODELS = [
  { id: 'gemini-2.5-flash-native-audio-preview-09-2025', label: 'gemini-2.5-flash-native-audio-preview-09-2025' },
  { id: 'gemini-3.1-flash-live-preview', label: 'gemini-3.1-flash-live-preview' },
  { id: 'gemini-3.8-live', label: 'gemini-3.8-live' },
  { id: 'gemini-3.8-live-extended-thinking', label: 'gemini-3.8-live-extended-thinking' },
  { id: 'gemini-4-live', label: 'gemini-4-live' },
];

export function normalizeLiveModelId(modelId?: string): string {
  if (!modelId || modelId === 'gemini-3.1-pro-preview') {
    return DEFAULT_LIVE_MODEL;
  }
  return modelId;
}

export interface ThinkingOption {
  value: string;
  label: string;
}

const GEMINI_25_BUDGET_MAP: Record<string, number> = {
  none: 0,
  dynamic: -1,
  low: 1024,
  medium: 8192,
  high: 24576,
};

export function isModelWithoutThinking(modelId: string): boolean {
  return modelId === 'gemini-3.8-live';
}

export function isGemini25LiveModel(modelId: string): boolean {
  return modelId.startsWith('gemini-2.5');
}

export function isGemini31FlashLiveModel(modelId?: string): boolean {
  return normalizeLiveModelId(modelId) === 'gemini-3.1-flash-live-preview';
}

export function isGemini4LiveModel(modelId?: string): boolean {
  return modelId === 'gemini-4-live';
}

export function usesTurnBufferedLiveAudio(modelId?: string): boolean {
  return modelId === 'gemini-3.8-live' || modelId === 'gemini-3.8-live-extended-thinking';
}

export function getThinkingOptionsForModel(modelId: string): ThinkingOption[] {
  if (isModelWithoutThinking(modelId)) {
    return [{ value: 'none', label: 'No Thinking' }];
  }

  if (isGemini4LiveModel(modelId)) {
    return [
      { value: 'none', label: 'None' },
      { value: 'minimal', label: 'Minimal' },
      { value: 'low', label: 'Low' },
      { value: 'medium', label: 'Medium' },
      { value: 'high', label: 'High' },
    ];
  }

  if (isGemini31FlashLiveModel(modelId)) {
    return [
      { value: 'minimal', label: 'Minimal' },
      { value: 'low', label: 'Low' },
      { value: 'medium', label: 'Medium' },
      { value: 'high', label: 'High' },
    ];
  }

  if (modelId === 'gemini-3.8-live-extended-thinking') {
    return [
      { value: 'low', label: 'Low' },
      { value: 'medium', label: 'Medium' },
      { value: 'high', label: 'High' },
    ];
  }

  if (isGemini25LiveModel(modelId)) {
    return [
      { value: 'none', label: 'No Thinking' },
      { value: 'dynamic', label: 'Dynamic' },
      { value: 'low', label: 'Low (1024)' },
      { value: 'medium', label: 'Medium (8192)' },
      { value: 'high', label: 'High (24576)' },
    ];
  }

  return [
    { value: 'none', label: 'No Thinking' },
    { value: 'low', label: 'Low' },
    { value: 'medium', label: 'Medium' },
    { value: 'high', label: 'High' },
  ];
}

export function normalizeThinkingLevelForModel(modelId: string, thinkingLevel?: string): string {
  const level = (thinkingLevel || 'none').toLowerCase();

  if (isModelWithoutThinking(modelId)) {
    return 'none';
  }

  if (isGemini4LiveModel(modelId)) {
    if (
      level === 'none' ||
      level === 'minimal' ||
      level === 'low' ||
      level === 'medium' ||
      level === 'high'
    ) {
      return level;
    }
    if (level === 'dynamic') {
      return 'medium';
    }
    return 'minimal';
  }

  if (isGemini31FlashLiveModel(modelId)) {
    if (level === 'minimal' || level === 'low' || level === 'medium' || level === 'high') {
      return level;
    }
    if (level === 'dynamic') {
      return 'medium';
    }
    return 'minimal';
  }

  if (modelId === 'gemini-3.8-live-extended-thinking') {
    if (level === 'low' || level === 'medium' || level === 'high') {
      return level;
    }
    if (level === 'dynamic') {
      return 'medium';
    }
    return 'low';
  }

  if (isGemini25LiveModel(modelId)) {
    if (level in GEMINI_25_BUDGET_MAP) {
      return level;
    }
    return 'none';
  }

  if (level === 'none' || level === 'low' || level === 'medium' || level === 'high') {
    return level;
  }
  if (level === 'dynamic') {
    return 'medium';
  }
  return 'none';
}

export function buildThinkingConfig(modelId: string, thinkingLevel?: string): Record<string, any> | undefined {
  const normalized = normalizeThinkingLevelForModel(modelId, thinkingLevel);

  if (isModelWithoutThinking(modelId)) {
    return undefined;
  }

  if (isGemini25LiveModel(modelId)) {
    const budget = GEMINI_25_BUDGET_MAP[normalized] ?? 0;
    return budget === 0
      ? { thinkingBudget: 0, includeThoughts: false }
      : { thinkingBudget: budget, includeThoughts: true };
  }

  if (isGemini4LiveModel(modelId)) {
    if (normalized === 'none') {
      return undefined;
    }
    return {
      thinkingLevel: normalized.toUpperCase(),
      includeThoughts: true,
    };
  }

  if (isGemini31FlashLiveModel(modelId)) {
    return {
      thinkingLevel: normalized.toUpperCase(),
      includeThoughts: true,
    };
  }

  if (modelId === 'gemini-3.8-live-extended-thinking') {
    return {
      thinkingLevel: normalized.toUpperCase(),
      includeThoughts: true,
    };
  }

  if (normalized === 'none') {
    return undefined;
  }

  return {
    thinkingLevel: normalized.toUpperCase(),
    includeThoughts: true,
  };
}

export function formatThinkingMeta(modelId?: string, thinkingLevel?: string): string | null {
  if (!modelId) return null;

  const versionMatch = modelId.match(/gemini-(\d+(?:\.\d+)?)/i);
  const modelLabel = versionMatch ? versionMatch[1] : modelId;

  const normalizedLevel = thinkingLevel
    ? normalizeThinkingLevelForModel(modelId, thinkingLevel)
    : '';

  if (!normalizedLevel || normalizedLevel === 'none') {
    return modelLabel;
  }

  const levelLabel = normalizedLevel.charAt(0).toUpperCase() + normalizedLevel.slice(1);
  return `${modelLabel} ${levelLabel}`;
}
