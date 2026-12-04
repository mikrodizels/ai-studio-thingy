import { create } from 'zustand';
import {
  Template,
  Tool,
  ConversationTurn,
  PronunciationRule,
  AutopromptVariation,
  InitiativeMode,
  ReplyBlacklistConfig,
  PersonaColorTheme,
  StoryMemoryState,
  PersonaStabilityConfig,
  LiveTokenMetrics,
} from './types';
import {
  getPersonaName,
  getPersonaById,
  getInitialActivePersona,
  ACTIVE_PERSONA_STORAGE_KEY,
  DEFAULT_SKIP_CONTINUATION_PROMPT,
  getGlobalSkipPrompt,
  saveGlobalSkipPrompt,
  clampInitiativeDelay,
  normalizeInitiativeVariations,
  normalizeInitiativeMode,
} from './presets';
import { normalizeThinkingLevelForModel } from './thinking';
import appDefaults from '../data/appDefaults.json';
import { DEFAULT_REPLY_BLACKLIST_CONFIG, normalizeReplyBlacklistConfig } from './replyBlacklist';
import { USER_BUBBLE_COLORS, resolveUserColors } from './colors';
import {
  DEFAULT_STABILITY_CONFIG,
  EMPTY_STORY_MEMORY,
  LIVE_MODEL_CONTEXT_LIMIT,
  normalizeStabilityConfig,
  normalizeStoryMemory,
  partitionTurnsForContext,
} from './stability';

export const VOICE_COMMANDS_STORAGE_KEY = 'live_persona_studio_voice_commands_v1';
export const REPLY_BLACKLIST_STORAGE_KEY = 'live_persona_studio_reply_blacklist_v1';
export const USER_AVATAR_STORAGE_KEY = 'live_persona_studio_user_avatar_v1';
export const USER_PROFILE_STORAGE_KEY = 'live_persona_studio_user_profile_v1';
export const STABILITY_CONFIG_STORAGE_KEY = 'live_persona_studio_stability_v1';
export const TOOLS_STORAGE_KEY = 'live_persona_studio_tools_v1';
export const TOOL_SFX_STORAGE_KEY = 'live_persona_studio_tool_sfx_v1';
export const STORY_MEMORY_ENABLED_STORAGE_KEY = 'live_persona_studio_memory_enabled_v1';
export const DEFAULT_HARD_RESET_KEYWORDS = 'Reset';

export const DEFAULT_TOOLS: Tool[] = [
  {
    name: 'countdown',
    description: 'Starts a countdown from 10 to 0.',
    parameters: { type: 'OBJECT', properties: {} },
    isEnabled: false,
  },
];

const DEFAULT_FALLBACK_USER_NAME = '';
const DEFAULT_FALLBACK_USER_INFO = '';

interface UserProfileConfig {
  name: string;
  info: string;
  avatar: string;
  isInfoEnabled: boolean;
  isAvatarContextEnabled: boolean;
  colors: PersonaColorTheme;
}

function getSavedDefaultUserProfile(): UserProfileConfig {
  const saved = (appDefaults as { user?: unknown })?.user;
  if (saved && typeof saved === 'object') {
    const candidate = saved as {
      name?: unknown;
      info?: unknown;
      avatar?: unknown;
      isInfoEnabled?: unknown;
      isAvatarContextEnabled?: unknown;
      colors?: unknown;
    };
    return {
      name: typeof candidate.name === 'string' ? candidate.name : DEFAULT_FALLBACK_USER_NAME,
      info: typeof candidate.info === 'string' ? candidate.info : DEFAULT_FALLBACK_USER_INFO,
      avatar: typeof candidate.avatar === 'string' ? candidate.avatar : '',
      isInfoEnabled: Boolean(candidate.isInfoEnabled),
      isAvatarContextEnabled: Boolean(candidate.isAvatarContextEnabled),
      colors: resolveUserColors(
        candidate.colors && typeof candidate.colors === 'object'
          ? (candidate.colors as Partial<PersonaColorTheme>)
          : undefined
      ),
    };
  }
  return {
    name: DEFAULT_FALLBACK_USER_NAME,
    info: DEFAULT_FALLBACK_USER_INFO,
    avatar: '',
    isInfoEnabled: false,
    isAvatarContextEnabled: false,
    colors: { ...USER_BUBBLE_COLORS },
  };
}

function loadUserProfileConfig(): UserProfileConfig {
  const fallback = getSavedDefaultUserProfile();
  if (typeof window === 'undefined') {
    return fallback;
  }
  try {
    const raw = localStorage.getItem(USER_PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      const rawAvatar = typeof parsed?.avatar === 'string' ? parsed.avatar : fallback.avatar;
      const resolvedAvatar =
        rawAvatar.startsWith('/assets/personas/') && fallback.avatar.startsWith('data:image/')
          ? fallback.avatar
          : rawAvatar;
      return {
        name: typeof parsed?.name === 'string' ? parsed.name : fallback.name,
        info: typeof parsed?.info === 'string' ? parsed.info : fallback.info,
        avatar: resolvedAvatar,
        isInfoEnabled:
          typeof parsed?.isInfoEnabled === 'boolean' ? parsed.isInfoEnabled : fallback.isInfoEnabled,
        isAvatarContextEnabled:
          typeof parsed?.isAvatarContextEnabled === 'boolean'
            ? parsed.isAvatarContextEnabled
            : fallback.isAvatarContextEnabled,
        colors:
          parsed?.colors && typeof parsed.colors === 'object'
            ? resolveUserColors(parsed.colors)
            : fallback.colors,
      };
    }
    const legacyAvatar = localStorage.getItem(USER_AVATAR_STORAGE_KEY);
    if (legacyAvatar) {
      return {
        ...fallback,
        avatar: legacyAvatar,
      };
    }
  } catch (e) {}
  return fallback;
}

function saveUserProfileConfig(profile: UserProfileConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(USER_PROFILE_STORAGE_KEY, JSON.stringify(profile));
    if (profile.avatar.trim()) {
      localStorage.setItem(USER_AVATAR_STORAGE_KEY, profile.avatar);
    } else {
      localStorage.removeItem(USER_AVATAR_STORAGE_KEY);
    }
  } catch (e) {
    console.error('Failed to save user profile to localStorage', e);
  }
}

function getSavedDefaultVoiceCommands(): { isEnabled: boolean; hardResetKeywords: string } {
  const saved = (appDefaults as { voiceCommands?: unknown })?.voiceCommands;
  if (saved && typeof saved === 'object') {
    const candidate = saved as { isEnabled?: unknown; hardResetKeywords?: unknown };
    return {
      isEnabled: Boolean(candidate.isEnabled),
      hardResetKeywords:
        typeof candidate.hardResetKeywords === 'string' && candidate.hardResetKeywords.trim()
          ? candidate.hardResetKeywords
          : DEFAULT_HARD_RESET_KEYWORDS,
    };
  }
  return { isEnabled: false, hardResetKeywords: DEFAULT_HARD_RESET_KEYWORDS };
}

function loadVoiceCommandsConfig(): { isEnabled: boolean; hardResetKeywords: string } {
  const fallback = getSavedDefaultVoiceCommands();
  if (typeof window === 'undefined') {
    return fallback;
  }
  try {
    const raw = localStorage.getItem(VOICE_COMMANDS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        isEnabled: Boolean(parsed?.isEnabled),
        hardResetKeywords:
          typeof parsed?.hardResetKeywords === 'string' && parsed.hardResetKeywords.trim()
            ? parsed.hardResetKeywords
            : fallback.hardResetKeywords,
      };
    }
  } catch (e) {}
  return fallback;
}

function saveVoiceCommandsConfig(isEnabled: boolean, hardResetKeywords: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(
      VOICE_COMMANDS_STORAGE_KEY,
      JSON.stringify({
        isEnabled,
        hardResetKeywords: hardResetKeywords.trim() ? hardResetKeywords : DEFAULT_HARD_RESET_KEYWORDS,
      })
    );
  } catch (e) {}
}

function getSavedDefaultReplyBlacklist(): ReplyBlacklistConfig {
  const saved = (appDefaults as { replyBlacklist?: unknown })?.replyBlacklist;
  return saved ? normalizeReplyBlacklistConfig(saved) : normalizeReplyBlacklistConfig(DEFAULT_REPLY_BLACKLIST_CONFIG);
}

function loadReplyBlacklistConfig(): ReplyBlacklistConfig {
  const fallback = getSavedDefaultReplyBlacklist();
  if (typeof window === 'undefined') {
    return fallback;
  }
  try {
    const raw = localStorage.getItem(REPLY_BLACKLIST_STORAGE_KEY);
    if (raw) {
      return normalizeReplyBlacklistConfig(JSON.parse(raw));
    }
  } catch (e) {}
  return fallback;
}

function saveReplyBlacklistConfig(config: ReplyBlacklistConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(REPLY_BLACKLIST_STORAGE_KEY, JSON.stringify(normalizeReplyBlacklistConfig(config)));
  } catch (e) {}
}

function loadStabilityConfig(): PersonaStabilityConfig {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_STABILITY_CONFIG };
  }
  try {
    const raw = localStorage.getItem(STABILITY_CONFIG_STORAGE_KEY);
    if (raw) {
      return normalizeStabilityConfig(JSON.parse(raw));
    }
  } catch (e) {}
  return { ...DEFAULT_STABILITY_CONFIG };
}

function saveStabilityConfig(config: PersonaStabilityConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STABILITY_CONFIG_STORAGE_KEY, JSON.stringify(normalizeStabilityConfig(config)));
  } catch (e) {}
}

function loadMemoryEnabledConfig(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = localStorage.getItem(STORY_MEMORY_ENABLED_STORAGE_KEY);
    if (raw !== null) {
      return Boolean(JSON.parse(raw));
    }
  } catch (e) {}
  return true;
}

function saveMemoryEnabledConfig(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORY_MEMORY_ENABLED_STORAGE_KEY, JSON.stringify(Boolean(enabled)));
  } catch (e) {}
}

export function normalizeToolsList(rawTools: unknown): Tool[] {
  if (!Array.isArray(rawTools)) return [];
  const seen = new Set<string>();
  const normalized: Tool[] = [];
  for (const item of rawTools) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const candidate = item as {
      name?: unknown;
      description?: unknown;
      parameters?: unknown;
      isEnabled?: unknown;
    };
    const trimmedName = typeof candidate.name === 'string' ? candidate.name.trim() : '';
    if (!trimmedName || seen.has(trimmedName)) continue;
    seen.add(trimmedName);

    const validParams =
      candidate.parameters &&
      typeof candidate.parameters === 'object' &&
      !Array.isArray(candidate.parameters)
        ? candidate.parameters
        : { type: 'OBJECT', properties: {} };

    normalized.push({
      name: trimmedName,
      description: typeof candidate.description === 'string' ? candidate.description : '',
      parameters: validParams,
      isEnabled: Boolean(candidate.isEnabled),
    });
  }
  return normalized;
}

function getSavedDefaultTools(): Tool[] {
  const saved = (appDefaults as { tools?: unknown })?.tools;
  if (Array.isArray(saved)) {
    const normalized = normalizeToolsList(saved);
    if (normalized.length > 0) return normalized;
  }
  return DEFAULT_TOOLS.map((t) => ({ ...t }));
}

function loadToolsConfig(): Tool[] {
  const fallback = getSavedDefaultTools();
  if (typeof window === 'undefined') {
    return fallback;
  }
  try {
    const raw = localStorage.getItem(TOOLS_STORAGE_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return normalizeToolsList(parsed);
      }
    }
  } catch (e) {}
  return fallback;
}

function saveToolsConfig(tools: Tool[]): Tool[] {
  const normalized = normalizeToolsList(tools);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(TOOLS_STORAGE_KEY, JSON.stringify(normalized));
    } catch (e) {
      console.error('Failed to save tools to localStorage', e);
    }
  }
  return normalized;
}

function getSavedDefaultToolSfxEnabled(): boolean {
  const saved = (appDefaults as { toolSfxEnabled?: unknown })?.toolSfxEnabled;
  return typeof saved === 'boolean' ? saved : false;
}

function loadToolSfxConfig(): boolean {
  const fallback = getSavedDefaultToolSfxEnabled();
  if (typeof window === 'undefined') {
    return fallback;
  }
  try {
    const raw = localStorage.getItem(TOOL_SFX_STORAGE_KEY);
    if (raw !== null) {
      return Boolean(JSON.parse(raw));
    }
  } catch (e) {}
  return fallback;
}

function saveToolSfxConfig(enabled: boolean): boolean {
  const normalized = Boolean(enabled);
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(TOOL_SFX_STORAGE_KEY, JSON.stringify(normalized));
    } catch (e) {
      console.error('Failed to save tool SFX setting to localStorage', e);
    }
  }
  return normalized;
}

export async function syncToolsToServerDefaults(
  tools: Tool[],
  toolSfxEnabled?: boolean
): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await fetch('/api/dev/save-tools', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tools: normalizeToolsList(tools),
        ...(typeof toolSfxEnabled === 'boolean' ? { toolSfxEnabled } : {}),
      }),
    });
  } catch (e) {
    // Non-blocking in read-only or offline environments; localStorage still persists changes
  }
}

// Rough heuristic for static transcript token estimation (used for exports)
export function estimateTokens(
  systemPrompt: string,
  userInfo: string,
  userName: string,
  isUserInfoEnabled: boolean,
  turns: ConversationTurn[],
  extraImageCount: number = 0
) {
  let inputTokens = 0;
  let outputTokens = 0;

  const systemText = `User Name: ${userName}\n${isUserInfoEnabled ? `User Info: ${userInfo}\n\n` : ''}${systemPrompt}`;
  inputTokens += Math.ceil(systemText.length / 4);
  if (extraImageCount > 0) {
    inputTokens += extraImageCount * 258;
  }

  for (const turn of turns) {
    let turnTokens = 0;
    if (turn.text) {
      turnTokens += Math.ceil(turn.text.length / 4);
    }
    if (turn.thinkingText) {
      turnTokens += Math.ceil(turn.thinkingText.length / 4);
    }
    if (turn.images && turn.images.length > 0) {
      turnTokens += turn.images.length * 258;
    }
    if (turn.audioData && turn.audioData.length > 0) {
      let totalBytes = 0;
      for (const base64 of turn.audioData) {
        totalBytes += (base64.length * 3) / 4;
      }
      const seconds = totalBytes / 32000;
      turnTokens += Math.ceil(seconds * 25);
    }

    if (turn.role === 'user') {
      inputTokens += turnTokens;
    } else if (turn.role === 'agent') {
      outputTokens += turnTokens;
    }
  }

  return {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens
  };
}

export function estimateCalibratedContextUsage(params: {
  systemPrompt: string;
  userInfo: string;
  userName: string;
  isUserInfoEnabled: boolean;
  storyMemorySummary: string;
  turns: ConversationTurn[];
  verbatimTurnWindow: number;
  extraImageCount?: number;
  streamedAudioSeconds?: number;
  streamedVideoFrames?: number;
}) {
  const { recentTurns } = partitionTurnsForContext(params.turns, params.verbatimTurnWindow);
  const memoryTokens = params.storyMemorySummary.trim()
    ? Math.ceil(params.storyMemorySummary.trim().length / 4) + 32
    : 0;
  const base = estimateTokens(
    params.systemPrompt,
    params.userInfo,
    params.userName,
    params.isUserInfoEnabled,
    recentTurns,
    params.extraImageCount ?? 0
  );
  const streamAudioTokens = Math.ceil((params.streamedAudioSeconds ?? 0) * 25);
  const streamVideoTokens = Math.ceil((params.streamedVideoFrames ?? 0) * 258);
  const inputTokens = base.inputTokens + memoryTokens + streamAudioTokens + streamVideoTokens;
  const outputTokens = base.outputTokens;
  return {
    systemAndMemoryTokens:
      Math.ceil(
        (`User Name: ${params.userName}\n${params.isUserInfoEnabled ? `User Info: ${params.userInfo}\n\n` : ''}${params.systemPrompt}`)
          .length / 4
      ) +
      memoryTokens +
      (params.extraImageCount ?? 0) * 258,
    recentTurnsTokens: base.totalTokens - Math.ceil(
      (`User Name: ${params.userName}\n${params.isUserInfoEnabled ? `User Info: ${params.userInfo}\n\n` : ''}${params.systemPrompt}`)
        .length / 4
    ) - (params.extraImageCount ?? 0) * 258,
    streamOverheadTokens: streamAudioTokens + streamVideoTokens,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
  };
}

export function pruneTurns(
  systemPrompt: string,
  userInfo: string,
  userName: string,
  isUserInfoEnabled: boolean,
  turns: ConversationTurn[],
  maxContextSize: number,
  targetContextSize: number
): ConversationTurn[] {
  let currentTokens = estimateTokens(systemPrompt, userInfo, userName, isUserInfoEnabled, turns).totalTokens;
  if (currentTokens <= maxContextSize) return turns;

  const prunedTurns = [...turns];
  while (prunedTurns.length > 0 && currentTokens > targetContextSize) {
    prunedTurns.shift(); // Remove the oldest turn
    currentTokens = estimateTokens(systemPrompt, userInfo, userName, isUserInfoEnabled, prunedTurns).totalTokens;
  }
  return prunedTurns;
}

interface AppState {
  userName: string;
  userInfo: string;
  userAvatar: string;
  userColors: PersonaColorTheme;
  isUserInfoEnabled: boolean;
  isUserAvatarContextEnabled: boolean;
  setUserName: (name: string) => void;
  setUserInfo: (info: string) => void;
  setUserAvatar: (avatar: string) => void;
  setUserColors: (colors: PersonaColorTheme) => void;
  setIsUserInfoEnabled: (enabled: boolean) => void;
  toggleUserInfoEnabled: () => void;
  setIsUserAvatarContextEnabled: (enabled: boolean) => void;
  toggleUserAvatarContextEnabled: () => void;

  maxContextSize: number;
  targetContextSize: number;
  setMaxContextSize: (size: number) => void;
  setTargetContextSize: (size: number) => void;

  template: Template;
  systemPrompt: string;
  voice: string;
  model: string;
  thinkingLevel: string;
  isOpeningMessageEnabled: boolean;
  openingMessage: string;
  pronunciations: PronunciationRule[];
  isInitiativeEnabled: boolean;
  isCountdownVoicesEnabled: boolean;
  initiativeMode: InitiativeMode;
  initiativeDelaySeconds: number;
  initiativeVariations: AutopromptVariation[];
  isPersonaAvatarContextEnabled: boolean;
  isProactiveVideoEnabled: boolean;
  skipContinuationPrompt: string;
  setTemplate: (template: Template) => void;
  setSystemPrompt: (prompt: string) => void;
  setVoice: (voice: string) => void;
  setModel: (model: string) => void;
  setThinkingLevel: (level: string) => void;
  setIsOpeningMessageEnabled: (enabled: boolean) => void;
  toggleOpeningMessageEnabled: () => void;
  setOpeningMessage: (message: string) => void;
  setPronunciations: (pronunciations: PronunciationRule[]) => void;
  setIsInitiativeEnabled: (enabled: boolean) => void;
  setIsCountdownVoicesEnabled: (enabled: boolean) => void;
  setInitiativeMode: (mode: InitiativeMode) => void;
  setInitiativeDelaySeconds: (seconds: number) => void;
  setInitiativeVariations: (variations: AutopromptVariation[]) => void;
  setIsPersonaAvatarContextEnabled: (enabled: boolean) => void;
  setIsProactiveVideoEnabled: (enabled: boolean) => void;
  setSkipPrompt: (continuationPrompt: string) => void;
  resetSkipPrompt: () => void;

  tools: Tool[];
  isToolSfxEnabled: boolean;
  toggleTool: (name: string) => void;
  addTool: (tool: Tool) => void;
  removeTool: (name: string) => void;
  updateTool: (oldName: string, tool: Tool) => void;
  setToolSfxEnabled: (enabled: boolean) => void;

  turns: ConversationTurn[];
  addTurn: (turn: Omit<ConversationTurn, 'id' | 'timestamp'> & { id?: string }) => void;
  updateLastTurn: (update: Partial<ConversationTurn>) => void;
  updateTurn: (id: string, update: Partial<ConversationTurn>) => void;
  removeTurn: (id: string) => void;
  clearTurns: () => void;
  setTurns: (turns: ConversationTurn[]) => void;
  
  showSystemMessages: boolean;
  toggleSystemMessages: () => void;
  showAgentThinking: boolean;
  toggleAgentThinking: () => void;

  isVoiceCommandsEnabled: boolean;
  voiceCommandHardReset: string;
  setIsVoiceCommandsEnabled: (enabled: boolean) => void;
  toggleVoiceCommandsEnabled: () => void;
  setVoiceCommandHardReset: (keywords: string) => void;

  replyBlacklist: ReplyBlacklistConfig;
  setReplyBlacklist: (config: ReplyBlacklistConfig) => void;
  resetReplyBlacklistDefaults: () => void;

  storyMemory: StoryMemoryState;
  setStoryMemory: (memory: StoryMemoryState) => void;
  clearStoryMemory: () => void;

  stabilityConfig: PersonaStabilityConfig;
  setStabilityConfig: (config: PersonaStabilityConfig) => void;
  resetStabilityDefaults: () => void;

  liveTokenMetrics: LiveTokenMetrics | null;
  setLiveTokenMetrics: (metrics: LiveTokenMetrics | null) => void;

  lastReanchorAt: number | null;
  turnsSinceLastAnchor: number;
  loopsBrokenCount: number;
  avoidOpeners: string[];
  lastAutoAnchorReason: string | null;
  setAnchorTelemetry: (update: {
    lastReanchorAt?: number | null;
    turnsSinceLastAnchor?: number;
    loopsBrokenCount?: number;
    avoidOpeners?: string[];
    lastAutoAnchorReason?: string | null;
  }) => void;
  resetAnchorTelemetry: () => void;
}

const initialPersona = getInitialActivePersona();
const initialSkipPrompt = getGlobalSkipPrompt();
const initialVoiceCommands = loadVoiceCommandsConfig();
const initialReplyBlacklist = loadReplyBlacklistConfig();
const initialUserProfile = loadUserProfileConfig();
const initialStabilityConfig = loadStabilityConfig();
const initialMemoryEnabled = loadMemoryEnabledConfig();
const initialTools = loadToolsConfig();
const initialToolSfxEnabled = loadToolSfxConfig();

export const useAppState = create<AppState>((set) => ({
  userName: initialUserProfile.name,
  userInfo: initialUserProfile.info,
  userAvatar: initialUserProfile.avatar,
  userColors: initialUserProfile.colors,
  isUserInfoEnabled: initialUserProfile.isInfoEnabled,
  isUserAvatarContextEnabled: initialUserProfile.isAvatarContextEnabled,
  setUserName: (userName) =>
    set((state) => {
      saveUserProfileConfig({
        name: userName,
        info: state.userInfo,
        avatar: state.userAvatar,
        colors: state.userColors,
        isInfoEnabled: state.isUserInfoEnabled,
        isAvatarContextEnabled: state.isUserAvatarContextEnabled,
      });
      return { userName };
    }),
  setUserInfo: (userInfo) =>
    set((state) => {
      saveUserProfileConfig({
        name: state.userName,
        info: userInfo,
        avatar: state.userAvatar,
        colors: state.userColors,
        isInfoEnabled: state.isUserInfoEnabled,
        isAvatarContextEnabled: state.isUserAvatarContextEnabled,
      });
      return { userInfo };
    }),
  setUserAvatar: (userAvatar) =>
    set((state) => {
      saveUserProfileConfig({
        name: state.userName,
        info: state.userInfo,
        avatar: userAvatar,
        colors: state.userColors,
        isInfoEnabled: state.isUserInfoEnabled,
        isAvatarContextEnabled: state.isUserAvatarContextEnabled,
      });
      return { userAvatar };
    }),
  setUserColors: (userColors) =>
    set((state) => {
      const resolved = resolveUserColors(userColors);
      saveUserProfileConfig({
        name: state.userName,
        info: state.userInfo,
        avatar: state.userAvatar,
        colors: resolved,
        isInfoEnabled: state.isUserInfoEnabled,
        isAvatarContextEnabled: state.isUserAvatarContextEnabled,
      });
      return { userColors: resolved };
    }),
  setIsUserInfoEnabled: (isUserInfoEnabled) =>
    set((state) => {
      saveUserProfileConfig({
        name: state.userName,
        info: state.userInfo,
        avatar: state.userAvatar,
        colors: state.userColors,
        isInfoEnabled: isUserInfoEnabled,
        isAvatarContextEnabled: state.isUserAvatarContextEnabled,
      });
      return { isUserInfoEnabled };
    }),
  toggleUserInfoEnabled: () =>
    set((state) => {
      const next = !state.isUserInfoEnabled;
      saveUserProfileConfig({
        name: state.userName,
        info: state.userInfo,
        avatar: state.userAvatar,
        colors: state.userColors,
        isInfoEnabled: next,
        isAvatarContextEnabled: state.isUserAvatarContextEnabled,
      });
      return { isUserInfoEnabled: next };
    }),
  setIsUserAvatarContextEnabled: (isUserAvatarContextEnabled) =>
    set((state) => {
      saveUserProfileConfig({
        name: state.userName,
        info: state.userInfo,
        avatar: state.userAvatar,
        colors: state.userColors,
        isInfoEnabled: state.isUserInfoEnabled,
        isAvatarContextEnabled: isUserAvatarContextEnabled,
      });
      return { isUserAvatarContextEnabled };
    }),
  toggleUserAvatarContextEnabled: () =>
    set((state) => {
      const next = !state.isUserAvatarContextEnabled;
      saveUserProfileConfig({
        name: state.userName,
        info: state.userInfo,
        avatar: state.userAvatar,
        colors: state.userColors,
        isInfoEnabled: state.isUserInfoEnabled,
        isAvatarContextEnabled: next,
      });
      return { isUserAvatarContextEnabled: next };
    }),

  maxContextSize: LIVE_MODEL_CONTEXT_LIMIT,
  targetContextSize: LIVE_MODEL_CONTEXT_LIMIT,
  setMaxContextSize: (size) => set({ maxContextSize: size }),
  setTargetContextSize: (size) => set({ targetContextSize: size }),

  template: initialPersona.id,
  systemPrompt: initialPersona.systemPrompt,
  voice: initialPersona.voice,
  model: initialPersona.model,
  thinkingLevel: initialPersona.thinkingLevel,
  isOpeningMessageEnabled: initialPersona.isOpeningMessageEnabled ?? false,
  openingMessage: initialPersona.openingMessage ?? '',
  pronunciations: initialPersona.pronunciations ?? [],
  isInitiativeEnabled: initialPersona.isInitiativeEnabled ?? false,
  isCountdownVoicesEnabled: initialPersona.isCountdownVoicesEnabled ?? false,
  initiativeMode: normalizeInitiativeMode(
    initialPersona.initiativeMode,
    normalizeInitiativeVariations(initialPersona.initiativeVariations)
  ),
  initiativeDelaySeconds: clampInitiativeDelay(initialPersona.initiativeDelaySeconds),
  initiativeVariations: normalizeInitiativeVariations(initialPersona.initiativeVariations),
  isPersonaAvatarContextEnabled: initialPersona.isAvatarContextEnabled ?? false,
  isProactiveVideoEnabled: Boolean(initialPersona.isProactiveVideoEnabled),
  skipContinuationPrompt: initialSkipPrompt,
  setTemplate: (template) => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(ACTIVE_PERSONA_STORAGE_KEY, template);
      } catch (e) {}
    }
    set({ template });
  },
  setSystemPrompt: (systemPrompt) => set({ systemPrompt }),
  setVoice: (voice) => set({ voice }),
  setModel: (model) => set({ model }),
  setThinkingLevel: (thinkingLevel) => set({ thinkingLevel }),
  setIsOpeningMessageEnabled: (isOpeningMessageEnabled) => set({ isOpeningMessageEnabled }),
  toggleOpeningMessageEnabled: () => set((state) => ({ isOpeningMessageEnabled: !state.isOpeningMessageEnabled })),
  setOpeningMessage: (openingMessage) => set({ openingMessage }),
  setPronunciations: (pronunciations) => set({ pronunciations }),
  setIsInitiativeEnabled: (isInitiativeEnabled) => set({ isInitiativeEnabled }),
  setIsCountdownVoicesEnabled: (isCountdownVoicesEnabled) => set({ isCountdownVoicesEnabled }),
  setInitiativeMode: (initiativeMode) => set({ initiativeMode }),
  setInitiativeDelaySeconds: (seconds) => set({ initiativeDelaySeconds: clampInitiativeDelay(seconds) }),
  setInitiativeVariations: (initiativeVariations) => set({ initiativeVariations: normalizeInitiativeVariations(initiativeVariations) }),
  setIsPersonaAvatarContextEnabled: (isPersonaAvatarContextEnabled) => set({ isPersonaAvatarContextEnabled }),
  setIsProactiveVideoEnabled: (isProactiveVideoEnabled) => set({ isProactiveVideoEnabled: Boolean(isProactiveVideoEnabled) }),
  setSkipPrompt: (continuationPrompt) => {
    const resolvedContinuation = continuationPrompt.trim() ? continuationPrompt : DEFAULT_SKIP_CONTINUATION_PROMPT;
    saveGlobalSkipPrompt(resolvedContinuation);
    set({ skipContinuationPrompt: resolvedContinuation });
  },
  resetSkipPrompt: () => {
    saveGlobalSkipPrompt(DEFAULT_SKIP_CONTINUATION_PROMPT);
    set({ skipContinuationPrompt: DEFAULT_SKIP_CONTINUATION_PROMPT });
  },

  tools: initialTools,
  isToolSfxEnabled: initialToolSfxEnabled,
  toggleTool: (name) =>
    set((state) => {
      const nextTools = saveToolsConfig(
        state.tools.map((t) => (t.name === name ? { ...t, isEnabled: !t.isEnabled } : t))
      );
      void syncToolsToServerDefaults(nextTools, state.isToolSfxEnabled);
      return { tools: nextTools };
    }),
  addTool: (tool) =>
    set((state) => {
      const trimmedName = tool.name.trim();
      if (!trimmedName) return state;
      const sanitizedTool: Tool = { ...tool, name: trimmedName };
      const exists = state.tools.some((t) => t.name === trimmedName);
      const nextRaw = exists
        ? state.tools.map((t) => (t.name === trimmedName ? sanitizedTool : t))
        : [...state.tools, sanitizedTool];
      const nextTools = saveToolsConfig(nextRaw);
      void syncToolsToServerDefaults(nextTools, state.isToolSfxEnabled);
      return { tools: nextTools };
    }),
  removeTool: (name) =>
    set((state) => {
      const nextTools = saveToolsConfig(state.tools.filter((t) => t.name !== name));
      void syncToolsToServerDefaults(nextTools, state.isToolSfxEnabled);
      return { tools: nextTools };
    }),
  updateTool: (oldName, tool) =>
    set((state) => {
      const trimmedName = tool.name.trim();
      if (!trimmedName) return state;
      const sanitizedTool: Tool = { ...tool, name: trimmedName };
      const replaced = state.tools
        .filter((t) => t.name === oldName || t.name !== trimmedName)
        .map((t) => (t.name === oldName ? sanitizedTool : t));
      const nextTools = saveToolsConfig(replaced);
      void syncToolsToServerDefaults(nextTools, state.isToolSfxEnabled);
      return { tools: nextTools };
    }),
  setToolSfxEnabled: (enabled) =>
    set((state) => {
      const nextEnabled = saveToolSfxConfig(enabled);
      void syncToolsToServerDefaults(state.tools, nextEnabled);
      return { isToolSfxEnabled: nextEnabled };
    }),

  turns: [],
  addTurn: (turn) => set((state) => {
    let name = turn.name;
    let avatar = turn.avatar;
    let personaId = turn.personaId;
    if (turn.role === 'user') {
      if (!name) name = state.userName;
      if (!avatar && state.userAvatar) avatar = state.userAvatar;
    } else if (turn.role === 'agent') {
      const activePersona = getPersonaById(state.template);
      if (!personaId) {
        personaId = activePersona?.id || state.template;
      }
      if (!name) {
        name = activePersona?.name || getPersonaName(state.template) || 'Agent';
      }
      if (!avatar) {
        avatar = activePersona?.avatar || '✨';
      }
    } else if (!name && turn.role === 'system') {
      name = 'System';
    }

    const thinkingModel =
      turn.thinkingModel ??
      (turn.thinkingText ? (state.model || 'gemini-3.1-flash-live-preview') : undefined);
    const thinkingLevel =
      turn.thinkingLevel ??
      (thinkingModel ? normalizeThinkingLevelForModel(thinkingModel, state.thinkingLevel) : undefined);

    const nextTurns = [
      ...state.turns,
      {
        ...turn,
        id: turn.id || Math.random().toString(36).substring(7),
        timestamp: new Date(),
        ...(personaId ? { personaId } : {}),
        name,
        ...(avatar ? { avatar } : {}),
        ...(thinkingModel ? { thinkingModel } : {}),
        ...(thinkingLevel ? { thinkingLevel } : {}),
      }
    ];
    return {
      turns: nextTurns,
    };
  }),
  updateLastTurn: (update) => set((state) => {
    if (state.turns.length === 0) return state;
    const newTurns = [...state.turns];
    newTurns[newTurns.length - 1] = { ...newTurns[newTurns.length - 1], ...update };
    return { turns: newTurns };
  }),
  updateTurn: (id, update) => set((state) => ({
    turns: state.turns.map(t => t.id === id ? { ...t, ...update } : t)
  })),
  removeTurn: (id) => set((state) => ({
    turns: state.turns.filter(t => t.id !== id)
  })),
  clearTurns: () => set((state) => ({
    turns: [],
    storyMemory: { ...EMPTY_STORY_MEMORY, isEnabled: state.storyMemory.isEnabled ?? true },
    liveTokenMetrics: null,
    turnsSinceLastAnchor: 0,
    loopsBrokenCount: 0,
    avoidOpeners: [],
    lastAutoAnchorReason: null,
  })),
  setTurns: (turns) => set({ turns }),

  showSystemMessages: false,
  toggleSystemMessages: () => set((state) => ({ showSystemMessages: !state.showSystemMessages })),
  showAgentThinking: true,
  toggleAgentThinking: () => set((state) => ({ showAgentThinking: !state.showAgentThinking })),

  isVoiceCommandsEnabled: initialVoiceCommands.isEnabled,
  voiceCommandHardReset: initialVoiceCommands.hardResetKeywords,
  setIsVoiceCommandsEnabled: (isVoiceCommandsEnabled) =>
    set((state) => {
      saveVoiceCommandsConfig(isVoiceCommandsEnabled, state.voiceCommandHardReset);
      return { isVoiceCommandsEnabled };
    }),
  toggleVoiceCommandsEnabled: () =>
    set((state) => {
      const next = !state.isVoiceCommandsEnabled;
      saveVoiceCommandsConfig(next, state.voiceCommandHardReset);
      return { isVoiceCommandsEnabled: next };
    }),
  setVoiceCommandHardReset: (keywords) =>
    set((state) => {
      const resolved = keywords.trim() ? keywords : DEFAULT_HARD_RESET_KEYWORDS;
      saveVoiceCommandsConfig(state.isVoiceCommandsEnabled, resolved);
      return { voiceCommandHardReset: resolved };
    }),

  replyBlacklist: initialReplyBlacklist,
  setReplyBlacklist: (config) => {
    const normalized = normalizeReplyBlacklistConfig(config);
    saveReplyBlacklistConfig(normalized);
    set({ replyBlacklist: normalized });
  },
  resetReplyBlacklistDefaults: () => {
    const defaults = normalizeReplyBlacklistConfig(DEFAULT_REPLY_BLACKLIST_CONFIG);
    saveReplyBlacklistConfig(defaults);
    set({ replyBlacklist: defaults });
  },

  storyMemory: { ...EMPTY_STORY_MEMORY, isEnabled: initialMemoryEnabled },
  setStoryMemory: (memory) => {
    const normalized = normalizeStoryMemory(memory);
    saveMemoryEnabledConfig(normalized.isEnabled ?? true);
    set({ storyMemory: normalized });
  },
  clearStoryMemory: () =>
    set((state) => ({
      storyMemory: { ...EMPTY_STORY_MEMORY, isEnabled: state.storyMemory.isEnabled ?? true },
    })),

  stabilityConfig: initialStabilityConfig,
  setStabilityConfig: (config) => {
    const normalized = normalizeStabilityConfig(config);
    saveStabilityConfig(normalized);
    set({ stabilityConfig: normalized });
  },
  resetStabilityDefaults: () => {
    const defaults = { ...DEFAULT_STABILITY_CONFIG };
    saveStabilityConfig(defaults);
    set({ stabilityConfig: defaults });
  },

  liveTokenMetrics: null,
  setLiveTokenMetrics: (liveTokenMetrics) => set({ liveTokenMetrics }),

  lastReanchorAt: null,
  turnsSinceLastAnchor: 0,
  loopsBrokenCount: 0,
  avoidOpeners: [],
  lastAutoAnchorReason: null,
  setAnchorTelemetry: (update) =>
    set((state) => ({
      lastReanchorAt: update.lastReanchorAt !== undefined ? update.lastReanchorAt : state.lastReanchorAt,
      turnsSinceLastAnchor:
        update.turnsSinceLastAnchor !== undefined ? update.turnsSinceLastAnchor : state.turnsSinceLastAnchor,
      loopsBrokenCount:
        update.loopsBrokenCount !== undefined ? update.loopsBrokenCount : state.loopsBrokenCount,
      avoidOpeners: update.avoidOpeners !== undefined ? update.avoidOpeners : state.avoidOpeners,
      lastAutoAnchorReason:
        update.lastAutoAnchorReason !== undefined ? update.lastAutoAnchorReason : state.lastAutoAnchorReason,
    })),
  resetAnchorTelemetry: () =>
    set({
      lastReanchorAt: null,
      turnsSinceLastAnchor: 0,
      loopsBrokenCount: 0,
      avoidOpeners: [],
      lastAutoAnchorReason: null,
    }),
}));

