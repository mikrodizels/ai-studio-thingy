import React from 'react';
import { X, SlidersHorizontal, RotateCcw, Check, Upload } from 'lucide-react';
import { WallpaperEffects } from '../lib/types';
import { DEFAULT_WALLPAPER_EFFECTS, normalizeWallpaperEffects } from '../lib/presets';
import { getResolvedWallpaperUrlSync } from '../lib/imageUtils';
import { WallpaperStage } from './WallpaperStage';

interface WallpaperEffectsModalProps {
  personaName: string;
  wallpaper: string;
  effects: WallpaperEffects;
  bubbleColor: string;
  onChange: (nextEffects: WallpaperEffects) => void;
  onReplaceWallpaper: () => void;
  onClose: () => void;
}

export function WallpaperEffectsModal({
  personaName,
  wallpaper,
  effects,
  bubbleColor,
  onChange,
  onReplaceWallpaper,
  onClose,
}: WallpaperEffectsModalProps) {
  const normalized = normalizeWallpaperEffects(effects);
  const resolvedUrl = getResolvedWallpaperUrlSync(wallpaper);

  const isDefault =
    normalized.blur === 0 &&
    normalized.tint === 0 &&
    normalized.vignette === 0 &&
    normalized.color === 0;

  const handleSliderChange = (key: keyof WallpaperEffects, value: number) => {
    const clamped = Math.min(100, Math.max(0, Math.round(value)));
    onChange({
      ...normalized,
      [key]: clamped,
    });
  };

  const handleReset = () => {
    onChange({ ...DEFAULT_WALLPAPER_EFFECTS });
  };

  return (
    <div
      className="fixed inset-0 bg-black/80 backdrop-blur-md flex items-center justify-center z-[60] p-4"
      onClick={onClose}
    >
      <div
        className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-[1346px] max-w-[calc(100vw-2rem)] h-[740px] max-h-[calc(100vh-2rem)] flex flex-col shadow-2xl overflow-hidden font-sans text-xs leading-relaxed"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#ffffff10] bg-[#231e30] shrink-0">
          <div>
            <h2 className="text-base font-bold text-text-primary flex items-center gap-2">
              <SlidersHorizontal className="text-accent" size={18} />
              <span>Wallpaper Effects</span>
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Customize blur, tint, vignette, and bubble color overlay for{' '}
              <span className="font-semibold text-text-primary">
                {personaName || 'this persona'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-[30px] h-[30px] flex items-center justify-center text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
            aria-label="Close Wallpaper Effects"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 bg-[#251f33] flex flex-col lg:flex-row gap-6 flex-1 min-h-0 overflow-y-auto items-center lg:items-stretch">
          {/* Large 1920:870 Preview */}
          <div className="flex-1 min-w-0 w-full flex items-center justify-center">
            <div
              className="relative w-full max-h-full rounded-2xl overflow-hidden bg-black/50 border border-white/15 shadow-inner select-none"
              style={{ aspectRatio: '1920 / 870' }}
            >
              <WallpaperStage
                src={resolvedUrl}
                alt={`${personaName || 'Persona'} wallpaper preview`}
                effects={normalized}
                bubbleColor={bubbleColor}
                blurScale={0.58}
              />
            </div>
          </div>

          {/* Sliders (0% to 100%) */}
          <div className="w-full lg:w-[380px] shrink-0 bg-[#201a2c] border border-white/10 rounded-2xl p-5 flex flex-col justify-center gap-6">
            {/* Blur */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-text-secondary">
                  Blur
                </label>
                <span className="text-[11px] font-mono tabular-nums text-text-secondary">
                  {normalized.blur}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={normalized.blur}
                onChange={(e) => handleSliderChange('blur', Number(e.target.value))}
                className="w-full h-2 rounded-full bg-bg-input border border-white/10 appearance-none cursor-pointer accent-accent"
                aria-label="Wallpaper blur percentage"
              />
            </div>

            {/* Tint */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-text-secondary">
                  Tint
                </label>
                <span className="text-[11px] font-mono tabular-nums text-text-secondary">
                  {normalized.tint}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={normalized.tint}
                onChange={(e) => handleSliderChange('tint', Number(e.target.value))}
                style={{
                  background: 'linear-gradient(to right, rgba(255,255,255,0.08), #08060e)',
                }}
                className="w-full h-2.5 rounded-full appearance-none cursor-pointer border border-white/15 accent-white"
                aria-label="Wallpaper tint percentage"
              />
            </div>

            {/* Vignette */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-text-secondary">
                  Vignette
                </label>
                <span className="text-[11px] font-mono tabular-nums text-text-secondary">
                  {normalized.vignette}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={normalized.vignette}
                onChange={(e) => handleSliderChange('vignette', Number(e.target.value))}
                style={{
                  background: 'linear-gradient(to right, rgba(255,255,255,0.08), #040308)',
                }}
                className="w-full h-2.5 rounded-full appearance-none cursor-pointer border border-white/15 accent-white"
                aria-label="Wallpaper dark vignette percentage"
              />
            </div>

            {/* Color (Bubble Color) */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold text-text-secondary">
                    Color
                  </label>
                  <span
                    className="w-3 h-3 rounded-full border border-white/25 inline-block shrink-0"
                    style={{ backgroundColor: bubbleColor }}
                    title={`Bubble color: ${bubbleColor.toUpperCase()}`}
                  />
                  <span className="text-[10px] font-mono uppercase text-text-secondary/75">
                    {bubbleColor}
                  </span>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-text-secondary">
                  {normalized.color}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={normalized.color}
                onChange={(e) => handleSliderChange('color', Number(e.target.value))}
                style={{
                  background: `linear-gradient(to right, rgba(20,18,25,0.85), ${bubbleColor})`,
                }}
                className="w-full h-2.5 rounded-full appearance-none cursor-pointer border border-white/15 accent-white"
                aria-label="Wallpaper bubble color overlay percentage"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-6 py-3.5 border-t border-[#ffffff10] bg-[#231e30] shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              disabled={isDefault}
              className="px-3.5 py-2 rounded-xl border border-white/10 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw size={13} />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={onReplaceWallpaper}
              className="px-3.5 py-2 rounded-xl border border-white/10 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors flex items-center gap-1.5 cursor-pointer"
              title="Upload and crop a new wallpaper image"
            >
              <Upload size={13} />
              <span>Replace Image</span>
            </button>
          </div>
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
