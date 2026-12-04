import appDefaults from '../data/appDefaults.json';
import { AutopromptVariation, InitiativeMode, PersonaPreset, WallpaperEffects } from './types';
import { PRESET_COLORS_BY_ID, DEFAULT_CUSTOM_COLORS, resolvePersonaColors } from './colors';
import { normalizeLiveModelId, normalizeThinkingLevelForModel } from './thinking';

export const DEFAULT_EMOJI_BY_ID: Record<string, string> = {
  'shy-girl': '🥺',
  'mean-girl': '💅',
  'giselle-boutique': '🩱',
  'nova-cyber': '💢',
};

const defaultPersonasRaw = Array.isArray(appDefaults?.personas)
  ? (appDefaults.personas as PersonaPreset[])
  : [];

const britneyDefaultEntry = defaultPersonasRaw.find((p) => p.id === 'mean-girl');
export const BRITNEY_DEFAULT_WALLPAPER =
  typeof britneyDefaultEntry?.wallpaper === 'string' && britneyDefaultEntry.wallpaper.trim()
    ? britneyDefaultEntry.wallpaper
    : '/assets/personas/mean-girl_wallpaper_59e5d0e0.webp';

export const MAX_SYSTEM_PROMPT_VARIANTS = 3;

export function clampSystemPromptIndex(index: unknown): number {
  if (typeof index !== 'number' || !Number.isFinite(index)) return 0;
  return Math.min(MAX_SYSTEM_PROMPT_VARIANTS - 1, Math.max(0, Math.round(index)));
}

export function normalizeSystemPrompts(
  rawPrompts: unknown,
  fallbackPrimaryPrompt: string = ''
): [string, string, string] {
  const result: [string, string, string] = [fallbackPrimaryPrompt || '', '', ''];
  if (Array.isArray(rawPrompts)) {
    for (let i = 0; i < MAX_SYSTEM_PROMPT_VARIANTS; i++) {
      if (typeof rawPrompts[i] === 'string') {
        result[i] = rawPrompts[i];
      } else if (i === 0) {
        result[0] = fallbackPrimaryPrompt || '';
      } else {
        result[i] = '';
      }
    }
  }
  return result;
}

export const BUILT_IN_PRESETS: PersonaPreset[] = defaultPersonasRaw.map((p) => {
  const normalizedPrompts = normalizeSystemPrompts(p.systemPrompts, p.systemPrompt);
  const selectedIndex = clampSystemPromptIndex(p.selectedSystemPromptIndex);
  const resolvedModel = normalizeLiveModelId(p.model);
  return {
    ...p,
    model: resolvedModel,
    thinkingLevel: normalizeThinkingLevelForModel(resolvedModel, p.thinkingLevel),
    systemPrompts: normalizedPrompts,
    selectedSystemPromptIndex: selectedIndex,
    systemPrompt: normalizedPrompts[selectedIndex],
    colors: resolvePersonaColors(p.colors, p.id),
  };
});

export const IMMUTABLE_NAME_PRESET_IDS = ['shy-girl', 'mean-girl', 'giselle-boutique'];
export const MAX_PERSONA_NAME_LENGTH = 18;

export const ALL_PERSONAS_KEY = 'live_persona_studio_personas_v2';
export const OLD_CUSTOM_KEY = 'user_custom_persona_presets';
export const ACTIVE_PERSONA_STORAGE_KEY = 'live_active_persona_id';
export const SKIP_PROMPT_STORAGE_KEY = 'live_persona_studio_skip_prompt_v2';
const LEGACY_SKIP_PROMPT_STORAGE_KEY = 'live_persona_studio_skip_prompt_v1';
const LEGACY_DEFAULT_SKIP_CONTINUATION_PROMPT = `[System: The user silently skipped their turn without speaking. Deliver a brand-new consecutive response in character that naturally continues forward from where your previous response ended. STRICT RULE: Never repeat, restate, paraphrase, or summarize anything you already said previously:
"""
{recentReplies}
"""
Do not mention or acknowledge that the user skipped their turn or remained silent.]`;

export const DEFAULT_SKIP_CONTINUATION_PROMPT = `[Deliver a brand-new consecutive response in character that naturally continues forward from where your previous response ended. STRICT RULE: Never repeat, restate, paraphrase, or summarize anything you already said previously:
"""
{recentReplies}
"""
]`;

function getSavedDefaultSkipPrompt(): string {
  const saved = (appDefaults as { skipPrompt?: unknown })?.skipPrompt;
  if (typeof saved === 'string' && saved.trim()) {
    return saved;
  }
  if (saved && typeof saved === 'object') {
    const candidate = (saved as { continuationPrompt?: unknown }).continuationPrompt;
    if (typeof candidate === 'string' && candidate.trim()) {
      return candidate;
    }
  }
  return DEFAULT_SKIP_CONTINUATION_PROMPT;
}

export function getGlobalSkipPrompt(): string {
  const fallbackPrompt = getSavedDefaultSkipPrompt();
  if (typeof window === 'undefined') {
    return fallbackPrompt;
  }
  try {
    const raw = localStorage.getItem(SKIP_PROMPT_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed.continuationPrompt === 'string' && parsed.continuationPrompt.trim()) {
        return parsed.continuationPrompt;
      }
    }
    const legacyRaw = localStorage.getItem(LEGACY_SKIP_PROMPT_STORAGE_KEY);
    if (legacyRaw) {
      const parsedLegacy = JSON.parse(legacyRaw);
      const legacyVal = parsedLegacy?.continuationPrompt;
      if (
        typeof legacyVal === 'string' &&
        legacyVal.trim() &&
        legacyVal.trim() !== LEGACY_DEFAULT_SKIP_CONTINUATION_PROMPT.trim()
      ) {
        return legacyVal;
      }
    }
  } catch (e) {}
  return fallbackPrompt;
}

export function saveGlobalSkipPrompt(continuationPrompt: string): void {
  if (typeof window === 'undefined') return;
  try {
    const resolved = continuationPrompt.trim() ? continuationPrompt : DEFAULT_SKIP_CONTINUATION_PROMPT;
    localStorage.setItem(
      SKIP_PROMPT_STORAGE_KEY,
      JSON.stringify({ continuationPrompt: resolved })
    );
  } catch (e) {}
}

export function buildSkipDirective(
  continuationPrompt: string,
  recentAgentReplies: string[]
): string {
  const template = continuationPrompt.trim() || DEFAULT_SKIP_CONTINUATION_PROMPT;
  const repliesBlock = recentAgentReplies.join('\n');
  return template.includes('{recentReplies}')
    ? template.split('{recentReplies}').join(repliesBlock)
    : `${template}\n\nRecent responses to continue from without repeating:\n"""\n${repliesBlock}\n"""`;
}

export const DEFAULT_WALLPAPER_EFFECTS: WallpaperEffects = {
  blur: 0,
  tint: 0,
  vignette: 0,
  color: 0,
};

export function clampWallpaperEffectValue(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(100, Math.max(0, Math.round(value)));
}

export function normalizeWallpaperEffects(raw: unknown): WallpaperEffects {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_WALLPAPER_EFFECTS };
  }
  const candidate = raw as Partial<WallpaperEffects>;
  return {
    blur: clampWallpaperEffectValue(candidate.blur, 0),
    tint: clampWallpaperEffectValue(candidate.tint, 0),
    vignette: clampWallpaperEffectValue(candidate.vignette, 0),
    color: clampWallpaperEffectValue(candidate.color, 0),
  };
}

export function clampInitiativeDelay(seconds: number | undefined): number {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return 5;
  return Math.min(120, Math.max(1, Math.round(seconds)));
}

export function createVariationId(): string {
  return `var-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function normalizeInitiativeVariations(raw: unknown): AutopromptVariation[] {
  if (!Array.isArray(raw)) return [];
  const normalized: AutopromptVariation[] = [];
  raw.forEach((item, idx) => {
    if (typeof item === 'string') {
      if (item.trim().length > 0) {
        normalized.push({
          id: `var-legacy-${idx}-${item.length}`,
          text: item,
          isActive: true,
        });
      }
    } else if (item && typeof item === 'object') {
      const candidate = item as Partial<AutopromptVariation>;
      const text = typeof candidate.text === 'string' ? candidate.text : '';
      const cleanName = typeof candidate.name === 'string' ? candidate.name.trim() : '';
      if (text.trim().length > 0) {
        normalized.push({
          id: typeof candidate.id === 'string' && candidate.id.trim() ? candidate.id : createVariationId(),
          ...(cleanName ? { name: cleanName } : {}),
          text,
          isActive: candidate.isActive !== false,
        });
      }
    }
  });
  return normalized;
}

export function getVariationDisplayName(item: Pick<AutopromptVariation, 'name'>, index: number): string {
  const trimmed = item.name?.trim();
  return trimmed || `Autoprompt ${index + 1}`;
}

export function ensureUniqueVariationName(
  desiredName: string,
  variations: AutopromptVariation[],
  excludeIndex?: number
): string {
  const base = desiredName.replace(/\s+/g, ' ').trim().slice(0, 48) || 'Autoprompt';
  const taken = new Set<string>();
  variations.forEach((item, idx) => {
    if (excludeIndex !== undefined && idx === excludeIndex) return;
    taken.add(getVariationDisplayName(item, idx).toLowerCase());
  });

  if (!taken.has(base.toLowerCase())) {
    return base;
  }

  let suffix = 2;
  while (taken.has(`${base} (${suffix})`.toLowerCase())) {
    suffix += 1;
  }
  return `${base} (${suffix})`;
}

export function normalizeInitiativeMode(
  mode: unknown,
  variations: AutopromptVariation[]
): InitiativeMode {
  if (variations.length === 0) return 'automatic';
  if (mode === 'automatic' || mode === 'library') return mode;
  return 'library';
}

export function getInitialActivePersona(): PersonaPreset {
  if (typeof window !== 'undefined') {
    try {
      const savedActiveId = localStorage.getItem(ACTIVE_PERSONA_STORAGE_KEY);
      if (savedActiveId) {
        const found = getPersonaById(savedActiveId);
        if (found) return found;
      }
    } catch (e) {
      console.error('Failed to read active persona ID from storage', e);
    }
  }
  // Default to dynamic Sara Levi persona
  const sara = getPersonaById('shy-girl');
  if (sara) return sara;
  const all = getAllPersonas();
  if (all.length > 0) return all[0];
  return BUILT_IN_PRESETS[0];
}

export function isNameProtected(id: string): boolean {
  return IMMUTABLE_NAME_PRESET_IDS.includes(id);
}

export function isDeletable(id: string): boolean {
  return !IMMUTABLE_NAME_PRESET_IDS.includes(id);
}

let cachedPersonas: PersonaPreset[] | null = null;

function broadcastUpdate() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('persona-storage-change'));
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === ALL_PERSONAS_KEY) {
      cachedPersonas = null;
      broadcastUpdate();
    }
  });
}

function normalizeLoadedPersonas(list: PersonaPreset[]): { personas: PersonaPreset[]; repaired: boolean } {
  let repaired = false;
  const coreIds = ['shy-girl', 'mean-girl', 'giselle-boutique'];
  for (const coreId of coreIds) {
    if (!list.some(p => p.id === coreId)) {
      const defaultCore = BUILT_IN_PRESETS.find(p => p.id === coreId);
      if (defaultCore) {
        list.unshift(defaultCore);
        repaired = true;
      }
    }
  }
  list.forEach(p => {
    const defaultMatch = BUILT_IN_PRESETS.find(b => b.id === p.id);
    if (
      typeof p.avatar === 'string' &&
      p.avatar.startsWith('/assets/personas/') &&
      defaultMatch?.avatar?.startsWith('data:image/')
    ) {
      p.avatar = defaultMatch.avatar;
      repaired = true;
    }

    p.isOpeningMessageEnabled = p.isOpeningMessageEnabled ?? false;
    p.openingMessage = p.openingMessage ?? '';
    p.pronunciations = Array.isArray(p.pronunciations) ? p.pronunciations : [];
    p.colors = resolvePersonaColors(p.colors, p.id);
    if (p.id === 'mean-girl' && p.wallpaper === undefined) {
      p.wallpaper = BRITNEY_DEFAULT_WALLPAPER;
    } else if (typeof p.wallpaper !== 'string') {
      p.wallpaper = '';
    } else if (
      p.wallpaper.startsWith('/assets/personas/') &&
      defaultMatch?.wallpaper?.startsWith('data:image/')
    ) {
      p.wallpaper = defaultMatch.wallpaper;
      repaired = true;
    }
    p.wallpaperEffects = normalizeWallpaperEffects(p.wallpaperEffects);
    p.isInitiativeEnabled = p.isInitiativeEnabled ?? false;
    p.isCountdownVoicesEnabled = p.isCountdownVoicesEnabled ?? false;
    p.initiativeDelaySeconds = clampInitiativeDelay(p.initiativeDelaySeconds);
    p.initiativeVariations = normalizeInitiativeVariations(p.initiativeVariations);
    p.initiativeMode = normalizeInitiativeMode(p.initiativeMode, p.initiativeVariations);
    p.systemPrompts = normalizeSystemPrompts(p.systemPrompts, p.systemPrompt);
    p.selectedSystemPromptIndex = clampSystemPromptIndex(p.selectedSystemPromptIndex);
    p.systemPrompt = p.systemPrompts[p.selectedSystemPromptIndex];
    const resolvedModel = normalizeLiveModelId(p.model);
    if (resolvedModel !== p.model) {
      p.model = resolvedModel;
      repaired = true;
    }
    const resolvedThinking = normalizeThinkingLevelForModel(resolvedModel, p.thinkingLevel);
    if (resolvedThinking !== p.thinkingLevel) {
      p.thinkingLevel = resolvedThinking;
      repaired = true;
    }
    p.isAvatarContextEnabled = Boolean(p.isAvatarContextEnabled);
    p.isProactiveVideoEnabled = Boolean(p.isProactiveVideoEnabled);
  });
  return { personas: list, repaired };
}

export function getAllPersonas(): PersonaPreset[] {
  if (typeof window === 'undefined') return BUILT_IN_PRESETS;
  if (cachedPersonas) return cachedPersonas.slice();
  try {
    const raw = localStorage.getItem(ALL_PERSONAS_KEY);
    if (raw) {
      const { personas: parsed, repaired } = normalizeLoadedPersonas(JSON.parse(raw));
      cachedPersonas = parsed;
      if (repaired) {
        try {
          localStorage.setItem(ALL_PERSONAS_KEY, JSON.stringify(parsed));
        } catch (e) {}
      }
      return parsed.slice();
    }

    // First time migration: merge old custom presets if any
    let initialList = [...BUILT_IN_PRESETS];
    const oldCustomRaw = localStorage.getItem(OLD_CUSTOM_KEY);
    if (oldCustomRaw) {
      try {
        const oldCustom: PersonaPreset[] = JSON.parse(oldCustomRaw);
        initialList = [...initialList, ...oldCustom.filter(c => !initialList.some(p => p.id === c.id))];
      } catch (e) {}
    }
    const { personas: normalizedInitial } = normalizeLoadedPersonas(initialList);
    cachedPersonas = normalizedInitial;
    localStorage.setItem(ALL_PERSONAS_KEY, JSON.stringify(normalizedInitial));
    return normalizedInitial.slice();
  } catch (e) {
    console.error('Failed to load personas from localStorage', e);
    return BUILT_IN_PRESETS;
  }
}

export function saveAllPersonas(personas: PersonaPreset[]): void {
  if (typeof window === 'undefined') return;
  cachedPersonas = personas.slice();
  try {
    localStorage.setItem(ALL_PERSONAS_KEY, JSON.stringify(personas));
    broadcastUpdate();
  } catch (e) {
    console.error('Failed to save personas to localStorage', e);
    broadcastUpdate();
  }
}

export function getPersonaById(id: string): PersonaPreset | undefined {
  const all = getAllPersonas();
  return all.find(p => p.id === id);
}

export function getPersonaName(templateId: string): string {
  const p = getPersonaById(templateId);
  if (p) return p.name;
  if (templateId === 'shy-girl') return 'Sara Levi';
  if (templateId === 'mean-girl') return 'Britney Valentine';
  if (templateId === 'giselle-boutique') return 'Giselle Laurier';
  return 'Agent';
}

export function updatePersona(id: string, updates: Partial<PersonaPreset>): PersonaPreset | null {
  const all = getAllPersonas();
  const index = all.findIndex(p => p.id === id);
  if (index === -1) return null;

  const current = all[index];
  const isProtected = isNameProtected(id);

  const updatedName = isProtected 
    ? current.name 
    : (updates.name !== undefined ? updates.name.slice(0, MAX_PERSONA_NAME_LENGTH) : current.name);

  const resolvedVariations =
    updates.initiativeVariations !== undefined
      ? normalizeInitiativeVariations(updates.initiativeVariations)
      : normalizeInitiativeVariations(current.initiativeVariations);

  const basePrompts = normalizeSystemPrompts(current.systemPrompts, current.systemPrompt);
  const basePromptIndex = clampSystemPromptIndex(current.selectedSystemPromptIndex);
  const nextPromptIndex =
    updates.selectedSystemPromptIndex !== undefined
      ? clampSystemPromptIndex(updates.selectedSystemPromptIndex)
      : basePromptIndex;
  const nextPrompts: [string, string, string] =
    updates.systemPrompts !== undefined
      ? normalizeSystemPrompts(updates.systemPrompts, updates.systemPrompt ?? basePrompts[0])
      : ([...basePrompts] as [string, string, string]);
  if (updates.systemPrompt !== undefined && updates.systemPrompts === undefined) {
    nextPrompts[nextPromptIndex] = updates.systemPrompt;
  }
  const nextActivePrompt = nextPrompts[nextPromptIndex];

  const updated: PersonaPreset = {
    ...current,
    ...updates,
    name: updatedName,
    id: current.id,
    isBuiltIn: isProtected,
    systemPrompts: nextPrompts,
    selectedSystemPromptIndex: nextPromptIndex,
    systemPrompt: nextActivePrompt,
    colors: resolvePersonaColors(updates.colors ?? current.colors, current.id),
    wallpaper: updates.wallpaper !== undefined ? updates.wallpaper : (current.wallpaper ?? ''),
    wallpaperEffects: normalizeWallpaperEffects(
      updates.wallpaperEffects ?? current.wallpaperEffects
    ),
    isInitiativeEnabled: updates.isInitiativeEnabled ?? current.isInitiativeEnabled ?? false,
    isCountdownVoicesEnabled:
      updates.isCountdownVoicesEnabled ?? current.isCountdownVoicesEnabled ?? false,
    initiativeDelaySeconds: clampInitiativeDelay(
      updates.initiativeDelaySeconds ?? current.initiativeDelaySeconds
    ),
    initiativeVariations: resolvedVariations,
    initiativeMode: normalizeInitiativeMode(
      updates.initiativeMode ?? current.initiativeMode,
      resolvedVariations
    ),
    isAvatarContextEnabled:
      updates.isAvatarContextEnabled !== undefined
        ? Boolean(updates.isAvatarContextEnabled)
        : Boolean(current.isAvatarContextEnabled),
    isProactiveVideoEnabled:
      updates.isProactiveVideoEnabled !== undefined
        ? Boolean(updates.isProactiveVideoEnabled)
        : Boolean(current.isProactiveVideoEnabled),
  };

  all[index] = updated;
  saveAllPersonas(all);
  return updated;
}

export function createPersona(data: Omit<PersonaPreset, 'id' | 'isBuiltIn'>): PersonaPreset {
  const all = getAllPersonas();
  const newId = `persona-${Date.now()}`;
  const resolvedVariations = normalizeInitiativeVariations(data.initiativeVariations);
  const normalizedPrompts = normalizeSystemPrompts(data.systemPrompts, data.systemPrompt);
  const selectedPromptIndex = clampSystemPromptIndex(data.selectedSystemPromptIndex);
  const newPersona: PersonaPreset = {
    ...data,
    id: newId,
    name: data.name.slice(0, MAX_PERSONA_NAME_LENGTH),
    isBuiltIn: false,
    systemPrompts: normalizedPrompts,
    selectedSystemPromptIndex: selectedPromptIndex,
    systemPrompt: normalizedPrompts[selectedPromptIndex],
    isOpeningMessageEnabled: data.isOpeningMessageEnabled ?? false,
    openingMessage: data.openingMessage ?? '',
    pronunciations: Array.isArray(data.pronunciations) ? data.pronunciations : [],
    colors: resolvePersonaColors(data.colors),
    wallpaper: data.wallpaper ?? '',
    wallpaperEffects: normalizeWallpaperEffects(data.wallpaperEffects),
    isInitiativeEnabled: data.isInitiativeEnabled ?? false,
    isCountdownVoicesEnabled: data.isCountdownVoicesEnabled ?? false,
    initiativeDelaySeconds: clampInitiativeDelay(data.initiativeDelaySeconds),
    initiativeVariations: resolvedVariations,
    initiativeMode: normalizeInitiativeMode(data.initiativeMode, resolvedVariations),
    isAvatarContextEnabled: Boolean(data.isAvatarContextEnabled),
    isProactiveVideoEnabled: Boolean(data.isProactiveVideoEnabled),
  };

  const updated = [...all, newPersona];
  saveAllPersonas(updated);
  return newPersona;
}

export function deletePersona(id: string): boolean {
  if (!isDeletable(id)) return false;
  const all = getAllPersonas();
  const filtered = all.filter(p => p.id !== id);
  saveAllPersonas(filtered);
  return true;
}

export function syncActivePersona(id: string, updates: Partial<PersonaPreset>): void {
  updatePersona(id, updates);
}

// Deprecated compatibility wrappers
export function getCustomPresets(): PersonaPreset[] {
  return getAllPersonas().filter(p => isDeletable(p.id));
}

export function saveCustomPreset(preset: Omit<PersonaPreset, 'id' | 'isBuiltIn'>): PersonaPreset {
  return createPersona(preset);
}

export function deleteCustomPreset(id: string): void {
  deletePersona(id);
}
