import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { X, User, Eye, EyeOff } from 'lucide-react';
import { AvatarUploadField } from './AvatarUploadField';
import { PersonaColorModal } from './PersonaColorModal';
import { isImageAvatar } from './PersonaAvatar';
import { PersonaColorTheme } from '../lib/types';
import { USER_BUBBLE_COLORS, resolveUserColors } from '../lib/colors';

export interface UserInfoModalProps {
  userName?: string;
  userInfo: string;
  userAvatar: string;
  userColors: PersonaColorTheme;
  isAvatarContextEnabled: boolean;
  onClose: () => void;
  onSave: (
    info: string,
    avatar: string,
    colors: PersonaColorTheme,
    isAvatarContextEnabled: boolean
  ) => void;
}

export function UserInfoModal({
  userName,
  userInfo,
  userAvatar,
  userColors,
  isAvatarContextEnabled,
  onClose,
  onSave,
}: UserInfoModalProps) {
  const [info, setInfo] = useState(userInfo);
  const [avatar, setAvatar] = useState(userAvatar);
  const [colors, setColors] = useState<PersonaColorTheme>(() => resolveUserColors(userColors));
  const [avatarContextEnabled, setAvatarContextEnabled] = useState(isAvatarContextEnabled);
  const [isColorModalOpen, setIsColorModalOpen] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [isAvatarExpanded, setIsAvatarExpanded] = useState(false);

  const hasImageAvatar = isImageAvatar(avatar);
  const isVisualContextActive = hasImageAvatar && avatarContextEnabled;

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center z-50 p-4 min-[960px]:pl-[168px]">
      <div className="relative flex flex-col items-center gap-4 w-full max-w-3xl max-h-[calc(100vh-2rem)]">
        {/* Supplemental Left Modal: Avatar, Upload & Avatar Context */}
        <div className="min-[960px]:absolute min-[960px]:right-full min-[960px]:mr-4 min-[960px]:top-0 bg-[#2a2438] border border-[#ffffff18] rounded-3xl p-5 flex flex-col items-center gap-4 shadow-2xl shrink-0">
          <AvatarUploadField
            value={avatar}
            onChange={(nextAvatar) => {
              setAvatarError(null);
              setAvatar(nextAvatar);
            }}
            alt={`${userName || 'User'} avatar`}
            headerMode="upload-label-with-expand"
            isExpanded={isAvatarExpanded}
            onToggleExpand={() => setIsAvatarExpanded((prev) => !prev)}
            onInvalidFile={(msg) => setAvatarError(msg)}
          />

          <div
            className={
              isAvatarExpanded
                ? 'w-full flex flex-wrap items-center justify-between gap-2'
                : 'flex flex-col items-center'
            }
          >
            <div className={isAvatarExpanded ? 'flex items-center' : 'h-4 flex items-center mb-1.5'}>
              <span className="text-xs font-semibold text-text-secondary leading-4 whitespace-nowrap">
                Avatar Context
              </span>
            </div>
            <button
              type="button"
              disabled={!hasImageAvatar}
              onClick={() => setAvatarContextEnabled((prev) => !prev)}
              className={`w-24 h-8 px-2 rounded-xl text-xs font-semibold flex items-center justify-center gap-1.5 transition-all border whitespace-nowrap shrink-0 ${
                !hasImageAvatar
                  ? 'border-white/10 bg-white/5 text-text-secondary/40 cursor-not-allowed opacity-50'
                  : isVisualContextActive
                    ? 'border-accent/40 bg-accent/20 text-accent shadow-xs cursor-pointer'
                    : 'border-white/10 bg-white/5 text-text-secondary hover:text-text-primary cursor-pointer'
              }`}
              title={
                !hasImageAvatar
                  ? 'Upload a 480 × 480 avatar image first'
                  : isVisualContextActive
                    ? 'User avatar image included in AI context (Click to hide)'
                    : 'User avatar image hidden from AI context (Click to include)'
              }
            >
              {isVisualContextActive ? (
                <Eye size={13} className="shrink-0" />
              ) : (
                <EyeOff size={13} className="shrink-0" />
              )}
              <span className="leading-none">{isVisualContextActive ? 'On' : 'Off'}</span>
            </button>
          </div>

          {avatarError && (
            <p className="text-xs text-red-400 max-w-[120px] text-center">{avatarError}</p>
          )}
        </div>

        {/* Main Modal */}
        <div className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-full h-[740px] max-h-[calc(100vh-2rem)] flex flex-col shadow-2xl overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-[#ffffff10] bg-[#231e30] shrink-0">
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
                <User className="text-accent shrink-0" size={20} />
                <span>Your Information</span>
              </h2>
              <p className="text-xs text-text-secondary mt-0.5">
                Share personal details, avatar, theme colors, and background context for the conversation
              </p>
            </div>
            <div className="flex items-center gap-4 shrink-0">
              <div className="flex flex-col items-start">
                <div className="h-4 flex items-center mb-1">
                  <span className="text-xs font-semibold text-text-secondary leading-4 whitespace-nowrap">
                    Theme Colors
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsColorModalOpen(true)}
                  className="w-24 h-8 rounded-xl border border-border hover:border-accent/60 overflow-hidden grid grid-cols-3 p-0 transition-colors shrink-0 cursor-pointer"
                  title="Customize your theme colors"
                  aria-label="Customize your theme colors"
                >
                  <span className="h-full block" style={{ backgroundColor: colors.nameColor }} />
                  <span className="h-full block" style={{ backgroundColor: colors.textColor }} />
                  <span className="h-full block" style={{ backgroundColor: colors.bubbleColor }} />
                </button>
              </div>
              <button
                onClick={onClose}
                className="p-2 text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
                aria-label="Close Your Information"
              >
                <X size={20} />
              </button>
            </div>
          </div>

          <div className="flex-1 min-h-0 p-6 bg-[#251f33] flex flex-col">
            <textarea
              value={info}
              onChange={e => setInfo(e.target.value)}
              className="block flex-1 w-full min-h-0 bg-bg-input border border-border rounded-xl p-3 text-xs text-text-primary leading-relaxed focus:outline-none focus:border-accent resize-none transition-colors font-sans"
              placeholder="Enter your information and background here..."
            />
          </div>

          <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-[#ffffff10] bg-[#231e30] shrink-0">
            <button
              onClick={onClose}
              className="h-8 px-4 inline-flex items-center justify-center rounded-xl border border-white/10 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              onClick={() => onSave(info, avatar, colors, avatarContextEnabled)}
              className="h-8 px-5 inline-flex items-center justify-center rounded-xl text-xs font-semibold text-[#1e1a29] bg-accent hover:bg-accent/90 transition-colors cursor-pointer shadow-sm"
            >
              Save
            </button>
          </div>
        </div>
      </div>

      {isColorModalOpen &&
        createPortal(
          <PersonaColorModal
            mode="user"
            personaName={userName || 'You'}
            personaAvatar={avatar}
            personaTagline="Live preview of your name, reply text, and chat bubble theme."
            colors={colors}
            defaultColors={USER_BUBBLE_COLORS}
            onChange={setColors}
            onClose={() => setIsColorModalOpen(false)}
          />,
          document.body
        )}
    </div>
  );
}

