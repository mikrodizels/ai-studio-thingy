import React, { useState, useEffect, useRef } from 'react';
import { useAppState } from '../lib/state';
import { 
  getAllPersonas, 
  saveAllPersonas,
  updatePersona, 
  createPersona, 
  deletePersona, 
  isNameProtected, 
  isDeletable, 
  MAX_PERSONA_NAME_LENGTH,
  SKIP_PROMPT_STORAGE_KEY,
  DEFAULT_SKIP_CONTINUATION_PROMPT,
  clampInitiativeDelay,
  normalizeInitiativeVariations,
  normalizeInitiativeMode,
  DEFAULT_WALLPAPER_EFFECTS,
  normalizeWallpaperEffects,
  MAX_SYSTEM_PROMPT_VARIANTS,
  clampSystemPromptIndex,
  normalizeSystemPrompts,
} from '../lib/presets';
import { PersonaPreset, PersonaColorTheme, PronunciationRule, AutopromptVariation, InitiativeMode, WallpaperEffects } from '../lib/types';
import { VoiceSelect, normalizeVoiceForModel } from './VoiceSelect';
import { ModelSelect } from './ModelSelect';
import { ThinkingSelect } from './ThinkingSelect';
import { PronunciationModal } from './PronunciationModal';
import { AutopromptVariationsModal } from './AutopromptVariationsModal';
import { BookLibraryIcon } from './BookLibraryIcon';
import { SkipPromptModal } from './SkipPromptModal';
import { PersonaColorModal } from './PersonaColorModal';
import { AvatarUploadField } from './AvatarUploadField';
import { WallpaperCropModal } from './WallpaperCropModal';
import { WallpaperEffectsModal } from './WallpaperEffectsModal';
import { WallpaperStage } from './WallpaperStage';
import { PersonaAvatar, isImageAvatar, sanitizeAvatarValue } from './PersonaAvatar';
import { getResolvedWallpaperUrlSync } from '../lib/imageUtils';
import {
  DEFAULT_CUSTOM_COLORS,
  hexToRgba,
  isLightSurface,
  resolvePersonaColors,
} from '../lib/colors';
import { X, Sparkles, Plus, Trash2, Check, Lock, Save, MessageSquare, MessageSquareOff, SlidersHorizontal, Timer, TimerOff, Volume2, VolumeX, Eye, EyeOff, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, Video } from 'lucide-react';
import {
  DEFAULT_LIVE_MODEL,
  isGemini4LiveModel,
  normalizeLiveModelId,
  normalizeThinkingLevelForModel,
} from '../lib/thinking';

interface PersonaModelControlsProps {
  voice: string;
  onVoiceChange: (voice: string) => void;
  model: string;
  onModelChange: (model: string) => void;
  thinkingLevel: string;
  onThinkingLevelChange: (level: string) => void;
  proactiveVideoEnabled?: boolean;
  onProactiveVideoChange?: (enabled: boolean) => void;
}

function PersonaModelControls({
  voice,
  onVoiceChange,
  model,
  onModelChange,
  thinkingLevel,
  onThinkingLevelChange,
  proactiveVideoEnabled = false,
  onProactiveVideoChange,
}: PersonaModelControlsProps) {
  const isGemini4 = isGemini4LiveModel(model);

  const handleModelSelect = (selected: string) => {
    onModelChange(selected);
    const nextThinking = normalizeThinkingLevelForModel(selected, thinkingLevel);
    if (nextThinking !== thinkingLevel) {
      onThinkingLevelChange(nextThinking);
    }
    const nextVoice = normalizeVoiceForModel(selected, voice);
    if (nextVoice !== voice) {
      onVoiceChange(nextVoice);
    }
  };

  return (
    <div className="flex flex-col gap-1.5 min-w-0">
      <div className="space-y-1.5">
        <div className="h-4 flex items-center">
          <label className="text-xs font-semibold text-text-secondary leading-4">Voice</label>
        </div>
        <VoiceSelect value={voice} model={model} onChange={onVoiceChange} compact />
      </div>

      <div className="space-y-1">
        <div className="h-4 flex items-center">
          <label className="text-xs font-semibold text-text-secondary leading-4">
            Model &amp; Thinking Level
          </label>
        </div>
        <div className="bg-[#231c30]/90 rounded-xl flex flex-col gap-0">
          <ModelSelect value={model} onChange={handleModelSelect} compact grouped />
          <ThinkingSelect
            model={model}
            value={thinkingLevel}
            onChange={onThinkingLevelChange}
            compact
            grouped
          />
        </div>
      </div>

      {isGemini4 && onProactiveVideoChange && (
        <div
          className="mt-1 flex items-center justify-between gap-2"
          title="Enables the model to choose whether to respond proactively to continuous video (such as Screen Share)."
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <Video size={13} className="text-accent shrink-0" />
            <label className="text-xs font-semibold text-text-secondary leading-4 truncate select-none">
              Proactive video
            </label>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={proactiveVideoEnabled}
            onClick={() => onProactiveVideoChange(!proactiveVideoEnabled)}
            title="Enables the model to choose whether to respond proactively to continuous video (such as Screen Share)."
            aria-label="Toggle Proactive video"
            className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
              proactiveVideoEnabled
                ? 'bg-accent/30 border-accent/60'
                : 'bg-[#231c30]/90 border-border hover:bg-[#2b223b]'
            }`}
          >
            <span
              className={`inline-block h-3.5 w-3.5 transform rounded-full transition-transform ${
                proactiveVideoEnabled
                  ? 'translate-x-[17px] bg-accent'
                  : 'translate-x-[2px] bg-text-secondary/70'
              }`}
            />
          </button>
        </div>
      )}
    </div>
  );
}

export function PersonaStudioModal({ onClose }: { onClose: () => void }) {
  const { 
    template,
    setTemplate,
    setSystemPrompt, 
    voice, 
    setVoice, 
    model, 
    setModel, 
    thinkingLevel, 
    setThinkingLevel,
    isOpeningMessageEnabled,
    setIsOpeningMessageEnabled,
    openingMessage,
    setOpeningMessage,
    setPronunciations,
    setIsInitiativeEnabled,
    setIsCountdownVoicesEnabled,
    setInitiativeMode,
    setInitiativeDelaySeconds,
    setInitiativeVariations,
    setIsPersonaAvatarContextEnabled,
    setIsProactiveVideoEnabled,
    skipContinuationPrompt,
    setSkipPrompt,
  } = useAppState();

  const [presets, setPresets] = useState<PersonaPreset[]>([]);
  const [selectedPreset, setSelectedPreset] = useState<PersonaPreset | null>(null);
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  const [newDraftKey, setNewDraftKey] = useState(0);

  // Unified form fields (shared by Edit Persona and Create New Persona)
  const [editName, setEditName] = useState('');
  const [editTagline, setEditTagline] = useState('');
  const [editAvatar, setEditAvatar] = useState('✨');
  const [editVoice, setEditVoice] = useState('Zephyr');
  const [editModel, setEditModel] = useState(DEFAULT_LIVE_MODEL);
  const [editThinkingLevel, setEditThinkingLevel] = useState('minimal');
  const [editProactiveVideoEnabled, setEditProactiveVideoEnabled] = useState(false);
  const [editPromptVariants, setEditPromptVariants] = useState<[string, string, string]>(['', '', '']);
  const [editPromptIndex, setEditPromptIndex] = useState<number>(0);
  const editPrompt = editPromptVariants[editPromptIndex] ?? '';
  const [editOpeningMessageEnabled, setEditOpeningMessageEnabled] = useState(false);
  const [editOpeningMessage, setEditOpeningMessage] = useState('');
  const [editPronunciations, setEditPronunciations] = useState<PronunciationRule[]>([]);
  const [editColors, setEditColors] = useState<PersonaColorTheme>({ ...DEFAULT_CUSTOM_COLORS });
  const [editWallpaper, setEditWallpaper] = useState('');
  const [editWallpaperEffects, setEditWallpaperEffects] = useState<WallpaperEffects>({
    ...DEFAULT_WALLPAPER_EFFECTS,
  });
  const [editInitiativeEnabled, setEditInitiativeEnabled] = useState(false);
  const [editCountdownVoicesEnabled, setEditCountdownVoicesEnabled] = useState(false);
  const [editInitiativeMode, setEditInitiativeMode] = useState<InitiativeMode>('automatic');
  const [editInitiativeDelay, setEditInitiativeDelay] = useState(5);
  const [editInitiativeDelayInput, setEditInitiativeDelayInput] = useState('5');
  const [editInitiativeVariations, setEditInitiativeVariations] = useState<AutopromptVariation[]>([]);
  const [editAvatarContextEnabled, setEditAvatarContextEnabled] = useState(false);

  const [statusNotice, setStatusNotice] = useState<{ text: string; tone: 'success' | 'error' } | null>(null);
  const [isSavingDefaults, setIsSavingDefaults] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isPronunciationModalOpen, setIsPronunciationModalOpen] = useState(false);
  const [isAutopromptModalOpen, setIsAutopromptModalOpen] = useState(false);
  const [isSkipPromptModalOpen, setIsSkipPromptModalOpen] = useState(false);
  const [isColorModalOpen, setIsColorModalOpen] = useState(false);
  const [isWallpaperEffectsModalOpen, setIsWallpaperEffectsModalOpen] = useState(false);
  const [pendingCropWallpaper, setPendingCropWallpaper] = useState<string | null>(null);

  const wallpaperFileInputRef = useRef<HTMLInputElement | null>(null);
  const selectedPresetIdRef = useRef<string | null>(null);
  const isCreatingNewRef = useRef<boolean>(false);
  const skipNextFormSyncRef = useRef<boolean>(false);
  const statusTimerRef = useRef<number | null>(null);

  useEffect(() => {
    isCreatingNewRef.current = isCreatingNew;
  }, [isCreatingNew]);

  const showFeedback = (text: string, tone: 'success' | 'error' = 'success') => {
    setStatusNotice({ text, tone });
    if (statusTimerRef.current !== null) {
      window.clearTimeout(statusTimerRef.current);
    }
    statusTimerRef.current = window.setTimeout(() => {
      setStatusNotice(null);
      statusTimerRef.current = null;
    }, 3500);
  };

  useEffect(() => {
    return () => {
      if (pendingCropWallpaper?.startsWith('blob:')) {
        URL.revokeObjectURL(pendingCropWallpaper);
      }
    };
  }, [pendingCropWallpaper]);

  const openWallpaperFilePicker = () => {
    if (wallpaperFileInputRef.current) {
      wallpaperFileInputRef.current.value = '';
      wallpaperFileInputRef.current.click();
    }
  };

  const handleWallpaperFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showFeedback('Please select a valid image file.', 'error');
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    setPendingCropWallpaper(objectUrl);
  };

  const handleCloseWallpaperCropModal = () => {
    setPendingCropWallpaper(null);
  };

  const handleEditWallpaperChange = (nextWallpaper: string) => {
    const isClearing = !nextWallpaper.trim();
    const nextEffects = isClearing
      ? { ...DEFAULT_WALLPAPER_EFFECTS }
      : editWallpaperEffects;
    setEditWallpaper(nextWallpaper);
    if (isClearing) {
      setEditWallpaperEffects({ ...DEFAULT_WALLPAPER_EFFECTS });
    }
    if (isCreatingNew || !selectedPreset) return;
    skipNextFormSyncRef.current = true;
    const updated = updatePersona(selectedPreset.id, {
      wallpaper: nextWallpaper,
      wallpaperEffects: nextEffects,
    });
    if (updated) {
      setSelectedPreset(updated);
      setPresets(prev => prev.map(item => (item.id === updated.id ? updated : item)));
    }
  };

  const handleEditWallpaperEffectsChange = (nextEffects: WallpaperEffects) => {
    const normalized = normalizeWallpaperEffects(nextEffects);
    setEditWallpaperEffects(normalized);
    if (isCreatingNew || !selectedPreset) return;
    skipNextFormSyncRef.current = true;
    const updated = updatePersona(selectedPreset.id, { wallpaperEffects: normalized });
    if (updated) {
      setSelectedPreset(updated);
      setPresets(prev => prev.map(item => (item.id === updated.id ? updated : item)));
    }
  };

  const handleApplyCroppedWallpaper = (croppedDataUrl: string) => {
    handleEditWallpaperChange(croppedDataUrl);
    if (!isCreatingNew) {
      showFeedback('Updated persona wallpaper!');
    }
    setPendingCropWallpaper(null);
  };

  const syncFormWithPreset = (p: PersonaPreset) => {
    const resolvedModel = normalizeLiveModelId(p.model);
    const resolvedThinking = normalizeThinkingLevelForModel(resolvedModel, p.thinkingLevel);
    const resolvedAvatar = p.avatar || '✨';
    selectedPresetIdRef.current = p.id;
    setSelectedPreset(p);
    setEditName(p.name);
    setEditTagline(p.tagline || '');
    setEditAvatar(resolvedAvatar);
    setEditVoice(normalizeVoiceForModel(resolvedModel, p.voice));
    setEditModel(resolvedModel);
    setEditThinkingLevel(resolvedThinking);
    setEditProactiveVideoEnabled(Boolean(p.isProactiveVideoEnabled));
    const resolvedPrompts = normalizeSystemPrompts(p.systemPrompts, p.systemPrompt);
    const resolvedPromptIndex = clampSystemPromptIndex(p.selectedSystemPromptIndex);
    resolvedPrompts[resolvedPromptIndex] = p.systemPrompt ?? resolvedPrompts[resolvedPromptIndex];
    setEditPromptVariants(resolvedPrompts);
    setEditPromptIndex(resolvedPromptIndex);
    setEditOpeningMessageEnabled(p.isOpeningMessageEnabled ?? false);
    setEditOpeningMessage(p.openingMessage ?? '');
    setEditPronunciations(p.pronunciations ? p.pronunciations.map(r => ({ ...r })) : []);
    setEditColors(resolvePersonaColors(p.colors, p.id));
    setEditWallpaper(p.wallpaper ?? '');
    setEditWallpaperEffects(normalizeWallpaperEffects(p.wallpaperEffects));
    const resolvedDelay = clampInitiativeDelay(p.initiativeDelaySeconds);
    const resolvedVariations = normalizeInitiativeVariations(p.initiativeVariations).map(v => ({ ...v }));
    setEditInitiativeEnabled(p.isInitiativeEnabled ?? false);
    setEditCountdownVoicesEnabled(p.isCountdownVoicesEnabled ?? false);
    setEditInitiativeMode(normalizeInitiativeMode(p.initiativeMode, resolvedVariations));
    setEditInitiativeDelay(resolvedDelay);
    setEditInitiativeDelayInput(String(resolvedDelay));
    setEditInitiativeVariations(resolvedVariations);
    setEditAvatarContextEnabled(Boolean(p.isAvatarContextEnabled) && isImageAvatar(resolvedAvatar));
  };

  const handleEditColorsChange = (nextColors: PersonaColorTheme) => {
    setEditColors(nextColors);
    if (isCreatingNew || !selectedPreset) return;
    skipNextFormSyncRef.current = true;
    const updated = updatePersona(selectedPreset.id, { colors: nextColors });
    if (updated) {
      setSelectedPreset(updated);
      setPresets(prev => prev.map(item => (item.id === updated.id ? updated : item)));
    }
  };

  const handleEditPromptTextChange = (nextText: string) => {
    setEditPromptVariants(prev => {
      const next = [...prev] as [string, string, string];
      next[editPromptIndex] = nextText;
      return next;
    });
  };

  const handleSwapEditPromptVariant = (targetIndex: number) => {
    const clamped = clampSystemPromptIndex(targetIndex);
    if (clamped === editPromptIndex) return;
    setEditPromptIndex(clamped);
    if (isCreatingNew || !selectedPreset) return;
    skipNextFormSyncRef.current = true;
    const updated = updatePersona(selectedPreset.id, { selectedSystemPromptIndex: clamped });
    if (updated) {
      setSelectedPreset(updated);
      setPresets(prev => prev.map(item => (item.id === updated.id ? updated : item)));
      if (template === updated.id) {
        setSystemPrompt(editPromptVariants[clamped] ?? updated.systemPrompt);
      }
    }
  };

  const loadAllPresets = (targetId?: string, preserveUnsavedForm = false) => {
    const all = getAllPersonas();
    setPresets(all);
    const activeTargetId = targetId || selectedPresetIdRef.current;
    const toSelect = activeTargetId
      ? all.find(p => p.id === activeTargetId)
      : (all.find(p => p.id === template) || all[0]);
    
    if (toSelect) {
      if (preserveUnsavedForm) {
        selectedPresetIdRef.current = toSelect.id;
        setSelectedPreset(toSelect);
      } else {
        syncFormWithPreset(toSelect);
      }
    } else if (all.length > 0) {
      syncFormWithPreset(all[0]);
    }
  };

  useEffect(() => {
    loadAllPresets();

    const handleStorageChange = () => {
      const shouldPreserve = skipNextFormSyncRef.current || isCreatingNewRef.current;
      skipNextFormSyncRef.current = false;
      loadAllPresets(undefined, shouldPreserve);
    };
    window.addEventListener('persona-storage-change', handleStorageChange);
    return () => {
      window.removeEventListener('persona-storage-change', handleStorageChange);
    };
  }, []);

  const applyPersonaToAppState = (persona: PersonaPreset) => {
    setTemplate(persona.id);
    setSystemPrompt(persona.systemPrompt);
    setVoice(normalizeVoiceForModel(persona.model, persona.voice));
    setModel(persona.model);
    setThinkingLevel(normalizeThinkingLevelForModel(persona.model, persona.thinkingLevel));
    setIsOpeningMessageEnabled(persona.isOpeningMessageEnabled ?? false);
    setOpeningMessage(persona.openingMessage ?? '');
    setPronunciations(persona.pronunciations ? persona.pronunciations.map(r => ({ ...r })) : []);
    const personaVars = normalizeInitiativeVariations(persona.initiativeVariations);
    setIsInitiativeEnabled(persona.isInitiativeEnabled ?? false);
    setIsCountdownVoicesEnabled(persona.isCountdownVoicesEnabled ?? false);
    setInitiativeMode(normalizeInitiativeMode(persona.initiativeMode, personaVars));
    setInitiativeDelaySeconds(clampInitiativeDelay(persona.initiativeDelaySeconds));
    setInitiativeVariations(personaVars);
    setIsPersonaAvatarContextEnabled(
      Boolean(persona.isAvatarContextEnabled) && isImageAvatar(persona.avatar)
    );
    setIsProactiveVideoEnabled(Boolean(persona.isProactiveVideoEnabled));
  };

  const startCreatingNewPersona = () => {
    const initialModel = normalizeLiveModelId(model);
    setIsCreatingNew(true);
    setNewDraftKey(prev => prev + 1);
    setShowDeleteConfirm(false);
    setIsPronunciationModalOpen(false);
    setIsAutopromptModalOpen(false);
    setIsColorModalOpen(false);
    setIsWallpaperEffectsModalOpen(false);
    setPendingCropWallpaper(null);

    setEditName('');
    setEditTagline('');
    setEditAvatar('');
    setEditAvatarContextEnabled(false);
    setEditVoice(normalizeVoiceForModel(initialModel, voice));
    setEditModel(initialModel);
    setEditThinkingLevel(normalizeThinkingLevelForModel(initialModel, thinkingLevel));
    setEditProactiveVideoEnabled(false);
    setEditPromptVariants(['', '', '']);
    setEditPromptIndex(0);
    setEditOpeningMessageEnabled(false);
    setEditOpeningMessage('');
    setEditPronunciations([]);
    setEditColors({ ...DEFAULT_CUSTOM_COLORS });
    setEditWallpaper('');
    setEditWallpaperEffects({ ...DEFAULT_WALLPAPER_EFFECTS });
    setEditInitiativeEnabled(false);
    setEditCountdownVoicesEnabled(false);
    setEditInitiativeMode('automatic');
    setEditInitiativeDelay(5);
    setEditInitiativeDelayInput('5');
    setEditInitiativeVariations([]);
  };

  const cancelCreatingNewPersona = () => {
    setIsCreatingNew(false);
    setShowDeleteConfirm(false);
    setIsPronunciationModalOpen(false);
    setIsAutopromptModalOpen(false);
    setIsColorModalOpen(false);
    setIsWallpaperEffectsModalOpen(false);
    setPendingCropWallpaper(null);
    if (selectedPreset) {
      syncFormWithPreset(selectedPreset);
    }
  };

  const handleSelectPreset = (p: PersonaPreset) => {
    setIsCreatingNew(false);
    setShowDeleteConfirm(false);
    setIsPronunciationModalOpen(false);
    setIsAutopromptModalOpen(false);
    setIsColorModalOpen(false);
    setIsWallpaperEffectsModalOpen(false);
    setPendingCropWallpaper(null);
    syncFormWithPreset(p);
    applyPersonaToAppState(p);
  };

  const buildFormPersonaPayload = (resolvedName: string, resolvedTagline: string): Omit<PersonaPreset, 'id' | 'isBuiltIn'> => {
    const clampedDelay = clampInitiativeDelay(editInitiativeDelay);
    const cleanedVariations = normalizeInitiativeVariations(editInitiativeVariations).map(v => ({ ...v }));
    return {
      name: resolvedName,
      tagline: resolvedTagline,
      avatar: sanitizeAvatarValue(editAvatar),
      isAvatarContextEnabled: editAvatarContextEnabled && isImageAvatar(editAvatar),
      voice: normalizeVoiceForModel(editModel, editVoice),
      model: editModel,
      thinkingLevel: normalizeThinkingLevelForModel(editModel, editThinkingLevel),
      isProactiveVideoEnabled: editProactiveVideoEnabled,
      systemPrompts: editPromptVariants,
      selectedSystemPromptIndex: editPromptIndex,
      systemPrompt: editPrompt,
      isOpeningMessageEnabled: editOpeningMessageEnabled,
      openingMessage: editOpeningMessage,
      pronunciations: editPronunciations.map(r => ({ ...r })),
      colors: editColors,
      wallpaper: editWallpaper,
      wallpaperEffects: normalizeWallpaperEffects(editWallpaperEffects),
      isInitiativeEnabled: editInitiativeEnabled,
      isCountdownVoicesEnabled: editCountdownVoicesEnabled,
      initiativeMode: normalizeInitiativeMode(editInitiativeMode, cleanedVariations),
      initiativeDelaySeconds: clampedDelay,
      initiativeVariations: cleanedVariations,
    };
  };

  const handleSaveSelectedEdits = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedPreset) return;

    const trimmedName = editName.trim().slice(0, MAX_PERSONA_NAME_LENGTH);
    if (!isNameProtected(selectedPreset.id) && !trimmedName) return;

    const resolvedName = isNameProtected(selectedPreset.id) ? selectedPreset.name : trimmedName;
    const updated = updatePersona(selectedPreset.id, buildFormPersonaPayload(resolvedName, editTagline.trim()));

    if (updated) {
      // If the edited persona is the currently active agent, synchronize app state in real time!
      if (template === updated.id) {
        applyPersonaToAppState(updated);
      }

      loadAllPresets(updated.id);
      showFeedback(`Saved changes to "${updated.name}"!`);
    }
  };

  const handleCreateNewPersona = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmedName = editName.trim().slice(0, MAX_PERSONA_NAME_LENGTH);
    if (!trimmedName) return;

    const saved = createPersona(
      buildFormPersonaPayload(trimmedName, editTagline.trim() || 'Custom character persona')
    );

    setIsCreatingNew(false);
    loadAllPresets(saved.id);
    applyPersonaToAppState(saved);
    showFeedback(`Created persona "${saved.name}"!`);
  };

  const handleConfirmDelete = () => {
    if (!selectedPreset || !isDeletable(selectedPreset.id)) return;
    const deletedId = selectedPreset.id;
    const deletedName = selectedPreset.name;

    deletePersona(deletedId);
    const remaining = getAllPersonas();

    if (remaining.length > 0 && (template === deletedId || selectedPreset.id === deletedId)) {
      applyPersonaToAppState(remaining[0]);
    }

    setShowDeleteConfirm(false);
    loadAllPresets(remaining[0]?.id);
    showFeedback(`Deleted "${deletedName}"`);
  };

  const isSelectedProtected = selectedPreset ? isNameProtected(selectedPreset.id) : false;

  const hasUnsavedChanges = selectedPreset
    ? (() => {
        const baseModel = normalizeLiveModelId(selectedPreset.model);
        const baseThinking = normalizeThinkingLevelForModel(baseModel, selectedPreset.thinkingLevel);
        const currentThinking = normalizeThinkingLevelForModel(editModel, editThinkingLevel);

        const basePronunciations = selectedPreset.pronunciations ?? [];
        const pronunciationsChanged =
          editPronunciations.length !== basePronunciations.length ||
          editPronunciations.some((rule, idx) => {
            const baseRule = basePronunciations[idx];
            return (
              !baseRule ||
              rule.id !== baseRule.id ||
              rule.phrase !== baseRule.phrase ||
              rule.pronunciation !== baseRule.pronunciation
            );
          });

        const baseDelay = clampInitiativeDelay(selectedPreset.initiativeDelaySeconds);
        const baseVariations = normalizeInitiativeVariations(selectedPreset.initiativeVariations);
        const baseMode = normalizeInitiativeMode(selectedPreset.initiativeMode, baseVariations);
        const currentVariations = normalizeInitiativeVariations(editInitiativeVariations);
        const initiativeVariationsChanged =
          currentVariations.length !== baseVariations.length ||
          currentVariations.some((v, idx) => {
            const baseV = baseVariations[idx];
            return (
              !baseV ||
              v.id !== baseV.id ||
              (v.name || '') !== (baseV.name || '') ||
              v.text !== baseV.text ||
              v.isActive !== baseV.isActive
            );
          });

        const basePrompts = normalizeSystemPrompts(selectedPreset.systemPrompts, selectedPreset.systemPrompt);
        const basePromptIndex = clampSystemPromptIndex(selectedPreset.selectedSystemPromptIndex);
        const promptsChanged =
          editPromptIndex !== basePromptIndex ||
          editPromptVariants.some((promptText, idx) => promptText !== basePrompts[idx]);

        return (
          (!isSelectedProtected && editName !== selectedPreset.name) ||
          editTagline !== (selectedPreset.tagline || '') ||
          sanitizeAvatarValue(editAvatar) !== sanitizeAvatarValue(selectedPreset.avatar) ||
          editVoice !== normalizeVoiceForModel(baseModel, selectedPreset.voice) ||
          editModel !== baseModel ||
          currentThinking !== baseThinking ||
          editProactiveVideoEnabled !== Boolean(selectedPreset.isProactiveVideoEnabled) ||
          promptsChanged ||
          editOpeningMessageEnabled !== (selectedPreset.isOpeningMessageEnabled ?? false) ||
          editOpeningMessage !== (selectedPreset.openingMessage ?? '') ||
          pronunciationsChanged ||
          editWallpaper !== (selectedPreset.wallpaper ?? '') ||
          editInitiativeEnabled !== (selectedPreset.isInitiativeEnabled ?? false) ||
          editCountdownVoicesEnabled !== (selectedPreset.isCountdownVoicesEnabled ?? false) ||
          editInitiativeMode !== baseMode ||
          clampInitiativeDelay(editInitiativeDelay) !== baseDelay ||
          initiativeVariationsChanged ||
          (editAvatarContextEnabled && isImageAvatar(editAvatar)) !==
            (Boolean(selectedPreset.isAvatarContextEnabled) && isImageAvatar(selectedPreset.avatar))
        );
      })()
    : false;

  const canSaveEdits =
    hasUnsavedChanges &&
    (isSelectedProtected || editName.trim().length > 0);

  const hasLibraryVariations = editInitiativeVariations.length > 0;
  const activeVariationsCount = editInitiativeVariations.filter(
    v => v.isActive && v.text.trim().length > 0
  ).length;
  const activeVariationsLabel = !hasLibraryVariations
    ? 'Empty'
    : `${activeVariationsCount} ${activeVariationsCount === 1 ? 'variation' : 'variations'}`;
  const handleEditInitiativeVariationsChange = (nextVariations: AutopromptVariation[]) => {
    setEditInitiativeVariations(nextVariations);
    if (nextVariations.length === 0) {
      setEditInitiativeMode('automatic');
    }
  };
  const stepEditInitiativeDelay = (delta: number) => {
    const parsed = parseInt(editInitiativeDelayInput, 10);
    const current = Number.isNaN(parsed) ? editInitiativeDelay : parsed;
    const next = clampInitiativeDelay(current + delta);
    setEditInitiativeDelay(next);
    setEditInitiativeDelayInput(String(next));
  };
  const libraryManageButton = (
    <button
      type="button"
      onClick={() => setIsAutopromptModalOpen(true)}
      className="w-24 h-8 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer border whitespace-nowrap shrink-0 bg-accent/20 border-accent/40 text-accent hover:bg-accent/30"
      title="Open Autoprompt Variation Library"
    >
      <BookLibraryIcon size={14} className="shrink-0 -translate-y-[0.5px]" />
      <span className="leading-none">Manage</span>
    </button>
  );

  const handleSaveAsDefaults = async () => {
    if (isSavingDefaults) return;
    setIsSavingDefaults(true);

    try {
      // Persist any pending changes in the open editor first so nothing is left behind
      if (!isCreatingNew && selectedPreset && canSaveEdits) {
        const trimmedName = editName.trim().slice(0, MAX_PERSONA_NAME_LENGTH);
        if (isNameProtected(selectedPreset.id) || trimmedName) {
          const resolvedName = isNameProtected(selectedPreset.id) ? selectedPreset.name : trimmedName;
          const savedCurrent = updatePersona(
            selectedPreset.id,
            buildFormPersonaPayload(resolvedName, editTagline.trim())
          );
          if (savedCurrent && template === savedCurrent.id) {
            applyPersonaToAppState(savedCurrent);
          }
        }
      }

      const appStore = useAppState.getState();
      const personasPayload = getAllPersonas();

      let skipPromptPayload: { continuationPrompt: string } | null = null;
      try {
        const rawSkip = localStorage.getItem(SKIP_PROMPT_STORAGE_KEY);
        if (rawSkip) {
          const parsedSkip = JSON.parse(rawSkip);
          if (typeof parsedSkip?.continuationPrompt === 'string' && parsedSkip.continuationPrompt.trim()) {
            skipPromptPayload = { continuationPrompt: parsedSkip.continuationPrompt };
          }
        } else if (
          appStore.skipContinuationPrompt.trim() &&
          appStore.skipContinuationPrompt.trim() !== DEFAULT_SKIP_CONTINUATION_PROMPT.trim()
        ) {
          skipPromptPayload = { continuationPrompt: appStore.skipContinuationPrompt };
        }
      } catch (e) {}

      const voiceCommandsPayload = {
        isEnabled: appStore.isVoiceCommandsEnabled,
        hardResetKeywords: appStore.voiceCommandHardReset,
      };

      const fullPayload = {
        personas: personasPayload,
        user: {
          name: appStore.userName,
          info: appStore.userInfo,
          avatar: appStore.userAvatar,
          colors: appStore.userColors,
          isInfoEnabled: appStore.isUserInfoEnabled,
          isAvatarContextEnabled: appStore.isUserAvatarContextEnabled,
        },
        skipPrompt: skipPromptPayload,
        voiceCommands: voiceCommandsPayload,
        replyBlacklist: appStore.replyBlacklist,
        tools: appStore.tools,
      };

      const res = await fetch('/api/dev/save-defaults', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(fullPayload),
      });

      const data = await res.json().catch(() => null);

      if (res.ok && data?.ok) {
        if (Array.isArray(data.personas) && data.personas.length > 0) {
          const mergedPersonas = data.personas.map((returnedPersona: PersonaPreset) => {
            const localMatch = personasPayload.find((p) => p.id === returnedPersona.id);
            if (!localMatch) return returnedPersona;
            return {
              ...returnedPersona,
              avatar:
                typeof returnedPersona.avatar === 'string' && returnedPersona.avatar.startsWith('data:image/')
                  ? returnedPersona.avatar
                  : typeof localMatch.avatar === 'string' && localMatch.avatar.startsWith('data:image/')
                    ? localMatch.avatar
                    : returnedPersona.avatar,
              wallpaper:
                typeof returnedPersona.wallpaper === 'string' && returnedPersona.wallpaper.startsWith('data:image/')
                  ? returnedPersona.wallpaper
                  : typeof localMatch.wallpaper === 'string' && localMatch.wallpaper.startsWith('data:image/')
                    ? localMatch.wallpaper
                    : returnedPersona.wallpaper,
            };
          });
          saveAllPersonas(mergedPersonas);
          loadAllPresets(selectedPresetIdRef.current || undefined);
        }
        if (data.user) {
          if (typeof data.user.avatar === 'string') {
            const preservedAvatar =
              !data.user.avatar.startsWith('data:image/') && appStore.userAvatar.startsWith('data:image/')
                ? appStore.userAvatar
                : data.user.avatar;
            appStore.setUserAvatar(preservedAvatar);
          }
          if (data.user.colors && typeof data.user.colors === 'object') {
            appStore.setUserColors(data.user.colors);
          }
          if (typeof data.user.isAvatarContextEnabled === 'boolean') {
            appStore.setIsUserAvatarContextEnabled(data.user.isAvatarContextEnabled);
          }
        }
        showFeedback(`Saved ${data.personaCount ?? personasPayload.length} personas & user settings as defaults!`);
        return;
      }

      if (res.status === 403 || res.status === 404 || data?.fallbackDownload) {
        const blob = new Blob([JSON.stringify(fullPayload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `persona-defaults-backup-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
        showFeedback('Read-only build — downloaded defaults backup JSON');
        return;
      }

      showFeedback(data?.error || 'Failed to save app defaults.', 'error');
    } catch (err: any) {
      showFeedback(err?.message || 'Failed to save app defaults.', 'error');
    } finally {
      setIsSavingDefaults(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 z-50">
      <div className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-[1346px] max-w-[calc(100vw-2rem)] h-[740px] max-h-[calc(100vh-2rem)] flex flex-col md:flex-row shadow-2xl overflow-hidden">
        {/* Left Column: Header + Personas List */}
        <div className="w-full md:w-80 shrink-0 border-b md:border-b-0 md:border-r border-[#ffffff10] flex flex-col bg-[#201a2c] overflow-hidden">
          {/* Header (matched to left column width) */}
          <div className="px-4 h-[63px] flex items-center justify-between gap-2 border-b border-[#ffffff10] bg-[#231e30] shrink-0">
            <h2 className="text-[17px] font-bold text-text-primary flex items-center gap-2 whitespace-nowrap min-w-0">
              <Sparkles className="text-accent shrink-0" size={19} />
              <span className="truncate">Persona Studio</span>
            </h2>
            <button
              type="button"
              onClick={handleSaveAsDefaults}
              disabled={isSavingDefaults}
              title="Integrate all current local personas, images, user profile (name, info & avatar), colors, prompts & settings as built-in app defaults"
              className="w-24 h-8 mr-[6px] px-2 bg-accent/15 hover:bg-accent/25 border border-accent/35 text-accent rounded-xl text-xs font-semibold flex items-center justify-center cursor-pointer transition-colors whitespace-nowrap shrink-0 disabled:opacity-60 disabled:cursor-wait"
            >
              <span className="leading-none">{isSavingDefaults ? 'Saving...' : 'Set Defaults'}</span>
            </button>
          </div>

          {statusNotice && (
            <div
              className={`border-b text-xs py-2 px-4 flex items-center gap-2 shrink-0 ${
                statusNotice.tone === 'error'
                  ? 'bg-red-500/20 border-red-500/30 text-red-300'
                  : 'bg-emerald-500/20 border-emerald-500/30 text-emerald-300'
              }`}
            >
              {statusNotice.tone === 'error' ? <X size={14} className="shrink-0" /> : <Check size={14} className="shrink-0" />}
              <span className="truncate">{statusNotice.text}</span>
            </div>
          )}

          {/* Preset list */}
          <div className="flex-1 overflow-y-auto pt-1.5 px-4 pb-4 bg-[#201a2c]">
            <div className="flex items-center justify-between gap-3 mb-1.5">
              <span className="text-xs font-bold text-accent whitespace-nowrap shrink-0">
                Personas ({presets.length})
              </span>
              <button
                type="button"
                onClick={startCreatingNewPersona}
                className="w-24 h-8 px-2 bg-accent/20 border border-accent/40 text-accent hover:bg-accent/30 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap shrink-0"
              >
                <Plus size={14} className="shrink-0 -translate-y-[0.5px]" />
                <span className="leading-none">New</span>
              </button>
            </div>

            {presets.map(p => {
              const isSelected = selectedPreset?.id === p.id && !isCreatingNew;
              const isCurrent = template === p.id;
              const cardColors = resolvePersonaColors(isSelected ? editColors : p.colors, p.id);
              const cardIsLight = isLightSurface(cardColors.bubbleColor, cardColors.bubbleOpacity);

              return (
                <div
                  key={p.id}
                  onClick={() => handleSelectPreset(p)}
                  style={{
                    backgroundColor: hexToRgba(cardColors.bubbleColor, cardColors.bubbleOpacity),
                  }}
                  className={`p-3 rounded-2xl cursor-pointer border transition-all flex items-start gap-3 relative group mb-2 last:mb-0 ${
                    isSelected
                      ? 'border-accent/80 shadow-md ring-1 ring-accent/50'
                      : cardIsLight
                        ? 'border-black/15 hover:border-black/30'
                        : 'border-white/10 hover:border-white/25'
                  }`}
                >
                  <div className="w-11 h-11 text-2xl leading-none shrink-0 bg-black/30 rounded-xl flex items-center justify-center overflow-hidden">
                    <PersonaAvatar avatar={p.avatar} alt={p.name} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-1">
                      <h4
                        className="text-sm font-semibold truncate"
                        style={{ color: cardColors.nameColor }}
                      >
                        {p.name}
                      </h4>
                    </div>
                    <p
                      className="text-[11px] truncate mt-0.5"
                      title={p.tagline}
                      style={{ color: cardColors.textColor }}
                    >
                      {p.tagline || 'No description'}
                    </p>
                    <div
                      className={`flex items-center justify-between gap-2 mt-1 min-h-[16px] text-[10px] ${
                        cardIsLight ? 'text-black/70 font-medium' : 'text-text-secondary/80'
                      }`}
                    >
                      <span>{isNameProtected(p.id) ? 'Core' : 'Custom'}</span>
                      {isCurrent && (
                        <span
                          className={`text-[9px] uppercase px-1.5 py-0.5 rounded-full border font-bold shrink-0 leading-none ${
                            cardIsLight
                              ? 'bg-emerald-950/20 border-emerald-900/35 text-emerald-950'
                              : 'bg-emerald-500/15 border-emerald-500/30 text-emerald-400'
                          }`}
                        >
                          Selected
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right Column: Details / Create Form + Expanded Empty Space + Top-Right Close Button */}
        <div className="flex-1 bg-[#251f33] relative flex flex-col min-w-0 overflow-hidden">
          <button
            type="button"
            onClick={onClose}
            className="absolute top-4 right-6 z-10 w-[30px] h-[30px] flex items-center justify-center text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
            aria-label="Close Persona Studio"
          >
            <X size={16} />
          </button>

          <div className="flex-1 overflow-y-auto pt-5 pl-6 pr-16 pb-6">
          <div className="w-full max-w-[946px]">
            {(isCreatingNew || selectedPreset) ? (() => {
              const isNameLocked = !isCreatingNew && isSelectedProtected;
              const canSubmitForm = isCreatingNew ? editName.trim().length > 0 : canSaveEdits;
              return (
              <form
                onSubmit={isCreatingNew ? handleCreateNewPersona : handleSaveSelectedEdits}
                className="grid grid-cols-1 md:grid-cols-[minmax(0,718px)_calc(6rem*1920/870)] gap-x-4 gap-y-1.5"
              >
                {/* Square Avatar on left, Full Name + Theme Colors + Avatar Context + Action Buttons on top right, Description below */}
                <div className="md:col-start-1 md:row-start-1 flex gap-4 items-stretch">
                  <AvatarUploadField
                    resetKey={isCreatingNew ? `new-${newDraftKey}` : selectedPreset?.id}
                    value={editAvatar}
                    onChange={(nextAvatar) => {
                      setEditAvatar(nextAvatar);
                      if (!isImageAvatar(nextAvatar)) {
                        setEditAvatarContextEnabled(false);
                      }
                    }}
                    alt={`${editName || (isCreatingNew ? 'New persona' : 'Persona')} avatar`}
                    headerMode="edit-link"
                    onInvalidFile={(msg) => showFeedback(msg, 'error')}
                  />

                  <div className="flex-1 min-w-0 flex flex-col justify-between">
                    <div className="flex items-end justify-between gap-2">
                      <div className="flex items-end gap-2 min-w-0 flex-1">
                        <div className="flex-1 min-w-[140px]">
                          <div className="flex items-center justify-between h-4 mb-1.5">
                            <div className="flex items-center gap-1 leading-4">
                              <label className="text-xs font-semibold text-text-secondary leading-4">
                                Full Name
                              </label>
                              {isNameLocked && (
                                <Lock size={11} className="text-text-secondary/70 shrink-0" />
                              )}
                            </div>
                            {!isNameLocked && (
                              <span className="text-[10px] text-text-secondary font-mono leading-none">
                                {editName.length}/{MAX_PERSONA_NAME_LENGTH}
                              </span>
                            )}
                          </div>
                          <input
                            type="text"
                            value={editName}
                            disabled={isNameLocked}
                            maxLength={MAX_PERSONA_NAME_LENGTH}
                            onChange={e => setEditName(e.target.value.slice(0, MAX_PERSONA_NAME_LENGTH))}
                            style={{ color: editColors.nameColor }}
                            className={`block w-full border rounded-xl px-3.5 py-2 text-xs font-medium focus:outline-none ${
                              isNameLocked
                                ? 'bg-bg-input/40 border-white/5 cursor-not-allowed'
                                : 'bg-bg-input border-border focus:border-accent'
                            }`}
                            placeholder="Persona Name"
                            title={isNameLocked ? "Core built-in name cannot be renamed" : "Persona Name"}
                          />
                        </div>

                        <div className="shrink-0 flex flex-col">
                          <div className="h-4 flex items-center mb-1.5">
                            <label className="text-xs font-semibold text-text-secondary leading-4 whitespace-nowrap">
                              Theme Colors
                            </label>
                          </div>
                          <button
                            type="button"
                            onClick={() => setIsColorModalOpen(true)}
                            className="w-24 h-[34px] rounded-xl border border-border hover:border-accent/60 overflow-hidden grid grid-cols-3 p-0 transition-colors shrink-0 cursor-pointer"
                            title="Customize persona colors"
                            aria-label="Customize persona theme colors"
                          >
                            <span
                              className="h-full block"
                              style={{ backgroundColor: editColors.nameColor }}
                            />
                            <span
                              className="h-full block"
                              style={{ backgroundColor: editColors.textColor }}
                            />
                            <span
                              className="h-full block"
                              style={{ backgroundColor: editColors.bubbleColor }}
                            />
                          </button>
                        </div>

                        <div className="shrink-0 flex flex-col">
                          <div className="h-4 flex items-center mb-1.5">
                            <label className="text-xs font-semibold text-text-secondary leading-4 whitespace-nowrap">
                              Avatar Context
                            </label>
                          </div>
                          <button
                            type="button"
                            disabled={!isImageAvatar(editAvatar)}
                            onClick={() => setEditAvatarContextEnabled(prev => !prev)}
                            className={`w-24 h-[34px] px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors border whitespace-nowrap shrink-0 ${
                              !isImageAvatar(editAvatar)
                                ? 'border-white/10 bg-white/5 text-text-secondary/40 cursor-not-allowed opacity-50'
                                : editAvatarContextEnabled
                                  ? 'border-accent/40 bg-accent/20 text-accent shadow-xs cursor-pointer'
                                  : 'border-white/10 bg-white/5 text-text-secondary hover:text-text-primary cursor-pointer'
                            }`}
                            title={
                              !isImageAvatar(editAvatar)
                                ? 'Upload an image avatar first'
                                : editAvatarContextEnabled
                                  ? 'Persona avatar image included in AI context (Click to turn off)'
                                  : 'Persona avatar image excluded from AI context (Click to turn on)'
                            }
                          >
                            {editAvatarContextEnabled && isImageAvatar(editAvatar) ? (
                              <Eye size={13} className="shrink-0" />
                            ) : (
                              <EyeOff size={13} className="shrink-0" />
                            )}
                            <span className="leading-none">
                              {editAvatarContextEnabled && isImageAvatar(editAvatar) ? 'On' : 'Off'}
                            </span>
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {isCreatingNew ? (
                          <button
                            type="button"
                            onClick={cancelCreatingNewPersona}
                            className="w-24 h-[34px] px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 border border-white/10 bg-white/5 text-text-secondary hover:text-text-primary hover:bg-white/10 cursor-pointer"
                            title="Cancel creating new persona"
                          >
                            <X size={13} className="shrink-0" />
                            <span className="leading-none">Cancel</span>
                          </button>
                        ) : !isSelectedProtected ? (
                          <button
                            type="button"
                            onClick={() => setShowDeleteConfirm(true)}
                            className="w-24 h-[34px] px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 bg-red-500/15 border border-red-500/30 text-red-400 hover:bg-red-500/25 cursor-pointer"
                            title="Delete this persona"
                          >
                            <Trash2 size={13} className="shrink-0" />
                            <span className="leading-none">Delete</span>
                          </button>
                        ) : (
                          <div className="w-24 h-[34px] shrink-0" aria-hidden="true" />
                        )}
                        <button
                          type="submit"
                          disabled={!canSubmitForm}
                          className={`w-24 h-[34px] px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                            canSubmitForm
                              ? 'bg-accent/20 border border-accent/40 text-accent hover:bg-accent/30 cursor-pointer'
                              : 'bg-white/5 border border-white/10 text-text-secondary/40 cursor-not-allowed opacity-50'
                          }`}
                          title={
                            isCreatingNew
                              ? editName.trim()
                                ? 'Create and save new persona'
                                : 'Enter a persona name to save'
                              : canSaveEdits
                                ? 'Save changes to this persona'
                                : 'No unsaved changes'
                          }
                        >
                          <Save size={13} className="shrink-0" />
                          <span className="leading-none">Save</span>
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="h-4 flex items-center mb-1.5">
                        <label className="text-xs font-semibold text-text-secondary leading-4">Short Description</label>
                      </div>
                      <input
                        type="text"
                        value={editTagline}
                        onChange={e => setEditTagline(e.target.value)}
                        placeholder="e.g. 22-year-old sassy, teasing valley-girl bully"
                        style={{ color: editColors.textColor }}
                        className="block w-full bg-bg-input border border-border rounded-xl px-3.5 py-2 text-xs font-medium focus:outline-none focus:border-accent"
                      />
                    </div>
                  </div>

                </div>

                {/* Wallpaper button + proportional preview box in right-side space */}
                <div className="md:col-start-2 md:row-start-1 shrink-0 flex flex-col">
                  <div className="h-4 flex items-center mb-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        editWallpaper.trim()
                          ? setIsWallpaperEffectsModalOpen(true)
                          : openWallpaperFilePicker()
                      }
                      className="text-xs font-semibold text-accent hover:text-accent/80 hover:underline leading-4 cursor-pointer whitespace-nowrap transition-colors"
                      title={
                        editWallpaper.trim()
                          ? 'Adjust wallpaper effects or replace image'
                          : 'Upload custom wallpaper image (1920 × 870)'
                      }
                    >
                      Wallpaper
                    </button>
                  </div>
                  <div
                    onClick={() => {
                      if (editWallpaper.trim()) setIsWallpaperEffectsModalOpen(true);
                    }}
                    className={`relative h-24 bg-bg-input border border-border rounded-2xl overflow-hidden shrink-0 ${
                      editWallpaper.trim() ? 'cursor-pointer' : ''
                    }`}
                    style={{ aspectRatio: '1920 / 870' }}
                    title={editWallpaper.trim() ? 'Click to adjust wallpaper effects' : undefined}
                  >
                    {editWallpaper && (
                      <>
                        <WallpaperStage
                          src={getResolvedWallpaperUrlSync(editWallpaper)}
                          alt={`${editName || 'Persona'} wallpaper preview`}
                          effects={editWallpaperEffects}
                          bubbleColor={editColors.bubbleColor}
                          blurScale={0.22}
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleEditWallpaperChange('');
                          }}
                          className="absolute top-1.5 right-1.5 z-10 w-5 h-5 rounded-full bg-black/70 hover:bg-black/90 border border-white/25 text-white flex items-center justify-center cursor-pointer transition-colors shadow-sm"
                          title="Reset to default background"
                          aria-label="Reset wallpaper to default background"
                        >
                          <X size={11} strokeWidth={2.5} />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {/* Voice, Model, Thinking Level, Library, and Pronunciation (below Wallpaper) */}
                <div className="md:col-start-2 md:row-start-2 md:row-span-3 self-start min-w-0">
                  <PersonaModelControls
                    voice={editVoice}
                    onVoiceChange={setEditVoice}
                    model={editModel}
                    onModelChange={setEditModel}
                    thinkingLevel={editThinkingLevel}
                    onThinkingLevelChange={setEditThinkingLevel}
                    proactiveVideoEnabled={editProactiveVideoEnabled}
                    onProactiveVideoChange={setEditProactiveVideoEnabled}
                  />

                  <div className="mt-2.5 h-[34px] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <label className="text-xs font-semibold text-text-secondary block leading-4">
                        Library
                      </label>
                      <p className="text-[11px] text-text-secondary/70 mt-0.5 tabular-nums truncate">
                        {activeVariationsLabel}
                      </p>
                    </div>
                    {libraryManageButton}
                  </div>

                  <div className="mt-2.5 h-[34px] flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <label className="text-xs font-semibold text-text-secondary block leading-4">
                        Pronunciation
                      </label>
                      <p className="text-[11px] text-text-secondary/70 mt-0.5 tabular-nums truncate">
                        {editPronunciations.length === 0
                          ? 'Empty'
                          : `${editPronunciations.length} ${
                              editPronunciations.length === 1 ? 'phrase' : 'phrases'
                            }`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsPronunciationModalOpen(true)}
                      className="w-24 h-8 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer border whitespace-nowrap shrink-0 bg-accent/20 border-accent/40 text-accent hover:bg-accent/30"
                      title={
                        editPronunciations.length > 0
                          ? 'Manage pronunciation overrides'
                          : 'Add pronunciation override'
                      }
                    >
                      {editPronunciations.length > 0 ? (
                        <>
                          <SlidersHorizontal size={14} className="shrink-0 -translate-y-[0.5px]" />
                          <span className="leading-none">Manage</span>
                        </>
                      ) : (
                        <>
                          <Plus size={14} className="shrink-0 -translate-y-[0.5px]" />
                          <span className="leading-none">Add</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* System Prompt */}
                <div className="md:col-start-1 md:row-start-2 space-y-1.5">
                  <div className="h-4 flex items-center gap-1.5">
                    <label className="text-xs font-semibold text-text-secondary leading-4">System Prompt</label>
                    <div className="h-4 inline-flex items-center gap-0.5 text-xs font-semibold text-text-secondary leading-4 select-none">
                      <button
                        type="button"
                        disabled={editPromptIndex === 0}
                        tabIndex={editPromptIndex > 0 ? 0 : -1}
                        aria-hidden={editPromptIndex === 0}
                        onClick={() => handleSwapEditPromptVariant(editPromptIndex - 1)}
                        className={`w-3.5 h-4 inline-flex items-center justify-center leading-4 transition-colors ${
                          editPromptIndex > 0
                            ? 'text-text-secondary hover:text-text-primary cursor-pointer'
                            : 'invisible pointer-events-none'
                        }`}
                        title={editPromptIndex > 0 ? `Switch to System Prompt ${editPromptIndex}` : undefined}
                        aria-label={`Switch to System Prompt ${editPromptIndex}`}
                      >
                        <ChevronLeft size={12} strokeWidth={2.25} />
                      </button>
                      <span className="w-2.5 text-center text-xs font-semibold text-text-secondary tabular-nums leading-4">
                        {editPromptIndex + 1}
                      </span>
                      <button
                        type="button"
                        disabled={editPromptIndex >= MAX_SYSTEM_PROMPT_VARIANTS - 1}
                        tabIndex={editPromptIndex < MAX_SYSTEM_PROMPT_VARIANTS - 1 ? 0 : -1}
                        aria-hidden={editPromptIndex >= MAX_SYSTEM_PROMPT_VARIANTS - 1}
                        onClick={() => handleSwapEditPromptVariant(editPromptIndex + 1)}
                        className={`w-3.5 h-4 inline-flex items-center justify-center leading-4 transition-colors ${
                          editPromptIndex < MAX_SYSTEM_PROMPT_VARIANTS - 1
                            ? 'text-text-secondary hover:text-text-primary cursor-pointer'
                            : 'invisible pointer-events-none'
                        }`}
                        title={
                          editPromptIndex < MAX_SYSTEM_PROMPT_VARIANTS - 1
                            ? `Switch to System Prompt ${editPromptIndex + 2}`
                            : undefined
                        }
                        aria-label={`Switch to System Prompt ${editPromptIndex + 2}`}
                      >
                        <ChevronRight size={12} strokeWidth={2.25} />
                      </button>
                    </div>
                  </div>
                  <textarea
                    rows={6}
                    value={editPrompt}
                    onChange={e => handleEditPromptTextChange(e.target.value)}
                    className="block w-full min-h-[34px] bg-bg-input border border-border rounded-xl p-3 text-xs text-text-primary leading-relaxed focus:outline-none focus:border-accent font-sans"
                    placeholder="System prompt instructions..."
                  />
                </div>

                {/* Persona Opening Message */}
                <div className="md:col-start-1 md:row-start-3 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-text-secondary block leading-4">
                      Opening Message
                    </label>
                    <button
                      type="button"
                      onClick={() => setEditOpeningMessageEnabled(prev => !prev)}
                      className={`w-24 h-8 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer border whitespace-nowrap shrink-0 ${
                        editOpeningMessageEnabled 
                          ? 'border-accent/40 bg-accent/20 text-accent shadow-xs' 
                          : 'border-white/10 bg-white/5 text-text-secondary hover:text-text-primary'
                      }`}
                      title={editOpeningMessageEnabled ? "Opening message enabled (Click to turn off)" : "Opening message disabled (Click to turn on)"}
                    >
                      {editOpeningMessageEnabled ? <MessageSquare size={14} className="shrink-0 -translate-y-[0.5px]" /> : <MessageSquareOff size={14} className="shrink-0 -translate-y-[0.5px]" />}
                      <span className="leading-none">{editOpeningMessageEnabled ? 'On' : 'Off'}</span>
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={editOpeningMessage}
                    onChange={e => setEditOpeningMessage(e.target.value)}
                    className="block w-full min-h-[34px] bg-bg-input border border-border rounded-xl p-3 text-xs text-text-primary leading-relaxed focus:outline-none focus:border-accent font-sans"
                    placeholder="Leave empty for an improvised greeting, or enter custom text to speak verbatim..."
                  />
                </div>

                {/* Initiative */}
                <div className="md:col-start-1 md:row-start-4 pt-1.5 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <label className="text-xs font-semibold text-text-secondary block leading-4">
                      Initiative
                    </label>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <div
                        className={`flex items-center gap-1.5 transition-opacity ${
                          editInitiativeEnabled ? 'opacity-100' : 'opacity-45'
                        }`}
                      >
                        <span className="text-xs text-text-secondary leading-none select-none">After</span>
                        <div className="group flex items-center h-8 px-2.5 bg-bg-input border border-border rounded-xl focus-within:border-accent transition-all select-none cursor-default">
                          <input
                            type="number"
                            min={1}
                            max={120}
                            value={editInitiativeDelayInput}
                            onChange={e => {
                              const raw = e.target.value;
                              setEditInitiativeDelayInput(raw);
                              const parsed = parseInt(raw, 10);
                              if (!Number.isNaN(parsed)) {
                                setEditInitiativeDelay(clampInitiativeDelay(parsed));
                              }
                            }}
                            onBlur={() => {
                              const clamped = clampInitiativeDelay(parseInt(editInitiativeDelayInput, 10));
                              setEditInitiativeDelay(clamped);
                              setEditInitiativeDelayInput(String(clamped));
                            }}
                            className={`${
                              editInitiativeDelayInput.length >= 3
                                ? 'w-6'
                                : editInitiativeDelayInput.length === 2
                                  ? 'w-4'
                                  : 'w-2.5'
                            } h-full bg-transparent text-xs font-medium text-text-primary text-center tabular-nums cursor-text focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`}
                            aria-label="Initiative delay in seconds"
                          />
                          <span className="text-xs text-text-secondary/80 leading-none select-none pointer-events-none ml-0.5">s</span>
                          <div className="w-0 opacity-0 ml-0 overflow-hidden pointer-events-none group-hover:w-4 group-hover:opacity-100 group-hover:ml-1 group-hover:pointer-events-auto transition-all duration-150 flex flex-col items-center justify-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => stepEditInitiativeDelay(1)}
                              disabled={editInitiativeDelay >= 120}
                              className="w-4 h-3 rounded-sm flex items-center justify-center text-text-secondary hover:text-accent hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                              title="Increase initiative timer by 1s"
                              aria-label="Increase initiative timer by 1 second"
                            >
                              <ChevronUp size={10} strokeWidth={2.5} />
                            </button>
                            <button
                              type="button"
                              onClick={() => stepEditInitiativeDelay(-1)}
                              disabled={editInitiativeDelay <= 1}
                              className="w-4 h-3 rounded-sm flex items-center justify-center text-text-secondary hover:text-accent hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                              title="Decrease initiative timer by 1s"
                              aria-label="Decrease initiative timer by 1 second"
                            >
                              <ChevronDown size={10} strokeWidth={2.5} />
                            </button>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setEditInitiativeEnabled(prev => !prev)}
                        className={`w-24 h-8 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer border whitespace-nowrap shrink-0 ${
                          editInitiativeEnabled
                            ? 'border-accent/40 bg-accent/20 text-accent shadow-xs'
                            : 'border-white/10 bg-white/5 text-text-secondary opacity-60 hover:opacity-90 hover:text-text-primary'
                        }`}
                        title={editInitiativeEnabled ? 'Initiative enabled (Click to turn off)' : 'Initiative disabled (Click to turn on)'}
                      >
                        {editInitiativeEnabled ? <Timer size={14} className="shrink-0 -translate-y-px" /> : <TimerOff size={14} className="shrink-0 -translate-y-px" />}
                        <span className="leading-none">{editInitiativeEnabled ? 'On' : 'Off'}</span>
                      </button>
                    </div>
                  </div>

                  {(() => {
                    const isLibraryMode = hasLibraryVariations && editInitiativeMode === 'library';
                    const toggleMode = () => {
                      if (!hasLibraryVariations) return;
                      setEditInitiativeMode(prev => (prev === 'library' ? 'automatic' : 'library'));
                    };

                    return (
                      <div
                        className={`flex items-center justify-between gap-3 transition-opacity ${
                          editInitiativeEnabled ? 'opacity-100' : 'opacity-45'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={!hasLibraryVariations}
                            onClick={toggleMode}
                            className={`px-2.5 h-[26px] rounded-lg border text-xs font-semibold transition-colors ${
                              !hasLibraryVariations
                                ? 'border-white/5 bg-white/5 text-text-secondary/40 opacity-50 cursor-not-allowed'
                                : 'border-white/10 bg-white/5 hover:bg-white/10 text-text-secondary hover:text-text-primary cursor-pointer'
                            }`}
                            title={
                              !hasLibraryVariations
                                ? 'Add at least 1 autoprompt to the Library to enable From library mode'
                                : 'Switch Initiative mode between From library and Automatic'
                            }
                          >
                            Mode
                          </button>
                          <span className="text-xs font-semibold text-text-secondary leading-4 select-none">
                            {isLibraryMode ? 'From library' : 'Automatic'}
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          {isLibraryMode ? (
                            <>
                              <span className="text-xs text-text-secondary tabular-nums">
                                {activeVariationsLabel}
                              </span>
                              {libraryManageButton}
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setIsSkipPromptModalOpen(true)}
                              className="w-24 h-8 px-1.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer border whitespace-nowrap shrink-0 bg-accent/20 border-accent/40 text-accent hover:bg-accent/30"
                              title="Edit global Automatic / Skip prompt"
                            >
                              <Sparkles size={14} className="shrink-0 -translate-y-[0.5px]" />
                              <span className="leading-none">Automatic</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })()}

                  {(() => {
                    const isCountdownVoicesActive =
                      editInitiativeEnabled && editCountdownVoicesEnabled;
                    return (
                      <div
                        className={`flex items-center justify-between gap-3 transition-opacity ${
                          editInitiativeEnabled ? 'opacity-100' : 'opacity-45'
                        }`}
                      >
                        <label className="text-xs font-semibold text-text-secondary block leading-4">
                          Countdown Sounds
                        </label>
                        <div className="flex items-center gap-2.5 shrink-0">
                          <span
                            className={`text-xs text-text-secondary transition-opacity select-none ${
                              isCountdownVoicesActive ? 'opacity-100' : 'opacity-40'
                            }`}
                          >
                            Voice (Whisper)
                          </span>
                          <button
                            type="button"
                            disabled={!editInitiativeEnabled}
                            onClick={() => {
                              if (!editInitiativeEnabled) return;
                              setEditCountdownVoicesEnabled(prev => !prev);
                            }}
                            className={`w-24 h-8 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all border whitespace-nowrap shrink-0 ${
                              !editInitiativeEnabled
                                ? 'border-white/10 bg-white/5 text-text-secondary cursor-not-allowed pointer-events-none'
                                : isCountdownVoicesActive
                                  ? 'border-accent/40 bg-accent/20 text-accent shadow-xs cursor-pointer'
                                  : 'border-white/10 bg-white/5 text-text-secondary hover:text-text-primary cursor-pointer'
                            }`}
                            title={
                              !editInitiativeEnabled
                                ? 'Enable Initiative to use Countdown Sounds'
                                : isCountdownVoicesActive
                                  ? 'Countdown sounds enabled (Click to turn off)'
                                  : 'Countdown sounds disabled (Click to turn on)'
                            }
                          >
                            {isCountdownVoicesActive ? (
                              <Volume2 size={14} className="shrink-0 -translate-y-[0.5px]" />
                            ) : (
                              <VolumeX size={14} className="shrink-0 -translate-y-[0.5px]" />
                            )}
                            <span className="leading-none">
                              {isCountdownVoicesActive ? 'On' : 'Off'}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              </form>
              );
            })() : null}
          </div>
          </div>
        </div>
      </div>

      {showDeleteConfirm && selectedPreset && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[60]"
          onClick={() => setShowDeleteConfirm(false)}
        >
          <div
            className="bg-[#2a2438] border border-[#ffffff18] rounded-2xl p-5 w-full max-w-xs shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-red-500/15 border border-red-500/30 text-red-400 flex items-center justify-center shrink-0">
                <Trash2 size={15} />
              </div>
              <p className="text-sm font-semibold text-text-primary">
                Delete permanently?
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteConfirm(false)}
                className="px-3.5 py-1.5 rounded-xl border border-white/10 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                className="px-3.5 py-1.5 rounded-xl bg-red-500/20 border border-red-500/40 text-red-400 hover:bg-red-500/30 text-xs font-semibold cursor-pointer transition-colors"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
      {isPronunciationModalOpen && (isCreatingNew || selectedPreset) && (
        <PronunciationModal
          rules={editPronunciations}
          voice={editVoice}
          model={editModel}
          onChangeRules={setEditPronunciations}
          onClose={() => setIsPronunciationModalOpen(false)}
        />
      )}

      <input
        ref={wallpaperFileInputRef}
        type="file"
        accept="image/*"
        onChange={handleWallpaperFileSelected}
        className="hidden"
      />

      {pendingCropWallpaper && (
        <WallpaperCropModal
          imageSrc={pendingCropWallpaper}
          onCancel={handleCloseWallpaperCropModal}
          onApply={handleApplyCroppedWallpaper}
        />
      )}

      {isColorModalOpen && (isCreatingNew || selectedPreset) && (
        <PersonaColorModal
          personaId={isCreatingNew ? undefined : selectedPreset?.id}
          personaName={editName || (isCreatingNew ? 'New Persona' : selectedPreset?.name || 'Persona')}
          personaAvatar={editAvatar}
          personaTagline={editTagline}
          colors={editColors}
          onChange={handleEditColorsChange}
          onClose={() => setIsColorModalOpen(false)}
        />
      )}

      {isWallpaperEffectsModalOpen && (isCreatingNew || selectedPreset) && editWallpaper.trim() && (
        <WallpaperEffectsModal
          personaName={editName || (isCreatingNew ? 'New Persona' : selectedPreset?.name || 'Persona')}
          wallpaper={editWallpaper}
          effects={editWallpaperEffects}
          bubbleColor={editColors.bubbleColor}
          onChange={handleEditWallpaperEffectsChange}
          onReplaceWallpaper={() => {
            setIsWallpaperEffectsModalOpen(false);
            openWallpaperFilePicker();
          }}
          onClose={() => setIsWallpaperEffectsModalOpen(false)}
        />
      )}

      {isAutopromptModalOpen && (isCreatingNew || selectedPreset) && (
        <AutopromptVariationsModal
          sourcePersonaId={isCreatingNew ? 'new-persona-draft' : selectedPreset!.id}
          sourcePersonaName={editName || (isCreatingNew ? 'New Persona' : selectedPreset!.name)}
          sourcePersonaTagline={editTagline}
          sourcePersonaSystemPrompt={editPrompt}
          sourcePersonaAvatar={editAvatar}
          sourcePersonaOpeningMessage={editOpeningMessage}
          sourcePersonaIsOpeningEnabled={editOpeningMessageEnabled}
          personas={presets}
          variations={editInitiativeVariations}
          onChangeVariations={handleEditInitiativeVariationsChange}
          onDone={(savedVariations) => {
            const cleanedVariations = normalizeInitiativeVariations(savedVariations).map(
              (item) => ({ ...item })
            );
            const nextMode =
              cleanedVariations.length === 0
                ? 'automatic'
                : normalizeInitiativeMode(editInitiativeMode, cleanedVariations);

            if (isCreatingNew || !selectedPreset) {
              setEditInitiativeVariations(cleanedVariations);
              if (cleanedVariations.length === 0) {
                setEditInitiativeMode('automatic');
              }
              return;
            }

            skipNextFormSyncRef.current = true;
            const updated = updatePersona(selectedPreset.id, {
              initiativeVariations: cleanedVariations,
              ...(cleanedVariations.length === 0 ? { initiativeMode: nextMode } : {}),
            });
            if (updated) {
              const syncedVariations = normalizeInitiativeVariations(
                updated.initiativeVariations
              ).map((item) => ({ ...item }));
              setSelectedPreset(updated);
              setPresets((prev) =>
                prev.map((item) => (item.id === updated.id ? updated : item))
              );
              setEditInitiativeVariations(syncedVariations);
              if (cleanedVariations.length === 0) {
                setEditInitiativeMode('automatic');
              }
              if (template === updated.id) {
                setInitiativeVariations(syncedVariations);
                if (cleanedVariations.length === 0) {
                  setInitiativeMode('automatic');
                }
              }
              showFeedback(`Saved autoprompts for "${updated.name}"!`);
            }
          }}
          onExportVariations={(targetPersonaId, exportedVariations) => {
            const targetPersona = presets.find((p) => p.id === targetPersonaId);
            if (!targetPersona || exportedVariations.length === 0) return;

            const existingTarget = normalizeInitiativeVariations(targetPersona.initiativeVariations);
            const combinedTarget = [
              ...existingTarget.map((item) => ({ ...item })),
              ...exportedVariations.map((item) => ({ ...item })),
            ];

            skipNextFormSyncRef.current = true;
            const updatedTarget = updatePersona(targetPersonaId, {
              initiativeVariations: combinedTarget,
            });
            if (updatedTarget) {
              setPresets((prev) =>
                prev.map((item) => (item.id === updatedTarget.id ? updatedTarget : item))
              );
              if (template === updatedTarget.id) {
                setInitiativeVariations(updatedTarget.initiativeVariations ?? combinedTarget);
              }
              showFeedback(
                `Exported ${exportedVariations.length} ${
                  exportedVariations.length === 1 ? 'autoprompt' : 'autoprompts'
                } to "${updatedTarget.name}"!`
              );
            }
          }}
          onClose={() => setIsAutopromptModalOpen(false)}
        />
      )}

      {isSkipPromptModalOpen && (
        <SkipPromptModal
          continuationPrompt={skipContinuationPrompt}
          onSave={(continuationPrompt) => {
            setSkipPrompt(continuationPrompt);
            showFeedback('Saved global Skip prompt setting!');
          }}
          onClose={() => setIsSkipPromptModalOpen(false)}
        />
      )}
    </div>
  );
}
