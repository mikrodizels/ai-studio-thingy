export type SnapbackFxVariant = 'button' | 'phrase';

export interface TriggerSnapbackGlitchFxOptions {
  targetEl: HTMLElement;
  edgeTargetEl?: HTMLElement | null;
  variant?: SnapbackFxVariant;
}

type EdgeSide = 'left' | 'right' | 'top' | 'bottom';

interface PixelBlockSpec {
  origin: 'target' | 'edge';
  nx: number;
  ny: number;
  w: number;
  h: number;
  dx: number;
  dy: number;
  color: string;
  dropout: boolean;
  startT: number;
  endT: number;
  flickerSeed: number;
}

interface ScanSliceSpec {
  origin: 'target' | 'edge';
  ny: number;
  h: number;
  extendLeft: number;
  extendRight: number;
  shiftAmp: number;
  chromaticSplit: number;
  color: string;
  startT: number;
  endT: number;
  seed: number;
}

interface DiscolorBarSpec {
  origin: 'target' | 'edge';
  ny: number;
  nh: number;
  color: string;
  alpha: number;
  startT: number;
  endT: number;
}

interface SparkArcSpec {
  origin: 'target' | 'edge';
  nx: number;
  ny: number;
  angle: number;
  length: number;
  steps: number;
  color: string;
  startT: number;
  endT: number;
  seed: number;
}

interface SparkEmberSpec {
  origin: 'target' | 'edge';
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  startT: number;
  endT: number;
}

interface VaporWispSpec {
  origin: 'target' | 'edge';
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  startT: number;
  endT: number;
  seed: number;
}

interface SnapbackFxProfile {
  mode: 'blip' | 'zap';
  durationMs: number;
  stepMs: number;
  pixelBlocks: PixelBlockSpec[];
  scanSlices: ScanSliceSpec[];
  discolorBars: DiscolorBarSpec[];
  sparkArcs: SparkArcSpec[];
  embers: SparkEmberSpec[];
  vapors: VaporWispSpec[];
  includeGhostEcho: boolean;
  ghostOffsetX: number;
  includeEdgeCrack: boolean;
}

const GLITCH_COLORS = [
  '#ffffff',
  '#38bdf8',
  '#22d3ee',
  '#d4b3ff',
  '#a855f7',
] as const;

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function randInt(min: number, max: number): number {
  return Math.floor(rand(min, max + 1));
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function snap2(v: number): number {
  return Math.round(v / 2) * 2;
}

function buildRandomProfile(hasEdgeTarget: boolean, variant: SnapbackFxVariant): SnapbackFxProfile {
  const mode: 'blip' | 'zap' = Math.random() < 0.56 ? 'zap' : 'blip';
  const durationMs = mode === 'zap' ? randInt(415, 545) : randInt(305, 385);
  const stepMs = mode === 'zap' ? randInt(32, 46) : randInt(28, 42);

  const blockCount = mode === 'zap' ? randInt(11, 17) : randInt(6, 10);
  const pixelBlocks: PixelBlockSpec[] = [];
  for (let i = 0; i < blockCount; i++) {
    const useEdge = hasEdgeTarget && Math.random() < 0.42;
    const isDropout = Math.random() < 0.24;
    const startT = rand(0, mode === 'zap' ? 0.55 : 0.48);
    const span = rand(0.14, 0.36);
    pixelBlocks.push({
      origin: useEdge ? 'edge' : 'target',
      nx: rand(-0.08, 1.08),
      ny: rand(-0.15, 1.15),
      w: snap2(rand(2, mode === 'zap' ? 12 : 8)),
      h: snap2(rand(2, 6)),
      dx: snap2(rand(-10, 10)),
      dy: snap2(rand(-6, 6)),
      color: isDropout ? '#130e1e' : pick(GLITCH_COLORS),
      dropout: isDropout,
      startT,
      endT: Math.min(0.95, startT + span),
      flickerSeed: Math.random() * 100,
    });
  }

  const sliceCount = mode === 'zap' ? randInt(4, 7) : randInt(2, 4);
  const scanSlices: ScanSliceSpec[] = [];
  for (let i = 0; i < sliceCount; i++) {
    const useEdge = hasEdgeTarget && Math.random() < 0.45;
    const startT = rand(0, 0.45);
    const span = rand(0.12, 0.28);
    scanSlices.push({
      origin: useEdge ? 'edge' : 'target',
      ny: rand(0.05, 0.95),
      h: Math.random() < 0.7 ? 2 : 3,
      extendLeft: snap2(rand(4, variant === 'button' ? 20 : 16)),
      extendRight: snap2(rand(4, variant === 'button' ? 20 : 16)),
      shiftAmp: mode === 'zap' ? rand(5, 14) : rand(3, 8),
      chromaticSplit: mode === 'zap' ? rand(3, 6) : rand(2, 4),
      color: pick(['#38bdf8', '#d4b3ff', '#ffffff', '#a855f7']),
      startT,
      endT: Math.min(0.9, startT + span),
      seed: Math.random() * 100,
    });
  }

  const discolorCount = mode === 'zap' ? randInt(2, 3) : randInt(1, 2);
  const discolorBars: DiscolorBarSpec[] = [];
  for (let i = 0; i < discolorCount; i++) {
    const useEdge = hasEdgeTarget && Math.random() < 0.35;
    const startT = rand(0.03, 0.32);
    discolorBars.push({
      origin: useEdge ? 'edge' : 'target',
      ny: rand(0.05, 0.75),
      nh: rand(0.18, 0.42),
      color: pick(['#38bdf8', '#a855f7', '#d4b3ff', '#ffffff']),
      alpha: mode === 'zap' ? rand(0.2, 0.34) : rand(0.14, 0.24),
      startT,
      endT: Math.min(0.65, startT + rand(0.12, 0.22)),
    });
  }

  const sparkArcs: SparkArcSpec[] = [];
  const hasSparks = mode === 'zap' ? Math.random() < 0.85 : Math.random() < 0.55;
  if (hasSparks) {
    const arcCount = mode === 'zap' ? randInt(1, 3) : 1;
    for (let i = 0; i < arcCount; i++) {
      const useEdge = hasEdgeTarget && Math.random() < 0.55;
      const startT = rand(0.02, 0.25);
      sparkArcs.push({
        origin: useEdge ? 'edge' : 'target',
        nx: Math.random() < 0.5 ? rand(-0.04, 0.25) : rand(0.75, 1.04),
        ny: rand(0.05, 0.95),
        angle: rand(0, Math.PI * 2),
        length: mode === 'zap' ? rand(14, 28) : rand(10, 18),
        steps: randInt(3, 5),
        color: pick(['#ffffff', '#38bdf8', '#d4b3ff']),
        startT,
        endT: Math.min(0.62, startT + rand(0.14, 0.26)),
        seed: Math.random() * 100,
      });
    }
  }

  const embers: SparkEmberSpec[] = [];
  if (hasSparks || Math.random() < 0.6) {
    const emberCount = mode === 'zap' ? randInt(4, 8) : randInt(2, 4);
    for (let i = 0; i < emberCount; i++) {
      const useEdge = hasEdgeTarget && Math.random() < 0.5;
      const angle = rand(0, Math.PI * 2);
      const speed = mode === 'zap' ? rand(24, 58) : rand(16, 38);
      const startT = rand(0.02, 0.18);
      embers.push({
        origin: useEdge ? 'edge' : 'target',
        nx: rand(0.05, 0.95),
        ny: rand(0.05, 0.95),
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - rand(4, 14),
        size: Math.random() < 0.65 ? 2 : 3,
        color: pick(['#ffffff', '#38bdf8', '#d4b3ff', '#22d3ee']),
        startT,
        endT: Math.min(0.92, startT + rand(0.28, 0.52)),
      });
    }
  }

  const vapors: VaporWispSpec[] = [];
  if (Math.random() < 0.82) {
    const vaporCount = mode === 'zap' ? randInt(5, 9) : randInt(3, 5);
    for (let i = 0; i < vaporCount; i++) {
      const useEdge = hasEdgeTarget && Math.random() < 0.45;
      const startT = rand(0.16, 0.42);
      vapors.push({
        origin: useEdge ? 'edge' : 'target',
        nx: rand(0.05, 0.95),
        ny: rand(0.1, 0.9),
        vx: rand(-14, 14),
        vy: rand(-26, -8),
        size: snap2(rand(4, 10)),
        color: Math.random() < 0.5 ? '#d4b3ff' : '#38bdf8',
        alpha: rand(0.14, 0.26),
        startT,
        endT: Math.min(1, startT + rand(0.42, 0.6)),
        seed: Math.random() * 100,
      });
    }
  }

  return {
    mode,
    durationMs,
    stepMs,
    pixelBlocks,
    scanSlices,
    discolorBars,
    sparkArcs,
    embers,
    vapors,
    includeGhostEcho: Math.random() < (mode === 'zap' ? 0.9 : 0.65),
    ghostOffsetX: (Math.random() < 0.5 ? -1 : 1) * snap2(rand(4, 10)),
    includeEdgeCrack: hasEdgeTarget && (mode === 'zap' || Math.random() < 0.7),
  };
}

function getTargetRects(targetEl: HTMLElement): DOMRect[] {
  const clientRects = Array.from(targetEl.getClientRects()).filter(
    (r) => r.width > 1 && r.height > 1
  );
  if (clientRects.length > 0) {
    return clientRects;
  }
  const fallback = targetEl.getBoundingClientRect();
  return fallback.width > 0 && fallback.height > 0 ? [fallback] : [];
}

function getNearestBubbleEdgeRect(
  bubbleRect: DOMRect,
  targetRects: DOMRect[]
): { rect: DOMRect; side: EdgeSide } {
  const primary = targetRects[0] || bubbleRect;
  const cx = primary.left + primary.width / 2;
  const cy = primary.top + primary.height / 2;

  const distances: Array<{ side: EdgeSide; dist: number }> = [
    { side: 'left', dist: Math.abs(cx - bubbleRect.left) },
    { side: 'right', dist: Math.abs(bubbleRect.right - cx) },
    { side: 'top', dist: Math.abs(cy - bubbleRect.top) },
    { side: 'bottom', dist: Math.abs(bubbleRect.bottom - cy) },
  ];
  distances.sort((a, b) => a.dist - b.dist);
  const side = distances[0].side;

  // Build an edge strip centered near the snapped-back phrase on the nearest bubble border
  if (side === 'left' || side === 'right') {
    const stripH = Math.min(bubbleRect.height, Math.max(28, primary.height + 24));
    const clampedTop = Math.max(
      bubbleRect.top + 4,
      Math.min(bubbleRect.bottom - stripH - 4, cy - stripH / 2)
    );
    const x = side === 'left' ? bubbleRect.left - 3 : bubbleRect.right - 3;
    return { side, rect: new DOMRect(x, clampedTop, 6, stripH) };
  }

  const stripW = Math.min(bubbleRect.width, Math.max(44, primary.width + 28));
  const clampedLeft = Math.max(
    bubbleRect.left + 4,
    Math.min(bubbleRect.right - stripW - 4, cx - stripW / 2)
  );
  const y = side === 'top' ? bubbleRect.top - 3 : bubbleRect.bottom - 3;
  return { side, rect: new DOMRect(clampedLeft, y, stripW, 6) };
}

function startDomGlitchAnimations(
  targetEl: HTMLElement,
  edgeTargetEl: HTMLElement | null | undefined,
  profile: SnapbackFxProfile,
  reducedMotion: boolean
): Animation[] {
  const animations: Animation[] = [];
  if (typeof targetEl.animate !== 'function') return animations;

  if (reducedMotion) {
    animations.push(
      targetEl.animate(
        [
          {
            filter: 'drop-shadow(0 0 8px rgba(56, 189, 248, 0.65))',
            opacity: 0.88,
          },
          {
            filter: 'drop-shadow(0 0 10px rgba(212, 179, 255, 0.55))',
            opacity: 1,
          },
          {
            filter: 'none',
            opacity: 1,
          },
        ],
        { duration: 200, easing: 'ease-out', fill: 'none' }
      )
    );
    return animations;
  }

  const computedDisplay = window.getComputedStyle(targetEl).display;
  const canTransform = computedDisplay !== 'inline';
  const frameCount = profile.mode === 'zap' ? 9 : 6;
  const keyframes: Keyframe[] = [];

  for (let i = 0; i < frameCount; i++) {
    const progress = i / (frameCount - 1);
    if (i === frameCount - 1) {
      keyframes.push({
        offset: 1,
        opacity: 1,
        filter: 'none',
        textShadow: 'none',
        boxShadow: 'none',
        ...(canTransform ? { transform: 'translate(0px, 0px) skewX(0deg) rotate(0deg)' } : {}),
      });
      continue;
    }

    const intensity = i < frameCount * 0.55 ? 1 : 0.45;
    const tx = snap2(rand(-3.5, 3.5) * intensity);
    const ty = snap2(rand(-2, 2) * intensity);
    const skew = (rand(-4.5, 4.5) * intensity).toFixed(1);
    const rot = (rand(-1.4, 1.4) * intensity).toFixed(2);
    const blur = Math.random() < 0.42 ? (rand(0.4, 1.3) * intensity).toFixed(2) : '0';
    const contrast = Math.random() < 0.6 ? rand(1.15, 1.55).toFixed(2) : '1';
    const hue = Math.random() < 0.5 ? `${randInt(-42, 42)}deg` : '0deg';
    const split = Math.round(rand(2, profile.mode === 'zap' ? 5 : 3) * intensity);
    const opacity = Math.random() < 0.25 ? rand(0.62, 0.85) : 1;

    const kf: Keyframe = {
      offset: Number(progress.toFixed(3)),
      opacity,
      filter: `contrast(${contrast}) hue-rotate(${hue}) blur(${blur}px)`,
    };

    if (canTransform) {
      kf.transform = `translate(${tx}px, ${ty}px) skewX(${skew}deg) rotate(${rot}deg)`;
      kf.boxShadow = `${-split}px 0 0 rgba(56, 189, 248, 0.55), ${split}px 0 0 rgba(168, 85, 247, 0.55), 0 0 12px rgba(212, 179, 255, 0.35)`;
    } else {
      kf.textShadow = `${-split}px 0 0 rgba(56, 189, 248, 0.85), ${split}px 0 0 rgba(212, 179, 255, 0.85), 0 0 8px rgba(255, 255, 255, 0.45)`;
    }

    keyframes.push(kf);
  }

  animations.push(
    targetEl.animate(keyframes, {
      duration: profile.durationMs,
      easing: 'steps(1, end)',
      fill: 'none',
    })
  );

  if (edgeTargetEl && profile.includeEdgeCrack && typeof edgeTargetEl.animate === 'function') {
    const edgeShift = profile.mode === 'zap' ? 1.5 : 1;
    animations.push(
      edgeTargetEl.animate(
        [
          {
            offset: 0,
            transform: `translate(${snap2(rand(-edgeShift, edgeShift))}px, 0px)`,
            filter: 'contrast(1.06)',
            boxShadow: '0 0 0 1px rgba(56, 189, 248, 0.45), 0 0 14px rgba(168, 85, 247, 0.28)',
          },
          {
            offset: 0.28,
            transform: `translate(${snap2(rand(-edgeShift, edgeShift))}px, ${snap2(rand(-1, 1))}px)`,
            filter: 'contrast(1.12) hue-rotate(12deg)',
            boxShadow: '0 0 0 1px rgba(212, 179, 255, 0.55), 0 0 10px rgba(56, 189, 248, 0.25)',
          },
          {
            offset: 0.55,
            transform: 'translate(0px, 0px)',
            filter: 'contrast(1.03)',
            boxShadow: '0 0 0 1px rgba(56, 189, 248, 0.2)',
          },
          {
            offset: 1,
            transform: 'translate(0px, 0px)',
            filter: 'none',
            boxShadow: 'none',
          },
        ],
        {
          duration: Math.round(profile.durationMs * 0.72),
          easing: 'steps(1, end)',
          fill: 'none',
        }
      )
    );
  }

  return animations;
}

export function triggerSnapbackGlitchFx({
  targetEl,
  edgeTargetEl = null,
  variant = 'button',
}: TriggerSnapbackGlitchFxOptions): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !targetEl.isConnected) {
    return () => {};
  }

  const reducedMotion = Boolean(
    window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const profile = buildRandomProfile(Boolean(edgeTargetEl), variant);
  const animations = startDomGlitchAnimations(targetEl, edgeTargetEl, profile, reducedMotion);

  if (reducedMotion) {
    return () => {
      animations.forEach((a) => {
        try {
          a.cancel();
        } catch (e) {}
      });
    };
  }

  const canvas = document.createElement('canvas');
  canvas.className = 'fixed inset-0 pointer-events-none z-[9999]';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return () => {
      animations.forEach((a) => {
        try {
          a.cancel();
        } catch (e) {}
      });
    };
  }

  let rafId: number | null = null;
  let cleanedUp = false;
  const startTime = performance.now();

  const cleanup = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    if (rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    animations.forEach((a) => {
      try {
        a.cancel();
      } catch (e) {}
    });
    canvas.remove();
  };

  const syncCanvasSize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const targetW = Math.floor(vw * dpr);
    const targetH = Math.floor(vh * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
  };

  const renderFrame = (now: number) => {
    if (cleanedUp || !targetEl.isConnected) {
      cleanup();
      return;
    }

    const elapsed = now - startTime;
    const t = Math.min(1, elapsed / profile.durationMs);
    if (t >= 1) {
      cleanup();
      return;
    }

    syncCanvasSize();
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    const targetRects = getTargetRects(targetEl);
    if (targetRects.length === 0) {
      rafId = requestAnimationFrame(renderFrame);
      return;
    }

    const edgeInfo =
      edgeTargetEl && edgeTargetEl.isConnected
        ? getNearestBubbleEdgeRect(edgeTargetEl.getBoundingClientRect(), targetRects)
        : null;

    // Quantized digital step counter for crisp pixel glitch jumping
    const stepIndex = Math.floor(elapsed / profile.stepMs);
    const getOriginRect = (origin: 'target' | 'edge', indexSeed: number): DOMRect => {
      if (origin === 'edge' && edgeInfo) return edgeInfo.rect;
      return targetRects[indexSeed % targetRects.length];
    };

    // 1. Momentary Discoloration / Signal Wash Bars
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < profile.discolorBars.length; i++) {
      const bar = profile.discolorBars[i];
      if (t < bar.startT || t > bar.endT) continue;
      if ((stepIndex + i) % 3 === 2) continue;
      const rect = getOriginRect(bar.origin, i);
      const y = snap2(rect.top + bar.ny * rect.height);
      const h = Math.max(2, snap2(bar.nh * rect.height));
      const x = snap2(rect.left - 3);
      const w = snap2(rect.width + 6);
      ctx.globalAlpha = bar.alpha * (1 - (t - bar.startT) / (bar.endT - bar.startT) * 0.4);
      ctx.fillStyle = bar.color;
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore();

    // 2. Ghost Slice Outline Echo (digital tear frame)
    if (profile.includeGhostEcho && t < 0.58 && stepIndex % 2 === 0) {
      const rect = targetRects[stepIndex % targetRects.length];
      const jitterDir = stepIndex % 4 === 0 ? 1 : -1;
      const gx = snap2(rect.left + profile.ghostOffsetX * jitterDir);
      const gy = snap2(rect.top + (stepIndex % 3 === 0 ? -1 : 1));
      ctx.save();
      ctx.globalAlpha = 0.34 * (1 - t);
      ctx.strokeStyle = jitterDir > 0 ? '#38bdf8' : '#d4b3ff';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(gx, gy, snap2(rect.width), snap2(rect.height));
      ctx.restore();
    }

    // 3. Horizontal Scanline Tear Slices with Chromatic Ghosting
    for (let i = 0; i < profile.scanSlices.length; i++) {
      const slice = profile.scanSlices[i];
      if (t < slice.startT || t > slice.endT) continue;
      const stepHash = Math.sin(stepIndex * 12.9898 + slice.seed) * 43758.5453;
      const frac = stepHash - Math.floor(stepHash);
      if (frac < 0.22) continue;

      const rect = getOriginRect(slice.origin, i);
      const shift = snap2((frac - 0.5) * 2 * slice.shiftAmp);
      const y = snap2(rect.top + slice.ny * rect.height);
      const x = snap2(rect.left - slice.extendLeft + shift);
      const w = snap2(rect.width + slice.extendLeft + slice.extendRight);

      ctx.save();
      ctx.globalAlpha = 0.72 * (1 - t * 0.45);
      // Chromatic cyan & violet twin sub-bars
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(x - slice.chromaticSplit, y, w, slice.h);
      ctx.fillStyle = '#a855f7';
      ctx.fillRect(x + slice.chromaticSplit, y, w, slice.h);
      // Crisp bright slice core
      ctx.fillStyle = slice.color;
      ctx.fillRect(x, y, w, Math.max(1, slice.h - 1));
      ctx.restore();
    }

    // 4. Pixel Corruption Blocks (snapped to 2px grid)
    for (let i = 0; i < profile.pixelBlocks.length; i++) {
      const block = profile.pixelBlocks[i];
      if (t < block.startT || t > block.endT) continue;
      const hash = Math.sin(stepIndex * 78.233 + block.flickerSeed) * 43758.5453;
      const frac = hash - Math.floor(hash);
      if (frac < 0.28) continue;

      const rect = getOriginRect(block.origin, i);
      const bx = snap2(rect.left + block.nx * rect.width + block.dx * (frac - 0.3));
      const by = snap2(rect.top + block.ny * rect.height + block.dy * (frac - 0.3));

      ctx.save();
      ctx.globalAlpha = block.dropout ? 0.82 : 0.85 * (1 - (t - block.startT) / (block.endT - block.startT) * 0.35);
      ctx.fillStyle = block.color;
      ctx.fillRect(bx, by, block.w, block.h);

      // Tiny companion sub-pixel for sharper corruption texture
      if (!block.dropout && frac > 0.68) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(bx + block.w, by - 2, 2, 2);
      }
      ctx.restore();
    }

    // 5. Micro-Sparks & Jagged Digital Polylines
    for (let i = 0; i < profile.sparkArcs.length; i++) {
      const arc = profile.sparkArcs[i];
      if (t < arc.startT || t > arc.endT) continue;
      const rect = getOriginRect(arc.origin, i);
      const sx = rect.left + arc.nx * rect.width;
      const sy = rect.top + arc.ny * rect.height;

      ctx.save();
      ctx.globalAlpha = 0.9 * (1 - (t - arc.startT) / (arc.endT - arc.startT));
      ctx.strokeStyle = arc.color;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sx, sy);

      let cx = sx;
      let cy = sy;
      for (let s = 1; s <= arc.steps; s++) {
        const segLen = arc.length / arc.steps;
        const jHash = Math.sin(stepIndex * 19.19 + arc.seed + s * 7.3);
        const perp = (s % 2 === 0 ? 1 : -1) * jHash * 6;
        cx += Math.cos(arc.angle) * segLen - Math.sin(arc.angle) * perp;
        cy += Math.sin(arc.angle) * segLen + Math.cos(arc.angle) * perp;
        ctx.lineTo(snap2(cx), snap2(cy));
      }
      ctx.stroke();
      ctx.restore();
    }

    // 6. Fast Pixel Spark Embers
    for (let i = 0; i < profile.embers.length; i++) {
      const ember = profile.embers[i];
      if (t < ember.startT || t > ember.endT) continue;
      const localT = (t - ember.startT) / (ember.endT - ember.startT);
      const easeOut = 1 - Math.pow(1 - localT, 2);
      const rect = getOriginRect(ember.origin, i);
      const ex = snap2(rect.left + ember.nx * rect.width + ember.vx * easeOut);
      const ey = snap2(rect.top + ember.ny * rect.height + ember.vy * easeOut);

      ctx.save();
      ctx.globalAlpha = 0.95 * (1 - localT);
      ctx.fillStyle = ember.color;
      ctx.fillRect(ex, ey, ember.size, ember.size);
      ctx.restore();
    }

    // 7. Evaporating Static / Ionized Vapor Trail
    for (let i = 0; i < profile.vapors.length; i++) {
      const vapor = profile.vapors[i];
      if (t < vapor.startT || t > vapor.endT) continue;
      const localT = (t - vapor.startT) / (vapor.endT - vapor.startT);
      const rect = getOriginRect(vapor.origin, i);
      const vx = rect.left + vapor.nx * rect.width + vapor.vx * localT;
      const vy = rect.top + vapor.ny * rect.height + vapor.vy * localT;
      const expand = 1 + localT * 0.7;
      const alpha = vapor.alpha * Math.sin(localT * Math.PI);

      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.fillStyle = vapor.color;
      // Stepped pixel-mist square + faint dither neighbor
      const w = snap2(vapor.size * expand);
      ctx.fillRect(snap2(vx - w / 2), snap2(vy - w / 2), w, w);
      ctx.fillRect(snap2(vx + w / 2), snap2(vy - w / 2 - 2), 2, 2);
      ctx.restore();
    }

    rafId = requestAnimationFrame(renderFrame);
  };

  rafId = requestAnimationFrame(renderFrame);
  return cleanup;
}
