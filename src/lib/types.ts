export type Template = 'shy-girl' | 'mean-girl' | 'giselle-boutique' | string;

export interface PronunciationRule {
  id: string;
  phrase: string;
  pronunciation: string;
}

export interface PersonaColorTheme {
  nameColor: string;
  textColor: string;
  bubbleColor: string;
  bubbleOpacity: number;
}

export interface WallpaperEffects {
  blur: number;
  tint: number;
  vignette: number;
  color: number;
}

export type InitiativeMode = 'automatic' | 'library';

export interface AutopromptVariation {
  id: string;
  name?: string;
  text: string;
  isActive: boolean;
}

export interface PersonaPreset {
  id: string;
  name: string;
  tagline: string;
  avatar: string;
  systemPrompt: string;
  systemPrompts?: string[];
  selectedSystemPromptIndex?: number;
  voice: string;
  model: string;
  thinkingLevel: string;
  isBuiltIn?: boolean;
  userBackstory?: string;
  isOpeningMessageEnabled?: boolean;
  openingMessage?: string;
  pronunciations?: PronunciationRule[];
  colors?: PersonaColorTheme;
  wallpaper?: string;
  wallpaperEffects?: WallpaperEffects;
  isInitiativeEnabled?: boolean;
  isCountdownVoicesEnabled?: boolean;
  initiativeMode?: InitiativeMode;
  initiativeDelaySeconds?: number;
  initiativeVariations?: AutopromptVariation[];
  isAvatarContextEnabled?: boolean;
  isProactiveVideoEnabled?: boolean;
}

export interface Tool {
  name: string;
  description: string;
  parameters?: any;
  isEnabled: boolean;
}

export interface TurnVariant {
  text: string;
  thinkingText?: string;
  thinkingModel?: string;
  thinkingLevel?: string;
  audioData?: string[];
}

export interface SnapbackFxMeta {
  id: string;
  start: number;
  end: number;
  triggeredAt: number;
}

export interface LoopGuardPurgeMeta {
  id: string;
  removedText: string;
  replyCount: number;
  personaName: string;
  targetTurnIds: string[];
  triggeredAt: number;
}

export interface ConversationTurn {
  id: string;
  timestamp: Date;
  role: 'user' | 'agent' | 'system';
  personaId?: string;
  name?: string;
  avatar?: string;
  text: string;
  thinkingText?: string;
  thinkingModel?: string;
  thinkingLevel?: string;
  isFinal: boolean;
  images?: string[];
  video?: string;
  audioData?: string[];
  variants?: TurnVariant[];
  currentVariantIndex?: number;
  snapbackFx?: SnapbackFxMeta;
  loopGuardPurge?: LoopGuardPurgeMeta;
}

export type ReplyBlacklistRecoveryMode = 'regenerate' | 'snapback';

export interface ReplyBlacklistConfig {
  phrases: string[];
  consecutiveThreshold: number;
  recoveryMode: ReplyBlacklistRecoveryMode;
  snapbackText: string;
  snapbackVariants: string[];
  snapbackAutoContinue: boolean;
  snapbackSoundEnabled: boolean;
  snapbackDeleteOrphaned: boolean;
}

export interface StoryMemoryState {
  isEnabled?: boolean;
  summary: string;
  summarizedUpToTurnId: string | null;
  summarizedTurnCount: number;
  updatedAt: string | null;
  isLockedByUser?: boolean;
}

export interface PersonaStabilityConfig {
  autoRollingRefresh: boolean;
  rollingRefreshThreshold: number;
  autoReanchorTurnInterval: number;
  verbatimTurnWindow: number;
  antiRepetitionEnabled: boolean;
  loopGuardReplyCount: number;
  loopGuardMinChars: number;
  loopGuardSoundEnabled: boolean;
}

export interface LiveTokenMetrics {
  promptTokenCount: number;
  responseTokenCount: number;
  thoughtsTokenCount: number;
  totalTokenCount: number;
  updatedAt: number;
}
