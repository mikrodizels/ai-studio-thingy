import React, { useState } from 'react';
import { X, MessageSquare, Sparkles } from 'lucide-react';

export interface OpeningMessageModalProps {
  openingMessage: string;
  personaName: string;
  personaNameColor?: string;
  onClose: () => void;
  onSave: (message: string) => void;
}

export function OpeningMessageModal({ openingMessage, personaName, personaNameColor, onClose, onSave }: OpeningMessageModalProps) {
  const [message, setMessage] = useState(openingMessage);

  const isCustom = message.trim().length > 0;

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center z-50 p-4">
      <div className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-full max-w-3xl flex flex-col shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-5 border-b border-[#ffffff10] bg-[#231e30]">
          <div>
            <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
              <MessageSquare size={20} className="text-accent" />
              Opening Message
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Configure what{' '}
              <span className="font-semibold" style={personaNameColor ? { color: personaNameColor } : undefined}>
                {personaName || 'the agent'}
              </span>{' '}
              says when speaking first on a fresh voice call
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-6 bg-[#251f33] flex flex-col gap-4 overflow-y-auto max-h-[70vh]">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-text-secondary">
                Opening Message Content
              </label>
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border flex items-center gap-1 ${
                isCustom 
                  ? 'border-accent/40 bg-accent/20 text-accent' 
                  : 'border-white/10 bg-white/5 text-text-secondary'
              }`}>
                {isCustom ? <MessageSquare size={11} /> : <Sparkles size={11} />}
                {isCustom ? 'Custom (Verbatim)' : 'Improvised'}
              </span>
            </div>
            <textarea
              value={message}
              onChange={e => setMessage(e.target.value)}
              className="block w-full bg-bg-input border border-border rounded-xl p-3 text-xs text-text-primary leading-relaxed focus:outline-none focus:border-accent h-48 resize-none transition-colors font-sans"
              placeholder="Leave empty for the agent to improvise an opening greeting in character, or type a custom message to be spoken verbatim..."
            />
            <p className="text-xs text-text-secondary/80 leading-relaxed">
              {isCustom ? (
                <>The agent will speak first and recite this custom text <span className="font-semibold text-text-primary">verbatim</span> upon call connection.</>
              ) : (
                <>Textarea is empty: The agent will <span className="font-semibold text-text-primary">improvise</span> what to say first, taking into context its persona, traits, and available background.</>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#ffffff10] bg-[#231e30]">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-white/10 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={() => onSave(message)}
            className="px-5 py-2 rounded-xl text-xs font-semibold text-[#1e1a29] bg-accent hover:bg-accent/90 transition-colors cursor-pointer shadow-sm"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
