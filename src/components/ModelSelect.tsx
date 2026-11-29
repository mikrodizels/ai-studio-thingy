import React, { useState, useRef, useEffect, useId } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { LIVE_MODELS } from '../lib/thinking';

export function GeminiIcon({
  size = 16,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  const gradId = useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <defs>
        <linearGradient
          id={gradId}
          x1="0%"
          y1="100%"
          x2="100%"
          y2="0%"
        >
          <stop offset="0%" stopColor="#1BA1E3" />
          <stop offset="35%" stopColor="#4B8BF4" />
          <stop offset="70%" stopColor="#9B72CB" />
          <stop offset="100%" stopColor="#D96570" />
        </linearGradient>
      </defs>
      <path
        d="M12 0C12 6.62742 6.62742 12 0 12C6.62742 12 12 17.3726 12 24C12 17.3726 17.3726 12 24 12C17.3726 12 12 6.62742 12 0Z"
        fill={`url(#${gradId})`}
      />
    </svg>
  );
}

function stripGeminiPrefix(label: string): string {
  return label.replace(/^gemini-/i, '');
}

interface ModelSelectProps {
  value: string;
  onChange: (modelId: string) => void;
  compact?: boolean;
  grouped?: boolean;
}

export function ModelSelect({ value, onChange, compact = false, grouped = false }: ModelSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, []);

  const selectedModel =
    LIVE_MODELS.find((m) => m.id === value) || {
      id: value,
      label: value,
    };
  const selectedDisplay = stripGeminiPrefix(selectedModel.label);

  return (
    <div ref={containerRef} className="relative w-full select-none">
      {/* Hidden standard select element for accessibility */}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      >
        {LIVE_MODELS.map((m) => (
          <option key={m.id} value={m.id}>
            {m.label}
          </option>
        ))}
      </select>

      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={`Model: ${selectedModel.label}`}
        title={selectedModel.label}
        className={`w-full ${
          grouped
            ? `${compact ? 'h-[34px] px-3' : 'h-[42px] px-3.5'} rounded-t-xl rounded-b-none border ${
                isOpen
                  ? 'bg-[#2b223b] border-accent shadow-[0_0_15px_rgba(168,218,181,0.2)]'
                  : 'bg-transparent hover:bg-white/5 border-border border-b-0'
              }`
            : `${compact ? 'h-[34px] px-3' : 'h-[42px] px-3.5'} bg-[#231c30]/90 hover:bg-[#2b223b] border ${
                isOpen
                  ? 'border-accent shadow-[0_0_15px_rgba(168,218,181,0.2)]'
                  : 'border-border'
              } rounded-xl`
        } flex items-center justify-between text-left transition-all duration-150 cursor-pointer group`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <GeminiIcon size={compact ? 14 : 16} />
          <span className={`${compact ? 'text-xs' : 'text-sm'} font-medium text-text-primary truncate`}>
            {selectedDisplay}
          </span>
        </div>
        <div className="text-text-secondary group-hover:text-text-primary transition-colors ml-2 shrink-0">
          {isOpen ? <ChevronUp size={compact ? 14 : 16} /> : <ChevronDown size={compact ? 14 : 16} />}
        </div>
      </button>

      {isOpen && (
        <div
          role="listbox"
          className={`absolute ${compact ? 'right-0 min-w-full w-[280px]' : 'left-0 right-0'} top-full mt-1.5 z-50 bg-[#1e172a]/95 backdrop-blur-2xl border border-white/20 rounded-2xl shadow-[0_16px_50px_rgba(0,0,0,0.7)] p-1.5 max-h-[300px] overflow-y-auto flex flex-col gap-1 transition-all duration-150`}
        >
          {LIVE_MODELS.map((m) => {
            const isSelected = m.id === value;
            const displayName = stripGeminiPrefix(m.label);

            return (
              <div
                key={m.id}
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(m.id);
                  setIsOpen(false);
                }}
                title={m.label}
                className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl transition-all cursor-pointer group ${
                  isSelected
                    ? 'bg-accent/15 border border-accent/40 shadow-sm'
                    : 'hover:bg-white/10 border border-transparent'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <GeminiIcon size={15} />
                  <span
                    className={`text-[13px] font-medium truncate ${
                      isSelected
                        ? 'text-accent font-semibold'
                        : 'text-text-primary group-hover:text-white'
                    }`}
                  >
                    {displayName}
                  </span>
                </div>
                {isSelected && (
                  <div className="w-1.5 h-1.5 rounded-full bg-accent shrink-0 mr-0.5 shadow-[0_0_6px_#a8dab5]" />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
