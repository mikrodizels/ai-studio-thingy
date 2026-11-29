/**
 * Shared client-side WebP encoding, wallpaper pre-decode cache, and effect styling utilities.
 */
import type { CSSProperties } from 'react';
import type { WallpaperEffects } from './types';
import { hexToRgba } from './colors';
import { normalizeWallpaperEffects } from './presets';

export async function encodeCanvasToWebpDataUrl(
  canvas: HTMLCanvasElement,
  quality: number,
  fallbackMime: 'image/png' | 'image/jpeg' = 'image/jpeg'
): Promise<string> {
  const blobToDataUrl = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === 'string') {
          resolve(reader.result);
        } else {
          reject(new Error('Failed to read encoded image blob'));
        }
      };
      reader.onerror = () => reject(reader.error || new Error('FileReader failed'));
      reader.readAsDataURL(blob);
    });

  if (typeof canvas.toBlob === 'function') {
    const webpBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), 'image/webp', quality)
    );
    if (webpBlob && webpBlob.type === 'image/webp') {
      return blobToDataUrl(webpBlob);
    }
    const fallbackBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((blob) => resolve(blob), fallbackMime, quality)
    );
    if (fallbackBlob) {
      return blobToDataUrl(fallbackBlob);
    }
  }

  let dataUrl = canvas.toDataURL('image/webp', quality);
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = canvas.toDataURL(fallbackMime, quality);
  }
  return dataUrl;
}

interface CachedWallpaperEntry {
  resolvedUrl: string;
  img: HTMLImageElement;
  promise: Promise<string>;
  ready: boolean;
}

const wallpaperCache = new Map<string, CachedWallpaperEntry>();

function dataUrlToBlobUrl(dataUrl: string): string {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return dataUrl;
    const header = dataUrl.slice(0, commaIdx);
    const body = dataUrl.slice(commaIdx + 1);
    const mimeMatch = header.match(/^data:([^;]+)/i);
    const mime = mimeMatch ? mimeMatch[1] : 'image/webp';
    const isBase64 = /;base64$/i.test(header);

    if (!isBase64) {
      const blob = new Blob([decodeURIComponent(body)], { type: mime });
      return URL.createObjectURL(blob);
    }

    const binary = atob(body);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  } catch {
    return dataUrl;
  }
}

export function getResolvedWallpaperUrlSync(rawUrl: string): string {
  const existing = wallpaperCache.get(rawUrl);
  if (existing) {
    return existing.resolvedUrl;
  }
  if (rawUrl.startsWith('data:image/')) {
    // Lazily warm cache so DOM uses short blob: URL instead of huge base64 strings
    preloadWallpaper(rawUrl);
    return wallpaperCache.get(rawUrl)?.resolvedUrl ?? rawUrl;
  }
  return rawUrl;
}

export function isWallpaperReadySync(rawUrl: string): boolean {
  return Boolean(wallpaperCache.get(rawUrl)?.ready);
}

export function preloadWallpaper(rawUrl: string): Promise<string> {
  const normalized = rawUrl.trim();
  if (!normalized) return Promise.resolve('');

  const existing = wallpaperCache.get(normalized);
  if (existing) return existing.promise;

  const resolvedUrl = normalized.startsWith('data:image/')
    ? dataUrlToBlobUrl(normalized)
    : normalized;

  const img = new Image();
  img.decoding = 'async';

  const entry: CachedWallpaperEntry = {
    resolvedUrl,
    img,
    ready: false,
    promise: Promise.resolve(resolvedUrl),
  };

  entry.promise = new Promise<string>((resolve) => {
    const markReady = () => {
      entry.ready = true;
      resolve(resolvedUrl);
    };

    img.onload = () => {
      if (typeof img.decode === 'function') {
        img.decode().then(markReady).catch(markReady);
      } else {
        markReady();
      }
    };
    img.onerror = () => {
      markReady();
    };
    img.src = resolvedUrl;

    if (img.complete && img.naturalWidth > 0) {
      if (typeof img.decode === 'function') {
        img.decode().then(markReady).catch(markReady);
      } else {
        markReady();
      }
    }
  });

  wallpaperCache.set(normalized, entry);
  return entry.promise;
}

export function preloadWallpapersIdle(urls: string[]): () => void {
  const uniqueUrls = Array.from(new Set(urls.map((u) => u.trim()).filter(Boolean)));
  const uncached = uniqueUrls.filter((url) => !wallpaperCache.has(url));
  if (uncached.length === 0) return () => {};

  let cancelled = false;
  let timerId: number | null = null;
  let idleId: number | null = null;

  const run = () => {
    if (cancelled) return;
    uncached.forEach((url) => {
      void preloadWallpaper(url);
    });
  };

  const win = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };

  if (typeof win.requestIdleCallback === 'function') {
    idleId = win.requestIdleCallback(run, { timeout: 1200 });
  } else {
    timerId = window.setTimeout(run, 150);
  }

  return () => {
    cancelled = true;
    if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
      win.cancelIdleCallback(idleId);
    }
    if (timerId !== null) {
      window.clearTimeout(timerId);
    }
  };
}

export interface WallpaperEffectStyles {
  imageStyle: CSSProperties;
  colorOverlayStyle: CSSProperties | null;
  tintOverlayStyle: CSSProperties | null;
  vignetteOverlayStyle: CSSProperties | null;
}

export function getWallpaperEffectStyles(
  effects: WallpaperEffects | undefined,
  bubbleColor: string,
  blurScale = 1
): WallpaperEffectStyles {
  const normalized = normalizeWallpaperEffects(effects);
  const blurRatio = normalized.blur / 100;
  const maxBlurPx = 24 * blurScale;
  const blurPx = Number((blurRatio * maxBlurPx).toFixed(2));
  const scale = blurRatio > 0 ? Number((1 + blurRatio * 0.06).toFixed(4)) : 1;

  const tintAlpha = Number(((normalized.tint / 100) * 0.85).toFixed(3));
  const colorAlpha = Number(((normalized.color / 100) * 0.72).toFixed(3));

  const vignetteRatio = normalized.vignette / 100;
  const vignetteEdgeAlpha = Number((vignetteRatio * 0.92).toFixed(3));
  const vignetteMidAlpha = Number((vignetteRatio * 0.42).toFixed(3));
  const vignetteInnerStop = Math.round(52 - vignetteRatio * 22);

  return {
    imageStyle: {
      filter: blurPx > 0 ? `blur(${blurPx}px)` : undefined,
      transform: scale !== 1 ? `scale(${scale})` : undefined,
      willChange: blurPx > 0 ? 'transform, filter' : undefined,
    },
    colorOverlayStyle:
      colorAlpha > 0
        ? { backgroundColor: hexToRgba(bubbleColor, colorAlpha) }
        : null,
    tintOverlayStyle:
      tintAlpha > 0
        ? { backgroundColor: `rgba(8, 6, 14, ${tintAlpha})` }
        : null,
    vignetteOverlayStyle:
      vignetteRatio > 0
        ? {
            background: `radial-gradient(ellipse at center, rgba(6, 4, 10, 0) ${vignetteInnerStop}%, rgba(6, 4, 10, ${vignetteMidAlpha}) 78%, rgba(4, 3, 8, ${vignetteEdgeAlpha}) 100%)`,
          }
        : null,
  };
}

export interface InlineImagePayload {
  mimeType: 'image/jpeg';
  data: string;
}

const AVATAR_CONTEXT_SIZE = 480;
const avatarInlineCache = new Map<string, InlineImagePayload>();
const avatarInlinePending = new Map<string, Promise<InlineImagePayload | null>>();

function isSupportedImageUrl(value?: string): value is string {
  if (!value) return false;
  const trimmed = value.trim();
  return (
    trimmed.startsWith('/assets/') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('blob:')
  );
}

export async function loadAvatarInlineData(
  avatar?: string
): Promise<InlineImagePayload | null> {
  if (typeof window === 'undefined' || !isSupportedImageUrl(avatar)) {
    return null;
  }

  const key = avatar.trim();
  const cached = avatarInlineCache.get(key);
  if (cached) {
    return cached;
  }

  const pending = avatarInlinePending.get(key);
  if (pending) {
    return pending;
  }

  const task = (async (): Promise<InlineImagePayload | null> => {
    let objectUrlToRevoke: string | null = null;
    try {
      let imageSrc = key;

      // Fetch non-data/non-blob URLs safely so missing files or 404 HTML fail cleanly
      if (!key.startsWith('data:') && !key.startsWith('blob:')) {
        const res = await fetch(key);
        if (!res.ok) return null;
        const blob = await res.blob();
        if (!blob.type.startsWith('image/')) return null;
        objectUrlToRevoke = URL.createObjectURL(blob);
        imageSrc = objectUrlToRevoke;
      }

      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Failed to decode avatar image'));
        el.src = imageSrc;
      });

      const canvas = document.createElement('canvas');
      canvas.width = AVATAR_CONTEXT_SIZE;
      canvas.height = AVATAR_CONTEXT_SIZE;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.fillStyle = '#1e1a29';
      ctx.fillRect(0, 0, AVATAR_CONTEXT_SIZE, AVATAR_CONTEXT_SIZE);
      ctx.drawImage(img, 0, 0, AVATAR_CONTEXT_SIZE, AVATAR_CONTEXT_SIZE);

      const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      const commaIdx = dataUrl.indexOf(',');
      if (commaIdx === -1) return null;

      const base64Data = dataUrl.slice(commaIdx + 1);
      if (!base64Data) return null;

      const payload: InlineImagePayload = {
        mimeType: 'image/jpeg',
        data: base64Data,
      };
      avatarInlineCache.set(key, payload);
      return payload;
    } catch {
      return null;
    } finally {
      if (objectUrlToRevoke) {
        URL.revokeObjectURL(objectUrlToRevoke);
      }
      avatarInlinePending.delete(key);
    }
  })();

  avatarInlinePending.set(key, task);
  return task;
}

export interface AvatarContextBundle {
  personaImage: InlineImagePayload | null;
  userImage: InlineImagePayload | null;
  liveParts: Array<{ text?: string; inlineData?: InlineImagePayload }>;
  systemAwarenessNote: string;
}

export async function resolveActiveAvatarContextParts(params: {
  personaName: string;
  personaAvatar?: string;
  isPersonaAvatarContextEnabled: boolean;
  userName: string;
  userAvatar?: string;
  isUserAvatarContextEnabled: boolean;
}): Promise<AvatarContextBundle> {
  const [personaImage, userImage] = await Promise.all([
    params.isPersonaAvatarContextEnabled
      ? loadAvatarInlineData(params.personaAvatar)
      : Promise.resolve(null),
    params.isUserAvatarContextEnabled
      ? loadAvatarInlineData(params.userAvatar)
      : Promise.resolve(null),
  ]);

  const liveParts: Array<{ text?: string; inlineData?: InlineImagePayload }> = [];
  const safePersonaName = (params.personaName || 'Assistant').trim() || 'Assistant';
  const safeUserName = (params.userName || 'User').trim() || 'User';

  if (personaImage) {
    liveParts.push({
      text: `[Visual Reference — Your Appearance (${safePersonaName})]: Below is the 480x480 portrait showing how YOU (${safePersonaName}) look. Internalize your facial expression, hair, clothing, styling, and overall vibe from this image so your personality, attitude, and self-descriptions naturally match how you look—without mentioning image files or system notes.`,
    });
    liveParts.push({ inlineData: personaImage });
  }

  if (userImage) {
    liveParts.push({
      text: `[Visual Reference — User Appearance (${safeUserName})]: Below is the 480x480 portrait showing how ${safeUserName} looks. Notice his appearance, facial features, expression, and style in this image and naturally factor that into how you perceive, react to, and interact with him—without mentioning image files or system notes.`,
    });
    liveParts.push({ inlineData: userImage });
  }

  let systemAwarenessNote = '';
  if (personaImage && userImage) {
    systemAwarenessNote = `\n\n=== VISUAL APPEARANCE CONTEXT ===\nReference portraits for both you (${safePersonaName}) and ${safeUserName} are attached in the session context. Let your own visual look shape your persona and attitude, and respond naturally to how ${safeUserName} looks.\n=================================`;
  } else if (personaImage) {
    systemAwarenessNote = `\n\n=== VISUAL APPEARANCE CONTEXT ===\nA reference portrait for how you (${safePersonaName}) look is attached in the session context. Let your visual look, expression, and aesthetic naturally shape your personality and attitude.\n=================================`;
  } else if (userImage) {
    systemAwarenessNote = `\n\n=== VISUAL APPEARANCE CONTEXT ===\nA reference portrait for how ${safeUserName} looks is attached in the session context. Factor his visual appearance naturally into how you perceive and interact with him.\n=================================`;
  }

  return {
    personaImage,
    userImage,
    liveParts,
    systemAwarenessNote,
  };
}

