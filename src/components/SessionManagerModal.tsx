import React, { useState, useEffect, useRef } from 'react';
import { useAppState, estimateTokens } from '../lib/state';
import { X, Download, FileText, Code, Music, Bookmark, Trash2, RotateCcw, Plus, Check, Play, Square, AlertCircle, Save, Copy } from 'lucide-react';
import { ConversationTurn } from '../lib/types';
import { getPersonaName } from '../lib/presets';
import {
  SavedCheckpoint,
  loadCheckpoints,
  saveCheckpoint,
  deleteCheckpoint,
} from '../lib/checkpointStorage';

export function SessionManagerModal({ onClose }: { onClose: () => void }) {
  const { 
    turns, 
    setTurns, 
    systemPrompt, 
    template, 
    voice, 
    model, 
    thinkingLevel, 
    userName, 
    userInfo, 
    userAvatar,
    userColors,
    isUserInfoEnabled, 
    isUserAvatarContextEnabled,
    storyMemory,
    maxContextSize
  } = useAppState();

  const [activeTab, setActiveTab] = useState<'export' | 'checkpoints'>('checkpoints');
  const [checkpoints, setCheckpoints] = useState<SavedCheckpoint[]>([]);
  const [isLoadingCheckpoints, setIsLoadingCheckpoints] = useState(true);
  const [isSavingCheckpoint, setIsSavingCheckpoint] = useState(false);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);
  const [newCheckpointName, setNewCheckpointName] = useState('');
  const hasEditedCheckpointNameRef = useRef(false);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);
  const [playingAudioTurnId, setPlayingAudioTurnId] = useState<string | null>(null);
  const audioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) {
        clearTimeout(feedbackTimerRef.current);
      }
      if (audioSourceRef.current) {
        try {
          audioSourceRef.current.stop();
          audioSourceRef.current.disconnect();
        } catch (e) {}
        audioSourceRef.current = null;
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    setIsLoadingCheckpoints(true);
    loadCheckpoints()
      .then((loaded) => {
        if (active) {
          setCheckpoints(loaded);
        }
      })
      .catch((err) => {
        console.error('Failed to load session checkpoints', err);
        if (active) {
          setErrorNotice('Could not load saved checkpoints from browser storage.');
        }
      })
      .finally(() => {
        if (active) {
          setIsLoadingCheckpoints(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (isLoadingCheckpoints || hasEditedCheckpointNameRef.current) return;
    const agentName = getPersonaName(template);
    const existingForAgentCount = checkpoints.filter(
      (cp) => cp.template === template || cp.personaName === agentName
    ).length;
    const nextSessionNum = existingForAgentCount + 1;
    setNewCheckpointName(`${agentName} turn ${turns.length}, session #${nextSessionNum}`);
  }, [isLoadingCheckpoints, checkpoints, template, turns.length]);

  const showFeedback = (msg: string) => {
    setErrorNotice(null);
    setSuccessNotice(msg);
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = setTimeout(() => setSuccessNotice(null), 3000);
  };

  const showError = (msg: string) => {
    setSuccessNotice(null);
    setErrorNotice(msg);
    if (feedbackTimerRef.current) {
      clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = setTimeout(() => setErrorNotice(null), 4500);
  };

  const cloneTurns = (sourceTurns: ConversationTurn[]): ConversationTurn[] =>
    typeof structuredClone === 'function'
      ? structuredClone(sourceTurns)
      : JSON.parse(JSON.stringify(sourceTurns));

  const buildCheckpointSnapshot = (id: string, name: string): SavedCheckpoint => {
    const nowMs = Date.now();
    return {
      id,
      name,
      savedAt: new Date(nowMs).toLocaleString(),
      savedAtMs: nowMs,
      turnCount: turns.length,
      personaName: getPersonaName(template),
      template,
      voice,
      model,
      thinkingLevel,
      systemPrompt,
      userName,
      userInfo,
      userAvatar,
      userColors,
      isUserInfoEnabled,
      isUserAvatarContextEnabled,
      ...(storyMemory.isEnabled !== false && storyMemory.summary.trim()
        ? { storyMemory: { ...storyMemory } }
        : {}),
      turns: cloneTurns(turns),
    };
  };

  const handleCreateCheckpoint = async () => {
    if (!newCheckpointName.trim() || turns.length === 0 || isSavingCheckpoint) return;
    setIsSavingCheckpoint(true);
    const newCp = buildCheckpointSnapshot(`cp-${Date.now()}`, newCheckpointName.trim());

    try {
      await saveCheckpoint(newCp);
      hasEditedCheckpointNameRef.current = false;
      setCheckpoints((prev) => [newCp, ...prev.filter((c) => c.id !== newCp.id)]);
      showFeedback('Checkpoint saved successfully!');
    } catch (err) {
      console.error('Failed to save session checkpoint', err);
      showError('Failed to save checkpoint to browser storage.');
    } finally {
      setIsSavingCheckpoint(false);
    }
  };

  const handleOverwriteCheckpoint = async (targetCp: SavedCheckpoint) => {
    if (turns.length === 0 || isSavingCheckpoint) return;
    setIsSavingCheckpoint(true);
    const updatedCp = buildCheckpointSnapshot(targetCp.id, targetCp.name);

    try {
      await saveCheckpoint(updatedCp);
      setCheckpoints((prev) => [updatedCp, ...prev.filter((c) => c.id !== updatedCp.id)]);
      setConfirmRestoreId(null);
      showFeedback(`Saved over "${updatedCp.name}"!`);
    } catch (err) {
      console.error('Failed to overwrite session checkpoint', err);
      showError('Failed to overwrite checkpoint in browser storage.');
    } finally {
      setIsSavingCheckpoint(false);
    }
  };

  const handleCloneCheckpoint = async (sourceCp: SavedCheckpoint) => {
    if (isSavingCheckpoint) return;
    setIsSavingCheckpoint(true);
    const nowMs = Date.now();
    const existingNames = new Set(checkpoints.map((c) => c.name));
    let cloneName = `${sourceCp.name} (Copy)`;
    let copyIdx = 2;
    while (existingNames.has(cloneName)) {
      cloneName = `${sourceCp.name} (Copy ${copyIdx})`;
      copyIdx++;
    }

    const clonedCp: SavedCheckpoint = {
      ...sourceCp,
      id: `cp-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
      name: cloneName,
      savedAt: new Date(nowMs).toLocaleString(),
      savedAtMs: nowMs,
      turns: cloneTurns(sourceCp.turns),
    };

    try {
      await saveCheckpoint(clonedCp);
      setCheckpoints((prev) => [clonedCp, ...prev]);
      showFeedback(`Cloned "${sourceCp.name}"!`);
    } catch (err) {
      console.error('Failed to clone session checkpoint', err);
      showError('Failed to clone checkpoint in browser storage.');
    } finally {
      setIsSavingCheckpoint(false);
    }
  };

  const handleConfirmRestoreCheckpoint = (cp: SavedCheckpoint) => {
    setTurns(
      cp.turns.map((t) => ({
        ...t,
        timestamp: new Date(t.timestamp),
      }))
    );
    setConfirmRestoreId(null);
    showFeedback(`Restored chat history from "${cp.name}"`);
  };

  const handleDeleteCheckpoint = async (id: string) => {
    try {
      await deleteCheckpoint(id);
      setCheckpoints((prev) => prev.filter((c) => c.id !== id));
      if (confirmRestoreId === id) {
        setConfirmRestoreId(null);
      }
      showFeedback('Checkpoint deleted.');
    } catch (err) {
      console.error('Failed to delete session checkpoint', err);
      showError('Failed to delete checkpoint from browser storage.');
    }
  };

  // Export handlers
  const handleExportMarkdown = () => {
    const tokenInfo = estimateTokens(systemPrompt, userInfo, userName, isUserInfoEnabled, turns);
    const agentName = getPersonaName(template);

    let md = `# Conversation Transcript\n\n`;
    md += `- **Date**: ${new Date().toLocaleString()}\n`;
    md += `- **User**: ${userName}\n`;
    md += `- **Agent**: ${agentName} (${voice})\n`;
    md += `- **Model**: ${model} (Thinking: ${thinkingLevel})\n`;
    md += `- **Turns**: ${turns.length} (${tokenInfo.totalTokens} / ${maxContextSize} tokens)\n\n`;
    if (storyMemory.isEnabled !== false && storyMemory.summary.trim()) {
      md += `## Story Memory\n\n${storyMemory.summary.trim()}\n\n`;
    }
    md += `---\n\n`;

    turns.forEach((t) => {
      const timeStr = new Date(t.timestamp).toLocaleTimeString();
      const speakerName = t.role === 'user' ? (userName || 'User') : (t.role === 'system' ? 'System' : agentName);
      const icon = t.role === 'user' ? '👤' : (t.role === 'system' ? '⚙️' : '🤖');

      md += `### ${icon} ${speakerName} <small>(${timeStr})</small>\n\n`;
      if (t.thinkingText) {
        md += `<details>\n<summary>💭 Thought Process</summary>\n\n\`\`\`\n${t.thinkingText}\n\`\`\`\n\n</details>\n\n`;
      }
      md += `${t.text || '*(Audio reply)*'}\n\n`;
      if (t.variants && t.variants.length > 1) {
        md += `> *Note: This message had ${t.variants.length} alternate regenerated versions.*\n\n`;
      }
      md += `---\n\n`;
    });

    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chat-session-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
    showFeedback('Markdown transcript downloaded!');
  };

  const handleExportJSON = () => {
    const agentName = getPersonaName(template);
    const exportBundle = {
      exportVersion: '1.0',
      exportedAt: new Date().toISOString(),
      metadata: {
        userName,
        userInfo: isUserInfoEnabled ? userInfo : undefined,
        agentName,
        template,
        voice,
        model,
        thinkingLevel,
        systemPrompt,
        ...(storyMemory.isEnabled !== false && storyMemory.summary.trim() ? { storyMemory } : {})
      },
      turns: turns.map(t => ({
        id: t.id,
        timestamp: t.timestamp,
        role: t.role,
        name: t.name,
        text: t.text,
        thinkingText: t.thinkingText,
        isFinal: t.isFinal,
        variants: t.variants,
        currentVariantIndex: t.currentVariantIndex
      }))
    };

    const blob = new Blob([JSON.stringify(exportBundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `session-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showFeedback('JSON backup downloaded!');
  };

  // Find audio turns
  const turnsWithAudio = turns.filter(t => t.audioData && t.audioData.length > 0);

  const handleStopAudio = () => {
    if (audioSourceRef.current) {
      try {
        audioSourceRef.current.stop();
        audioSourceRef.current.disconnect();
      } catch (e) {}
      audioSourceRef.current = null;
    }
    setPlayingAudioTurnId(null);
  };

  const handlePlayAudioTurn = (turn: ConversationTurn) => {
    if (!turn.audioData || turn.audioData.length === 0) return;
    if (playingAudioTurnId === turn.id) {
      handleStopAudio();
      return;
    }

    handleStopAudio();

    try {
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
        audioCtxRef.current = new AudioContextClass();
      }

      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume();
      }

      const sampleRate = turn.role === 'user' ? 16000 : 24000;
      const allBytes: number[] = [];
      for (const b64 of turn.audioData) {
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
        if (audioSourceRef.current === source) {
          audioSourceRef.current = null;
          setPlayingAudioTurnId(null);
        }
      };

      audioSourceRef.current = source;
      setPlayingAudioTurnId(turn.id);
      source.start();
    } catch (err) {
      console.error('Failed to play audio turn:', err);
      handleStopAudio();
    }
  };

  const downloadAudioTurn = (turn: ConversationTurn, index: number) => {
    if (!turn.audioData || turn.audioData.length === 0) return;
    try {
      const audioChunks = turn.audioData.map(chunk => {
        const binary = atob(chunk);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
      });

      const totalLen = audioChunks.reduce((acc, c) => acc + c.length, 0);
      const combined = new Uint8Array(totalLen);
      let offset = 0;
      for (const chunk of audioChunks) {
        combined.set(chunk, offset);
        offset += chunk.length;
      }

      // Sample rate: 16kHz for user, 24kHz for agent
      const sampleRate = turn.role === 'user' ? 16000 : 24000;
      const numChannels = 1;
      const byteRate = sampleRate * numChannels * 2;
      const blockAlign = numChannels * 2;
      const wavHeader = new ArrayBuffer(44);
      const view = new DataView(wavHeader);

      view.setUint32(0, 0x52494646, false); // "RIFF"
      view.setUint32(4, 36 + combined.length, true);
      view.setUint32(8, 0x57415645, false); // "WAVE"
      view.setUint32(12, 0x666d7420, false); // "fmt "
      view.setUint32(16, 16, true);
      view.setUint16(20, 1, true); // PCM
      view.setUint16(22, numChannels, true);
      view.setUint32(24, sampleRate, true);
      view.setUint32(28, byteRate, true);
      view.setUint16(32, blockAlign, true);
      view.setUint16(34, 16, true);
      view.setUint32(36, 0x64617461, false); // "data"
      view.setUint32(40, combined.length, true);

      const blob = new Blob([wavHeader, combined], { type: 'audio/wav' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `audio-${turn.role}-${index + 1}.wav`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error('Audio download error', e);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 z-50">
      <div className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-[1346px] max-w-[calc(100vw-2rem)] h-[740px] max-h-[calc(100vh-2rem)] flex flex-col shadow-2xl overflow-hidden font-sans text-xs leading-relaxed">
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-[#ffffff10] bg-[#231e30]">
          <div>
            <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
              <Bookmark className="text-accent" size={20} />
              Session Manager & Exporter
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Export transcripts, download audio clips, or restore conversation checkpoints
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        {/* Tab switcher */}
        <div className="flex border-b border-[#ffffff10] bg-[#1f1a2b] px-6 gap-2">
          <button
            onClick={() => setActiveTab('checkpoints')}
            className={`py-3 px-4 text-xs font-semibold border-b-2 transition-colors flex items-center gap-2 cursor-pointer ${
              activeTab === 'checkpoints'
                ? 'border-accent text-accent'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
          >
            <Bookmark size={15} />
            Saved Checkpoints ({checkpoints.length})
          </button>
          <button
            onClick={() => setActiveTab('export')}
            className={`py-3 px-4 text-xs font-semibold border-b-2 transition-colors flex items-center gap-2 cursor-pointer ${
              activeTab === 'export'
                ? 'border-accent text-accent'
                : 'border-transparent text-text-secondary hover:text-text-primary'
            }`}
          >
            <Download size={15} />
            Export Formats
          </button>
        </div>

        {/* Toast notice */}
        {successNotice && (
          <div className="bg-emerald-500/20 border-b border-emerald-500/30 text-emerald-300 text-xs py-2 px-6 flex items-center gap-2">
            <Check size={14} /> {successNotice}
          </div>
        )}
        {errorNotice && (
          <div className="bg-red-500/20 border-b border-red-500/30 text-red-300 text-xs py-2 px-6 flex items-center gap-2">
            <AlertCircle size={14} /> {errorNotice}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 bg-[#251f33]">
          {activeTab === 'export' ? (
            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Markdown Export Card */}
                <div className="bg-[#1f1a2b] border border-white/5 rounded-2xl p-4 flex flex-col justify-between hover:border-accent/30 transition-colors">
                  <div>
                    <div className="flex items-center gap-2 text-accent mb-2">
                      <FileText size={20} />
                      <span className="font-semibold text-sm text-text-primary">Markdown Transcript (.md)</span>
                    </div>
                    <p className="text-xs text-text-secondary leading-relaxed mb-4">
                      Clean readable formatted dialogue with speaker tags, thinking blocks, and timestamps. Ideal for reading, sharing, or archiving.
                    </p>
                  </div>
                  <button
                    onClick={handleExportMarkdown}
                    disabled={turns.length === 0}
                    className="w-full py-2.5 rounded-xl bg-accent text-[#1e1a29] font-semibold text-xs flex items-center justify-center gap-2 hover:bg-accent/90 disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    <Download size={14} /> Download Markdown
                  </button>
                </div>

                {/* JSON Export Card */}
                <div className="bg-[#1f1a2b] border border-white/5 rounded-2xl p-4 flex flex-col justify-between hover:border-accent/30 transition-colors">
                  <div>
                    <div className="flex items-center gap-2 text-purple-400 mb-2">
                      <Code size={20} />
                      <span className="font-semibold text-sm text-text-primary">JSON Full Backup (.json)</span>
                    </div>
                    <p className="text-xs text-text-secondary leading-relaxed mb-4">
                      Complete machine-readable structure including system instructions, user backstory, and full message variant histories.
                    </p>
                  </div>
                  <button
                    onClick={handleExportJSON}
                    disabled={turns.length === 0}
                    className="w-full py-2.5 rounded-xl bg-purple-600/80 hover:bg-purple-600 text-white font-medium text-xs flex items-center justify-center gap-2 disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    <Download size={14} /> Download JSON
                  </button>
                </div>
              </div>

              {/* Audio Clips Section */}
              <div className="bg-[#1f1a2b] border border-white/5 rounded-2xl p-4">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2 text-emerald-400">
                    <Music size={18} />
                    <span className="font-semibold text-sm text-text-primary">Audio Takes & Voice Clips</span>
                  </div>
                  <span className="text-xs text-text-secondary">
                    {turnsWithAudio.length} audio {turnsWithAudio.length === 1 ? 'turn' : 'turns'} recorded
                  </span>
                </div>

                {turnsWithAudio.length === 0 ? (
                  <p className="text-xs text-text-secondary italic py-2">
                    No voice audio recorded in current session yet. Speak during a live stream to generate downloadable audio clips.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {turnsWithAudio.map((turn, i) => (
                      <div 
                        key={turn.id} 
                        className="flex items-center justify-between p-2.5 bg-black/20 rounded-xl border border-white/5 text-xs hover:border-white/10"
                      >
                        <div className="flex items-center gap-2 overflow-hidden mr-2">
                          <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase ${turn.role === 'agent' ? 'bg-purple-500/20 text-purple-300' : 'bg-emerald-500/20 text-emerald-300'}`}>
                            {turn.role}
                          </span>
                          <span className="text-text-primary truncate max-w-xs">
                            {turn.text || '(Audio Speech)'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {playingAudioTurnId === turn.id ? (
                            <button
                              onClick={handleStopAudio}
                              className="px-2.5 py-1 rounded-lg bg-accent text-white flex items-center gap-1.5 text-[11px] transition-colors cursor-pointer font-medium shadow-sm"
                              title="Stop audio playback"
                            >
                              <Square size={11} fill="currentColor" /> Stop
                            </button>
                          ) : (
                            <button
                              onClick={() => handlePlayAudioTurn(turn)}
                              className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-text-primary flex items-center gap-1.5 text-[11px] transition-colors cursor-pointer"
                              title="Play audio clip"
                            >
                              <Play size={11} fill="currentColor" /> Play
                            </button>
                          )}
                          <button
                            onClick={() => downloadAudioTurn(turn, i)}
                            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-text-primary flex items-center gap-1.5 text-[11px] transition-colors cursor-pointer"
                            title="Download WAV file"
                          >
                            <Download size={11} /> WAV
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Create Checkpoint */}
              <div className="bg-[#1f1a2b] border border-white/5 rounded-2xl p-4">
                <h3 className="text-sm font-semibold text-text-primary mb-2 flex items-center gap-2">
                  <Plus size={16} className="text-accent" /> Save Current Session Checkpoint
                </h3>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCheckpointName}
                    onChange={(e) => {
                      hasEditedCheckpointNameRef.current = true;
                      setNewCheckpointName(e.target.value);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleCreateCheckpoint();
                      }
                    }}
                    placeholder="e.g. Sara Heart-to-Heart Part 1"
                    className="flex-1 bg-bg-input border border-border rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-accent text-text-primary font-sans"
                  />
                  <button
                    onClick={() => void handleCreateCheckpoint()}
                    disabled={!newCheckpointName.trim() || turns.length === 0 || isSavingCheckpoint}
                    className="px-4 py-2 bg-accent text-[#1e1a29] rounded-xl text-xs font-semibold hover:bg-accent/90 disabled:opacity-40 transition-colors cursor-pointer"
                  >
                    {isSavingCheckpoint ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </div>

              {/* Checkpoints List */}
              <div className="space-y-3">
                <h3 className="text-xs uppercase tracking-wider text-text-secondary font-semibold">
                  Saved Checkpoints
                </h3>

                {isLoadingCheckpoints ? (
                  <div className="text-center py-8 text-xs text-text-secondary border border-dashed border-white/10 rounded-2xl">
                    Loading saved checkpoints...
                  </div>
                ) : checkpoints.length === 0 ? (
                  <div className="text-center py-8 text-xs text-text-secondary border border-dashed border-white/10 rounded-2xl">
                    No checkpoints saved yet. Name and save your current session above!
                  </div>
                ) : (
                  checkpoints.map(cp => (
                    <div 
                      key={cp.id}
                      className="bg-[#1f1a2b] border border-white/5 hover:border-white/15 rounded-2xl p-4 flex items-center justify-between gap-4 transition-all"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <h4 className="text-sm font-semibold text-text-primary truncate">{cp.name}</h4>
                          <span className="text-[11px] px-2 py-0.5 rounded-md bg-purple-500/20 text-purple-300 shrink-0">
                            {cp.personaName}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-text-secondary mt-1">
                          <span>{cp.turnCount} turns</span>
                          <span>•</span>
                          <span>{cp.savedAt}</span>
                          <span>•</span>
                          <span>Voice: {cp.voice}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {confirmRestoreId === cp.id ? (
                          <>
                            <button
                              onClick={() => handleConfirmRestoreCheckpoint(cp)}
                              className="px-3 py-1.5 rounded-xl bg-accent text-[#1e1a29] hover:bg-accent/90 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                              title="Confirm replacing current chat history"
                            >
                              <Check size={13} /> Confirm
                            </button>
                            <button
                              onClick={() => setConfirmRestoreId(null)}
                              className="px-2.5 py-1.5 rounded-xl border border-white/10 text-text-secondary hover:text-text-primary hover:bg-white/5 text-xs font-medium transition-colors cursor-pointer"
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => void handleOverwriteCheckpoint(cp)}
                              disabled={turns.length === 0 || isSavingCheckpoint}
                              className="px-2.5 py-1.5 rounded-xl bg-white/10 text-text-primary hover:bg-white/15 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
                              title="Overwrite this checkpoint with current session"
                            >
                              <Save size={13} /> Save
                            </button>
                            <button
                              onClick={() => setConfirmRestoreId(cp.id)}
                              className="px-2.5 py-1.5 rounded-xl bg-accent/20 text-accent hover:bg-accent/30 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
                              title="Restore this session"
                            >
                              <RotateCcw size={13} /> Restore
                            </button>
                            <button
                              onClick={() => void handleCloneCheckpoint(cp)}
                              disabled={isSavingCheckpoint}
                              className="px-2.5 py-1.5 rounded-xl bg-white/10 text-text-primary hover:bg-white/15 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-40"
                              title="Clone this checkpoint"
                            >
                              <Copy size={13} /> Clone
                            </button>
                            <button
                              onClick={() => void handleDeleteCheckpoint(cp.id)}
                              className="p-2 rounded-xl text-text-secondary hover:text-red-400 hover:bg-red-400/10 transition-colors cursor-pointer"
                              title="Delete checkpoint"
                            >
                              <Trash2 size={15} />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
