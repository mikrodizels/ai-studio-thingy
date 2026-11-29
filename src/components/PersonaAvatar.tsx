import React from 'react';

export function isImageAvatar(avatar?: string): boolean {
  if (!avatar) return false;
  return (
    avatar.startsWith('/assets/') ||
    avatar.startsWith('data:image/') ||
    avatar.startsWith('http://') ||
    avatar.startsWith('https://') ||
    avatar.startsWith('blob:')
  );
}

export function sanitizeAvatarValue(avatar?: string): string {
  const trimmed = (avatar || '').trim();
  if (!trimmed) return '✨';
  if (isImageAvatar(trimmed)) return trimmed;
  return Array.from(trimmed).slice(0, 1).join('') || '✨';
}

interface PersonaAvatarProps {
  avatar?: string;
  alt?: string;
  className?: string;
  imgClassName?: string;
  fallback?: string;
}

export function PersonaAvatar({
  avatar,
  alt = 'Persona avatar',
  className = '',
  imgClassName = '',
  fallback = '✨',
}: PersonaAvatarProps) {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  const trimmedAvatar = (avatar || '').trim();

  if (isImageAvatar(trimmedAvatar) && failedSrc !== trimmedAvatar) {
    return (
      <img
        src={trimmedAvatar}
        alt={alt}
        referrerPolicy="no-referrer"
        draggable={false}
        onError={() => setFailedSrc(trimmedAvatar)}
        className={`w-full h-full object-cover block select-none ${imgClassName}`}
      />
    );
  }

  const displayFallback =
    !trimmedAvatar || isImageAvatar(trimmedAvatar) ? fallback : trimmedAvatar;

  return <span className={className}>{displayFallback}</span>;
}
