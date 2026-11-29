import React, { useState, useRef, useEffect } from 'react';
import { PronunciationRule } from '../lib/types';
import { X, Plus, Play, Square, Trash2, Pencil, Loader2, Volume2 } from 'lucide-react';

interface PronunciationModalProps {
  rules: PronunciationRule[];
  voice: string;
  model: string;
  onChangeRules: (nextRules: PronunciationRule[]) => void;
  onClose: () => void;
}

type ModalView = 'list' | 'form';

let previewAudioCtx: AudioContext | null = null;

function getPreviewAudioContext(): AudioContext {
  if (!previewAudioCtx || previewAudioCtx.state === 'closed') {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    previewAudioCtx = new AudioCtx();
  }
  if (previewAudioCtx.state === 'suspended') {
    previewAudioCtx.resume().catch(() => {});
  }
  return previewAudioCtx;
}

export function PronunciationModal({
  rules,
  voice,
  model,
  onChangeRules,
  onClose
}: PronunciationModalProps) {
  const [view, setView] = useState<ModalView>('list');
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [phraseInput, setPhraseInput] = useState('');
  const [pronunciationInput, setPronunciationInput] = useState('');
  const [deleteTargetRule, setDeleteTargetRule] = useState<PronunciationRule | null>(null);

  const [previewTargetId, setPreviewTargetId] = useState<string | null>(null);
  const [previewState, setPreviewState] = useState<'idle' | 'loading' | 'playing'>('idle');
  const [previewError, setPreviewError] = useState<string | null>(null);

  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const playTokenRef = useRef(0);

  const stopPreview = () => {
    playTokenRef.current += 1;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.stop();
        activeSourceRef.current.disconnect();
      } catch (e) {}
      activeSourceRef.current = null;
    }
    setPreviewTargetId(null);
    setPreviewState('idle');
  };

  useEffect(() => {
    return () => {
      stopPreview();
    };
  }, []);

  const handlePlayPreview = async (pronunciationText: string, targetId: string) => {
    const trimmed = pronunciationText.trim();
    if (!trimmed) return;

    if (previewTargetId === targetId && previewState !== 'idle') {
      stopPreview();
      return;
    }

    stopPreview();
    const token = ++playTokenRef.current;
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setPreviewTargetId(targetId);
    setPreviewState('loading');
    setPreviewError(null);

    try {
      const response = await fetch('/api/gemini/preview-pronunciation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: trimmed,
          voiceName: voice,
          model
        }),
        signal: controller.signal
      });

      if (!response.ok) {
        let errorMessage = 'Failed to preview pronunciation';
        try {
          const errData = await response.json();
          if (errData?.error) errorMessage = errData.error;
        } catch (e) {}
        throw new Error(errorMessage);
      }

      const arrayBuffer = await response.arrayBuffer();
      if (token !== playTokenRef.current) return;

      const ctx = getPreviewAudioContext();
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
      if (token !== playTokenRef.current) return;

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);
      source.onended = () => {
        if (activeSourceRef.current === source) {
          activeSourceRef.current = null;
          setPreviewTargetId(null);
          setPreviewState('idle');
        }
      };

      activeSourceRef.current = source;
      setPreviewState('playing');
      source.start(0);
    } catch (err: any) {
      if (err?.name === 'AbortError' || token !== playTokenRef.current) return;
      console.error('Pronunciation preview error:', err);
      setPreviewError(err?.message || 'Failed to preview pronunciation');
      setPreviewTargetId(null);
      setPreviewState('idle');
    }
  };

  const openAddForm = () => {
    stopPreview();
    setPreviewError(null);
    setEditingRuleId(null);
    setPhraseInput('');
    setPronunciationInput('');
    setView('form');
  };

  const openEditForm = (rule: PronunciationRule) => {
    stopPreview();
    setPreviewError(null);
    setEditingRuleId(rule.id);
    setPhraseInput(rule.phrase);
    setPronunciationInput(rule.pronunciation);
    setView('form');
  };

  const handleBackToList = () => {
    stopPreview();
    setPreviewError(null);
    setEditingRuleId(null);
    setView('list');
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPhrase = phraseInput.trim();
    const trimmedPronunciation = pronunciationInput.trim();
    if (!trimmedPhrase || !trimmedPronunciation) return;

    stopPreview();
    setPreviewError(null);

    if (editingRuleId) {
      onChangeRules(
        rules.map((rule) =>
          rule.id === editingRuleId
            ? { ...rule, phrase: trimmedPhrase, pronunciation: trimmedPronunciation }
            : rule
        )
      );
    } else {
      const newRule: PronunciationRule = {
        id: `pron-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        phrase: trimmedPhrase,
        pronunciation: trimmedPronunciation
      };
      onChangeRules([...rules, newRule]);
    }

    setEditingRuleId(null);
    setPhraseInput('');
    setPronunciationInput('');
    setView('list');
  };

  const handleConfirmDeleteRule = () => {
    if (!deleteTargetRule) return;
    if (previewTargetId === deleteTargetRule.id) {
      stopPreview();
    }
    onChangeRules(rules.filter((rule) => rule.id !== deleteTargetRule.id));
    setDeleteTargetRule(null);
  };

  const handleCloseModal = () => {
    stopPreview();
    onClose();
  };

  const canPreviewOrSave = phraseInput.trim().length > 0 && pronunciationInput.trim().length > 0;
  const isFormPreviewActive = previewTargetId === 'form-preview' && previewState !== 'idle';

  return (
    <div
      className="fixed inset-0 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4 z-[60]"
      onClick={handleCloseModal}
    >
      <div
        className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-full max-w-3xl shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#ffffff10] bg-[#231e30]">
          <div>
            <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
              <Volume2 className="text-accent" size={20} />
              {view === 'list'
                ? 'Pronunciation'
                : editingRuleId
                  ? 'Edit Pronunciation'
                  : 'Add Pronunciation'}
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              {view === 'list'
                ? 'Manage phonetic spelling overrides for spoken words and phrases'
                : 'Specify a phrase and how it should be pronounced aloud'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCloseModal}
            className="p-2 text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
            title="Close"
          >
            <X size={20} />
          </button>
        </div>

        {view === 'list' ? (
          <div className="p-6 bg-[#251f33] flex flex-col gap-5">
            {previewError && (
              <div className="px-3.5 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs">
                {previewError}
              </div>
            )}

            {/* Table */}
            <div className="rounded-2xl border border-white/10 bg-[#201a2c] overflow-hidden">
              <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_84px] items-center gap-3 px-4 py-2.5 border-b border-white/10 bg-[#231e30]">
                <span className="text-xs font-semibold text-text-secondary">Phrase</span>
                <span className="text-xs font-semibold text-text-secondary">Pronunciation</span>
                <span className="sr-only">Actions</span>
              </div>

              {rules.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-text-secondary">
                  No pronunciation overrides added yet.
                </div>
              ) : (
                <div className="max-h-[260px] overflow-y-auto divide-y divide-white/5">
                  {rules.map((rule) => {
                    const isRowActive = previewTargetId === rule.id && previewState !== 'idle';
                    const isRowLoading = previewTargetId === rule.id && previewState === 'loading';
                    const isRowPlaying = previewTargetId === rule.id && previewState === 'playing';

                    return (
                      <div
                        key={rule.id}
                        className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_84px] items-center gap-3 px-4 py-3 hover:bg-white/[0.03] transition-colors"
                      >
                        <span className="text-xs font-semibold text-text-primary truncate" title={rule.phrase}>
                          {rule.phrase}
                        </span>
                        <span className="text-xs text-text-primary/90 truncate" title={rule.pronunciation}>
                          {rule.pronunciation}
                        </span>
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => handlePlayPreview(rule.pronunciation, rule.id)}
                            className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                              isRowActive
                                ? 'text-accent bg-accent/15'
                                : 'text-text-secondary hover:text-accent hover:bg-white/10'
                            }`}
                            title={isRowPlaying ? 'Stop preview' : 'Preview pronunciation'}
                            aria-label={isRowPlaying ? `Stop preview for ${rule.phrase}` : `Preview pronunciation for ${rule.phrase}`}
                          >
                            {isRowLoading ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : isRowPlaying ? (
                              <Square size={13} fill="currentColor" />
                            ) : (
                              <Play size={13} fill="currentColor" />
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => setDeleteTargetRule(rule)}
                            className="p-1.5 rounded-lg text-text-secondary hover:text-red-400 hover:bg-white/10 transition-colors cursor-pointer"
                            title="Delete pronunciation"
                            aria-label={`Delete ${rule.phrase}`}
                          >
                            <Trash2 size={14} />
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditForm(rule)}
                            className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-white/10 transition-colors cursor-pointer"
                            title="Edit pronunciation"
                            aria-label={`Edit ${rule.phrase}`}
                          >
                            <Pencil size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={openAddForm}
                className="px-4 py-2 rounded-xl bg-accent/20 border border-accent/40 text-accent hover:bg-accent/30 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                <Plus size={14} className="shrink-0" />
                <span className="leading-none">Add Pronunciation</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSaveRule} className="p-6 bg-[#251f33] flex flex-col gap-4">
            <div>
              <div className="h-4 flex items-center mb-1.5">
                <label className="text-xs font-semibold text-text-secondary leading-4">
                  Phrase
                </label>
              </div>
              <input
                type="text"
                autoFocus
                value={phraseInput}
                onChange={(e) => setPhraseInput(e.target.value)}
                placeholder="Word or phrase to override (case-insensitive)"
                className="block w-full bg-bg-input border border-border rounded-xl px-3.5 py-2.5 text-xs font-medium text-text-primary placeholder:text-text-secondary/50 focus:outline-none focus:border-accent"
              />
            </div>

            <div>
              <div className="h-4 flex items-center mb-1.5">
                <label className="text-xs font-semibold text-text-secondary leading-4">
                  Pronunciation
                </label>
              </div>
              <input
                type="text"
                value={pronunciationInput}
                onChange={(e) => setPronunciationInput(e.target.value)}
                placeholder="Spell it how it sounds, e.g. GIF → jiff, mobile → mobull"
                className="block w-full bg-bg-input border border-border rounded-xl px-3.5 py-2.5 text-xs font-medium text-text-primary placeholder:text-text-secondary/50 focus:outline-none focus:border-accent"
              />
            </div>

            <div className="flex flex-col items-start gap-2">
              <button
                type="button"
                disabled={!canPreviewOrSave}
                onClick={() => handlePlayPreview(pronunciationInput, 'form-preview')}
                className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap ${
                  !canPreviewOrSave
                    ? 'bg-white/5 border-white/10 text-text-secondary/40 cursor-not-allowed opacity-50'
                    : isFormPreviewActive
                      ? 'bg-accent/20 border-accent/40 text-accent cursor-pointer'
                      : 'bg-bg-input border-border text-text-primary hover:bg-white/5 hover:border-accent/50 cursor-pointer'
                }`}
              >
                {previewTargetId === 'form-preview' && previewState === 'loading' ? (
                  <Loader2 size={13} className="animate-spin shrink-0" />
                ) : previewTargetId === 'form-preview' && previewState === 'playing' ? (
                  <Square size={12} fill="currentColor" className="shrink-0" />
                ) : (
                  <Play size={12} fill="currentColor" className="shrink-0" />
                )}
                <span className="leading-none">Preview Pronunciation</span>
              </button>

              {previewError && (
                <p className="text-xs text-red-400">{previewError}</p>
              )}
            </div>

            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={handleBackToList}
                className="px-3 py-2 rounded-xl text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors cursor-pointer"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={!canPreviewOrSave}
                className={`px-5 py-2 rounded-xl text-xs font-semibold transition-all ${
                  canPreviewOrSave
                    ? 'bg-accent text-[#1e1a29] hover:bg-accent/90 cursor-pointer shadow-sm'
                    : 'bg-white/5 border border-white/10 text-text-secondary/40 cursor-not-allowed opacity-50'
                }`}
              >
                Save
              </button>
            </div>
          </form>
        )}
      </div>

      {deleteTargetRule && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 z-[70]"
          onClick={() => setDeleteTargetRule(null)}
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
                onClick={() => setDeleteTargetRule(null)}
                className="px-3.5 py-1.5 rounded-xl border border-white/10 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 cursor-pointer transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteRule}
                className="px-3.5 py-1.5 rounded-xl bg-red-500/20 border border-red-500/40 text-red-400 hover:bg-red-500/30 text-xs font-semibold cursor-pointer transition-colors"
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
