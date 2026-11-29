import React, { useState, useEffect, useRef, useCallback } from 'react';
import { PersonaColorTheme } from '../lib/types';
import {
  COLOR_THEME_PRESETS,
  getDefaultColorsForPersonaId,
  hexToHsv,
  hexToRgba,
  hsvToHex,
  isLightSurface,
  isValidHexInput,
  normalizeHex,
} from '../lib/colors';
import { PersonaAvatar, isImageAvatar } from './PersonaAvatar';
import { X, Palette, RotateCcw, Check, User, Copy, Edit2, Trash2 } from 'lucide-react';

type ColorChannel = 'nameColor' | 'textColor' | 'bubbleColor';

interface PersonaColorModalProps {
  mode?: 'persona' | 'user';
  personaId?: string;
  personaName: string;
  personaAvatar: string;
  personaTagline: string;
  colors: PersonaColorTheme;
  defaultColors?: PersonaColorTheme;
  onChange: (nextColors: PersonaColorTheme) => void;
  onClose: () => void;
}

const WHEEL_SIZE = 176;

const PERSONA_CHANNELS: { key: ColorChannel; label: string; hint: string }[] = [
  { key: 'nameColor', label: 'Name', hint: 'Persona name in cards, dropdown, inputs & chat' },
  { key: 'textColor', label: 'Text', hint: 'Reply text in chat bubbles & short description' },
  { key: 'bubbleColor', label: 'Bubble', hint: 'Chat bubble, persona card & right-panel controls' },
];

const USER_CHANNELS: { key: ColorChannel; label: string; hint: string }[] = [
  { key: 'nameColor', label: 'Name', hint: 'Your name in Your Information & chat bubbles' },
  { key: 'textColor', label: 'Text', hint: 'Your message text in chat bubbles & live meter' },
  { key: 'bubbleColor', label: 'Bubble', hint: 'Your chat bubble background color & opacity' },
];

export function PersonaColorModal({
  mode = 'persona',
  personaId,
  personaName,
  personaAvatar,
  personaTagline,
  colors,
  defaultColors,
  onChange,
  onClose,
}: PersonaColorModalProps) {
  const channels = mode === 'user' ? USER_CHANNELS : PERSONA_CHANNELS;
  const [activeChannel, setActiveChannel] = useState<ColorChannel>('nameColor');
  const activeHex = colors[activeChannel];

  const [hsv, setHsv] = useState<{ h: number; s: number; v: number }>(() => hexToHsv(activeHex));
  const [hexDraft, setHexDraft] = useState<string>(activeHex.toUpperCase());

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDraggingWheelRef = useRef(false);

  // Sync local HSV + hex draft when switching channel or when preset/reset mutates the active hex externally
  useEffect(() => {
    const currentFromProps = colors[activeChannel];
    const currentFromLocal = hsvToHex(hsv.h, hsv.s, hsv.v);
    if (currentFromProps.toLowerCase() !== currentFromLocal.toLowerCase()) {
      setHsv(hexToHsv(currentFromProps));
    }
    setHexDraft(currentFromProps.toUpperCase());
  }, [activeChannel, colors.nameColor, colors.textColor, colors.bubbleColor]);

  // Draw HSV wheel whenever brightness (hsv.v) changes
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const pixelSize = Math.round(WHEEL_SIZE * dpr);
    if (canvas.width !== pixelSize || canvas.height !== pixelSize) {
      canvas.width = pixelSize;
      canvas.height = pixelSize;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(pixelSize, pixelSize);
    const data = img.data;
    const center = pixelSize / 2;
    const radius = pixelSize / 2 - 2 * dpr;
    const valueFactor = Math.max(0.08, hsv.v);

    for (let y = 0; y < pixelSize; y++) {
      for (let x = 0; x < pixelSize; x++) {
        const dx = x - center;
        const dy = y - center;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const idx = (y * pixelSize + x) * 4;

        if (dist <= radius) {
          const sat = dist / radius;
          let hue = (Math.atan2(dy, dx) * 180) / Math.PI;
          if (hue < 0) hue += 360;

          // Inline HSV -> RGB for crisp 60fps wheel redraws
          const c = valueFactor * sat;
          const xVal = c * (1 - Math.abs(((hue / 60) % 2) - 1));
          const m = valueFactor - c;
          let rp = 0;
          let gp = 0;
          let bp = 0;
          if (hue < 60) {
            rp = c;
            gp = xVal;
          } else if (hue < 120) {
            rp = xVal;
            gp = c;
          } else if (hue < 180) {
            gp = c;
            bp = xVal;
          } else if (hue < 240) {
            gp = xVal;
            bp = c;
          } else if (hue < 300) {
            rp = xVal;
            bp = c;
          } else {
            rp = c;
            bp = xVal;
          }

          const edgeAlpha = dist > radius - 1.2 * dpr ? Math.max(0, (radius - dist) / (1.2 * dpr)) : 1;
          data[idx] = Math.round((rp + m) * 255);
          data[idx + 1] = Math.round((gp + m) * 255);
          data[idx + 2] = Math.round((bp + m) * 255);
          data[idx + 3] = Math.round(edgeAlpha * 255);
        } else {
          data[idx + 3] = 0;
        }
      }
    }

    ctx.putImageData(img, 0, 0);
  }, [hsv.v]);

  const commitHsv = useCallback(
    (nextHsv: { h: number; s: number; v: number }) => {
      setHsv(nextHsv);
      const nextHex = hsvToHex(nextHsv.h, nextHsv.s, nextHsv.v);
      setHexDraft(nextHex.toUpperCase());
      onChange({
        ...colors,
        [activeChannel]: nextHex,
      });
    },
    [activeChannel, colors, onChange]
  );

  const updateWheelFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const radius = rect.width / 2 - 2;

      const dx = clientX - cx;
      const dy = clientY - cy;
      const dist = Math.min(radius, Math.sqrt(dx * dx + dy * dy));
      let angle = (Math.atan2(dy, dx) * 180) / Math.PI;
      if (angle < 0) angle += 360;

      const sat = radius > 0 ? dist / radius : 0;
      const val = hsv.v < 0.08 ? 0.85 : hsv.v;
      commitHsv({ h: Math.round(angle), s: sat, v: val });
    },
    [commitHsv, hsv.v]
  );

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!isDraggingWheelRef.current) return;
      updateWheelFromPointer(e.clientX, e.clientY);
    };
    const handlePointerUp = () => {
      isDraggingWheelRef.current = false;
    };
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [updateWheelFromPointer]);

  const handleHexDraftChange = (raw: string) => {
    setHexDraft(raw.toUpperCase());
    if (isValidHexInput(raw)) {
      const normalized = normalizeHex(raw, activeHex);
      setHsv(hexToHsv(normalized));
      onChange({
        ...colors,
        [activeChannel]: normalized,
      });
    }
  };

  const handleHexDraftBlur = () => {
    setHexDraft(colors[activeChannel].toUpperCase());
  };

  const handleNativeColorChange = (val: string) => {
    const normalized = normalizeHex(val, activeHex);
    setHsv(hexToHsv(normalized));
    setHexDraft(normalized.toUpperCase());
    onChange({
      ...colors,
      [activeChannel]: normalized,
    });
  };

  const handleOpacityChange = (pct: number) => {
    const clampedOpacity = Math.min(1, Math.max(0.2, pct / 100));
    onChange({
      ...colors,
      bubbleOpacity: Number(clampedOpacity.toFixed(2)),
    });
  };

  const handleApplyPreset = (presetColors: PersonaColorTheme) => {
    const next = { ...presetColors };
    setHsv(hexToHsv(next[activeChannel]));
    setHexDraft(next[activeChannel].toUpperCase());
    onChange(next);
  };

  const handleReset = () => {
    const defaults = defaultColors ? { ...defaultColors } : getDefaultColorsForPersonaId(personaId);
    setHsv(hexToHsv(defaults[activeChannel]));
    setHexDraft(defaults[activeChannel].toUpperCase());
    onChange(defaults);
  };

  const angleRad = (hsv.h * Math.PI) / 180;
  const maxMarkerRadius = WHEEL_SIZE / 2 - 2;
  const markerX = WHEEL_SIZE / 2 + Math.cos(angleRad) * hsv.s * maxMarkerRadius;
  const markerY = WHEEL_SIZE / 2 + Math.sin(angleRad) * hsv.s * maxMarkerRadius;

  const brightnessBaseHex = hsvToHex(hsv.h, hsv.s, 1);
  const opacityPercent = Math.round(colors.bubbleOpacity * 100);
  const previewIsLight = isLightSurface(colors.bubbleColor, colors.bubbleOpacity);
  const activeChannelMeta = channels.find((c) => c.key === activeChannel)!;

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-[60] p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-full max-w-xl h-[740px] max-h-[calc(100vh-2rem)] flex flex-col shadow-2xl overflow-hidden font-sans text-xs leading-relaxed"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#ffffff10] bg-[#231e30] shrink-0">
          <div>
            <h2 className="text-base font-bold text-text-primary flex items-center gap-2">
              <Palette className="text-accent" size={18} />
              <span>{mode === 'user' ? 'Your Theme Colors' : 'Persona Colors'}</span>
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Customize name, reply text, and bubble colors for{' '}
              <span className="font-semibold" style={{ color: colors.nameColor }}>
                {personaName || (mode === 'user' ? 'You' : 'this persona')}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-[30px] h-[30px] flex items-center justify-center text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
            aria-label="Close Color Picker"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 p-5 bg-[#251f33] flex flex-col justify-between gap-4 overflow-y-auto">
          {/* Channel Switcher */}
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#1c1728] border border-white/10 rounded-2xl">
            {channels.map((ch) => {
              const isActive = activeChannel === ch.key;
              return (
                <button
                  key={ch.key}
                  type="button"
                  onClick={() => setActiveChannel(ch.key)}
                  className={`h-8 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[#332c44] text-text-primary border border-white/15 shadow-sm'
                      : 'text-text-secondary hover:text-text-primary border border-transparent'
                  }`}
                >
                  <span
                    className="w-3 h-3 rounded-full border border-white/30 shrink-0"
                    style={{ backgroundColor: colors[ch.key] }}
                  />
                  <span>{ch.label}</span>
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[184px_1fr] gap-5 items-center">
            {/* Color Wheel */}
            <div className="flex flex-col items-center gap-2">
              <div
                className="relative select-none touch-none cursor-crosshair rounded-full shadow-inner bg-[#1b1626] p-1 border border-white/10"
                style={{ width: WHEEL_SIZE + 8, height: WHEEL_SIZE + 8 }}
                onPointerDown={(e) => {
                  isDraggingWheelRef.current = true;
                  updateWheelFromPointer(e.clientX, e.clientY);
                }}
              >
                <div className="relative" style={{ width: WHEEL_SIZE, height: WHEEL_SIZE }}>
                  <canvas
                    ref={canvasRef}
                    style={{ width: WHEEL_SIZE, height: WHEEL_SIZE }}
                    className="block rounded-full"
                  />
                  <div
                    className="absolute w-4 h-4 -ml-2 -mt-2 rounded-full border-2 border-white shadow-[0_0_0_1.5px_rgba(0,0,0,0.85)] pointer-events-none"
                    style={{
                      left: markerX,
                      top: markerY,
                      backgroundColor: activeHex,
                    }}
                  />
                </div>
              </div>
              <span className="text-[11px] text-text-secondary text-center leading-tight">
                {activeChannelMeta.hint}
              </span>
            </div>

            {/* Sliders, Hex Input & Mini Preview */}
            <div className="flex flex-col gap-3.5 min-w-0">
              {/* Hex + Native Swatch */}
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-semibold text-text-secondary">
                  {activeChannelMeta.label} Color Hex
                </label>
                <div className="flex items-center gap-2">
                  <label
                    className="relative w-10 h-9 rounded-xl border border-white/20 overflow-hidden cursor-pointer shrink-0 shadow-sm"
                    style={{ backgroundColor: activeHex }}
                    title="Open system color picker"
                  >
                    <input
                      type="color"
                      value={activeHex}
                      onChange={(e) => handleNativeColorChange(e.target.value)}
                      className="opacity-0 absolute inset-0 w-full h-full cursor-pointer"
                      aria-label={`Pick ${activeChannelMeta.label} color`}
                    />
                  </label>
                  <input
                    type="text"
                    value={hexDraft}
                    maxLength={7}
                    onChange={(e) => handleHexDraftChange(e.target.value)}
                    onBlur={handleHexDraftBlur}
                    className="flex-1 h-9 bg-bg-input border border-border rounded-xl px-3 text-xs font-mono uppercase text-text-primary focus:outline-none focus:border-accent"
                    placeholder="#FFFFFF"
                  />
                </div>
              </div>

              {/* Brightness Slider */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-text-secondary">Brightness</label>
                  <span className="text-[11px] font-mono tabular-nums text-text-secondary">
                    {Math.round(hsv.v * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={100}
                  value={Math.round(hsv.v * 100)}
                  onChange={(e) =>
                    commitHsv({
                      ...hsv,
                      v: Number(e.target.value) / 100,
                    })
                  }
                  style={{
                    background: `linear-gradient(to right, #141219, ${brightnessBaseHex})`,
                  }}
                  className="w-full h-2.5 rounded-full appearance-none cursor-pointer border border-white/15 accent-white"
                  aria-label="Color brightness"
                />
              </div>

              {/* Bubble Opacity Slider */}
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-text-secondary">Bubble Opacity</label>
                  <span className="text-[11px] font-mono tabular-nums text-text-secondary">
                    {opacityPercent}%
                  </span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={100}
                  value={opacityPercent}
                  onChange={(e) => handleOpacityChange(Number(e.target.value))}
                  className="w-full h-2 rounded-full bg-bg-input border border-white/10 appearance-none cursor-pointer accent-accent"
                  aria-label="Bubble background opacity"
                />
              </div>

              {/* Live Chat Bubble Preview */}
              <div className="rounded-2xl bg-[#161221] border border-white/5 px-3 pb-3 pt-6 overflow-visible">
                <div className={`flex flex-col ${mode === 'user' ? 'pr-[18px] items-end' : 'pl-[18px] items-start'}`}>
                  <div
                    className={`relative flex flex-col w-full p-4 rounded-3xl shadow-[0_4px_30px_rgba(0,0,0,0.2)] backdrop-blur-md border transition-colors ${
                      mode === 'user'
                        ? previewIsLight
                          ? 'border-black/15 rounded-tr-sm'
                          : 'border-white/10 rounded-tr-sm'
                        : previewIsLight
                          ? 'border-black/15 rounded-tl-sm'
                          : 'border-[#ffffff18] rounded-tl-sm'
                    }`}
                    style={{
                      backgroundColor: hexToRgba(colors.bubbleColor, colors.bubbleOpacity),
                    }}
                  >
                    {/* Corner Avatar: 54x54px, 1/3 (18px) outside & 2/3 (36px) inside */}
                    <div
                      className={`pointer-events-none select-none z-10 absolute -top-[18px] w-[54px] h-[54px] rounded-2xl overflow-hidden shadow-[0_6px_20px_rgba(0,0,0,0.45)] flex items-center justify-center ${
                        mode === 'user'
                          ? `-right-[18px] bg-[#2a2438] border ${previewIsLight ? 'border-black/20' : 'border-white/20'}`
                          : `-left-[18px] bg-[#231c30] border ${previewIsLight ? 'border-black/20' : 'border-white/20'}`
                      }`}
                    >
                      {isImageAvatar(personaAvatar) ? (
                        <PersonaAvatar
                          avatar={personaAvatar}
                          alt={personaName || (mode === 'user' ? 'User' : 'Persona')}
                        />
                      ) : mode === 'user' ? (
                        <User size={24} className="text-text-secondary/85" />
                      ) : (
                        <PersonaAvatar
                          avatar={personaAvatar}
                          alt={personaName || 'Persona'}
                          className="text-2xl leading-none"
                        />
                      )}
                    </div>

                    <div
                      className={`flex items-center justify-between gap-3 mb-2 w-full ${
                        mode === 'user' ? 'pr-7' : 'pl-7'
                      }`}
                    >
                      <span className="text-xs font-bold leading-relaxed font-sans truncate" style={{ color: colors.nameColor }}>
                        {personaName || (mode === 'user' ? 'You' : 'Persona Preview')}
                      </span>
                      <div
                        className="flex items-center gap-1.5 opacity-40 shrink-0 pointer-events-none"
                        style={{ color: colors.nameColor }}
                        aria-hidden="true"
                      >
                        <Copy size={11} />
                        <Edit2 size={11} />
                        <Trash2 size={11} />
                      </div>
                    </div>

                    <div className="text-xs leading-relaxed whitespace-pre-wrap font-sans" style={{ color: colors.textColor }}>
                      {mode === 'user' ? (
                        'Wait, let me actually think about that for a second—you might be right.'
                      ) : (
                        <>
                          <span className="italic opacity-65">*looks over with an amused glance*</span>
                          {' Wait—are you seriously telling me that right now? Go on, I’m listening.'}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Preset Combos */}
          <div className="flex flex-col gap-2 pt-1">
            <label className="text-xs font-semibold text-text-secondary">Quick Color Combos</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {COLOR_THEME_PRESETS.map((preset) => {
                const isMatched =
                  preset.colors.nameColor.toLowerCase() === colors.nameColor.toLowerCase() &&
                  preset.colors.textColor.toLowerCase() === colors.textColor.toLowerCase() &&
                  preset.colors.bubbleColor.toLowerCase() === colors.bubbleColor.toLowerCase();

                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleApplyPreset(preset.colors)}
                    className={`px-2.5 py-2 rounded-xl border text-xs font-medium flex items-center gap-2 transition-colors cursor-pointer ${
                      isMatched
                        ? 'border-accent/60 bg-accent/15 text-text-primary'
                        : 'border-white/10 bg-[#2a2438]/70 hover:bg-[#2a2438] text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    <span className="flex items-center -space-x-1 shrink-0">
                      <span
                        className="w-3 h-3 rounded-full border border-white/25"
                        style={{ backgroundColor: preset.colors.bubbleColor }}
                      />
                      <span
                        className="w-3 h-3 rounded-full border border-white/25"
                        style={{ backgroundColor: preset.colors.nameColor }}
                      />
                      <span
                        className="w-3 h-3 rounded-full border border-white/25"
                        style={{ backgroundColor: preset.colors.textColor }}
                      />
                    </span>
                    <span className="truncate">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-3.5 border-t border-[#ffffff10] bg-[#231e30] shrink-0">
          <button
            type="button"
            onClick={handleReset}
            className="px-3.5 py-2 rounded-xl border border-white/10 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw size={13} />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl text-xs font-semibold text-[#1e1a29] bg-accent hover:bg-accent/90 transition-colors flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <Check size={14} />
            <span>Done</span>
          </button>
        </div>
      </div>
    </div>
  );
}
