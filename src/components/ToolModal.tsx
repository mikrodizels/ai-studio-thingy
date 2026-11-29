import { useState, useEffect } from 'react';
import { Tool } from '../lib/types';
import { useAppState } from '../lib/state';
import { playToolSfxSound, preloadToolSfxSound } from '../lib/audioClips';
import { X, Wrench, Volume2, VolumeX } from 'lucide-react';

export function ToolModal({ tool, onClose, onSave }: { tool: Tool | null, onClose: () => void, onSave: (tool: Tool) => void }) {
  const { isToolSfxEnabled, setToolSfxEnabled } = useAppState();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [parameters, setParameters] = useState('');
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(isToolSfxEnabled);
  const [error, setError] = useState('');

  useEffect(() => {
    if (tool) {
      setName(tool.name);
      setDescription(tool.description);
      setParameters(JSON.stringify(tool.parameters, null, 2));
      setSfxEnabled(isToolSfxEnabled);
      setError('');
      preloadToolSfxSound();
    }
  }, [tool, isToolSfxEnabled]);

  if (!tool) return null;

  const handleSave = () => {
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Tool name is required');
      return;
    }
    try {
      const parsed = JSON.parse(parameters);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setError('Parameters must be a valid JSON schema object');
        return;
      }
      if (sfxEnabled !== isToolSfxEnabled) {
        setToolSfxEnabled(sfxEnabled);
      }
      onSave({ ...tool, name: trimmedName, description, parameters: parsed });
    } catch (e) {
      setError('Invalid JSON parameters');
    }
  };

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-md flex items-center justify-center z-50 p-4">
      <div className="bg-[#2a2438] border border-[#ffffff18] rounded-3xl w-full max-w-3xl h-[740px] max-h-[calc(100vh-2rem)] flex flex-col shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#ffffff10] bg-[#231e30] shrink-0">
          <div>
            <h2 className="text-lg font-bold text-text-primary flex items-center gap-2">
              <Wrench className="text-accent" size={20} />
              Edit Function Call
            </h2>
            <p className="text-xs text-text-secondary mt-0.5">
              Define the function name, description, and JSON parameter schema
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-text-secondary hover:text-text-primary rounded-xl hover:bg-white/5 transition-colors cursor-pointer"
          >
            <X size={20} />
          </button>
        </div>

        <div className="flex-1 min-h-0 px-6 pt-3 pb-5 bg-[#251f33] flex flex-col gap-3.5 overflow-y-auto">
          <div className="flex flex-col gap-1 shrink-0">
            <label className="text-xs font-semibold text-text-secondary">Name</label>
            <input
              value={name}
              onChange={e => { setName(e.target.value); if (error) setError(''); }}
              className="block w-full bg-bg-input border border-border rounded-xl px-3.5 py-1.5 text-xs font-medium text-text-primary focus:outline-none focus:border-accent transition-colors font-sans"
            />
          </div>
          <div className="flex-1 basis-0 min-h-[140px] flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-text-secondary shrink-0">Description</label>
            <textarea
              value={description}
              onChange={e => setDescription(e.target.value)}
              className="block flex-1 w-full min-h-0 bg-bg-input border border-border rounded-xl p-3 text-xs text-text-primary leading-relaxed focus:outline-none focus:border-accent resize-none transition-colors font-sans"
            />
          </div>
          <div className="flex-1 basis-0 min-h-[140px] flex flex-col gap-1.5">
            <label className="text-xs font-semibold text-text-secondary shrink-0">Parameters (JSON Schema)</label>
            <textarea
              value={parameters}
              onChange={e => { setParameters(e.target.value); setError(''); }}
              className="block flex-1 w-full min-h-0 bg-bg-input border border-border rounded-xl p-3 text-xs text-text-primary leading-relaxed focus:outline-none focus:border-accent resize-none transition-colors font-sans"
            />
            {error && <span className="text-red-400 text-xs font-medium shrink-0">{error}</span>}
          </div>
        </div>

        <div className="px-6 py-4 border-t border-[#ffffff10] bg-[#231e30] flex justify-end items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              const next = !sfxEnabled;
              setSfxEnabled(next);
              if (next) {
                playToolSfxSound();
              }
            }}
            className={`px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
              sfxEnabled
                ? 'border-accent/45 bg-accent/20 text-accent shadow-xs'
                : 'border-white/10 bg-white/5 text-text-secondary hover:text-text-primary hover:bg-white/10'
            }`}
            title={
              sfxEnabled
                ? 'SFX On — plays sound when agent uses any tool in a live session (Press Save to apply)'
                : 'SFX Off — click to play sound when agent uses any tool in a live session'
            }
            aria-pressed={sfxEnabled}
          >
            {sfxEnabled ? <Volume2 size={13} className="shrink-0" /> : <VolumeX size={13} className="shrink-0" />}
            <span>{sfxEnabled ? 'SFX On' : 'SFX Off'}</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-white/10 text-xs font-semibold text-text-secondary hover:text-text-primary hover:bg-white/5 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="px-5 py-2 rounded-xl bg-accent text-[#1e1a29] text-xs font-semibold hover:bg-accent/90 transition-colors cursor-pointer shadow-sm"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
