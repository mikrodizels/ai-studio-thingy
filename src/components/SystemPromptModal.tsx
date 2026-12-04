import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, FileText, Eye, EyeOff, ChevronLeft, ChevronRight } from 'lucide-react';
import { AvatarUploadField } from './AvatarUploadField';
import { PersonaColorModal } from './PersonaColorModal';
import { isImageAvatar } from './PersonaAvatar';
import { PersonaColorTheme } from '../lib/types';
import { resolvePersonaColors } from '../lib/colors';
import {
  MAX_SYSTEM_PROMPT_VARIANTS,
  clampSystemPromptIndex,
  normalizeSystemPrompts,
} from '../lib/presets';

export interface SystemPromptModalProps {
  systemPrompt: string;
  systemPrompts?: string[];
  selectedSystemPromptIndex?: number;
  personaId?: string;
  personaName?: string;
  personaTagline?: string;
  personaNameColor?: string;
  personaColors?: PersonaColorTheme;
  personaAvatar?: string;
  isAvatarContextEnabled?: boolean;
  onAutoSaveSystemPrompts?: (prompts: [string, string, string], selectedIndex: number) => void;
  onClose: () => void;
  onSave: (
    prompts: [string, string, string],
    selectedIndex: number,
    avatar: string,
    colors: PersonaColorTheme,
    isAvatarContextEnabled: boolean
  ) => void;
}

export function SystemPromptModal({
  systemPrompt,
  systemPrompts,
  selectedSystemPromptIndex,
  personaId,
  personaName,
  personaTagline,
  personaNameColor,
  personaColors,
  personaAvatar = '✨',
  isAvatarContextEnabled = false,
  onAutoSaveSystemPrompts,
  onClose,
  onSave,
}: SystemPromptModalProps) {
  const initialVariantIndex = clampSystemPromptIndex(selectedSystemPromptIndex);
  const [promptVariants, setPromptVariants] = useState<[string, string, string]>(() => {
    const normalized = normalizeSystemPrompts(systemPrompts, systemPrompt);
    normalized[initialVariantIndex] = systemPrompt ?? normalized[initialVariantIndex];
    return normalized;
  });
  const [activeVariantIndex, setActiveVariantIndex] = useState<number>(initialVariantIndex);

  const latestVariantsRef = useRef<[string, string, string]>(promptVariants);
  const latestIndexRef = useRef<number>(activeVariantIndex);
  const hasPendingPromptSyncRef = useRef(false);
  const autoSaveTimerRef = useRef<number | null>(null);
  const onAutoSaveRef = useRef(onAutoSaveSystemPrompts);
  onAutoSaveRef.current = onAutoSaveSystemPrompts;

  const [avatar, setAvatar] = useState(personaAvatar);
  const [colors, setColors] = useState<PersonaColorTheme>(() =>
    resolvePersonaColors(
      personaColors ?? (personaNameColor ? { nameColor: personaNameColor } : undefined),
      personaId
    )
  );
  const [avatarContextEnabled, setAvatarContextEnabled] = useState(isAvatarContextEnabled);
  const [isColorModalOpen, setIsColorModalOpen] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [isAvatarExpanded, setIsAvatarExpanded] = useState(false);

  const hasImageAvatar = isImageAvatar(avatar);
  const isVisualContextActive = hasImageAvatar && avatarContextEnabled;

  const flushPromptAutoSave = () => {
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    if (hasPendingPromptSyncRef.current) {
      hasPendingPromptSyncRef.current = false;
      onAutoSaveRef.current?.(
        [...latestVariantsRef.current] as [string, string, string],
        latestIndexRef.current
      );
    }
  };

  useEffect(() => {
    const handleBeforeUnload = () => {
      flushPromptAutoSave();
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      flushPromptAutoSave();
    };
  }, []);

  const handlePromptTextChange = (nextText: string) => {
    const nextVariants = [...latestVariantsRef.current] as [string, string, string];
    nextVariants[latestIndexRef.current] = nextText;
    latestVariantsRef.current = nextVariants;
    setPromptVariants(nextVariants);
    hasPendingPromptSyncRef.current = true;

    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = window.setTimeout(() => {
      autoSaveTimerRef.current = null;
      if (hasPendingPromptSyncRef.current) {
        hasPendingPromptSyncRef.current = false;
        onAutoSaveRef.current?.(
          [...latestVariantsRef.current] as [string, string, string],
          latestIndexRef.current
        );
      }
    }, 150);
  };

  const handleSwitchVariant = (targetIndex: number) => {
    const clamped = clampSystemPromptIndex(targetIndex);
    if (clamped === latestIndexRef.current) return;
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    latestIndexRef.current = clamped;
    setActiveVariantIndex(clamped);
    hasPendingPromptSyncRef.current = false;
    onAutoSaveRef.current?.(
      [...latestVariantsRef.current] as [string, string, string],
      clamped
    );
  };

  const handleCloseModal = () => {
    flushPromptAutoSave();
    onClose();
  };

  const handleSaveModal = () => {
    if (autoSaveTimerRef.current !== null) {
      window.clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    hasPendingPromptSyncRef.current = false;
    onSave(
      [...latestVariantsRef.current] as [string, string, string],
      latestIndexRef.current,
      avatar,
      colors,
      avatarContextEnabled
    );
  };

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center z-50 p-4 min-[960px]:pl-[168px]">
      <div className="relative flex flex-col items-center gap-4 w-full max-w-3xl max-h-[calc(100vh-2rem)]">
        {/* Supplemental Left Modal: Avatar, Upload & Avatar Context */}
        <div className="min-[960px]:absolute min-[960px]:right-full min-[960px]:mr-4 min-[960px]:top-0 bg-[#2a2438] border border-[#ffffff18] rounded-3xl p-5 flex flex-col items-center gap-4 shadow-2xl shrink-0">
          <AvatarUploadField
            value={avatar}
            onChange={(nextAvatar) => {
              setAvatarError(null);
              setAvatar(nextAvatar);
            }}
            alt={`${personaName || 'Persona'} avatar`}
            headerMode="upload-label-with-expand"
            isExpanded={isAvatarExpanded}
            onToggleExpand={() => setIsAvatarExpanded((prev) => !prev)}
            onInvalidFile={(msg) => setAvatarError(msg)}
          />

          <div
            className={
              isAvatarExpanded
                ? 'w-full flex flex-wrap items-center justify-between gap-2'
                : 'flex flex-col items-center'
            }
          >
            <div className={isAvatarExpanded ? 'flex items-center' : 'h-4 flex items-center mb-1.5'}>
              <span className="text-xs font-semibold text-text-secondary leading-4 whitespace-nowrap">
                Avatar Context
              </span>
            </div>
            <button
              type="button"
              disabled={!hasImageAvatar}
              onClick={() => setAvatarContextEnabled((prev) => !prev)}
              className={`w-24 h-8 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all border whitespace-nowrap shrink-0 ${
                !hasImageAvatar
                  ? 'border-white/10 bg-white/5 text-text-secondary/40 cursor-not-allowed opacity-50'
                  : isVisualContextActive
                    ? 'border-accent/40 bg-accent/20 text-accent shadow-xs cursor-pointer'
                    : 'border-white/10 bg-white/5 text-text-secondary hover:text-text-primary cursor-pointer'
              }`}
              title={
                !hasImageAvatar
                  ? 'Upload a 480 × 480 image avatar first'
                  : isVisualContextActive
                    ? 'Persona avatar image included in AI context (Click to hide)'
                    : 'Persona avatar image hidden from AI context (Click to include)'
              }
            >
              {isVisualContextActive ? (
                <Eye size={13} className="shrink-0" />
              ) : (
                <EyeOff size={13} className="shrink-0" />
              )}
              <span className="leading-none">{isVisualContextActive ? 'On' : 'Off'}</span>
            </button>
          </div>

          {avatarError && (
            <p className="text-xs text-red-400 max-w-[120px] text-center">{avatarError}</p>
          )}
        </div>

        {/* Main Modal */}
        <div className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-full h-[740px] max-h-[calc(100vh-2rem)] flex flex-col shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[#ffffff10] bg-[#231e30] shrink-0">
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
                <FileText className="text-accent shrink-0" size={20} />
                <span className="truncate">
                  About{' '}
                  <span style={{ color: colors.nameColor }}>
                    {personaName || 'Persona'}
                  </span>
                </span>
              </h2>
              <p className="text-xs text-text-secondary mt-0.5">
                Customize system prompt instructions, theme colors, and behavior for{' '}
                <span className="font-semibold" style={{ color: colors.nameColor }}>
                  {personaName || 'this persona'}
                </span>
              </p>
            </div>
            <div className="flex items-center gap-4 shrink-0">
              <div className="flex flex-col items-start">
                <div className="h-4 flex items-center mb-1">
                  <span className="text-xs font-semibold text-text-secondary leading-4 whitespace-nowrap">
                    Theme Colors
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsColorModalOpen(true)}
                  className="w-24 h-8 rounded-xl border border-border hover:border-accent/60 overflow-hidden grid grid-cols-3 p-0 transition-colors shrink-0 cursor-pointer"
                  title="Customize persona theme colors"
                  aria-label="Customize persona theme colors"
                >
                  <span className="h-full block" style={{ backgroundColor: colors.nameColor }} />
                  <span className="h-full block" style={{ backgroundColor: colors.textColor }} />
                  <span className="h-full block" style={{ backgroundColor: colors.bubbleColor }} />
                </button>
              </div>
              <button
                type="button"
                onClick={handleCloseModal}
                className="p-2 text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
                aria-label="Close System Prompt"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 pt-4 px-6 pb-6 bg-[#251f33] flex flex-col">
            <div className="mb-2 flex items-center">
              <span className="text-xs font-semibold text-text-secondary leading-4 select-none">
                System Prompt {activeVariantIndex + 1}
              </span>
            </div>
            <textarea
              value={promptVariants[activeVariantIndex]}
              onChange={(e) => handlePromptTextChange(e.target.value)}
              onBlur={flushPromptAutoSave}
              className="block flex-1 w-full min-h-0 bg-bg-input border border-border rounded-xl p-3 text-xs text-text-primary leading-relaxed focus:outline-none focus:border-accent resize-none transition-colors font-sans"
              placeholder={`Enter instructions and background for ${personaName || 'the persona'} here...`}
            />
          </div>

          <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-[#ffffff10] bg-[#231e30] shrink-0">
            <div className="h-8 inline-flex items-center gap-1 px-2.5 rounded-xl border border-white/10 bg-[#2a2438] text-text-secondary select-none">
              <button
                type="button"
                disabled={activeVariantIndex === 0}
                tabIndex={activeVariantIndex > 0 ? 0 : -1}
                aria-hidden={activeVariantIndex === 0}
                onClick={() => handleSwitchVariant(activeVariantIndex - 1)}
                className={`p-1 -ml-1 rounded-lg flex items-center justify-center transition-colors ${
                  activeVariantIndex > 0
                    ? 'hover:text-accent hover:bg-white/5 cursor-pointer'
                    : 'invisible pointer-events-none'
                }`}
                title={activeVariantIndex > 0 ? `System Prompt ${activeVariantIndex}` : undefined}
                aria-label={`Switch to System Prompt ${activeVariantIndex}`}
              >
                <ChevronLeft size={14} strokeWidth={2.5} />
              </button>
              <span className="font-mono text-xs font-semibold text-text-primary tabular-nums px-1 leading-none text-center">
                {activeVariantIndex + 1}
              </span>
              <button
                type="button"
                disabled={activeVariantIndex >= MAX_SYSTEM_PROMPT_VARIANTS - 1}
                tabIndex={activeVariantIndex < MAX_SYSTEM_PROMPT_VARIANTS - 1 ? 0 : -1}
                aria-hidden={activeVariantIndex >= MAX_SYSTEM_PROMPT_VARIANTS - 1}
                onClick={() => handleSwitchVariant(activeVariantIndex + 1)}
                className={`p-1 -mr-1 rounded-lg flex items-center justify-center transition-colors ${
                  activeVariantIndex < MAX_SYSTEM_PROMPT_VARIANTS - 1
                    ? 'hover:text-accent hover:bg-white/5 cursor-pointer'
                    : 'invisible pointer-events-none'
                }`}
                title={
                  activeVariantIndex < MAX_SYSTEM_PROMPT_VARIANTS - 1
                    ? `System Prompt ${activeVariantIndex + 2}`
                    : undefined
                }
                aria-label={`Switch to System Prompt ${activeVariantIndex + 2}`}
              >
                <ChevronRight size={14} strokeWidth={2.5} />
              </button>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleCloseModal}
                className="h-8 px-4 inline-flex items-center justify-center rounded-xl border border-white/10 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveModal}
                className="h-8 px-5 inline-flex items-center justify-center rounded-xl text-xs font-semibold text-[#1e1a29] bg-accent hover:bg-accent/90 transition-colors cursor-pointer shadow-sm"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      </div>

      {isColorModalOpen &&
        createPortal(
          <PersonaColorModal
            mode="persona"
            personaId={personaId}
            personaName={personaName || 'Persona'}
            personaAvatar={avatar}
            personaTagline={personaTagline || ''}
            colors={colors}
            onChange={setColors}
            onClose={() => setIsColorModalOpen(false)}
          />,
          document.body
        )}
    </div>
  );
}
