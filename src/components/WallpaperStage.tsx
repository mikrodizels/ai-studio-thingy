import React from 'react';
import { WallpaperEffects } from '../lib/types';
import { getWallpaperEffectStyles } from '../lib/imageUtils';

interface WallpaperStageProps {
  src: string;
  alt?: string;
  effects?: WallpaperEffects;
  bubbleColor: string;
  blurScale?: number;
  decoding?: 'sync' | 'async' | 'auto';
  fetchPriority?: 'high' | 'low' | 'auto';
  className?: string;
}

export function WallpaperStage({
  src,
  alt = '',
  effects,
  bubbleColor,
  blurScale = 1,
  decoding,
  fetchPriority,
  className = 'absolute inset-0 overflow-hidden',
}: WallpaperStageProps) {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  const effectStyles = getWallpaperEffectStyles(effects, bubbleColor, blurScale);
  const showImage = Boolean(src) && failedSrc !== src;

  return (
    <div className={className}>
      {showImage && (
        <img
          src={src}
          alt={alt}
          decoding={decoding}
          fetchPriority={fetchPriority}
          draggable={false}
          onError={() => setFailedSrc(src)}
          style={effectStyles.imageStyle}
          className="w-full h-full object-cover object-center block select-none transform-gpu"
        />
      )}
      {effectStyles.colorOverlayStyle && (
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={effectStyles.colorOverlayStyle}
        />
      )}
      {effectStyles.tintOverlayStyle && (
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={effectStyles.tintOverlayStyle}
        />
      )}
      {effectStyles.vignetteOverlayStyle && (
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={effectStyles.vignetteOverlayStyle}
        />
      )}
    </div>
  );
}
