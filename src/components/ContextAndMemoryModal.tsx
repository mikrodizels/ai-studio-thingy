import React, { useMemo, useState } from 'react';
import {
  X,
  BookOpen,
  Activity,
  Sparkles,
  Trash2,
  Lock,
  Unlock,
  AlertCircle,
  RotateCcw,
  ShieldCheck,
  Volume2,
  VolumeX,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Minus,
  Plus,
} from 'lucide-react';
import { useAppState } from '../lib/state';
import { useLiveAPI } from '../lib/useLiveAPI';
import {
  DEFAULT_STABILITY_CONFIG,
  LIVE_MODEL_CONTEXT_LIMIT,
  MAX_LOOP_GUARD_CHARS,
  MAX_LOOP_GUARD_REPLY_COUNT,
  MIN_LOOP_GUARD_CHARS,
  MIN_LOOP_GUARD_REPLY_COUNT,
  clampNumber,
  getUnsummarizedAgedTurns,
  normalizeStabilityConfig,
  partitionTurnsForContext,
} from '../lib/stability';
import { getPersonaName } from '../lib/presets';
import { playLoopGuardSound, preloadLoopGuardSound } from '../lib/audioClips';

export interface ContextAndMemoryModalProps {
  connected: boolean;
  displayTokens: number;
  estimatedBreakdown: {
    systemAndMemoryTokens: number;
    recentTurnsTokens: number;
    streamOverheadTokens: number;
    totalTokens: number;
  };
  onClose: () => void;
}

function InfoTooltip({ text, align = 'left' }: { text: string; align?: 'left' | 'right' }) {
  return (
    <span className="relative inline-flex items-center group/tip shrink-0">
      <button
        type="button"
        tabIndex={0}
        aria-label={text}
        className="text-text-secondary/75 hover:text-accent focus:text-accent transition-colors cursor-help p-0.5 rounded"
      >
        <HelpCircle size={13} />
      </button>
      <span
        role="tooltip"
        className={`pointer-events-none absolute bottom-full mb-2 w-64 px-3 py-2 rounded-xl bg-[#161221] border border-white/15 shadow-2xl text-[11px] font-normal leading-relaxed text-text-primary opacity-0 translate-y-1 group-hover/tip:opacity-100 group-hover/tip:translate-y-0 group-focus-within/tip:opacity-100 group-focus-within/tip:translate-y-0 transition-all duration-150 z-50 ${
          align === 'right' ? 'right-0' : 'left-0'
        }`}
      >
        {text}
      </span>
    </span>
  );
}

export function ContextAndMemoryModal({
  connected,
  displayTokens,
  estimatedBreakdown,
  onClose,
}: ContextAndMemoryModalProps) {
  const {
    turns,
    template,
    storyMemory,
    setStoryMemory,
    clearStoryMemory,
    stabilityConfig,
    setStabilityConfig,
    liveTokenMetrics,
    lastAutoAnchorReason,
    lastReanchorAt,
  } = useAppState();
  const { summarizeAgedMemoryNow } = useLiveAPI();

  // Memory draft state
  const [draftMemoryEnabled, setDraftMemoryEnabled] = useState(storyMemory.isEnabled !== false);
  const [draftSummary, setDraftSummary] = useState(storyMemory.summary);
  const [isLockedByUser, setIsLockedByUser] = useState(Boolean(storyMemory.isLockedByUser));
  const [isSummarizing, setIsSummarizing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Context & Stability draft state
  const [draftStability, setDraftStability] = useState(() => ({ ...stabilityConfig }));
  const [isTelemetryExpanded, setIsTelemetryExpanded] = useState(false);

  const personaName = useMemo(() => getPersonaName(template), [template]);
  const { agedTurns, recentTurns } = useMemo(
    () => partitionTurnsForContext(turns, draftStability.verbatimTurnWindow),
    [turns, draftStability.verbatimTurnWindow]
  );
  const unsummarizedCount = useMemo(
    () => getUnsummarizedAgedTurns(agedTurns, storyMemory).length,
    [agedTurns, storyMemory]
  );

  const isUsingLiveServer = Boolean(connected && liveTokenMetrics);

  const handleToggleMemoryEnabled = () => {
    setDraftMemoryEnabled((prev) => !prev);
  };

  const handleSummarizeNow = async () => {
    if (isSummarizing || !draftMemoryEnabled) return;
    setErrorMsg(null);
    setIsSummarizing(true);
    try {
      if (
        draftSummary !== storyMemory.summary ||
        isLockedByUser !== Boolean(storyMemory.isLockedByUser) ||
        draftMemoryEnabled !== (storyMemory.isEnabled !== false)
      ) {
        setStoryMemory({
          ...storyMemory,
          isEnabled: draftMemoryEnabled,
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

  const handleClearMemory = () => {
    setErrorMsg(null);
    setDraftSummary('');
    setIsLockedByUser(true);
    clearStoryMemory();
  };

  const handleResetDefaults = () => {
    setDraftStability({ ...DEFAULT_STABILITY_CONFIG });
  };

  const handleToggleLoopGuardSfx = () => {
    setDraftStability((prev) => {
      const nextSound = !prev.loopGuardSoundEnabled;
      if (nextSound) {
        preloadLoopGuardSound();
        playLoopGuardSound();
      }
      return { ...prev, loopGuardSoundEnabled: nextSound };
    });
  };

  const handleSave = () => {
    const trimmedSummary = draftSummary.trim();
    setStoryMemory({
      ...storyMemory,
      isEnabled: draftMemoryEnabled,
      summary: trimmedSummary,
      isLockedByUser,
      updatedAt: trimmedSummary ? (storyMemory.updatedAt || new Date().toISOString()) : null,
      ...(trimmedSummary ? {} : { summarizedUpToTurnId: null, summarizedTurnCount: 0 }),
    });
    setStabilityConfig(normalizeStabilityConfig(draftStability));
    onClose();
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
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#ffffff10] bg-[#231e30] shrink-0">
          <div className="min-w-0 pr-3">
            <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
              <Activity className="text-accent shrink-0" size={20} />
              <span>Context and Memory</span>
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Compact older turns into persistent Story Memory on the left, while rolling refreshes and Loop Guard keep{' '}
              <span className="text-text-primary font-medium">{personaName}</span> sharp on the right.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer shrink-0"
            aria-label="Close Context and Memory"
          >
            <X size={20} />
          </button>
        </div>

        {/* Two-Column Split Body */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row bg-[#251f33] overflow-hidden">
          {/* LEFT COLUMN: Story & Continuity Memory */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col p-6 border-b lg:border-b-0 lg:border-r border-[#ffffff10] overflow-y-auto gap-4">
            <div className="flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <BookOpen className="text-accent shrink-0" size={16} />
                <h3 className="text-sm font-bold text-text-primary">Story &amp; Continuity Memory</h3>
                <InfoTooltip
                  text="Turns older than your Recent Verbatim Window move into Flash-compacted memory. This brief stays pinned across silent rolling refreshes and checkpoints."
                />
              </div>
              {!draftMemoryEnabled && (
                <span className="text-[11px] font-medium text-text-secondary/80">
                  Memory Off — dormant until enabled below
                </span>
              )}
            </div>

            <div
              className={`flex-1 min-h-0 flex flex-col gap-4 transition-opacity duration-200 ${
                draftMemoryEnabled ? '' : 'opacity-45 pointer-events-none select-none'
              }`}
              aria-disabled={!draftMemoryEnabled}
            >
              {/* Summary Window Coverage Bar */}
              <div className="grid grid-cols-3 gap-3 p-3.5 rounded-2xl bg-[#201a2c] border border-white/10 shrink-0">
                <div className="flex flex-col">
                  <span className="text-[11px] text-text-secondary flex items-center gap-1">
                    <span>Aged Window</span>
                    <InfoTooltip text="Older conversation turns outside your Recent Verbatim Window." />
                  </span>
                  <span className="text-sm font-mono tabular-nums font-semibold text-text-primary mt-0.5">
                    {agedTurns.length} turns
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[11px] text-text-secondary flex items-center gap-1">
                    <span>Verbatim Window</span>
                    <InfoTooltip text="Controlled by Recent Verbatim Window on the right. Kept word-for-word in live sessions." />
                  </span>
                  <span className="text-sm font-mono tabular-nums font-semibold text-text-primary mt-0.5">
                    {recentTurns.length} / {draftStability.verbatimTurnWindow}
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-[11px] text-text-secondary flex items-center gap-1">
                    <span>Pending Compaction</span>
                    <InfoTooltip text="Aged turns not yet merged into your Pinned Continuity Brief." align="right" />
                  </span>
                  <span
                    className={`text-sm font-mono tabular-nums font-semibold mt-0.5 ${
                      unsummarizedCount > 0 ? 'text-amber-400' : 'text-emerald-400'
                    }`}
                  >
                    {unsummarizedCount} turns
                  </span>
                </div>
              </div>

              {errorMsg && (
                <div className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-200 text-xs shrink-0">
                  <AlertCircle size={15} className="shrink-0 text-red-400" />
                  <span className="flex-1">{errorMsg}</span>
                </div>
              )}

              {!draftSummary.trim() && agedTurns.length === 0 && (
                <div className="p-4 rounded-2xl bg-[#201a2c] border border-white/10 text-center flex flex-col items-center gap-1.5 shrink-0">
                  <p className="text-xs text-text-secondary max-w-md">
                    Older turns beyond your verbatim window ({draftStability.verbatimTurnWindow} recent turns) are summarized here automatically so outfits, nicknames, and plot details survive long sessions.
                  </p>
                  <p className="text-[11px] text-text-secondary/70">
                    You can also write pinned story notes directly below before or during a live call.
                  </p>
                </div>
              )}

              <div className="flex-1 min-h-[180px] flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2 shrink-0 flex-wrap">
                  <span className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                    <span>Pinned Continuity Brief</span>
                    <InfoTooltip text="Injected directly into system context on every live connection, rolling refresh, and variant regeneration while Memory is On." />
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!draftMemoryEnabled}
                      onClick={() => setIsLockedByUser((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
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
                      disabled={!draftMemoryEnabled || isSummarizing || unsummarizedCount === 0}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-accent/35 bg-accent/15 hover:bg-accent/25 text-accent text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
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
                  disabled={!draftMemoryEnabled}
                  placeholder="Write or generate long-term scene continuity, clothing, nicknames, and key plot facts..."
                  className="flex-1 min-h-[140px] w-full bg-[#1a1524] border border-white/15 rounded-2xl p-4 text-xs text-text-primary leading-relaxed placeholder:text-text-secondary/50 focus:outline-none focus:border-accent resize-none font-sans disabled:cursor-not-allowed"
                />

                <div className="text-[11px] text-text-secondary flex items-center justify-between shrink-0">
                  <span>
                    {storyMemory.updatedAt
                      ? `Last updated: ${new Date(storyMemory.updatedAt).toLocaleTimeString()}`
                      : 'Updates silently as turns move past your verbatim window'}
                  </span>
                  <span className="font-mono tabular-nums">
                    ~{Math.ceil(draftSummary.trim().length / 4).toLocaleString()} tokens
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: Context & Stability Engine */}
          <div className="flex-1 min-w-0 min-h-0 flex flex-col p-6 gap-4 overflow-y-auto">
            <div className="flex items-center gap-2 shrink-0">
              <Activity className="text-accent shrink-0" size={16} />
              <h3 className="text-sm font-bold text-text-primary">Context &amp; Stability Engine</h3>
              <InfoTooltip
                text="Gemini Live models support up to 128,000 tokens. Silent rolling refreshes discard accumulated raw audio bloat cleanly before persona drift begins."
              />
            </div>

            {/* 1. Collapsible Token Telemetry Summary Bar (collapsed by default) */}
            <div className="rounded-2xl bg-[#201a2c] border border-white/10 shrink-0 overflow-hidden">
              <button
                type="button"
                onClick={() => setIsTelemetryExpanded((prev) => !prev)}
                aria-expanded={isTelemetryExpanded}
                className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-semibold text-text-primary truncate">
                    Token Telemetry
                  </span>
                  <span className="text-[11px] text-text-secondary truncate">
                    ({isUsingLiveServer ? 'Gemini Live Server' : 'Calibrated Local Estimate'})
                  </span>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="font-mono tabular-nums text-xs font-semibold text-text-primary">
                    {displayTokens.toLocaleString()} / {LIVE_MODEL_CONTEXT_LIMIT.toLocaleString()}
                  </span>
                  {isTelemetryExpanded ? (
                    <ChevronUp size={15} className="text-text-secondary" />
                  ) : (
                    <ChevronDown size={15} className="text-text-secondary" />
                  )}
                </div>
              </button>

              {isTelemetryExpanded && (
                <div className="px-4 pb-4 pt-1 border-t border-white/5 flex flex-col gap-3">
                  {isUsingLiveServer && liveTokenMetrics ? (
                    <div className="grid grid-cols-3 gap-2.5 pt-2">
                      <div className="p-3 rounded-xl bg-[#1a1524] border border-white/5">
                        <div className="text-[11px] text-text-secondary">Prompt Context</div>
                        <div className="text-sm font-mono tabular-nums font-semibold text-text-primary mt-0.5">
                          {liveTokenMetrics.promptTokenCount.toLocaleString()}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-[#1a1524] border border-white/5">
                        <div className="text-[11px] text-text-secondary">Model Output</div>
                        <div className="text-sm font-mono tabular-nums font-semibold text-text-primary mt-0.5">
                          {liveTokenMetrics.responseTokenCount.toLocaleString()}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-[#1a1524] border border-white/5">
                        <div className="text-[11px] text-text-secondary">Thoughts</div>
                        <div className="text-sm font-mono tabular-nums font-semibold text-text-primary mt-0.5">
                          {liveTokenMetrics.thoughtsTokenCount.toLocaleString()}
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-2.5 pt-2">
                      <div className="p-3 rounded-xl bg-[#1a1524] border border-white/5">
                        <div className="text-[11px] text-text-secondary">System + Memory</div>
                        <div className="text-sm font-mono tabular-nums font-semibold text-text-primary mt-0.5">
                          {(draftMemoryEnabled
                            ? estimatedBreakdown.systemAndMemoryTokens
                            : Math.max(
                                0,
                                estimatedBreakdown.systemAndMemoryTokens -
                                  Math.ceil(storyMemory.summary.trim().length / 4)
                              )
                          ).toLocaleString()}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-[#1a1524] border border-white/5">
                        <div className="text-[11px] text-text-secondary">Recent Window</div>
                        <div className="text-sm font-mono tabular-nums font-semibold text-text-primary mt-0.5">
                          {estimatedBreakdown.recentTurnsTokens.toLocaleString()}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl bg-[#1a1524] border border-white/5">
                        <div className="text-[11px] text-text-secondary">Audio Stream Est.</div>
                        <div className="text-sm font-mono tabular-nums font-semibold text-text-primary mt-0.5">
                          {estimatedBreakdown.streamOverheadTokens.toLocaleString()}
                        </div>
                      </div>
                    </div>
                  )}

                  {lastReanchorAt && (
                    <div className="pt-2 border-t border-white/5 text-[11px] text-text-secondary">
                      Last Re-Anchor: {new Date(lastReanchorAt).toLocaleTimeString()} ({lastAutoAnchorReason || 'Refresh'})
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 2. Auto Rolling Context Refresh */}
            <div className="p-4 rounded-2xl bg-[#201a2c] border border-white/10 flex flex-col gap-4 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                    <span>Auto Rolling Context Refresh</span>
                    <InfoTooltip text="Silently swaps to a fresh WebSocket session between turns when token usage hits your threshold, keeping avatars and Story Memory pinned." />
                  </div>
                  <div className="text-[11px] text-text-secondary mt-0.5">
                    Silently swaps to a clean session between turns once token usage hits your threshold.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setDraftStability((prev) => ({
                      ...prev,
                      autoRollingRefresh: !prev.autoRollingRefresh,
                    }))
                  }
                  className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    draftStability.autoRollingRefresh
                      ? 'border-accent/45 bg-accent/20 text-accent hover:bg-accent/30'
                      : 'border-white/10 bg-[#1a1524] text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {draftStability.autoRollingRefresh ? 'On' : 'Off'}
                </button>
              </div>

              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-text-primary flex items-center gap-1.5">
                    <span>Rolling Refresh Threshold</span>
                    <InfoTooltip text="Lower thresholds keep sessions shorter and sharper; higher thresholds retain longer uninterrupted audio streams." />
                  </span>
                  <span className="font-mono tabular-nums text-xs font-semibold text-accent">
                    {draftStability.rollingRefreshThreshold.toLocaleString()} tokens
                  </span>
                </div>
                <input
                  type="range"
                  min={30000}
                  max={95000}
                  step={2000}
                  value={draftStability.rollingRefreshThreshold}
                  onChange={(e) =>
                    setDraftStability((prev) => ({
                      ...prev,
                      rollingRefreshThreshold: Number(e.target.value),
                    }))
                  }
                  disabled={!draftStability.autoRollingRefresh}
                  className="w-full accent-accent cursor-pointer disabled:opacity-40"
                />
              </div>

              <div className="grid grid-cols-2 gap-3 pt-0.5">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-text-primary flex items-center gap-1.5">
                    <span>Auto Re-Anchor Cadence</span>
                    <InfoTooltip text="Forces a clean session re-anchor every N agent replies, even below the token threshold." />
                  </span>
                  <select
                    value={draftStability.autoReanchorTurnInterval}
                    onChange={(e) =>
                      setDraftStability((prev) => ({
                        ...prev,
                        autoReanchorTurnInterval: Number(e.target.value),
                      }))
                    }
                    className="bg-[#1a1524] border border-white/15 rounded-xl px-3 py-2 text-xs text-text-primary focus:outline-none focus:border-accent cursor-pointer"
                  >
                    <option value={0}>Token Threshold Only</option>
                    <option value={8}>Every 8 agent turns</option>
                    <option value={14}>Every 14 agent turns (Default)</option>
                    <option value={20}>Every 20 agent turns</option>
                  </select>
                </label>

                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-text-primary flex items-center gap-1.5">
                    <span>Recent Verbatim Window</span>
                    <InfoTooltip
                      text="How many recent turns stay word-for-word in context. Anything older moves into Story Memory on the left."
                      align="right"
                    />
                  </span>
                  <select
                    value={draftStability.verbatimTurnWindow}
                    onChange={(e) =>
                      setDraftStability((prev) => ({
                        ...prev,
                        verbatimTurnWindow: Number(e.target.value),
                      }))
                    }
                    className="bg-[#1a1524] border border-white/15 rounded-xl px-3 py-2 text-xs text-text-primary focus:outline-none focus:border-accent cursor-pointer"
                  >
                    <option value={10}>Last 10 turns verbatim</option>
                    <option value={14}>Last 14 turns verbatim (Default)</option>
                    <option value={18}>Last 18 turns verbatim</option>
                    <option value={24}>Last 24 turns verbatim</option>
                  </select>
                </label>
              </div>
            </div>

            {/* 3. Loop Guard */}
            <div className="p-4 rounded-2xl bg-[#201a2c] border border-white/10 flex flex-col gap-3.5 shrink-0">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  <ShieldCheck size={16} className="text-accent shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-text-primary flex items-center gap-1.5">
                      <span>Loop Guard</span>
                      <InfoTooltip text="Checks consecutive finalized agent replies for repeating substrings anywhere in the message. When triggered, strips the repeated phrase from repeats while keeping the original first reply untouched, then silently refreshes context." />
                    </div>
                    <div className="text-[11px] text-text-secondary mt-0.5">
                      Surgically removes repeated character loops across consecutive agent replies (keeps the first occurrence) and steers fresh phrasing.
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleToggleLoopGuardSfx}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      draftStability.loopGuardSoundEnabled
                        ? 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200 hover:bg-cyan-500/25'
                        : 'border-white/10 bg-[#1a1524] text-text-secondary hover:text-text-primary'
                    }`}
                    title="Play audio cue whenever Loop Guard purges a loop"
                  >
                    {draftStability.loopGuardSoundEnabled ? (
                      <Volume2 size={13} className="shrink-0" />
                    ) : (
                      <VolumeX size={13} className="shrink-0" />
                    )}
                    <span>SFX {draftStability.loopGuardSoundEnabled ? 'On' : 'Off'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setDraftStability((prev) => ({
                        ...prev,
                        antiRepetitionEnabled: !prev.antiRepetitionEnabled,
                      }))
                    }
                    className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      draftStability.antiRepetitionEnabled
                        ? 'border-accent/45 bg-accent/20 text-accent hover:bg-accent/30'
                        : 'border-white/10 bg-[#1a1524] text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {draftStability.antiRepetitionEnabled ? 'On' : 'Off'}
                  </button>
                </div>
              </div>

              <div
                className={`grid grid-cols-2 gap-3 pt-1 transition-opacity ${
                  draftStability.antiRepetitionEnabled ? '' : 'opacity-45 pointer-events-none select-none'
                }`}
              >
                {/* Consecutive Reply Range (3 - 6) */}
                <div className="p-3 rounded-xl bg-[#1a1524] border border-white/10 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-text-primary flex items-center gap-1">
                      <span>Consecutive Replies</span>
                      <InfoTooltip text="How many consecutive finalized agent replies must share the repeated text (3–6 replies)." />
                    </div>
                    <div className="text-[10px] text-text-secondary">Range: 3–6 replies</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={draftStability.loopGuardReplyCount <= MIN_LOOP_GUARD_REPLY_COUNT}
                      onClick={() =>
                        setDraftStability((prev) => ({
                          ...prev,
                          loopGuardReplyCount: clampNumber(
                            prev.loopGuardReplyCount - 1,
                            MIN_LOOP_GUARD_REPLY_COUNT,
                            MAX_LOOP_GUARD_REPLY_COUNT,
                            DEFAULT_STABILITY_CONFIG.loopGuardReplyCount
                          ),
                        }))
                      }
                      className="w-7 h-7 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-text-primary flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                      aria-label="Decrease consecutive reply count"
                    >
                      <Minus size={12} />
                    </button>
                    <span className="w-9 text-center font-mono tabular-nums text-xs font-bold text-accent">
                      {draftStability.loopGuardReplyCount}x
                    </span>
                    <button
                      type="button"
                      disabled={draftStability.loopGuardReplyCount >= MAX_LOOP_GUARD_REPLY_COUNT}
                      onClick={() =>
                        setDraftStability((prev) => ({
                          ...prev,
                          loopGuardReplyCount: clampNumber(
                            prev.loopGuardReplyCount + 1,
                            MIN_LOOP_GUARD_REPLY_COUNT,
                            MAX_LOOP_GUARD_REPLY_COUNT,
                            DEFAULT_STABILITY_CONFIG.loopGuardReplyCount
                          ),
                        }))
                      }
                      className="w-7 h-7 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-text-primary flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                      aria-label="Increase consecutive reply count"
                    >
                      <Plus size={12} />
                    </button>
                  </div>
                </div>

                {/* Min Consecutive Character Count (5 - 40) */}
                <div className="p-3 rounded-xl bg-[#1a1524] border border-white/10 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-text-primary flex items-center gap-1">
                      <span>Min Consecutive Chars</span>
                      <InfoTooltip
                        text="Minimum consecutive matching characters required across all replies to qualify as a loop (5–40 chars, case-insensitive)."
                        align="right"
                      />
                    </div>
                    <div className="text-[10px] text-text-secondary">Range: 5–40 chars</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={draftStability.loopGuardMinChars <= MIN_LOOP_GUARD_CHARS}
                      onClick={() =>
                        setDraftStability((prev) => ({
                          ...prev,
                          loopGuardMinChars: clampNumber(
                            prev.loopGuardMinChars - 1,
                            MIN_LOOP_GUARD_CHARS,
                            MAX_LOOP_GUARD_CHARS,
                            DEFAULT_STABILITY_CONFIG.loopGuardMinChars
                          ),
                        }))
                      }
                      className="w-7 h-7 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-text-primary flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                      aria-label="Decrease minimum character count"
                    >
                      <Minus size={12} />
                    </button>
                    <input
                      type="number"
                      min={MIN_LOOP_GUARD_CHARS}
                      max={MAX_LOOP_GUARD_CHARS}
                      value={draftStability.loopGuardMinChars}
                      onChange={(e) =>
                        setDraftStability((prev) => ({
                          ...prev,
                          loopGuardMinChars: clampNumber(
                            Number(e.target.value),
                            MIN_LOOP_GUARD_CHARS,
                            MAX_LOOP_GUARD_CHARS,
                            DEFAULT_STABILITY_CONFIG.loopGuardMinChars
                          ),
                        }))
                      }
                      className="w-11 h-7 rounded-lg border border-white/10 bg-[#120e1a] text-center font-mono tabular-nums text-xs font-bold text-accent focus:outline-none focus:border-accent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      aria-label="Minimum consecutive character count"
                    />
                    <button
                      type="button"
                      disabled={draftStability.loopGuardMinChars >= MAX_LOOP_GUARD_CHARS}
                      onClick={() =>
                        setDraftStability((prev) => ({
                          ...prev,
                          loopGuardMinChars: clampNumber(
                            prev.loopGuardMinChars + 1,
                            MIN_LOOP_GUARD_CHARS,
                            MAX_LOOP_GUARD_CHARS,
                            DEFAULT_STABILITY_CONFIG.loopGuardMinChars
                          ),
                        }))
                      }
                      className="w-7 h-7 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-text-primary flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                      aria-label="Increase minimum character count"
                    >
                      <Plus size={12} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Footer Row */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-[#ffffff10] bg-[#231e30] shrink-0 flex-wrap">
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={handleToggleMemoryEnabled}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                draftMemoryEnabled
                  ? 'border-accent/45 bg-accent/15 text-accent hover:bg-accent/25'
                  : 'border-white/15 bg-white/5 text-text-secondary hover:text-text-primary hover:bg-white/10'
              }`}
              title={
                draftMemoryEnabled
                  ? 'Turn Story & Continuity Memory off (keeps saved brief untouched)'
                  : 'Turn Story & Continuity Memory back on'
              }
            >
              <BookOpen size={14} className="shrink-0" />
              <span>Memory {draftMemoryEnabled ? 'On' : 'Off'}</span>
            </button>

            <button
              type="button"
              onClick={handleResetDefaults}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-white/10 text-text-secondary hover:text-text-primary hover:bg-white/5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw size={14} />
              <span>Reset Defaults</span>
            </button>

            <button
              type="button"
              onClick={handleClearMemory}
              disabled={!draftMemoryEnabled || (!draftSummary.trim() && !storyMemory.summary)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-white/10 text-text-secondary hover:text-red-300 hover:border-red-400/30 hover:bg-red-500/10 text-xs font-medium transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <Trash2 size={14} />
              <span>Clear Memory</span>
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-white/10 text-text-secondary hover:text-text-primary hover:bg-white/5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-5 py-2 rounded-xl bg-accent text-[#13101c] hover:brightness-110 text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0"
            >
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
