import React, { createContext, useContext, useState, useRef, useCallback, useEffect, ReactNode } from 'react';
import { useAppState } from './state';
import { AudioStreamer } from './audio-streamer';
import { AudioRecorder } from './audio-recorder';
import { connectLiveSession, ClientLiveSession } from './live-client';
import {
  buildThinkingConfig,
  isGemini4LiveModel,
  normalizeLiveModelId,
  normalizeThinkingLevelForModel,
  usesTurnBufferedLiveAudio,
} from './thinking';
import { getPersonaById, getPersonaName } from './presets';
import { resolveActiveAvatarContextParts } from './imageUtils';
import {
  playLoopGuardSound,
  playSnapbackIndicatorSound,
  playToolSfxSound,
  preloadLoopGuardSound,
  preloadSnapbackIndicatorSound,
  preloadToolSfxSound,
} from './audioClips';
import {
  DEFAULT_REPLY_BLACKLIST_THRESHOLD,
  applySnapbackToText,
  findReplyBlacklistMatch,
  pickSnapbackReplacementText,
  trimTextBeforeCompletedSentence,
} from './replyBlacklist';
import type { SnapbackFxMeta } from './types';
import {
  detectAndRemoveConsecutiveLoop,
  getUnsummarizedAgedTurns,
  partitionTurnsForContext,
} from './stability';

function matchesVoiceKeywordPhrase(transcript: string, keywordConfig: string): boolean {
  const normalizedTranscript = transcript
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!normalizedTranscript) return false;

  const phrases = keywordConfig
    .split(/[,\n]+/)
    .map((p) =>
      p
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter(Boolean);

  return phrases.some((phrase) => {
    const escaped = phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return new RegExp(`(?:^|\\s)${escaped}(?:$|\\s)`, 'u').test(normalizedTranscript);
  });
}

function mergeBase64PcmChunks(chunks: string[]): string {
  if (chunks.length === 0) return '';
  if (chunks.length === 1) return chunks[0];

  const decoded = chunks.map((b64) => {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  });

  const totalLength = decoded.reduce((sum, arr) => sum + arr.length, 0);
  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const arr of decoded) {
    merged.set(arr, offset);
    offset += arr.length;
  }

  let binary = '';
  const SLICE_SIZE = 8192;
  for (let i = 0; i < merged.length; i += SLICE_SIZE) {
    binary += String.fromCharCode(...merged.subarray(i, i + SLICE_SIZE));
  }
  return btoa(binary);
}

interface IdleAudioChunk {
  base64: string;
  rms: number;
}

function extractSpeechUtterancePreRoll(buffer: IdleAudioChunk[]): string[] {
  if (buffer.length === 0) return [];

  const rmsSorted = buffer.map((c) => c.rms).sort((a, b) => a - b);
  const rawNoiseFloor = rmsSorted[Math.floor(rmsSorted.length * 0.25)] ?? 0.002;
  const noiseFloor = Math.max(0.001, Math.min(0.012, rawNoiseFloor));
  const speechThreshold = Math.max(0.0045, noiseFloor * 2.1);

  let lastSpeechIdx = -1;
  for (let i = buffer.length - 1; i >= 0; i--) {
    if (buffer[i].rms >= speechThreshold) {
      lastSpeechIdx = i;
      break;
    }
  }

  if (lastSpeechIdx === -1) {
    return buffer.slice(-30).map((c) => c.base64);
  }

  // Walk backward through continuous speech, bridging brief natural pauses (< ~1.8s = 14 chunks)
  let utteranceStartIdx = lastSpeechIdx;
  let consecutiveSilence = 0;
  for (let i = lastSpeechIdx - 1; i >= 0; i--) {
    if (buffer[i].rms >= speechThreshold) {
      utteranceStartIdx = i;
      consecutiveSilence = 0;
    } else {
      consecutiveSilence += 1;
      if (consecutiveSilence >= 14) {
        break;
      }
    }
  }

  const startIdx = Math.max(0, utteranceStartIdx - 5);
  const endIdx = Math.min(buffer.length, lastSpeechIdx + 6);
  return buffer.slice(startIdx, endIdx).map((c) => c.base64);
}

interface LiveAPIContextType {
  connected: boolean;
  connecting: boolean;
  connect: () => Promise<void>;
  disconnect: () => void;
  session: ClientLiveSession | null;
  getUserAnalyser: () => AnalyserNode | null;
  getAgentAnalyser: () => AnalyserNode | null;
  isAgentAudioPlaying: boolean;
  isAgentMuted: boolean;
  toggleAgentMuted: () => void;
  setAgentMuted: (muted: boolean) => void;
  isUserMuted: boolean;
  toggleUserMuted: () => void;
  setUserMuted: (muted: boolean) => void;
  agentReplyFinishedAt: number | null;
  isUserSpeaking: boolean;
  markTurnForSilentRefresh: () => void;
  triggerSilentRefresh: () => Promise<void>;
  reinforcePersona: () => Promise<void>;
  isReinforcing: boolean;
  anchorStatus: 'idle' | 'queued' | 'reinforcing' | 'anchored';
  summarizeAgedMemoryNow: (force?: boolean) => Promise<{ ok: boolean; error?: string }>;
  streamedAudioSeconds: number;
  clearAgentReplyFinished: () => void;
}

const LiveAPIContext = createContext<LiveAPIContextType | undefined>(undefined);

export function LiveAPIProvider({ children }: { children: ReactNode }) {
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [sessionState, setSessionState] = useState<ClientLiveSession | null>(null);
  const [isAgentAudioPlaying, setIsAgentAudioPlaying] = useState(false);
  const [isAgentMuted, setIsAgentMuted] = useState(false);
  const [isUserMuted, setIsUserMuted] = useState(false);
  const [agentReplyFinishedAt, setAgentReplyFinishedAt] = useState<number | null>(null);
  const [isUserSpeaking, setIsUserSpeaking] = useState(false);
  const [isReinforcing, setIsReinforcing] = useState(false);
  const [anchorStatus, setAnchorStatus] = useState<'idle' | 'queued' | 'reinforcing' | 'anchored'>('idle');
  const [streamedAudioSeconds, setStreamedAudioSeconds] = useState(0);

  const sessionRef = useRef<ClientLiveSession | null>(null);
  const audioStreamerRef = useRef<AudioStreamer | null>(null);
  const audioRecorderRef = useRef<AudioRecorder | null>(null);
  const currentAudioDataRef = useRef<string[]>([]);
  const currentUserAudioDataRef = useRef<string[]>([]);
  const isRecordingUserTurnRef = useRef<boolean>(false);
  const currentUserTurnIdRef = useRef<string | null>(null);
  const idleUserAudioRollingBufferRef = useRef<IdleAudioChunk[]>([]);
  const isTurnBufferedModelRef = useRef<boolean>(false);
  const speechChunksInTurnRef = useRef<number>(0);
  const lastSpeechChunkIdxRef = useRef<number>(-1);

  const isAgentStreamingRef = useRef<boolean>(false);
  const isAgentAudioPlayingRef = useRef<boolean>(false);
  const isAgentMutedRef = useRef<boolean>(false);
  const isUserMutedRef = useRef<boolean>(false);
  const isUserSpeakingRef = useRef<boolean>(false);
  const micSpeechStreakRef = useRef<number>(0);
  const micSilenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioCompletionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSilentRefreshRef = useRef<boolean>(false);
  const isSilentRefreshingRef = useRef<boolean>(false);
  const isSummarizingRef = useRef<boolean>(false);
  const pendingSteerNoteRef = useRef<string | null>(null);
  const pendingAnchorReasonRef = useRef<string | null>(null);
  const anchorFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionResumptionHandleRef = useRef<string | null>(null);
  const capturedScreenClipTurnIdsRef = useRef<Set<string>>(new Set());
  const streamedAudioChunksRef = useRef<number>(0);
  const supersedeActiveConnRef = useRef<(() => void) | null>(null);
  const handledVoiceResetTurnIdsRef = useRef<Set<string>>(new Set());
  const consecutiveRefusalRef = useRef<{ spotKey: string; count: number }>({ spotKey: '', count: 0 });
  const pendingSnapbackContinueRef = useRef<boolean>(false);
  const pendingSnapbackOrphanDeletedRef = useRef<boolean>(false);
  const pendingEmitReplyFinishedOnRefreshRef = useRef<boolean>(false);
  const commitTurnBufferedUserAudioRef = useRef<() => void>(() => {});

  const setAgentAudioPlayingState = useCallback((playing: boolean) => {
    isAgentAudioPlayingRef.current = playing;
    setIsAgentAudioPlaying(playing);
  }, []);

  const setAgentMuted = useCallback((muted: boolean) => {
    isAgentMutedRef.current = muted;
    setIsAgentMuted(muted);
    audioStreamerRef.current?.setMuted(muted);
  }, []);

  const toggleAgentMuted = useCallback(() => {
    setAgentMuted(!isAgentMutedRef.current);
  }, [setAgentMuted]);

  const clearMicSilenceTimer = useCallback(() => {
    if (micSilenceTimerRef.current) {
      clearTimeout(micSilenceTimerRef.current);
      micSilenceTimerRef.current = null;
    }
  }, []);

  const setUserSpeakingState = useCallback(
    (speaking: boolean) => {
      if (!speaking) {
        clearMicSilenceTimer();
      }
      isUserSpeakingRef.current = speaking;
      setIsUserSpeaking(speaking);
      if (
        !speaking &&
        pendingSilentRefreshRef.current &&
        !isAgentStreamingRef.current &&
        !isAgentAudioPlayingRef.current &&
        !isSilentRefreshingRef.current
      ) {
        pendingSilentRefreshRef.current = false;
        void silentRefreshSessionRef.current();
      }
    },
    [clearMicSilenceTimer]
  );

  const setUserMuted = useCallback(
    (muted: boolean) => {
      isUserMutedRef.current = muted;
      setIsUserMuted(muted);
      audioRecorderRef.current?.setMuted(muted);
      if (muted) {
        micSpeechStreakRef.current = 0;
        if (isTurnBufferedModelRef.current && isRecordingUserTurnRef.current) {
          commitTurnBufferedUserAudioRef.current();
        } else {
          if (isUserSpeakingRef.current) {
            setUserSpeakingState(false);
          }
          if (!isTurnBufferedModelRef.current && sessionRef.current) {
            try {
              sessionRef.current.sendRealtimeInput({ audioStreamEnd: true });
            } catch {}
          }
        }
      }
    },
    [setUserSpeakingState]
  );

  const toggleUserMuted = useCallback(() => {
    setUserMuted(!isUserMutedRef.current);
  }, [setUserMuted]);

  const clearAudioCompletionTimer = useCallback(() => {
    if (audioCompletionTimerRef.current) {
      clearTimeout(audioCompletionTimerRef.current);
      audioCompletionTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearAudioCompletionTimer();
      clearMicSilenceTimer();
      if (anchorFeedbackTimerRef.current) {
        clearTimeout(anchorFeedbackTimerRef.current);
      }
    };
  }, [clearAudioCompletionTimer, clearMicSilenceTimer]);

  const markTurnForSilentRefresh = useCallback(() => {
    pendingSilentRefreshRef.current = true;
  }, []);

  const clearAgentReplyFinished = useCallback(() => {
    setAgentReplyFinishedAt(null);
  }, []);

  const attachScreenClipToUserTurn = useCallback((turnId: string | null | undefined) => {
    if (!turnId || capturedScreenClipTurnIdsRef.current.has(turnId)) return;
    if (typeof (window as any).__getLatestScreenShareClip !== 'function') return;
    if (capturedScreenClipTurnIdsRef.current.size > 200) {
      capturedScreenClipTurnIdsRef.current.clear();
    }
    capturedScreenClipTurnIdsRef.current.add(turnId);
    (window as any)
      .__getLatestScreenShareClip()
      .then((clip: string | null) => {
        if (!clip) return;
        const s = useAppState.getState();
        if (s.turns.some((t) => t.id === turnId)) {
          s.updateTurn(turnId, { video: clip });
        }
      })
      .catch(() => {});
  }, []);

  const finalizeActiveStreamingUserTurn = useCallback(() => {
    if (
      isTurnBufferedModelRef.current ||
      (!isRecordingUserTurnRef.current && !currentUserTurnIdRef.current)
    ) {
      return;
    }
    const state = useAppState.getState();
    const targetId = currentUserTurnIdRef.current;
    const userTurn = targetId
      ? state.turns.find((t) => t.id === targetId)
      : [...state.turns].reverse().find((t) => t.role === 'user');

    if (userTurn) {
      state.updateTurn(userTurn.id, {
        isFinal: true,
        audioData: [...currentUserAudioDataRef.current],
      });
      attachScreenClipToUserTurn(userTurn.id);
    }
    isRecordingUserTurnRef.current = false;
    setUserSpeakingState(false);
    currentUserTurnIdRef.current = null;
    currentUserAudioDataRef.current = [];
    idleUserAudioRollingBufferRef.current = [];
  }, [attachScreenClipToUserTurn, setUserSpeakingState]);

  const summarizeAgedMemoryNow = useCallback(
    async (force: boolean = false): Promise<{ ok: boolean; error?: string }> => {
      if (isSummarizingRef.current) {
        return { ok: true };
      }
      const state = useAppState.getState();
      if (state.storyMemory.isEnabled === false) {
        return { ok: true };
      }
      if (state.storyMemory.isLockedByUser && !force) {
        return { ok: true };
      }

      const { agedTurns } = partitionTurnsForContext(
        state.turns,
        state.stabilityConfig.verbatimTurnWindow
      );
      const unsummarized = getUnsummarizedAgedTurns(agedTurns, state.storyMemory);
      if (unsummarized.length === 0) {
        return { ok: true };
      }
      if (!force && unsummarized.length < 4) {
        return { ok: true };
      }

      isSummarizingRef.current = true;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), force ? 12000 : 5000);

      try {
        const activePersona = getPersonaById(state.template);
        const personaName = activePersona?.name || getPersonaName(state.template);
        const res = await fetch('/api/gemini/summarize-memory', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            personaName,
            userName: state.userName,
            systemPrompt: state.systemPrompt,
            existingSummary: state.storyMemory.summary,
            turnsToMerge: unsummarized.map((t) => ({
              id: t.id,
              role: t.role,
              name: t.name,
              text: t.text,
            })),
          }),
        });
        if (!res.ok) {
          const errPayload = await res.json().catch(() => ({}));
          throw new Error(errPayload?.error || `Memory compaction failed (${res.status})`);
        }
        const data = await res.json();
        const latestAged = agedTurns[agedTurns.length - 1];
        if (typeof data.summary === 'string' && data.summary.trim()) {
          useAppState.getState().setStoryMemory({
            summary: data.summary.trim(),
            summarizedUpToTurnId: latestAged?.id || state.storyMemory.summarizedUpToTurnId,
            summarizedTurnCount: agedTurns.length,
            updatedAt: data.updatedAt || new Date().toISOString(),
            isLockedByUser: state.storyMemory.isLockedByUser,
          });
        }
        return { ok: true };
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          console.warn('Story memory compaction skipped:', err);
        }
        return { ok: false, error: err?.message || 'Memory compaction failed' };
      } finally {
        clearTimeout(timeoutId);
        isSummarizingRef.current = false;
      }
    },
    []
  );

  const buildSessionSetup = useCallback((isSilentRefresh: boolean) => {
    const state = useAppState.getState();

    const sessionModel = normalizeLiveModelId(state.model);
    const sessionThinkingLevel = normalizeThinkingLevelForModel(sessionModel, state.thinkingLevel);

    const liveModel = sessionModel;
    const isExtendedThinkingModel = liveModel === 'gemini-3.8-live-extended-thinking';
    const isGemini4Live = isGemini4LiveModel(liveModel);
    const requiresNonBlockingTools =
      isExtendedThinkingModel ||
      (isGemini4Live && sessionThinkingLevel !== 'none' && sessionThinkingLevel !== 'minimal');

    const functionDeclarations = state.tools
      .filter((t) => t.isEnabled)
      .map((t) => {
        const hasProps =
          t.parameters &&
          t.parameters.properties &&
          Object.keys(t.parameters.properties).length > 0;
        return {
          name: t.name,
          description: t.description,
          ...(requiresNonBlockingTools ? { behavior: 'NON_BLOCKING' } : {}),
          ...(hasProps ? { parameters: t.parameters } : {}),
        };
      });

    const { recentTurns: completedTurns } = partitionTurnsForContext(
      state.turns,
      state.stabilityConfig.verbatimTurnWindow
    );

    let historyContextText = '';
    let pendingUserTurn: any = null;

    if (completedTurns.length > 0) {
      const lastTurn = completedTurns[completedTurns.length - 1];
      if (!isSilentRefresh && lastTurn.role === 'user') {
        pendingUserTurn = lastTurn;
        const previousTurns = completedTurns.slice(0, completedTurns.length - 1);
        if (previousTurns.length > 0) {
          const formattedLines: string[] = [];
          previousTurns.forEach((t) => {
            const speaker = t.role === 'user' ? 'User' : 'Agent';
            const text = t.text || (t.role === 'agent' ? '(Interrupted)' : '(Audio)');
            if (formattedLines.length > 0 && formattedLines[formattedLines.length - 1].startsWith(`${speaker}:`)) {
              formattedLines[formattedLines.length - 1] += ` ${text}`;
            } else {
              formattedLines.push(`${speaker}: ${text}`);
            }
          });
          historyContextText = `\n\n=== RECENT CONVERSATION HISTORY ===\n${formattedLines.join('\n')}\n===================================`;
        }
      } else {
        const formattedLines: string[] = [];
        completedTurns.forEach((t) => {
          const speaker = t.role === 'user' ? 'User' : 'Agent';
          const text = t.text || (t.role === 'agent' ? '(Interrupted)' : '(Audio)');
          if (formattedLines.length > 0 && formattedLines[formattedLines.length - 1].startsWith(`${speaker}:`)) {
            formattedLines[formattedLines.length - 1] += ` ${text}`;
          } else {
            formattedLines.push(`${speaker}: ${text}`);
          }
        });
        historyContextText = `\n\n=== RECENT CONVERSATION HISTORY ===\n${formattedLines.join('\n')}\n===================================`;
      }
    }

    let storyMemoryDirective = '';
    if (state.storyMemory.isEnabled !== false && state.storyMemory.summary.trim()) {
      storyMemoryDirective = `\n\n=== LONG-TERM STORY & CONTINUITY MEMORY ===\n${state.storyMemory.summary.trim()}\n=============================================`;
    }

    let varietyDirective = '';
    const avoidList = state.avoidOpeners || [];
    const customSteer = pendingSteerNoteRef.current;
    if (avoidList.length > 0 || customSteer) {
      const openerListText =
        avoidList.length > 0
          ? `Do NOT begin replies with repetitive expressions or phrases such as: ${avoidList.map((o) => `"${o}"`).join(', ')}. `
          : '';
      varietyDirective = `\n\n=== DELIVERY & VARIETY STEERING ===\n${openerListText}${customSteer ? `${customSteer} ` : ''}Vary your opening words, pacing, and vocal delivery naturally while staying 100% true to your persona.\n===================================`;
    }

    let openingDirective = '';
    if (!isSilentRefresh && state.isOpeningMessageEnabled && completedTurns.length === 0) {
      const customMessage = (state.openingMessage || '').trim();
      if (customMessage) {
        openingDirective = `\n\n=== OPENING MESSAGE DIRECTIVE ===\nYou speak first immediately upon call connection. Say the following opening message VERBATIM to start the conversation, with no preamble: "${customMessage}"\n=================================`;
      } else {
        openingDirective = `\n\n=== OPENING MESSAGE DIRECTIVE ===\nYou speak first immediately upon call connection. Begin the conversation and greet the user in character.\n=================================`;
      }
    }

    let pronunciationDirective = '';
    const activePronunciations = (state.pronunciations || []).filter(
      (rule) => rule.phrase.trim() && rule.pronunciation.trim()
    );
    if (activePronunciations.length > 0) {
      const rulesList = activePronunciations
        .map((rule) => `- "${rule.phrase.trim()}" -> pronounce as "${rule.pronunciation.trim()}"`)
        .join('\n');
      pronunciationDirective = `\n\n=== PRONUNCIATION OVERRIDES ===\nWhenever you speak any of the following words or phrases aloud (case-insensitive), pronounce them strictly according to the phonetic spelling provided:\n${rulesList}\n===============================`;
    }

    const thinkingConfig = buildThinkingConfig(
      sessionModel,
      state.thinkingLevel
    );

    return {
      state,
      sessionModel,
      sessionThinkingLevel,
      liveModel,
      isExtendedThinkingModel,
      pendingUserTurn,
      completedTurns,
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: state.voice },
          },
        },
        contextWindowCompression: {
          slidingWindow: {},
        },
        sessionResumption: {},
        ...(thinkingConfig ? { thinkingConfig } : {}),
        ...(isGemini4Live && state.isProactiveVideoEnabled
          ? {
              proactivity: {
                proactiveAudio: true,
                proactiveVideo: true,
              },
            }
          : {}),
        systemInstruction: {
          parts: [
            {
              text: `User Name: ${state.userName}\n${
                state.isUserInfoEnabled ? `User Info: ${state.userInfo}\n\n` : ''
              }${state.systemPrompt}${storyMemoryDirective}${historyContextText}${openingDirective}${pronunciationDirective}${varietyDirective}`,
            },
          ],
        },
        tools: functionDeclarations.length > 0 ? [{ functionDeclarations }] : undefined,
        outputAudioTranscription: {},
        inputAudioTranscription: {},
      },
    };
  }, []);

  const silentRefreshSessionRef = useRef<() => Promise<void>>(async () => {});

  const commitTurnBufferedUserAudio = useCallback(() => {
    clearMicSilenceTimer();
    if (!isRecordingUserTurnRef.current) return;

    const capturedTurnId = currentUserTurnIdRef.current;
    const rawChunks = currentUserAudioDataRef.current;
    const speechChunksCount = speechChunksInTurnRef.current;
    const lastSpeechIdx = lastSpeechChunkIdxRef.current;

    isRecordingUserTurnRef.current = false;
    currentUserTurnIdRef.current = null;
    currentUserAudioDataRef.current = [];
    idleUserAudioRollingBufferRef.current = [];
    speechChunksInTurnRef.current = 0;
    lastSpeechChunkIdxRef.current = -1;
    micSpeechStreakRef.current = 0;
    setUserSpeakingState(false);

    if (speechChunksCount < 2 || rawChunks.length === 0) {
      if (capturedTurnId) {
        useAppState.getState().removeTurn(capturedTurnId);
      }
      return;
    }

    const trimEndIdx =
      lastSpeechIdx >= 0 ? Math.min(rawChunks.length, lastSpeechIdx + 3) : rawChunks.length;
    const trimmedChunks = rawChunks.slice(0, trimEndIdx);
    if (trimmedChunks.length === 0) {
      if (capturedTurnId) {
        useAppState.getState().removeTurn(capturedTurnId);
      }
      return;
    }

    const mergedPcmBase64 = mergeBase64PcmChunks(trimmedChunks);
    if (!mergedPcmBase64) {
      if (capturedTurnId) {
        useAppState.getState().removeTurn(capturedTurnId);
      }
      return;
    }

    streamedAudioChunksRef.current += trimmedChunks.length;
    setStreamedAudioSeconds(Math.round(streamedAudioChunksRef.current * 0.128));

    if (capturedTurnId) {
      useAppState.getState().updateTurn(capturedTurnId, {
        isFinal: true,
        audioData: trimmedChunks,
      });
      attachScreenClipToUserTurn(capturedTurnId);
    }

    sessionRef.current?.sendClientContent({
      turns: [
        {
          role: 'user',
          parts: [
            {
              inlineData: {
                mimeType: 'audio/pcm;rate=16000',
                data: mergedPcmBase64,
              },
            },
          ],
        },
      ],
      turnComplete: true,
    });

    fetch('/api/gemini/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audioBase64: mergedPcmBase64,
        sampleRate: 16000,
      }),
    })
      .then(async (res) => {
        if (!res.ok) {
          throw new Error(`Transcribe failed (${res.status})`);
        }
        return res.json();
      })
      .then((data) => {
        const cleanText = typeof data?.text === 'string' ? data.text.trim() : '';
        const state = useAppState.getState();
        if (capturedTurnId && state.turns.some((t) => t.id === capturedTurnId)) {
          state.updateTurn(capturedTurnId, {
            text: cleanText || '(Audio)',
            isFinal: true,
          });
        }

        if (
          state.isVoiceCommandsEnabled &&
          cleanText &&
          capturedTurnId &&
          !handledVoiceResetTurnIdsRef.current.has(capturedTurnId) &&
          matchesVoiceKeywordPhrase(cleanText, state.voiceCommandHardReset)
        ) {
          handledVoiceResetTurnIdsRef.current.add(capturedTurnId);
          clearAudioCompletionTimer();
          isAgentStreamingRef.current = false;
          pendingSilentRefreshRef.current = false;
          setAgentAudioPlayingState(false);
          setAgentReplyFinishedAt(null);
          setUserSpeakingState(false);
          audioStreamerRef.current?.stop();
          currentAudioDataRef.current = [];
          isRecordingUserTurnRef.current = false;
          currentUserTurnIdRef.current = null;
          currentUserAudioDataRef.current = [];
          idleUserAudioRollingBufferRef.current = [];
          speechChunksInTurnRef.current = 0;
          lastSpeechChunkIdxRef.current = -1;

          supersedeActiveConnRef.current?.();
          supersedeActiveConnRef.current = null;

          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('voice-command-reset-chat'));
          }
          void silentRefreshSessionRef.current();
        }
      })
      .catch((err) => {
        console.warn('Turn-buffered audio transcription failed:', err);
        const state = useAppState.getState();
        if (capturedTurnId && state.turns.some((t) => t.id === capturedTurnId)) {
          state.updateTurn(capturedTurnId, {
            text: '(Audio)',
            isFinal: true,
          });
        }
      });
  }, [clearAudioCompletionTimer, clearMicSilenceTimer, setAgentAudioPlayingState, setUserSpeakingState]);

  commitTurnBufferedUserAudioRef.current = commitTurnBufferedUserAudio;

  const openManagedSession = useCallback(
    async (isSilentRefresh: boolean) => {
      const setup = buildSessionSetup(isSilentRefresh);
      isTurnBufferedModelRef.current = usesTurnBufferedLiveAudio(setup.liveModel);
      const activePersona = getPersonaById(setup.state.template);
      const personaName = activePersona?.name || getPersonaName(setup.state.template);
      const avatarContext = await resolveActiveAvatarContextParts({
        personaName,
        personaAvatar: activePersona?.avatar,
        isPersonaAvatarContextEnabled: setup.state.isPersonaAvatarContextEnabled,
        userName: setup.state.userName,
        userAvatar: setup.state.userAvatar,
        isUserAvatarContextEnabled: setup.state.isUserAvatarContextEnabled,
      });

      if (avatarContext.systemAwarenessNote && setup.config.systemInstruction?.parts?.[0]) {
        setup.config.systemInstruction.parts[0].text += avatarContext.systemAwarenessNote;
      }

      let isSuperseded = false;
      let needTurnSeparator = false;
      const previousSession = sessionRef.current;

      const scheduleAudioCompletionCheck = () => {
        clearAudioCompletionTimer();
        const check = () => {
          if (isSuperseded || isAgentStreamingRef.current) return;
          const remainingMs = audioStreamerRef.current?.getRemainingPlaybackMs() ?? 0;
          if (remainingMs > 0) {
            audioCompletionTimerRef.current = setTimeout(check, Math.min(120, remainingMs + 20));
          } else {
            audioCompletionTimerRef.current = null;
            setAgentAudioPlayingState(false);
            if (!isUserSpeakingRef.current) {
              setAgentReplyFinishedAt(Date.now());
            }
            if (
              pendingSilentRefreshRef.current &&
              !isUserSpeakingRef.current &&
              !isRecordingUserTurnRef.current
            ) {
              pendingSilentRefreshRef.current = false;
              void silentRefreshSessionRef.current();
            }
          }
        };
        check();
      };

      const sessionPromise = connectLiveSession({
        model: setup.liveModel,
        config: setup.config,
        callbacks: {
          onopen: () => {
            if (isSuperseded) return;

            // Supersede any older live WebSocket session cleanly without toggling connected state
            const prevSupersede = supersedeActiveConnRef.current;
            supersedeActiveConnRef.current = () => {
              isSuperseded = true;
            };
            if (isSilentRefresh && prevSupersede) {
              prevSupersede();
            }

            setConnected(true);
            setConnecting(false);

            sessionPromise.then((session) => {
              if (isSuperseded) {
                try {
                  session.close();
                } catch (e) {}
                return;
              }
              sessionRef.current = session;
              setSessionState(session);

              if (isSilentRefresh && previousSession && previousSession !== session) {
                try {
                  previousSession.close();
                } catch (e) {}
              }

              if (isSilentRefresh) {
                streamedAudioChunksRef.current = 0;
                setStreamedAudioSeconds(0);
                pendingSteerNoteRef.current = null;
                const reasonLabel = pendingAnchorReasonRef.current || 'Context Refresh';
                pendingAnchorReasonRef.current = null;
                useAppState.getState().setLiveTokenMetrics(null);
                useAppState.getState().setAnchorTelemetry({
                  lastReanchorAt: Date.now(),
                  turnsSinceLastAnchor: 0,
                  lastAutoAnchorReason: reasonLabel,
                });

                if (pendingSnapbackContinueRef.current) {
                  pendingSnapbackContinueRef.current = false;
                  const orphanDeleted = pendingSnapbackOrphanDeletedRef.current;
                  pendingSnapbackOrphanDeletedRef.current = false;
                  pendingEmitReplyFinishedOnRefreshRef.current = false;
                  session.sendClientContent({
                    turns: [
                      {
                        role: 'user',
                        parts: [
                          ...avatarContext.liveParts,
                          {
                            text: orphanDeleted
                              ? '[System: Respond directly to the user in character naturally without acknowledging this note.]'
                              : '[System: Continue speaking in character seamlessly from your last words without repeating them or acknowledging this note.]',
                          },
                        ],
                      },
                    ],
                    turnComplete: true,
                  });
                } else {
                  if (avatarContext.liveParts.length > 0) {
                    session.sendClientContent({
                      turns: [{ role: 'user', parts: avatarContext.liveParts }],
                      turnComplete: false,
                    });
                  }
                  if (pendingEmitReplyFinishedOnRefreshRef.current) {
                    pendingEmitReplyFinishedOnRefreshRef.current = false;
                    if (!isUserSpeakingRef.current) {
                      setAgentReplyFinishedAt(Date.now());
                    }
                  }
                }
              }

              if (!isSilentRefresh) {
                streamedAudioChunksRef.current = 0;
                setStreamedAudioSeconds(0);
                if (setup.pendingUserTurn) {
                  const parts: any[] = [...avatarContext.liveParts];
                  if (setup.pendingUserTurn.text) {
                    parts.push({ text: setup.pendingUserTurn.text });
                  } else {
                    parts.push({ text: '(Audio)' });
                  }
                  session.sendClientContent({
                    turns: [{ role: 'user', parts }],
                    turnComplete: true,
                  });
                } else if (setup.state.isOpeningMessageEnabled && setup.completedTurns.length === 0) {
                  const customMessage = (setup.state.openingMessage || '').trim();
                  if (customMessage) {
                    session.sendClientContent({
                      turns: [
                        {
                          role: 'user',
                          parts: [
                            ...avatarContext.liveParts,
                            {
                              text: `[System: The call has just connected. Speak first now and say your opening message verbatim: "${customMessage}"]`,
                            },
                          ],
                        },
                      ],
                      turnComplete: true,
                    });
                  } else {
                    session.sendClientContent({
                      turns: [
                        {
                          role: 'user',
                          parts: [
                            ...avatarContext.liveParts,
                            {
                              text: `[System: The call has just connected. Speak first now and begin the conversation in character.]`,
                            },
                          ],
                        },
                      ],
                      turnComplete: true,
                    });
                  }
                } else if (avatarContext.liveParts.length > 0) {
                  session.sendClientContent({
                    turns: [{ role: 'user', parts: avatarContext.liveParts }],
                    turnComplete: false,
                  });
                }

                audioRecorderRef.current?.start((base64, rms) => {
                  if (isUserMutedRef.current) return;
                  const isSoftSpeechChunk = rms >= 0.009;
                  const isClearSpeechChunk = rms >= 0.022;

                  if (isTurnBufferedModelRef.current) {
                    if (isRecordingUserTurnRef.current) {
                      currentUserAudioDataRef.current.push(base64);
                      if (isSoftSpeechChunk) {
                        speechChunksInTurnRef.current += 1;
                        lastSpeechChunkIdxRef.current = currentUserAudioDataRef.current.length - 1;
                        clearMicSilenceTimer();
                        micSilenceTimerRef.current = setTimeout(() => {
                          micSilenceTimerRef.current = null;
                          commitTurnBufferedUserAudioRef.current();
                        }, 850);
                      }
                      // Safety cap at ~57s per discrete turn
                      if (currentUserAudioDataRef.current.length >= 450) {
                        commitTurnBufferedUserAudioRef.current();
                      }
                    } else {
                      idleUserAudioRollingBufferRef.current.push({ base64, rms });
                      if (idleUserAudioRollingBufferRef.current.length > 16) {
                        idleUserAudioRollingBufferRef.current.shift();
                      }

                      if (
                        (!isAgentAudioPlayingRef.current && !isAgentStreamingRef.current) ||
                        isAgentMutedRef.current
                      ) {
                        const hadPriorSoftChunk = micSpeechStreakRef.current > 0;
                        if (isClearSpeechChunk) {
                          micSpeechStreakRef.current += 2;
                        } else if (isSoftSpeechChunk) {
                          micSpeechStreakRef.current += 1;
                        } else {
                          micSpeechStreakRef.current = 0;
                        }

                        if (micSpeechStreakRef.current >= 2) {
                          micSpeechStreakRef.current = 0;
                          const preRoll = idleUserAudioRollingBufferRef.current
                            .slice(-10)
                            .map((c) => c.base64);
                          idleUserAudioRollingBufferRef.current = [];
                          currentUserAudioDataRef.current = preRoll;
                          speechChunksInTurnRef.current = hadPriorSoftChunk ? 2 : 1;
                          lastSpeechChunkIdxRef.current = preRoll.length - 1;
                          isRecordingUserTurnRef.current = true;
                          setAgentReplyFinishedAt(null);
                          setUserSpeakingState(true);

                          const newTurnId = 'user-voice-' + Date.now();
                          currentUserTurnIdRef.current = newTurnId;
                          useAppState.getState().addTurn({
                            id: newTurnId,
                            role: 'user',
                            text: '…',
                            isFinal: false,
                            audioData: [...preRoll],
                          });

                          clearMicSilenceTimer();
                          micSilenceTimerRef.current = setTimeout(() => {
                            micSilenceTimerRef.current = null;
                            commitTurnBufferedUserAudioRef.current();
                          }, 850);
                        }
                      } else {
                        micSpeechStreakRef.current = 0;
                      }
                    }
                    return;
                  }

                  sessionRef.current?.sendRealtimeInput({
                    audio: { mimeType: 'audio/pcm;rate=16000', data: base64 },
                  });
                  streamedAudioChunksRef.current += 1;
                  if (streamedAudioChunksRef.current % 15 === 0) {
                    setStreamedAudioSeconds(Math.round(streamedAudioChunksRef.current * 0.128));
                  }
                  if (isRecordingUserTurnRef.current) {
                    currentUserAudioDataRef.current.push(base64);
                  } else {
                    idleUserAudioRollingBufferRef.current.push({ base64, rms });
                    if (idleUserAudioRollingBufferRef.current.length > 160) {
                      idleUserAudioRollingBufferRef.current.shift();
                    }
                  }

                  // Local microphone voice activity detection so Initiative stops immediately when user starts talking
                  if (!isAgentAudioPlayingRef.current && !isAgentStreamingRef.current) {
                    if (isSoftSpeechChunk) {
                      micSpeechStreakRef.current += 1;
                    } else {
                      micSpeechStreakRef.current = 0;
                    }

                    if (isClearSpeechChunk || micSpeechStreakRef.current >= 2) {
                      setAgentReplyFinishedAt(null);
                      if (!isUserSpeakingRef.current) {
                        setUserSpeakingState(true);
                      }
                      clearMicSilenceTimer();
                      micSilenceTimerRef.current = setTimeout(() => {
                        micSilenceTimerRef.current = null;
                        if (!isRecordingUserTurnRef.current) {
                          setUserSpeakingState(false);
                        }
                      }, 900);
                    }
                  } else {
                    micSpeechStreakRef.current = 0;
                  }
                });
              }
            });
          },
          onclose: () => {
            if (isSuperseded) return;
            clearAudioCompletionTimer();
            isAgentStreamingRef.current = false;
            pendingSilentRefreshRef.current = false;
            setConnected(false);
            setConnecting(false);
            setAgentAudioPlayingState(false);
            setAgentMuted(false);
            setUserMuted(false);
            setAgentReplyFinishedAt(null);
            setUserSpeakingState(false);
            micSpeechStreakRef.current = 0;
            setSessionState(null);
            audioStreamerRef.current?.stop();
            audioRecorderRef.current?.stop();
            if (isRecordingUserTurnRef.current && currentUserTurnIdRef.current && isTurnBufferedModelRef.current) {
              useAppState.getState().removeTurn(currentUserTurnIdRef.current);
            }
            isRecordingUserTurnRef.current = false;
            currentUserTurnIdRef.current = null;
            currentUserAudioDataRef.current = [];
            idleUserAudioRollingBufferRef.current = [];
            speechChunksInTurnRef.current = 0;
            lastSpeechChunkIdxRef.current = -1;
            isTurnBufferedModelRef.current = false;
            needTurnSeparator = false;
            const s = useAppState.getState();
            const lastTurn = s.turns[s.turns.length - 1];
            if (lastTurn?.role === 'agent' && !lastTurn.isFinal) {
              s.updateLastTurn({
                isFinal: true,
                ...(lastTurn.thinkingText ? { thinkingText: lastTurn.thinkingText.trim() } : {}),
              });
            }
          },
          onerror: (err) => {
            if (isSuperseded) return;
            console.error('Live API Error:', err);
            if (isSilentRefresh) return;
            clearAudioCompletionTimer();
            isAgentStreamingRef.current = false;
            pendingSilentRefreshRef.current = false;
            setConnecting(false);
            setConnected(false);
            setAgentAudioPlayingState(false);
            setAgentMuted(false);
            setUserMuted(false);
            setAgentReplyFinishedAt(null);
            setUserSpeakingState(false);
            micSpeechStreakRef.current = 0;
            setSessionState(null);
            if (isRecordingUserTurnRef.current && currentUserTurnIdRef.current && isTurnBufferedModelRef.current) {
              useAppState.getState().removeTurn(currentUserTurnIdRef.current);
            }
            isRecordingUserTurnRef.current = false;
            currentUserTurnIdRef.current = null;
            currentUserAudioDataRef.current = [];
            idleUserAudioRollingBufferRef.current = [];
            speechChunksInTurnRef.current = 0;
            lastSpeechChunkIdxRef.current = -1;
            isTurnBufferedModelRef.current = false;
            useAppState.getState().addTurn({
              role: 'system',
              text: `Live API Error: ${(err as any)?.message || String(err) || 'Connection failed'}`,
              isFinal: true,
            });
          },
          onmessage: (msg: any) => {
            if (isSuperseded) return;

            if (msg.usageMetadata) {
              const um = msg.usageMetadata;
              const promptTokenCount = Number(um.promptTokenCount ?? 0);
              const responseTokenCount = Number(um.responseTokenCount ?? 0);
              const thoughtsTokenCount = Number(um.thoughtsTokenCount ?? 0);
              const totalTokenCount = Number(
                um.totalTokenCount ?? (promptTokenCount + responseTokenCount + thoughtsTokenCount)
              );
              const resolvedTotal = totalTokenCount || promptTokenCount;
              if (resolvedTotal > 0 || promptTokenCount > 0) {
                const s = useAppState.getState();
                s.setLiveTokenMetrics({
                  promptTokenCount,
                  responseTokenCount,
                  thoughtsTokenCount,
                  totalTokenCount: resolvedTotal,
                  updatedAt: Date.now(),
                });
                if (
                  s.stabilityConfig.autoRollingRefresh &&
                  resolvedTotal >= s.stabilityConfig.rollingRefreshThreshold &&
                  !pendingSilentRefreshRef.current
                ) {
                  pendingSilentRefreshRef.current = true;
                  pendingAnchorReasonRef.current = 'Rolling Token Refresh';
                }
              }
            }

            if (msg.sessionResumptionUpdate?.resumable && msg.sessionResumptionUpdate?.newHandle) {
              sessionResumptionHandleRef.current = msg.sessionResumptionUpdate.newHandle;
            }

            if (msg.goAway) {
              pendingAnchorReasonRef.current = 'Session Renewal';
              if (
                !isAgentStreamingRef.current &&
                !isAgentAudioPlayingRef.current &&
                !isUserSpeakingRef.current &&
                !isRecordingUserTurnRef.current
              ) {
                pendingSilentRefreshRef.current = false;
                void silentRefreshSessionRef.current();
              } else {
                pendingSilentRefreshRef.current = true;
              }
            }

            if (msg.serverContent) {
              const {
                modelTurn,
                interrupted,
                turnComplete,
                inputTranscription,
                outputTranscription,
              } = msg.serverContent;

              if (interrupted) {
                clearAudioCompletionTimer();
                isAgentStreamingRef.current = false;
                setAgentAudioPlayingState(false);
                setAgentReplyFinishedAt(null);
                audioStreamerRef.current?.stop();
                currentAudioDataRef.current = [];
                needTurnSeparator = false;
                finalizeActiveStreamingUserTurn();
                const state = useAppState.getState();
                const lastTurn = state.turns[state.turns.length - 1];
                if (lastTurn?.role === 'agent' && !lastTurn.isFinal) {
                  state.updateLastTurn({
                    isFinal: true,
                    ...(lastTurn.thinkingText ? { thinkingText: lastTurn.thinkingText.trim() } : {}),
                  });
                }
                if (pendingSilentRefreshRef.current) {
                  pendingSilentRefreshRef.current = false;
                  silentRefreshSessionRef.current();
                }
              }

              if (inputTranscription) {
                const incomingChunk = inputTranscription.text || '';
                const hasTranscriptContent = incomingChunk.trim().length > 0;
                if (!isRecordingUserTurnRef.current && (hasTranscriptContent || currentUserTurnIdRef.current)) {
                  isRecordingUserTurnRef.current = true;
                  clearMicSilenceTimer();
                  setUserSpeakingState(true);
                  setAgentReplyFinishedAt(null);
                  currentUserAudioDataRef.current = extractSpeechUtterancePreRoll(
                    idleUserAudioRollingBufferRef.current
                  );
                  idleUserAudioRollingBufferRef.current = [];
                }

                const state = useAppState.getState();
                const existingTurn = currentUserTurnIdRef.current
                  ? state.turns.find((t) => t.id === currentUserTurnIdRef.current)
                  : null;

                let activeUserTurnId: string | null = null;
                let updatedTranscript = '';

                if (existingTurn) {
                  activeUserTurnId = existingTurn.id;
                  updatedTranscript = existingTurn.text + incomingChunk;
                  state.updateTurn(existingTurn.id, {
                    text: updatedTranscript,
                    audioData: [...currentUserAudioDataRef.current],
                  });
                } else {
                  const lastTurn = state.turns[state.turns.length - 1];
                  if (lastTurn?.role === 'user' && !lastTurn.isFinal) {
                    currentUserTurnIdRef.current = lastTurn.id;
                    activeUserTurnId = lastTurn.id;
                    updatedTranscript = lastTurn.text + incomingChunk;
                    state.updateTurn(lastTurn.id, {
                      text: updatedTranscript,
                      audioData: [...currentUserAudioDataRef.current],
                    });
                  } else if (hasTranscriptContent) {
                    const newTurnId = 'user-voice-' + Date.now();
                    currentUserTurnIdRef.current = newTurnId;
                    activeUserTurnId = newTurnId;
                    updatedTranscript = incomingChunk;
                    state.addTurn({
                      id: newTurnId,
                      role: 'user',
                      text: updatedTranscript,
                      isFinal: false,
                      audioData: [...currentUserAudioDataRef.current],
                    });
                  }
                }

                if (
                  state.isVoiceCommandsEnabled &&
                  activeUserTurnId &&
                  !handledVoiceResetTurnIdsRef.current.has(activeUserTurnId) &&
                  matchesVoiceKeywordPhrase(updatedTranscript, state.voiceCommandHardReset)
                ) {
                  handledVoiceResetTurnIdsRef.current.add(activeUserTurnId);
                  clearAudioCompletionTimer();
                  isAgentStreamingRef.current = false;
                  pendingSilentRefreshRef.current = false;
                  setAgentAudioPlayingState(false);
                  setAgentReplyFinishedAt(null);
                  setUserSpeakingState(false);
                  audioStreamerRef.current?.stop();
                  currentAudioDataRef.current = [];
                  isRecordingUserTurnRef.current = false;
                  currentUserTurnIdRef.current = null;
                  currentUserAudioDataRef.current = [];
                  idleUserAudioRollingBufferRef.current = [];
                  needTurnSeparator = false;

                  supersedeActiveConnRef.current?.();
                  supersedeActiveConnRef.current = null;

                  if (typeof window !== 'undefined') {
                    window.dispatchEvent(new CustomEvent('voice-command-reset-chat'));
                  }
                  silentRefreshSessionRef.current();
                  return;
                }

                if (inputTranscription.finished) {
                  const latestUserTurn = [...useAppState.getState().turns]
                    .reverse()
                    .find((t) => t.role === 'user');
                  attachScreenClipToUserTurn(
                    activeUserTurnId || currentUserTurnIdRef.current || latestUserTurn?.id
                  );
                }
              }

              if (modelTurn) {
                isAgentStreamingRef.current = true;
                clearAudioCompletionTimer();
                setAgentReplyFinishedAt(null);

                finalizeActiveStreamingUserTurn();

                const audioParts = modelTurn.parts?.filter((p: any) =>
                  p.inlineData?.mimeType?.startsWith('audio/pcm')
                );
                if (audioParts && audioParts.length > 0) {
                  setAgentAudioPlayingState(true);
                  audioParts.forEach((p: any) => {
                    if (p.inlineData?.data) {
                      audioStreamerRef.current?.addPCM16(p.inlineData.data);
                      currentAudioDataRef.current.push(p.inlineData.data);
                    }
                  });
                }

                const thoughtParts = modelTurn.parts?.filter((p: any) => p.thought && p.text);
                const combinedThoughts = thoughtParts?.map((p: any) => p.text).join('');
                if (combinedThoughts) {
                  const state = useAppState.getState();
                  const lastTurn = state.turns[state.turns.length - 1];
                  if (lastTurn?.role === 'agent' && !lastTurn.isFinal) {
                    state.updateLastTurn({
                      thinkingText: (lastTurn.thinkingText || '') + combinedThoughts,
                      thinkingModel: lastTurn.thinkingModel || setup.sessionModel,
                      thinkingLevel: lastTurn.thinkingLevel || setup.sessionThinkingLevel,
                    });
                  } else {
                    state.addTurn({
                      role: 'agent',
                      thinkingText: combinedThoughts,
                      thinkingModel: setup.sessionModel,
                      thinkingLevel: setup.sessionThinkingLevel,
                      isFinal: false,
                      text: '',
                    });
                  }
                }
              }

              if (outputTranscription) {
                isAgentStreamingRef.current = true;
                clearAudioCompletionTimer();
                setAgentReplyFinishedAt(null);

                finalizeActiveStreamingUserTurn();

                const state = useAppState.getState();
                const lastTurn = state.turns[state.turns.length - 1];
                const chunkText = outputTranscription.text || '';
                const isUpdatingAgentTurn = Boolean(lastTurn?.role === 'agent' && !lastTurn.isFinal);
                const separator =
                  isUpdatingAgentTurn &&
                  needTurnSeparator &&
                  lastTurn.text &&
                  chunkText &&
                  !/\s$/.test(lastTurn.text) &&
                  !/^\s/.test(chunkText)
                    ? ' '
                    : '';
                const candidateText = (isUpdatingAgentTurn ? lastTurn.text + separator : '') + chunkText;

                const blacklistMatch = findReplyBlacklistMatch(
                  candidateText,
                  state.replyBlacklist?.phrases || []
                );

                if (blacklistMatch) {
                  clearAudioCompletionTimer();
                  isAgentStreamingRef.current = false;
                  pendingSilentRefreshRef.current = false;
                  setAgentAudioPlayingState(false);
                  setAgentReplyFinishedAt(null);
                  audioStreamerRef.current?.stop();
                  currentAudioDataRef.current = [];
                  needTurnSeparator = false;

                  supersedeActiveConnRef.current?.();
                  supersedeActiveConnRef.current = null;
                  isSuperseded = true;
                  sessionPromise
                    .then((s) => {
                      try {
                        s.close();
                      } catch (e) {}
                    })
                    .catch(() => {});

                  const trimmedText = trimTextBeforeCompletedSentence(
                    candidateText,
                    blacklistMatch.matchIndex
                  );

                  const priorTurns = isUpdatingAgentTurn
                    ? state.turns.slice(0, -1)
                    : state.turns;
                  const userTurns = priorTurns.filter((t) => t.role === 'user');
                  const lastUser = userTurns[userTurns.length - 1];
                  const spotKey = `${lastUser?.id || 'start'}:${userTurns.length}`;

                  const prevTracker = consecutiveRefusalRef.current;
                  const nextCount = (prevTracker.spotKey === spotKey ? prevTracker.count : 0) + 1;
                  consecutiveRefusalRef.current = { spotKey, count: nextCount };

                  const threshold = state.replyBlacklist?.consecutiveThreshold ?? DEFAULT_REPLY_BLACKLIST_THRESHOLD;

                  if (nextCount < threshold) {
                    if (trimmedText) {
                      if (isUpdatingAgentTurn) {
                        state.updateLastTurn({
                          text: trimmedText,
                          isFinal: true,
                          audioData: undefined,
                          snapbackFx: undefined,
                        });
                      } else {
                        state.addTurn({
                          role: 'agent',
                          text: trimmedText,
                          isFinal: true,
                        });
                      }
                    } else if (isUpdatingAgentTurn) {
                      state.removeTurn(lastTurn.id);
                    }

                    pendingSnapbackContinueRef.current = false;
                    pendingSnapbackOrphanDeletedRef.current = false;
                    pendingEmitReplyFinishedOnRefreshRef.current = Boolean(trimmedText);
                    void silentRefreshSessionRef.current();
                    return;
                  }

                  // Threshold reached: escalate according to configured recovery mode
                  consecutiveRefusalRef.current = { spotKey, count: 0 };

                  if (state.replyBlacklist?.recoveryMode === 'snapback') {
                    const soundOn = Boolean(state.replyBlacklist.snapbackSoundEnabled);
                    if (soundOn) {
                      playSnapbackIndicatorSound();
                    }
                    const snapbackTextValue = pickSnapbackReplacementText(state.replyBlacklist);
                    const snapbackReply = applySnapbackToText(
                      trimmedText,
                      snapbackTextValue
                    );
                    const cleanPre = trimmedText.trim();
                    const cleanSnap = snapbackTextValue.trim();
                    const isOrphanedSnapback =
                      cleanPre.length === 0 &&
                      cleanSnap.length > 0 &&
                      snapbackReply.trim() === cleanSnap;
                    const shouldDeleteOrphaned =
                      Boolean(state.replyBlacklist.snapbackDeleteOrphaned) &&
                      isOrphanedSnapback;
                    const snapbackFx: SnapbackFxMeta | undefined =
                      soundOn && cleanSnap && !shouldDeleteOrphaned
                        ? {
                            id: `sb-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                            start: cleanPre ? cleanPre.length + 1 : 0,
                            end: snapbackReply.length,
                            triggeredAt: Date.now(),
                          }
                        : undefined;

                    if (isUpdatingAgentTurn) {
                      state.updateLastTurn({
                        text: snapbackReply,
                        isFinal: true,
                        audioData: undefined,
                        snapbackFx,
                      });
                      if (shouldDeleteOrphaned) {
                        state.removeTurn(lastTurn.id);
                      }
                    } else if (!shouldDeleteOrphaned) {
                      state.addTurn({
                        role: 'agent',
                        text: snapbackReply,
                        isFinal: true,
                        snapbackFx,
                      });
                    }

                    const autoContinue = Boolean(state.replyBlacklist.snapbackAutoContinue);
                    pendingSnapbackContinueRef.current = autoContinue;
                    pendingSnapbackOrphanDeletedRef.current = autoContinue && shouldDeleteOrphaned;
                    pendingEmitReplyFinishedOnRefreshRef.current =
                      !autoContinue && !shouldDeleteOrphaned;
                    void silentRefreshSessionRef.current();
                    return;
                  }

                  // Auto-Regenerate mode
                  let targetTurnId = '';
                  if (isUpdatingAgentTurn) {
                    targetTurnId = lastTurn.id;
                    state.updateLastTurn({
                      text: trimmedText,
                      isFinal: true,
                      audioData: undefined,
                      snapbackFx: undefined,
                    });
                  } else {
                    targetTurnId = 'agent-regen-' + Date.now();
                    state.addTurn({
                      id: targetTurnId,
                      role: 'agent',
                      text: trimmedText,
                      isFinal: true,
                    });
                  }

                  if (typeof window !== 'undefined') {
                    window.dispatchEvent(
                      new CustomEvent('reply-blacklist-auto-regenerate', {
                        detail: { turnId: targetTurnId },
                      })
                    );
                  }
                  return;
                }

                const isSubTurnFinal =
                  Boolean(outputTranscription.finished) &&
                  msg.serverContent.interactionStatus !== 'IN_PROGRESS';
                if (isUpdatingAgentTurn) {
                  needTurnSeparator = false;
                  state.updateLastTurn({
                    text: candidateText,
                    isFinal: isSubTurnFinal,
                    audioData: [...currentAudioDataRef.current],
                  });
                } else {
                  needTurnSeparator = false;
                  state.addTurn({
                    role: 'agent',
                    text: chunkText,
                    isFinal: isSubTurnFinal,
                    audioData: [...currentAudioDataRef.current],
                  });
                }
              }

              if (turnComplete) {
                const isStillInProgress = msg.serverContent.interactionStatus === 'IN_PROGRESS';
                if (isStillInProgress) {
                  needTurnSeparator = true;
                } else {
                  currentAudioDataRef.current = [];
                  needTurnSeparator = false;
                  isAgentStreamingRef.current = false;
                }
                finalizeActiveStreamingUserTurn();
                if (!isStillInProgress) {
                  consecutiveRefusalRef.current = { spotKey: '', count: 0 };
                  const state = useAppState.getState();
                  const lastTurn = state.turns[state.turns.length - 1];
                  if (lastTurn?.role === 'agent') {
                    let finalizedText = lastTurn.text;
                    let pendingLoopGuardTurn: {
                      removedLoopText: string;
                      replyCount: number;
                      personaName: string;
                      targetTurnIds: string[];
                    } | null = null;

                    // Configurable Loop Guard: removes longest repeated substring across N consecutive agent replies (keeping #1)
                    if (state.stabilityConfig.antiRepetitionEnabled && finalizedText.trim()) {
                      const loopResult = detectAndRemoveConsecutiveLoop(
                        state.turns,
                        lastTurn.id,
                        state.stabilityConfig.loopGuardReplyCount,
                        state.stabilityConfig.loopGuardMinChars
                      );
                      if (loopResult?.triggered) {
                        for (const u of loopResult.updates) {
                          if (u.turnId === lastTurn.id) {
                            finalizedText = u.cleanedText;
                          } else {
                            const existingTurn = state.turns.find((t) => t.id === u.turnId);
                            if (existingTurn?.variants && existingTurn.variants.length > 0) {
                              const vIdx =
                                existingTurn.currentVariantIndex ?? existingTurn.variants.length - 1;
                              const nextVariants = [...existingTurn.variants];
                              nextVariants[vIdx] = {
                                ...nextVariants[vIdx],
                                text: u.cleanedText,
                              };
                              state.updateTurn(u.turnId, {
                                text: u.cleanedText,
                                variants: nextVariants,
                              });
                            } else {
                              state.updateTurn(u.turnId, { text: u.cleanedText });
                            }
                          }
                        }

                        const nextAvoid = [
                          ...state.avoidOpeners.filter((o) => o !== loopResult.removedLoopText),
                          loopResult.removedLoopText,
                        ].slice(-4);
                        state.setAnchorTelemetry({
                          loopsBrokenCount: state.loopsBrokenCount + 1,
                          avoidOpeners: nextAvoid,
                        });
                        pendingSteerNoteRef.current = `Stop repeating "${loopResult.removedLoopText}" across consecutive replies. Formulate fresh, distinct phrasing while staying completely in character.`;
                        pendingSilentRefreshRef.current = true;
                        pendingAnchorReasonRef.current = 'Loop Guard';

                        if (state.stabilityConfig.loopGuardSoundEnabled) {
                          playLoopGuardSound();
                        }

                        const activePersona = getPersonaById(state.template);
                        const personaName =
                          activePersona?.name || getPersonaName(state.template);
                        pendingLoopGuardTurn = {
                          removedLoopText: loopResult.removedLoopText,
                          replyCount: loopResult.replyCount,
                          personaName,
                          targetTurnIds: loopResult.updates.map((u) => u.turnId),
                        };
                      }
                    }

                    state.updateLastTurn({
                      isFinal: true,
                      ...(finalizedText !== lastTurn.text ? { text: finalizedText } : {}),
                      ...(lastTurn.thinkingText
                        ? { thinkingText: lastTurn.thinkingText.trim() }
                        : {}),
                    });

                    if (pendingLoopGuardTurn) {
                      state.addTurn({
                        role: 'system',
                        text: `Loop Guard removed "${pendingLoopGuardTurn.removedLoopText}" from the last ${pendingLoopGuardTurn.replyCount} consecutive replies of ${pendingLoopGuardTurn.personaName}`,
                        isFinal: true,
                        loopGuardPurge: {
                          id: `lg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
                          removedText: pendingLoopGuardTurn.removedLoopText,
                          replyCount: pendingLoopGuardTurn.replyCount,
                          personaName: pendingLoopGuardTurn.personaName,
                          targetTurnIds: pendingLoopGuardTurn.targetTurnIds,
                          triggeredAt: Date.now(),
                        },
                      });
                    }

                    const nextAnchorCount = state.turnsSinceLastAnchor + 1;
                    state.setAnchorTelemetry({ turnsSinceLastAnchor: nextAnchorCount });

                    const interval = state.stabilityConfig.autoReanchorTurnInterval;
                    if (
                      interval > 0 &&
                      nextAnchorCount >= interval &&
                      !pendingSilentRefreshRef.current
                    ) {
                      pendingSilentRefreshRef.current = true;
                      pendingAnchorReasonRef.current = 'Auto Re-Anchor';
                    }

                    // Opportunistically compact aged turns in the background via Flash
                    void summarizeAgedMemoryNow(false);

                    scheduleAudioCompletionCheck();
                  }
                }
              }
            }

            if (msg.toolCall) {
              const liveState = useAppState.getState();
              if (liveState.isToolSfxEnabled && msg.toolCall.functionCalls?.length > 0) {
                playToolSfxSound();
              }
              const responses = msg.toolCall.functionCalls.map((fc: any) => {
                liveState.addTurn({
                  role: 'system',
                  text: `Tool called: ${fc.name}`,
                  isFinal: true,
                });
                return {
                  id: fc.id,
                  name: fc.name,
                  response: { status: 'ok', message: 'Tool executed successfully.' },
                  ...(setup.isExtendedThinkingModel ? { scheduling: 'WHEN_IDLE' } : {}),
                };
              });
              sessionPromise.then((session) => {
                if (!isSuperseded) {
                  session.sendToolResponse({ functionResponses: responses });
                }
              });
            }
          },
        },
      });

      const resolvedSession = await sessionPromise;
      if (!isSuperseded) {
        sessionRef.current = resolvedSession;
        setSessionState(resolvedSession);
      }
      return resolvedSession;
    },
    [
      attachScreenClipToUserTurn,
      buildSessionSetup,
      clearAudioCompletionTimer,
      clearMicSilenceTimer,
      finalizeActiveStreamingUserTurn,
      setAgentAudioPlayingState,
      setAgentMuted,
      setUserMuted,
      setUserSpeakingState,
    ]
  );

  silentRefreshSessionRef.current = async () => {
    if (isSilentRefreshingRef.current || !sessionRef.current) return;
    isSilentRefreshingRef.current = true;
    setAnchorStatus('reinforcing');
    try {
      await summarizeAgedMemoryNow(false);
      await openManagedSession(true);
      setAnchorStatus('anchored');
      if (anchorFeedbackTimerRef.current) {
        clearTimeout(anchorFeedbackTimerRef.current);
      }
      anchorFeedbackTimerRef.current = setTimeout(() => {
        setAnchorStatus('idle');
      }, 2400);
    } catch (err) {
      console.warn('Silent live session refresh failed; continuing on current session:', err);
      setAnchorStatus('idle');
    } finally {
      isSilentRefreshingRef.current = false;
    }
  };

  const triggerSilentRefresh = useCallback(async () => {
    await silentRefreshSessionRef.current();
  }, []);

  const reinforcePersona = useCallback(async () => {
    if (!sessionRef.current || isReinforcing || isSilentRefreshingRef.current) return;
    setIsReinforcing(true);
    pendingAnchorReasonRef.current = 'Manual Reinforce';
    pendingSteerNoteRef.current =
      'Re-center strictly on your core persona instructions, visual identity, long-term story memory, and distinctive voice.';
    try {
      await summarizeAgedMemoryNow(false);
      if (
        isAgentStreamingRef.current ||
        isAgentAudioPlayingRef.current ||
        isUserSpeakingRef.current ||
        isRecordingUserTurnRef.current
      ) {
        pendingSilentRefreshRef.current = true;
        setAnchorStatus('queued');
      } else {
        await silentRefreshSessionRef.current();
      }
    } finally {
      setIsReinforcing(false);
    }
  }, [isReinforcing, summarizeAgedMemoryNow]);

  const connect = useCallback(async () => {
    if (connected || connecting) return;
    setConnecting(true);
    setAgentReplyFinishedAt(null);
    setAgentAudioPlayingState(false);
    setAgentMuted(false);
    setUserMuted(false);
    setUserSpeakingState(false);
    micSpeechStreakRef.current = 0;
    isAgentStreamingRef.current = false;
    pendingSilentRefreshRef.current = false;
    pendingSnapbackContinueRef.current = false;
    pendingSnapbackOrphanDeletedRef.current = false;
    pendingEmitReplyFinishedOnRefreshRef.current = false;
    pendingSteerNoteRef.current = null;
    pendingAnchorReasonRef.current = null;
    sessionResumptionHandleRef.current = null;
    streamedAudioChunksRef.current = 0;
    setStreamedAudioSeconds(0);
    setAnchorStatus('idle');
    useAppState.getState().setLiveTokenMetrics(null);
    consecutiveRefusalRef.current = { spotKey: '', count: 0 };

    try {
      const appState = useAppState.getState();
      if (appState.replyBlacklist?.snapbackSoundEnabled) {
        preloadSnapbackIndicatorSound();
      }
      if (appState.stabilityConfig?.loopGuardSoundEnabled) {
        preloadLoopGuardSound();
      }
      if (appState.isToolSfxEnabled) {
        preloadToolSfxSound();
      }
      const audioCtx = new AudioContext({ sampleRate: 24000 });
      audioStreamerRef.current = new AudioStreamer(audioCtx);
      audioStreamerRef.current.setMuted(isAgentMutedRef.current);
      audioRecorderRef.current = new AudioRecorder(16000);
      audioRecorderRef.current.setMuted(isUserMutedRef.current);

      await openManagedSession(false);
    } catch (err) {
      console.error(err);
      setConnecting(false);
      setConnected(false);
      setSessionState(null);
      useAppState.getState().addTurn({
        role: 'system',
        text: `Live API Connection Error: ${
          (err as any)?.message || String(err) || 'Connection failed'
        }`,
        isFinal: true,
      });
    }
  }, [
    connected,
    connecting,
    openManagedSession,
    setAgentAudioPlayingState,
    setAgentMuted,
    setUserMuted,
    setUserSpeakingState,
  ]);

  const disconnect = useCallback(() => {
    clearAudioCompletionTimer();
    clearMicSilenceTimer();
    if (anchorFeedbackTimerRef.current) {
      clearTimeout(anchorFeedbackTimerRef.current);
      anchorFeedbackTimerRef.current = null;
    }
    isAgentStreamingRef.current = false;
    pendingSilentRefreshRef.current = false;
    pendingSnapbackContinueRef.current = false;
    pendingSnapbackOrphanDeletedRef.current = false;
    pendingEmitReplyFinishedOnRefreshRef.current = false;
    pendingSteerNoteRef.current = null;
    pendingAnchorReasonRef.current = null;
    sessionResumptionHandleRef.current = null;
    consecutiveRefusalRef.current = { spotKey: '', count: 0 };
    micSpeechStreakRef.current = 0;
    streamedAudioChunksRef.current = 0;
    setStreamedAudioSeconds(0);
    setAnchorStatus('idle');
    setIsReinforcing(false);
    useAppState.getState().setLiveTokenMetrics(null);
    supersedeActiveConnRef.current?.();
    supersedeActiveConnRef.current = null;
    sessionRef.current?.close();
    sessionRef.current = null;
    setSessionState(null);
    audioStreamerRef.current?.stop();
    audioRecorderRef.current?.stop();
    if (isRecordingUserTurnRef.current && currentUserTurnIdRef.current && isTurnBufferedModelRef.current) {
      useAppState.getState().removeTurn(currentUserTurnIdRef.current);
    }
    isRecordingUserTurnRef.current = false;
    currentUserTurnIdRef.current = null;
    currentUserAudioDataRef.current = [];
    idleUserAudioRollingBufferRef.current = [];
    speechChunksInTurnRef.current = 0;
    lastSpeechChunkIdxRef.current = -1;
    isTurnBufferedModelRef.current = false;
    setConnected(false);
    setAgentAudioPlayingState(false);
    setAgentMuted(false);
    setUserMuted(false);
    setAgentReplyFinishedAt(null);
    setUserSpeakingState(false);
  }, [
    clearAudioCompletionTimer,
    clearMicSilenceTimer,
    setAgentAudioPlayingState,
    setAgentMuted,
    setUserMuted,
    setUserSpeakingState,
  ]);

  const getUserAnalyser = useCallback(() => {
    return audioRecorderRef.current?.analyserNode || null;
  }, []);

  const getAgentAnalyser = useCallback(() => {
    return audioStreamerRef.current?.analyserNode || null;
  }, []);

  return (
    <LiveAPIContext.Provider
      value={{
        connected,
        connecting,
        connect,
        disconnect,
        session: sessionState,
        getUserAnalyser,
        getAgentAnalyser,
        isAgentAudioPlaying,
        isAgentMuted,
        toggleAgentMuted,
        setAgentMuted,
        isUserMuted,
        toggleUserMuted,
        setUserMuted,
        agentReplyFinishedAt,
        isUserSpeaking,
        markTurnForSilentRefresh,
        triggerSilentRefresh,
        reinforcePersona,
        isReinforcing,
        anchorStatus,
        summarizeAgedMemoryNow,
        streamedAudioSeconds,
        clearAgentReplyFinished,
      }}
    >
      {children}
    </LiveAPIContext.Provider>
  );
}

export function useLiveAPI() {
  const context = useContext(LiveAPIContext);
  if (context === undefined) {
    throw new Error('useLiveAPI must be used within a LiveAPIProvider');
  }
  return context;
}
