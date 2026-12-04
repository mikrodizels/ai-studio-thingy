import React, { useState, useRef, useEffect } from 'react';
import { X, Plus, Trash2, Check, Copy, CopyCheck, Upload, LayoutList, LayoutGrid, Sparkles, Loader2, AlertCircle, ChevronUp, ChevronDown } from 'lucide-react';
import { AutopromptVariation, PersonaPreset } from '../lib/types';
import {
  createVariationId,
  ensureUniqueVariationName,
  getVariationDisplayName,
  normalizeInitiativeVariations,
} from '../lib/presets';
import { BookLibraryIcon } from './BookLibraryIcon';
import { PersonaAvatar, isImageAvatar } from './PersonaAvatar';
import { loadAvatarInlineData } from '../lib/imageUtils';
import { resolvePersonaColors } from '../lib/colors';

const AI_GENERATE_COUNT_STORAGE_KEY = 'autoprompt_ai_generate_count_v1';
const MIN_AI_GENERATE_COUNT = 1;
const MAX_AI_GENERATE_COUNT = 5;
const DEFAULT_AI_GENERATE_COUNT = 3;

function clampAiGenerateCount(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_AI_GENERATE_COUNT;
  return Math.min(MAX_AI_GENERATE_COUNT, Math.max(MIN_AI_GENERATE_COUNT, Math.round(value)));
}

function loadSavedAiGenerateCount(): number {
  if (typeof window === 'undefined') return DEFAULT_AI_GENERATE_COUNT;
  try {
    const raw = localStorage.getItem(AI_GENERATE_COUNT_STORAGE_KEY);
    if (raw !== null) {
      const parsed = parseInt(raw, 10);
      if (!Number.isNaN(parsed)) {
        return clampAiGenerateCount(parsed);
      }
    }
  } catch (e) {}
  return DEFAULT_AI_GENERATE_COUNT;
}

function saveAiGenerateCount(count: number): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(AI_GENERATE_COUNT_STORAGE_KEY, String(clampAiGenerateCount(count)));
  } catch (e) {}
}

interface AutopromptVariationsModalProps {
  sourcePersonaId: string;
  sourcePersonaName: string;
  sourcePersonaTagline?: string;
  sourcePersonaSystemPrompt?: string;
  sourcePersonaAvatar?: string;
  sourcePersonaOpeningMessage?: string;
  sourcePersonaIsOpeningEnabled?: boolean;
  personas: PersonaPreset[];
  variations: AutopromptVariation[];
  onChangeVariations: (nextVariations: AutopromptVariation[]) => void;
  onDone?: (savedVariations: AutopromptVariation[]) => void;
  onExportVariations: (targetPersonaId: string, exported: AutopromptVariation[]) => void;
  onClose: () => void;
}

export function AutopromptVariationsModal({
  sourcePersonaId,
  sourcePersonaName,
  sourcePersonaTagline = '',
  sourcePersonaSystemPrompt = '',
  sourcePersonaAvatar = '',
  sourcePersonaOpeningMessage = '',
  sourcePersonaIsOpeningEnabled = false,
  personas,
  variations,
  onChangeVariations,
  onDone,
  onExportVariations,
  onClose,
}: AutopromptVariationsModalProps) {
  const [drafts, setDrafts] = useState<AutopromptVariation[]>(() =>
    variations.length > 0
      ? variations.map((item) => ({ ...item }))
      : [{ id: createVariationId(), text: '', isActive: true }]
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameInput, setRenameInput] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [aiGenerateCount, setAiGenerateCount] = useState<number>(() => loadSavedAiGenerateCount());
  const [aiGenerateCountInput, setAiGenerateCountInput] = useState<string>(() =>
    String(loadSavedAiGenerateCount())
  );
  const [aiStatus, setAiStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [isListLayout, setIsListLayout] = useState(false);
  const [isExportPickerOpen, setIsExportPickerOpen] = useState(false);
  const [selectedTargetId, setSelectedTargetId] = useState<string>('');
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exportStatusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiStatusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (copyTimerRef.current) {
        clearTimeout(copyTimerRef.current);
      }
      if (exportStatusTimerRef.current) {
        clearTimeout(exportStatusTimerRef.current);
      }
      if (aiStatusTimerRef.current) {
        clearTimeout(aiStatusTimerRef.current);
      }
    };
  }, []);

  const getNonEmptyList = (list: AutopromptVariation[]) =>
    list
      .filter((item) => item.text.trim().length > 0)
      .map((item) => ({ ...item }));

  const syncNonEmptyParent = (nextDrafts: AutopromptVariation[]) => {
    onChangeVariations(getNonEmptyList(nextDrafts));
  };

  const applyPendingRenameToDrafts = (list: AutopromptVariation[]): AutopromptVariation[] => {
    if (!renamingId) return list;
    const targetIdx = list.findIndex((item) => item.id === renamingId);
    if (targetIdx === -1) return list;
    const target = list[targetIdx];
    const trimmed = renameInput.replace(/\s+/g, ' ').trim().slice(0, 48);
    const defaultLabel = `Autoprompt ${targetIdx + 1}`;
    let nextName: string | undefined;

    if (!trimmed) {
      const collidesWithOtherDefault = list.some(
        (other, otherIdx) =>
          otherIdx !== targetIdx &&
          getVariationDisplayName(other, otherIdx).toLowerCase() === defaultLabel.toLowerCase()
      );
      nextName = collidesWithOtherDefault
        ? ensureUniqueVariationName(defaultLabel, list, targetIdx)
        : undefined;
    } else if (!target.name && trimmed === defaultLabel) {
      nextName = undefined;
    } else {
      nextName = ensureUniqueVariationName(trimmed, list, targetIdx);
    }

    return list.map((item, idx) => {
      if (idx !== targetIdx) return item;
      const updated: AutopromptVariation = { ...item };
      if (nextName) {
        updated.name = nextName;
      } else {
        delete updated.name;
      }
      return updated;
    });
  };

  const handleClose = () => {
    const resolved = applyPendingRenameToDrafts(drafts);
    syncNonEmptyParent(resolved);
    onClose();
  };

  const handleDone = () => {
    const resolved = applyPendingRenameToDrafts(drafts);
    const nonEmpty = getNonEmptyList(resolved);
    setDrafts(resolved);
    setRenamingId(null);
    setRenameInput('');
    onChangeVariations(nonEmpty);
    onDone?.(nonEmpty);
    onClose();
  };

  const handleChangeDraft = (index: number, value: string) => {
    const next = drafts.map((item, idx) =>
      idx === index ? { ...item, text: value } : item
    );
    setDrafts(next);
    syncNonEmptyParent(next);
  };

  const handleToggleActive = (index: number) => {
    const next = drafts.map((item, idx) =>
      idx === index ? { ...item, isActive: !item.isActive } : item
    );
    setDrafts(next);
    syncNonEmptyParent(next);
  };

  const handleToggleAll = () => {
    const allChecked = drafts.length > 0 && drafts.every((item) => item.isActive);
    const nextState = !allChecked;
    const next = drafts.map((item) => ({ ...item, isActive: nextState }));
    setDrafts(next);
    syncNonEmptyParent(next);
  };

  const handleCopyVariation = (item: AutopromptVariation) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(item.text).catch(() => {});
    }
    setCopiedId(item.id);
    if (copyTimerRef.current) {
      clearTimeout(copyTimerRef.current);
    }
    copyTimerRef.current = setTimeout(() => {
      setCopiedId(null);
      copyTimerRef.current = null;
    }, 1200);
  };

  const handleAddVariation = () => {
    setDrafts((prev) => [
      ...prev,
      { id: createVariationId(), text: '', isActive: true },
    ]);
  };

  const handleDeleteVariation = (index: number) => {
    const target = drafts[index];
    if (target && renamingId === target.id) {
      setRenamingId(null);
    }
    const next = drafts.filter((_, idx) => idx !== index);
    setDrafts(next);
    syncNonEmptyParent(next);
  };

  const handleStartRename = (item: AutopromptVariation, index: number) => {
    setRenamingId(item.id);
    setRenameInput(getVariationDisplayName(item, index));
  };

  const handleCancelRename = () => {
    setRenamingId(null);
    setRenameInput('');
  };

  const handleCommitRename = (index: number) => {
    const target = drafts[index];
    if (!target || renamingId !== target.id) return;

    const trimmed = renameInput.replace(/\s+/g, ' ').trim().slice(0, 48);
    const defaultLabel = `Autoprompt ${index + 1}`;
    let nextName: string | undefined;

    if (!trimmed) {
      const collidesWithOtherDefault = drafts.some(
        (other, otherIdx) =>
          otherIdx !== index &&
          getVariationDisplayName(other, otherIdx).toLowerCase() === defaultLabel.toLowerCase()
      );
      nextName = collidesWithOtherDefault
        ? ensureUniqueVariationName(defaultLabel, drafts, index)
        : undefined;
    } else if (!target.name && trimmed === defaultLabel) {
      nextName = undefined;
    } else {
      nextName = ensureUniqueVariationName(trimmed, drafts, index);
    }

    const next = drafts.map((item, idx) => {
      if (idx !== index) return item;
      const updated: AutopromptVariation = { ...item };
      if (nextName) {
        updated.name = nextName;
      } else {
        delete updated.name;
      }
      return updated;
    });

    setDrafts(next);
    setRenamingId(null);
    setRenameInput('');
    syncNonEmptyParent(next);
  };

  const handleAiGenerate = async () => {
    if (isGenerating) return;
    setIsGenerating(true);
    setAiStatus(null);
    if (aiStatusTimerRef.current) {
      clearTimeout(aiStatusTimerRef.current);
      aiStatusTimerRef.current = null;
    }

    try {
      const avatarIsImg = isImageAvatar(sourcePersonaAvatar);
      const avatarImage = avatarIsImg ? await loadAvatarInlineData(sourcePersonaAvatar) : null;
      const existingContext = drafts
        .filter((item) => item.text.trim().length > 0)
        .map((item, idx) => ({
          name: getVariationDisplayName(item, idx),
          text: item.text.trim(),
          isActive: item.isActive,
        }));

      const parsedInputCount = parseInt(aiGenerateCountInput, 10);
      const requestedCount = clampAiGenerateCount(
        Number.isNaN(parsedInputCount) ? aiGenerateCount : parsedInputCount
      );
      if (requestedCount !== aiGenerateCount || aiGenerateCountInput !== String(requestedCount)) {
        setAiGenerateCount(requestedCount);
        setAiGenerateCountInput(String(requestedCount));
        saveAiGenerateCount(requestedCount);
      }

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45000);
      let res: Response;
      try {
        res = await fetch('/api/gemini/generate-autoprompts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            personaName: sourcePersonaName,
            tagline: sourcePersonaTagline,
            systemPrompt: sourcePersonaSystemPrompt,
            openingMessage: sourcePersonaOpeningMessage,
            isOpeningMessageEnabled: sourcePersonaIsOpeningEnabled,
            avatarEmoji: avatarIsImg ? '' : sourcePersonaAvatar,
            avatarImage,
            existingVariations: existingContext,
            count: requestedCount,
          }),
        });
      } catch (fetchErr: any) {
        if (fetchErr?.name === 'AbortError') {
          throw new Error('Request Timed Out (45s): Gemini API took too long to respond — please retry.');
        }
        throw new Error(
          `Network Error: could not reach backend server (${fetchErr?.message || 'connection failed'})`
        );
      } finally {
        clearTimeout(timeoutId);
      }

      const contentType = res.headers.get('content-type') || 'unknown';
      let rawBody = '';
      try {
        rawBody = await res.text();
      } catch (readErr: any) {
        throw new Error(
          `HTTP ${res.status} Stream Read Error: failed reading response body (${readErr?.message || 'unknown error'})`
        );
      }

      const trimmedBody = rawBody.trim();
      const bodySnippet = trimmedBody.replace(/\s+/g, ' ').slice(0, 140);
      let data: any = null;
      let jsonParseError = '';
      if (trimmedBody.length > 0) {
        try {
          data = JSON.parse(trimmedBody);
        } catch (err: any) {
          jsonParseError = err?.message || 'Invalid JSON syntax';
        }
      }

      if (!res.ok) {
        if (data?.error && typeof data.error === 'string') {
          throw new Error(data.error);
        }
        if (res.status === 413) {
          throw new Error('HTTP 413 Payload Too Large: avatar image or prompt context exceeds 50MB limit.');
        }
        if (res.status === 502 || res.status === 504) {
          throw new Error(
            `HTTP ${res.status} Gateway Error (${contentType})${bodySnippet ? `: ${bodySnippet}` : ': upstream Gemini request timed out'}`
          );
        }
        throw new Error(
          `HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''} (${contentType})${bodySnippet ? `: ${bodySnippet}` : ': empty error response'}`
        );
      }

      if (trimmedBody.length === 0) {
        throw new Error(`HTTP ${res.status} Empty Body (${contentType}): server returned 0 bytes.`);
      }

      if (jsonParseError || !data || typeof data !== 'object') {
        if (/<(!doctype|html|head|body)\b/i.test(trimmedBody)) {
          const titleMatch = trimmedBody.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
          const pageTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
          const redirectNote = res.redirected && res.url ? `, redirected to ${res.url}` : '';
          throw new Error(
            `HTTP ${res.status} HTML Response (${contentType}${redirectNote}${pageTitle ? `, title="${pageTitle}"` : ''}): /api/gemini/generate-autoprompts hit a webpage instead of the Express backend — reload the page or use the Development App URL.`
          );
        }
        throw new Error(
          `HTTP ${res.status} Non-JSON Response (${contentType}, ${trimmedBody.length}B): ${jsonParseError || 'not an object'}${bodySnippet ? ` — "${bodySnippet}"` : ''}`
        );
      }

      if (typeof data.error === 'string' && data.error.trim()) {
        throw new Error(data.error.trim());
      }

      if (!Array.isArray(data.variations)) {
        const keys = Object.keys(data).join(', ') || 'none';
        throw new Error(
          `HTTP ${res.status} Invalid Response Schema (keys=[${keys}]): expected variations array.`
        );
      }

      if (data.variations.length === 0) {
        throw new Error(`HTTP ${res.status} Empty Variations Array: server returned variations: [] (0 items).`);
      }

      const generated = data.variations.filter(
        (item: any) => typeof item?.text === 'string' && item.text.trim().length > 0
      );
      if (generated.length === 0) {
        throw new Error(
          `HTTP ${res.status} Blank Variations (${data.variations.length} items returned without prompt text).`
        );
      }

      if (!isMountedRef.current) return;

      setDrafts((prevDrafts) => {
        const baseList = prevDrafts.every((d) => d.text.trim().length === 0)
          ? []
          : prevDrafts.map((d) => ({ ...d }));

        const accumulated = [...baseList];
        for (const item of generated) {
          const text = typeof item?.text === 'string' ? item.text.trim() : '';
          if (!text) continue;
          const rawName = typeof item?.name === 'string' && item.name.trim()
            ? item.name.trim()
            : `Autoprompt ${accumulated.length + 1}`;
          const uniqueName = ensureUniqueVariationName(rawName, accumulated);
          accumulated.push({
            id: createVariationId(),
            name: uniqueName,
            text,
            isActive: true,
          });
        }

        syncNonEmptyParent(accumulated);
        return accumulated;
      });

      setAiStatus({
        type: 'success',
        text: `Generated ${generated.length} new ${generated.length === 1 ? 'autoprompt' : 'autoprompts'}`,
      });
      aiStatusTimerRef.current = setTimeout(() => {
        if (isMountedRef.current) {
          setAiStatus(null);
        }
        aiStatusTimerRef.current = null;
      }, 3500);
    } catch (error: any) {
      if (!isMountedRef.current) return;
      setAiStatus({
        type: 'error',
        text: error?.message || 'Unknown Error: failed to generate autoprompts',
      });
    } finally {
      if (isMountedRef.current) {
        setIsGenerating(false);
      }
    }
  };

  const nonEmptyDrafts = drafts.filter((item) => item.text.trim().length > 0);
  const checkedNonEmptyDrafts = nonEmptyDrafts.filter((item) => item.isActive);
  const activeCount = checkedNonEmptyDrafts.length;
  const areAllChecked = drafts.length > 0 && drafts.every((item) => item.isActive);
  const exportTargets = personas.filter((p) => p.id !== sourcePersonaId);

  const handleOpenExportPicker = () => {
    if (checkedNonEmptyDrafts.length === 0 || exportTargets.length === 0) return;
    setSelectedTargetId((prev) =>
      prev && exportTargets.some((p) => p.id === prev) ? prev : exportTargets[0].id
    );
    setIsExportPickerOpen(true);
  };

  const handleConfirmExport = () => {
    const target = exportTargets.find((p) => p.id === selectedTargetId);
    if (!target || checkedNonEmptyDrafts.length === 0) return;

    const clonedToExport: AutopromptVariation[] = checkedNonEmptyDrafts.map((item) => ({
      id: createVariationId(),
      ...(item.name?.trim() ? { name: item.name.trim() } : {}),
      text: item.text,
      isActive: true,
    }));

    onExportVariations(target.id, clonedToExport);
    setIsExportPickerOpen(false);
    setExportStatus(
      `Exported ${clonedToExport.length} ${clonedToExport.length === 1 ? 'autoprompt' : 'autoprompts'} to ${target.name}`
    );
    if (exportStatusTimerRef.current) {
      clearTimeout(exportStatusTimerRef.current);
    }
    exportStatusTimerRef.current = setTimeout(() => {
      setExportStatus(null);
      exportStatusTimerRef.current = null;
    }, 3000);
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 z-[60]"
      onClick={handleClose}
    >
      <div
        className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-[1346px] max-w-[calc(100vw-2rem)] h-[740px] max-h-[calc(100vh-2rem)] flex flex-col shadow-2xl overflow-hidden font-sans text-xs leading-relaxed relative"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#ffffff10] bg-[#231e30] shrink-0">
          <h2 className="text-lg font-bold text-text-primary flex items-center gap-2.5">
            <BookLibraryIcon className="text-accent shrink-0" size={20} />
            <span>Autoprompt Variation Library</span>
          </h2>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsListLayout((prev) => !prev)}
              className={`h-[30px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                isListLayout
                  ? 'border-accent/40 bg-accent/20 text-accent hover:bg-accent/30'
                  : 'border-white/10 bg-white/5 text-text-secondary hover:text-text-primary hover:bg-white/10'
              }`}
              title={isListLayout ? 'Switch to 3-column grid layout' : 'Switch to full-width list layout'}
              aria-label={isListLayout ? 'Switch to 3-column grid layout' : 'Switch to full-width list layout'}
              aria-pressed={isListLayout}
            >
              {isListLayout ? <LayoutGrid size={13} className="shrink-0" /> : <LayoutList size={13} className="shrink-0" />}
              <span>{isListLayout ? 'Grid View' : 'List View'}</span>
            </button>
            <button
              type="button"
              onClick={handleClose}
              className="w-[30px] h-[30px] flex items-center justify-center text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
              aria-label="Close Autoprompt Variation Library"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body: 3 equal-width variations per row or full-width list */}
        <div className="flex-1 overflow-y-auto p-6 bg-[#251f33]">
          {drafts.length === 0 ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center gap-3 text-text-secondary">
              <BookLibraryIcon size={28} className="text-text-secondary/50" />
              <div className="space-y-1">
                <p className="text-sm font-semibold text-text-primary">Library is empty</p>
                <p className="text-xs text-text-secondary/80">
                  Add at least one autoprompt to enable From library mode.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAddVariation}
                className="px-3.5 h-[34px] rounded-xl bg-accent/20 border border-accent/40 text-accent hover:bg-accent/30 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Plus size={14} />
                <span>Add Variation</span>
              </button>
            </div>
          ) : (
            <div
              className={`grid gap-4 items-start content-start ${
                isListLayout ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-3'
              }`}
            >
              {drafts.map((item, idx) => {
                const displayName = getVariationDisplayName(item, idx);
                const isRenaming = renamingId === item.id;

                return (
                <div key={item.id} className="flex flex-col gap-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-1.5 min-h-[24px]">
                    <div className="flex items-center gap-1 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => handleToggleActive(idx)}
                        className={`p-0 inline-flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                          item.isActive
                            ? 'text-accent hover:text-accent/80'
                            : 'text-text-secondary/35 hover:text-text-secondary/75'
                        }`}
                        title={item.isActive ? `${displayName} is active (click to deactivate)` : `${displayName} is inactive (click to activate)`}
                        aria-label={item.isActive ? `Deactivate ${displayName}` : `Activate ${displayName}`}
                        aria-pressed={item.isActive}
                      >
                        <Check size={13} strokeWidth={2.75} />
                      </button>
                      {isRenaming ? (
                        <div className="flex items-center gap-1 min-w-0 max-w-full">
                          <input
                            type="text"
                            autoFocus
                            maxLength={48}
                            value={renameInput}
                            onChange={(e) => setRenameInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleCommitRename(idx);
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                handleCancelRename();
                              }
                            }}
                            onBlur={() => handleCommitRename(idx)}
                            placeholder={`Autoprompt ${idx + 1}`}
                            className="h-[22px] w-44 max-w-[calc(100%-2.5rem)] min-w-0 bg-bg-input border border-accent rounded-md px-2 text-xs font-semibold text-text-primary focus:outline-none"
                            aria-label={`Rename ${displayName}`}
                          />
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => handleCommitRename(idx)}
                            className="p-0.5 text-accent hover:text-accent/80 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                            title="Save name"
                            aria-label="Save name"
                          >
                            <Check size={13} strokeWidth={2.5} />
                          </button>
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={handleCancelRename}
                            className="p-0.5 text-text-secondary/75 hover:text-text-primary flex items-center justify-center transition-colors cursor-pointer shrink-0"
                            title="Cancel rename"
                            aria-label="Cancel rename"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ) : (
                        <label
                          role="button"
                          tabIndex={0}
                          onClick={() => handleStartRename(item, idx)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleStartRename(item, idx);
                            }
                          }}
                          title={`Click to rename ${displayName}`}
                          className="text-xs font-semibold text-text-secondary hover:text-text-primary leading-4 truncate cursor-pointer transition-colors select-none"
                        >
                          {displayName}
                          {!item.isActive && (
                            <span className="text-text-secondary/60 font-normal"> (inactive)</span>
                          )}
                        </label>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0 text-text-secondary">
                      <button
                        type="button"
                        onClick={() => handleCopyVariation(item)}
                        className="p-1 opacity-80 hover:opacity-100 hover:text-text-primary transition-all cursor-pointer"
                        title={copiedId === item.id ? 'Copied!' : `Copy ${displayName}`}
                        aria-label={`Copy ${displayName}`}
                      >
                        {copiedId === item.id ? (
                          <CopyCheck size={12} className="text-emerald-400 scale-110 transition-transform duration-150" />
                        ) : (
                          <Copy size={12} />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteVariation(idx)}
                        className="p-1 opacity-80 hover:opacity-100 hover:text-red-400 transition-all cursor-pointer"
                        title={`Delete ${displayName}`}
                        aria-label={`Delete ${displayName}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>

                <textarea
                  rows={isListLayout ? 4 : 6}
                  value={item.text}
                  onChange={(e) => handleChangeDraft(idx, e.target.value)}
                  placeholder={`Enter prompt instruction #${idx + 1} (e.g. playfully tease him for being quiet, ask a sudden personal question, etc.)`}
                  className={`w-full bg-bg-input border border-border rounded-xl p-3 text-xs text-text-primary leading-relaxed focus:outline-none focus:border-accent font-sans resize-y transition-opacity ${
                    isListLayout ? 'min-h-[96px]' : 'min-h-[132px]'
                  } ${
                    item.isActive ? 'opacity-100' : 'opacity-45'
                  }`}
                />
              </div>
              );
            })}
          </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-[#ffffff10] bg-[#231e30] shrink-0">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <span className="text-xs text-text-secondary tabular-nums shrink-0">
              {nonEmptyDrafts.length === 0
                ? 'Library is empty — Mode locked to Automatic'
                : activeCount === 0
                  ? `0 active variations (${nonEmptyDrafts.length} inactive) — timer falls back to regular Skip`
                  : `${activeCount} active ${activeCount === 1 ? 'variation' : 'variations'}${
                      nonEmptyDrafts.length > activeCount ? ` (${nonEmptyDrafts.length} total)` : ''
                    }`}
            </span>
            {exportStatus && (
              <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1 shrink-0">
                <Check size={13} />
                {exportStatus}
              </span>
            )}
            {aiStatus && (
              <span
                className={`text-xs font-semibold flex items-center gap-1.5 min-w-0 flex-1 ${
                  aiStatus.type === 'error' ? 'text-red-400' : 'text-emerald-300'
                }`}
                title={aiStatus.text}
              >
                {aiStatus.type === 'success' ? (
                  <Sparkles size={13} className="shrink-0" />
                ) : (
                  <AlertCircle size={13} className="shrink-0" />
                )}
                <span className="leading-snug break-words line-clamp-2">{aiStatus.text}</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleOpenExportPicker}
              disabled={checkedNonEmptyDrafts.length === 0 || exportTargets.length === 0}
              className={`px-3.5 h-[34px] rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                checkedNonEmptyDrafts.length > 0 && exportTargets.length > 0
                  ? 'border-white/10 bg-white/5 text-text-secondary hover:text-text-primary hover:bg-white/10 cursor-pointer'
                  : 'border-white/5 bg-white/5 text-text-secondary/40 opacity-50 cursor-not-allowed'
              }`}
              title={
                checkedNonEmptyDrafts.length === 0
                  ? 'Check at least one non-empty autoprompt to export'
                  : exportTargets.length === 0
                    ? 'No other personas available to export to'
                    : `Export ${checkedNonEmptyDrafts.length} checked ${checkedNonEmptyDrafts.length === 1 ? 'autoprompt' : 'autoprompts'} to another persona`
              }
            >
              <Upload size={13} />
              <span>Export</span>
            </button>
            <button
              type="button"
              onClick={handleToggleAll}
              disabled={drafts.length === 0}
              className={`px-3.5 h-[34px] rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                drafts.length > 0
                  ? 'border-white/10 bg-white/5 text-text-secondary hover:text-text-primary hover:bg-white/10 cursor-pointer'
                  : 'border-white/5 bg-white/5 text-text-secondary/40 opacity-50 cursor-not-allowed'
              }`}
            >
              <Check size={13} />
              <span>{areAllChecked ? 'Uncheck All' : 'Check All'}</span>
            </button>
            <div className="inline-flex items-center h-[34px] rounded-xl border border-purple-400/40 bg-purple-500/20 overflow-hidden">
              <button
                type="button"
                onClick={handleAiGenerate}
                disabled={isGenerating}
                className={`px-3 h-full text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  isGenerating
                    ? 'text-purple-200/80 cursor-wait opacity-80'
                    : 'text-purple-200 hover:bg-purple-500/20 cursor-pointer'
                }`}
                title={`Generate ${aiGenerateCount} new novel ${
                  aiGenerateCount === 1 ? 'autoprompt variant' : 'autoprompt variants'
                } tailored to this persona using Gemini 4 Hydrogen`}
              >
                {isGenerating ? (
                  <Loader2 size={13} className="animate-spin shrink-0" />
                ) : (
                  <Sparkles size={13} className="shrink-0" />
                )}
                <span>{isGenerating ? 'Generating...' : 'AI Generate'}</span>
              </button>
              <div className="h-full flex items-center gap-0.5 pl-1.5 pr-1 border-l border-purple-400/30 bg-[#1e182b]/75">
                <input
                  type="number"
                  min={MIN_AI_GENERATE_COUNT}
                  max={MAX_AI_GENERATE_COUNT}
                  disabled={isGenerating}
                  value={aiGenerateCountInput}
                  onChange={(e) => {
                    const raw = e.target.value;
                    setAiGenerateCountInput(raw);
                    const parsed = parseInt(raw, 10);
                    if (!Number.isNaN(parsed)) {
                      const clamped = clampAiGenerateCount(parsed);
                      setAiGenerateCount(clamped);
                      saveAiGenerateCount(clamped);
                    }
                  }}
                  onBlur={() => {
                    const parsed = parseInt(aiGenerateCountInput, 10);
                    const clamped = clampAiGenerateCount(
                      Number.isNaN(parsed) ? aiGenerateCount : parsed
                    );
                    setAiGenerateCount(clamped);
                    setAiGenerateCountInput(String(clamped));
                    saveAiGenerateCount(clamped);
                  }}
                  className="w-4 h-full bg-transparent text-xs font-mono font-semibold text-purple-100 text-center tabular-nums cursor-text focus:outline-none disabled:opacity-50 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  aria-label="Number of autoprompts to generate"
                  title="Autoprompts to generate (1 to 5)"
                />
                <div className="flex flex-col items-center justify-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    disabled={isGenerating || aiGenerateCount >= MAX_AI_GENERATE_COUNT}
                    onClick={() => {
                      const next = clampAiGenerateCount(aiGenerateCount + 1);
                      setAiGenerateCount(next);
                      setAiGenerateCountInput(String(next));
                      saveAiGenerateCount(next);
                    }}
                    className="w-3.5 h-3 rounded-sm flex items-center justify-center text-purple-200/80 hover:text-purple-100 hover:bg-purple-400/20 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    title="Increase generation count"
                    aria-label="Increase generation count"
                  >
                    <ChevronUp size={10} strokeWidth={2.5} />
                  </button>
                  <button
                    type="button"
                    disabled={isGenerating || aiGenerateCount <= MIN_AI_GENERATE_COUNT}
                    onClick={() => {
                      const next = clampAiGenerateCount(aiGenerateCount - 1);
                      setAiGenerateCount(next);
                      setAiGenerateCountInput(String(next));
                      saveAiGenerateCount(next);
                    }}
                    className="w-3.5 h-3 rounded-sm flex items-center justify-center text-purple-200/80 hover:text-purple-100 hover:bg-purple-400/20 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    title="Decrease generation count"
                    aria-label="Decrease generation count"
                  >
                    <ChevronDown size={10} strokeWidth={2.5} />
                  </button>
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleAddVariation}
              className="px-3.5 h-[34px] rounded-xl bg-accent/20 border border-accent/40 text-accent hover:bg-accent/30 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus size={14} />
              <span>Add Variation</span>
            </button>
            <button
              type="button"
              onClick={handleDone}
              className="px-5 h-[34px] rounded-xl text-xs font-semibold text-[#1e1a29] bg-accent hover:bg-accent/90 transition-colors cursor-pointer shadow-sm whitespace-nowrap"
            >
              Done
            </button>
          </div>
        </div>

        {/* Target Persona Picker Overlay for Export */}
        {isExportPickerOpen && (
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4 z-[70]"
            onClick={() => setIsExportPickerOpen(false)}
          >
            <div
              className="bg-[#2a2438] border border-[#ffffff18] rounded-2xl w-full max-w-md shadow-2xl overflow-hidden flex flex-col font-sans text-xs"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-5 py-4 border-b border-[#ffffff10] bg-[#231e30]">
                <div>
                  <h3 className="text-sm font-bold text-text-primary flex items-center gap-2">
                    <Upload size={15} className="text-accent" />
                    <span>Export Checked Autoprompts</span>
                  </h3>
                  <p className="text-[11px] text-text-secondary mt-0.5">
                    Add {checkedNonEmptyDrafts.length} checked {checkedNonEmptyDrafts.length === 1 ? 'prompt' : 'prompts'} from {sourcePersonaName} to another persona
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsExportPickerOpen(false)}
                  className="w-7 h-7 flex items-center justify-center text-text-secondary hover:text-text-primary rounded-lg hover:bg-white/5 transition-colors cursor-pointer"
                  aria-label="Close export picker"
                >
                  <X size={15} />
                </button>
              </div>

              <div className="p-4 bg-[#251f33] flex flex-col gap-2 max-h-72 overflow-y-auto">
                {exportTargets.map((target) => {
                  const isSelected = target.id === selectedTargetId;
                  const targetColors = resolvePersonaColors(target.colors, target.id);
                  const existingCount = normalizeInitiativeVariations(target.initiativeVariations).length;

                  return (
                    <button
                      key={target.id}
                      type="button"
                      onClick={() => setSelectedTargetId(target.id)}
                      className={`w-full p-2.5 rounded-xl border text-left flex items-center gap-3 transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-accent/15 border-accent/60 ring-1 ring-accent/40'
                          : 'bg-[#201a2c] border-white/10 hover:border-white/25 hover:bg-white/5'
                      }`}
                    >
                      <div className="w-9 h-9 text-lg leading-none shrink-0 bg-black/30 rounded-lg flex items-center justify-center overflow-hidden">
                        <PersonaAvatar avatar={target.avatar} alt={target.name} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div
                          className="text-xs font-semibold truncate"
                          style={{ color: targetColors.nameColor }}
                        >
                          {target.name}
                        </div>
                        <div className="text-[11px] text-text-secondary truncate mt-0.5">
                          {existingCount} existing {existingCount === 1 ? 'variation' : 'variations'}
                        </div>
                      </div>
                      {isSelected && (
                        <span className="w-5 h-5 rounded-full bg-accent text-[#1e1a29] flex items-center justify-center shrink-0">
                          <Check size={12} strokeWidth={2.5} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-[#ffffff10] bg-[#231e30]">
                <button
                  type="button"
                  onClick={() => setIsExportPickerOpen(false)}
                  className="px-4 py-1.5 rounded-xl border border-white/10 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 cursor-pointer transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleConfirmExport}
                  disabled={!selectedTargetId}
                  className="px-4 py-1.5 rounded-xl text-xs font-semibold text-[#1e1a29] bg-accent hover:bg-accent/90 disabled:opacity-50 cursor-pointer transition-colors inline-flex items-center gap-1.5"
                >
                  <Upload size={12} />
                  <span>Export</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
