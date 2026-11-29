import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { PersonaPreset } from '../lib/types';
import { isNameProtected } from '../lib/presets';
import { PersonaAvatar, isImageAvatar } from './PersonaAvatar';
import { hexToRgba, isLightSurface, resolvePersonaColors } from '../lib/colors';

interface PersonaSelectProps {
  value: string;
  personas: PersonaPreset[];
  onChange: (personaId: string) => void;
}

export function PersonaSelect({ value, personas, onChange }: PersonaSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, []);

  const selectedPersona = personas.find((p) => p.id === value) || personas[0];
  const displayAvatar = selectedPersona?.avatar || '✨';
  const displayName = selectedPersona?.name || 'Custom Persona';
  const activeColors = resolvePersonaColors(selectedPersona?.colors, selectedPersona?.id);
  const triggerIsLight = isLightSurface(activeColors.bubbleColor, activeColors.bubbleOpacity);

  return (
    <div ref={containerRef} className="relative w-full select-none">
      {/* Hidden standard select element for accessibility & selector targeting */}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      >
        {personas.map((p) => (
          <option key={p.id} value={p.id}>
            {p.avatar && !isImageAvatar(p.avatar) ? `${p.avatar} ` : ''}
            {p.name}
          </option>
        ))}
        {!personas.some((p) => p.id === value) && (
          <option value={value}>Custom Persona</option>
        )}
      </select>

      {/* Styled Custom Trigger Button matching VoiceSelect */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        style={{
          backgroundColor: hexToRgba(activeColors.bubbleColor, activeColors.bubbleOpacity),
        }}
        className={`w-full h-[42px] hover:brightness-110 border ${
          isOpen
            ? 'border-accent shadow-[0_0_15px_rgba(168,218,181,0.2)]'
            : triggerIsLight
              ? 'border-black/20'
              : 'border-white/15'
        } rounded-xl px-3.5 flex items-center justify-between text-left transition-all duration-150 cursor-pointer group`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-[18px] h-[18px] text-[15px] leading-none flex items-center justify-center shrink-0 rounded overflow-hidden">
            <PersonaAvatar avatar={displayAvatar} alt={displayName} />
          </span>
          <div className="min-w-0 truncate leading-5">
            <span
              className="text-sm font-semibold tracking-wide"
              style={{ color: activeColors.nameColor }}
            >
              {displayName}
            </span>
          </div>
        </div>
        <div
          className={`transition-colors ml-2 shrink-0 ${
            triggerIsLight
              ? 'text-black/70 group-hover:text-black'
              : 'text-text-secondary group-hover:text-text-primary'
          }`}
        >
          {isOpen ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
        </div>
      </button>

      {/* Dropdown Menu matching VoiceSelect */}
      {isOpen && (
        <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-[#1e172a]/95 backdrop-blur-2xl border border-white/20 rounded-2xl shadow-[0_16px_50px_rgba(0,0,0,0.7)] p-1.5 max-h-[300px] overflow-y-auto flex flex-col gap-1 transition-all duration-150 animate-in fade-in slide-in-from-top-1">
          {personas.map((p) => {
            const isSelected = p.id === value;
            const roleLabel = isNameProtected(p.id) ? 'Core' : 'Custom';
            const itemColors = resolvePersonaColors(p.colors, p.id);
            const itemIsLight = isLightSurface(itemColors.bubbleColor, isSelected ? 0.65 : 0.35);

            return (
              <div
                key={p.id}
                onClick={() => {
                  onChange(p.id);
                  setIsOpen(false);
                }}
                style={{
                  backgroundColor: hexToRgba(
                    itemColors.bubbleColor,
                    isSelected ? Math.min(0.85, itemColors.bubbleOpacity) : 0.35
                  ),
                }}
                className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl transition-all cursor-pointer group hover:brightness-115 ${
                  isSelected
                    ? 'border border-accent/60 shadow-sm'
                    : 'border border-white/5 hover:border-white/20'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {/* Avatar / Icon centered vertically like VoiceSelect play button */}
                  <div className="w-8 h-8 text-lg leading-none shrink-0 bg-black/30 rounded-xl flex items-center justify-center overflow-hidden">
                    <PersonaAvatar avatar={p.avatar} alt={p.name} />
                  </div>

                  {/* Agent Name & Core/Custom Type */}
                  <div className="flex flex-col min-w-0">
                    <span
                      className="text-[13px] font-semibold tracking-wide truncate"
                      style={{ color: itemColors.nameColor }}
                    >
                      {p.name}
                    </span>
                    <span
                      className={`text-[11px] truncate ${
                        itemIsLight ? 'text-black/70' : 'text-text-secondary/85'
                      }`}
                    >
                      {roleLabel}
                    </span>
                  </div>
                </div>

                {isSelected && (
                  <div className="w-1.5 h-1.5 rounded-full bg-accent shrink-0 mr-1 shadow-[0_0_6px_#a8dab5]" />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
