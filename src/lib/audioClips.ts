let sharedAudioCtx: AudioContext | null = null;
const decodedBufferCache = new Map<string, AudioBuffer>();
const inflightDecodeCache = new Map<string, Promise<AudioBuffer>>();

export const COUNTDOWN_MIN_SEC = 1;
export const COUNTDOWN_MAX_SEC = 5;

export function getSharedAudioContext(): AudioContext {
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export async function loadAudioBuffer(url: string): Promise<AudioBuffer> {
  const cached = decodedBufferCache.get(url);
  if (cached) return cached;

  const existingPromise = inflightDecodeCache.get(url);
  if (existingPromise) return existingPromise;

  const promise = (async () => {
    const ctx = getSharedAudioContext();
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} loading ${url}`);
    }
    const arrayBuffer = await res.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer);
    decodedBufferCache.set(url, decoded);
    return decoded;
  })().finally(() => {
    inflightDecodeCache.delete(url);
  });

  inflightDecodeCache.set(url, promise);
  return promise;
}

export function getCachedAudioBuffer(url: string): AudioBuffer | undefined {
  return decodedBufferCache.get(url);
}

export function setCachedAudioBuffer(url: string, buffer: AudioBuffer): void {
  decodedBufferCache.set(url, buffer);
}

export function getCountdownAudioUrl(voiceName: string, second: number): string {
  const safeVoice = (voiceName || 'Zephyr').trim().toLowerCase();
  return `/audio/countdown/${safeVoice}_${second}.webm`;
}

export function preloadCountdownAudioForVoice(voiceName: string): void {
  if (typeof window === 'undefined') return;
  for (let sec = COUNTDOWN_MIN_SEC; sec <= COUNTDOWN_MAX_SEC; sec++) {
    const url = getCountdownAudioUrl(voiceName, sec);
    loadAudioBuffer(url).catch(() => {});
  }
}

export const SNAPBACK_INDICATOR_AUDIO_URL = '/audio/snapback-indicator.webm';
export const TOOL_SFX_AUDIO_URL = '/audio/tool-sfx.webm';
export const LOOP_GUARD_SFX_AUDIO_URL = '/audio/loop-guard-sfx.webm';

function playAudioClip(url: string): void {
  if (typeof window === 'undefined') return;
  const ctx = getSharedAudioContext();

  const startBuffer = (buffer: AudioBuffer) => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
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
    .catch(() => {
      try {
        const fallbackAudio = new Audio(url);
        fallbackAudio.play().catch(() => {});
      } catch (e) {}
    });
}

export function preloadSnapbackIndicatorSound(): void {
  if (typeof window === 'undefined') return;
  loadAudioBuffer(SNAPBACK_INDICATOR_AUDIO_URL).catch(() => {});
}

export function playSnapbackIndicatorSound(): void {
  playAudioClip(SNAPBACK_INDICATOR_AUDIO_URL);
}

export function preloadToolSfxSound(): void {
  if (typeof window === 'undefined') return;
  loadAudioBuffer(TOOL_SFX_AUDIO_URL).catch(() => {});
}

export function playToolSfxSound(): void {
  playAudioClip(TOOL_SFX_AUDIO_URL);
}

export function preloadLoopGuardSound(): void {
  if (typeof window === 'undefined') return;
  loadAudioBuffer(LOOP_GUARD_SFX_AUDIO_URL).catch(() => {});
}

export function playLoopGuardSound(): void {
  playAudioClip(LOOP_GUARD_SFX_AUDIO_URL);
}
