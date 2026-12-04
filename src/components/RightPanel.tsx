import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useAppState } from '../lib/state';
import { Plus, Edit2, Trash2, Sparkles, MessageSquare, MessageSquareOff, FileText, ChevronUp, ChevronDown, Timer, TimerOff, Video } from 'lucide-react';
import { ToolModal } from './ToolModal';
import { SystemPromptModal } from './SystemPromptModal';
import { OpeningMessageModal } from './OpeningMessageModal';
import { PersonaStudioModal } from './PersonaStudioModal';
import { Tool } from '../lib/types';
import { VoiceSelect, normalizeVoiceForModel } from './VoiceSelect';
import { PersonaSelect } from './PersonaSelect';
import { ModelSelect } from './ModelSelect';
import { ThinkingSelect } from './ThinkingSelect';
import { 
  getAllPersonas, 
  getPersonaById, 
  getPersonaName, 
  syncActivePersona 
} from '../lib/presets';
import { sanitizeAvatarValue } from './PersonaAvatar';
import { isGemini4LiveModel, normalizeLiveModelId, normalizeThinkingLevelForModel } from '../lib/thinking';
import { useLiveAPI } from '../lib/useLiveAPI';
import { hexToRgba, isLightSurface, resolvePersonaColors } from '../lib/colors';
import { clampInitiativeDelay, normalizeInitiativeMode, normalizeInitiativeVariations } from '../lib/presets';

export function RightPanel() {
  const { 
    template, 
    setTemplate, 
    systemPrompt, 
    setSystemPrompt, 
    voice, 
    setVoice, 
    model, 
    setModel, 
    thinkingLevel, 
    setThinkingLevel, 
    isOpeningMessageEnabled,
    setIsOpeningMessageEnabled,
    openingMessage,
    setOpeningMessage,
    setPronunciations,
    isInitiativeEnabled,
    setIsInitiativeEnabled,
    setIsCountdownVoicesEnabled,
    initiativeMode,
    setInitiativeMode,
    initiativeDelaySeconds,
    setInitiativeDelaySeconds,
    initiativeVariations,
    setInitiativeVariations,
    setIsPersonaAvatarContextEnabled,
    isProactiveVideoEnabled,
    setIsProactiveVideoEnabled,
    tools, 
    toggleTool, 
    addTool, 
    removeTool, 
    updateTool 
  } = useAppState();

  const {
    connected,
    isAgentAudioPlaying,
    isUserSpeaking,
    markTurnForSilentRefresh,
    triggerSilentRefresh,
  } = useLiveAPI();

  const [personas, setPersonas] = useState(getAllPersonas());
  const [editingTool, setEditingTool] = useState<{ tool: Tool, isNew: boolean } | null>(null);
  const [isSystemPromptModalOpen, setIsSystemPromptModalOpen] = useState(false);
  const [isOpeningMessageModalOpen, setIsOpeningMessageModalOpen] = useState(false);
  const [isPersonaStudioOpen, setIsPersonaStudioOpen] = useState(false);
  const [isToolsExpanded, setIsToolsExpanded] = useState(false);
  const [isToolsScrollable, setIsToolsScrollable] = useState(false);
  const [initiativeDelayInput, setInitiativeDelayInput] = useState(String(initiativeDelaySeconds));
  const isEditingInitiativeDelayRef = useRef(false);

  useEffect(() => {
    if (!isToolsExpanded) {
      setIsToolsScrollable(false);
      return;
    }
    const fallbackTimer = window.setTimeout(() => {
      setIsToolsScrollable(true);
    }, 280);
    return () => window.clearTimeout(fallbackTimer);
  }, [isToolsExpanded]);

  useEffect(() => {
    if (!isEditingInitiativeDelayRef.current) {
      setInitiativeDelayInput(String(initiativeDelaySeconds));
    }
  }, [initiativeDelaySeconds, template]);

  useEffect(() => {
    // Ensure the dynamic active persona configuration is loaded immediately on mount
    const activePersona = getPersonaById(template) || getPersonaById('shy-girl');
    if (activePersona) {
      if (template !== activePersona.id) {
        setTemplate(activePersona.id);
      }
      setSystemPrompt(activePersona.systemPrompt);
      setVoice(normalizeVoiceForModel(activePersona.model, activePersona.voice));
      const resolvedModel = normalizeLiveModelId(activePersona.model);
      setModel(resolvedModel);
      setThinkingLevel(normalizeThinkingLevelForModel(resolvedModel, activePersona.thinkingLevel));
      setIsOpeningMessageEnabled(activePersona.isOpeningMessageEnabled ?? false);
      setOpeningMessage(activePersona.openingMessage ?? '');
      setPronunciations(activePersona.pronunciations ?? []);
      const resolvedVars = normalizeInitiativeVariations(activePersona.initiativeVariations);
      setIsInitiativeEnabled(activePersona.isInitiativeEnabled ?? false);
      setIsCountdownVoicesEnabled(activePersona.isCountdownVoicesEnabled ?? false);
      setInitiativeMode(normalizeInitiativeMode(activePersona.initiativeMode, resolvedVars));
      setInitiativeDelaySeconds(clampInitiativeDelay(activePersona.initiativeDelaySeconds));
      setInitiativeVariations(resolvedVars);
      setIsPersonaAvatarContextEnabled(Boolean(activePersona.isAvatarContextEnabled));
      setIsProactiveVideoEnabled(Boolean(activePersona.isProactiveVideoEnabled));
    }

    const handleSync = () => {
      setPersonas(getAllPersonas());
      const refreshed = getPersonaById(template);
      if (refreshed) {
        setSystemPrompt(refreshed.systemPrompt);
        setVoice(normalizeVoiceForModel(refreshed.model, refreshed.voice));
        const resolvedModel = normalizeLiveModelId(refreshed.model);
        setModel(resolvedModel);
        setThinkingLevel(normalizeThinkingLevelForModel(resolvedModel, refreshed.thinkingLevel));
        setIsOpeningMessageEnabled(refreshed.isOpeningMessageEnabled ?? false);
        setOpeningMessage(refreshed.openingMessage ?? '');
        setPronunciations(refreshed.pronunciations ?? []);
        const refreshedVars = normalizeInitiativeVariations(refreshed.initiativeVariations);
        setIsInitiativeEnabled(refreshed.isInitiativeEnabled ?? false);
        setIsCountdownVoicesEnabled(refreshed.isCountdownVoicesEnabled ?? false);
        setInitiativeMode(normalizeInitiativeMode(refreshed.initiativeMode, refreshedVars));
        setInitiativeDelaySeconds(clampInitiativeDelay(refreshed.initiativeDelaySeconds));
        setInitiativeVariations(refreshedVars);
        setIsPersonaAvatarContextEnabled(Boolean(refreshed.isAvatarContextEnabled));
        setIsProactiveVideoEnabled(Boolean(refreshed.isProactiveVideoEnabled));
      }
    };
    window.addEventListener('persona-storage-change', handleSync);
    return () => {
      window.removeEventListener('persona-storage-change', handleSync);
    };
  }, [
    template,
    setTemplate,
    setSystemPrompt,
    setVoice,
    setModel,
    setThinkingLevel,
    setIsOpeningMessageEnabled,
    setOpeningMessage,
    setPronunciations,
    setIsInitiativeEnabled,
    setIsCountdownVoicesEnabled,
    setInitiativeMode,
    setInitiativeDelaySeconds,
    setInitiativeVariations,
    setIsPersonaAvatarContextEnabled,
    setIsProactiveVideoEnabled,
  ]);

  const handleAgentChange = (newTemplate: string) => {
    setTemplate(newTemplate);

    const targetPersona = getPersonaById(newTemplate);
    if (targetPersona) {
      setSystemPrompt(targetPersona.systemPrompt);
      setVoice(normalizeVoiceForModel(targetPersona.model, targetPersona.voice));
      const resolvedModel = normalizeLiveModelId(targetPersona.model);
      setModel(resolvedModel);
      setThinkingLevel(normalizeThinkingLevelForModel(resolvedModel, targetPersona.thinkingLevel));
      setIsOpeningMessageEnabled(targetPersona.isOpeningMessageEnabled ?? false);
      setOpeningMessage(targetPersona.openingMessage ?? '');
      setPronunciations(targetPersona.pronunciations ?? []);
      const targetVars = normalizeInitiativeVariations(targetPersona.initiativeVariations);
      setIsInitiativeEnabled(targetPersona.isInitiativeEnabled ?? false);
      setIsCountdownVoicesEnabled(targetPersona.isCountdownVoicesEnabled ?? false);
      setInitiativeMode(normalizeInitiativeMode(targetPersona.initiativeMode, targetVars));
      setInitiativeDelaySeconds(clampInitiativeDelay(targetPersona.initiativeDelaySeconds));
      setInitiativeVariations(targetVars);
      setIsPersonaAvatarContextEnabled(Boolean(targetPersona.isAvatarContextEnabled));
      setIsProactiveVideoEnabled(Boolean(targetPersona.isProactiveVideoEnabled));
    }
  };

  const handleVoiceChange = (newVoice: string) => {
    setVoice(newVoice);
    syncActivePersona(template, { voice: newVoice });
  };

  const handleToggleOpeningMessage = () => {
    const nextVal = !isOpeningMessageEnabled;
    setIsOpeningMessageEnabled(nextVal);
    syncActivePersona(template, { isOpeningMessageEnabled: nextVal });
  };

  const handleSaveOpeningMessage = (newMsg: string) => {
    setOpeningMessage(newMsg);
    syncActivePersona(template, { openingMessage: newMsg });
    setIsOpeningMessageModalOpen(false);
  };

  const handleToggleInitiative = () => {
    const nextVal = !isInitiativeEnabled;
    setIsInitiativeEnabled(nextVal);
    syncActivePersona(template, { isInitiativeEnabled: nextVal });
  };

  const hasLibraryVariations = initiativeVariations.length > 0;
  const isLibraryMode = hasLibraryVariations && initiativeMode === 'library';

  const handleToggleInitiativeMode = () => {
    if (!hasLibraryVariations) return;
    const nextMode = isLibraryMode ? 'automatic' : 'library';
    setInitiativeMode(nextMode);
    syncActivePersona(template, { initiativeMode: nextMode });
  };

  const handleModelChange = (selected: string) => {
    setModel(selected);
    const nextThinking = normalizeThinkingLevelForModel(selected, thinkingLevel);
    if (nextThinking !== thinkingLevel) {
      setThinkingLevel(nextThinking);
    }
    const nextVoice = normalizeVoiceForModel(selected, voice);
    if (nextVoice !== voice) {
      setVoice(nextVoice);
    }

    syncActivePersona(template, {
      model: selected,
      thinkingLevel: nextThinking,
      voice: nextVoice,
    });
  };

  const handleThinkingChange = (selected: string) => {
    setThinkingLevel(selected);
    syncActivePersona(template, { thinkingLevel: selected });
  };

  const handleToggleProactiveVideo = () => {
    const nextVal = !isProactiveVideoEnabled;
    setIsProactiveVideoEnabled(nextVal);
    syncActivePersona(template, { isProactiveVideoEnabled: nextVal });
    if (connected) {
      if (isAgentAudioPlaying || isUserSpeaking) {
        markTurnForSilentRefresh();
      } else {
        void triggerSilentRefresh();
      }
    }
  };

  const stepInitiativeDelay = (delta: number) => {
    const parsed = parseInt(initiativeDelayInput, 10);
    const current = Number.isNaN(parsed) ? initiativeDelaySeconds : parsed;
    const next = clampInitiativeDelay(current + delta);
    setInitiativeDelaySeconds(next);
    setInitiativeDelayInput(String(next));
    syncActivePersona(template, { initiativeDelaySeconds: next });
  };

  const activePersona = personas.find(p => p.id === template) || personas[0];
  const currentPersonaName = activePersona?.name || getPersonaName(template);
  const activeColors = resolvePersonaColors(activePersona?.colors, activePersona?.id || template);
  const systemBtnIsLight = isLightSurface(activeColors.bubbleColor, activeColors.bubbleOpacity);

  return (
    <div className="w-80 bg-[#322c42]/80 backdrop-blur-xl border border-[#ffffff15] shadow-2xl rounded-3xl p-6 flex flex-col gap-6 shrink-0 overflow-y-auto">
      <div className="flex flex-col gap-1.5 relative">
        <div className="flex items-center justify-between">
          <label className="text-xs font-semibold text-text-secondary">Her</label>
          <button
            onClick={() => setIsPersonaStudioOpen(true)}
            className="text-xs text-text-secondary hover:text-text-primary hover:underline flex items-center gap-1 font-semibold cursor-pointer transition-colors"
          >
            <Sparkles size={13} /> Persona Studio
          </button>
        </div>
        <div className="flex flex-col gap-1.5">
          <PersonaSelect value={template} personas={personas} onChange={handleAgentChange} />
          <button 
            onClick={() => setIsSystemPromptModalOpen(true)}
            style={{
              backgroundColor: hexToRgba(activeColors.bubbleColor, activeColors.bubbleOpacity),
            }}
            className={`w-full h-[42px] border rounded-xl px-3.5 text-sm font-medium hover:brightness-110 transition-all focus:outline-none focus:border-accent flex items-center gap-2.5 text-left cursor-pointer ${
              systemBtnIsLight
                ? 'border-black/20 text-black/85'
                : 'border-border text-text-primary'
            }`}
            title="System Prompt"
          >
            <FileText
              size={18}
              className={systemBtnIsLight ? 'text-black/75 shrink-0' : 'text-accent shrink-0'}
            />
            <span className="truncate">System Prompt</span>
          </button>
          <div className="flex gap-2">
            <button 
              onClick={() => setIsOpeningMessageModalOpen(true)}
              style={
                isOpeningMessageEnabled
                  ? {
                      backgroundColor: hexToRgba(activeColors.bubbleColor, activeColors.bubbleOpacity),
                    }
                  : undefined
              }
              className={`flex-1 h-[42px] border rounded-xl px-3.5 text-sm font-medium text-left truncate cursor-pointer transition-all ${
                isOpeningMessageEnabled 
                  ? systemBtnIsLight
                    ? 'border-black/20 text-black/85 hover:brightness-110 focus:outline-none focus:border-accent'
                    : 'border-border text-text-primary hover:brightness-110 focus:outline-none focus:border-accent'
                  : 'bg-bg-input/50 border-border/60 text-text-secondary/60 opacity-60 hover:opacity-85 hover:bg-white/5 focus:outline-none focus:border-accent'
              }`}
              title={`${openingMessage.trim() ? 'Custom Opening Message' : 'Improvised Opening Message'} - ${isOpeningMessageEnabled ? 'Enabled' : 'Disabled'}`}
            >
              {openingMessage.trim() ? 'Custom Opening Message' : 'Improvised Opening Message'}
            </button>
            <button
              onClick={handleToggleOpeningMessage}
              style={
                isOpeningMessageEnabled
                  ? {
                      backgroundColor: hexToRgba(activeColors.bubbleColor, activeColors.bubbleOpacity),
                    }
                  : undefined
              }
              className={`w-11 h-[42px] shrink-0 flex items-center justify-center rounded-xl transition-all border cursor-pointer ${
                isOpeningMessageEnabled 
                  ? systemBtnIsLight
                    ? 'border-black/20 text-black/75 hover:brightness-110'
                    : 'border-border text-accent hover:brightness-110'
                  : 'border-border text-text-secondary bg-[#231c30]/90 hover:bg-[#2b223b]'
              }`}
              title={isOpeningMessageEnabled ? "Opening message enabled (Click to turn off)" : "Opening message disabled (Click to turn on)"}
            >
              {isOpeningMessageEnabled ? <MessageSquare size={17} /> : <MessageSquareOff size={17} />}
            </button>
          </div>
          <div className="flex items-center justify-between gap-2">
            <div
              className={`flex flex-col justify-center gap-0.5 min-w-0 transition-opacity ${
                isInitiativeEnabled ? 'opacity-100' : 'opacity-45'
              }`}
            >
              <label className="text-xs font-semibold text-text-secondary leading-4 select-none">
                Initiative
              </label>
              <label
                onClick={handleToggleInitiativeMode}
                title={
                  hasLibraryVariations
                    ? `Initiative mode: ${isLibraryMode ? 'From library' : 'Automatic'} (Click to switch to ${isLibraryMode ? 'Automatic' : 'From library'})`
                    : 'Add at least 1 autoprompt in Persona Studio Library to enable From library mode'
                }
                className={`text-[11px] font-medium leading-3.5 select-none transition-colors ${
                  hasLibraryVariations
                    ? 'text-text-secondary/75 hover:text-text-primary cursor-pointer'
                    : 'text-text-secondary/50 cursor-default'
                }`}
              >
                {isLibraryMode ? 'From library' : 'Automatic'}
              </label>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <div
                className={`flex items-center gap-1.5 transition-opacity ${
                  isInitiativeEnabled ? 'opacity-100' : 'opacity-45'
                }`}
              >
                <span className="text-xs text-text-secondary leading-none select-none">After</span>
                <div className="group flex items-center h-[42px] px-2.5 bg-[#231c30]/90 border border-border rounded-xl focus-within:border-accent transition-all select-none cursor-default">
                  <input
                    id="right-panel-initiative-delay"
                    type="number"
                    min={1}
                    max={120}
                    value={initiativeDelayInput}
                    onFocus={() => {
                      isEditingInitiativeDelayRef.current = true;
                    }}
                    onChange={e => {
                      const raw = e.target.value;
                      setInitiativeDelayInput(raw);
                      const parsed = parseInt(raw, 10);
                      if (!Number.isNaN(parsed)) {
                        const clamped = clampInitiativeDelay(parsed);
                        setInitiativeDelaySeconds(clamped);
                        syncActivePersona(template, { initiativeDelaySeconds: clamped });
                      }
                    }}
                    onBlur={() => {
                      isEditingInitiativeDelayRef.current = false;
                      const clamped = clampInitiativeDelay(parseInt(initiativeDelayInput, 10));
                      setInitiativeDelaySeconds(clamped);
                      setInitiativeDelayInput(String(clamped));
                      syncActivePersona(template, { initiativeDelaySeconds: clamped });
                    }}
                    className={`${
                      initiativeDelayInput.length >= 3
                        ? 'w-7'
                        : initiativeDelayInput.length === 2
                          ? 'w-5'
                          : 'w-3'
                    } h-full bg-transparent text-sm font-medium text-text-primary text-center tabular-nums cursor-text focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none`}
                    aria-label="Initiative delay in seconds"
                  />
                  <span className="text-xs text-text-secondary/80 leading-none select-none pointer-events-none ml-0.5">s</span>
                  <div className="w-0 opacity-0 ml-0 overflow-hidden pointer-events-none group-hover:w-4 group-hover:opacity-100 group-hover:ml-1 group-hover:pointer-events-auto transition-all duration-150 flex flex-col items-center justify-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => stepInitiativeDelay(1)}
                      disabled={initiativeDelaySeconds >= 120}
                      className="w-4 h-3.5 rounded-sm flex items-center justify-center text-text-secondary hover:text-accent hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      title="Increase initiative timer by 1s"
                      aria-label="Increase initiative timer by 1 second"
                    >
                      <ChevronUp size={11} strokeWidth={2.5} />
                    </button>
                    <button
                      type="button"
                      onClick={() => stepInitiativeDelay(-1)}
                      disabled={initiativeDelaySeconds <= 1}
                      className="w-4 h-3.5 rounded-sm flex items-center justify-center text-text-secondary hover:text-accent hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                      title="Decrease initiative timer by 1s"
                      aria-label="Decrease initiative timer by 1 second"
                    >
                      <ChevronDown size={11} strokeWidth={2.5} />
                    </button>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleToggleInitiative}
                style={
                  isInitiativeEnabled
                    ? {
                        backgroundColor: hexToRgba(activeColors.bubbleColor, activeColors.bubbleOpacity),
                      }
                    : undefined
                }
                className={`w-11 h-[42px] shrink-0 flex items-center justify-center rounded-xl transition-all border cursor-pointer ${
                  isInitiativeEnabled
                    ? systemBtnIsLight
                      ? 'border-black/20 text-black/75 hover:brightness-110'
                      : 'border-border text-accent hover:brightness-110'
                    : 'border-border text-text-secondary bg-[#231c30]/90 hover:bg-[#2b223b]'
                }`}
                title={isInitiativeEnabled ? 'Initiative enabled (Click to turn off)' : 'Initiative disabled (Click to turn on)'}
                aria-label={isInitiativeEnabled ? 'Disable Initiative' : 'Enable Initiative'}
              >
                {isInitiativeEnabled ? <Timer size={17} /> : <TimerOff size={17} />}
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-4 flex-1">

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-text-secondary">Voice</label>
          <VoiceSelect value={voice} model={model} onChange={handleVoiceChange} />
        </div>

        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-semibold text-text-secondary">Model &amp; Thinking Level</label>
          <div className="bg-[#231c30]/90 rounded-xl flex flex-col gap-0">
            <ModelSelect value={model} onChange={handleModelChange} grouped />

            <ThinkingSelect
              model={model}
              value={thinkingLevel}
              onChange={handleThinkingChange}
              grouped
            />
          </div>
          {isGemini4LiveModel(model) && (
            <div
              className="flex items-center justify-between gap-2 pt-1.5"
              title="Enables the model to choose whether to respond proactively to continuous video (such as Screen Share)."
            >
              <div className="flex items-center gap-1.5 min-w-0">
                <Video size={14} className="text-accent shrink-0" />
                <label className="text-xs font-semibold text-text-secondary leading-4 select-none truncate">
                  Proactive video
                </label>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={isProactiveVideoEnabled}
                onClick={handleToggleProactiveVideo}
                title="Enables the model to choose whether to respond proactively to continuous video (such as Screen Share)."
                aria-label="Toggle Proactive video"
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                  isProactiveVideoEnabled
                    ? 'bg-accent/30 border-accent/60'
                    : 'bg-[#231c30]/90 border-border hover:bg-[#2b223b]'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full transition-transform ${
                    isProactiveVideoEnabled
                      ? 'translate-x-[22px] bg-accent'
                      : 'translate-x-[3px] bg-text-secondary/70'
                  }`}
                />
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-col relative mt-auto pt-1">
          <div className="flex items-center justify-between">
            <label
              onClick={() => setIsToolsExpanded((prev) => !prev)}
              className="text-xs font-semibold text-text-secondary cursor-pointer select-none"
            >
              Tools
            </label>
            <button
              type="button"
              onClick={() => setIsToolsExpanded((prev) => !prev)}
              aria-expanded={isToolsExpanded}
              aria-label={isToolsExpanded ? 'Collapse Tools' : 'Expand Tools'}
              title={isToolsExpanded ? 'Collapse Tools' : 'Expand Tools'}
              className="p-0.5 -mr-0.5 text-text-secondary hover:text-text-primary rounded-md hover:bg-white/5 transition-colors cursor-pointer flex items-center justify-center"
            >
              <ChevronUp
                size={14}
                className={`transition-transform duration-200 ${
                  isToolsExpanded ? 'rotate-180' : 'rotate-0'
                }`}
              />
            </button>
          </div>
          <div
            aria-hidden={!isToolsExpanded}
            onTransitionEnd={(e) => {
              if (e.target === e.currentTarget && e.propertyName === 'height' && isToolsExpanded) {
                setIsToolsScrollable(true);
              }
            }}
            className={`bg-[#231c30]/90 rounded-xl border text-sm flex flex-col gap-1 overflow-hidden transition-[height,margin,padding,opacity,border-color] duration-200 ease-out ${
              isToolsExpanded
                ? 'mt-1.5 h-[152px] p-2 border-border opacity-100'
                : 'mt-0 h-0 p-0 border-transparent opacity-0 pointer-events-none'
            }`}
          >
            <div
              className={`flex-1 min-h-0 flex flex-col gap-1 [scrollbar-gutter:auto] ${
                isToolsScrollable ? 'overflow-y-auto' : 'overflow-hidden'
              }`}
            >
              {tools.length === 0 ? (
                <div className="text-text-secondary p-2 text-center flex-1 flex items-center justify-center text-xs">No tools configured</div>
              ) : (
                tools.map(tool => (
                  <div key={tool.name} className="flex items-center gap-3 p-2 rounded-lg hover:bg-white/5 group transition-colors shrink-0">
                    <input 
                      type="checkbox" 
                      title="Enable/Disable Tool"
                      checked={tool.isEnabled} 
                      onChange={() => toggleTool(tool.name)}
                      className="w-4 h-4 accent-accent rounded border-border bg-[#2c2838] focus:ring-accent focus:ring-offset-bg-panel cursor-pointer flex-shrink-0"
                    />
                    <span className="text-xs font-mono truncate flex-1 text-text-primary">{tool.name}</span>
                    <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity shrink-0">
                      <button type="button" title="Edit Tool" onClick={() => setEditingTool({ tool, isNew: false })} className="p-1.5 flex items-center justify-center text-text-secondary hover:text-text-primary hover:bg-white/10 rounded-md transition-colors cursor-pointer"><Edit2 size={13} /></button>
                      <button type="button" title="Delete Tool" onClick={() => removeTool(tool.name)} className="p-1.5 flex items-center justify-center text-text-secondary hover:text-red-400 hover:bg-white/10 rounded-md transition-colors cursor-pointer"><Trash2 size={13} /></button>
                    </div>
                  </div>
                ))
              )}
            </div>
            <button 
              type="button"
              onClick={() => setEditingTool({ tool: { name: 'new_tool', description: '', isEnabled: true, parameters: { type: 'OBJECT', properties: {} } }, isNew: true })}
              className="flex items-center justify-center gap-1.5 w-full py-2 leading-4 rounded-lg text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors shrink-0 border-none cursor-pointer"
            >
              <Plus size={14} /> Add function call
            </button>
          </div>
        </div>
      </div>

      {editingTool && createPortal(
        <ToolModal 
          tool={editingTool.tool} 
          onClose={() => setEditingTool(null)} 
          onSave={(updatedTool) => {
            if (editingTool.isNew) {
              addTool(updatedTool);
            } else {
              updateTool(editingTool.tool.name, updatedTool);
            }
            setEditingTool(null);
          }} 
        />,
        document.body
      )}

      {isSystemPromptModalOpen && createPortal(
        <SystemPromptModal 
          systemPrompt={systemPrompt}
          systemPrompts={activePersona?.systemPrompts}
          selectedSystemPromptIndex={activePersona?.selectedSystemPromptIndex}
          personaId={activePersona?.id || template}
          personaName={currentPersonaName}
          personaTagline={activePersona?.tagline || ''}
          personaNameColor={activeColors.nameColor}
          personaColors={activeColors}
          personaAvatar={activePersona?.avatar || '✨'}
          isAvatarContextEnabled={Boolean(activePersona?.isAvatarContextEnabled)}
          onAutoSaveSystemPrompts={(nextPrompts, nextSelectedIndex) => {
            const nextActivePrompt = nextPrompts[nextSelectedIndex] ?? '';
            setSystemPrompt(nextActivePrompt);
            syncActivePersona(template, {
              systemPrompts: nextPrompts,
              selectedSystemPromptIndex: nextSelectedIndex,
              systemPrompt: nextActivePrompt,
            });
          }}
          onClose={() => setIsSystemPromptModalOpen(false)} 
          onSave={(nextPrompts, nextSelectedIndex, newAvatar, newColors, nextAvatarContextEnabled) => {
            const nextActivePrompt = nextPrompts[nextSelectedIndex] ?? '';
            const sanitizedAvatar = sanitizeAvatarValue(newAvatar);
            setSystemPrompt(nextActivePrompt);
            setIsPersonaAvatarContextEnabled(nextAvatarContextEnabled);
            syncActivePersona(template, {
              systemPrompts: nextPrompts,
              selectedSystemPromptIndex: nextSelectedIndex,
              systemPrompt: nextActivePrompt,
              avatar: sanitizedAvatar,
              colors: newColors,
              isAvatarContextEnabled: nextAvatarContextEnabled,
            });
            setIsSystemPromptModalOpen(false);
          }} 
        />,
        document.body
      )}

      {isOpeningMessageModalOpen && createPortal(
        <OpeningMessageModal 
          openingMessage={openingMessage}
          personaName={currentPersonaName}
          personaNameColor={activeColors.nameColor}
          onClose={() => setIsOpeningMessageModalOpen(false)}
          onSave={handleSaveOpeningMessage}
        />,
        document.body
      )}

      {isPersonaStudioOpen && createPortal(
        <PersonaStudioModal 
          onClose={() => setIsPersonaStudioOpen(false)} 
        />,
        document.body
      )}
    </div>
  );
}
