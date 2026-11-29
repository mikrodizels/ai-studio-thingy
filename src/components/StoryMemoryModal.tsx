import React, { useState, useMemo } from 'react';
import { X, BookOpen, Sparkles, Trash2, Lock, Unlock, AlertCircle, RotateCcw } from 'lucide-react';
import { useAppState } from '../lib/state';
import { useLiveAPI } from '../lib/useLiveAPI';
import { getUnsummarizedAgedTurns, partitionTurnsForContext } from '../lib/stability';
import { getPersonaName } from '../lib/presets';

export interface StoryMemoryModalProps {
  onClose: () => void;
}

export function StoryMemoryModal({ onClose }: StoryMemoryModalProps) {
  const {
    turns,
    template,
    storyMemory,
    setStoryMemory,
    clearStoryMemory,
    stabilityConfig,
  } = useAppState();
  const { summarizeAgedMemoryNow } = useLiveAPI();

  const [draftSummary, setDraftSummary] = useState(storyMemory.summary);
  const [isLockedByUser, setIsLockedByUser] = useState(Boolean(storyMemory.isLockedByUser));
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const personaName = useMemo(() => getPersonaName(template), [template]);
  const { agedTurns, recentTurns } = useMemo(
    () => partitionTurnsForContext(turns, stabilityConfig.verbatimTurnWindow),
    [turns, stabilityConfig.verbatimTurnWindow]
  );
  const unsummarizedCount = useMemo(
    () => getUnsummarizedAgedTurns(agedTurns, storyMemory).length,
    [agedTurns, storyMemory]
  );

  const handleSummarizeNow = async () => {
    if (isSummarizing) return;
    setErrorMsg(null);
    setIsSummarizing(true);
    try {
      // Sync current edited draft before merging newly aged turns
      if (draftSummary !== storyMemory.summary || isLockedByUser !== Boolean(storyMemory.isLockedByUser)) {
        setStoryMemory({
          ...storyMemory,
          summary: draftSummary,
          isLockedByUser,
        });
      }
      const res = await summarizeAgedMemoryNow(true);
      if (!res.ok) {
        setErrorMsg(res.error || 'Could not summarize aged turns right now.');
        return;
      }
      const latest = useAppState.getState().storyMemory;
      setDraftSummary(latest.summary);
    } finally {
      setIsSummarizing(false);
    }
  };

  const handleClear = () => {
    setErrorMsg(null);
    setDraftSummary('');
    setIsLockedByUser(true);
    clearStoryMemory();
  };

  const handleSave = () => {
    setStoryMemory({
      ...storyMemory,
      summary: draftSummary.trim(),
      isLockedByUser,
      updatedAt: draftSummary.trim() ? (storyMemory.updatedAt || new Date().toISOString()) : null,
      ...(draftSummary.trim() ? {} : { summarizedUpToTurnId: null, summarizedTurnCount: 0 }),
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-full max-w-2xl h-[740px] max-h-[calc(100vh-2rem)] flex flex-col shadow-2xl overflow-hidden font-sans text-xs leading-relaxed"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#ffffff10] bg-[#231e30] shrink-0">
          <div className="min-w-0 pr-3">
            <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
              <BookOpen className="text-accent shrink-0" size={20} />
              <span>Story &amp; Continuity Memory</span>
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Compacted memory stays pinned for <span className="text-text-primary font-medium">{personaName}</span> across rolling session refreshes and checkpoints.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer shrink-0"
            aria-label="Close Story Memory"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 min-h-0 p-6 bg-[#251f33] flex flex-col gap-4 overflow-y-auto">
          {/* Summary Window Coverage Bar */}
          <div className="grid grid-cols-3 gap-3 p-3.5 rounded-2xl bg-[#201a2c] border border-white/10 shrink-0">
            <div className="flex flex-col">
              <span className="text-[11px] text-text-secondary">Aged Window</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-text-primary">
                {agedTurns.length} turns
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[11px] text-text-secondary">Verbatim Window</span>
              <span className="text-sm font-mono tabular-nums font-semibold text-text-primary">
                {recentTurns.length} / {stabilityConfig.verbatimTurnWindow}
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-[11px] text-text-secondary">Pending Compaction</span>
              <span
                className={`text-sm font-mono tabular-nums font-semibold ${
                  unsummarizedCount > 0 ? 'text-amber-400' : 'text-emerald-400'
                }`}
              >
                {unsummarizedCount} turns
              </span>
            </div>
          </div>

          {errorMsg && (
            <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs">
              <AlertCircle size={15} className="shrink-0 text-red-400" />
              <span className="flex-1">{errorMsg}</span>
            </div>
          )}

          {!draftSummary.trim() && agedTurns.length === 0 ? (
            <div className="p-5 rounded-2xl bg-[#201a2c] border border-white/10 text-center flex flex-col items-center gap-2">
              <p className="text-xs text-text-secondary max-w-md">
                Older turns beyond your verbatim window ({stabilityConfig.verbatimTurnWindow} recent turns) are automatically summarized here by Flash so plot details, clothing, and relationships survive long sessions.
              </p>
              <p className="text-[11px] text-text-secondary/70">
                You can also write pinned story notes directly below before or during a call.
              </p>
            </div>
          ) : null}

          <div className="flex-1 min-h-[180px] flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <span className="text-xs font-semibold text-text-primary">
                Pinned Continuity Brief
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsLockedByUser((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                    isLockedByUser
                      ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                      : 'border-white/10 bg-[#1a1524] text-text-secondary hover:text-text-primary'
                  }`}
                  title={
                    isLockedByUser
                      ? 'Auto-summarizer will not overwrite your manual edits'
                      : 'Auto-summarizer updates this brief automatically as dialogue grows'
                  }
                >
                  {isLockedByUser ? <Lock size={12} /> : <Unlock size={12} />}
                  <span>{isLockedByUser ? 'Manual Lock On' : 'Auto-Update'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSummarizeNow}
                  disabled={isSummarizing || unsummarizedCount === 0}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-accent/35 bg-accent/15 hover:bg-accent/25 text-accent text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {isSummarizing ? (
                    <RotateCcw size={12} className="animate-spin" />
                  ) : (
                    <Sparkles size={12} />
                  )}
                  <span>{isSummarizing ? 'Summarizing...' : 'Summarize Aged Turns'}</span>
                </button>
              </div>
            </div>

            <textarea
              value={draftSummary}
              onChange={(e) => setDraftSummary(e.target.value)}
              placeholder="Write or generate long-term scene continuity, clothing, nicknames, and key plot facts..."
              className="flex-1 min-h-[140px] w-full bg-[#1a1524] border border-white/15 rounded-2xl p-3.5 text-xs text-text-primary leading-relaxed placeholder:text-text-secondary/50 focus:outline-none focus:border-accent resize-none font-sans"
            />
            {storyMemory.updatedAt && (
              <div className="text-[11px] text-text-secondary flex justify-between shrink-0">
                <span>
                  Last updated: {new Date(storyMemory.updatedAt).toLocaleTimeString()}
                </span>
                <span className="font-mono tabular-nums">
                  ~{Math.ceil(draftSummary.trim().length / 4).toLocaleString()} tokens
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between px-6 py-4 border-t border-[#ffffff10] bg-[#231e30] shrink-0">
          <button
            type="button"
            onClick={handleClear}
            disabled={!draftSummary.trim() && !storyMemory.summary}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-white/10 text-text-secondary hover:text-red-300 hover:border-red-400/30 hover:bg-red-500/10 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Trash2 size={14} />
            <span>Clear Memory</span>
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-white/10 text-text-secondary hover:text-text-primary hover:bg-white/5 text-xs font-medium transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-xl bg-accent text-[#13101c] hover:brightness-110 text-xs font-bold transition-all cursor-pointer"
            >
              Save Memory
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
