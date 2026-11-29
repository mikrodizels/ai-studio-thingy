import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Maximize2, Minimize2, User, X } from 'lucide-react';
import { AvatarCropModal } from './AvatarCropModal';
import { PersonaAvatar, isImageAvatar } from './PersonaAvatar';

export interface AvatarUploadFieldProps {
  value: string;
  onChange: (nextAvatar: string) => void;
  alt: string;
  label?: string;
  resetKey?: string;
  headerMode?: 'edit-link' | 'label-and-upload' | 'upload-label-with-expand';
  isExpanded?: boolean;
  onToggleExpand?: () => void;
  onInvalidFile?: (message: string) => void;
}

export function AvatarUploadField({
  value,
  onChange,
  alt,
  label = 'Avatar',
  resetKey,
  headerMode = 'label-and-upload',
  isExpanded = false,
  onToggleExpand,
  onInvalidFile,
}: AvatarUploadFieldProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [pendingCropSrc, setPendingCropSrc] = useState<string | null>(null);
  const [isPreviewExpanded, setIsPreviewExpanded] = useState(false);

  useEffect(() => {
    setIsPreviewExpanded(false);
    setPendingCropSrc(null);
  }, [resetKey]);

  useEffect(() => {
    if (!isImageAvatar(value)) {
      setIsPreviewExpanded(false);
    }
  }, [value]);

  useEffect(() => {
    return () => {
      if (pendingCropSrc?.startsWith('blob:')) {
        URL.revokeObjectURL(pendingCropSrc);
      }
    };
  }, [pendingCropSrc]);

  useEffect(() => {
    if (!isPreviewExpanded) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsPreviewExpanded(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isPreviewExpanded]);

  const openFilePicker = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onInvalidFile?.('Please select a valid image file.');
      return;
    }
    const objectUrl = URL.createObjectURL(file);
    setPendingCropSrc(objectUrl);
  };

  const handleApplyCrop = (croppedDataUrl: string) => {
    onChange(croppedDataUrl);
    setPendingCropSrc(null);
  };

  const handleClearImage = (e: React.MouseEvent) => {
    e.stopPropagation();
    setIsPreviewExpanded(false);
    onChange('');
  };

  const hasImage = isImageAvatar(value);
  const containerWidthClass = isExpanded
    ? 'w-[min(480px,calc(100vw-5rem),calc(100vh-12rem))] min-[960px]:w-[max(96px,min(480px,calc(50vw-380px),calc(100vh-9rem)))]'
    : 'w-24';
  const avatarBoxSizeClass = isExpanded
    ? 'w-full aspect-square rounded-3xl'
    : 'w-24 h-24 rounded-2xl';

  return (
    <div className={`${containerWidthClass} shrink-0 flex flex-col`}>
      {headerMode === 'edit-link' ? (
        <div className="h-4 flex items-center mb-1.5">
          <button
            type="button"
            onClick={openFilePicker}
            className="text-xs font-semibold text-accent hover:text-accent/80 hover:underline leading-4 cursor-pointer whitespace-nowrap transition-colors"
            title="Upload custom avatar image (480 × 480)"
          >
            {label}
          </button>
        </div>
      ) : headerMode === 'upload-label-with-expand' ? (
        <div className="h-4 flex items-center justify-between gap-1 mb-1.5">
          <button
            type="button"
            onClick={openFilePicker}
            className="text-xs font-semibold text-accent hover:text-accent/80 hover:underline leading-4 cursor-pointer whitespace-nowrap transition-colors"
            title="Upload custom avatar image (480 × 480)"
          >
            {label}
          </button>
          <button
            type="button"
            onClick={onToggleExpand}
            className="p-0.5 -mr-0.5 text-text-secondary hover:text-text-primary rounded-md hover:bg-white/5 transition-colors cursor-pointer flex items-center justify-center"
            title={isExpanded ? 'Collapse avatar card' : 'Expand avatar card'}
            aria-label={isExpanded ? 'Collapse avatar card' : 'Expand avatar card'}
          >
            {isExpanded ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
          </button>
        </div>
      ) : (
        <div className="h-4 flex items-center justify-between gap-1 mb-1.5">
          <label className="text-xs font-semibold text-text-secondary leading-4 truncate">
            {label}
          </label>
          <button
            type="button"
            onClick={openFilePicker}
            className="text-xs font-semibold text-accent hover:text-accent/80 hover:underline leading-4 cursor-pointer whitespace-nowrap transition-colors"
            title="Upload custom avatar image (480 × 480)"
          >
            (Upload)
          </button>
        </div>
      )}

      {hasImage ? (
        <div
          role={isExpanded ? undefined : 'button'}
          tabIndex={isExpanded ? undefined : 0}
          onClick={isExpanded ? undefined : () => setIsPreviewExpanded(true)}
          onKeyDown={
            isExpanded
              ? undefined
              : (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setIsPreviewExpanded(true);
                  }
                }
          }
          className={`relative ${avatarBoxSizeClass} bg-bg-input border border-border overflow-hidden shrink-0 transition-colors group ${
            isExpanded ? '' : 'hover:border-accent/60 cursor-zoom-in'
          }`}
          title={isExpanded ? `${alt} (480 × 480)` : 'Click to view 480 × 480 avatar'}
          aria-label={isExpanded ? undefined : `View ${alt} at 480 by 480`}
        >
          <PersonaAvatar avatar={value} alt={alt} />
          <button
            type="button"
            onClick={handleClearImage}
            className={`absolute rounded-full bg-black/70 hover:bg-black/90 border border-white/25 text-white flex items-center justify-center cursor-pointer transition-colors shadow-sm ${
              isExpanded ? 'top-3 right-3 w-7 h-7' : 'top-1.5 right-1.5 w-5 h-5'
            }`}
            title="Remove uploaded image"
            aria-label="Remove uploaded avatar image"
          >
            <X size={isExpanded ? 14 : 11} strokeWidth={2.5} />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={openFilePicker}
          className={`${avatarBoxSizeClass} bg-bg-input border border-dashed border-white/20 hover:border-accent/60 hover:bg-white/5 flex items-center justify-center text-text-secondary hover:text-text-primary transition-colors cursor-pointer shrink-0`}
          title="Upload avatar image (480 × 480)"
        >
          <User size={isExpanded ? 56 : 26} className="opacity-70" />
        </button>
      )}

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileSelected}
        className="hidden"
      />

      {pendingCropSrc &&
        createPortal(
          <AvatarCropModal
            imageSrc={pendingCropSrc}
            onCancel={() => setPendingCropSrc(null)}
            onApply={handleApplyCrop}
          />,
          document.body
        )}

      {isPreviewExpanded &&
        hasImage &&
        createPortal(
          <div
            className="fixed inset-0 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 z-[90]"
            onClick={() => setIsPreviewExpanded(false)}
          >
            <div
              className="relative w-[480px] h-[480px] max-w-[88vw] max-h-[85vh] aspect-square rounded-[48px] overflow-hidden border border-white/20 shadow-2xl bg-[#1e1a29]"
              onClick={(e) => e.stopPropagation()}
            >
              <PersonaAvatar avatar={value} alt={alt} />
              <button
                type="button"
                onClick={() => setIsPreviewExpanded(false)}
                className="absolute top-3.5 right-3.5 w-8 h-8 rounded-full bg-black/75 hover:bg-black/95 border border-white/25 text-white flex items-center justify-center cursor-pointer transition-colors shadow-lg"
                title="Collapse back to 96 × 96"
                aria-label="Close 480 by 480 avatar preview"
              >
                <X size={16} strokeWidth={2.5} />
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
