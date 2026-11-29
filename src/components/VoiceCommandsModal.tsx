import React, { useState } from 'react';
import { X, Mic, RotateCcw } from 'lucide-react';
import { DEFAULT_HARD_RESET_KEYWORDS } from '../lib/state';

export interface VoiceCommandsModalProps {
  hardResetKeywords: string;
  isEnabled: boolean;
  onClose: () => void;
  onSave: (hardResetKeywords: string) => void;
}

export function VoiceCommandsModal({
  hardResetKeywords,
  isEnabled,
  onClose,
  onSave,
}: VoiceCommandsModalProps) {
  const [hardResetInput, setHardResetInput] = useState(
    hardResetKeywords || DEFAULT_HARD_RESET_KEYWORDS
  );

  const handleReset = () => {
    setHardResetInput(DEFAULT_HARD_RESET_KEYWORDS);
  };

  return (
    <div
      className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-full max-w-xl flex flex-col shadow-2xl overflow-hidden font-sans text-xs leading-relaxed"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#ffffff10] bg-[#231e30]">
          <div>
            <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
              <Mic className="text-accent" size={20} />
              <span>Voice Commands</span>
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Speak trigger keywords during a live session to run app actions automatically
              {!isEnabled ? ' (currently Off)' : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
            aria-label="Close Voice Commands"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-6 bg-[#251f33] flex flex-col gap-5 overflow-y-auto max-h-[65vh]">
          <div className="p-4 rounded-2xl bg-[#201a2c] border border-white/10 flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col">
                <label className="text-xs font-semibold text-text-primary">
                  Reset Chat
                </label>
                <span className="text-[11px] text-text-secondary">
                  Clears the entire chat without ending the active live session
                </span>
              </div>
              <span className="text-[11px] font-mono text-accent/90 shrink-0">
                Action: Reset Chat
              </span>
            </div>

            <div className="flex flex-col gap-1.5">
              <label className="text-[11px] font-semibold text-text-secondary">
                Spoken Keywords
              </label>
              <input
                type="text"
                value={hardResetInput}
                onChange={(e) => setHardResetInput(e.target.value)}
                placeholder={DEFAULT_HARD_RESET_KEYWORDS}
                className="w-full bg-bg-input border border-border rounded-xl px-3.5 py-2.5 text-xs font-medium text-text-primary focus:outline-none focus:border-accent transition-colors font-sans"
              />
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-[#ffffff10] bg-[#231e30]">
          <button
            type="button"
            onClick={handleReset}
            className="px-3.5 py-2 rounded-xl border border-white/10 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw size={13} />
            <span>Reset to Default</span>
          </button>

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
              onClick={() => onSave(hardResetInput)}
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
