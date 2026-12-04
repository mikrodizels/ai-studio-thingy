import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  Monitor,
  X,
  Eye,
  Maximize2,
  Minimize2,
  Crop as CropIcon,
  Check,
  RotateCcw,
} from 'lucide-react';
import { useScreenShare, ScreenCropRegion } from '../lib/ScreenShareContext';

type ResizeHandle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

type AspectPresetId =
  | 'free'
  | '1:1'
  | '9:16'
  | '16:9'
  | '4:5'
  | '5:4'
  | '3:4'
  | '4:3'
  | '2:3'
  | '3:2'
  | '1:2'
  | '2:1';

interface AspectPresetOption {
  id: AspectPresetId;
  label: string;
  ratio: number | null;
  pair: [number, number] | null;
  boxClass?: string;
}

const ASPECT_PRESETS: AspectPresetOption[] = [
  { id: 'free', label: 'Free', ratio: null, pair: null },
  { id: '1:1', label: '1 : 1', ratio: 1, pair: [1, 1], boxClass: 'w-[12px] h-[12px]' },
  { id: '9:16', label: '9 : 16', ratio: 9 / 16, pair: [9, 16], boxClass: 'w-[8px] h-[14px]' },
  { id: '16:9', label: '16 : 9', ratio: 16 / 9, pair: [16, 9], boxClass: 'w-[14px] h-[8px]' },
  { id: '4:5', label: '4 : 5', ratio: 4 / 5, pair: [4, 5], boxClass: 'w-[10px] h-[13px]' },
  { id: '5:4', label: '5 : 4', ratio: 5 / 4, pair: [5, 4], boxClass: 'w-[13px] h-[10px]' },
  { id: '3:4', label: '3 : 4', ratio: 3 / 4, pair: [3, 4], boxClass: 'w-[9px] h-[12px]' },
  { id: '4:3', label: '4 : 3', ratio: 4 / 3, pair: [4, 3], boxClass: 'w-[12px] h-[9px]' },
  { id: '2:3', label: '2 : 3', ratio: 2 / 3, pair: [2, 3], boxClass: 'w-[9px] h-[13px]' },
  { id: '3:2', label: '3 : 2', ratio: 3 / 2, pair: [3, 2], boxClass: 'w-[13px] h-[9px]' },
  { id: '1:2', label: '1 : 2', ratio: 1 / 2, pair: [1, 2], boxClass: 'w-[7px] h-[14px]' },
  { id: '2:1', label: '2 : 1', ratio: 2 / 1, pair: [2, 1], boxClass: 'w-[14px] h-[7px]' },
];

const MAX_CROP_ZOOM = 8;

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

function snapToStep(value: number, step: number): number {
  if (step <= 1) return Math.round(value);
  return Math.round(value / step) * step;
}

function snapBoundedValue(
  rawValue: number,
  minVal: number,
  maxVal: number,
  step: number
): number {
  const clamped = Math.max(minVal, Math.min(maxVal, rawValue));
  if (step <= 1) return clamped;
  if (clamped <= minVal) return minVal;
  if (clamped >= maxVal) return maxVal;
  return Math.max(minVal, Math.min(maxVal, snapToStep(clamped, step)));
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
  return {
    x,
    y,
    width,
    height,
    ...(region.aspectLabel ? { aspectLabel: region.aspectLabel } : {}),
  };
}

function resolveAspectPresetOption(presetId: AspectPresetId): AspectPresetOption | undefined {
  return ASPECT_PRESETS.find((p) => p.id === presetId);
}

function snapLockedDimensionsDiv5(
  rawW: number,
  rawH: number,
  minW: number,
  minH: number,
  maxW: number,
  maxH: number,
  pair: [number, number]
): { width: number; height: number } | null {
  const unitW = pair[0] * 5;
  const unitH = pair[1] * 5;
  const maxUnits = Math.floor(Math.min(maxW / unitW, maxH / unitH));
  if (maxUnits < 1) return null;
  const rawMinUnits = Math.ceil(Math.max(minW / unitW, minH / unitH));
  const minUnits = Math.min(maxUnits, Math.max(1, rawMinUnits));
  const targetUnits = Math.round(Math.max(rawW / unitW, rawH / unitH));
  const clampedUnits = Math.max(minUnits, Math.min(maxUnits, targetUnits));
  return {
    width: clampedUnits * unitW,
    height: clampedUnits * unitH,
  };
}

function getAspectRatioBounds(
  frameWidth: number,
  frameHeight: number,
  baseMinW: number,
  baseMinH: number,
  aspectRatio: number | null
): { minW: number; minH: number; maxW: number; maxH: number } {
  const safeMinW = Math.min(frameWidth, Math.max(2, baseMinW));
  const safeMinH = Math.min(frameHeight, Math.max(2, baseMinH));
  if (!aspectRatio || aspectRatio <= 0) {
    return { minW: safeMinW, minH: safeMinH, maxW: frameWidth, maxH: frameHeight };
  }

  let maxW: number;
  let maxH: number;
  if (frameWidth / frameHeight >= aspectRatio) {
    maxH = frameHeight;
    maxW = Math.min(frameWidth, Math.max(2, Math.round(frameHeight * aspectRatio)));
  } else {
    maxW = frameWidth;
    maxH = Math.min(frameHeight, Math.max(2, Math.round(frameWidth / aspectRatio)));
  }

  const idealMinW = Math.max(safeMinW, Math.round(safeMinH * aspectRatio));
  if (idealMinW <= maxW) {
    const minH = Math.min(maxH, Math.max(safeMinH, Math.round(idealMinW / aspectRatio)));
    return { minW: idealMinW, minH, maxW, maxH };
  }

  return { minW: maxW, minH: maxH, maxW, maxH };
}

function reshapeCropForAspect(
  region: ScreenCropRegion,
  frameWidth: number,
  frameHeight: number,
  minW: number,
  minH: number,
  maxW: number,
  maxH: number,
  aspectRatio: number
): ScreenCropRegion {
  const cx = region.x + region.width / 2;
  const cy = region.y + region.height / 2;
  const targetW = Math.round(Math.sqrt(region.width * region.height * aspectRatio));
  const w = Math.max(minW, Math.min(maxW, targetW));
  const h = Math.max(minH, Math.min(maxH, Math.round(w / aspectRatio)));
  const x = Math.max(0, Math.min(frameWidth - w, Math.round(cx - w / 2)));
  const y = Math.max(0, Math.min(frameHeight - h, Math.round(cy - h / 2)));
  return { x, y, width: w, height: h };
}

function clampZoomPanState(
  zoom: number,
  panX: number,
  panY: number,
  baseBox: RenderedVideoBox,
  containerWidth: number,
  containerHeight: number
): { zoom: number; panX: number; panY: number } {
  const safeZoom = Math.max(1, Math.min(MAX_CROP_ZOOM, zoom));
  if (safeZoom <= 1.001) {
    return { zoom: 1, panX: 0, panY: 0 };
  }
  const zoomedW = baseBox.width * safeZoom;
  const zoomedH = baseBox.height * safeZoom;
  const maxPanX = Math.max(0, (zoomedW - containerWidth) / 2);
  const maxPanY = Math.max(0, (zoomedH - containerHeight) / 2);
  return {
    zoom: safeZoom,
    panX: Math.max(-maxPanX, Math.min(maxPanX, panX)),
    panY: Math.max(-maxPanY, Math.min(maxPanY, panY)),
  };
}

function renderAspectPresetIcon(preset: AspectPresetOption) {
  if (preset.id === 'free') {
    return (
      <svg
        width="14"
        height="14"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M2.5 5.5V3.5a1 1 0 0 1 1-1h2" />
        <path d="M10.5 2.5h2a1 1 0 0 1 1 1v2" />
        <path d="M13.5 10.5v2a1 1 0 0 1-1 1h-2" />
        <path d="M5.5 13.5h-2a1 1 0 0 1-1-1v-2" />
        <path d="M4.5 11.2 7 8.4l1.8 1.9 1.3-1.4 1.4 2.3H4.5Z" />
        <circle cx="10.4" cy="5.8" r="0.8" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  return <span className={`block rounded-[2px] border-[1.5px] border-current ${preset.boxClass || 'w-3 h-3'}`} />;
}

export function FloatingScreenPreview() {
  const { isScreenSharing, screenStream, cropRegion, setCropRegion, stopScreenShare } = useScreenShare();
  const videoRef = useRef<HTMLVideoElement>(null);
  const videoContainerRef = useRef<HTMLDivElement>(null);

  const [position, setPosition] = useState({ x: 24, y: 72 });
  const [isDragging, setIsDragging] = useState(false);
  const [isExpanded, setIsExpanded] = useState(() => isScreenSharing);
  const [isCropping, setIsCropping] = useState(false);
  const [draftCrop, setDraftCrop] = useState<ScreenCropRegion | null>(null);
  const [aspectPreset, setAspectPreset] = useState<AspectPresetId>('free');
  const [zoomPan, setZoomPan] = useState<{ zoom: number; panX: number; panY: number }>({
    zoom: 1,
    panX: 0,
    panY: 0,
  });
  const [frameSize, setFrameSize] = useState<{ width: number; height: number } | null>(null);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });

  const prevScreenSharingRef = useRef(isScreenSharing);
  const isSpacePressedRef = useRef(false);
  const zoomPanRef = useRef(zoomPan);
  zoomPanRef.current = zoomPan;

  const dragRef = useRef({ startX: 0, startY: 0, initialX: 0, initialY: 0 });
  const cropActionRef = useRef<
    | { type: 'draw'; anchorX: number; anchorY: number }
    | { type: 'move'; startPxX: number; startPxY: number; initial: ScreenCropRegion }
    | { type: 'resize'; handle: ResizeHandle; initial: ScreenCropRegion }
    | { type: 'pan'; startClientX: number; startClientY: number; initialPanX: number; initialPanY: number }
    | null
  >(null);

  const minCropSize = useMemo(() => {
    if (!frameSize) return { width: 360, height: 360 };
    return {
      width: Math.min(frameSize.width, 360),
      height: Math.min(frameSize.height, 360),
    };
  }, [frameSize]);

  const activePresetOption = useMemo(
    () => resolveAspectPresetOption(aspectPreset),
    [aspectPreset]
  );
  const activeAspectRatio = activePresetOption?.ratio ?? null;
  const activeAspectPair = activePresetOption?.pair ?? null;

  const aspectBounds = useMemo(() => {
    if (!frameSize) {
      return {
        minW: minCropSize.width,
        minH: minCropSize.height,
        maxW: 1920,
        maxH: 1080,
      };
    }
    return getAspectRatioBounds(
      frameSize.width,
      frameSize.height,
      minCropSize.width,
      minCropSize.height,
      activeAspectRatio
    );
  }, [frameSize, minCropSize, activeAspectRatio]);

  const resetZoomPan = useCallback(() => {
    const next = { zoom: 1, panX: 0, panY: 0 };
    zoomPanRef.current = next;
    setZoomPan(next);
  }, []);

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
    if (isScreenSharing && !prevScreenSharingRef.current) {
      setIsExpanded(true);
    } else if (!isScreenSharing) {
      setIsExpanded(false);
      setIsCropping(false);
      setDraftCrop(null);
      setAspectPreset('free');
      resetZoomPan();
      setFrameSize(null);
    }
    prevScreenSharingRef.current = isScreenSharing;
  }, [isScreenSharing, resetZoomPan]);

  useEffect(() => {
    if (!isExpanded || !isCropping) {
      if (!isExpanded) {
        setIsCropping(false);
        setDraftCrop(null);
      }
      setAspectPreset('free');
      resetZoomPan();
      isSpacePressedRef.current = false;
      cropActionRef.current = null;
    }
  }, [isExpanded, isCropping, resetZoomPan]);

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

  const baseRenderedBox = useMemo(() => {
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

  const renderedBox = useMemo(() => {
    if (!isExpanded || !isCropping || zoomPan.zoom <= 1.001) {
      return baseRenderedBox;
    }
    const clamped = clampZoomPanState(
      zoomPan.zoom,
      zoomPan.panX,
      zoomPan.panY,
      baseRenderedBox,
      containerSize.width,
      containerSize.height
    );
    const zoomedW = baseRenderedBox.width * clamped.zoom;
    const zoomedH = baseRenderedBox.height * clamped.zoom;
    return {
      offsetX: (containerSize.width - zoomedW) / 2 + clamped.panX,
      offsetY: (containerSize.height - zoomedH) / 2 + clamped.panY,
      width: zoomedW,
      height: zoomedH,
    };
  }, [isExpanded, isCropping, zoomPan, baseRenderedBox, containerSize]);

  // Mousewheel zoom while expanded & cropping (cannot zoom out past default 1x expanded view)
  useEffect(() => {
    if (!isExpanded || !isCropping) return;
    const el = videoContainerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!frameSize || baseRenderedBox.width <= 0 || baseRenderedBox.height <= 0) return;
      if (containerSize.width <= 0 || containerSize.height <= 0) return;

      const rect = el.getBoundingClientRect();
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;

      const prev = zoomPanRef.current;
      const clampedPrev = clampZoomPanState(
        prev.zoom,
        prev.panX,
        prev.panY,
        baseRenderedBox,
        containerSize.width,
        containerSize.height
      );

      const stepFactor = Math.abs(e.deltaY) < 40 ? 1 + Math.abs(e.deltaY) * 0.0035 : 1.14;
      const factor = e.deltaY < 0 ? stepFactor : 1 / stepFactor;
      const rawNextZoom = clampedPrev.zoom * factor;
      const nextZoom = rawNextZoom <= 1.02 ? 1 : Math.min(MAX_CROP_ZOOM, rawNextZoom);

      const prevW = baseRenderedBox.width * clampedPrev.zoom;
      const prevH = baseRenderedBox.height * clampedPrev.zoom;
      const prevOffsetX = (containerSize.width - prevW) / 2 + clampedPrev.panX;
      const prevOffsetY = (containerSize.height - prevH) / 2 + clampedPrev.panY;

      const u = (cursorX - prevOffsetX) / prevW;
      const v = (cursorY - prevOffsetY) / prevH;

      const nextW = baseRenderedBox.width * nextZoom;
      const nextH = baseRenderedBox.height * nextZoom;
      const rawNextPanX = cursorX - u * nextW - (containerSize.width - nextW) / 2;
      const rawNextPanY = cursorY - v * nextH - (containerSize.height - nextH) / 2;

      const nextState = clampZoomPanState(
        nextZoom,
        rawNextPanX,
        rawNextPanY,
        baseRenderedBox,
        containerSize.width,
        containerSize.height
      );
      zoomPanRef.current = nextState;
      setZoomPan(nextState);
    };

    el.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleWheel);
    };
  }, [isExpanded, isCropping, frameSize, baseRenderedBox, containerSize]);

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

  // Crop pointer drag / move / resize / pan listeners
  useEffect(() => {
    if (!isCropping || !frameSize) return;

    const handlePointerMove = (e: PointerEvent) => {
      const action = cropActionRef.current;
      if (!action) return;

      if (action.type === 'pan') {
        const nextState = clampZoomPanState(
          zoomPanRef.current.zoom,
          action.initialPanX + (e.clientX - action.startClientX),
          action.initialPanY + (e.clientY - action.startClientY),
          baseRenderedBox,
          containerSize.width,
          containerSize.height
        );
        zoomPanRef.current = nextState;
        setZoomPan(nextState);
        return;
      }

      const pt = clientToFramePoint(e.clientX, e.clientY);
      if (!pt) return;

      const step = e.shiftKey ? 5 : 1;
      const minW = aspectBounds.minW;
      const minH = aspectBounds.minH;

      if (action.type === 'draw') {
        if (!activeAspectRatio || !activeAspectPair) {
          const rawW = Math.max(minW, Math.abs(pt.x - action.anchorX));
          const rawH = Math.max(minH, Math.abs(pt.y - action.anchorY));
          const w = step > 1 ? Math.max(minW, Math.min(frameSize.width, snapToStep(rawW, step))) : rawW;
          const h = step > 1 ? Math.max(minH, Math.min(frameSize.height, snapToStep(rawH, step))) : rawH;
          const rawX = pt.x >= action.anchorX ? action.anchorX : action.anchorX - w;
          const rawY = pt.y >= action.anchorY ? action.anchorY : action.anchorY - h;
          setDraftCrop(clampCropRegion({ x: rawX, y: rawY, width: w, height: h }, frameSize.width, frameSize.height, minW, minH));
          return;
        }

        const dirX = pt.x >= action.anchorX ? 1 : -1;
        const dirY = pt.y >= action.anchorY ? 1 : -1;
        const availW = dirX > 0 ? frameSize.width - action.anchorX : action.anchorX;
        const availH = dirY > 0 ? frameSize.height - action.anchorY : action.anchorY;
        const dragW = Math.abs(pt.x - action.anchorX);
        const dragH = Math.abs(pt.y - action.anchorY);
        const R = activeAspectRatio;

        let nextW: number;
        let nextH: number;
        const div5 =
          step > 1
            ? snapLockedDimensionsDiv5(
                dragW,
                dragH,
                minW,
                minH,
                Math.min(aspectBounds.maxW, availW),
                Math.min(aspectBounds.maxH, availH),
                activeAspectPair
              )
            : null;
        if (div5) {
          nextW = div5.width;
          nextH = div5.height;
        } else if (R >= 1) {
          const maxWFromAnchor = Math.max(minW, Math.min(aspectBounds.maxW, availW, Math.floor(availH * R)));
          const candW = Math.max(dragW, dragH * R);
          nextW = Math.max(minW, Math.min(maxWFromAnchor, Math.round(candW)));
          nextH = Math.max(minH, Math.min(aspectBounds.maxH, Math.round(nextW / R)));
        } else {
          const maxHFromAnchor = Math.max(minH, Math.min(aspectBounds.maxH, availH, Math.floor(availW / R)));
          const candH = Math.max(dragH, dragW / R);
          nextH = Math.max(minH, Math.min(maxHFromAnchor, Math.round(candH)));
          nextW = Math.max(minW, Math.min(aspectBounds.maxW, Math.round(nextH * R)));
        }

        const rawX = dirX > 0 ? action.anchorX : action.anchorX - nextW;
        const rawY = dirY > 0 ? action.anchorY : action.anchorY - nextH;
        const clampedX = Math.max(0, Math.min(frameSize.width - nextW, Math.round(rawX)));
        const clampedY = Math.max(0, Math.min(frameSize.height - nextH, Math.round(rawY)));
        setDraftCrop({ x: clampedX, y: clampedY, width: nextW, height: nextH });
        return;
      }

      if (action.type === 'move') {
        const dx = pt.x - action.startPxX;
        const dy = pt.y - action.startPxY;
        const maxX = Math.max(0, frameSize.width - action.initial.width);
        const maxY = Math.max(0, frameSize.height - action.initial.height);
        const nextX = snapBoundedValue(action.initial.x + dx, 0, maxX, step);
        const nextY = snapBoundedValue(action.initial.y + dy, 0, maxY, step);
        setDraftCrop(
          clampCropRegion(
            {
              x: nextX,
              y: nextY,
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

        if (!activeAspectRatio || !activeAspectPair) {
          let nextX = orig.x;
          let nextY = orig.y;
          let nextW = orig.width;
          let nextH = orig.height;

          if (action.handle.includes('e')) {
            nextW = snapBoundedValue(pt.x - orig.x, minW, frameSize.width - orig.x, step);
          }
          if (action.handle.includes('w')) {
            nextW = snapBoundedValue(right - pt.x, minW, right, step);
            nextX = right - nextW;
          }
          if (action.handle.includes('s')) {
            nextH = snapBoundedValue(pt.y - orig.y, minH, frameSize.height - orig.y, step);
          }
          if (action.handle.includes('n')) {
            nextH = snapBoundedValue(bottom - pt.y, minH, bottom, step);
            nextY = bottom - nextH;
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
          return;
        }

        const R = activeAspectRatio;
        const hasE = action.handle.includes('e');
        const hasW = action.handle.includes('w');
        const hasS = action.handle.includes('s');
        const hasN = action.handle.includes('n');

        let nextX = orig.x;
        let nextY = orig.y;
        let nextW = orig.width;
        let nextH = orig.height;

        if ((hasE || hasW) && !hasN && !hasS) {
          // Horizontal edge handle: pin opposite vertical edge, scale height around vertical center
          const centerY = orig.y + orig.height / 2;
          const maxHorizW = hasE ? frameSize.width - orig.x : right;
          const maxAllowedW = Math.min(maxHorizW, aspectBounds.maxW);
          const rawW = hasE ? pt.x - orig.x : right - pt.x;
          const div5 =
            step > 1
              ? snapLockedDimensionsDiv5(
                  rawW,
                  0,
                  minW,
                  minH,
                  maxAllowedW,
                  aspectBounds.maxH,
                  activeAspectPair
                )
              : null;
          if (div5) {
            nextW = div5.width;
            nextH = div5.height;
          } else {
            nextW = Math.max(minW, Math.min(maxAllowedW, Math.round(rawW)));
            nextH = Math.max(minH, Math.min(aspectBounds.maxH, Math.round(nextW / R)));
          }
          nextX = hasE ? orig.x : right - nextW;
          nextY = Math.max(0, Math.min(frameSize.height - nextH, Math.round(centerY - nextH / 2)));
        } else if ((hasN || hasS) && !hasE && !hasW) {
          // Vertical edge handle: pin opposite horizontal edge, scale width around horizontal center
          const centerX = orig.x + orig.width / 2;
          const maxVertH = hasS ? frameSize.height - orig.y : bottom;
          const maxAllowedH = Math.min(maxVertH, aspectBounds.maxH);
          const rawH = hasS ? pt.y - orig.y : bottom - pt.y;
          const div5 =
            step > 1
              ? snapLockedDimensionsDiv5(
                  0,
                  rawH,
                  minW,
                  minH,
                  aspectBounds.maxW,
                  maxAllowedH,
                  activeAspectPair
                )
              : null;
          if (div5) {
            nextW = div5.width;
            nextH = div5.height;
          } else {
            nextH = Math.max(minH, Math.min(maxAllowedH, Math.round(rawH)));
            nextW = Math.max(minW, Math.min(aspectBounds.maxW, Math.round(nextH * R)));
          }
          nextY = hasS ? orig.y : bottom - nextH;
          nextX = Math.max(0, Math.min(frameSize.width - nextW, Math.round(centerX - nextW / 2)));
        } else {
          // Corner handle: pin opposite corner completely
          const anchorX = hasE ? orig.x : right;
          const anchorY = hasS ? orig.y : bottom;
          const availW = hasE ? frameSize.width - anchorX : anchorX;
          const availH = hasS ? frameSize.height - anchorY : anchorY;
          const dragW = hasE ? pt.x - anchorX : anchorX - pt.x;
          const dragH = hasS ? pt.y - anchorY : anchorY - pt.y;

          const div5 =
            step > 1
              ? snapLockedDimensionsDiv5(
                  dragW,
                  dragH,
                  minW,
                  minH,
                  Math.min(aspectBounds.maxW, availW),
                  Math.min(aspectBounds.maxH, availH),
                  activeAspectPair
                )
              : null;
          if (div5) {
            nextW = div5.width;
            nextH = div5.height;
          } else if (R >= 1) {
            const maxAllowedW = Math.max(minW, Math.min(aspectBounds.maxW, availW, Math.floor(availH * R)));
            const candW = Math.max(dragW, dragH * R);
            nextW = Math.max(minW, Math.min(maxAllowedW, Math.round(candW)));
            nextH = Math.max(minH, Math.min(availH, aspectBounds.maxH, Math.round(nextW / R)));
          } else {
            const maxAllowedH = Math.max(minH, Math.min(aspectBounds.maxH, availH, Math.floor(availW / R)));
            const candH = Math.max(dragH, dragW / R);
            nextH = Math.max(minH, Math.min(maxAllowedH, Math.round(candH)));
            nextW = Math.max(minW, Math.min(availW, aspectBounds.maxW, Math.round(nextH * R)));
          }

          nextX = hasE ? anchorX : anchorX - nextW;
          nextY = hasS ? anchorY : anchorY - nextH;
        }

        nextX = Math.max(0, Math.min(frameSize.width - nextW, Math.round(nextX)));
        nextY = Math.max(0, Math.min(frameSize.height - nextH, Math.round(nextY)));
        setDraftCrop({ x: nextX, y: nextY, width: nextW, height: nextH });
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
  }, [
    isCropping,
    frameSize,
    aspectBounds,
    activeAspectRatio,
    activeAspectPair,
    baseRenderedBox,
    containerSize,
    clientToFramePoint,
  ]);

  const handleToggleCropMode = () => {
    if (!frameSize) return;
    if (isCropping) {
      setIsCropping(false);
      setDraftCrop(null);
      setAspectPreset('free');
      resetZoomPan();
      cropActionRef.current = null;
      return;
    }
    setAspectPreset('free');
    resetZoomPan();
    setDraftCrop(cropRegion ? { ...cropRegion } : null);
    setIsCropping(true);
  };

  const handleSelectAspectPreset = useCallback(
    (presetId: AspectPresetId) => {
      setAspectPreset(presetId);
      if (!frameSize || !draftCrop) return;
      const nextRatio = resolveAspectPresetOption(presetId)?.ratio ?? null;
      if (!nextRatio) return;
      const nextBounds = getAspectRatioBounds(
        frameSize.width,
        frameSize.height,
        minCropSize.width,
        minCropSize.height,
        nextRatio
      );
      setDraftCrop(
        reshapeCropForAspect(
          draftCrop,
          frameSize.width,
          frameSize.height,
          nextBounds.minW,
          nextBounds.minH,
          nextBounds.maxW,
          nextBounds.maxH,
          nextRatio
        )
      );
    },
    [frameSize, draftCrop, minCropSize]
  );

  const handleApplyCrop = useCallback(() => {
    if (!frameSize || !draftCrop) return;
    const clampedCrop = clampCropRegion(
      draftCrop,
      frameSize.width,
      frameSize.height,
      aspectBounds.minW,
      aspectBounds.minH
    );
    const finalCrop: ScreenCropRegion = {
      x: clampedCrop.x,
      y: clampedCrop.y,
      width: clampedCrop.width,
      height: clampedCrop.height,
      ...(aspectPreset !== 'free' ? { aspectLabel: aspectPreset } : {}),
    };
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
    setAspectPreset('free');
    resetZoomPan();
    cropActionRef.current = null;
  }, [frameSize, draftCrop, aspectBounds, aspectPreset, setCropRegion, resetZoomPan]);

  const handleClearCrop = useCallback(() => {
    setCropRegion(null);
    setDraftCrop(null);
    setIsCropping(false);
    setAspectPreset('free');
    resetZoomPan();
    cropActionRef.current = null;
  }, [setCropRegion, resetZoomPan]);

  // Keyboard shortcuts while cropping
  useEffect(() => {
    if (!isCropping) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsCropping(false);
        setDraftCrop(null);
        setAspectPreset('free');
        resetZoomPan();
      } else if (e.key === 'Enter' && draftCrop) {
        e.preventDefault();
        handleApplyCrop();
      } else if (e.code === 'Space' && zoomPanRef.current.zoom > 1.001) {
        e.preventDefault();
        isSpacePressedRef.current = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        isSpacePressedRef.current = false;
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      isSpacePressedRef.current = false;
    };
  }, [isCropping, draftCrop, handleApplyCrop, resetZoomPan]);

  const tryStartPan = useCallback((e: React.PointerEvent): boolean => {
    if (
      zoomPanRef.current.zoom > 1.001 &&
      (e.button === 1 ||
        e.button === 2 ||
        (e.button === 0 && (isSpacePressedRef.current || e.altKey)))
    ) {
      e.preventDefault();
      cropActionRef.current = {
        type: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        initialPanX: zoomPanRef.current.panX,
        initialPanY: zoomPanRef.current.panY,
      };
      return true;
    }
    return false;
  }, []);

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
          ? 'bg-[#2c2838]/95 backdrop-blur-xl border border-[#ffffff20] rounded-3xl w-[1346px] max-w-[calc(100vw-2rem)] h-[740px] max-h-[calc(100vh-2rem)] shadow-[0_8px_32px_rgba(0,0,0,0.6)] overflow-hidden flex flex-col'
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
            ? isCropping
              ? 'px-5 py-2 cursor-default'
              : 'px-5 py-3.5 cursor-default'
            : 'px-3 py-2 cursor-grab active:cursor-grabbing'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1 mr-3">
          <span className="text-xs font-bold text-accent flex items-center gap-1.5 whitespace-nowrap shrink-0">
            <Monitor size={14} /> Screen Sharing Feed
          </span>
          {isExpanded && frameSize && (
            <>
              <span className="text-[11px] font-mono font-medium text-text-secondary bg-white/5 border border-white/10 px-2 py-0.5 rounded-lg tabular-nums whitespace-nowrap shrink-0">
                {frameSize.width}:{frameSize.height}
              </span>
              <button
                type="button"
                onClick={handleToggleCropMode}
                className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isCropping || cropRegion
                    ? 'border-accent/50 bg-accent/20 text-accent'
                    : 'border-white/10 bg-white/5 text-text-secondary hover:text-text-primary hover:bg-white/10'
                }`}
                title={`Crop shared region sent to model (min ${minCropSize.width}×${minCropSize.height} — hold Shift for 5px steps, mousewheel to zoom)`}
              >
                <CropIcon size={12} />
                <span>
                  {isCropping
                    ? 'Cropping…'
                    : cropRegion
                      ? `Crop (${cropRegion.width}×${cropRegion.height})${cropRegion.aspectLabel ? ` ${cropRegion.aspectLabel}` : ''}`
                      : 'Crop'}
                </span>
              </button>
              {isCropping && (
                <div className="flex items-center gap-1 min-w-0 overflow-x-auto pl-1 py-0.5">
                  {ASPECT_PRESETS.map((preset) => {
                    const isSelected = aspectPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectAspectPreset(preset.id)}
                        aria-pressed={isSelected}
                        title={
                          preset.id === 'free'
                            ? 'Freeform aspect ratio'
                            : `Lock crop aspect ratio to ${preset.label}`
                        }
                        className={`px-1.5 py-1 rounded-lg border flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer shrink-0 min-w-[42px] ${
                          isSelected
                            ? 'border-accent/60 bg-accent/20 text-text-primary shadow-xs'
                            : 'border-transparent bg-transparent text-text-secondary hover:text-text-primary hover:bg-white/5 hover:border-white/10'
                        }`}
                      >
                        <span className="h-3.5 flex items-center justify-center">
                          {renderAspectPresetIcon(preset)}
                        </span>
                        <span className="text-[10px] leading-none font-medium whitespace-nowrap tabular-nums">
                          {preset.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
              {cropRegion && !isCropping && (
                <button
                  type="button"
                  onClick={handleClearCrop}
                  className="px-2 py-0.5 rounded-lg border border-white/10 bg-white/5 hover:bg-white/10 text-[11px] font-medium text-text-secondary hover:text-text-primary flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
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
          style={
            isExpanded &&
            isCropping &&
            frameSize &&
            containerSize.width > 0 &&
            renderedBox.width > 0 &&
            renderedBox.height > 0
              ? {
                  left: `${renderedBox.offsetX}px`,
                  top: `${renderedBox.offsetY}px`,
                  width: `${renderedBox.width}px`,
                  height: `${renderedBox.height}px`,
                }
              : undefined
          }
          className={
            isExpanded &&
            isCropping &&
            frameSize &&
            containerSize.width > 0 &&
            renderedBox.width > 0 &&
            renderedBox.height > 0
              ? 'absolute object-fill pointer-events-none select-none'
              : 'w-full h-full object-contain pointer-events-none select-none'
          }
        />

        {/* Interactive Crop Selection Surface / Active Crop Overlay */}
        {isExpanded && isCropping && (
          <div
            onContextMenu={(e) => {
              if (zoomPan.zoom > 1.001) e.preventDefault();
            }}
            onPointerDown={(e) => {
              if (!frameSize) return;
              if (tryStartPan(e)) return;
              if (e.button !== 0) return;
              const pt = clientToFramePoint(e.clientX, e.clientY);
              if (!pt) return;
              const step = e.shiftKey ? 5 : 1;
              const anchorX = step > 1 ? Math.min(frameSize.width, snapToStep(pt.x, step)) : pt.x;
              const anchorY = step > 1 ? Math.min(frameSize.height, snapToStep(pt.y, step)) : pt.y;
              cropActionRef.current = { type: 'draw', anchorX, anchorY };
              const minW = aspectBounds.minW;
              const minH = aspectBounds.minH;
              setDraftCrop(
                clampCropRegion(
                  { x: anchorX, y: anchorY, width: minW, height: minH },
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
                      {aspectBounds.minW}×{aspectBounds.minH}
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
                  if (tryStartPan(e)) return;
                  if (e.button !== 0) return;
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
                  {aspectPreset !== 'free' ? ` ${aspectPreset}` : ''}
                </div>

                {/* 8 resize handles */}
                {resizeHandles.map((h) => (
                  <div
                    key={h.key}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      if (e.button !== 0) return;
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
                  {aspectPreset !== 'free' ? ` ${aspectPreset}` : ''}
                </span>
              )}
              {zoomPan.zoom > 1.01 && (
                <button
                  type="button"
                  onClick={resetZoomPan}
                  className="px-2 py-0.5 rounded-lg border border-white/15 bg-white/5 hover:bg-white/10 text-[11px] font-mono text-accent transition-colors cursor-pointer tabular-nums whitespace-nowrap"
                  title="Reset zoom to 1×"
                >
                  {zoomPan.zoom.toFixed(1)}×
                </button>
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
                  setAspectPreset('free');
                  resetZoomPan();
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
                {displayedCrop.aspectLabel ? ` ${displayedCrop.aspectLabel}` : ''}
              </div>
            </div>
          </div>
        )}

        <div className="absolute bottom-2 right-2 bg-black/70 backdrop-blur-md px-2 py-0.5 rounded-md text-[10px] text-text-secondary border border-white/10 flex items-center gap-1 z-10">
          <Eye size={10} className="text-accent" />
          {cropRegion
            ? `Agent Feed (${cropRegion.width}×${cropRegion.height})${cropRegion.aspectLabel ? ` ${cropRegion.aspectLabel}` : ''}`
            : 'Agent Feed'}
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
