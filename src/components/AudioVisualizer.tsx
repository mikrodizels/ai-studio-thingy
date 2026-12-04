import React, { useRef, useEffect, useState } from 'react';
import { useLiveAPI } from '../lib/useLiveAPI';
import { useAppState } from '../lib/state';
import { getAllPersonas } from '../lib/presets';
import { hexToRgba, resolvePersonaColors } from '../lib/colors';
import { Volume2, VolumeX, Mic, MicOff, Radio } from 'lucide-react';

export function AudioVisualizer() {
  const {
    connected,
    getUserAnalyser,
    getAgentAnalyser,
    isAgentMuted,
    toggleAgentMuted,
    isUserMuted,
    toggleUserMuted,
  } = useLiveAPI();
  const template = useAppState((s) => s.template);
  const userColors = useAppState((s) => s.userColors);
  const [personas, setPersonas] = useState(() => getAllPersonas());
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [userLevel, setUserLevel] = useState(0);
  const [agentLevel, setAgentLevel] = useState(0);

  useEffect(() => {
    const syncPersonas = () => {
      setPersonas(getAllPersonas());
    };
    window.addEventListener('persona-storage-change', syncPersonas);
    return () => {
      window.removeEventListener('persona-storage-change', syncPersonas);
    };
  }, []);

  const activePersona = personas.find((p) => p.id === template) || personas[0];
  const personaName = activePersona?.name || 'Agent';
  const personaColors = resolvePersonaColors(activePersona?.colors, activePersona?.id || template);
  const personaNameColor = personaColors.nameColor;
  const userNameColor = userColors.nameColor;
  const personaWaveColor = personaNameColor;
  const userWaveColor = userNameColor;

  const personaWaveColorRef = useRef(personaWaveColor);
  const userWaveColorRef = useRef(userWaveColor);
  const isUserMutedRef = useRef(isUserMuted);

  useEffect(() => {
    personaWaveColorRef.current = personaWaveColor;
  }, [personaWaveColor]);

  useEffect(() => {
    userWaveColorRef.current = userWaveColor;
  }, [userWaveColor]);

  useEffect(() => {
    isUserMutedRef.current = isUserMuted;
    if (isUserMuted) {
      setUserLevel(0);
    }
  }, [isUserMuted]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas ? canvas.getContext('2d') : null;

    if (!connected) {
      setUserLevel(0);
      setAgentLevel(0);
      if (canvas && ctx) {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }

    if (!canvas || !ctx) return;
    let animationId: number;

    // Fast reusable typed arrays
    const userBuffer = new Uint8Array(32);
    const agentBuffer = new Uint8Array(32);

    let phase = 0;

    const render = () => {
      animationId = requestAnimationFrame(render);
      const userAnalyser = getUserAnalyser();
      const agentAnalyser = getAgentAnalyser();

      let currentUserMax = 0;
      let currentAgentMax = 0;

      if (isUserMutedRef.current) {
        userBuffer.fill(0);
        currentUserMax = 0;
        setUserLevel(0);
      } else if (userAnalyser) {
        userAnalyser.getByteFrequencyData(userBuffer);
        let sum = 0;
        for (let i = 0; i < userBuffer.length; i++) {
          sum += userBuffer[i];
          if (userBuffer[i] > currentUserMax) currentUserMax = userBuffer[i];
        }
        setUserLevel(Math.min(100, Math.round((sum / (userBuffer.length * 255)) * 140)));
      } else {
        setUserLevel(0);
      }

      if (agentAnalyser) {
        agentAnalyser.getByteFrequencyData(agentBuffer);
        let sum = 0;
        for (let i = 0; i < agentBuffer.length; i++) {
          sum += agentBuffer[i];
          if (agentBuffer[i] > currentAgentMax) currentAgentMax = agentBuffer[i];
        }
        setAgentLevel(Math.min(100, Math.round((sum / (agentBuffer.length * 255)) * 140)));
      } else {
        setAgentLevel(0);
      }

      // Drawing to canvas
      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      phase += 0.04;

      const isAgentActive = currentAgentMax > 15;
      const isUserActive = currentUserMax > 15;

      const activePersonaHex = personaWaveColorRef.current;
      const activeUserHex = userWaveColorRef.current;

      const numBars = 24;
      const barWidth = (width - (numBars - 1) * 3) / numBars;
      const centerY = height / 2;

      for (let i = 0; i < numBars; i++) {
        const x = i * (barWidth + 3);

        // Sample agent and user frequency bins
        const agentVal = agentBuffer[i % agentBuffer.length] / 255;
        const userVal = userBuffer[i % userBuffer.length] / 255;

        // Combined height or highest active
        const activeMultiplier = isAgentActive ? agentVal : (isUserActive ? userVal : 0.08);
        const idleWave = Math.sin(phase + i * 0.3) * 0.05 + 0.08;
        const barHeight = Math.max(4, (activeMultiplier + idleWave) * (height * 0.8));

        // Color gradient based on who is speaking
        const gradient = ctx.createLinearGradient(0, centerY - barHeight / 2, 0, centerY + barHeight / 2);
        if (isAgentActive) {
          gradient.addColorStop(0, activePersonaHex);
          gradient.addColorStop(0.5, hexToRgba(activePersonaHex, 0.82));
          gradient.addColorStop(1, hexToRgba(activePersonaHex, 0.52));
        } else if (isUserActive) {
          gradient.addColorStop(0, activeUserHex);
          gradient.addColorStop(0.5, hexToRgba(activeUserHex, 0.82));
          gradient.addColorStop(1, hexToRgba(activeUserHex, 0.52));
        } else {
          gradient.addColorStop(0, hexToRgba(activePersonaHex, 0.25));
          gradient.addColorStop(1, hexToRgba(activePersonaHex, 0.12));
        }

        ctx.fillStyle = gradient;
        ctx.beginPath();
        const radius = Math.min(barWidth / 2, 2.5);
        const yTop = centerY - barHeight / 2;
        
        ctx.roundRect(x, yTop, barWidth, barHeight, radius);
        ctx.fill();
      }
    };

    render();

    return () => {
      cancelAnimationFrame(animationId);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [connected, getUserAnalyser, getAgentAnalyser]);

  return (
    <div className="bg-[#231c30]/90 border border-[#ffffff12] rounded-2xl p-3 flex flex-col gap-2 shadow-inner">
      <div className="flex items-center justify-between gap-2 text-xs text-text-secondary select-none">
        <div className="flex items-center gap-1.5 font-semibold uppercase tracking-wider text-[11px] shrink-0">
          <Radio size={13} className={connected ? "text-accent animate-pulse" : "text-text-secondary opacity-40"} />
          <span>Live Audio</span>
        </div>
        <div className="flex items-center min-w-0">
          <span
            style={{
              color: personaNameColor,
              ...(agentLevel > 10 && !(connected && isAgentMuted)
                ? { backgroundColor: hexToRgba(personaNameColor, 0.2) }
                : {}),
            }}
            className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md font-medium transition-colors border border-transparent max-w-full min-w-0 ${
              agentLevel > 10 && !(connected && isAgentMuted)
                ? 'font-semibold shadow-xs'
                : 'bg-white/5'
            }`}
            title={personaName}
          >
            <Volume2 size={11} className="shrink-0" />
            <span className="truncate">{personaName}</span>
          </span>
        </div>
      </div>

      <div className="relative w-full h-14 bg-black/30 rounded-xl overflow-hidden flex items-center justify-center border border-white/5">
        <canvas 
          ref={canvasRef} 
          width={280} 
          height={56} 
          className="w-full h-full block" 
        />
        {!connected && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/40 text-[11px] font-medium text-text-secondary/60">
            Stream inactive
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2.5 text-[11px] pt-0.5">
        <div
          role={connected ? 'button' : undefined}
          tabIndex={connected ? 0 : undefined}
          aria-pressed={connected ? isAgentMuted : undefined}
          aria-label={
            connected
              ? isAgentMuted
                ? `Unmute ${personaName}`
                : `Mute ${personaName}`
              : `${personaName} audio level`
          }
          onClick={connected ? toggleAgentMuted : undefined}
          onKeyDown={
            connected
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleAgentMuted();
                  }
                }
              : undefined
          }
          title={
            connected
              ? isAgentMuted
                ? `${personaName} muted (Click to unmute voice & countdown)`
                : `Mute ${personaName} (voice & countdown)`
              : `${personaName} audio level`
          }
          style={{
            color: personaNameColor,
            borderColor:
              connected && isAgentMuted
                ? 'rgba(248, 113, 113, 0.38)'
                : hexToRgba(personaNameColor, 0.25),
            backgroundColor:
              connected && isAgentMuted
                ? 'rgba(239, 68, 68, 0.14)'
                : hexToRgba(personaNameColor, 0.08),
          }}
          className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border transition-all select-none ${
            connected ? 'cursor-pointer hover:brightness-115' : ''
          }`}
        >
          {connected && isAgentMuted ? (
            <VolumeX size={11} className="shrink-0 text-red-400" />
          ) : (
            <Volume2 size={11} className="shrink-0 opacity-85" />
          )}
          <span className="font-medium text-[11px] shrink-0">Her:</span>
          <div className="flex-1 bg-white/10 h-1.5 rounded-full overflow-hidden min-w-0">
            <div
              className={`h-full rounded-full transition-all duration-75 ${
                connected && isAgentMuted ? 'opacity-35' : ''
              }`}
              style={{ width: `${agentLevel}%`, backgroundColor: personaNameColor }}
            />
          </div>
        </div>
        <div
          role={connected ? 'button' : undefined}
          tabIndex={connected ? 0 : undefined}
          aria-pressed={connected ? isUserMuted : undefined}
          aria-label={
            connected
              ? isUserMuted
                ? 'Unmute your microphone'
                : 'Mute your microphone'
              : 'Your microphone level'
          }
          onClick={connected ? toggleUserMuted : undefined}
          onKeyDown={
            connected
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleUserMuted();
                  }
                }
              : undefined
          }
          title={
            connected
              ? isUserMuted
                ? 'Microphone muted (Click to unmute)'
                : 'Mute microphone'
              : 'Your microphone level'
          }
          style={{
            color: userNameColor,
            borderColor:
              connected && isUserMuted
                ? 'rgba(248, 113, 113, 0.38)'
                : hexToRgba(userNameColor, 0.25),
            backgroundColor:
              connected && isUserMuted
                ? 'rgba(239, 68, 68, 0.14)'
                : hexToRgba(userNameColor, 0.08),
          }}
          className={`flex items-center gap-1.5 px-2 py-1 rounded-lg border transition-all select-none ${
            connected ? 'cursor-pointer hover:brightness-115' : ''
          }`}
        >
          {connected && isUserMuted ? (
            <MicOff size={11} className="shrink-0 text-red-400" />
          ) : (
            <Mic size={11} className="shrink-0 opacity-85" />
          )}
          <span className="font-medium text-[11px] shrink-0">You:</span>
          <div className="flex-1 bg-white/10 h-1.5 rounded-full overflow-hidden min-w-0">
            <div
              className="h-full rounded-full transition-all duration-75"
              style={{ width: `${userLevel}%`, backgroundColor: userNameColor }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
