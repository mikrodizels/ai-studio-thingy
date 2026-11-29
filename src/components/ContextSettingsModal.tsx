import React, { useState } from 'react';
import { X, Activity, RotateCcw, ShieldCheck } from 'lucide-react';
import { useAppState } from '../lib/state';
import {
  DEFAULT_STABILITY_CONFIG,
  LIVE_MODEL_CONTEXT_LIMIT,
  normalizeStabilityConfig,
} from '../lib/stability';

export interface ContextSettingsModalProps {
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

export function ContextSettingsModal({
  connected,
  displayTokens,
  estimatedBreakdown,
  onClose,
}: ContextSettingsModalProps) {
  const {
    stabilityConfig,
    setStabilityConfig,
    liveTokenMetrics,
    lastAutoAnchorReason,
    lastReanchorAt,
  } = useAppState();

  const [draft, setDraft] = useState(() => ({ ...stabilityConfig }));

  const isUsingLiveServer = Boolean(connected && liveTokenMetrics);

  const handleResetDefaults = () => {
    setDraft({ ...DEFAULT_STABILITY_CONFIG });
  };

  const handleSave = () => {
    setStabilityConfig(normalizeStabilityConfig(draft));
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
              <Activity className="text-accent shrink-0" size={20} />
              <span>Context &amp; Stability Engine</span>
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Gemini Live models support up to 128,000 tokens; rolling refreshes reset raw audio bloat cleanly before drift begins.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer shrink-0"
            aria-label="Close Context Settings"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 min-h-0 p-6 bg-[#251f33] flex flex-col gap-5 overflow-y-auto">
          {/* Real-Time Telemetry Breakdown */}
          <div className="p-5 rounded-2xl bg-[#201a2c] border border-white/10 flex flex-col gap-3.5 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-text-primary">
                Token Telemetry ({isUsingLiveServer ? 'Gemini Live Server' : 'Calibrated Local Estimate'})
              </span>
              <span className="font-mono tabular-nums text-xs font-semibold text-text-primary">
                {displayTokens.toLocaleString()} / {LIVE_MODEL_CONTEXT_LIMIT.toLocaleString()}
              </span>
            </div>

            {isUsingLiveServer && liveTokenMetrics ? (
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-[#1a1524] border border-white/5">
                  <div className="text-[11px] text-text-secondary">Prompt Context</div>
                  <div className="text-sm font-mono tabular-nums font-semibold text-text-primary mt-1">
                    {liveTokenMetrics.promptTokenCount.toLocaleString()}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#1a1524] border border-white/5">
                  <div className="text-[11px] text-text-secondary">Model Output</div>
                  <div className="text-sm font-mono tabular-nums font-semibold text-text-primary mt-1">
                    {liveTokenMetrics.responseTokenCount.toLocaleString()}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#1a1524] border border-white/5">
                  <div className="text-[11px] text-text-secondary">Thoughts</div>
                  <div className="text-sm font-mono tabular-nums font-semibold text-text-primary mt-1">
                    {liveTokenMetrics.thoughtsTokenCount.toLocaleString()}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-[#1a1524] border border-white/5">
                  <div className="text-[11px] text-text-secondary">System + Memory</div>
                  <div className="text-sm font-mono tabular-nums font-semibold text-text-primary mt-1">
                    {estimatedBreakdown.systemAndMemoryTokens.toLocaleString()}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#1a1524] border border-white/5">
                  <div className="text-[11px] text-text-secondary">Recent Window</div>
                  <div className="text-sm font-mono tabular-nums font-semibold text-text-primary mt-1">
                    {estimatedBreakdown.recentTurnsTokens.toLocaleString()}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-[#1a1524] border border-white/5">
                  <div className="text-[11px] text-text-secondary">Audio Stream Est.</div>
                  <div className="text-sm font-mono tabular-nums font-semibold text-text-primary mt-1">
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

          {/* Rolling Refresh Settings */}
          <div className="flex-1 min-h-0 p-5 rounded-2xl bg-[#201a2c] border border-white/10 flex flex-col justify-between gap-5">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-text-primary">
                  Auto Rolling Context Refresh
                </div>
                <div className="text-[11px] text-text-secondary mt-0.5">
                  Silently swaps to a clean session between turns once token usage hits your threshold, re-pinning avatars and Story Memory.
                </div>
              </div>
              <input
                type="checkbox"
                checked={draft.autoRollingRefresh}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, autoRollingRefresh: e.target.checked }))
                }
                className="w-4 h-4 accent-accent cursor-pointer shrink-0"
              />
            </label>

            <div className="flex flex-col gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-text-primary">
                  Rolling Refresh Threshold
                </span>
                <span className="font-mono tabular-nums text-xs font-semibold text-accent">
                  {draft.rollingRefreshThreshold.toLocaleString()} tokens
                </span>
              </div>
              <input
                type="range"
                min={30000}
                max={95000}
                step={2000}
                value={draft.rollingRefreshThreshold}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    rollingRefreshThreshold: Number(e.target.value),
                  }))
                }
                disabled={!draft.autoRollingRefresh}
                className="w-full accent-accent cursor-pointer disabled:opacity-40"
              />
            </div>

            <div className="grid grid-cols-2 gap-3.5 pt-1">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-text-primary">
                  Auto Re-Anchor Cadence
                </span>
                <select
                  value={draft.autoReanchorTurnInterval}
                  onChange={(e) =>
                    setDraft((prev) => ({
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
                <span className="text-xs font-medium text-text-primary">
                  Recent Verbatim Window
                </span>
                <select
                  value={draft.verbatimTurnWindow}
                  onChange={(e) =>
                    setDraft((prev) => ({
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

          {/* 3x Opener Loop Guard */}
          <div className="p-5 rounded-2xl bg-[#201a2c] border border-white/10 shrink-0">
            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div className="flex items-start gap-2.5">
                <ShieldCheck size={16} className="text-accent shrink-0 mt-0.5" />
                <div>
                  <div className="text-xs font-semibold text-text-primary">
                    3x Opener Loop Guard
                  </div>
                  <div className="text-[11px] text-text-secondary mt-0.5">
                    Detects when 3 consecutive agent replies open with the same tag or stem (e.g. &lt;laughter&gt;), strips the stale prefix from history, and steers fresh delivery.
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={draft.antiRepetitionEnabled}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, antiRepetitionEnabled: e.target.checked }))
                }
                className="w-4 h-4 accent-accent cursor-pointer shrink-0"
              />
            </label>
          </div>
        </div>

        <div className="flex items-center justify-between px-6 py-4 border-t border-[#ffffff10] bg-[#231e30] shrink-0">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-white/10 text-text-secondary hover:text-text-primary hover:bg-white/5 text-xs font-medium transition-colors cursor-pointer"
          >
            <RotateCcw size={14} />
            <span>Reset Defaults</span>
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
              Save
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
