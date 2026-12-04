import React, { useEffect, useRef, useState } from 'react';
import { X, ShieldBan, Plus, Trash2, RotateCcw, RefreshCw, MessageSquareQuote, Minus, Volume2, VolumeX } from 'lucide-react';
import { ReplyBlacklistConfig, ReplyBlacklistRecoveryMode } from '../lib/types';
import {
  DEFAULT_REPLY_BLACKLIST_CONFIG,
  DEFAULT_REPLY_BLACKLIST_PHRASES,
  DEFAULT_SNAPBACK_TEXT,
  MAX_SNAPBACK_VARIANTS,
  MIN_REPLY_BLACKLIST_THRESHOLD,
  MAX_REPLY_BLACKLIST_THRESHOLD,
  clampReplyBlacklistThreshold,
  normalizeReplyBlacklistPhrases,
  normalizeSnapbackVariants,
} from '../lib/replyBlacklist';
import { playSnapbackIndicatorSound, preloadSnapbackIndicatorSound } from '../lib/audioClips';
import { triggerSnapbackGlitchFx } from '../lib/snapbackFx';

export interface ReplyBlacklistModalProps {
  config: ReplyBlacklistConfig;
  onClose: () => void;
  onSave: (nextConfig: ReplyBlacklistConfig) => void;
}

export function ReplyBlacklistModal({ config, onClose, onSave }: ReplyBlacklistModalProps) {
  const [phrases, setPhrases] = useState<string[]>(() => [...(config.phrases || [])]);
  const [newPhraseInput, setNewPhraseInput] = useState('');
  const [consecutiveThreshold, setConsecutiveThreshold] = useState<number>(() =>
    clampReplyBlacklistThreshold(config.consecutiveThreshold)
  );
  const [recoveryMode, setRecoveryMode] = useState<ReplyBlacklistRecoveryMode>(
    config.recoveryMode === 'regenerate' ? 'regenerate' : 'snapback'
  );
  const [snapbackVariants, setSnapbackVariants] = useState<string[]>(() => {
    const initial = normalizeSnapbackVariants(config.snapbackVariants);
    if (initial.length > 0) return initial;
    return [config.snapbackText?.trim() || DEFAULT_SNAPBACK_TEXT];
  });
  const [newSnapbackInput, setNewSnapbackInput] = useState('');
  const [snapbackSoundEnabled, setSnapbackSoundEnabled] = useState<boolean>(
    config.snapbackSoundEnabled ?? DEFAULT_REPLY_BLACKLIST_CONFIG.snapbackSoundEnabled
  );
  const [snapbackDeleteOrphaned, setSnapbackDeleteOrphaned] = useState<boolean>(
    config.snapbackDeleteOrphaned ?? DEFAULT_REPLY_BLACKLIST_CONFIG.snapbackDeleteOrphaned
  );
  const soundButtonRef = useRef<HTMLButtonElement | null>(null);
  const fxCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    preloadSnapbackIndicatorSound();
    return () => {
      fxCleanupRef.current?.();
      fxCleanupRef.current = null;
    };
  }, []);

  const handleAddPhrase = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newPhraseInput.trim();
    if (!trimmed) return;
    setPhrases((prev) => normalizeReplyBlacklistPhrases([trimmed, ...prev]));
    setNewPhraseInput('');
  };

  const handleRemovePhrase = (indexToRemove: number) => {
    setPhrases((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleAddSnapbackVariant = (e: React.FormEvent) => {
    e.preventDefault();
    if (snapbackVariants.length >= MAX_SNAPBACK_VARIANTS) return;
    const trimmed = newSnapbackInput.trim();
    if (!trimmed) return;
    setSnapbackVariants((prev) => normalizeSnapbackVariants([...prev, trimmed]));
    setNewSnapbackInput('');
  };

  const handleRemoveSnapbackVariant = (indexToRemove: number) => {
    setSnapbackVariants((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleResetDefaults = () => {
    setPhrases([...DEFAULT_REPLY_BLACKLIST_PHRASES]);
    setConsecutiveThreshold(DEFAULT_REPLY_BLACKLIST_CONFIG.consecutiveThreshold);
    setRecoveryMode(DEFAULT_REPLY_BLACKLIST_CONFIG.recoveryMode);
    setSnapbackVariants([DEFAULT_SNAPBACK_TEXT]);
    setNewSnapbackInput('');
    setSnapbackSoundEnabled(DEFAULT_REPLY_BLACKLIST_CONFIG.snapbackSoundEnabled);
    setSnapbackDeleteOrphaned(DEFAULT_REPLY_BLACKLIST_CONFIG.snapbackDeleteOrphaned);
  };

  const handleSaveClick = () => {
    const cleanedVariants = normalizeSnapbackVariants(snapbackVariants);
    const finalVariants = cleanedVariants.length > 0 ? cleanedVariants : [DEFAULT_SNAPBACK_TEXT];
    onSave({
      phrases: normalizeReplyBlacklistPhrases(phrases),
      consecutiveThreshold: clampReplyBlacklistThreshold(consecutiveThreshold),
      recoveryMode,
      snapbackText: finalVariants[0],
      snapbackVariants: finalVariants,
      snapbackAutoContinue: true,
      snapbackSoundEnabled,
      snapbackDeleteOrphaned,
    });
  };

  return (
    <div
      className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-[1346px] max-w-[calc(100vw-2rem)] h-[740px] max-h-[calc(100vh-2rem)] flex flex-col shadow-2xl overflow-hidden font-sans text-xs leading-relaxed"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#ffffff10] bg-[#231e30] shrink-0">
          <div className="min-w-0 pr-3">
            <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
              <ShieldBan className="text-accent shrink-0" size={20} />
              <span>Reply Blacklist</span>
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Listed refusal phrases are intercepted live, rewound to the prior completed sentence, and cleared from model context.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer shrink-0"
            aria-label="Close Reply Blacklist"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 min-h-0 p-6 bg-[#251f33] grid grid-cols-1 lg:grid-cols-2 gap-5 overflow-y-auto lg:overflow-hidden">
          {/* Section 1: Blocked Refusal Phrases (Left Column) */}
          <div className="min-h-[260px] lg:min-h-0 lg:h-full p-4 rounded-2xl bg-[#201a2c] border border-white/10 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-primary">
                Blacklisted Phrases
              </span>
              <span className="text-[11px] font-mono tabular-nums text-text-secondary">
                {phrases.length} listed
              </span>
            </div>

            <form onSubmit={handleAddPhrase} className="flex gap-2">
              <input
                type="text"
                value={newPhraseInput}
                onChange={(e) => setNewPhraseInput(e.target.value)}
                placeholder="Add phrase or sentence fragment to strip verbatim..."
                className="flex-1 bg-bg-input border border-border rounded-xl px-3.5 py-2 text-xs font-medium text-text-primary focus:outline-none focus:border-accent transition-colors"
              />
              <button
                type="submit"
                disabled={!newPhraseInput.trim()}
                className="px-4 py-2 rounded-xl bg-accent/20 border border-accent/35 text-accent hover:bg-accent/30 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus size={14} />
                <span>Add</span>
              </button>
            </form>

            {phrases.length > 0 ? (
              <div className="flex-1 min-h-0 overflow-y-auto rounded-xl border border-white/10 bg-bg-input/60 divide-y divide-white/5">
                {phrases.map((phrase, idx) => (
                  <div
                    key={`${phrase}-${idx}`}
                    className="flex items-center justify-between gap-3 px-3.5 py-2 hover:bg-white/[0.03] transition-colors group"
                  >
                    <span className="text-xs text-text-primary/95 break-words min-w-0 flex-1">
                      {phrase}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemovePhrase(idx)}
                      className="p-1.5 rounded-lg text-text-secondary/70 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                      title="Remove phrase"
                      aria-label={`Remove phrase ${phrase}`}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex-1 flex items-center justify-center rounded-xl border border-dashed border-white/10 px-4 py-5 text-center text-xs text-text-secondary">
                No blacklisted phrases configured. Add one above or click Reset Defaults to restore model refusal filters.
              </div>
            )}
          </div>

          {/* Section 2: Refusal Recovery Mode (Right Column) */}
          <div className="lg:h-full lg:min-h-0 p-4 rounded-2xl bg-[#201a2c] border border-white/10 flex flex-col gap-4 overflow-y-auto">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div
                role="button"
                tabIndex={0}
                aria-pressed={recoveryMode === 'snapback'}
                onClick={() => setRecoveryMode('snapback')}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setRecoveryMode('snapback');
                  }
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-center gap-1 select-none ${
                  recoveryMode === 'snapback'
                    ? 'bg-accent/15 border-accent/50 text-text-primary'
                    : 'bg-bg-input/60 border-white/10 text-text-secondary hover:text-text-primary hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <MessageSquareQuote
                      size={15}
                      className={`shrink-0 ${recoveryMode === 'snapback' ? 'text-accent' : ''}`}
                    />
                    <span className="text-xs font-semibold truncate">Affirmative Snapback</span>
                  </div>

                  <button
                    ref={soundButtonRef}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      const next = !snapbackSoundEnabled;
                      setSnapbackSoundEnabled(next);
                      if (next) {
                        playSnapbackIndicatorSound();
                        if (soundButtonRef.current) {
                          fxCleanupRef.current?.();
                          fxCleanupRef.current = triggerSnapbackGlitchFx({
                            targetEl: soundButtonRef.current,
                            variant: 'button',
                          });
                        }
                      }
                    }}
                    className={`h-6 px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition-colors cursor-pointer border whitespace-nowrap shrink-0 ${
                      snapbackSoundEnabled
                        ? 'border-accent/45 bg-accent/20 text-accent shadow-xs'
                        : 'border-white/10 bg-white/5 text-text-secondary hover:text-text-primary'
                    }`}
                    title={
                      snapbackSoundEnabled
                        ? 'SFX On — plays audio cue when Affirmative Snapback triggers (Click to turn off)'
                        : 'SFX Off — click to turn on audio cue when Affirmative Snapback triggers'
                    }
                    aria-pressed={snapbackSoundEnabled}
                  >
                    {snapbackSoundEnabled ? (
                      <Volume2 size={12} className="shrink-0" />
                    ) : (
                      <VolumeX size={12} className="shrink-0" />
                    )}
                    <span className="leading-none">
                      {snapbackSoundEnabled ? 'SFX On' : 'SFX Off'}
                    </span>
                  </button>
                </div>
                <div className="text-[11px] text-text-secondary pl-[23px]">
                  Instantly intercepts and replaces a refusal
                </div>
              </div>

              <button
                type="button"
                onClick={() => setRecoveryMode('regenerate')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-2.5 ${
                  recoveryMode === 'regenerate'
                    ? 'bg-accent/15 border-accent/50 text-text-primary'
                    : 'bg-bg-input/60 border-white/10 text-text-secondary hover:text-text-primary hover:border-white/20'
                }`}
              >
                <RefreshCw
                  size={15}
                  className={`mt-0.5 shrink-0 ${recoveryMode === 'regenerate' ? 'text-accent' : ''}`}
                />
                <div className="min-w-0">
                  <div className="text-xs font-semibold">Auto-Regenerate</div>
                  <div className="text-[11px] text-text-secondary mt-0.5">
                    Rerolls a clean reply and updates session context
                  </div>
                </div>
              </button>
            </div>

            {recoveryMode === 'snapback' && (
              <div className="flex-1 min-h-0 flex flex-col gap-3">
                <div className="pt-2.5 flex-1 min-h-0 flex flex-col gap-2.5 border-t border-white/5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-text-primary">
                      Snapback Replacement Text
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-text-secondary">
                      {snapbackVariants.length}/{MAX_SNAPBACK_VARIANTS} added
                    </span>
                  </div>

                  <form onSubmit={handleAddSnapbackVariant} className="flex gap-2">
                    <input
                      type="text"
                      value={newSnapbackInput}
                      onChange={(e) => setNewSnapbackInput(e.target.value)}
                      disabled={snapbackVariants.length >= MAX_SNAPBACK_VARIANTS}
                      placeholder={
                        snapbackVariants.length >= MAX_SNAPBACK_VARIANTS
                          ? `Maximum of ${MAX_SNAPBACK_VARIANTS} variants reached`
                          : 'Add snapback replacement variant...'
                      }
                      className="flex-1 bg-bg-input border border-border rounded-xl px-3.5 py-2 text-xs font-medium text-text-primary focus:outline-none focus:border-accent transition-colors disabled:opacity-50"
                    />
                    <button
                      type="submit"
                      disabled={
                        !newSnapbackInput.trim() ||
                        snapbackVariants.length >= MAX_SNAPBACK_VARIANTS
                      }
                      className="px-4 py-2 rounded-xl bg-accent/20 border border-accent/35 text-accent hover:bg-accent/30 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus size={14} />
                      <span>Add</span>
                    </button>
                  </form>

                  {snapbackVariants.length > 0 ? (
                    <div className="flex-1 min-h-[120px] overflow-y-auto rounded-xl border border-white/10 bg-bg-input/60 divide-y divide-white/5">
                      {snapbackVariants.map((variant, idx) => (
                        <div
                          key={`${variant}-${idx}`}
                          className="flex items-center justify-between gap-3 px-3.5 py-2 hover:bg-white/[0.03] transition-colors group"
                        >
                          <span className="text-xs text-text-primary/95 break-words min-w-0 flex-1">
                            {variant}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveSnapbackVariant(idx)}
                            className="p-1.5 rounded-lg text-text-secondary/70 hover:text-red-400 hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                            title="Remove variant"
                            aria-label={`Remove snapback variant ${variant}`}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="flex-1 min-h-[120px] flex items-center justify-center rounded-xl border border-dashed border-white/10 px-4 py-5 text-center text-xs text-text-secondary">
                      No snapback variants listed. Add up to {MAX_SNAPBACK_VARIANTS} above (defaults to "{DEFAULT_SNAPBACK_TEXT}" on save).
                    </div>
                  )}

                  <span className="text-[11px] text-text-secondary">
                    Replaces the stripped refusal inside the agent's bubble before silently resetting live context and continuing. Multiple variants are chosen at random.
                  </span>
                </div>

                <div className="mt-auto pt-3 border-t border-white/5 flex items-center justify-between gap-3 shrink-0">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-text-primary">
                      Delete Orphaned Snapback Bubble
                    </div>
                    <div className="text-[11px] text-text-secondary mt-0.5">
                      Instantly removes the bubble from chat history and model context if it contains only the replacement text.
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setSnapbackDeleteOrphaned((prev) => !prev)}
                    aria-pressed={snapbackDeleteOrphaned}
                    className={`h-8 w-20 rounded-xl text-xs font-semibold flex items-center justify-center border transition-colors cursor-pointer shrink-0 ${
                      snapbackDeleteOrphaned
                        ? 'border-accent/45 bg-accent/20 text-accent shadow-xs'
                        : 'border-white/10 bg-bg-input/60 text-text-secondary hover:text-text-primary hover:border-white/20'
                    }`}
                  >
                    {snapbackDeleteOrphaned ? 'On' : 'Off'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-[#ffffff10] bg-[#231e30] shrink-0">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="h-[34px] px-3.5 rounded-xl border border-white/10 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Reset Defaults</span>
            </button>

            <div
              className="h-[34px] flex items-center gap-2 bg-bg-input border border-border rounded-xl pl-2.5 pr-1 shrink-0"
              title="Consecutive Refusal Recovery: automatically intervenes after this many consecutive refusals at the same turn"
            >
              <span className="text-[11px] font-medium text-text-secondary whitespace-nowrap">
                Consecutive Refusals
              </span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() =>
                    setConsecutiveThreshold((prev) =>
                      Math.max(MIN_REPLY_BLACKLIST_THRESHOLD, prev - 1)
                    )
                  }
                  disabled={consecutiveThreshold <= MIN_REPLY_BLACKLIST_THRESHOLD}
                  className="w-5 h-5 rounded-md flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  aria-label="Decrease refusal threshold"
                >
                  <Minus size={11} />
                </button>
                <span className="w-6 text-center font-mono text-xs font-semibold tabular-nums text-accent">
                  {consecutiveThreshold}x
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setConsecutiveThreshold((prev) =>
                      Math.min(MAX_REPLY_BLACKLIST_THRESHOLD, prev + 1)
                    )
                  }
                  disabled={consecutiveThreshold >= MAX_REPLY_BLACKLIST_THRESHOLD}
                  className="w-5 h-5 rounded-md flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  aria-label="Increase refusal threshold"
                >
                  <Plus size={11} />
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-white/10 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSaveClick}
              className="px-5 py-2 rounded-xl text-xs font-semibold text-[#1e1a29] bg-accent hover:bg-accent/90 transition-colors cursor-pointer shadow-sm"
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
