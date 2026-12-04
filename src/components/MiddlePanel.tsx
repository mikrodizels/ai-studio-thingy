import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { motion, AnimatePresence, MotionConfig } from 'motion/react';
import { useAppState } from '../lib/state';
import { Send, SkipForward, Monitor, Copy, CopyCheck, Trash2, RefreshCw, Edit2, PencilLine, Download, FileCheck2, Brain, Sparkles, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, Play, Square, Timer, GripVertical, User, Rewind, ShieldCheck } from 'lucide-react';
import { useLiveAPI } from '../lib/useLiveAPI';
import { useScreenShare } from '../lib/ScreenShareContext';
import { connectLiveSession } from '../lib/live-client';
import { ConversationTurn, TurnVariant } from '../lib/types';
import { AudioStreamer } from '../lib/audio-streamer';
import { buildThinkingConfig, isModelWithoutThinking, formatThinkingMeta, normalizeLiveModelId, normalizeThinkingLevelForModel } from '../lib/thinking';
import { buildSkipDirective, getAllPersonas, getPersonaName, getVariationDisplayName } from '../lib/presets';
import { PersonaAvatar, isImageAvatar } from './PersonaAvatar';
import { SnapbackPhraseText } from './SnapbackPhraseText';
import { triggerSnapbackGlitchFx } from '../lib/snapbackFx';
import { resolveActiveAvatarContextParts } from '../lib/imageUtils';
import { renderFormattedChatText } from '../lib/format-text';
import { findReplyBlacklistMatch, trimTextBeforeCompletedSentence } from '../lib/replyBlacklist';
import {
  COUNTDOWN_MAX_SEC,
  COUNTDOWN_MIN_SEC,
  getCachedAudioBuffer,
  getCountdownAudioUrl,
  getSharedAudioContext,
  loadAudioBuffer,
  preloadCountdownAudioForVoice,
} from '../lib/audioClips';
import {
  hexToRgba,
  isLightSurface,
  resolvePersonaColors,
} from '../lib/colors';

function reorderTurnsList(
  list: ConversationTurn[],
  draggedId: string,
  targetId: string,
  position: 'before' | 'after'
): ConversationTurn[] | null {
  if (draggedId === targetId) return null;
  const fromIndex = list.findIndex((t) => t.id === draggedId);
  if (fromIndex === -1) return null;

  const next = [...list];
  const [moved] = next.splice(fromIndex, 1);

  const targetIndex = next.findIndex((t) => t.id === targetId);
  if (targetIndex === -1) return null;

  const insertIndex = position === 'before' ? targetIndex : targetIndex + 1;
  if (insertIndex === fromIndex) return null;

  next.splice(insertIndex, 0, moved);
  return next;
}

const BUBBLE_SWIPE_VARIANTS = {
  enter: (dir: number) => ({
    x: dir * 18,
    opacity: 0,
  }),
  center: {
    x: 0,
    opacity: 1,
  },
  exit: (dir: number) => ({
    x: dir * -18,
    opacity: 0,
  }),
};

function SmoothBodyFrame({
  children,
}: {
  children: React.ReactNode;
}) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const prevDomKeyRef = useRef<string | null>(null);
  const prevHeightRef = useRef<number | null>(null);
  const endTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const observerRef = useRef<ResizeObserver | null>(null);

  const stopTransition = useCallback(() => {
    if (endTimerRef.current) {
      clearTimeout(endTimerRef.current);
      endTimerRef.current = null;
    }
    if (observerRef.current) {
      observerRef.current.disconnect();
      observerRef.current = null;
    }
    if (outerRef.current) {
      outerRef.current.style.height = '';
      outerRef.current.style.transition = '';
    }
  }, []);

  useLayoutEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;

    const activeDomKey = inner.firstElementChild?.getAttribute('data-body-state') ?? 'default';

    if (prevDomKeyRef.current === null) {
      prevDomKeyRef.current = activeDomKey;
      prevHeightRef.current = inner.getBoundingClientRect().height;
      return;
    }

    if (prevDomKeyRef.current !== activeDomKey) {
      const startH = prevHeightRef.current ?? outer.getBoundingClientRect().height;
      const targetH = inner.getBoundingClientRect().height;
      prevDomKeyRef.current = activeDomKey;

      stopTransition();

      if (Math.abs(startH - targetH) > 1) {
        outer.style.transition = 'none';
        outer.style.height = `${startH}px`;
        void outer.offsetHeight;
        outer.style.transition = 'height 190ms cubic-bezier(0.22, 1, 0.36, 1)';
        outer.style.height = `${targetH}px`;

        const ro = new ResizeObserver(() => {
          if (!outerRef.current || !innerRef.current || !endTimerRef.current) return;
          outerRef.current.style.height = `${innerRef.current.getBoundingClientRect().height}px`;
        });
        ro.observe(inner);
        observerRef.current = ro;

        endTimerRef.current = setTimeout(() => {
          stopTransition();
          if (innerRef.current) {
            prevHeightRef.current = innerRef.current.getBoundingClientRect().height;
          }
        }, 200);
        return;
      }
    }

    if (!endTimerRef.current) {
      prevHeightRef.current = inner.getBoundingClientRect().height;
    }
  });

  useEffect(() => {
    return () => {
      stopTransition();
    };
  }, [stopTransition]);

  return (
    <div ref={outerRef} className="relative overflow-hidden w-full">
      <div ref={innerRef} className="w-full">
        {children}
      </div>
    </div>
  );
}

export function MiddlePanel() {
  const {
    turns,
    addTurn,
    setTurns,
    updateTurn,
    removeTurn,
    showSystemMessages,
    showAgentThinking,
    template,
    voice,
    userAvatar,
    userColors,
    isInitiativeEnabled,
    isCountdownVoicesEnabled,
    initiativeMode,
    initiativeDelaySeconds,
    initiativeVariations,
    skipContinuationPrompt,
  } = useAppState();
  const {
    connected,
    connecting,
    session,
    isAgentAudioPlaying,
    isAgentMuted,
    agentReplyFinishedAt,
    isUserSpeaking,
    markTurnForSilentRefresh,
    triggerSilentRefresh,
    clearAgentReplyFinished,
  } = useLiveAPI();
  const { isScreenSharing, getLatestClip } = useScreenShare();

  const [personas, setPersonas] = useState(() => getAllPersonas());
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const [editingTurnId, setEditingTurnId] = useState<string | null>(null);
  const [editInput, setEditInput] = useState('');
  const [editingThinkingTurnId, setEditingThinkingTurnId] = useState<string | null>(null);
  const [editThinkingInput, setEditThinkingInput] = useState('');
  const [isPredicting, setIsPredicting] = useState(false);
  const [isSkipping, setIsSkipping] = useState(false);
  const [isRegeneratingTurnId, setIsRegeneratingTurnId] = useState<string | null>(null);
  const [playingTurnId, setPlayingTurnId] = useState<string | null>(null);
  const [copiedActionKey, setCopiedActionKey] = useState<string | null>(null);
  const [downloadedTurnId, setDownloadedTurnId] = useState<string | null>(null);
  const [initiativeCountdownSec, setInitiativeCountdownSec] = useState<number | null>(null);
  const [frozenInitiative, setFrozenInitiative] = useState<{ turnId: string; seconds: number } | null>(null);
  const [draggedTurnId, setDraggedTurnId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{ turnId: string; position: 'before' | 'after' } | null>(null);
  const [collapsedClipTurnIds, setCollapsedClipTurnIds] = useState<Set<string>>(() => new Set());
  const [variantSwipeDirByTurnId, setVariantSwipeDirByTurnId] = useState<Record<string, 1 | -1>>({});
  const hasMountedTurnsRef = useRef(false);
  const knownTurnIdsRef = useRef<Set<string>>(new Set());
  const toggleClipCollapsed = useCallback((turnId: string) => {
    setCollapsedClipTurnIds((prev) => {
      const next = new Set(prev);
      if (next.has(turnId)) {
        next.delete(turnId);
      } else {
        next.add(turnId);
      }
      return next;
    });
  }, []);
  const skipNextAutoScrollRef = useRef(false);
  const dragBlockedByChildRef = useRef(false);
  const playedSnapbackFxIdsRef = useRef<Set<string>>(new Set());
  const playedLoopGuardFxIdsRef = useRef<Set<string>>(new Set());
  const bubbleElementsRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const typingTimerRef = useRef<any>(null);
  const skipTimerRef = useRef<any>(null);
  const copyFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const downloadFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelledInitiativeKeysRef = useRef<Set<string>>(new Set());
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const liveStreamerRef = useRef<AudioStreamer | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const countdownSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const countdownPlayTokenRef = useRef<number>(0);
  const lastSpokenCountdownRef = useRef<{ turnKey: string; sec: number } | null>(null);
  const liveCountdownRef = useRef<{ turnId: string; seconds: number } | null>(null);
  const voiceRef = useRef<string>(voice);
  const isCountdownVoicesEnabledRef = useRef<boolean>(isCountdownVoicesEnabled);
  const isAgentMutedRef = useRef<boolean>(isAgentMuted);

  useEffect(() => {
    voiceRef.current = voice;
  }, [voice]);

  useEffect(() => {
    isCountdownVoicesEnabledRef.current = isCountdownVoicesEnabled;
  }, [isCountdownVoicesEnabled]);

  const stopCountdownAudio = useCallback(() => {
    countdownPlayTokenRef.current++;
    if (countdownSourceRef.current) {
      try {
        countdownSourceRef.current.stop();
        countdownSourceRef.current.disconnect();
      } catch (e) {}
      countdownSourceRef.current = null;
    }
  }, []);

  useEffect(() => {
    isAgentMutedRef.current = isAgentMuted;
    if (isAgentMuted) {
      stopCountdownAudio();
    }
  }, [isAgentMuted, stopCountdownAudio]);

  const replayLoopGuardBubbleFx = useCallback((targetTurnIds: string[], scrollFirst = false) => {
    const cleanups: Array<() => void> = [];
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    let hasScrolled = false;

    targetTurnIds.forEach((turnId, idx) => {
      const bubbleEl = bubbleElementsRef.current.get(turnId);
      if (!bubbleEl) return;
      if (scrollFirst && !hasScrolled) {
        hasScrolled = true;
        bubbleEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      const timer = setTimeout(() => {
        const el = bubbleElementsRef.current.get(turnId);
        if (el) {
          cleanups.push(
            triggerSnapbackGlitchFx({
              targetEl: el,
              variant: 'button',
            })
          );
        }
      }, idx * 55);
      timers.push(timer);
    });

    return () => {
      timers.forEach(clearTimeout);
      cleanups.forEach((fn) => fn());
    };
  }, []);

  useEffect(() => {
    const now = Date.now();
    const freshPurges = turns.filter(
      (t) =>
        t.role === 'system' &&
        t.loopGuardPurge &&
        !playedLoopGuardFxIdsRef.current.has(t.loopGuardPurge.id)
    );
    if (freshPurges.length === 0) return;

    const cleanups: Array<() => void> = [];
    for (const turn of freshPurges) {
      const purge = turn.loopGuardPurge!;
      playedLoopGuardFxIdsRef.current.add(purge.id);
      if (now - purge.triggeredAt <= 4500) {
        cleanups.push(replayLoopGuardBubbleFx(purge.targetTurnIds));
      }
    }
    return () => {
      cleanups.forEach((fn) => fn());
    };
  }, [turns, replayLoopGuardBubbleFx]);

  const playCountdownNumber = useCallback((voiceName: string, sec: number) => {
    if (isAgentMutedRef.current) return;
    if (sec < COUNTDOWN_MIN_SEC || sec > COUNTDOWN_MAX_SEC) return;
    stopCountdownAudio();
    const token = countdownPlayTokenRef.current;
    const url = getCountdownAudioUrl(voiceName, sec);
    const ctx = getSharedAudioContext();

    const startBuffer = (buffer: AudioBuffer) => {
      if (token !== countdownPlayTokenRef.current || isAgentMutedRef.current) return;
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);
      source.onended = () => {
        if (countdownSourceRef.current === source) {
          countdownSourceRef.current = null;
        }
      };
      countdownSourceRef.current = source;
      source.start(0);
    };

    const cached = getCachedAudioBuffer(url);
    if (cached) {
      startBuffer(cached);
      return;
    }

    loadAudioBuffer(url)
      .then((buffer) => {
        startBuffer(buffer);
      })
      .catch(() => {});
  }, [stopCountdownAudio]);

  const latestAgentTurn = [...turns].reverse().find(t => t.role === 'agent');
  const hasCompletedFirstAgentReply = turns.some(t => t.role === 'agent' && t.isFinal !== false);
  const latestNonSystemTurn = [...turns].reverse().find(t => t.role === 'user' || t.role === 'agent');
  const selectedPersona = personas.find(p => p.id === template) || personas[0];
  const selectedAgentAvatar = selectedPersona?.avatar || '✨';

  const getActiveAvatarContext = useCallback((state: ReturnType<typeof useAppState.getState>) => {
    const activePersona = personas.find(p => p.id === state.template);
    const personaName = activePersona?.name || getPersonaName(state.template);
    return resolveActiveAvatarContextParts({
      personaName,
      personaAvatar: activePersona?.avatar,
      isPersonaAvatarContextEnabled: state.isPersonaAvatarContextEnabled,
      userName: state.userName,
      userAvatar: state.userAvatar,
      isUserAvatarContextEnabled: state.isUserAvatarContextEnabled,
    }).then(ctx => ({ ...ctx, personaName }));
  }, [personas]);

  const cancelCurrentInitiative = useCallback((freeze = true) => {
    if (freeze && latestAgentTurn) {
      const liveSec =
        liveCountdownRef.current && liveCountdownRef.current.turnId === latestAgentTurn.id
          ? liveCountdownRef.current.seconds
          : null;
      if (liveSec !== null) {
        setFrozenInitiative({ turnId: latestAgentTurn.id, seconds: liveSec });
      }
    } else if (!freeze) {
      setFrozenInitiative(null);
    }

    if (latestAgentTurn && agentReplyFinishedAt !== null) {
      cancelledInitiativeKeysRef.current.add(`${latestAgentTurn.id}:${agentReplyFinishedAt}`);
    }
    stopCountdownAudio();
    lastSpokenCountdownRef.current = null;
    liveCountdownRef.current = null;
    setInitiativeCountdownSec(null);
    clearAgentReplyFinished();
  }, [latestAgentTurn, agentReplyFinishedAt, clearAgentReplyFinished, stopCountdownAudio]);

  const canReorderMessages = !connected && !connecting && !isRegeneratingTurnId;

  useEffect(() => {
    if (!canReorderMessages) {
      setDraggedTurnId(null);
      setDropTarget(null);
    }
  }, [canReorderMessages]);

  const handleTurnDragStart = useCallback(
    (e: React.DragEvent<HTMLDivElement>, turn: ConversationTurn) => {
      if (
        !canReorderMessages ||
        editingTurnId === turn.id ||
        editingThinkingTurnId === turn.id ||
        dragBlockedByChildRef.current
      ) {
        e.preventDefault();
        return;
      }
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', turn.id);
      setDraggedTurnId(turn.id);
    },
    [canReorderMessages, editingTurnId, editingThinkingTurnId]
  );

  const handleContainerDragOver = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      if (!canReorderMessages || !draggedTurnId || !scrollRef.current) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';

      const rowEls = Array.from(
        scrollRef.current.querySelectorAll('[data-turn-id]')
      ) as HTMLElement[];
      if (rowEls.length === 0) {
        setDropTarget((prev) => (prev ? null : prev));
        return;
      }

      let candidate: { turnId: string; position: 'before' | 'after' } | null = null;
      for (const el of rowEls) {
        const turnId = el.dataset.turnId;
        if (!turnId) continue;
        const rect = el.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        if (e.clientY < midY) {
          candidate = { turnId, position: 'before' };
          break;
        }
      }

      if (!candidate) {
        const lastTurnId = rowEls[rowEls.length - 1]?.dataset.turnId;
        if (lastTurnId) {
          candidate = { turnId: lastTurnId, position: 'after' };
        }
      }

      if (candidate) {
        const latestTurns = useAppState.getState().turns;
        const wouldMove = reorderTurnsList(
          latestTurns,
          draggedTurnId,
          candidate.turnId,
          candidate.position
        );
        if (!wouldMove) {
          candidate = null;
        }
      }

      setDropTarget((prev) => {
        if (!candidate) return prev ? null : prev;
        if (
          prev &&
          prev.turnId === candidate.turnId &&
          prev.position === candidate.position
        ) {
          return prev;
        }
        return candidate;
      });
    },
    [canReorderMessages, draggedTurnId]
  );

  const commitReorderDrop = useCallback(
    (targetTurnId: string, position: 'before' | 'after', fallbackId?: string) => {
      const sourceId = draggedTurnId || fallbackId;
      if (!canReorderMessages || !sourceId) return;
      const latestTurns = useAppState.getState().turns;
      const reordered = reorderTurnsList(latestTurns, sourceId, targetTurnId, position);
      if (reordered) {
        skipNextAutoScrollRef.current = true;
        setTurns(reordered);
      }
      dragBlockedByChildRef.current = false;
      setDraggedTurnId(null);
      setDropTarget(null);
    },
    [canReorderMessages, draggedTurnId, setTurns]
  );

  const handleTurnDragEnd = useCallback(() => {
    dragBlockedByChildRef.current = false;
    setDraggedTurnId(null);
    setDropTarget(null);
  }, []);

  const getTurnDragProps = useCallback(
    (turn: ConversationTurn, isTurnDraggable: boolean) => ({
      draggable: isTurnDraggable,
      onMouseDown: (e: React.MouseEvent<HTMLDivElement>) => {
        const targetEl = e.target as HTMLElement | null;
        dragBlockedByChildRef.current = Boolean(
          targetEl?.closest('button, textarea, input, video, a, [data-no-drag]')
        );
      },
      onMouseUp: () => {
        dragBlockedByChildRef.current = false;
      },
      onDragStart: (e: React.DragEvent<HTMLDivElement>) => handleTurnDragStart(e, turn),
      onDragEnd: handleTurnDragEnd,
    }),
    [handleTurnDragStart, handleTurnDragEnd]
  );

  const renderDropIndicator = (position: 'before' | 'after') => (
    <div
      className={`pointer-events-none absolute ${
        position === 'before' ? '-top-4' : '-bottom-4'
      } left-0 right-0 flex items-center z-30`}
    >
      <div className="w-2 h-2 rounded-full bg-accent shadow-[0_0_8px_rgba(167,139,250,0.95)] shrink-0" />
      <div className="flex-1 h-0.5 bg-accent shadow-[0_0_10px_rgba(167,139,250,0.9)]" />
      <div className="w-2 h-2 rounded-full bg-accent shadow-[0_0_8px_rgba(167,139,250,0.95)] shrink-0" />
    </div>
  );

  useEffect(() => {
    hasMountedTurnsRef.current = true;
    if (turns.length === 0) {
      knownTurnIdsRef.current.clear();
    } else {
      turns.forEach((t) => knownTurnIdsRef.current.add(t.id));
    }
    if (skipNextAutoScrollRef.current) {
      skipNextAutoScrollRef.current = false;
      return;
    }
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [turns]);

  useEffect(() => {
    const handlePersonaChange = () => {
      setPersonas(getAllPersonas());
    };
    window.addEventListener('persona-storage-change', handlePersonaChange);
    return () => {
      window.removeEventListener('persona-storage-change', handlePersonaChange);
    };
  }, []);

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
      const scrollH = textareaRef.current.scrollHeight;
      // Single row at 12px leading-relaxed (~20px) + 16px padding = 36px; cap at 148px.
      const maxHeight = 148;
      textareaRef.current.style.height = `${Math.min(scrollH, maxHeight)}px`;
    }
  }, [input]);

  useEffect(() => {
    return () => {
      if (typingTimerRef.current) {
        clearInterval(typingTimerRef.current);
      }
      if (skipTimerRef.current) {
        clearTimeout(skipTimerRef.current);
      }
      if (copyFeedbackTimerRef.current) {
        clearTimeout(copyFeedbackTimerRef.current);
      }
      if (downloadFeedbackTimerRef.current) {
        clearTimeout(downloadFeedbackTimerRef.current);
      }
      if (activeSourceRef.current) {
        try {
          activeSourceRef.current.stop();
        } catch (e) {}
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
      if (liveStreamerRef.current) {
        liveStreamerRef.current.stop();
      }
      stopCountdownAudio();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [stopCountdownAudio]);

  const handleSend = async () => {
    if (!input.trim()) return;

    cancelCurrentInitiative();

    if (typingTimerRef.current) {
      clearInterval(typingTimerRef.current);
      typingTimerRef.current = null;
    }

    let videoClipUrl: string | undefined = undefined;
    if (isScreenSharing) {
      const clip = await getLatestClip();
      if (clip) videoClipUrl = clip;
    }

    addTurn({ 
      role: 'user', 
      text: input, 
      isFinal: true,
      video: videoClipUrl
    });
    
    if (connected && session) {
      session.sendRealtimeInput({ text: input });
    }
    
    setInput('');
  };

  const handleSkip = useCallback(() => {
    if (!connected || !session || isSkipping || !hasCompletedFirstAgentReply) return;

    cancelCurrentInitiative();
    setIsSkipping(true);
    if (skipTimerRef.current) {
      clearTimeout(skipTimerRef.current);
    }
    skipTimerRef.current = setTimeout(() => {
      setIsSkipping(false);
      skipTimerRef.current = null;
    }, 800);

    // Ensure any open trailing agent turn is finalized so the continuation starts a distinct consecutive bubble
    const currentTurns = useAppState.getState().turns;
    const latestTurn = currentTurns[currentTurns.length - 1];
    if (latestTurn?.role === 'agent' && !latestTurn.isFinal) {
      updateTurn(latestTurn.id, { isFinal: true });
    }

    const recentAgentReplies = currentTurns
      .filter(t => t.role === 'agent' && t.text.trim())
      .slice(-3)
      .map(t => t.text.trim());

    const continuationDirective = buildSkipDirective(
      skipContinuationPrompt,
      recentAgentReplies
    );

    session.sendClientContent({
      turns: [{ role: 'user', parts: [{ text: continuationDirective }] }],
      turnComplete: true
    });
  }, [connected, session, isSkipping, hasCompletedFirstAgentReply, cancelCurrentInitiative, updateTurn, skipContinuationPrompt]);

  const handleSkipRef = useRef(handleSkip);
  useEffect(() => {
    handleSkipRef.current = handleSkip;
  }, [handleSkip]);

  // Preload whispered countdown numbers (5..1) for the active voice whenever Countdown Voices is enabled
  useEffect(() => {
    if (!isInitiativeEnabled || !isCountdownVoicesEnabled || !voice) {
      stopCountdownAudio();
      return;
    }
    preloadCountdownAudioForVoice(voice);
  }, [isInitiativeEnabled, isCountdownVoicesEnabled, voice, stopCountdownAudio]);

  // Remove frozen countdown once the agent starts generating the next response or a newer agent turn becomes latest
  useEffect(() => {
    if (!frozenInitiative) return;
    if (
      !latestAgentTurn ||
      latestAgentTurn.id !== frozenInitiative.turnId ||
      isAgentAudioPlaying ||
      isRegeneratingTurnId === frozenInitiative.turnId
    ) {
      setFrozenInitiative(null);
    }
  }, [frozenInitiative, latestAgentTurn, isAgentAudioPlaying, isRegeneratingTurnId]);

  // Freeze/stop active countdown if Initiative is toggled off while ticking
  useEffect(() => {
    if (!isInitiativeEnabled && agentReplyFinishedAt !== null) {
      cancelCurrentInitiative(true);
    }
  }, [isInitiativeEnabled, agentReplyFinishedAt, cancelCurrentInitiative]);

  // Real-time countdown after agent audible playback completes
  useEffect(() => {
    const turnKey =
      latestAgentTurn && agentReplyFinishedAt !== null
        ? `${latestAgentTurn.id}:${agentReplyFinishedAt}`
        : null;

    const isEligible =
      connected &&
      !!session &&
      !connecting &&
      hasCompletedFirstAgentReply &&
      isInitiativeEnabled &&
      !isAgentAudioPlaying &&
      agentReplyFinishedAt !== null &&
      !!latestAgentTurn &&
      latestAgentTurn.isFinal !== false &&
      latestNonSystemTurn?.id === latestAgentTurn?.id &&
      !isSkipping &&
      !isRegeneratingTurnId &&
      !!turnKey &&
      !cancelledInitiativeKeysRef.current.has(turnKey);

    if (!isEligible || !turnKey || agentReplyFinishedAt === null || !latestAgentTurn) {
      const wasActiveOnLatest =
        !!latestAgentTurn &&
        liveCountdownRef.current?.turnId === latestAgentTurn.id;
      const interruptedByUser =
        wasActiveOnLatest &&
        !isAgentAudioPlaying &&
        !isRegeneratingTurnId &&
        (input.length > 0 ||
          isUserSpeaking ||
          !isInitiativeEnabled ||
          isSkipping ||
          latestNonSystemTurn?.id !== latestAgentTurn.id);

      if (interruptedByUser && liveCountdownRef.current) {
        setFrozenInitiative({
          turnId: latestAgentTurn.id,
          seconds: liveCountdownRef.current.seconds,
        });
        if (turnKey) {
          cancelledInitiativeKeysRef.current.add(turnKey);
        }
        clearAgentReplyFinished();
      }

      stopCountdownAudio();
      lastSpokenCountdownRef.current = null;
      liveCountdownRef.current = null;
      setInitiativeCountdownSec(null);
      return;
    }

    // Freeze immediately on typing or speech and do not restart on this turn if user clears draft
    if (input.length > 0 || isUserSpeaking) {
      cancelCurrentInitiative(true);
      return;
    }

    const delayMs = initiativeDelaySeconds * 1000;

    const updateCountdown = (): boolean => {
      const elapsedMs = Date.now() - agentReplyFinishedAt;
      const remainingMs = Math.max(0, delayMs - elapsedMs);
      const remainingSec = Math.ceil(remainingMs / 1000);
      liveCountdownRef.current = { turnId: latestAgentTurn.id, seconds: remainingSec };
      setInitiativeCountdownSec(remainingSec);

      if (
        remainingMs > 0 &&
        remainingSec >= COUNTDOWN_MIN_SEC &&
        remainingSec <= COUNTDOWN_MAX_SEC &&
        isCountdownVoicesEnabledRef.current &&
        !isAgentMutedRef.current
      ) {
        const last = lastSpokenCountdownRef.current;
        if (!last || last.turnKey !== turnKey || last.sec !== remainingSec) {
          lastSpokenCountdownRef.current = { turnKey, sec: remainingSec };
          playCountdownNumber(voiceRef.current, remainingSec);
        }
      }

      if (remainingMs <= 0) {
        cancelledInitiativeKeysRef.current.add(turnKey);
        lastSpokenCountdownRef.current = null;
        liveCountdownRef.current = null;
        setInitiativeCountdownSec(null);
        setFrozenInitiative(null);
        clearAgentReplyFinished();

        const validVariations =
          initiativeMode === 'library'
            ? initiativeVariations
                .map((variation, originalIndex) => ({ variation, originalIndex }))
                .filter(({ variation }) => variation.isActive && variation.text.trim().length > 0)
            : [];

        const currentTurns = useAppState.getState().turns;
        const trailingTurn = currentTurns[currentTurns.length - 1];
        if (trailingTurn?.role === 'agent' && !trailingTurn.isFinal) {
          updateTurn(trailingTurn.id, { isFinal: true });
        }

        if (validVariations.length > 0) {
          const chosenEntry =
            validVariations[Math.floor(Math.random() * validVariations.length)];
          const chosenPrompt = chosenEntry.variation.text.trim();
          const autopromptName = getVariationDisplayName(
            chosenEntry.variation,
            chosenEntry.originalIndex
          );

          addTurn({
            role: 'system',
            text: `From library - ${autopromptName}`,
            isFinal: true,
          });

          markTurnForSilentRefresh();
          session.sendClientContent({
            turns: [
              {
                role: 'user',
                parts: [
                  {
                    text: `[System: Direction for your very next in-character reply only. Follow this instruction naturally without acknowledging this prompt or mentioning silence: ${chosenPrompt}]`,
                  },
                ],
              },
            ],
            turnComplete: true,
          });
        } else {
          addTurn({
            role: 'system',
            text: 'Automatic Prompt',
            isFinal: true,
          });
          handleSkipRef.current();
        }
        return true;
      }
      return false;
    };

    if (updateCountdown()) {
      return;
    }

    const timer = setInterval(() => {
      if (updateCountdown()) {
        clearInterval(timer);
      }
    }, 100);

    return () => clearInterval(timer);
  }, [
    connected,
    connecting,
    session,
    isInitiativeEnabled,
    initiativeMode,
    initiativeDelaySeconds,
    initiativeVariations,
    isAgentAudioPlaying,
    agentReplyFinishedAt,
    latestAgentTurn,
    hasCompletedFirstAgentReply,
    latestNonSystemTurn,
    isSkipping,
    isRegeneratingTurnId,
    input,
    isUserSpeaking,
    clearAgentReplyFinished,
    cancelCurrentInitiative,
    markTurnForSilentRefresh,
    addTurn,
    updateTurn,
    playCountdownNumber,
    stopCountdownAudio,
  ]);

  const handleImpersonateMe = async () => {
    if (!connected || isPredicting) return;
    setIsPredicting(true);

    try {
      if (typingTimerRef.current) {
        clearInterval(typingTimerRef.current);
        typingTimerRef.current = null;
      }

      const state = useAppState.getState();
      const completedTurns = turns.filter(t => t.role === 'user' || t.role === 'agent');
      const recentHistory = completedTurns.slice(-10).map(t => {
        const speaker = t.role === 'user' ? state.userName : (t.name || 'Assistant');
        return `${speaker}: ${t.text || '(Audio)'}`;
      });

      const avatarContext = await getActiveAvatarContext(state);

      const res = await fetch('/api/gemini/impersonate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userName: state.userName,
          userInfo: state.userInfo,
          isUserInfoEnabled: state.isUserInfoEnabled,
          systemPrompt: state.systemPrompt,
          storyMemory: state.storyMemory.isEnabled !== false ? state.storyMemory.summary : '',
          recentHistory,
          ...(avatarContext.personaImage || avatarContext.userImage
            ? {
                avatarContext: {
                  personaName: avatarContext.personaName,
                  userName: state.userName,
                  personaImage: avatarContext.personaImage,
                  userImage: avatarContext.userImage,
                },
              }
            : {}),
        }),
      });

      if (!res.ok) {
        const errPayload = await res.json().catch(() => null);
        throw new Error(`Failed to predict user message: ${errPayload?.error || res.statusText || `HTTP ${res.status}`}`);
      }

      const data = await res.json();
      const predictedText = (data.text || '').trim();

      if (predictedText) {
        // Typing animation into chat input
        let currentIdx = 0;
        typingTimerRef.current = setInterval(() => {
          currentIdx++;
          setInput(predictedText.slice(0, currentIdx));
          if (currentIdx >= predictedText.length) {
            clearInterval(typingTimerRef.current);
            typingTimerRef.current = null;
          }
        }, 18);
      }
    } catch (err) {
      console.error('Failed to predict user message:', err);
    } finally {
      setIsPredicting(false);
    }
  };

  const generateNewVariant = async (turn: ConversationTurn, existingVariants: TurnVariant[]): Promise<TurnVariant | null> => {
    try {
      const state = useAppState.getState();

      const turnIndex = state.turns.findIndex(t => t.id === turn.id);
      const priorTurns = (turnIndex >= 0 ? state.turns.slice(0, turnIndex) : state.turns)
        .filter(t => t.role === 'user' || t.role === 'agent');

      const recentPrior = priorTurns.slice(-10).map(t => {
        const speaker = t.role === 'user' ? state.userName : (t.name || 'Assistant');
        return `${speaker}: ${t.text || '(Audio)'}`;
      });

      const previousRepliesList = existingVariants
        .map((v, i) => `Previous Variant ${i + 1}:\n"${v.text}"`)
        .join('\n\n');

      const hasThinking = Boolean(
        existingVariants.some(v => v.thinkingText) ||
        turn.thinkingText ||
        (state.showAgentThinking && !isModelWithoutThinking(state.model) && state.thinkingLevel !== 'none')
      );

      const avatarContext = await getActiveAvatarContext(state);

      const res = await fetch('/api/gemini/regenerate-variant', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userName: state.userName,
          userInfo: state.userInfo,
          isUserInfoEnabled: state.isUserInfoEnabled,
          systemPrompt: state.systemPrompt,
          storyMemory: state.storyMemory.isEnabled !== false ? state.storyMemory.summary : '',
          recentPrior,
          previousRepliesList,
          hasThinking,
          template: state.template,
          ...(avatarContext.personaImage || avatarContext.userImage
            ? {
                avatarContext: {
                  personaName: avatarContext.personaName,
                  userName: state.userName,
                  personaImage: avatarContext.personaImage,
                  userImage: avatarContext.userImage,
                },
              }
            : {}),
        }),
      });

      if (!res.ok) {
        const errPayload = await res.json().catch(() => null);
        throw new Error(`Variant regeneration failed: ${errPayload?.error || res.statusText || `HTTP ${res.status}`}`);
      }

      const parsed = await res.json();
      let newText = (parsed.text || '').trim();
      const blacklistMatch = findReplyBlacklistMatch(newText, state.replyBlacklist?.phrases || []);
      if (blacklistMatch) {
        newText = trimTextBeforeCompletedSentence(newText, blacklistMatch.matchIndex).trim();
      }
      const newThinking = parsed.thinkingText ? String(parsed.thinkingText).trim() : (hasThinking ? (turn.thinkingText || '').trim() : undefined);

      if (!newText) return null;

      return {
        text: newText,
        thinkingText: newThinking || undefined,
        ...(newThinking
          ? (parsed.thinkingText
              ? { thinkingModel: 'gemini-3.8-flash' }
              : { thinkingModel: turn.thinkingModel, thinkingLevel: turn.thinkingLevel })
          : {}),
      };
    } catch (err) {
      console.error('Failed to regenerate variant:', err);
      return null;
    }
  };

  const stopAudio = () => {
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.stop();
        activeSourceRef.current.disconnect();
      } catch (e) {}
      activeSourceRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setPlayingTurnId(null);
  };

  const playTurnAudio = (turnId: string, base64List: string[], sampleRate: number = 24000) => {
    if (playingTurnId === turnId) {
      stopAudio();
      return;
    }

    stopAudio();

    if (!base64List || base64List.length === 0) return;

    try {
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        audioCtxRef.current = new AudioContextClass();
      }

      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume();
      }

      const allBytes: number[] = [];
      for (const b64 of base64List) {
        const binary = atob(b64);
        for (let i = 0; i < binary.length; i++) {
          allBytes.push(binary.charCodeAt(i));
        }
      }
      const bytes = new Uint8Array(allBytes);
      const int16Array = new Int16Array(bytes.buffer);
      const float32Array = new Float32Array(int16Array.length);
      for (let i = 0; i < int16Array.length; i++) {
        float32Array[i] = int16Array[i] / 32768;
      }

      const buffer = ctx.createBuffer(1, float32Array.length, sampleRate);
      buffer.getChannelData(0).set(float32Array);

      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(ctx.destination);

      source.onended = () => {
        if (activeSourceRef.current === source) {
          activeSourceRef.current = null;
          setPlayingTurnId(null);
        }
      };

      activeSourceRef.current = source;
      setPlayingTurnId(turnId);
      source.start();
    } catch (err) {
      console.error('Failed to play turn audio:', err);
      stopAudio();
    }
  };

  const generateSpeechAudio = async (text: string, voiceName: string): Promise<string | null> => {
    try {
      const res = await fetch('/api/gemini/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceName }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.audioBase64) return data.audioBase64;
      }
    } catch (err) {
      console.error('Failed to generate speech audio:', err);
    }
    return null;
  };

  const generateLiveVariant = async (
    turn: ConversationTurn,
    existingVariants: TurnVariant[],
    onPartialText: (text: string) => void,
    onPartialThinking: (thinking: string) => void,
    onAudioChunk: (b64: string) => void
  ): Promise<TurnVariant | null> => {
    return new Promise(async (resolve) => {
      try {
        const state = useAppState.getState();

        const turnIndex = state.turns.findIndex(t => t.id === turn.id);
        const priorTurns = (turnIndex >= 0 ? state.turns.slice(0, turnIndex) : state.turns)
          .filter(t => t.role === 'user' || (t.role === 'agent' && Boolean(t.text.trim())));

        const recentPrior = priorTurns.slice(-10).map(t => {
          const speaker = t.role === 'user' ? state.userName : (t.name || 'Assistant');
          return `${speaker}: ${t.text || '(Audio)'}`;
        });

        const previousRepliesList = existingVariants
          .map((v, i) => `Previous Variant ${i + 1}:\n"${v.text}"`)
          .join('\n\n');

        const usedModel = normalizeLiveModelId(state.model);
        const usedThinkingLevel = normalizeThinkingLevelForModel(usedModel, state.thinkingLevel);

        const liveModel = usedModel;

        const thinkingConfig = buildThinkingConfig(usedModel, state.thinkingLevel);

        let accumulatedText = '';
        let accumulatedThinking = '';
        const accumulatedAudio: string[] = [];
        let isResolved = false;
        let needTurnSeparator = false;

        const finish = (sessionObj?: any) => {
          if (isResolved) return;
          isResolved = true;
          try {
            sessionObj?.close();
          } catch (e) {}

          if (accumulatedText.trim()) {
            const trimmedThinking = accumulatedThinking.trim() || undefined;
            resolve({
              text: accumulatedText.trim(),
              thinkingText: trimmedThinking,
              ...(trimmedThinking ? { thinkingModel: usedModel, thinkingLevel: usedThinkingLevel } : {}),
              audioData: accumulatedAudio.length > 0 ? accumulatedAudio : undefined
            });
          } else {
            resolve(null);
          }
        };

        const avatarContext = await getActiveAvatarContext(state);

        const sessionPromise = connectLiveSession({
          model: liveModel,
          config: {
            responseModalities: ['AUDIO'],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: state.voice }
              }
            },
            ...(thinkingConfig ? { thinkingConfig } : {}),
            systemInstruction: {
              parts: [{
                text: `User Name: ${state.userName}\n${state.isUserInfoEnabled ? `User Info: ${state.userInfo}\n\n` : ''}${state.systemPrompt}${state.storyMemory.isEnabled !== false && state.storyMemory.summary.trim() ? `\n\n=== LONG-TERM STORY & CONTINUITY MEMORY ===\n${state.storyMemory.summary.trim()}\n=============================================` : ''}\n\n=== RECENT DIALOGUE ===\n${recentPrior.join('\n')}\n=====================\n\nPREVIOUS VARIATIONS FOR THIS TURN:\n${previousRepliesList}\n\nCRITICAL INSTRUCTIONS FOR THIS REGENERATION:\n- You are generating a completely FRESH and DIFFERENT reply in character.\n- The reply MUST vary substantially in vocabulary, sentence structure, length, and phrasing compared to all previous variants.\n- NEVER break character, acknowledge regeneration, or mention previous attempts.\n- Speak directly, naturally, and completely in character.${avatarContext.systemAwarenessNote}`
              }]
            },
            outputAudioTranscription: {},
          },
          callbacks: {
            onopen: () => {
              sessionPromise.then(session => {
                const lastUserTurn = [...priorTurns].reverse().find(t => t.role === 'user');
                const userPromptText = lastUserTurn?.text || 'Hello';
                session.sendClientContent({
                  turns: [{
                    role: 'user',
                    parts: [...avatarContext.liveParts, { text: userPromptText }]
                  }],
                  turnComplete: true
                });
              }).catch(() => finish());
            },
            onmessage: (msg: any) => {
              if (msg.serverContent) {
                const { modelTurn, outputTranscription, turnComplete } = msg.serverContent;
                if (modelTurn) {
                  const audioParts = modelTurn.parts?.filter((p: any) => p.inlineData?.mimeType?.startsWith('audio/pcm'));
                  audioParts?.forEach((p: any) => {
                    if (p.inlineData?.data) {
                      const b64 = p.inlineData.data;
                      accumulatedAudio.push(b64);
                      onAudioChunk(b64);
                    }
                  });

                  const thoughtParts = modelTurn.parts?.filter((p: any) => p.thought && p.text);
                  if (thoughtParts && thoughtParts.length > 0) {
                    const chunk = thoughtParts.map((p: any) => p.text).join('');
                    accumulatedThinking += chunk;
                    onPartialThinking(accumulatedThinking);
                  }
                }

                if (outputTranscription?.text) {
                  const separator = needTurnSeparator && accumulatedText && !/\s$/.test(accumulatedText) && !/^\s/.test(outputTranscription.text) ? ' ' : '';
                  needTurnSeparator = false;
                  const candidateText = accumulatedText + separator + outputTranscription.text;
                  const blacklistedPhrases = useAppState.getState().replyBlacklist?.phrases || [];
                  const blacklistMatch = findReplyBlacklistMatch(candidateText, blacklistedPhrases);

                  if (blacklistMatch) {
                    liveStreamerRef.current?.stop();
                    accumulatedText = trimTextBeforeCompletedSentence(
                      candidateText,
                      blacklistMatch.matchIndex
                    );
                    accumulatedAudio.length = 0;
                    if (accumulatedText.trim()) {
                      onPartialText(accumulatedText.trim());
                    }
                    sessionPromise.then(s => finish(s)).catch(() => finish());
                    return;
                  }

                  accumulatedText = candidateText;
                  onPartialText(accumulatedText);
                }

                if (turnComplete) {
                  if (msg.serverContent.interactionStatus === 'IN_PROGRESS') {
                    needTurnSeparator = true;
                  } else {
                    sessionPromise.then(s => finish(s)).catch(() => finish());
                  }
                }
              }
            },
            onerror: (err) => {
              console.error('Live regeneration error:', err);
              sessionPromise.then(s => finish(s)).catch(() => finish());
            },
            onclose: () => {
              finish();
            }
          }
        });

        setTimeout(() => {
          sessionPromise.then(s => finish(s)).catch(() => finish());
        }, 25000);

      } catch (err) {
        console.error('Failed to initiate live regeneration:', err);
        resolve(null);
      }
    });
  };

  const handleRegenerate = async (turn: ConversationTurn) => {
    if (isRegeneratingTurnId) return;

    const wasSyntheticBlankPlaceholder =
      !turn.text.trim() && (!turn.variants || turn.variants.length === 0);

    const baseVariant: TurnVariant = {
      text: turn.text,
      thinkingText: turn.thinkingText,
      thinkingModel: turn.thinkingModel,
      thinkingLevel: turn.thinkingLevel,
      audioData: turn.audioData,
    };
    const currentVariants = wasSyntheticBlankPlaceholder
      ? []
      : (turn.variants && turn.variants.length > 0 ? [...turn.variants] : [baseVariant]);

    if (currentVariants.length >= 5) return;

    setVariantSwipeDirByTurnId((prev) => ({ ...prev, [turn.id]: 1 }));
    setIsRegeneratingTurnId(turn.id);
    stopAudio();

    if (!liveStreamerRef.current) {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      liveStreamerRef.current = new AudioStreamer(new AudioContextClass());
    }
    liveStreamerRef.current.stop();

    const activeState = useAppState.getState();
    const regenModel = normalizeLiveModelId(activeState.model);
    const regenThinkingLevel = normalizeThinkingLevelForModel(regenModel, activeState.thinkingLevel);

    const newIndex = currentVariants.length;
    const tempVariant: TurnVariant = { text: '', thinkingText: '' };
    const updatedVariants = [...currentVariants, tempVariant];

    updateTurn(turn.id, {
      text: '',
      thinkingText: '',
      thinkingModel: regenModel,
      thinkingLevel: regenThinkingLevel,
      variants: updatedVariants,
      currentVariantIndex: newIndex,
    });
    setPlayingTurnId(turn.id);

    try {
      let liveResult = await generateLiveVariant(
        turn,
        currentVariants,
        (partialText) => {
          updateTurn(turn.id, { text: partialText });
        },
        (partialThinking) => {
          updateTurn(turn.id, {
            thinkingText: partialThinking,
            thinkingModel: regenModel,
            thinkingLevel: regenThinkingLevel,
          });
        },
        (audioChunk) => {
          liveStreamerRef.current?.addPCM16(audioChunk);
        }
      );

      // Retry live generation once if reply-blacklist filtering yielded empty output
      if (!liveResult || !liveResult.text) {
        liveStreamerRef.current?.stop();
        updateTurn(turn.id, { text: '', thinkingText: '' });
        liveResult = await generateLiveVariant(
          turn,
          currentVariants,
          (partialText) => {
            updateTurn(turn.id, { text: partialText });
          },
          (partialThinking) => {
            updateTurn(turn.id, {
              thinkingText: partialThinking,
              thinkingModel: regenModel,
              thinkingLevel: regenThinkingLevel,
            });
          },
          (audioChunk) => {
            liveStreamerRef.current?.addPCM16(audioChunk);
          }
        );
      }

      if (liveResult && liveResult.text) {
        updatedVariants[newIndex] = liveResult;
        updateTurn(turn.id, {
          text: liveResult.text,
          thinkingText: liveResult.thinkingText,
          thinkingModel: liveResult.thinkingModel,
          thinkingLevel: liveResult.thinkingLevel,
          audioData: liveResult.audioData,
          variants: updatedVariants,
          currentVariantIndex: newIndex,
        });
        if (connected) {
          void triggerSilentRefresh();
        }
      } else {
        // Fallback to generateNewVariant + TTS if live model returned empty or refused repeatedly
        const fallback = await generateNewVariant(turn, currentVariants);
        if (fallback) {
          const state = useAppState.getState();
          const audioBase64 = await generateSpeechAudio(fallback.text, state.voice);
          if (audioBase64) {
            fallback.audioData = [audioBase64];
          }
          updatedVariants[newIndex] = fallback;
          updateTurn(turn.id, {
            text: fallback.text,
            thinkingText: fallback.thinkingText,
            thinkingModel: fallback.thinkingModel,
            thinkingLevel: fallback.thinkingLevel,
            audioData: fallback.audioData,
            variants: updatedVariants,
            currentVariantIndex: newIndex,
          });
          if (audioBase64) {
            playTurnAudio(turn.id, [audioBase64], 24000);
          }
          if (connected) {
            void triggerSilentRefresh();
          }
        } else if (wasSyntheticBlankPlaceholder) {
          removeTurn(turn.id);
          if (connected) {
            void triggerSilentRefresh();
          }
        } else {
          // Revert to previous variant if failed
          const prevVariant = currentVariants[currentVariants.length - 1];
          updateTurn(turn.id, {
            text: prevVariant.text,
            thinkingText: prevVariant.thinkingText,
            thinkingModel: prevVariant.thinkingModel,
            thinkingLevel: prevVariant.thinkingLevel,
            audioData: prevVariant.audioData,
            variants: currentVariants,
            currentVariantIndex: currentVariants.length - 1,
          });
        }
      }
    } finally {
      setIsRegeneratingTurnId(null);
      setTimeout(() => {
        setPlayingTurnId(prev => prev === turn.id ? null : prev);
      }, 500);
    }
  };

  const handleRegenerateRef = useRef(handleRegenerate);
  useEffect(() => {
    handleRegenerateRef.current = handleRegenerate;
  }, [handleRegenerate]);

  useEffect(() => {
    const onAutoRegenerate = (event: Event) => {
      const turnId = (event as CustomEvent<{ turnId?: string }>).detail?.turnId;
      if (!turnId) return;
      const target = useAppState.getState().turns.find((t) => t.id === turnId);
      if (target) {
        void handleRegenerateRef.current(target);
      }
    };
    window.addEventListener('reply-blacklist-auto-regenerate', onAutoRegenerate);
    return () => {
      window.removeEventListener('reply-blacklist-auto-regenerate', onAutoRegenerate);
    };
  }, []);

  const handlePrevVariant = (turn: ConversationTurn) => {
    if (!turn.variants || turn.variants.length <= 1) return;
    const currentIndex = turn.currentVariantIndex ?? (turn.variants.length - 1);
    if (currentIndex <= 0) return;

    stopAudio();
    if (latestAgentTurn?.id !== turn.id) {
      skipNextAutoScrollRef.current = true;
    }
    setVariantSwipeDirByTurnId((prev) => ({ ...prev, [turn.id]: -1 }));
    const targetIndex = currentIndex - 1;
    const targetVariant = turn.variants[targetIndex];

    updateTurn(turn.id, {
      text: targetVariant.text,
      thinkingText: targetVariant.thinkingText,
      thinkingModel: targetVariant.thinkingModel,
      thinkingLevel: targetVariant.thinkingLevel,
      audioData: targetVariant.audioData,
      currentVariantIndex: targetIndex,
    });
  };

  const handleNextVariant = async (turn: ConversationTurn) => {
    if (!turn.variants || turn.variants.length <= 1) return;
    const currentIndex = turn.currentVariantIndex ?? (turn.variants.length - 1);

    if (currentIndex < turn.variants.length - 1) {
      stopAudio();
      if (latestAgentTurn?.id !== turn.id) {
        skipNextAutoScrollRef.current = true;
      }
      setVariantSwipeDirByTurnId((prev) => ({ ...prev, [turn.id]: 1 }));
      const targetIndex = currentIndex + 1;
      const targetVariant = turn.variants[targetIndex];
      updateTurn(turn.id, {
        text: targetVariant.text,
        thinkingText: targetVariant.thinkingText,
        thinkingModel: targetVariant.thinkingModel,
        thinkingLevel: targetVariant.thinkingLevel,
        audioData: targetVariant.audioData,
        currentVariantIndex: targetIndex,
      });
      return;
    }

    const isLatest = latestAgentTurn?.id === turn.id;

    if (isLatest && turn.variants.length < 5) {
      await handleRegenerate(turn);
    }
  };

  const handleCopyWithFeedback = useCallback((actionKey: string, textToCopy: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(textToCopy).catch(() => {});
    }
    setCopiedActionKey(actionKey);
    if (copyFeedbackTimerRef.current) {
      clearTimeout(copyFeedbackTimerRef.current);
    }
    copyFeedbackTimerRef.current = setTimeout(() => {
      setCopiedActionKey((prev) => (prev === actionKey ? null : prev));
      copyFeedbackTimerRef.current = null;
    }, 2000);
  }, []);

  const handleRewindToTurn = useCallback(
    (turn: ConversationTurn, editedText?: string) => {
      const state = useAppState.getState();
      const idx = state.turns.findIndex((t) => t.id === turn.id);
      if (idx === -1) return;

      stopAudio();
      cancelCurrentInitiative(false);

      const slicedTurns = state.turns.slice(0, idx + 1).map((t, i) => {
        if (i !== idx || editedText === undefined) return t;
        if (t.variants && t.variants.length > 0) {
          const vIdx = t.currentVariantIndex ?? t.variants.length - 1;
          const updatedVariants = [...t.variants];
          updatedVariants[vIdx] = { ...updatedVariants[vIdx], text: editedText };
          return { ...t, text: editedText, variants: updatedVariants };
        }
        return { ...t, text: editedText };
      });

      skipNextAutoScrollRef.current = true;
      setTurns(slicedTurns);

      if (
        state.storyMemory.summarizedUpToTurnId &&
        !state.storyMemory.isLockedByUser &&
        !slicedTurns.some((t) => t.id === state.storyMemory.summarizedUpToTurnId)
      ) {
        state.clearStoryMemory();
      }

      setEditingTurnId(null);
      if (connected) {
        void triggerSilentRefresh();
      }
    },
    [cancelCurrentInitiative, connected, setTurns, triggerSilentRefresh]
  );

  const downloadAudio = (turnId: string, base64DataList: string[], sampleRate: number = 24000) => {
    if (!base64DataList || base64DataList.length === 0) return;
    
    // Concatenate base64 pcm data
    const allBytes: number[] = [];
    for (const b64 of base64DataList) {
      const binary = atob(b64);
      for (let i = 0; i < binary.length; i++) {
        allBytes.push(binary.charCodeAt(i));
      }
    }
    
    const bytes = new Uint8Array(allBytes);
    
    // Create WAV header
    const numChannels = 1;
    const bitsPerSample = 16;
    const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
    const blockAlign = numChannels * (bitsPerSample / 8);
    const dataSize = bytes.length;
    const chunkSize = 36 + dataSize;
    
    const buffer = new ArrayBuffer(44 + dataSize);
    const view = new DataView(buffer);
    
    // RIFF chunk descriptor
    writeString(view, 0, 'RIFF');
    view.setUint32(4, chunkSize, true);
    writeString(view, 8, 'WAVE');
    
    // fmt sub-chunk
    writeString(view, 12, 'fmt ');
    view.setUint32(16, 16, true); // Subchunk1Size (16 for PCM)
    view.setUint16(20, 1, true); // AudioFormat (1 for PCM)
    view.setUint16(22, numChannels, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, byteRate, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, bitsPerSample, true);
    
    // data sub-chunk
    writeString(view, 36, 'data');
    view.setUint32(40, dataSize, true);
    
    // Write PCM data
    const pcmData = new Uint8Array(buffer, 44);
    pcmData.set(bytes);
    
    const blob = new Blob([buffer], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `response-${Date.now()}.wav`;
    a.click();
    URL.revokeObjectURL(url);

    setDownloadedTurnId(turnId);
    if (downloadFeedbackTimerRef.current) {
      clearTimeout(downloadFeedbackTimerRef.current);
    }
    downloadFeedbackTimerRef.current = setTimeout(() => {
      setDownloadedTurnId((prev) => (prev === turnId ? null : prev));
      downloadFeedbackTimerRef.current = null;
    }, 2000);
  };
  
  const writeString = (view: DataView, offset: number, string: string) => {
    for (let i = 0; i < string.length; i++) {
      view.setUint8(offset + i, string.charCodeAt(i));
    }
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden relative font-sans text-xs leading-relaxed">
      <div
        ref={scrollRef}
        onDragOver={handleContainerDragOver}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setDropTarget(null);
          }
        }}
        onDrop={(e) => {
          if (!canReorderMessages || !draggedTurnId || !dropTarget) return;
          e.preventDefault();
          commitReorderDrop(
            dropTarget.turnId,
            dropTarget.position,
            e.dataTransfer.getData('text/plain')
          );
        }}
        className="flex-1 w-full overflow-y-auto"
      >
        <MotionConfig reducedMotion="user">
        <div className="w-full max-w-[780px] mx-auto px-7 pt-8 pb-8 flex flex-col gap-8">
        {(() => {
          const unseenTurnCount = hasMountedTurnsRef.current
            ? turns.reduce((count, item) => count + (knownTurnIdsRef.current.has(item.id) ? 0 : 1), 0)
            : 0;
          const allowNewTurnEntrance =
            hasMountedTurnsRef.current && unseenTurnCount > 0 && unseenTurnCount <= 3;

          return turns.map(turn => {
          if (turn.role === 'system' && !showSystemMessages) return null;

          const isFreshTurn =
            allowNewTurnEntrance && !knownTurnIdsRef.current.has(turn.id);
          const isTurnDraggable =
            canReorderMessages &&
            editingTurnId !== turn.id &&
            editingThinkingTurnId !== turn.id;
          const isBeingDragged = draggedTurnId === turn.id;
          const isDropBefore =
            dropTarget?.turnId === turn.id && dropTarget.position === 'before';
          const isDropAfter =
            dropTarget?.turnId === turn.id && dropTarget.position === 'after';

          if (turn.role === 'system') {
            const purge = turn.loopGuardPurge;
            return (
              <motion.div
                key={turn.id}
                data-turn-id={turn.id}
                initial={isFreshTurn ? { opacity: 0, y: 8 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                {...getTurnDragProps(turn, isTurnDraggable)}
                className={`relative flex items-center justify-center w-full py-0.5 px-4 group/sys self-center transition-opacity ${
                  isTurnDraggable ? 'cursor-grab active:cursor-grabbing' : ''
                } ${isBeingDragged ? 'opacity-45' : ''}`}
              >
                {isDropBefore && renderDropIndicator('before')}
                {isDropAfter && renderDropIndicator('after')}
                <div
                  className={`inline-flex items-center justify-center gap-2 max-w-[88%] px-3 py-1 rounded-xl backdrop-blur-md shadow-[0_2px_12px_rgba(0,0,0,0.45)] ${
                    purge
                      ? 'bg-[#191529]/88 border border-cyan-400/25'
                      : 'bg-[#181324]/82 border border-white/12'
                  }`}
                >
                  {isTurnDraggable && (
                    <span
                      className="opacity-0 group-hover/sys:opacity-80 text-text-secondary transition-opacity shrink-0"
                      title="Drag to reorder"
                    >
                      <GripVertical size={12} />
                    </span>
                  )}
                  {purge ? (
                    <button
                      type="button"
                      onClick={() => replayLoopGuardBubbleFx(purge.targetTurnIds, true)}
                      className="inline-flex items-center flex-wrap justify-center gap-x-1.5 gap-y-0.5 text-xs leading-relaxed text-[#f0ebf5]/92 text-center cursor-pointer hover:text-white transition-colors"
                      title="Click to highlight cleaned consecutive replies"
                    >
                      <ShieldCheck size={13} className="text-cyan-300 shrink-0" />
                      <span>Loop Guard removed</span>
                      <span className="font-mono text-[11px] px-1.5 py-0.2 rounded bg-cyan-400/12 border border-cyan-400/25 text-cyan-200 line-through decoration-cyan-300/75">
                        &ldquo;{purge.removedText}&rdquo;
                      </span>
                      <span>
                        from the last {purge.replyCount} consecutive replies of {purge.personaName}
                      </span>
                    </button>
                  ) : (
                    <span className="text-xs leading-relaxed italic text-[#f0ebf5]/92 text-center">
                      {turn.text}
                    </span>
                  )}
                  <button 
                    onClick={() => removeTurn(turn.id)} 
                    className="opacity-0 group-hover/sys:opacity-100 p-0.5 text-text-secondary hover:text-red-400 rounded hover:bg-white/10 transition-all shrink-0 cursor-pointer" 
                    title="Delete system message"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </motion.div>
            );
          }

          const isLatestAgentTurn = latestAgentTurn?.id === turn.id;
          const trimmedThinkingText = (turn.thinkingText || '').trim();
          const thinkingMeta = formatThinkingMeta(turn.thinkingModel, turn.thinkingLevel);
          const turnPersona =
            turn.role === 'agent'
              ? (turn.personaId ? personas.find(p => p.id === turn.personaId) : undefined) ||
                personas.find(p => p.name === turn.name) ||
                selectedPersona
              : undefined;
          const turnAvatar =
            turn.role === 'agent'
              ? turnPersona?.avatar || turn.avatar || selectedAgentAvatar
              : userAvatar;
          const bubblePalette =
            turn.role === 'agent'
              ? resolvePersonaColors(turnPersona?.colors, turnPersona?.id)
              : userColors;
          const bubbleIsLight = isLightSurface(
            bubblePalette.bubbleColor,
            bubblePalette.bubbleOpacity
          );
          
          const isWaitingForAgentText = Boolean(
            turn.role === 'agent' &&
            editingTurnId !== turn.id &&
            !turn.text.trim() &&
            (isRegeneratingTurnId === turn.id || !turn.isFinal)
          );
          const swipeDir = variantSwipeDirByTurnId[turn.id] ?? 1;
          const hasVariantsForTurn = Boolean(
            turn.role === 'agent' && turn.variants && turn.variants.length > 1
          );

          return (
            <motion.div
              key={turn.id}
              data-turn-id={turn.id}
              initial={isFreshTurn ? { opacity: 0, y: 8 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className={`relative w-full flex flex-col ${
                turn.role === 'user' ? 'items-end' : 'items-start'
              }`}
            >
              {isDropBefore && renderDropIndicator('before')}
              {isDropAfter && renderDropIndicator('after')}

              <div
                {...getTurnDragProps(turn, isTurnDraggable)}
                className={`flex flex-col max-w-[85%] ${
                  turn.role === 'user' ? 'items-end' : 'items-start'
                } ${
                  editingTurnId === turn.id || editingThinkingTurnId === turn.id ? 'w-full' : ''
                } group transition-opacity ${
                  isBeingDragged ? 'opacity-45 scale-[0.99]' : ''
                }`}
              >
              
              <AnimatePresence initial={false}>
              {turn.role === 'agent' && showAgentThinking && trimmedThinkingText && (
                <motion.div
                  key="thinking-card"
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: 'easeOut' }}
                  className={`bg-[#251f33]/90 backdrop-blur-md border border-[#ffffff18] rounded-3xl rounded-tl-sm p-4 mb-7 text-xs leading-relaxed group/thinking relative shadow-lg ${
                    isTurnDraggable ? 'cursor-grab active:cursor-grabbing' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-4 mb-2 w-full not-italic">
                    <div className="text-xs font-bold leading-relaxed text-accent/90 flex items-center gap-1.5">
                      <Brain size={13} />
                      <span>Thinking Process{thinkingMeta ? ` (${thinkingMeta})` : ''}</span>
                    </div>
                    <div className={`${copiedActionKey === `think:${turn.id}` || editingThinkingTurnId === turn.id ? 'opacity-100' : 'opacity-0'} group-hover/thinking:opacity-100 flex gap-1 transition-opacity shrink-0`}>
                      <button 
                        type="button"
                        onClick={() => handleCopyWithFeedback(`think:${turn.id}`, trimmedThinkingText)} 
                        className="p-1 text-text-secondary hover:text-text-primary rounded hover:bg-white/10 transition-all cursor-pointer" 
                        title={copiedActionKey === `think:${turn.id}` ? "Copied!" : "Copy"}
                      >
                        {copiedActionKey === `think:${turn.id}` ? (
                          <CopyCheck size={12} className="text-emerald-400 scale-110 transition-transform duration-150" />
                        ) : (
                          <Copy size={12} />
                        )}
                      </button>
                      <button 
                        type="button"
                        onClick={() => {
                          if (editingThinkingTurnId === turn.id) {
                            setEditingThinkingTurnId(null);
                          } else {
                            setEditingThinkingTurnId(turn.id);
                            setEditThinkingInput(trimmedThinkingText);
                          }
                        }} 
                        className="p-1 text-text-secondary hover:text-text-primary rounded hover:bg-white/10 transition-all cursor-pointer" 
                        title={editingThinkingTurnId === turn.id ? "Close Edit" : "Edit"}
                      >
                        {editingThinkingTurnId === turn.id ? (
                          <PencilLine size={12} className="text-accent scale-110 transition-transform duration-150" />
                        ) : (
                          <Edit2 size={12} />
                        )}
                      </button>
                      {turn.role === 'agent' && isLatestAgentTurn && (!turn.variants || turn.variants.length <= 1) && (
                        <button 
                          onClick={() => handleRegenerate(turn)} 
                          disabled={isRegeneratingTurnId === turn.id}
                          className="p-1 text-text-secondary hover:text-text-primary rounded hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40" 
                          title="Regenerate"
                        >
                          <RefreshCw size={12} className={isRegeneratingTurnId === turn.id ? "animate-spin" : ""} />
                        </button>
                      )}
                      <button 
                        onClick={() => {
                          if (!turn.text) {
                            removeTurn(turn.id);
                          } else {
                            if (turn.variants && turn.variants.length > 0) {
                              const idx = turn.currentVariantIndex ?? (turn.variants.length - 1);
                              const updated = [...turn.variants];
                              updated[idx] = { ...updated[idx], thinkingText: '' };
                              updateTurn(turn.id, { thinkingText: '', variants: updated });
                            } else {
                              updateTurn(turn.id, { thinkingText: '' });
                            }
                          }
                        }} 
                        className="p-1 text-text-secondary hover:text-red-400 rounded hover:bg-white/10 transition-colors" 
                        title="Delete"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                  
                  {editingThinkingTurnId === turn.id ? (
                    <div className="flex flex-col gap-2 relative max-w-full not-italic">
                      <textarea 
                        autoFocus
                        value={editThinkingInput} 
                        onChange={e => setEditThinkingInput(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            const savedThinking = editThinkingInput.trim();
                            if (turn.variants && turn.variants.length > 0) {
                              const idx = turn.currentVariantIndex ?? (turn.variants.length - 1);
                              const updated = [...turn.variants];
                              updated[idx] = { ...updated[idx], thinkingText: savedThinking };
                              updateTurn(turn.id, { thinkingText: savedThinking, variants: updated });
                            } else {
                              updateTurn(turn.id, { thinkingText: savedThinking });
                            }
                            setEditingThinkingTurnId(null);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditingThinkingTurnId(null);
                          }
                        }}
                        className="block w-full text-xs leading-relaxed resize-none outline-none p-3 bg-bg-input border border-border text-text-primary focus:border-accent rounded-xl font-sans"
                        rows={Math.max(3, Math.min(10, editThinkingInput.split('\n').length))}
                      />
                      <div className="flex gap-2">
                        <button 
                          onClick={() => {
                            const savedThinking = editThinkingInput.trim();
                            if (turn.variants && turn.variants.length > 0) {
                              const idx = turn.currentVariantIndex ?? (turn.variants.length - 1);
                              const updated = [...turn.variants];
                              updated[idx] = { ...updated[idx], thinkingText: savedThinking };
                              updateTurn(turn.id, { thinkingText: savedThinking, variants: updated });
                            } else {
                              updateTurn(turn.id, { thinkingText: savedThinking });
                            }
                            setEditingThinkingTurnId(null);
                          }} 
                          className="text-xs bg-accent text-[#1e1a29] px-3.5 py-1.5 rounded-xl font-semibold hover:bg-accent/90 transition-colors cursor-pointer"
                        >
                          Save
                        </button>
                        <button 
                          onClick={() => setEditingThinkingTurnId(null)} 
                          className="text-xs border border-white/10 px-3.5 py-1.5 rounded-xl hover:bg-white/5 text-text-secondary hover:text-text-primary font-semibold transition-colors cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-text-secondary/90 leading-relaxed whitespace-pre-wrap italic font-sans">
                      {showSystemMessages ? trimmedThinkingText : renderFormattedChatText(trimmedThinkingText)}
                    </div>
                  )}
                </motion.div>
              )}
              </AnimatePresence>
              
              <div
                ref={(el) => {
                  if (el) {
                    bubbleElementsRef.current.set(turn.id, el);
                  } else {
                    bubbleElementsRef.current.delete(turn.id);
                  }
                }}
                style={{
                  backgroundColor: hexToRgba(bubblePalette.bubbleColor, bubblePalette.bubbleOpacity),
                }}
                className={`group/bubble relative flex flex-col p-4 rounded-3xl shadow-[0_4px_30px_rgba(0,0,0,0.2)] backdrop-blur-md border min-w-[140px] ${
                  isTurnDraggable ? 'cursor-grab active:cursor-grabbing' : ''
                } ${
                  turn.role === 'user'
                    ? bubbleIsLight
                      ? 'border-black/15 rounded-tr-sm self-end max-w-full'
                      : 'border-white/10 rounded-tr-sm self-end max-w-full'
                    : bubbleIsLight
                      ? 'border-black/15 rounded-tl-sm self-start max-w-full'
                      : 'border-[#ffffff18] rounded-tl-sm self-start max-w-full'
                }`}
              >
                {/* Corner Avatar: 54x54px, 1/3 (18px) outside & 2/3 (36px) inside both horizontally and vertically */}
                <div
                  className={`pointer-events-none select-none z-10 absolute -top-[18px] w-[54px] h-[54px] rounded-2xl overflow-hidden shadow-[0_6px_20px_rgba(0,0,0,0.45)] flex items-center justify-center ${
                    turn.role === 'user'
                      ? `-right-[18px] bg-[#2a2438] border ${bubbleIsLight ? 'border-black/20' : 'border-white/20'}`
                      : `-left-[18px] bg-[#231c30] border ${bubbleIsLight ? 'border-black/20' : 'border-white/20'}`
                  }`}
                >
                  {isImageAvatar(turnAvatar) ? (
                    <PersonaAvatar
                      avatar={turnAvatar}
                      alt={turn.name || (turn.role === 'user' ? 'User' : 'Agent')}
                    />
                  ) : turn.role === 'user' ? (
                    <User size={24} className="text-text-secondary/85" />
                  ) : (
                    <PersonaAvatar
                      avatar={turnAvatar}
                      alt={turn.name || 'Agent'}
                      className="text-2xl leading-none"
                    />
                  )}
                </div>
                
                <div
                  className={`flex items-center justify-between gap-4 mb-2 w-full ${
                    turn.role === 'user' ? 'pr-7' : 'pl-7'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-bold leading-relaxed font-sans">
                    {isTurnDraggable && (
                      <span
                        className="opacity-35 group-hover:opacity-85 transition-opacity shrink-0 -ml-1"
                        style={{ color: bubblePalette.nameColor }}
                        title="Drag to reorder"
                      >
                        <GripVertical size={13} />
                      </span>
                    )}
                    <span style={{ color: bubblePalette.nameColor }}>
                      {turn.name || turn.role}
                    </span>
                  </div>
                  {!isWaitingForAgentText && (
                  <div
                    style={{ color: bubblePalette.nameColor }}
                    className={`${
                      playingTurnId === turn.id ||
                      copiedActionKey === `msg:${turn.id}` ||
                      downloadedTurnId === turn.id ||
                      editingTurnId === turn.id
                        ? 'opacity-100'
                        : 'opacity-0'
                    } group-hover:opacity-100 flex gap-1 transition-opacity shrink-0`}
                  >
                    {turn.audioData && turn.audioData.length > 0 && (
                      playingTurnId === turn.id ? (
                        <button 
                          type="button"
                          onClick={() => stopAudio()} 
                          className="p-1 opacity-100 hover:opacity-75 transition-all cursor-pointer"
                          title="Stop"
                        >
                          <Square size={12} fill="currentColor" />
                        </button>
                      ) : (
                        <button 
                          type="button"
                          onClick={() => playTurnAudio(turn.id, turn.audioData!, turn.role === 'user' ? 16000 : 24000)} 
                          className="p-1 opacity-80 hover:opacity-100 transition-all cursor-pointer"
                          title="Play"
                        >
                          <Play size={12} fill="currentColor" />
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      onClick={() => handleCopyWithFeedback(`msg:${turn.id}`, turn.text)}
                      className="p-1 opacity-80 hover:opacity-100 transition-all cursor-pointer"
                      title={copiedActionKey === `msg:${turn.id}` ? "Copied!" : "Copy"}
                    >
                      {copiedActionKey === `msg:${turn.id}` ? (
                        <CopyCheck size={12} className="text-emerald-400 scale-110 transition-transform duration-150" />
                      ) : (
                        <Copy size={12} />
                      )}
                    </button>
                    {(turn.role === 'user' || turn.role === 'agent') && (
                      <button
                        type="button"
                        onClick={() => {
                          if (editingTurnId === turn.id) {
                            setEditingTurnId(null);
                          } else {
                            setEditingTurnId(turn.id);
                            setEditInput(turn.text);
                          }
                        }}
                        className="p-1 opacity-80 hover:opacity-100 transition-all cursor-pointer"
                        title={editingTurnId === turn.id ? "Close Edit" : "Edit"}
                      >
                        {editingTurnId === turn.id ? (
                          <PencilLine size={12} className="scale-110 transition-transform duration-150" />
                        ) : (
                          <Edit2 size={12} />
                        )}
                      </button>
                    )}
                    {turn.role === 'agent' && isLatestAgentTurn && (!turn.variants || turn.variants.length <= 1) && (
                      <button 
                        type="button"
                        onClick={() => handleRegenerate(turn)} 
                        disabled={isRegeneratingTurnId === turn.id}
                        className="p-1 opacity-80 hover:opacity-100 transition-opacity cursor-pointer disabled:opacity-40"
                        title="Regenerate"
                      >
                        <RefreshCw size={12} className={isRegeneratingTurnId === turn.id ? "animate-spin" : ""} />
                      </button>
                    )}
                    {turn.audioData && turn.audioData.length > 0 && (
                      <button
                        type="button"
                        onClick={() => downloadAudio(turn.id, turn.audioData!, turn.role === 'user' ? 16000 : 24000)}
                        className="p-1 opacity-80 hover:opacity-100 transition-all cursor-pointer"
                        title={downloadedTurnId === turn.id ? "Downloaded!" : "Download Audio"}
                      >
                        {downloadedTurnId === turn.id ? (
                          <FileCheck2 size={12} className="text-emerald-400 scale-110 transition-transform duration-150" />
                        ) : (
                          <Download size={12} />
                        )}
                      </button>
                    )}
                    <button type="button" onClick={() => removeTurn(turn.id)} className="p-1 opacity-80 hover:opacity-100 transition-opacity cursor-pointer" title="Remove"><Trash2 size={12} /></button>
                  </div>
                  )}
                </div>
                
                <SmoothBodyFrame>
                  <AnimatePresence mode="wait" initial={false} custom={swipeDir}>
                {isWaitingForAgentText ? (
                  <motion.div
                    key="waiting-dots"
                    data-body-state="waiting-dots"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.12, ease: 'easeOut' }}
                    className="inline-flex items-center gap-1.5 py-1.5 px-1"
                    aria-label="Generating reply"
                  >
                    {[0, 1, 2].map((dotIdx) => (
                      <motion.span
                        key={dotIdx}
                        className="w-1.5 h-1.5 rounded-full block"
                        style={{ backgroundColor: bubblePalette.textColor }}
                        animate={{
                          opacity: [0.35, 1, 0.35],
                          y: [0, -2.5, 0],
                        }}
                        transition={{
                          duration: 0.9,
                          repeat: Infinity,
                          ease: 'easeInOut',
                          delay: dotIdx * 0.16,
                        }}
                      />
                    ))}
                  </motion.div>
                ) : editingTurnId === turn.id ? (
                  <motion.div
                    key="editing"
                    data-body-state="editing"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.12 }}
                    className={`flex flex-col gap-2 relative max-w-full`}
                  >
                    <div className="grid max-w-full w-full">
                      <div 
                        className={`text-xs leading-relaxed whitespace-pre-wrap invisible col-start-1 row-start-1 break-words font-sans`}
                        aria-hidden="true"
                      >
                        {editInput + ' '}
                      </div>
                      <textarea 
                        autoFocus
                        value={editInput} 
                        onChange={e => setEditInput(e.target.value)}
                        onFocus={e => {
                          const val = e.target.value;
                          e.target.value = '';
                          e.target.value = val;
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            if (turn.variants && turn.variants.length > 0) {
                              const idx = turn.currentVariantIndex ?? (turn.variants.length - 1);
                              const updated = [...turn.variants];
                              updated[idx] = { ...updated[idx], text: editInput };
                              updateTurn(turn.id, { text: editInput, variants: updated, snapbackFx: undefined });
                            } else {
                              updateTurn(turn.id, { text: editInput, snapbackFx: undefined });
                            }
                            setEditingTurnId(null);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditingTurnId(null);
                          }
                        }}
                        style={{ color: bubblePalette.textColor }}
                        className="w-full h-full col-start-1 row-start-1 text-xs leading-relaxed resize-none outline-none overflow-hidden bg-transparent border-none focus:ring-accent rounded font-sans"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (turn.variants && turn.variants.length > 0) {
                            const idx = turn.currentVariantIndex ?? (turn.variants.length - 1);
                            const updated = [...turn.variants];
                            updated[idx] = { ...updated[idx], text: editInput };
                            updateTurn(turn.id, { text: editInput, variants: updated, snapbackFx: undefined });
                          } else {
                            updateTurn(turn.id, { text: editInput, snapbackFx: undefined });
                          }
                          setEditingTurnId(null);
                        }}
                        className="text-xs bg-accent text-[#1e1a29] px-3.5 py-1.5 rounded-xl font-semibold hover:bg-accent/90 transition-colors cursor-pointer"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingTurnId(null)}
                        className={`text-xs border px-3.5 py-1.5 rounded-xl font-semibold transition-colors cursor-pointer ${
                          bubbleIsLight
                            ? 'border-black/20 hover:bg-black/10 text-black/80 hover:text-black'
                            : 'border-white/10 hover:bg-white/5 text-text-secondary hover:text-text-primary'
                        }`}
                      >
                        Cancel
                      </button>
                      {(() => {
                        const turnIdx = turns.findIndex((t) => t.id === turn.id);
                        const hasTurnsBelow = turnIdx !== -1 && turnIdx < turns.length - 1;
                        return (
                          <button
                            type="button"
                            disabled={!hasTurnsBelow}
                            onClick={() => handleRewindToTurn(turn, editInput)}
                            className={`text-xs border px-3.5 py-1.5 rounded-xl font-semibold transition-colors inline-flex items-center gap-1.5 ${
                              !hasTurnsBelow
                                ? bubbleIsLight
                                  ? 'border-black/10 text-black/35 opacity-50 cursor-not-allowed'
                                  : 'border-white/10 text-text-secondary/45 opacity-50 cursor-not-allowed'
                                : bubbleIsLight
                                  ? 'border-amber-700/35 bg-amber-500/15 hover:bg-amber-500/25 text-amber-900 cursor-pointer'
                                  : 'border-amber-400/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 cursor-pointer'
                            }`}
                            title={
                              hasTurnsBelow
                                ? 'Delete all chat history below this reply'
                                : 'This is already the last message in chat'
                            }
                          >
                            <Rewind size={12} />
                            <span>Rewind</span>
                          </button>
                        );
                      })()}
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key={
                      hasVariantsForTurn
                        ? `variant-${turn.currentVariantIndex ?? 0}`
                        : 'content'
                    }
                    data-body-state={
                      hasVariantsForTurn
                        ? `variant-${turn.currentVariantIndex ?? 0}`
                        : 'content'
                    }
                    custom={swipeDir}
                    variants={BUBBLE_SWIPE_VARIANTS}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{
                      x: { duration: 0.15, ease: [0.22, 1, 0.36, 1] },
                      opacity: { duration: 0.12, ease: 'easeOut' },
                    }}
                    className="w-full"
                  >
                  {turn.text && (
                    <div
                      className="text-xs leading-relaxed whitespace-pre-wrap font-sans"
                      style={{ color: bubblePalette.textColor }}
                    >
                      <SnapbackPhraseText
                        text={turn.text}
                        snapbackFx={turn.snapbackFx}
                        showSystemMessages={showSystemMessages}
                        getBubbleEl={() => bubbleElementsRef.current.get(turn.id) ?? null}
                        playedFxIdsRef={playedSnapbackFxIdsRef}
                      />
                    </div>
                  )}
                
                {turn.video && (() => {
                  const isClipCollapsed = collapsedClipTurnIds.has(turn.id);
                  return (
                    <div className="mt-2.5 overflow-hidden rounded-2xl max-w-md w-full bg-transparent">
                      <div
                        className="px-0.5 py-1.5 flex items-center justify-between gap-3 text-xs leading-relaxed"
                        style={{
                          backgroundColor: 'transparent',
                          color: userColors.nameColor,
                        }}
                      >
                        <span className="flex items-center gap-1.5 font-semibold">
                          <Monitor size={14} /> Screen Feed Clip
                        </span>
                        <div className="flex items-center gap-1 opacity-0 group-hover/bubble:opacity-100 transition-opacity shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleClipCollapsed(turn.id)}
                            className="p-1 opacity-80 hover:opacity-100 transition-all cursor-pointer"
                            title={isClipCollapsed ? 'Expand clip' : 'Collapse clip'}
                            aria-label={isClipCollapsed ? 'Expand Screen Feed Clip' : 'Collapse Screen Feed Clip'}
                          >
                            {isClipCollapsed ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (turn.video?.startsWith('blob:')) {
                                try {
                                  URL.revokeObjectURL(turn.video);
                                } catch {}
                              }
                              updateTurn(turn.id, { video: undefined });
                            }}
                            className="p-1 opacity-80 hover:opacity-100 transition-all cursor-pointer"
                            title="Delete clip from reply"
                            aria-label="Delete Screen Feed Clip"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                      {!isClipCollapsed && (
                        <video
                          key={turn.video}
                          src={turn.video}
                          controls
                          playsInline
                          preload="metadata"
                          className="w-full max-h-64 rounded-2xl object-contain bg-black"
                        />
                      )}
                    </div>
                  );
                })()}
                  </motion.div>
                )}
                  </AnimatePresence>
                </SmoothBodyFrame>

                {/* Bottom Footer: Initiative Countdown (Bottom-Left) + Variant Navigator (Bottom-Right) */}
                {(() => {
                  const hasVariants = Boolean(turn.role === 'agent' && turn.variants && turn.variants.length > 1);
                  const isRunningTimer = Boolean(
                    turn.role === 'agent' &&
                    isLatestAgentTurn &&
                    connected &&
                    isInitiativeEnabled &&
                    initiativeCountdownSec !== null
                  );
                  const isFrozenTimer = Boolean(
                    !isRunningTimer &&
                    turn.role === 'agent' &&
                    isLatestAgentTurn &&
                    frozenInitiative !== null &&
                    frozenInitiative.turnId === turn.id
                  );
                  const showInitiativeTimer = isRunningTimer || isFrozenTimer;
                  const displayedTimerSec = isRunningTimer ? initiativeCountdownSec : frozenInitiative?.seconds;
                  if (!hasVariants && !showInitiativeTimer) return null;

                  const currentIndex = turn.currentVariantIndex ?? ((turn.variants?.length ?? 1) - 1);
                  const total = turn.variants?.length ?? 1;
                  const hasPrev = currentIndex > 0;
                  const canGenerateMore = isLatestAgentTurn && total < 5;
                  const hasNext = currentIndex < total - 1 || canGenerateMore;
                  const isGenerating = isRegeneratingTurnId === turn.id;

                  return (
                    <div className="mt-2.5 flex items-center justify-between gap-3 w-full">
                      <div>
                        {showInitiativeTimer && (
                          <div
                            style={{ color: bubblePalette.nameColor }}
                            onClick={isRunningTimer ? () => cancelCurrentInitiative(true) : undefined}
                            className={`inline-flex items-center gap-1 text-[11px] font-medium tabular-nums select-none ${
                              isRunningTimer ? 'cursor-pointer' : ''
                            }`}
                            title={
                              isFrozenTimer
                                ? 'Auto-initiative countdown stopped'
                                : 'Auto-initiative countdown (Click to stop)'
                            }
                          >
                            <Timer size={11} />
                            <span>{displayedTimerSec}s</span>
                            {isFrozenTimer && (
                              <span className="ml-0.5 opacity-75 font-normal">stopped</span>
                            )}
                          </div>
                        )}
                      </div>
                      {hasVariants && (
                        <div className="flex items-center gap-1.5 text-xs leading-relaxed select-none bg-[#231e30] hover:bg-[#2a2438] border border-[#ffffff18] rounded-full px-2.5 py-0.5 shadow-md transition-all text-text-secondary">
                          {hasPrev && (
                            <button
                              type="button"
                              onClick={() => handlePrevVariant(turn)}
                              disabled={isGenerating}
                              className="flex items-center justify-center p-0.5 hover:text-accent transition-colors cursor-pointer disabled:opacity-40"
                              title="Previous version"
                            >
                              <ChevronLeft size={13} strokeWidth={2.5} />
                            </button>
                          )}
                          <span className="font-sans text-xs font-semibold text-text-primary tabular-nums px-1 inline-flex items-center leading-relaxed">
                            {isGenerating ? `${currentIndex + 1}/${total}...` : `${currentIndex + 1}/${total}`}
                          </span>
                          {hasNext && (
                            <button
                              type="button"
                              onClick={() => handleNextVariant(turn)}
                              disabled={isGenerating}
                              className="flex items-center justify-center p-0.5 hover:text-accent transition-colors cursor-pointer disabled:opacity-40"
                              title={currentIndex === total - 1 && canGenerateMore ? "Generate new variant" : "Next version"}
                            >
                              {isGenerating ? (
                                <RefreshCw size={11} className="animate-spin" />
                              ) : (
                                <ChevronRight size={13} strokeWidth={2.5} />
                              )}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
              </div>
            </motion.div>
          );
        });
        })()}
        </div>
        </MotionConfig>
      </div>

      <div className="px-4 pt-3 pb-0 shrink-0 relative h-[72px] flex justify-center">
        <div className="absolute bottom-4 w-[calc(100%-2rem)] max-w-[620px] bg-[#231c30]/90 backdrop-blur-xl border border-[#ffffff18] shadow-2xl rounded-3xl flex items-end p-2 gap-2 z-20 transition-all duration-75">
          {(() => {
            const isComposerEmpty = input.length === 0;
            return (
              <>
                <textarea 
                  ref={textareaRef}
                  value={input}
                  rows={1}
                  onChange={e => {
                    if (typingTimerRef.current) {
                      clearInterval(typingTimerRef.current);
                      typingTimerRef.current = null;
                    }
                    setInput(e.target.value);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      if (isComposerEmpty) {
                        if (hasCompletedFirstAgentReply) {
                          handleSkip();
                        }
                      } else {
                        handleSend();
                      }
                    }
                  }}
                  placeholder={isPredicting ? "Predicting user response..." : "Type a message..."}
                  className="flex-1 bg-transparent border-none outline-none px-4 py-2 text-xs leading-relaxed text-text-primary placeholder:text-text-secondary resize-none overflow-y-auto max-h-[148px] min-h-[36px] font-sans"
                />
                
                <button 
                  type="button"
                  onClick={handleImpersonateMe} 
                  disabled={!connected || isPredicting}
                  className={`p-2 mb-0.5 rounded-full transition-all flex items-center justify-center shrink-0 ${
                    connected && !isPredicting
                      ? 'text-accent hover:bg-white/10 cursor-pointer' 
                      : 'text-text-secondary/30 opacity-30 cursor-not-allowed'
                  }`}
                  title={connected ? (isPredicting ? "Predicting user response..." : "Impersonate Me") : "Impersonate Me (Only available during live stream)"}
                >
                  <Sparkles size={20} className={isPredicting ? "animate-spin text-accent" : ""} />
                </button>
                
                <button 
                  type="button"
                  onClick={isComposerEmpty ? handleSkip : handleSend} 
                  disabled={isComposerEmpty ? (!connected || !session || isSkipping || !hasCompletedFirstAgentReply) : !input.trim()} 
                  className="p-2 mb-0.5 text-[#1e1a29] bg-accent hover:bg-accent/90 rounded-full transition-colors disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed shrink-0"
                  title={
                    isComposerEmpty
                      ? (!connected
                          ? 'Skip (Only available during live stream)'
                          : !hasCompletedFirstAgentReply
                            ? 'Skip (Available after the first agent reply finishes)'
                            : 'Skip')
                      : 'Send'
                  }
                  aria-label={isComposerEmpty ? 'Skip' : 'Send'}
                >
                  {isComposerEmpty ? <SkipForward size={20} /> : <Send size={20} />}
                </button>
              </>
            );
          })()}
        </div>
      </div>
    </div>
  );
}
