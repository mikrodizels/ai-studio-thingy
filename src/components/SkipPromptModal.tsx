import React, { useState } from 'react';
import { X, SkipForward, RotateCcw } from 'lucide-react';
import { DEFAULT_SKIP_CONTINUATION_PROMPT } from '../lib/presets';

interface SkipPromptModalProps {
  continuationPrompt: string;
  onSave: (continuationPrompt: string) => void;
  onClose: () => void;
}

export function SkipPromptModal({
  continuationPrompt,
  onSave,
  onClose,
}: SkipPromptModalProps) {
  const [continuationDraft, setContinuationDraft] = useState(continuationPrompt);

  const handleReset = () => {
    setContinuationDraft(DEFAULT_SKIP_CONTINUATION_PROMPT);
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center p-4 z-[60]"
      onClick={onClose}
    >
      <div
        className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-full max-w-3xl flex flex-col shadow-2xl overflow-hidden font-sans text-xs leading-relaxed"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#ffffff10] bg-[#231e30]">
          <div>
            <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
              <SkipForward className="text-accent" size={20} />
              <span>Global Skip Prompt</span>
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Customize the hidden instruction sent to the active persona whenever your turn is skipped manually or by Automatic Initiative
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-[30px] h-[30px] flex items-center justify-center text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
            aria-label="Close Skip Prompt Editor"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 bg-[#251f33] flex flex-col gap-3 overflow-y-auto max-h-[65vh]">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-semibold text-text-secondary">
              Continuation Skip Prompt
            </label>
            <span className="text-[11px] font-mono text-accent/90">
              Placeholder: {'{recentReplies}'}
            </span>
          </div>
          <textarea
            rows={8}
            value={continuationDraft}
            onChange={(e) => setContinuationDraft(e.target.value)}
            className="w-full bg-bg-input border border-border rounded-xl p-3 text-xs text-text-primary leading-relaxed focus:outline-none focus:border-accent font-sans resize-y"
            placeholder="Enter instructions sent when skipping after an agent reply..."
          />
        </div>

        {/* Footer */}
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
              onClick={() => {
                onSave(continuationDraft);
                onClose();
              }}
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
