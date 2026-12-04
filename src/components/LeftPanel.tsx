import { useAppState, estimateCalibratedContextUsage } from '../lib/state';
import { Play, Square, RefreshCw, Eye, EyeOff, Monitor, MonitorOff, Mic, MicOff, ShieldBan, BookOpen, ShieldCheck, Check } from 'lucide-react';
import { useLiveAPI } from '../lib/useLiveAPI';
import { useScreenShare } from '../lib/ScreenShareContext';
import React, { useRef, useMemo, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { UserInfoModal } from './UserInfoModal';
import { VoiceCommandsModal } from './VoiceCommandsModal';
import { ReplyBlacklistModal } from './ReplyBlacklistModal';
import { AudioVisualizer } from './AudioVisualizer';
import { SessionManagerModal } from './SessionManagerModal';
import { ContextAndMemoryModal } from './ContextAndMemoryModal';
import { getAllPersonas } from '../lib/presets';
import { isImageAvatar } from './PersonaAvatar';

export function LeftPanel() {
  const {
    userName,
    userInfo,
    userAvatar,
    userColors,
    isUserAvatarContextEnabled,
    setUserName,
    setUserInfo,
    setUserAvatar,
    setUserColors,
    setIsUserAvatarContextEnabled,
    showSystemMessages,
    toggleSystemMessages,
    showAgentThinking,
    toggleAgentThinking,
    clearTurns,
    turns,
    setTurns,
    template,
    systemPrompt,
    maxContextSize,
    isUserInfoEnabled,
    toggleUserInfoEnabled,
    isPersonaAvatarContextEnabled,
    isVoiceCommandsEnabled,
    toggleVoiceCommandsEnabled,
    voiceCommandHardReset,
    setVoiceCommandHardReset,
    replyBlacklist,
    setReplyBlacklist,
    storyMemory,
    stabilityConfig,
    liveTokenMetrics,
  } = useAppState();
  const {
    connected,
    connecting,
    connect,
    disconnect,
    reinforcePersona,
    isReinforcing,
    anchorStatus,
    streamedAudioSeconds,
  } = useLiveAPI();
  const { isScreenSharing, startScreenShare, stopScreenShare } = useScreenShare();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const resetChatButtonRef = useRef<HTMLButtonElement>(null);
  const [personas, setPersonas] = useState(() => getAllPersonas());

  useEffect(() => {
    const syncPersonas = () => setPersonas(getAllPersonas());
    window.addEventListener('persona-storage-change', syncPersonas);
    return () => window.removeEventListener('persona-storage-change', syncPersonas);
  }, []);

  const extraContextImageCount = useMemo(() => {
    const activePersona = personas.find((p) => p.id === template) || personas[0];
    const personaImgCount =
      isPersonaAvatarContextEnabled && isImageAvatar(activePersona?.avatar) ? 1 : 0;
    const userImgCount =
      isUserAvatarContextEnabled && isImageAvatar(userAvatar) ? 1 : 0;
    return personaImgCount + userImgCount;
  }, [personas, template, isPersonaAvatarContextEnabled, isUserAvatarContextEnabled, userAvatar]);

  const isMemoryEnabled = storyMemory.isEnabled !== false;

  const estimatedBreakdown = useMemo(
    () =>
      estimateCalibratedContextUsage({
        systemPrompt,
        userInfo,
        userName,
        isUserInfoEnabled,
        storyMemorySummary: isMemoryEnabled ? storyMemory.summary : '',
        turns,
        verbatimTurnWindow: stabilityConfig.verbatimTurnWindow,
        extraImageCount: extraContextImageCount,
        streamedAudioSeconds: connected ? streamedAudioSeconds : 0,
      }),
    [
      systemPrompt,
      userInfo,
      userName,
      isUserInfoEnabled,
      isMemoryEnabled,
      storyMemory.summary,
      turns,
      stabilityConfig.verbatimTurnWindow,
      extraContextImageCount,
      connected,
      streamedAudioSeconds,
    ]
  );

  const isLiveTelemetryActive = Boolean(
    connected && liveTokenMetrics && liveTokenMetrics.totalTokenCount > 0
  );
  const displayTokens = isLiveTelemetryActive
    ? liveTokenMetrics!.totalTokenCount
    : estimatedBreakdown.totalTokens;

  const contextRatioPct = Math.min(
    100,
    Math.round((displayTokens / Math.max(1, maxContextSize)) * 100)
  );
  const isContextHighDanger = displayTokens >= maxContextSize * 0.88;
  const isContextApproachingThreshold =
    !isContextHighDanger &&
    stabilityConfig.autoRollingRefresh &&
    displayTokens >= stabilityConfig.rollingRefreshThreshold * 0.85;

  const [isUserInfoModalOpen, setIsUserInfoModalOpen] = useState(false);
  const [isVoiceCommandsModalOpen, setIsVoiceCommandsModalOpen] = useState(false);
  const [isReplyBlacklistModalOpen, setIsReplyBlacklistModalOpen] = useState(false);
  const [isSessionManagerOpen, setIsSessionManagerOpen] = useState(false);
  const [isContextMemoryModalOpen, setIsContextMemoryModalOpen] = useState(false);

  useEffect(() => {
    const handleVoiceResetChat = () => {
      resetChatButtonRef.current?.click();
    };
    window.addEventListener('voice-command-reset-chat', handleVoiceResetChat);
    return () => {
      window.removeEventListener('voice-command-reset-chat', handleVoiceResetChat);
    };
  }, []);

  const handleImportLogs = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (e) => {
      const content = e.target?.result as string;
      const exportDataMatch = content.split('=== EXPORT DATA ===\n');
      if (exportDataMatch.length >= 2) {
        try {
          const parsedTurns = JSON.parse(exportDataMatch[1].trim());
          const filteredTurns = parsedTurns
            .filter((t: any) => t.role !== 'system')
            .map((t: any) => ({
              ...t,
              timestamp: new Date(t.timestamp),
              audioData: undefined,
              thinkingText: undefined
            }));
          setTurns(filteredTurns);
        } catch (err) {
          console.error("Failed to parse imported file", err);
        }
      } else {
        alert("Invalid file format. Please select a valid exported chat logs file.");
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) {
        fileInputRef.current.value = '';
    }
  };

  return (
    <div className="w-80 bg-[#322c42]/80 backdrop-blur-xl border border-[#ffffff15] shadow-2xl rounded-3xl p-6 flex flex-col gap-6 shrink-0 overflow-y-auto">
      <div className="flex flex-col gap-1.5">
        <label className="text-xs font-semibold text-text-secondary">You</label>
        <div className="flex flex-col gap-1.5">
          <input 
            type="text" 
            value={userName} 
            onChange={e => setUserName(e.target.value)}
            placeholder="Your name"
            className="w-full bg-[#231c30]/90 border border-border rounded-xl px-3.5 py-2.5 text-sm font-medium text-text-primary focus:outline-none focus:border-accent transition-colors"
          />
          <div className="flex gap-2">
            <button 
              onClick={() => setIsUserInfoModalOpen(true)}
              className={`flex-1 border rounded-xl px-3.5 py-2.5 text-sm font-medium text-left truncate cursor-pointer transition-all ${
                isUserInfoEnabled 
                  ? 'bg-[#231c30]/90 hover:bg-[#2b223b] border-border text-text-primary focus:outline-none focus:border-accent' 
                  : 'bg-bg-input/50 border-border/60 text-text-secondary/60 opacity-60 hover:opacity-85 hover:bg-white/5 focus:outline-none focus:border-accent'
              }`}
              title={`${userInfo.trim() ? 'Your information' : 'No information'} - ${isUserInfoEnabled ? 'Enabled' : 'Disabled'}`}
            >
              {userInfo.trim() ? 'Your information' : 'No information'}
            </button>
            <button
              onClick={toggleUserInfoEnabled}
              className={`w-11 shrink-0 flex items-center justify-center rounded-xl transition-colors border cursor-pointer ${isUserInfoEnabled ? 'border-accent/30 text-accent bg-accent/15 hover:bg-accent/25' : 'border-border text-text-secondary bg-[#231c30]/90 hover:bg-[#2b223b]'}`}
              title={isUserInfoEnabled ? "Backstory included in context (Click to hide)" : "Backstory hidden from context (Click to include)"}
            >
              {isUserInfoEnabled ? <Eye size={17} /> : <EyeOff size={17} />}
            </button>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setIsVoiceCommandsModalOpen(true)}
              className={`flex-1 border rounded-xl px-3.5 py-2.5 text-sm font-medium text-left truncate cursor-pointer transition-all ${
                isVoiceCommandsEnabled
                  ? 'bg-[#231c30]/90 hover:bg-[#2b223b] border-border text-text-primary focus:outline-none focus:border-accent'
                  : 'bg-bg-input/50 border-border/60 text-text-secondary/60 opacity-60 hover:opacity-85 hover:bg-white/5 focus:outline-none focus:border-accent'
              }`}
              title={`Voice Commands - ${isVoiceCommandsEnabled ? 'Enabled' : 'Disabled'}`}
            >
              Voice Commands
            </button>
            <button
              type="button"
              onClick={toggleVoiceCommandsEnabled}
              className={`w-11 shrink-0 flex items-center justify-center rounded-xl transition-colors border cursor-pointer ${
                isVoiceCommandsEnabled
                  ? 'border-accent/30 text-accent bg-accent/15 hover:bg-accent/25'
                  : 'border-border text-text-secondary bg-[#231c30]/90 hover:bg-[#2b223b]'
              }`}
              title={isVoiceCommandsEnabled ? 'Voice commands active (Click to turn off)' : 'Voice commands off (Click to turn on)'}
              aria-label={isVoiceCommandsEnabled ? 'Turn Voice Commands off' : 'Turn Voice Commands on'}
            >
              {isVoiceCommandsEnabled ? <Mic size={17} /> : <MicOff size={17} />}
            </button>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-3.5 mt-auto">
        <button
          type="button"
          onClick={() => setIsReplyBlacklistModalOpen(true)}
          className="w-full bg-[#231c30]/90 hover:bg-[#2b223b] border border-border rounded-xl px-3.5 py-2.5 text-sm font-medium text-text-primary focus:outline-none focus:border-accent transition-colors flex items-center justify-between gap-2 cursor-pointer"
          title="Configure Reply Blacklist phrases and refusal auto-recovery"
        >
          <span className="flex items-center gap-2 min-w-0">
            <ShieldBan size={16} className="text-accent shrink-0" />
            <span className="truncate">Reply Blacklist</span>
          </span>
          <span className="font-mono text-xs tabular-nums text-text-secondary shrink-0">
            {replyBlacklist.phrases.length}
          </span>
        </button>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setIsContextMemoryModalOpen(true)}
            className={`flex-1 border rounded-xl px-3 py-2.5 text-sm font-medium focus:outline-none focus:border-accent transition-all flex items-center justify-between gap-2 cursor-pointer min-w-0 ${
              isMemoryEnabled
                ? 'bg-[#231c30]/90 hover:bg-[#2b223b] border-border text-text-primary'
                : 'bg-bg-input/50 border-border/60 text-text-secondary/60 opacity-60 hover:opacity-85 hover:bg-white/5'
            }`}
            title={
              isMemoryEnabled
                ? 'Open Context and Memory settings'
                : 'Memory is Off — click to open Context and Memory and turn it back On'
            }
          >
            <span className="flex items-center gap-2 min-w-0">
              <BookOpen
                size={15}
                className={isMemoryEnabled ? 'text-accent shrink-0' : 'text-text-secondary/60 shrink-0'}
              />
              <span className="truncate">{isMemoryEnabled ? 'Memory' : 'Memory Off'}</span>
            </span>
            {isMemoryEnabled && (
              <span className="font-mono text-xs tabular-nums text-text-secondary shrink-0">
                {storyMemory.summarizedTurnCount > 0 ? storyMemory.summarizedTurnCount : storyMemory.summary.trim() ? '1' : '0'}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => void reinforcePersona()}
            disabled={!connected || isReinforcing || anchorStatus === 'reinforcing'}
            className={`px-3 shrink-0 rounded-xl border text-xs font-semibold transition-all flex items-center gap-1.5 ${
              !connected
                ? 'border-white/10 bg-white/5 text-text-secondary/50 opacity-50 cursor-not-allowed'
                : anchorStatus === 'anchored'
                  ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-300 cursor-pointer'
                  : anchorStatus === 'queued' || anchorStatus === 'reinforcing' || isReinforcing
                    ? 'border-amber-400/40 bg-amber-500/15 text-amber-200 cursor-wait'
                    : 'border-accent/35 bg-accent/15 hover:bg-accent/25 text-accent cursor-pointer'
            }`}
            title="Silently refresh session, compact aged turns, re-anchor system prompt, and re-pin 480x480 avatars"
          >
            {anchorStatus === 'anchored' ? (
              <>
                <Check size={14} className="shrink-0" />
                <span>Anchored</span>
              </>
            ) : anchorStatus === 'reinforcing' || isReinforcing ? (
              <>
                <RefreshCw size={14} className="animate-spin shrink-0" />
                <span>Anchoring</span>
              </>
            ) : anchorStatus === 'queued' ? (
              <>
                <RefreshCw size={14} className="animate-spin shrink-0" />
                <span>Queued</span>
              </>
            ) : (
              <>
                <ShieldCheck size={14} className="shrink-0" />
                <span>Reinforce</span>
              </>
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setIsContextMemoryModalOpen(true)}
          className="w-full flex flex-col gap-1.5 px-1.5 py-1 rounded-lg hover:bg-white/5 transition-colors select-none cursor-pointer text-left"
          title="Click to open Context and Memory"
        >
          <div className="flex items-center justify-between w-full">
            <span className="text-xs font-semibold text-text-secondary">
              Context Usage
            </span>
            <span
              className={`font-mono tabular-nums text-xs font-semibold tracking-wide ${
                isContextHighDanger
                  ? 'text-red-400'
                  : isContextApproachingThreshold
                    ? 'text-amber-400'
                    : 'text-text-primary'
              }`}
            >
              {displayTokens.toLocaleString()} <span className="text-text-secondary font-normal">/</span> {maxContextSize.toLocaleString()}
            </span>
          </div>
          <div className="w-full h-1 bg-white/10 rounded-full overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                isContextHighDanger
                  ? 'bg-red-500'
                  : isContextApproachingThreshold
                    ? 'bg-amber-500'
                    : 'bg-accent'
              }`}
              style={{ width: `${Math.max(2, contextRatioPct)}%` }}
            />
          </div>
        </button>

        {/* Live Audio Visualizer */}
        <AudioVisualizer />

        <input 
          type="file"
          accept=".txt"
          ref={fileInputRef}
          onChange={handleImportLogs}
          className="hidden"
        />
        <div className="flex justify-between items-center">
          <button
            type="button"
            onClick={toggleSystemMessages}
            aria-label={showSystemMessages ? 'System Messages: On (Click to hide)' : 'System Messages: Off (Click to show)'}
            className={`relative group/tip w-11 h-[42px] shrink-0 flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
              showSystemMessages
                ? 'text-accent bg-accent/15 hover:bg-accent/25'
                : 'text-text-secondary hover:text-text-primary hover:bg-bg-input'
            }`}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.4 0-2.75-.34-3.95-.95L3 21l1.95-5.55A8.5 8.5 0 1 1 21 11.5Z" />
              <path d="M12 11.25v4" />
              <circle cx="12" cy="8" r="0.85" fill="currentColor" stroke="none" />
            </svg>
            <span
              role="tooltip"
              className="pointer-events-none absolute bottom-full left-0 mb-2 px-2.5 py-1 rounded-lg bg-[#161221] border border-white/15 shadow-xl text-[11px] font-medium text-text-primary whitespace-nowrap opacity-0 translate-y-1 group-hover/tip:opacity-100 group-hover/tip:translate-y-0 group-focus-visible/tip:opacity-100 group-focus-visible/tip:translate-y-0 transition-all duration-150 z-50"
            >
              System Messages: {showSystemMessages ? 'On' : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={toggleAgentThinking}
            aria-label={showAgentThinking ? 'Agent Thinking: On (Click to hide)' : 'Agent Thinking: Off (Click to show)'}
            className={`relative group/tip w-11 h-[42px] shrink-0 flex items-center justify-center rounded-xl transition-colors cursor-pointer ${
              showAgentThinking
                ? 'text-accent bg-accent/15 hover:bg-accent/25'
                : 'text-text-secondary hover:text-text-primary hover:bg-bg-input'
            }`}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M8.5 15.5h8.25a3.75 3.75 0 0 0 .5-7.46 5.25 5.25 0 0 0-10.15-1.34 4.6 4.6 0 0 0 1.4 8.8Z" />
              <circle cx="6.25" cy="18.75" r="1.25" />
              <circle cx="3.75" cy="21" r="0.75" />
            </svg>
            <span
              role="tooltip"
              className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1 rounded-lg bg-[#161221] border border-white/15 shadow-xl text-[11px] font-medium text-text-primary whitespace-nowrap opacity-0 translate-y-1 group-hover/tip:opacity-100 group-hover/tip:translate-y-0 group-focus-visible/tip:opacity-100 group-focus-visible/tip:translate-y-0 transition-all duration-150 z-50"
            >
              Agent Thinking: {showAgentThinking ? 'On' : 'Off'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setIsSessionManagerOpen(true)}
            aria-label="Checkpoints & Export"
            className="relative group/tip w-11 h-[42px] shrink-0 flex items-center justify-center rounded-xl text-accent hover:text-white hover:bg-accent/20 transition-colors cursor-pointer"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 7a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v13l-5.5-3.5L5 20V7Z" />
              <path d="M9 2h8a2 2 0 0 1 2 2v12" />
            </svg>
            <span
              role="tooltip"
              className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1 rounded-lg bg-[#161221] border border-white/15 shadow-xl text-[11px] font-medium text-text-primary whitespace-nowrap opacity-0 translate-y-1 group-hover/tip:opacity-100 group-hover/tip:translate-y-0 group-focus-visible/tip:opacity-100 group-focus-visible/tip:translate-y-0 transition-all duration-150 z-50"
            >
              Checkpoints &amp; Export
            </span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            aria-label="Import Chat Logs"
            className="relative group/tip w-11 h-[42px] shrink-0 flex items-center justify-center rounded-xl text-text-secondary hover:text-text-primary hover:bg-bg-input transition-colors cursor-pointer"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 9V4a2 2 0 0 1 2-2h7l5 5v13a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-2" />
              <path d="M14 2v5h5" />
              <path d="M3 13.5h9" />
              <path d="m9.5 11 2.5 2.5-2.5 2.5" />
            </svg>
            <span
              role="tooltip"
              className="pointer-events-none absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1 rounded-lg bg-[#161221] border border-white/15 shadow-xl text-[11px] font-medium text-text-primary whitespace-nowrap opacity-0 translate-y-1 group-hover/tip:opacity-100 group-hover/tip:translate-y-0 group-focus-visible/tip:opacity-100 group-focus-visible/tip:translate-y-0 transition-all duration-150 z-50"
            >
              Import Chat Logs
            </span>
          </button>

          <button
            ref={resetChatButtonRef}
            type="button"
            onClick={clearTurns}
            aria-label="Reset Chat"
            className="relative group/tip w-11 h-[42px] shrink-0 flex items-center justify-center rounded-xl text-text-secondary hover:text-text-primary hover:bg-bg-input transition-colors cursor-pointer"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z" />
              <path d="m9.5 7.5 5 5" />
              <path d="m14.5 7.5-5 5" />
            </svg>
            <span
              role="tooltip"
              className="pointer-events-none absolute bottom-full right-0 mb-2 px-2.5 py-1 rounded-lg bg-[#161221] border border-white/15 shadow-xl text-[11px] font-medium text-text-primary whitespace-nowrap opacity-0 translate-y-1 group-hover/tip:opacity-100 group-hover/tip:translate-y-0 group-focus-visible/tip:opacity-100 group-focus-visible/tip:translate-y-0 transition-all duration-150 z-50"
            >
              Reset Chat
            </span>
          </button>
        </div>
        
        {!isScreenSharing ? (
          <button 
            onClick={startScreenShare} 
            disabled={!connected}
            className={`flex items-center justify-center gap-2 w-full h-12 rounded-xl border text-sm font-semibold transition-all ${
              connected 
                ? 'border-accent/40 bg-accent/20 text-accent hover:bg-accent/30 cursor-pointer shadow-sm' 
                : 'border-white/10 bg-white/5 text-text-secondary opacity-40 cursor-not-allowed'
            }`} 
            title={connected ? "Share Screen" : "Share Screen (Available during live call)"}
          >
            <Monitor size={17} />
            <span>Share Screen</span>
          </button>
        ) : (
          <button 
            onClick={stopScreenShare} 
            disabled={!connected}
            className="flex items-center justify-center gap-2 w-full h-12 rounded-xl border border-red-500/40 bg-red-500/20 text-red-300 hover:bg-red-500/30 text-sm font-semibold transition-all cursor-pointer animate-pulse shadow-sm" 
            title="Stop Share Screen"
          >
            <MonitorOff size={17} />
            <span>Stop Share Screen</span>
          </button>
        )}
        
        <button 
          onClick={connected ? disconnect : connect}
          disabled={connecting}
          className={`flex items-center justify-center gap-2 w-full h-12 rounded-xl border text-sm font-semibold transition-all cursor-pointer ${connected ? 'border-red-400/50 text-red-400 bg-red-400/10 hover:bg-red-400/20' : 'border-border text-text-primary hover:bg-bg-input'}`}
        >
          {connected ? <Square size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
          <span>{connected ? 'Stop Streaming' : connecting ? 'Connecting...' : 'Start Streaming'}</span>
        </button>
      </div>

      {isUserInfoModalOpen && createPortal(
        <UserInfoModal 
          userName={userName}
          userInfo={userInfo} 
          userAvatar={userAvatar}
          userColors={userColors}
          isAvatarContextEnabled={isUserAvatarContextEnabled}
          onClose={() => setIsUserInfoModalOpen(false)} 
          onSave={(newInfo, newAvatar, newColors, nextAvatarContext) => {
            setUserInfo(newInfo);
            setUserAvatar(newAvatar);
            setUserColors(newColors);
            setIsUserAvatarContextEnabled(nextAvatarContext);
            setIsUserInfoModalOpen(false);
          }} 
        />,
        document.body
      )}

      {isVoiceCommandsModalOpen && createPortal(
        <VoiceCommandsModal
          hardResetKeywords={voiceCommandHardReset}
          isEnabled={isVoiceCommandsEnabled}
          onClose={() => setIsVoiceCommandsModalOpen(false)}
          onSave={(keywords) => {
            setVoiceCommandHardReset(keywords);
            setIsVoiceCommandsModalOpen(false);
          }}
        />,
        document.body
      )}

      {isReplyBlacklistModalOpen && createPortal(
        <ReplyBlacklistModal
          config={replyBlacklist}
          onClose={() => setIsReplyBlacklistModalOpen(false)}
          onSave={(nextConfig) => {
            setReplyBlacklist(nextConfig);
            setIsReplyBlacklistModalOpen(false);
          }}
        />,
        document.body
      )}

      {isSessionManagerOpen && createPortal(
        <SessionManagerModal 
          onClose={() => setIsSessionManagerOpen(false)}
        />,
        document.body
      )}

      {isContextMemoryModalOpen && createPortal(
        <ContextAndMemoryModal
          connected={connected}
          displayTokens={displayTokens}
          estimatedBreakdown={estimatedBreakdown}
          onClose={() => setIsContextMemoryModalOpen(false)}
        />,
        document.body
      )}
    </div>
  );
}
