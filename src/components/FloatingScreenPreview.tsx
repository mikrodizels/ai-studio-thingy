import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Monitor, X, Eye, Maximize2, Minimize2, Crop as CropIcon, Check, RotateCcw } from 'lucide-react';
import { useScreenShare, ScreenCropRegion } from '../lib/ScreenShareContext';

type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

interface RenderedVideoBox {
  offsetX: number;
  offsetY: number;
  width: number;
  height: number;
}

function computeRenderedVideoBox(
  containerWidth: number,
  containerHeight: number,
  videoWidth: number,
  videoHeight: number
): RenderedVideoBox {
  if (containerWidth <= 0 || containerHeight <= 0 || videoWidth <= 0 || videoHeight <= 0) {
    return { offsetX: 0, offsetY: 0, width: containerWidth, height: containerHeight };
  }
  const containerAspect = containerWidth / containerHeight;
  const videoAspect = videoWidth / videoHeight;
  if (videoAspect > containerAspect) {
    const renderedW = containerWidth;
    const renderedH = containerWidth / videoAspect;
    return {
      offsetX: 0,
      offsetY: (containerHeight - renderedH) / 2,
      width: renderedW,
      height: renderedH,
    };
  }
  const renderedH = containerHeight;
  const renderedW = containerHeight * videoAspect;
  return {
    offsetX: (containerWidth - renderedW) / 2,
    offsetY: 0,
    width: renderedW,
    height: renderedH,
  };
}

function clampCropRegion(
  region: ScreenCropRegion,
  frameWidth: number,
  frameHeight: number,
  minWidth: number,
  minHeight: number
): ScreenCropRegion {
  const effectiveMinW = Math.min(frameWidth, Math.max(2, minWidth));
  const effectiveMinH = Math.min(frameHeight, Math.max(2, minHeight));
  const width = Math.min(frameWidth, Math.max(effectiveMinW, Math.round(region.width)));
  const height = Math.min(frameHeight, Math.max(effectiveMinH, Math.round(region.height)));
  const x = Math.max(0, Math.min(frameWidth - width, Math.round(region.x)));
  const y = Math.max(0, Math.min(frameHeight - height, Math.round(region.y)));
  return { x, y, width, height };
}

export function FloatingScreenPreview() {
  const { isScreenSharing, screenStream, cropRegion, setCropRegion, stopScreenShare } = useScreenShare();
  const videoRef = useRef<HTMLVideoElement>(null);
  const videoContainerRef = useRef<HTMLDivElement>(null);

  const [position, setPosition] = useState({ x: 24, y: 72 });
  const [isDragging, setIsDragging] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isCropping, setIsCropping] = useState(false);
  const [draftCrop, setDraftCrop] = useState<ScreenCropRegion | null>(null);
  const [frameSize, setFrameSize] = useState<{ width: number; height: number } | null>(null);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  const dragRef = useRef({ startX: 0, startY: 0, initialX: 0, initialY: 0 });
  const cropActionRef = useRef<
    | { type: 'draw'; anchorX: number; anchorY: number }
    | { type: 'move'; startPxX: number; startPxY: number; initial: ScreenCropRegion }
    | { type: 'resize'; handle: ResizeHandle; initial: ScreenCropRegion }
    | null
  >(null);

  const minCropSize = useMemo(() => {
    if (!frameSize) return { width: 360, height: 360 };
    return {
      width: Math.min(frameSize.width, 360),
      height: Math.min(frameSize.height, 360),
    };
  }, [frameSize]);

  const syncFrameSize = useCallback(() => {
    const videoEl = videoRef.current;
    if (videoEl && videoEl.videoWidth > 0 && videoEl.videoHeight > 0) {
      setFrameSize((prev) =>
        prev?.width === videoEl.videoWidth && prev?.height === videoEl.videoHeight
          ? prev
          : { width: videoEl.videoWidth, height: videoEl.videoHeight }
      );
      return;
    }
    const track = screenStream?.getVideoTracks()[0];
    const settings = track?.getSettings();
    if (settings?.width && settings?.height) {
      const w = settings.width;
      const h = settings.height;
      setFrameSize((prev) => (prev?.width === w && prev?.height === h ? prev : { width: w, height: h }));
    }
  }, [screenStream]);

  useEffect(() => {
    if (!isScreenSharing) {
      setIsExpanded(false);
      setIsCropping(false);
      setDraftCrop(null);
      setFrameSize(null);
    }
  }, [isScreenSharing]);

  useEffect(() => {
    if (!isExpanded) {
      setIsCropping(false);
      setDraftCrop(null);
      cropActionRef.current = null;
    }
  }, [isExpanded]);

  useEffect(() => {
    if (videoRef.current && screenStream) {
      videoRef.current.srcObject = screenStream;
      syncFrameSize();
    }
  }, [screenStream, isScreenSharing, isExpanded, syncFrameSize]);

  // Keep active crop within bounds if shared window resolution changes dynamically
  useEffect(() => {
    if (!frameSize || !cropRegion) return;
    const clamped = clampCropRegion(
      cropRegion,
      frameSize.width,
      frameSize.height,
      minCropSize.width,
      minCropSize.height
    );
    if (
      clamped.x !== cropRegion.x ||
      clamped.y !== cropRegion.y ||
      clamped.width !== cropRegion.width ||
      clamped.height !== cropRegion.height
    ) {
      setCropRegion(clamped);
    }
  }, [frameSize, cropRegion, minCropSize, setCropRegion]);

  // Track rendered container size for exact video-to-pixel crop overlay alignment
  useEffect(() => {
    const el = videoContainerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      setContainerSize((prev) =>
        prev.width === rect.width && prev.height === rect.height
          ? prev
          : { width: rect.width, height: rect.height }
      );
    };
    updateSize();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateSize);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', updateSize);
    return () => window.removeEventListener('resize', updateSize);
  }, [isExpanded, isScreenSharing]);

  const renderedBox = useMemo(() => {
    if (!frameSize) {
      return { offsetX: 0, offsetY: 0, width: containerSize.width, height: containerSize.height };
    }
    return computeRenderedVideoBox(
      containerSize.width,
      containerSize.height,
      frameSize.width,
      frameSize.height
    );
  }, [containerSize, frameSize]);

  const clientToFramePoint = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } | null => {
      const container = videoContainerRef.current;
      if (!container || !frameSize || renderedBox.width <= 0 || renderedBox.height <= 0) return null;
      const rect = container.getBoundingClientRect();
      const relX = (clientX - rect.left - renderedBox.offsetX) / renderedBox.width;
      const relY = (clientY - rect.top - renderedBox.offsetY) / renderedBox.height;
      return {
        x: Math.max(0, Math.min(frameSize.width, Math.round(relX * frameSize.width))),
        y: Math.max(0, Math.min(frameSize.height, Math.round(relY * frameSize.height))),
      };
    },
    [frameSize, renderedBox]
  );

  const frameRegionToStyle = useCallback(
    (region: ScreenCropRegion): React.CSSProperties | null => {
      if (!frameSize || renderedBox.width <= 0 || renderedBox.height <= 0) return null;
      return {
        left: `${renderedBox.offsetX + (region.x / frameSize.width) * renderedBox.width}px`,
        top: `${renderedBox.offsetY + (region.y / frameSize.height) * renderedBox.height}px`,
        width: `${(region.width / frameSize.width) * renderedBox.width}px`,
        height: `${(region.height / frameSize.height) * renderedBox.height}px`,
      };
    },
    [frameSize, renderedBox]
  );

  const handleMouseDown = (e: React.MouseEvent) => {
    if (isExpanded) return;
    setIsDragging(true);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      initialX: position.x,
      initialY: position.y
    };
  };

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      const newX = Math.max(10, Math.min(window.innerWidth - 280, dragRef.current.initialX + dx));
      const newY = Math.max(10, Math.min(window.innerHeight - 180, dragRef.current.initialY + dy));
      setPosition({ x: newX, y: newY });
    };

    const handleMouseUp = () => {
      setIsDragging(false);
    };

    if (isDragging) {
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    }
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDragging]);

  // Crop pointer drag / move / resize listeners
  useEffect(() => {
    if (!isCropping || !frameSize) return;

    const handlePointerMove = (e: PointerEvent) => {
      const action = cropActionRef.current;
      if (!action) return;
      const pt = clientToFramePoint(e.clientX, e.clientY);
      if (!pt) return;

      const minW = Math.min(frameSize.width, minCropSize.width);
      const minH = Math.min(frameSize.height, minCropSize.height);

      if (action.type === 'draw') {
        const w = Math.max(minW, Math.abs(pt.x - action.anchorX));
        const h = Math.max(minH, Math.abs(pt.y - action.anchorY));
        const rawX = pt.x >= action.anchorX ? action.anchorX : action.anchorX - w;
        const rawY = pt.y >= action.anchorY ? action.anchorY : action.anchorY - h;
        setDraftCrop(clampCropRegion({ x: rawX, y: rawY, width: w, height: h }, frameSize.width, frameSize.height, minW, minH));
        return;
      }

      if (action.type === 'move') {
        const dx = pt.x - action.startPxX;
        const dy = pt.y - action.startPxY;
        setDraftCrop(
          clampCropRegion(
            {
              x: action.initial.x + dx,
              y: action.initial.y + dy,
              width: action.initial.width,
              height: action.initial.height,
            },
            frameSize.width,
            frameSize.height,
            minW,
            minH
          )
        );
        return;
      }

      if (action.type === 'resize') {
        const orig = action.initial;
        const right = orig.x + orig.width;
        const bottom = orig.y + orig.height;
        let nextX = orig.x;
        let nextY = orig.y;
        let nextW = orig.width;
        let nextH = orig.height;

        if (action.handle.includes('e')) {
          nextW = Math.max(minW, Math.min(frameSize.width - orig.x, pt.x - orig.x));
        }
        if (action.handle.includes('w')) {
          const clampedLeft = Math.max(0, Math.min(right - minW, pt.x));
          nextX = clampedLeft;
          nextW = right - clampedLeft;
        }
        if (action.handle.includes('s')) {
          nextH = Math.max(minH, Math.min(frameSize.height - orig.y, pt.y - orig.y));
        }
        if (action.handle.includes('n')) {
          const clampedTop = Math.max(0, Math.min(bottom - minH, pt.y));
          nextY = clampedTop;
          nextH = bottom - clampedTop;
        }

        setDraftCrop(
          clampCropRegion(
            { x: nextX, y: nextY, width: nextW, height: nextH },
            frameSize.width,
            frameSize.height,
            minW,
            minH
          )
        );
      }
    };

    const handlePointerUp = () => {
      cropActionRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [isCropping, frameSize, minCropSize, clientToFramePoint]);

  const handleToggleCropMode = () => {
    if (!frameSize) return;
    if (isCropping) {
      setIsCropping(false);
      setDraftCrop(null);
      cropActionRef.current = null;
      return;
    }
    setDraftCrop(cropRegion ? { ...cropRegion } : null);
    setIsCropping(true);
  };

  const handleApplyCrop = useCallback(() => {
    if (!frameSize || !draftCrop) return;
    const finalCrop = clampCropRegion(
      draftCrop,
      frameSize.width,
      frameSize.height,
      minCropSize.width,
      minCropSize.height
    );
    // If the user selected virtually the entire frame, treat as uncropped
    if (
      finalCrop.x === 0 &&
      finalCrop.y === 0 &&
      finalCrop.width >= frameSize.width &&
      finalCrop.height >= frameSize.height
    ) {
      setCropRegion(null);
    } else {
      setCropRegion(finalCrop);
    }
    setIsCropping(false);
    setDraftCrop(null);
    cropActionRef.current = null;
  }, [frameSize, draftCrop, minCropSize, setCropRegion]);

  const handleClearCrop = useCallback(() => {
    setCropRegion(null);
    setDraftCrop(null);
    setIsCropping(false);
    cropActionRef.current = null;
  }, [setCropRegion]);

  // Keyboard shortcuts while cropping
  useEffect(() => {
    if (!isCropping) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsCropping(false);
        setDraftCrop(null);
      } else if (e.key === 'Enter' && draftCrop) {
        e.preventDefault();
        handleApplyCrop();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCropping, draftCrop, handleApplyCrop]);

  if (!isScreenSharing || !screenStream) return null;

  const displayedCrop = isCropping ? draftCrop : isExpanded ? cropRegion : null;
  const displayedCropStyle = displayedCrop ? frameRegionToStyle(displayedCrop) : null;

  const resizeHandles: { key: ResizeHandle; className: string }[] = [
    { key: 'nw', className: '-top-1.5 -left-1.5 cursor-nwse-resize' },
    { key: 'n', className: '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
    { key: 'ne', className: '-top-1.5 -right-1.5 cursor-nesw-resize' },
    { key: 'w', className: 'top-1/2 -left-1.5 -translate-y-1/2 cursor-ew-resize' },
    { key: 'e', className: 'top-1/2 -right-1.5 -translate-y-1/2 cursor-ew-resize' },
    { key: 'sw', className: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
    { key: 's', className: '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize' },
    { key: 'se', className: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
  ];

  const previewCard = (
    <div
      style={isExpanded ? undefined : { left: `${position.x}px`, top: `${position.y}px` }}
      onClick={isExpanded ? (e) => e.stopPropagation() : undefined}
      className={
        isExpanded
          ? 'bg-[#2c2838]/95 backdrop-blur-xl border border-[#ffffff20] rounded-3xl w-[1380px] max-w-[calc(100vw-2rem)] h-[774px] max-h-[calc(100vh-2rem)] shadow-[0_8px_32px_rgba(0,0,0,0.6)] overflow-hidden flex flex-col'
          : `fixed z-50 w-72 bg-[#2c2838]/90 backdrop-blur-xl border border-[#ffffff20] rounded-2xl shadow-[0_8px_32px_rgba(0,0,0,0.5)] overflow-hidden flex flex-col transition-shadow ${
              isDragging ? 'cursor-grabbing ring-2 ring-accent' : 'cursor-default'
            }`
      }
    >
      {/* Header (draggable when compact) */}
      <div
        onMouseDown={handleMouseDown}
        className={`bg-[#201c2a]/95 flex items-center justify-between border-b border-white/10 select-none shrink-0 ${
          isExpanded
            ? 'px-5 py-3.5 cursor-default'
            : 'px-3 py-2 cursor-grab active:cursor-grabbing'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-bold text-accent flex items-center gap-1.5 whitespace-nowrap">
            <Monitor size={14} /> Screen Sharing Feed
          </span>
          {isExpanded && frameSize && (
            <>
              <span className="text-[11px] font-mono font-medium text-text-secondary bg-white/5 border border-white/10 px-2 py-0.5 rounded-lg tabular-nums whitespace-nowrap">
                {frameSize.width}:{frameSize.height}
              </span>
              <button
                type="button"
                onClick={handleToggleCropMode}
                className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  isCropping || cropRegion
                    ? 'border-accent/50 bg-accent/20 text-accent'
                    : 'border-white/10 bg-white/5 text-text-secondary hover:text-text-primary hover:bg-white/10'
                }`}
                title={`Crop shared region sent to model (min ${minCropSize.width}×${minCropSize.height})`}
              >
                <CropIcon size={12} />
                <span>
                  {isCropping
                    ? 'Cropping…'
                    : cropRegion
                      ? `Crop (${cropRegion.width}×${cropRegion.height})`
                      : 'Crop'}
                </span>
              </button>
              {cropRegion && !isCropping && (
                <button
                  type="button"
                  onClick={handleClearCrop}
                  className="px-2 py-0.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-[11px] font-medium text-text-secondary hover:text-text-primary flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap"
                  title="Reset to full screen feed"
                >
                  <RotateCcw size={11} />
                  <span>Reset</span>
                </button>
              )}
            </>
          )}
        </div>

        <div
          className="flex items-center gap-1.5 shrink-0"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <span className="flex items-center gap-1 text-[10px] font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-1.5 py-0.5 rounded-full animate-pulse mr-0.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
            LIVE
          </span>

          <button
            type="button"
            onClick={() => setIsExpanded((prev) => !prev)}
            className="p-1 text-text-secondary hover:text-text-primary hover:bg-white/10 rounded-md transition-colors cursor-pointer"
            title={isExpanded ? 'Collapse Screen Sharing Feed' : 'Expand Screen Sharing Feed'}
            aria-label={isExpanded ? 'Collapse Screen Sharing Feed' : 'Expand Screen Sharing Feed'}
          >
            {isExpanded ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
          </button>

          <button
            type="button"
            onClick={stopScreenShare}
            className="p-1 text-text-secondary hover:text-red-400 hover:bg-white/10 rounded-md transition-colors cursor-pointer"
            title="Stop Screen Sharing"
            aria-label="Stop Screen Sharing"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {/* Video Preview Container */}
      <div
        ref={videoContainerRef}
        className={`relative bg-black w-full flex items-center justify-center overflow-hidden ${
          isExpanded ? 'flex-1 min-h-0' : 'aspect-video'
        }`}
      >
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          onLoadedMetadata={syncFrameSize}
          onResize={syncFrameSize}
          className="w-full h-full object-contain pointer-events-none select-none"
        />

        {/* Interactive Crop Selection Surface / Active Crop Overlay */}
        {isExpanded && isCropping && (
          <div
            onPointerDown={(e) => {
              if (!frameSize) return;
              const pt = clientToFramePoint(e.clientX, e.clientY);
              if (!pt) return;
              cropActionRef.current = { type: 'draw', anchorX: pt.x, anchorY: pt.y };
              const minW = Math.min(frameSize.width, minCropSize.width);
              const minH = Math.min(frameSize.height, minCropSize.height);
              setDraftCrop(
                clampCropRegion(
                  { x: pt.x, y: pt.y, width: minW, height: minH },
                  frameSize.width,
                  frameSize.height,
                  minW,
                  minH
                )
              );
            }}
            className="absolute inset-0 z-20 cursor-crosshair select-none touch-none"
          >
            {!draftCrop && (
              <div className="absolute inset-0 bg-black/55 flex items-center justify-center pointer-events-none">
                <div className="bg-[#201c2a]/90 border border-white/15 rounded-xl px-4 py-2 text-xs text-text-primary shadow-xl flex items-center gap-2">
                  <CropIcon size={14} className="text-accent" />
                  <span>
                    Drag to select crop area (min{' '}
                    <span className="font-mono text-accent">
                      {minCropSize.width}×{minCropSize.height}
                    </span>
                    )
                  </span>
                </div>
              </div>
            )}

            {displayedCrop && displayedCropStyle && (
              <div
                style={{
                  ...displayedCropStyle,
                  boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.58)',
                }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  const pt = clientToFramePoint(e.clientX, e.clientY);
                  if (!pt) return;
                  cropActionRef.current = {
                    type: 'move',
                    startPxX: pt.x,
                    startPxY: pt.y,
                    initial: { ...displayedCrop },
                  };
                }}
                className="absolute border-2 border-accent cursor-move"
              >
                {/* Rule-of-thirds subtle guides */}
                <div className="absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3 opacity-35">
                  <div className="border-r border-b border-white/40" />
                  <div className="border-r border-b border-white/40" />
                  <div className="border-b border-white/40" />
                  <div className="border-r border-b border-white/40" />
                  <div className="border-r border-b border-white/40" />
                  <div className="border-b border-white/40" />
                  <div className="border-r border-white/40" />
                  <div className="border-r border-white/40" />
                  <div />
                </div>

                {/* Selected pixel dimensions readout */}
                <div className="absolute top-2 left-2 bg-[#161221]/90 border border-accent/50 rounded-lg px-2 py-0.5 text-[11px] font-mono font-semibold text-accent shadow-md pointer-events-none tabular-nums whitespace-nowrap">
                  {displayedCrop.width} × {displayedCrop.height} px
                </div>

                {/* 8 resize handles */}
                {resizeHandles.map((h) => (
                  <div
                    key={h.key}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      cropActionRef.current = {
                        type: 'resize',
                        handle: h.key,
                        initial: { ...displayedCrop },
                      };
                    }}
                    className={`absolute w-3 h-3 rounded-sm bg-accent border border-[#161221] shadow ${h.className}`}
                  />
                ))}
              </div>
            )}

            {/* Crop action bar */}
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="absolute bottom-4 left-1/2 -translate-x-1/2 z-30 bg-[#201c2a]/95 backdrop-blur-md border border-white/15 rounded-2xl px-3 py-2 shadow-2xl flex items-center gap-2"
            >
              {draftCrop && (
                <span className="text-[11px] font-mono text-text-secondary px-1.5 tabular-nums whitespace-nowrap">
                  {draftCrop.width}×{draftCrop.height}
                </span>
              )}
              <button
                type="button"
                disabled={!draftCrop}
                onClick={handleApplyCrop}
                className="px-3 py-1 rounded-xl bg-accent text-[#1e1a29] text-xs font-semibold hover:bg-accent/90 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer flex items-center gap-1"
              >
                <Check size={13} />
                <span>Apply</span>
              </button>
              {cropRegion && (
                <button
                  type="button"
                  onClick={handleClearCrop}
                  className="px-2.5 py-1 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-medium text-text-secondary hover:text-text-primary transition-colors cursor-pointer flex items-center gap-1"
                >
                  <RotateCcw size={12} />
                  <span>Full</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setIsCropping(false);
                  setDraftCrop(null);
                  cropActionRef.current = null;
                }}
                className="px-2.5 py-1 rounded-xl border border-white/10 text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Active crop visualization when expanded & not editing */}
        {isExpanded && !isCropping && displayedCrop && displayedCropStyle && (
          <div className="absolute inset-0 z-10 pointer-events-none">
            <div
              style={{
                ...displayedCropStyle,
                boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.45)',
              }}
              className="absolute border border-accent/80"
            >
              <div className="absolute top-2 left-2 bg-black/75 border border-accent/40 rounded-lg px-2 py-0.5 text-[10px] font-mono font-semibold text-accent tabular-nums">
                Model View: {displayedCrop.width}×{displayedCrop.height}
              </div>
            </div>
          </div>
        )}

        <div className="absolute bottom-2 right-2 bg-black/70 backdrop-blur-md px-2 py-0.5 rounded-md text-[10px] text-text-secondary border border-white/10 flex items-center gap-1 z-10">
          <Eye size={10} className="text-accent" />
          {cropRegion ? `Agent Feed (${cropRegion.width}×${cropRegion.height})` : 'Agent Feed'}
        </div>
      </div>
    </div>
  );

  if (isExpanded) {
    return (
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 z-50"
        onClick={() => {
          if (!isCropping) setIsExpanded(false);
        }}
      >
        {previewCard}
      </div>
    );
  }

  return previewCard;
}
