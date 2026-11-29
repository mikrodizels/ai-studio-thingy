import React, { useState, useRef, useEffect, useCallback } from 'react';
import { X, Crop, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react';
import { encodeCanvasToWebpDataUrl } from '../lib/imageUtils';

interface AvatarCropModalProps {
  imageSrc: string;
  onCancel: () => void;
  onApply: (croppedDataUrl: string) => void;
}

const MAX_STAGE_SIZE = 480; // 5x scale of the 96x96 avatar box
const OUTPUT_SIZE = 480;
const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

function computeStageSize(): number {
  if (typeof window === 'undefined') return MAX_STAGE_SIZE;
  const maxByHeight = Math.floor(window.innerHeight - 270);
  const maxByWidth = Math.floor(window.innerWidth - 96);
  return Math.max(260, Math.min(MAX_STAGE_SIZE, maxByHeight, maxByWidth));
}

export function AvatarCropModal({ imageSrc, onCancel, onApply }: AvatarCropModalProps) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ pointerX: number; pointerY: number; offsetX: number; offsetY: number } | null>(null);

  const [stageSize, setStageSize] = useState<number>(() => computeStageSize());
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const handleResize = () => {
      setStageSize(computeStageSize());
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const minScale = naturalSize
    ? stageSize / Math.min(naturalSize.width, naturalSize.height)
    : 1;

  const clampOffset = useCallback(
    (x: number, y: number, targetZoom: number, natSize = naturalSize, currentStageSize = stageSize) => {
      if (!natSize) return { x: 0, y: 0 };
      const baseScale = currentStageSize / Math.min(natSize.width, natSize.height);
      const effectiveScale = baseScale * targetZoom;
      const scaledW = natSize.width * effectiveScale;
      const scaledH = natSize.height * effectiveScale;
      const maxX = Math.max(0, (scaledW - currentStageSize) / 2);
      const maxY = Math.max(0, (scaledH - currentStageSize) / 2);
      return {
        x: Math.max(-maxX, Math.min(maxX, x)),
        y: Math.max(-maxY, Math.min(maxY, y)),
      };
    },
    [naturalSize, stageSize]
  );

  const applyZoomChange = useCallback(
    (nextZoomRaw: number) => {
      const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoomRaw));
      setZoom((prevZoom) => {
        const ratio = prevZoom > 0 ? nextZoom / prevZoom : 1;
        setOffset((prevOffset) => clampOffset(prevOffset.x * ratio, prevOffset.y * ratio, nextZoom));
        return nextZoom;
      });
    },
    [clampOffset]
  );

  // Attach non-passive wheel listener on crop stage for smooth zooming without scrolling modal behind
  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (!naturalSize) return;
      const factor = e.deltaY < 0 ? 1.08 : 1 / 1.08;
      setZoom((prevZoom) => {
        const nextZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, prevZoom * factor));
        const ratio = prevZoom > 0 ? nextZoom / prevZoom : 1;
        setOffset((prevOffset) => clampOffset(prevOffset.x * ratio, prevOffset.y * ratio, nextZoom));
        return nextZoom;
      });
    };

    stageEl.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      stageEl.removeEventListener('wheel', handleWheel);
    };
  }, [naturalSize, clampOffset]);

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    if (!img.naturalWidth || !img.naturalHeight) {
      setError('Could not read image dimensions.');
      return;
    }
    setError(null);
    setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  const handleImageError = () => {
    setError('Failed to load the selected image file.');
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!naturalSize) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDragging(true);
    dragStartRef.current = {
      pointerX: e.clientX,
      pointerY: e.clientY,
      offsetX: offset.x,
      offsetY: offset.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.pointerX;
    const dy = e.clientY - dragStartRef.current.pointerY;
    setOffset(
      clampOffset(
        dragStartRef.current.offsetX + dx,
        dragStartRef.current.offsetY + dy,
        zoom
      )
    );
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    setIsDragging(false);
    dragStartRef.current = null;
  };

  const handleReset = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  const handleApplyCrop = async () => {
    const img = imgRef.current;
    if (!img || !naturalSize || isApplying) return;

    const canvas = document.createElement('canvas');
    canvas.width = OUTPUT_SIZE;
    canvas.height = OUTPUT_SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setError('Canvas is unavailable in this browser.');
      return;
    }

    const effectiveScale = minScale * zoom;
    const scaledW = naturalSize.width * effectiveScale;
    const scaledH = naturalSize.height * effectiveScale;
    const imgLeft = stageSize / 2 + offset.x - scaledW / 2;
    const imgTop = stageSize / 2 + offset.y - scaledH / 2;

    const sSize = stageSize / effectiveScale;
    const sx = Math.max(0, Math.min(naturalSize.width - sSize, -imgLeft / effectiveScale));
    const sy = Math.max(0, Math.min(naturalSize.height - sSize, -imgTop / effectiveScale));

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, sx, sy, sSize, sSize, 0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

    setIsApplying(true);
    try {
      const dataUrl = await encodeCanvasToWebpDataUrl(canvas, 0.88, 'image/png');
      onApply(dataUrl);
    } catch {
      setError('Failed to encode cropped avatar.');
    } finally {
      setIsApplying(false);
    }
  };

  const effectiveScale = minScale * zoom;
  const renderedWidth = naturalSize ? naturalSize.width * effectiveScale : stageSize;
  const renderedHeight = naturalSize ? naturalSize.height * effectiveScale : stageSize;
  const guideRadius = Math.round(stageSize / 6);

  return (
    <div
      className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-[85]"
      onClick={onCancel}
    >
      <div
        className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-full max-w-[540px] max-h-[95vh] shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#ffffff10] bg-[#231e30] shrink-0">
          <div>
            <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
              <Crop className="text-accent" size={20} />
              Crop Avatar
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Drag to position and scroll or slide to zoom (480 × 480 px)
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="w-[30px] h-[30px] flex items-center justify-center text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
            aria-label="Close crop modal"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 bg-[#251f33] flex flex-col items-center gap-5 overflow-y-auto">
          {error && (
            <div className="w-full px-3.5 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-red-300 text-xs">
              {error}
            </div>
          )}

          {/* Square Crop Stage */}
          <div
            ref={stageRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{ width: stageSize, height: stageSize }}
            className={`relative rounded-2xl overflow-hidden bg-black/50 border border-white/15 select-none touch-none shrink-0 ${
              isDragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            <img
              ref={imgRef}
              src={imageSrc}
              alt="Avatar crop preview"
              onLoad={handleImageLoad}
              onError={handleImageError}
              draggable={false}
              style={
                naturalSize
                  ? {
                      width: `${renderedWidth}px`,
                      height: `${renderedHeight}px`,
                      maxWidth: 'none',
                      maxHeight: 'none',
                      left: '50%',
                      top: '50%',
                      transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
                    }
                  : undefined
              }
              className={`absolute pointer-events-none select-none ${
                naturalSize ? '' : 'opacity-0'
              }`}
            />

            {/* Corner guide matching the rounded-2xl (16px at 96px -> 80px at 480px) avatar frame */}
            <div
              style={{ borderRadius: `${guideRadius}px` }}
              className="absolute inset-0 pointer-events-none border-2 border-accent/70 shadow-[0_0_0_9999px_rgba(16,12,24,0.45)]"
            />
          </div>

          {/* Zoom Controls */}
          <div className="w-full flex items-center gap-3">
            <button
              type="button"
              onClick={() => applyZoomChange(zoom - 0.15)}
              disabled={!naturalSize || zoom <= MIN_ZOOM}
              className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-white/5 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
              title="Zoom out"
              aria-label="Zoom out"
            >
              <ZoomOut size={15} />
            </button>

            <input
              type="range"
              min={MIN_ZOOM}
              max={MAX_ZOOM}
              step={0.01}
              value={zoom}
              disabled={!naturalSize}
              onChange={(e) => applyZoomChange(parseFloat(e.target.value))}
              className="flex-1 accent-accent cursor-pointer h-1.5 bg-white/10 rounded-full"
              aria-label="Zoom level"
            />

            <button
              type="button"
              onClick={() => applyZoomChange(zoom + 0.15)}
              disabled={!naturalSize || zoom >= MAX_ZOOM}
              className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-white/5 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed transition-colors"
              title="Zoom in"
              aria-label="Zoom in"
            >
              <ZoomIn size={15} />
            </button>

            <span className="text-xs font-semibold text-text-secondary tabular-nums w-11 text-right">
              {Math.round(zoom * 100)}%
            </span>

            <button
              type="button"
              onClick={handleReset}
              disabled={!naturalSize || (zoom === 1 && offset.x === 0 && offset.y === 0)}
              className="p-1.5 rounded-lg text-text-secondary hover:text-text-primary hover:bg-white/5 disabled:opacity-30 cursor-pointer disabled:cursor-not-allowed transition-colors"
              title="Reset position & zoom"
              aria-label="Reset crop"
            >
              <RotateCcw size={14} />
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#ffffff10] bg-[#231e30]">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl border border-white/10 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!naturalSize || isApplying}
            onClick={handleApplyCrop}
            className="px-5 py-2 rounded-xl text-xs font-semibold text-[#1e1a29] bg-accent hover:bg-accent/90 disabled:opacity-50 transition-colors cursor-pointer disabled:cursor-not-allowed shadow-sm"
          >
            {isApplying ? 'Saving...' : 'Apply'}
          </button>
        </div>
      </div>
    </div>
  );
}
