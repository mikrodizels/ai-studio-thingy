import { useEffect, useMemo, useRef, useState } from 'react';
import { LeftPanel } from './components/LeftPanel';
import { MiddlePanel } from './components/MiddlePanel';
import { RightPanel } from './components/RightPanel';
import { FloatingScreenPreview } from './components/FloatingScreenPreview';
import { useAppState } from './lib/state';
import { getAllPersonas } from './lib/presets';
import { PersonaPreset, WallpaperEffects } from './lib/types';
import {
  getResolvedWallpaperUrlSync,
  isWallpaperReadySync,
  preloadWallpaper,
  preloadWallpapersIdle,
} from './lib/imageUtils';
import { DEFAULT_WALLPAPER_EFFECTS, normalizeWallpaperEffects } from './lib/presets';
import { resolvePersonaColors } from './lib/colors';
import { WallpaperStage } from './components/WallpaperStage';
import defaultBackgroundUrl from '../default_background.webp';

export default function App() {
  const { template } = useAppState();
  const [personas, setPersonas] = useState<PersonaPreset[]>(() => getAllPersonas());

  useEffect(() => {
    const syncPersonas = () => {
      setPersonas(getAllPersonas());
    };
    window.addEventListener('persona-storage-change', syncPersonas);
    return () => {
      window.removeEventListener('persona-storage-change', syncPersonas);
    };
  }, []);

  const activePersona = personas.find((p) => p.id === template);
  const customWallpaper = activePersona?.wallpaper?.trim() || '';
  const rawActiveWallpaper = customWallpaper || defaultBackgroundUrl;
  const activeWallpaperSrc = getResolvedWallpaperUrlSync(rawActiveWallpaper);

  const activeBubbleColor = resolvePersonaColors(
    activePersona?.colors,
    activePersona?.id
  ).bubbleColor;
  const activeWallpaperEffects = useMemo(
    () =>
      customWallpaper
        ? normalizeWallpaperEffects(activePersona?.wallpaperEffects)
        : DEFAULT_WALLPAPER_EFFECTS,
    [customWallpaper, activePersona?.wallpaperEffects]
  );

  // Keep previous wallpaper visible underneath until the new one finishes decoding, eliminating blank flashes
  const [displayedSrc, setDisplayedSrc] = useState<string>(activeWallpaperSrc);
  const [previousLayer, setPreviousLayer] = useState<{
    src: string;
    effects: WallpaperEffects;
    bubbleColor: string;
  } | null>(null);
  const currentLayerRef = useRef<{
    src: string;
    effects: WallpaperEffects;
    bubbleColor: string;
  }>({
    src: activeWallpaperSrc,
    effects: activeWallpaperEffects,
    bubbleColor: activeBubbleColor,
  });
  const transitionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    currentLayerRef.current = {
      src: displayedSrc,
      effects: activeWallpaperEffects,
      bubbleColor: activeBubbleColor,
    };
  }, [displayedSrc, activeWallpaperEffects, activeBubbleColor]);

  // Preload & decode all persona wallpapers in the background during idle time
  const allWallpaperUrls = useMemo(() => {
    const urls = [defaultBackgroundUrl];
    personas.forEach((p) => {
      const wp = p.wallpaper?.trim();
      if (wp) urls.push(wp);
    });
    return urls;
  }, [personas]);

  useEffect(() => {
    return preloadWallpapersIdle(allWallpaperUrls);
  }, [allWallpaperUrls]);

  useEffect(() => {
    if (activeWallpaperSrc === displayedSrc) return;

    let cancelled = false;
    const commitSwap = (resolvedUrl: string) => {
      if (cancelled) return;
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
      setPreviousLayer(currentLayerRef.current);
      setDisplayedSrc(resolvedUrl);
      transitionTimerRef.current = window.setTimeout(() => {
        setPreviousLayer(null);
        transitionTimerRef.current = null;
      }, 180);
    };

    if (isWallpaperReadySync(rawActiveWallpaper)) {
      commitSwap(activeWallpaperSrc);
    } else {
      void preloadWallpaper(rawActiveWallpaper).then((resolved) => {
        commitSwap(resolved || activeWallpaperSrc);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [rawActiveWallpaper, activeWallpaperSrc, displayedSrc]);

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current !== null) {
        window.clearTimeout(transitionTimerRef.current);
      }
    };
  }, []);

  return (
    <div className="flex h-screen w-screen min-h-screen bg-bg-main p-4 gap-4 text-text-primary font-sans overflow-hidden relative isolate">
      {/* GPU-composited pre-decoded wallpaper layers */}
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 pointer-events-none select-none overflow-hidden"
      >
        {previousLayer && previousLayer.src !== displayedSrc && (
          <WallpaperStage
            src={previousLayer.src}
            effects={previousLayer.effects}
            bubbleColor={previousLayer.bubbleColor}
            decoding="sync"
          />
        )}
        <WallpaperStage
          src={displayedSrc}
          effects={activeWallpaperEffects}
          bubbleColor={activeBubbleColor}
          decoding="sync"
          fetchPriority="high"
        />
      </div>

      <LeftPanel />
      <MiddlePanel />
      <RightPanel />

      <FloatingScreenPreview />
    </div>
  );
}
