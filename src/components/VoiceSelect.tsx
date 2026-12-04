import React, { useState, useRef, useEffect } from 'react';
import { Play, Pause, ChevronDown, ChevronUp, AudioLines } from 'lucide-react';
import {
  getSharedAudioContext,
  loadAudioBuffer,
  setCachedAudioBuffer,
} from '../lib/audioClips';
import { isGemini4LiveModel } from '../lib/thinking';

export interface FemaleVoice {
  name: string;
  word: string;
  desc: string;
  gemini4LiveOnly?: boolean;
}

export const FEMALE_VOICES: FemaleVoice[] = [
  { name: 'Zephyr', word: 'bright', desc: 'Bright, Higher Pitch' },
  { name: 'Kore', word: 'firm', desc: 'Firm, Middle Pitch' },
  { name: 'Leda', word: 'youthful', desc: 'Youthful, Higher Pitch' },
  { name: 'Aoede', word: 'breezy', desc: 'Breezy, Middle Pitch' },
  { name: 'Callirrhoe', word: 'casual', desc: 'Casual, Middle Pitch' },
  { name: 'Autonoe', word: 'bright', desc: 'Bright, Middle Pitch' },
  { name: 'Despina', word: 'smooth', desc: 'Smooth, Middle Pitch' },
  { name: 'Erinome', word: 'clear', desc: 'Clear, Middle Pitch' },
  { name: 'Laomedeia', word: 'upbeat', desc: 'Upbeat, Higher Pitch' },
  { name: 'Achernar', word: 'soft', desc: 'Soft, Higher Pitch' },
  { name: 'Gacrux', word: 'mature', desc: 'Mature, Middle Pitch' },
  { name: 'Pulcherrima', word: 'queer', desc: 'Queer, Middle Pitch' },
  { name: 'Sulafat', word: 'warm', desc: 'Warm, Middle Pitch' },
];

export const GEMINI_4_LIVE_FEMALE_VOICES: FemaleVoice[] = [
  { name: 'Cleo', word: 'warm', desc: 'Warm and engaging, Med-high pitch', gemini4LiveOnly: true },
  { name: 'Enya', word: 'direct', desc: 'Direct and professional, Medium pitch', gemini4LiveOnly: true },
  { name: 'Fola', word: 'friendly', desc: 'Clear and friendly, Medium pitch', gemini4LiveOnly: true },
  { name: 'Hali', word: 'calm', desc: 'Calm and comforting, Med-high pitch', gemini4LiveOnly: true },
  { name: 'Jori', word: 'warm', desc: 'Warm and approachable, Med-low pitch', gemini4LiveOnly: true },
  { name: 'Kira', word: 'confident', desc: 'Cool and confident, Medium pitch', gemini4LiveOnly: true },
  { name: 'Lora', word: 'friendly', desc: 'Clear and friendly, Medium pitch', gemini4LiveOnly: true },
  { name: 'Lumi', word: 'warm', desc: 'Warm and approachable, Low pitch', gemini4LiveOnly: true },
  { name: 'Nika', word: 'warm', desc: 'Warm and approachable, Medium pitch', gemini4LiveOnly: true },
  { name: 'Nyla', word: 'direct', desc: 'Direct and professional, Med-high pitch', gemini4LiveOnly: true },
  { name: 'Rina', word: 'gentle', desc: 'Gentle and relaxed, Medium pitch', gemini4LiveOnly: true },
  { name: 'Sami', word: 'confident', desc: 'Cool and confident, Low pitch', gemini4LiveOnly: true },
  { name: 'Sola', word: 'gentle', desc: 'Gentle and relaxed, Very high pitch', gemini4LiveOnly: true },
  { name: 'Tari', word: 'confident', desc: 'Confident and clear, Medium pitch', gemini4LiveOnly: true },
  { name: 'Tavi', word: 'intimate', desc: 'Quiet and intimate, Med-high pitch', gemini4LiveOnly: true },
  { name: 'Tova', word: 'soothing', desc: 'Resonant and soothing, Med-low pitch', gemini4LiveOnly: true },
  { name: 'Veda', word: 'warm', desc: 'Warm and approachable, High pitch', gemini4LiveOnly: true },
  { name: 'Zali', word: 'empathetic', desc: 'Warm and empathetic, Medium pitch', gemini4LiveOnly: true },
  { name: 'Zuri', word: 'natural', desc: 'Natural and clear, Medium pitch', gemini4LiveOnly: true },
];

export const ALL_FEMALE_VOICES: FemaleVoice[] = [
  ...FEMALE_VOICES,
  ...GEMINI_4_LIVE_FEMALE_VOICES,
];

export function getVoicesForModel(modelId?: string): FemaleVoice[] {
  return isGemini4LiveModel(modelId) ? ALL_FEMALE_VOICES : FEMALE_VOICES;
}

export function normalizeVoiceForModel(modelId: string | undefined, voiceName?: string): string {
  const available = getVoicesForModel(modelId);
  const match = available.find(
    (v) => v.name.toLowerCase() === (voiceName || '').trim().toLowerCase()
  );
  return match ? match.name : available[0].name;
}

interface VoiceSelectProps {
  value: string;
  onChange: (voiceName: string) => void;
  model?: string;
  compact?: boolean;
}

export function VoiceSelect({ value, onChange, model, compact = false }: VoiceSelectProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [playingVoice, setPlayingVoice] = useState<string | null>(null);
  const [lastLinePerVoice, setLastLinePerVoice] = useState<Record<string, number>>({});
  
  const containerRef = useRef<HTMLDivElement>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const currentTokenRef = useRef<number>(0);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      stopAudio();
    };
  }, []);

  const stopAudio = () => {
    currentTokenRef.current++;
    if (activeSourceRef.current) {
      try {
        activeSourceRef.current.stop();
        activeSourceRef.current.disconnect();
      } catch (e) {
        // Ignore stop errors
      }
      activeSourceRef.current = null;
    }
    setPlayingVoice(null);
  };

  const playVoiceLine = async (v: FemaleVoice, lineNum: number) => {
    const token = ++currentTokenRef.current;
    setPlayingVoice(v.name);

    try {
      const ctx = getSharedAudioContext();
      const staticUrl = `/audio/previews/${v.name.toLowerCase()}_${lineNum}.webm?v=20261202v2`;
      let audioBuffer: AudioBuffer;

      try {
        audioBuffer = await loadAudioBuffer(staticUrl);
      } catch (fetchErr) {
        // Fallback to server endpoint if static file is loading or missing
        const lineTexts = [
          `This is ${v.name}`,
          `Do you want to hear my ${v.word} voice?`,
          `<ugh> hey babe? <groan> <heavy breath> oh yeah...`
        ];
        const fallbackRes = await fetch('/api/gemini/preview-line', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: lineTexts[lineNum - 1],
            voiceName: v.name,
            model: v.gemini4LiveOnly ? 'gemini-4-live' : model,
          })
        });
        if (!fallbackRes.ok) throw new Error('Fallback failed');
        const fbArrayBuffer = await fallbackRes.arrayBuffer();
        audioBuffer = await ctx.decodeAudioData(fbArrayBuffer);
        setCachedAudioBuffer(staticUrl, audioBuffer);
      }

      // If user stopped playback or pressed another voice while loading
      if (token !== currentTokenRef.current) {
        return;
      }

      const source = ctx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(ctx.destination);

      source.onended = () => {
        if (activeSourceRef.current === source) {
          activeSourceRef.current = null;
          setPlayingVoice(null);
        }
      };

      activeSourceRef.current = source;
      source.start(0);

    } catch (err) {
      console.error('Audio playback error:', err);
      if (token === currentTokenRef.current) {
        setPlayingVoice(null);
      }
    }
  };

  const handleTogglePreview = (v: FemaleVoice, e: React.MouseEvent) => {
    e.stopPropagation();

    // If currently playing this voice, stop instantly and turn back into play button
    if (playingVoice === v.name) {
      stopAudio();
      return;
    }

    // Stop any other currently playing preview
    stopAudio();

    // Determine line to play: cycles 1 -> 2 -> 3 -> 1
    const currentLine = lastLinePerVoice[v.name] || 0;
    const nextLine = (currentLine % 3) + 1;
    setLastLinePerVoice(prev => ({ ...prev, [v.name]: nextLine }));

    playVoiceLine(v, nextLine);
  };

  const availableVoices = getVoicesForModel(model);
  const selectedVoice =
    availableVoices.find(v => v.name.toLowerCase() === (value || '').toLowerCase()) ||
    availableVoices[0];

  return (
    <div ref={containerRef} className="relative w-full select-none">
      {/* Hidden standard select element for accessibility & selector targeting */}
      <select 
        value={selectedVoice.name} 
        onChange={e => onChange(e.target.value)}
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
      >
        {availableVoices.map(v => (
          <option key={v.name} value={v.name}>
            {v.name} - {v.desc}
          </option>
        ))}
      </select>

      {/* Styled Custom Trigger Button (matching attached screenshot image_fe6c63db.png) */}
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className={`w-full ${compact ? 'h-[34px] px-3' : 'h-[42px] px-3.5'} bg-[#231c30]/90 hover:bg-[#2b223b] border ${
          isOpen ? 'border-accent shadow-[0_0_15px_rgba(168,218,181,0.2)]' : 'border-white/15'
        } rounded-xl flex items-center justify-between text-left transition-all duration-150 cursor-pointer group`}
      >
        <div className={`flex items-center ${compact ? 'gap-2' : 'gap-2.5'} min-w-0`}>
          <AudioLines size={compact ? 15 : 18} className="text-accent shrink-0 opacity-90 group-hover:opacity-100 transition-opacity" />
          <div className={`min-w-0 truncate ${compact ? 'leading-4' : 'leading-5'}`}>
            <span className={`${compact ? 'text-xs' : 'text-sm'} font-semibold text-text-primary tracking-wide`}>
              {selectedVoice.name}
            </span>
            <span className={`${compact ? 'ml-1.5 text-[10px]' : 'ml-2.5 text-[11px]'} text-text-secondary/70 hidden sm:inline`}>
              ({selectedVoice.desc.split(',')[0]})
            </span>
          </div>
        </div>
        <div className="text-text-secondary group-hover:text-text-primary transition-colors ml-2 shrink-0">
          {isOpen ? <ChevronUp size={compact ? 14 : 16} /> : <ChevronDown size={compact ? 14 : 16} />}
        </div>
      </button>

      {/* Dropdown Menu (matching attached screenshot image_fe6c63db.png & image2_e1bb5c2e.png) */}
      {isOpen && (
        <div className={`absolute ${compact ? 'right-0 min-w-full w-[256px]' : 'left-0 right-0'} top-full mt-1.5 z-50 bg-[#1e172a]/95 backdrop-blur-2xl border border-white/20 rounded-2xl shadow-[0_16px_50px_rgba(0,0,0,0.7)] p-1.5 max-h-[300px] overflow-y-auto flex flex-col gap-1 transition-all duration-150 animate-in fade-in slide-in-from-top-1`}>
          {availableVoices.map((v, idx) => {
            const isSelected = selectedVoice.name.toLowerCase() === v.name.toLowerCase();
            const isPlaying = playingVoice === v.name;
            const showGemini4Divider = v.gemini4LiveOnly && !availableVoices[idx - 1]?.gemini4LiveOnly;

            return (
              <React.Fragment key={v.name}>
                {showGemini4Divider && (
                  <div className="my-1 border-t border-white/10" />
                )}
                <div
                  onClick={() => {
                    onChange(v.name);
                    setIsOpen(false);
                  }}
                  className={`flex items-center justify-between gap-3 px-3 py-2 rounded-xl transition-all cursor-pointer group ${
                    isSelected
                      ? 'bg-accent/15 border border-accent/40 shadow-sm'
                      : 'hover:bg-white/10 border border-transparent'
                  }`}
                >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  {/* Circular Play / Stop Button */}
                  <button
                    type="button"
                    onClick={(e) => handleTogglePreview(v, e)}
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 border transition-all ${
                      isPlaying
                        ? 'border-accent text-accent bg-accent/20 ring-2 ring-accent/30 shadow-[0_0_10px_rgba(168,218,181,0.4)]'
                        : 'border-white/30 text-text-secondary hover:border-accent hover:text-accent hover:bg-white/10'
                    }`}
                    title={isPlaying ? "Stop preview" : "Play preview line"}
                  >
                    {isPlaying ? (
                      <Pause size={11} fill="currentColor" />
                    ) : (
                      <Play size={10} fill="currentColor" className="ml-0.5" />
                    )}
                  </button>

                  {/* Voice Name & Pitch Description */}
                  <div className="flex flex-col min-w-0">
                    <span className={`text-[13px] font-semibold tracking-wide ${
                      isSelected ? 'text-accent' : 'text-text-primary group-hover:text-white'
                    }`}>
                      {v.name}
                    </span>
                    <span className="text-[11px] text-text-secondary/80 truncate">
                      {v.desc}
                    </span>
                  </div>
                </div>

                {isSelected && (
                  <div className="w-1.5 h-1.5 rounded-full bg-accent shrink-0 mr-1 shadow-[0_0_6px_#a8dab5]" />
                )}
                </div>
              </React.Fragment>
            );
          })}
        </div>
      )}
    </div>
  );
}
