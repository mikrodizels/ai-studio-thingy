import React, { useState, useRef, useEffect, useId } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
  isModelWithoutThinking,
  getThinkingOptionsForModel,
  normalizeThinkingLevelForModel,
} from '../lib/thinking';

export function ThinkingIcon({
  level = 'medium',
  size = 16,
  className = '',
}: {
  level?: string;
  size?: number;
  className?: string;
}) {
  const gradId = useId();
  const normalized = (level || 'none').toLowerCase();
  const isDisabled = normalized === 'disabled';
  const isNone = normalized === 'none' || isDisabled;

  const palette = (() => {
    switch (normalized) {
      case 'high':
        return {
          c1: '#1BA1E3',
          c2: '#8B5CF6',
          c3: '#EC6FA0',
          fillOpacity: 0.24,
          sparkleScale: 1,
        };
      case 'dynamic':
        return {
          c1: '#1BA1E3',
          c2: '#60A5FA',
          c3: '#A8DAB5',
          fillOpacity: 0.2,
          sparkleScale: 0.9,
        };
      case 'medium':
        return {
          c1: '#38BDF8',
          c2: '#7C6EF6',
          c3: '#A8DAB5',
          fillOpacity: 0.18,
          sparkleScale: 0.85,
        };
      case 'low':
        return {
          c1: '#67E8F9',
          c2: '#A8DAB5',
          c3: '#C4B5FD',
          fillOpacity: 0.14,
          sparkleScale: 0.72,
        };
      case 'minimal':
        return {
          c1: '#67E8F9',
          c2: '#94E2CD',
          c3: '#BAE6FD',
          fillOpacity: 0.1,
          sparkleScale: 0.58,
        };
      default:
        return {
          c1: '#8F87A6',
          c2: '#8F87A6',
          c3: '#8F87A6',
          fillOpacity: 0.06,
          sparkleScale: 0,
        };
    }
  })();

  const strokePaint = isNone ? 'currentColor' : `url(#${gradId})`;
  const fillPaint = isNone ? 'currentColor' : `url(#${gradId})`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={`shrink-0 ${
        isDisabled
          ? 'text-text-secondary/45'
          : isNone
            ? 'text-text-secondary/75'
            : ''
      } ${className}`}
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor={palette.c1} />
          <stop offset="52%" stopColor={palette.c2} />
          <stop offset="100%" stopColor={palette.c3} />
        </linearGradient>
      </defs>

      {/* Stylized left & right brain hemispheres */}
      <path
        d="M11 6.2C10.3 5.2 9.1 4.7 7.9 4.9C6.0 5.2 4.7 6.7 4.5 8.5C3.1 9.1 2.3 10.5 2.4 12.1C2.5 13.4 3.2 14.5 4.3 15.1C4.0 15.8 3.9 16.5 4.1 17.3C4.5 19.0 6.1 20.2 8.0 20.2C9.3 20.2 10.5 19.5 11.0 18.4V6.2Z"
        fill={fillPaint}
        fillOpacity={palette.fillOpacity}
        stroke={strokePaint}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M11 6.2C11.7 5.2 12.9 4.7 14.1 4.9C16.0 5.2 17.3 6.7 17.5 8.5C18.9 9.1 19.7 10.5 19.6 12.1C19.5 13.4 18.8 14.5 17.7 15.1C18.0 15.8 18.1 16.5 17.9 17.3C17.5 19.0 15.9 20.2 14.0 20.2C12.7 20.2 11.5 19.5 11.0 18.4V6.2Z"
        fill={fillPaint}
        fillOpacity={palette.fillOpacity}
        stroke={strokePaint}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Clean internal neural curves */}
      <path
        d="M7.6 9.3C6.9 9.9 6.7 11.0 7.2 11.9M14.4 9.3C15.1 9.9 15.3 11.0 14.8 11.9"
        stroke={strokePaint}
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M7.1 15.2C7.6 16.1 8.5 16.6 9.4 16.5M14.9 15.2C14.4 16.1 13.5 16.6 12.6 16.5"
        stroke={strokePaint}
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      {/* Active thinking sparkle accent */}
      {!isNone && (
        <g
          transform={`translate(19.6 4.4) scale(${palette.sparkleScale}) translate(-19.6 -4.4)`}
        >
          <path
            d="M19.6 1.2C19.6 2.97 21.03 4.4 22.8 4.4C21.03 4.4 19.6 5.83 19.6 7.6C19.6 5.83 18.17 4.4 16.4 4.4C18.17 4.4 19.6 2.97 19.6 1.2Z"
            fill={`url(#${gradId})`}
          />
        </g>
      )}
    </svg>
  );
}

interface ThinkingSelectProps {
  model: string;
  value: string;
  onChange: (level: string) => void;
  compact?: boolean;
  grouped?: boolean;
}

export function ThinkingSelect({
  model,
  value,
  onChange,
  compact = false,
  grouped = false,
}: ThinkingSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const isThinkingDisabled = isModelWithoutThinking(model);
  const thinkingOptions = getThinkingOptionsForModel(model);
  const effectiveThinkingLevel = normalizeThinkingLevelForModel(model, value);

  useEffect(() => {
    if (isThinkingDisabled && isOpen) {
      setIsOpen(false);
    }
  }, [isThinkingDisabled, isOpen]);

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

  const selectedOption =
    thinkingOptions.find((opt) => opt.value === effectiveThinkingLevel) || thinkingOptions[0];
  const displayLabel = isThinkingDisabled
    ? 'Disabled for this model'
    : selectedOption?.label || effectiveThinkingLevel;

  return (
    <div ref={containerRef} className="relative w-full select-none">
      {/* Hidden standard select element for accessibility */}
      <select
        value={effectiveThinkingLevel}
        onChange={(e) => onChange(e.target.value)}
        disabled={isThinkingDisabled}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      >
        {isThinkingDisabled ? (
          <option value={effectiveThinkingLevel}>Disabled for this model</option>
        ) : (
          thinkingOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))
        )}
      </select>

      <button
        type="button"
        disabled={isThinkingDisabled}
        onClick={() => {
          if (!isThinkingDisabled) {
            setIsOpen((prev) => !prev);
          }
        }}
        aria-haspopup="listbox"
        aria-expanded={isOpen && !isThinkingDisabled}
        aria-label={
          isThinkingDisabled ? 'Thinking Level: Disabled for this model' : `Thinking Level: ${displayLabel}`
        }
        title={isThinkingDisabled ? 'Disabled for this model' : `Thinking Level: ${displayLabel}`}
        className={`w-full ${
          grouped
            ? `${compact ? 'h-[34px] px-3' : 'h-[42px] px-3.5'} rounded-b-xl rounded-t-none border ${
                isThinkingDisabled
                  ? 'bg-transparent border-border border-t-0 text-text-secondary/40 cursor-not-allowed'
                  : `${
                      isOpen
                        ? 'bg-[#2b223b] border-accent shadow-[0_0_15px_rgba(168,218,181,0.2)]'
                        : 'bg-transparent hover:bg-white/5 border-border border-t-0'
                    } cursor-pointer group`
              }`
            : `${compact ? 'h-[34px] px-3' : 'h-[42px] px-3.5'} border rounded-xl ${
                isThinkingDisabled
                  ? 'bg-bg-input/30 border-white/5 text-text-secondary/40 cursor-not-allowed opacity-50'
                  : `bg-[#231c30]/90 hover:bg-[#2b223b] ${
                      isOpen
                        ? 'border-accent shadow-[0_0_15px_rgba(168,218,181,0.2)]'
                        : 'border-border'
                    } cursor-pointer group`
              }`
        } flex items-center justify-between text-left transition-all duration-150`}
      >
        <div className={`flex items-center gap-2 min-w-0 ${grouped && isThinkingDisabled ? 'opacity-50' : ''}`}>
          <ThinkingIcon
            level={isThinkingDisabled ? 'disabled' : effectiveThinkingLevel}
            size={compact ? 14 : 16}
          />
          <span
            className={`${compact ? 'text-xs' : 'text-sm'} font-medium truncate ${
              isThinkingDisabled ? 'text-text-secondary/40' : 'text-text-primary'
            }`}
          >
            {displayLabel}
          </span>
        </div>
        <div
          className={`transition-colors ml-2 shrink-0 ${
            isThinkingDisabled
              ? `text-text-secondary/30 ${grouped ? 'opacity-50' : ''}`
              : 'text-text-secondary group-hover:text-text-primary'
          }`}
        >
          {isOpen && !isThinkingDisabled ? (
            <ChevronUp size={compact ? 14 : 16} />
          ) : (
            <ChevronDown size={compact ? 14 : 16} />
          )}
        </div>
      </button>

      {isOpen && !isThinkingDisabled && (
        <div
          role="listbox"
          className={`absolute ${
            compact ? 'right-0 min-w-full w-[220px]' : 'left-0 right-0'
          } top-full mt-1.5 z-50 bg-[#1e172a]/95 backdrop-blur-2xl border border-white/20 rounded-2xl shadow-[0_16px_50px_rgba(0,0,0,0.7)] p-1.5 max-h-[300px] overflow-y-auto flex flex-col gap-1 transition-all duration-150`}
        >
          {thinkingOptions.map((opt) => {
            const isSelected = opt.value === effectiveThinkingLevel;

            return (
              <div
                key={opt.value}
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setIsOpen(false);
                }}
                className={`flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl transition-all cursor-pointer group ${
                  isSelected
                    ? 'bg-accent/15 border border-accent/40 shadow-sm'
                    : 'hover:bg-white/10 border border-transparent'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <ThinkingIcon level={opt.value} size={15} />
                  <span
                    className={`text-[13px] font-medium truncate ${
                      isSelected
                        ? 'text-accent font-semibold'
                        : 'text-text-primary group-hover:text-white'
                    }`}
                  >
                    {opt.label}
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
