import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import { GoogleGenAI, Modality, Type, LiveServerMessage, ThinkingLevel } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PERSONAS_ASSETS_DIR = path.resolve(__dirname, 'public', 'assets', 'personas');
const APP_DEFAULTS_PATH = path.resolve(__dirname, 'src', 'data', 'appDefaults.json');

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

app.use(express.json({ limit: '50mb' }));

// Return JSON errors for malformed or oversized API payloads instead of Express HTML pages
app.use('/api', (err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (!err) return next();
  const status = typeof err.status === 'number' ? err.status : 400;
  const code = err.type || err.code || 'BAD_REQUEST';
  res.status(status).json({
    error: `HTTP ${status} (${code}): ${err.message || 'Invalid API request payload'}`,
  });
});

// Static route for extracted persona avatars and wallpapers
app.use('/assets/personas', express.static(PERSONAS_ASSETS_DIR, {
  setHeaders: (res) => {
    res.setHeader('Cache-Control', 'public, max-age=3600');
  }
}));
app.use('/assets/personas', (_req, res) => {
  res.status(404).end();
});

// Static route for pre-recorded audio with full Range and caching support
app.use('/audio', express.static(path.resolve(__dirname, 'public', 'audio'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.opus')) {
      res.setHeader('Content-Type', 'audio/opus');
    }
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-cache');
  }
}));

// Helper to create server-side Gemini client with AI Studio user agent
function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY environment variable is missing.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      apiVersion: 'v1beta',
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });
}

function parseGeminiApiError(error: any, modelLabel = 'gemini'): { status: number; message: string; isTransient: boolean } {
  let status = typeof error?.status === 'number' ? error.status : 500;
  let rawMessage = typeof error?.message === 'string' && error.message.trim()
    ? error.message.trim()
    : 'Gemini request failed';
  let errorCodeText = typeof error?.code === 'string' ? error.code : '';
  let rpcReason = '';

  // Unwrap nested JSON error payloads emitted by @google/genai SDK
  for (let depth = 0; depth < 3; depth++) {
    if (!rawMessage.startsWith('{')) break;
    try {
      const parsed = JSON.parse(rawMessage);
      const inner = parsed?.error ?? parsed;
      if (typeof inner?.code === 'number') status = inner.code;
      if (typeof inner?.status === 'string') errorCodeText = inner.status;
      if (Array.isArray(inner?.details)) {
        const info = inner.details.find((d: any) => typeof d?.reason === 'string');
        if (info?.reason) rpcReason = info.reason;
      }
      if (typeof inner?.message === 'string' && inner.message.trim()) {
        rawMessage = inner.message.trim();
        continue;
      }
      break;
    } catch {
      break;
    }
  }

  const validStatus = status >= 400 && status < 600 ? status : 500;
  const upperMsg = `${errorCodeText} ${rpcReason} ${rawMessage}`.toUpperCase();
  const isDailyQuotaLimit =
    validStatus === 429 &&
    (upperMsg.includes('PER DAY') || upperMsg.includes('FREE_TIER_REQUESTS') || upperMsg.includes('CURRENT QUOTA'));
  const isTransient =
    (!isDailyQuotaLimit && validStatus === 429) ||
    validStatus === 500 ||
    validStatus === 502 ||
    validStatus === 503 ||
    validStatus === 504 ||
    upperMsg.includes('UNAVAILABLE') ||
    (!isDailyQuotaLimit && upperMsg.includes('RESOURCE_EXHAUSTED')) ||
    upperMsg.includes('HIGH DEMAND') ||
    upperMsg.includes('DEADLINE_EXCEEDED');

  const codeTag = [errorCodeText, rpcReason].filter(Boolean).join('/');
  const codeSuffix = codeTag ? ` ${codeTag}` : '';

  let message = rawMessage;
  if (rawMessage.includes('GEMINI_API_KEY')) {
    message = `HTTP 500 (CONFIG_ERROR): GEMINI_API_KEY is missing in server environment.`;
  } else if (validStatus === 401 || validStatus === 403 || upperMsg.includes('API_KEY_INVALID') || upperMsg.includes('PERMISSION_DENIED')) {
    message = `HTTP ${validStatus}${codeSuffix || ' PERMISSION_DENIED'}: ${rawMessage}`;
  } else if (validStatus === 404 || upperMsg.includes('NOT_FOUND')) {
    message = `HTTP 404${codeSuffix || ' NOT_FOUND'} (${modelLabel}): ${rawMessage}`;
  } else if (validStatus === 429 || upperMsg.includes('RESOURCE_EXHAUSTED') || upperMsg.includes('QUOTA')) {
    message = `HTTP 429${codeSuffix || ' RESOURCE_EXHAUSTED'} (${modelLabel}): ${rawMessage}`;
  } else if (validStatus === 503 || upperMsg.includes('UNAVAILABLE') || upperMsg.includes('HIGH DEMAND')) {
    message = `HTTP 503${codeSuffix || ' UNAVAILABLE'} (${modelLabel}): ${rawMessage}`;
  } else if (validStatus === 504 || upperMsg.includes('DEADLINE_EXCEEDED') || upperMsg.includes('ETIMEDOUT')) {
    message = `HTTP 504${codeSuffix || ' DEADLINE_EXCEEDED'}: ${rawMessage}`;
  } else if (validStatus === 400 || upperMsg.includes('INVALID_ARGUMENT')) {
    message = `HTTP 400${codeSuffix || ' INVALID_ARGUMENT'} (${modelLabel}): ${rawMessage}`;
  } else if (['ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET', 'EAI_AGAIN'].includes(errorCodeText) || upperMsg.includes('FETCH FAILED')) {
    message = `HTTP 502 (${errorCodeText || 'NETWORK_ERROR'}): could not reach Gemini API — ${rawMessage}`;
  } else {
    message = `HTTP ${validStatus}${codeSuffix}: ${rawMessage}`;
  }

  return { status: validStatus, message, isTransient };
}

function formatFlaggedSafetyRatings(ratings: any[] | undefined): string {
  if (!Array.isArray(ratings) || ratings.length === 0) return '';
  const flagged = ratings
    .filter((r) => r && (r.blocked || r.probability === 'HIGH' || r.probability === 'MEDIUM'))
    .map((r) => `${String(r.category || 'UNKNOWN').replace('HARM_CATEGORY_', '')}=${r.probability || 'BLOCKED'}`);
  return flagged.join(', ');
}

const FREE_TEXT_MODEL_CHAIN = [
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-3.5-flash',
  'gemini-3.1-flash-lite',
  'gemini-3.8-flash',
] as const;

function stripJsonCodeFences(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed.startsWith('```')) return trimmed;
  return trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
}

async function generateWithTextFallback(options: {
  ai: GoogleGenAI;
  contents: any;
  buildConfig: (model: string) => Record<string, any>;
  models?: readonly string[];
  requireNonEmptyText?: boolean;
  perModelTimeoutMs?: number;
}): Promise<{ response: any; model: string; triedModels: string[] }> {
  const {
    ai,
    contents,
    buildConfig,
    models = FREE_TEXT_MODEL_CHAIN,
    requireNonEmptyText = true,
    perModelTimeoutMs = 12000,
  } = options;
  const triedModels: string[] = [];
  const perModelErrors: string[] = [];
  let lastError: any = null;
  let lastEmptyResponse: { response: any; model: string } | null = null;

  const safetyBlockReasons = new Set([
    'SAFETY',
    'PROHIBITED_CONTENT',
    'BLOCKLIST',
    'SPII',
    'IMAGE_SAFETY',
    'IMAGE_PROHIBITED_CONTENT',
    'RECITATION',
  ]);

  for (const model of models) {
    triedModels.push(model);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), perModelTimeoutMs);
    try {
      const baseConfig = buildConfig(model);
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          ...baseConfig,
          abortSignal: controller.signal,
        },
      });
      clearTimeout(timeoutId);

      const promptBlocked = Boolean(response.promptFeedback?.blockReason);
      const finishReason = response.candidates?.[0]?.finishReason
        ? String(response.candidates[0].finishReason)
        : '';
      if (promptBlocked || safetyBlockReasons.has(finishReason)) {
        return { response, model, triedModels };
      }

      if (requireNonEmptyText && !(response.text || '').trim()) {
        lastEmptyResponse = { response, model };
        perModelErrors.push(`${model}: empty text (finishReason=${finishReason || 'none'})`);
        console.warn(`Text generation with ${model} returned empty text (finishReason=${finishReason || 'none'}), trying fallback.`);
        continue;
      }

      return { response, model, triedModels };
    } catch (err: any) {
      clearTimeout(timeoutId);
      const isAbort = controller.signal.aborted || err?.name === 'AbortError';
      const normalizedErr = isAbort
        ? Object.assign(new Error(`Request timed out after ${Math.round(perModelTimeoutMs / 1000)}s`), { status: 504, code: 'DEADLINE_EXCEEDED' })
        : err;
      lastError = normalizedErr;
      const parsed = parseGeminiApiError(normalizedErr, model);
      perModelErrors.push(`${model} -> ${parsed.message}`);
      console.warn(`Text generation with ${model} failed (${parsed.status}): ${parsed.message}`);
      const shouldTryNextModel =
        isAbort ||
        parsed.isTransient ||
        parsed.status === 404 ||
        parsed.status === 429;
      if (!shouldTryNextModel) {
        throw Object.assign(normalizedErr, { _triedModels: triedModels, _perModelErrors: perModelErrors });
      }
    }
  }

  if (lastEmptyResponse) {
    return { ...lastEmptyResponse, triedModels };
  }
  const combinedErr: any = lastError || new Error('All Gemini text models failed');
  combinedErr._triedModels = triedModels;
  combinedErr._perModelErrors = perModelErrors;
  throw combinedErr;
}

const DEFAULT_USER_COLOR_THEME = {
  nameColor: '#c4b5fd',
  textColor: '#ededf2',
  bubbleColor: '#2a2438',
  bubbleOpacity: 0.55,
};

function sanitizeUserColorTheme(raw: any) {
  const pickHex = (value: unknown, fallback: string) =>
    typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim()) ? value.trim() : fallback;
  const rawOpacity =
    typeof raw?.bubbleOpacity === 'number' && Number.isFinite(raw.bubbleOpacity)
      ? raw.bubbleOpacity
      : DEFAULT_USER_COLOR_THEME.bubbleOpacity;
  return {
    nameColor: pickHex(raw?.nameColor, DEFAULT_USER_COLOR_THEME.nameColor),
    textColor: pickHex(raw?.textColor, DEFAULT_USER_COLOR_THEME.textColor),
    bubbleColor: pickHex(raw?.bubbleColor, DEFAULT_USER_COLOR_THEME.bubbleColor),
    bubbleOpacity: Math.min(1, Math.max(0.2, Math.round(rawOpacity * 100) / 100)),
  };
}

function buildAvatarContextParts(avatarContext: any): Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> {
  if (!avatarContext || typeof avatarContext !== 'object') return [];
  const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
  const allowedMime = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const isValidInline = (img: any): img is { mimeType: string; data: string } =>
    Boolean(
      img &&
      typeof img === 'object' &&
      typeof img.mimeType === 'string' &&
      allowedMime.has(img.mimeType) &&
      typeof img.data === 'string' &&
      img.data.length > 0 &&
      img.data.length < 8_000_000
    );

  const safePersonaName =
    typeof avatarContext.personaName === 'string' && avatarContext.personaName.trim()
      ? avatarContext.personaName.trim()
      : 'Assistant';
  const safeUserName =
    typeof avatarContext.userName === 'string' && avatarContext.userName.trim()
      ? avatarContext.userName.trim()
      : 'User';

  if (isValidInline(avatarContext.personaImage)) {
    parts.push({
      text: `[Visual Reference — Assistant Appearance (${safePersonaName})]: This 480x480 portrait shows how ${safePersonaName} looks. Keep her personality, demeanor, and self-perception consistent with her appearance.`
    });
    parts.push({
      inlineData: {
        mimeType: avatarContext.personaImage.mimeType,
        data: avatarContext.personaImage.data,
      }
    });
  }

  if (isValidInline(avatarContext.userImage)) {
    parts.push({
      text: `[Visual Reference — User Appearance (${safeUserName})]: This 480x480 portrait shows how ${safeUserName} looks. Factor his visual appearance naturally into reactions and descriptions without mentioning image files.`
    });
    parts.push({
      inlineData: {
        mimeType: avatarContext.userImage.mimeType,
        data: avatarContext.userImage.data,
      }
    });
  }

  return parts;
}

function sanitizeToolsPayload(rawTools: unknown) {
  if (!Array.isArray(rawTools)) return [];
  const seen = new Set<string>();
  const sanitized: Array<{
    name: string;
    description: string;
    parameters: Record<string, any>;
    isEnabled: boolean;
  }> = [];

  for (const item of rawTools.slice(0, 100)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const candidate = item as {
      name?: unknown;
      description?: unknown;
      parameters?: unknown;
      isEnabled?: unknown;
    };
    const name = typeof candidate.name === 'string' ? candidate.name.trim().slice(0, 120) : '';
    if (!name || seen.has(name)) continue;
    seen.add(name);

    const parameters =
      candidate.parameters &&
      typeof candidate.parameters === 'object' &&
      !Array.isArray(candidate.parameters)
        ? (candidate.parameters as Record<string, any>)
        : { type: 'OBJECT', properties: {} };

    sanitized.push({
      name,
      description: typeof candidate.description === 'string' ? candidate.description.slice(0, 16000) : '',
      parameters,
      isEnabled: Boolean(candidate.isEnabled),
    });
  }

  return sanitized;
}

// Save current local settings, personas, and extracted assets as built-in app defaults (dev workspace only)
app.post('/api/dev/save-defaults', (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    res.status(403).json({
      ok: false,
      fallbackDownload: true,
      error: 'Saving defaults to source files is only available in the editable workspace.'
    });
    return;
  }

  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ ok: false, error: 'Invalid defaults payload.' });
      return;
    }

    const rawPersonas = body.personas;
    if (!Array.isArray(rawPersonas) || rawPersonas.length === 0 || rawPersonas.length > 100) {
      res.status(400).json({ ok: false, error: 'A valid non-empty personas array is required.' });
      return;
    }

    fs.mkdirSync(path.dirname(APP_DEFAULTS_PATH), { recursive: true });

    const MAX_IMAGE_BYTES = 15 * 1024 * 1024;
    const MIME_BY_EXT: Record<string, string> = {
      '.webp': 'image/webp',
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
    };

    const inlineAsset = (value: unknown, safeId: string, kind: 'avatar' | 'wallpaper'): string => {
      if (typeof value !== 'string') return '';
      const trimmed = value.trim();
      if (!trimmed) return '';

      const dataMatch = trimmed.match(/^data:image\/(webp|png|jpeg|jpg);base64,([A-Za-z0-9+/=]+)$/i);
      if (dataMatch) {
        const buf = Buffer.from(dataMatch[2], 'base64');
        if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) {
          throw new Error(`Invalid or oversized ${kind} image for ${safeId}.`);
        }
        return trimmed;
      }

      if (trimmed.startsWith('/assets/personas/')) {
        const basename = path.basename(trimmed);
        if (`/assets/personas/${basename}` === trimmed && /^[a-zA-Z0-9._-]+$/.test(basename)) {
          const candidatePath = path.resolve(PERSONAS_ASSETS_DIR, basename);
          if (
            candidatePath.startsWith(PERSONAS_ASSETS_DIR + path.sep) &&
            fs.existsSync(candidatePath) &&
            fs.statSync(candidatePath).isFile()
          ) {
            const buf = fs.readFileSync(candidatePath);
            if (buf.length > 0 && buf.length <= MAX_IMAGE_BYTES) {
              const ext = path.extname(basename).toLowerCase();
              const mime = MIME_BY_EXT[ext] || 'image/webp';
              return `data:${mime};base64,${buf.toString('base64')}`;
            }
          }
        }
      }

      return trimmed;
    };

    const sanitizedPersonas = rawPersonas.map((item: any, idx: number) => {
      if (!item || typeof item !== 'object') {
        throw new Error(`Invalid persona entry at index ${idx}.`);
      }
      const rawId = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `persona-${idx}`;
      const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '_') || `persona-${idx}`;

      return {
        ...item,
        id: rawId,
        avatar: inlineAsset(item.avatar, safeId, 'avatar') || '✨',
        wallpaper: inlineAsset(item.wallpaper, safeId, 'wallpaper'),
      };
    });

    const rawUser = body.user;
    let normalizedUser: Record<string, any> | undefined;
    if (rawUser && typeof rawUser === 'object' && !Array.isArray(rawUser)) {
      const userAvatar = inlineAsset(rawUser.avatar, 'user', 'avatar');
      normalizedUser = {
        name: typeof rawUser.name === 'string' ? rawUser.name : 'Oscar',
        info: typeof rawUser.info === 'string' ? rawUser.info : '',
        avatar: userAvatar,
        colors: sanitizeUserColorTheme(rawUser.colors),
        isInfoEnabled: Boolean(rawUser.isInfoEnabled),
        isAvatarContextEnabled: Boolean(rawUser.isAvatarContextEnabled),
      };
    }

    let normalizedSkipPrompt: { continuationPrompt: string } | string | null = null;
    if (typeof body.skipPrompt === 'string' && body.skipPrompt.trim()) {
      normalizedSkipPrompt = { continuationPrompt: body.skipPrompt };
    } else if (body.skipPrompt && typeof body.skipPrompt === 'object') {
      const candidate = (body.skipPrompt as { continuationPrompt?: unknown }).continuationPrompt;
      if (typeof candidate === 'string' && candidate.trim()) {
        normalizedSkipPrompt = { continuationPrompt: candidate };
      }
    }

    const vc = body.voiceCommands;
    const normalizedVoiceCommands = {
      isEnabled: Boolean(vc && typeof vc === 'object' ? vc.isEnabled : false),
      hardResetKeywords:
        vc && typeof vc === 'object' && typeof vc.hardResetKeywords === 'string' && vc.hardResetKeywords.trim()
          ? vc.hardResetKeywords
          : 'Reset',
    };

    const rb = body.replyBlacklist;
    let normalizedReplyBlacklist: Record<string, any> | undefined;
    if (rb && typeof rb === 'object' && !Array.isArray(rb)) {
      const phrases = Array.isArray(rb.phrases)
        ? rb.phrases
            .filter((entry: unknown): entry is string => typeof entry === 'string' && entry.trim().length > 0)
            .map((entry: string) => entry.trim())
            .slice(0, 200)
        : [];
      const thresholdRaw = typeof rb.consecutiveThreshold === 'number' && Number.isFinite(rb.consecutiveThreshold)
        ? rb.consecutiveThreshold
        : 3;
      const fallbackSnapback =
        typeof rb.snapbackText === 'string' && rb.snapbackText.trim()
          ? rb.snapbackText.trim()
          : 'ugh... like';
      const rawVariants = Array.isArray(rb.snapbackVariants)
        ? rb.snapbackVariants
            .filter((entry: unknown): entry is string => typeof entry === 'string' && entry.trim().length > 0)
            .map((entry: string) => entry.trim())
            .slice(0, 5)
        : [];
      const snapbackVariants = rawVariants.length > 0 ? rawVariants : [fallbackSnapback];
      normalizedReplyBlacklist = {
        phrases,
        consecutiveThreshold: Math.min(10, Math.max(1, Math.round(thresholdRaw))),
        recoveryMode: rb.recoveryMode === 'snapback' ? 'snapback' : 'regenerate',
        snapbackText: snapbackVariants[0],
        snapbackVariants,
        snapbackAutoContinue: Boolean(rb.snapbackAutoContinue),
        snapbackSoundEnabled: Boolean(rb.snapbackSoundEnabled),
        snapbackDeleteOrphaned:
          rb.snapbackDeleteOrphaned !== undefined ? Boolean(rb.snapbackDeleteOrphaned) : true,
      };
    }

    let normalizedTools: ReturnType<typeof sanitizeToolsPayload> | undefined;
    if (Array.isArray(body.tools)) {
      normalizedTools = sanitizeToolsPayload(body.tools);
    } else if (fs.existsSync(APP_DEFAULTS_PATH)) {
      try {
        const existingRaw = JSON.parse(fs.readFileSync(APP_DEFAULTS_PATH, 'utf8'));
        if (Array.isArray(existingRaw?.tools)) {
          normalizedTools = sanitizeToolsPayload(existingRaw.tools);
        }
      } catch (e) {}
    }

    const payload = {
      personas: sanitizedPersonas,
      ...(normalizedUser ? { user: normalizedUser } : {}),
      skipPrompt: normalizedSkipPrompt,
      voiceCommands: normalizedVoiceCommands,
      ...(normalizedReplyBlacklist ? { replyBlacklist: normalizedReplyBlacklist } : {}),
      ...(normalizedTools ? { tools: normalizedTools } : {}),
    };

    fs.writeFileSync(APP_DEFAULTS_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');

    res.json({
      ok: true,
      personaCount: sanitizedPersonas.length,
      personas: sanitizedPersonas,
      ...(normalizedUser ? { user: normalizedUser } : {}),
    });
  } catch (err: any) {
    console.error('Error saving app defaults:', err);
    res.status(500).json({ ok: false, error: err?.message || 'Failed to save app defaults.' });
  }
});

// Save function call tools permanently into built-in app defaults (dev workspace only)
app.post('/api/dev/save-tools', (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    res.status(403).json({
      ok: false,
      error: 'Saving tool defaults to source files is only available in the editable workspace.',
    });
    return;
  }

  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body) || !Array.isArray(body.tools)) {
      res.status(400).json({ ok: false, error: 'A valid tools array is required.' });
      return;
    }

    const sanitizedTools = sanitizeToolsPayload(body.tools);
    fs.mkdirSync(path.dirname(APP_DEFAULTS_PATH), { recursive: true });

    let existingDefaults: Record<string, any> = {};
    if (fs.existsSync(APP_DEFAULTS_PATH)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(APP_DEFAULTS_PATH, 'utf8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          existingDefaults = parsed;
        }
      } catch (e) {}
    }

    const nextToolSfxEnabled =
      typeof body.toolSfxEnabled === 'boolean'
        ? body.toolSfxEnabled
        : Boolean(existingDefaults.toolSfxEnabled);

    const nextDefaults = {
      ...existingDefaults,
      tools: sanitizedTools,
      toolSfxEnabled: nextToolSfxEnabled,
    };

    fs.writeFileSync(APP_DEFAULTS_PATH, JSON.stringify(nextDefaults, null, 2) + '\n', 'utf8');
    res.json({ ok: true, tools: sanitizedTools, toolSfxEnabled: nextToolSfxEnabled });
  } catch (err: any) {
    console.error('Error saving tools defaults:', err);
    res.status(500).json({ ok: false, error: err?.message || 'Failed to save tools defaults.' });
  }
});

// Impersonate endpoint: predicts user's next message
app.post('/api/gemini/impersonate', async (req, res) => {
  try {
    const { userName, userInfo, isUserInfoEnabled, systemPrompt, storyMemory, recentHistory, avatarContext } = req.body;
    const ai = getGeminiClient();

    const userDetails = isUserInfoEnabled && userInfo 
      ? `User Details & Persona:\n${userInfo}\n` 
      : '';
    const memorySection =
      typeof storyMemory === 'string' && storyMemory.trim()
        ? `Long-Term Story Memory:\n${storyMemory.trim()}\n`
        : '';

    const prompt = `You are predicting the exact next chat message from the user named "${userName || 'User'}".
${userDetails}
Assistant Persona:
${systemPrompt || ''}

${memorySection}Recent Conversation:
${recentHistory && recentHistory.length > 0 ? recentHistory.join('\n') : '(The conversation has just started)'}

Task:
Predict what ${userName || 'User'} would naturally type in response at this moment, strictly in character with their persona and current conversation flow.
Output ONLY the raw text response that ${userName || 'User'} will type in the chat input box. No quotes, no prefix, no explanations.`;

    const avatarParts = buildAvatarContextParts(avatarContext);
    const contents = avatarParts.length > 0
      ? [{ role: 'user', parts: [...avatarParts, { text: prompt }] }]
      : prompt;

    const systemInstruction = `You are an AI assistant impersonating the user ${userName || 'User'}. Generate ONLY what the user will say next as a plain string, without quotation marks, speaker tags, or extra commentary.`;
    const { response } = await generateWithTextFallback({
      ai,
      contents,
      buildConfig: (model) => ({
        ...(model === 'gemini-4-hydrogen' || model === 'gemini-3.1-flash-lite'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        systemInstruction,
      }),
    });

    const predictedText = (response.text || '').trim().replace(/^["']|["']$/g, '');
    res.json({ text: predictedText });
  } catch (error: any) {
    console.error('Impersonate error:', error);
    const triedLabel = Array.isArray(error?._triedModels) && error._triedModels.length > 0
      ? error._triedModels.join(', ')
      : 'gemini';
    const { status, message } = parseGeminiApiError(error, triedLabel);
    const detailSummary = Array.isArray(error?._perModelErrors) && error._perModelErrors.length > 0
      ? error._perModelErrors.join(' | ')
      : message;
    res.status(status).json({ error: detailSummary || 'Failed to predict response' });
  }
});

// Regenerate variant endpoint: creates a distinct variant of the agent turn
app.post('/api/gemini/regenerate-variant', async (req, res) => {
  try {
    const { userName, userInfo, isUserInfoEnabled, systemPrompt, storyMemory, recentPrior, previousRepliesList, hasThinking, template, avatarContext } = req.body;
    const ai = getGeminiClient();

    const userDetails = isUserInfoEnabled && userInfo 
      ? `User Details & Persona:\n${userInfo}\n` 
      : '';
    const memorySection =
      typeof storyMemory === 'string' && storyMemory.trim()
        ? `Long-Term Story Memory:\n${storyMemory.trim()}\n`
        : '';

    const prompt = `You are roleplaying as the assistant in an ongoing spoken dialogue.
Assistant Persona:
${systemPrompt || ''}

User Name: ${userName || 'User'}
${userDetails}
${memorySection}Recent Conversation History prior to this turn:
${recentPrior && recentPrior.length > 0 ? recentPrior.join('\n') : '(Beginning of conversation)'}

Existing variations previously generated for this turn:
${previousRepliesList || ''}

TASK:
Generate a completely NEW and DIFFERENT in-character response variant from the assistant to the user.

CRITICAL RULES:
1. The new variant MUST differ significantly from all previous variants in phrasing, sentence structure, word choice, length, and delivery, while staying strictly in character with the assistant's persona.
2. NEVER mention or acknowledge that this is a regeneration, alternate option, rewrite, or second try. Do not say "Alternatively", "Let me rephrase", "Or", etc. Speak completely naturally as if this is your one and only response.
3. Stay 100% in character with no fourth-wall breaking.
${hasThinking ? '4. Provide the assistant\'s internal in-character reasoning/thinking in the "thinking" field strictly in character without mentioning regeneration.' : ''}`;

    const responseSchema = hasThinking ? {
      type: Type.OBJECT,
      properties: {
        thinking: { type: Type.STRING, description: "Internal in-character reasoning before speaking" },
        response: { type: Type.STRING, description: "Spoken in-character response to the user" }
      },
      required: ["response", "thinking"]
    } : {
      type: Type.OBJECT,
      properties: {
        response: { type: Type.STRING, description: "Spoken in-character response to the user" }
      },
      required: ["response"]
    };

    const avatarParts = buildAvatarContextParts(avatarContext);
    const contents = avatarParts.length > 0
      ? [{ role: 'user', parts: [...avatarParts, { text: prompt }] }]
      : prompt;

    const systemInstruction = `You are the roleplay assistant ${template || 'Assistant'}. Always stay completely in character. Never break the fourth wall or mention that this is a regenerated or alternative response.`;
    const { response: result } = await generateWithTextFallback({
      ai,
      contents,
      buildConfig: (model) => ({
        ...(model === 'gemini-4-hydrogen' || model === 'gemini-3.1-flash-lite'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        responseMimeType: 'application/json',
        responseSchema,
        systemInstruction,
      }),
    });

    const parsed = JSON.parse(stripJsonCodeFences(result.text || '{}'));
    const newText = (parsed.response || '').trim();
    const newThinking = parsed.thinking ? String(parsed.thinking).trim() : undefined;

    res.json({ text: newText, thinkingText: newThinking });
  } catch (error: any) {
    console.error('Regenerate variant error:', error);
    const triedLabel = Array.isArray(error?._triedModels) && error._triedModels.length > 0
      ? error._triedModels.join(', ')
      : 'gemini';
    const { status, message } = parseGeminiApiError(error, triedLabel);
    res.status(status).json({ error: message || 'Failed to regenerate variant' });
  }
});

// Generate 3 novel autoprompt variants tailored to the persona's full context
app.post('/api/gemini/generate-autoprompts', async (req, res) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      res.status(400).json({ error: 'Invalid Request (400): payload must be a JSON object.' });
      return;
    }

    const {
      personaName,
      tagline,
      systemPrompt,
      openingMessage,
      isOpeningMessageEnabled,
      avatarEmoji,
      avatarImage,
      existingVariations,
      count,
    } = req.body;

    const rawCount = typeof count === 'number' ? count : Number(count);
    const safeCount = Number.isFinite(rawCount)
      ? Math.min(5, Math.max(1, Math.round(rawCount)))
      : 3;

    const ai = getGeminiClient();
    const safeName = typeof personaName === 'string' && personaName.trim() ? personaName.trim() : 'Persona';
    const safeTagline = typeof tagline === 'string' ? tagline.trim() : '';
    const safeSystemPrompt = typeof systemPrompt === 'string' ? systemPrompt.trim() : '';
    const safeOpeningMessage = typeof openingMessage === 'string' ? openingMessage.trim() : '';
    const safeEmoji = typeof avatarEmoji === 'string' ? avatarEmoji.trim() : '';

    const normalizedExisting: Array<{ name: string; text: string; isActive: boolean }> = Array.isArray(existingVariations)
      ? existingVariations
          .filter((item: any) => item && typeof item.text === 'string' && item.text.trim().length > 0)
          .map((item: any, idx: number) => ({
            name:
              typeof item.name === 'string' && item.name.trim()
                ? item.name.trim()
                : `Autoprompt ${idx + 1}`,
            text: item.text.trim(),
            isActive: item.isActive !== false,
          }))
      : [];

    const allowedMime = new Set(['image/jpeg', 'image/png', 'image/webp']);
    const validAvatarImage =
      avatarImage &&
      typeof avatarImage === 'object' &&
      typeof avatarImage.mimeType === 'string' &&
      allowedMime.has(avatarImage.mimeType) &&
      typeof avatarImage.data === 'string' &&
      avatarImage.data.length > 0 &&
      avatarImage.data.length < 8_000_000
        ? { mimeType: avatarImage.mimeType as string, data: avatarImage.data as string }
        : null;

    const existingSection =
      normalizedExisting.length > 0
        ? normalizedExisting
            .map(
              (v, i) =>
                `${i + 1}. [${v.name}]${v.isActive ? '' : ' (inactive)'}:\n"""\n${v.text}\n"""`
            )
            .join('\n\n')
        : '(None yet — the persona library is currently empty.)';

    const promptText = `Create ${
      safeCount === 1
        ? '1 brand-new, unique autoprompt variation'
        : `exactly ${safeCount} brand-new, unique autoprompt variations`
    } for an interactive voice-roleplay AI persona.

HOW AUTOPROMPTS WORK:
When the user stays quiet and an initiative timer fires, one active autoprompt from the persona's library is injected to direct her very next spoken in-character reply.

PERSONA CONTEXT:
- Full Name: ${safeName}${safeTagline ? `\n- Short Description: ${safeTagline}` : ''}
- Avatar: ${
      validAvatarImage
        ? 'Attached image portrait (study her facial expression, styling, clothing, hair, vibe, and appearance closely and let it shape the topics, self-references, and energy).'
        : safeEmoji
          ? `Emoji avatar "${safeEmoji}"`
          : 'Not set'
    }
- Opening Message${safeOpeningMessage ? ` (${isOpeningMessageEnabled ? 'enabled' : 'drafted'})` : ''}: ${
      safeOpeningMessage ? `"""\n${safeOpeningMessage}\n"""` : '(None)'
    }
- System Prompt:
"""
${safeSystemPrompt || '(No system prompt provided yet.)'}
"""

EXISTING AUTOPROMPTS IN LIBRARY (${normalizedExisting.length}):
${existingSection}

REQUIREMENTS:
1. Study the existing autoprompts closely (if any exist): match their formatting style, voice/perspective (e.g. second-person director instructions like "Talk about..." / "Improvise..." vs short spoken lines), approximate sentence count/length, bracketed audio/expression tags (such as <laugh>, <giggle>, <sigh>, <ugh>, etc.) if used, topics, kinks/dynamics, and overall vibe.
2. If no existing autoprompts exist yet, craft concise, vivid, highly playable second-person initiative directives tailored directly to ${safeName}'s Full Name, System Prompt, Opening Message, and Avatar appearance.
3. Make ${
      safeCount === 1
        ? 'this new variant'
        : `all ${safeCount} new variants`
    } genuinely NOVEL and DISTINCT${safeCount > 1 ? ' from one another and' : ''} from every existing autoprompt—do not copy, paraphrase, or repeat existing scenarios.
4. Give ${
      safeCount === 1 ? 'the variant' : `each of the ${safeCount} variants`
    } a short, catchy, descriptive, unique "name" (2 to 4 words, Title Case) that does not match any existing variation name above.`;

    const contents = validAvatarImage
      ? {
          parts: [
            { inlineData: validAvatarImage },
            { text: promptText },
          ],
        }
      : promptText;

    const autopromptSchema = {
      type: Type.OBJECT,
      properties: {
        variations: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              name: {
                type: Type.STRING,
                description: 'Short 2-4 word unique label for this autoprompt variation.',
              },
              text: {
                type: Type.STRING,
                description: 'Full autoprompt text matching the persona style and formatting.',
              },
            },
            required: ['name', 'text'],
          },
        },
      },
      required: ['variations'],
    };

    const { response, model: usedModel } = await generateWithTextFallback({
      ai,
      contents,
      buildConfig: (model) => ({
        ...(model === 'gemini-4-hydrogen'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM } }
          : model === 'gemini-3.1-flash-lite'
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
        systemInstruction:
          `You are an expert creative writer and roleplay scenario designer. Return strictly valid JSON matching the requested schema with ${
            safeCount === 1
              ? 'exactly 1 unique, deeply in-character autoprompt variant'
              : `exactly ${safeCount} unique, deeply in-character autoprompt variants`
          }.`,
        responseMimeType: 'application/json',
        responseSchema: autopromptSchema,
      }),
    });

    const usage = response.usageMetadata;
    const tokenInfo = usage
      ? `model=${usedModel}, prompt=${usage.promptTokenCount ?? '?'}tok, thoughts=${usage.thoughtsTokenCount ?? 0}tok, out=${usage.candidatesTokenCount ?? 0}tok`
      : `model=${usedModel}`;

    const promptBlockReason = response.promptFeedback?.blockReason;
    if (promptBlockReason) {
      const detail = response.promptFeedback?.blockReasonMessage;
      const flagged = formatFlaggedSafetyRatings(response.promptFeedback?.safetyRatings);
      res.status(422).json({
        error: `HTTP 422 Prompt Blocked (${promptBlockReason}${flagged ? ` · ${flagged}` : ''}): ${detail || 'prompt, avatar, or existing autoprompts triggered safety filter'}`,
      });
      return;
    }

    const candidateCount = Array.isArray(response.candidates) ? response.candidates.length : 0;
    const candidate = response.candidates?.[0];
    const finishReason = candidate?.finishReason ? String(candidate.finishReason) : '';
    const finishMessage = candidate?.finishMessage ? String(candidate.finishMessage).trim() : '';
    const candidateSafety = formatFlaggedSafetyRatings(candidate?.safetyRatings);
    const safetyBlockReasons = new Set(['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'SPII', 'IMAGE_SAFETY', 'IMAGE_PROHIBITED_CONTENT']);
    if (safetyBlockReasons.has(finishReason)) {
      res.status(422).json({
        error: `HTTP 422 Output Blocked (${finishReason}${candidateSafety ? ` · ${candidateSafety}` : ''}): ${finishMessage || 'persona prompt or existing autoprompts triggered content policy'}`,
      });
      return;
    }
    if (finishReason === 'RECITATION') {
      res.status(422).json({
        error: `HTTP 422 Blocked (RECITATION): ${finishMessage || 'generated output matched protected source text'}`,
      });
      return;
    }

    const rawText = stripJsonCodeFences(response.text || '');
    if (!rawText) {
      const diag = [
        `candidates=${candidateCount}`,
        finishReason ? `finishReason=${finishReason}` : '',
        candidateSafety ? `safety=${candidateSafety}` : '',
        tokenInfo,
      ].filter(Boolean).join(', ');
      res.status(502).json({
        error: `HTTP 502 Empty Gemini Text (${diag})${finishMessage ? `: ${finishMessage}` : ''}`,
      });
      return;
    }

    let parsed: any;
    try {
      parsed = JSON.parse(rawText);
    } catch (jsonErr: any) {
      const snippet = rawText.replace(/\s+/g, ' ').slice(0, 120);
      const diag = [
        finishReason ? `finishReason=${finishReason}` : '',
        tokenInfo,
      ].filter(Boolean).join(', ');
      res.status(502).json({
        error: `HTTP 502 Malformed JSON (${diag || 'parse error'}): ${jsonErr?.message || 'invalid JSON'} — "${snippet}"`,
      });
      return;
    }

    const rawList = Array.isArray(parsed?.variations) ? parsed.variations : [];
    const variations = rawList
      .slice(0, safeCount)
      .map((item: any) => ({
        name: typeof item?.name === 'string' ? item.name.trim() : '',
        text: typeof item?.text === 'string' ? item.text.trim() : '',
      }))
      .filter((item: { name: string; text: string }) => item.text.length > 0);

    if (variations.length === 0) {
      const parsedKeys = parsed && typeof parsed === 'object' ? Object.keys(parsed).join(', ') || 'none' : typeof parsed;
      res.status(502).json({
        error: `HTTP 502 Schema Mismatch (rawItems=${rawList.length}, keys=[${parsedKeys}]${finishReason ? `, finishReason=${finishReason}` : ''}, ${tokenInfo})`,
      });
      return;
    }

    res.json({ variations });
  } catch (error: any) {
    console.error('Generate autoprompts error:', error);
    const triedLabel = Array.isArray(error?._triedModels) && error._triedModels.length > 0
      ? error._triedModels.join(', ')
      : 'gemini';
    const { status, message } = parseGeminiApiError(error, triedLabel);
    const detailSummary = Array.isArray(error?._perModelErrors) && error._perModelErrors.length > 0
      ? error._perModelErrors.join(' | ')
      : message;
    res.status(status).json({ error: detailSummary || `HTTP ${status}: Failed to generate autoprompts` });
  }
});

// Flash rolling memory summarizer: compacts aged turns into persistent continuity brief
app.post('/api/gemini/summarize-memory', async (req, res) => {
  try {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ error: 'Invalid memory summarization payload.' });
      return;
    }

    const personaName =
      typeof body.personaName === 'string' && body.personaName.trim()
        ? body.personaName.trim().slice(0, 80)
        : 'Assistant';
    const userName =
      typeof body.userName === 'string' && body.userName.trim()
        ? body.userName.trim().slice(0, 80)
        : 'User';
    const existingSummary =
      typeof body.existingSummary === 'string' ? body.existingSummary.trim().slice(0, 6000) : '';
    const personaBrief =
      typeof body.systemPrompt === 'string' ? body.systemPrompt.trim().slice(0, 2000) : '';

    const rawTurns = Array.isArray(body.turnsToMerge) ? body.turnsToMerge : [];
    const safeTurns = rawTurns
      .filter((t: any) => t && typeof t === 'object' && typeof t.text === 'string' && t.text.trim().length > 0)
      .slice(-120)
      .map((t: any) => {
        const speaker = t.role === 'user' ? userName : personaName;
        return `${speaker}: ${t.text.trim().slice(0, 1500)}`;
      });

    if (safeTurns.length === 0 && !existingSummary) {
      res.json({ summary: '', updatedAt: new Date().toISOString() });
      return;
    }

    if (safeTurns.length === 0) {
      res.json({ summary: existingSummary, updatedAt: new Date().toISOString() });
      return;
    }

    const ai = getGeminiClient();
    const prompt = `Maintain an accurate, compact long-term Story & Continuity Memory brief for an ongoing roleplay conversation between ${personaName} (assistant) and ${userName} (user).

Persona Context Reference (do NOT repeat verbatim, just understand who ${personaName} is):
${personaBrief || '(None provided)'}

Previous Memory Brief:
${existingSummary || '(None yet — this is the first compaction)'}

Newly Aged Dialogue Turns to Fold Into Memory:
${safeTurns.join('\n')}

TASK:
Merge the Previous Memory Brief with the Newly Aged Dialogue Turns into one updated, concise continuity brief (maximum 360 words).

Use these exact section headers (omit a section only if completely empty):
- Current Scene & Situation:
- Key Plot Events:
- Relationship & Emotional Dynamic:
- Physical, Clothing & Visual Continuity:
- Active Promises, Rules & Nicknames:

STRICT RULES:
1. Preserve concrete names, locations, clothing/appearance state, agreements, countdowns/challenges, and emotional shifts.
2. Never judge, censor, moralize, or soften adult/fictional roleplay context—record facts objectively in concise third-person bullets.
3. Do NOT invent details not supported by the Previous Memory Brief or Newly Aged Dialogue Turns.
4. Output ONLY the clean plain-text memory brief with no preamble or closing remarks.`;

    const { response } = await generateWithTextFallback({
      ai,
      contents: prompt,
      buildConfig: (model) => ({
        ...(model === 'gemini-4-hydrogen' || model === 'gemini-3.1-flash-lite'
          ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
          : {}),
        systemInstruction:
          'You are a neutral continuity archivist for an interactive roleplay studio. Summarize factual plot, physical state, visual details, and relationship dynamics accurately and concisely under 360 words.',
      }),
    });

    const summary = (response.text || '').trim() || existingSummary;
    res.json({
      summary,
      updatedAt: new Date().toISOString(),
    });
  } catch (error: any) {
    console.error('Summarize memory error:', error);
    const triedLabel = Array.isArray(error?._triedModels) && error._triedModels.length > 0
      ? error._triedModels.join(', ')
      : 'gemini';
    const { status, message } = parseGeminiApiError(error, triedLabel);
    res.status(status).json({ error: message || 'Failed to summarize story memory' });
  }
});

// TTS audio generation endpoint
app.post('/api/gemini/tts', async (req, res) => {
  try {
    const { text, voiceName, style, disableFallback } = req.body;
    const ai = getGeminiClient();

    const modelsToTry = disableFallback
      ? ['gemini-3.8-flash-tts']
      : ['gemini-3.8-flash-tts', 'gemini-2.5-flash-preview-tts'];
    let audioBase64: string | null = null;
    const trimmedStyle = typeof style === 'string' ? style.trim() : '';

    let lastError: any = null;

    for (const model of modelsToTry) {
      try {
        const contents: any =
          trimmedStyle && model.startsWith('gemini-3.8')
            ? [
                {
                  role: 'user',
                  parts: [
                    {
                      text: `${text}`,
                      speechMetadata: { style: trimmedStyle },
                    },
                  ],
                },
              ]
            : `${text}`;

        const response = await ai.models.generateContent({
          model,
          contents,
          config: {
            responseModalities: [Modality.AUDIO],
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName: voiceName || 'Zephyr' }
              }
            }
          }
        });
        const part = response.candidates?.[0]?.content?.parts?.[0];
        if (part?.inlineData?.data) {
          audioBase64 = part.inlineData.data;
          break;
        }
      } catch (err: any) {
        lastError = err;
        console.warn(`TTS with ${model} failed:`, err?.message || err);
      }
    }

    if (audioBase64) {
      res.json({ audioBase64 });
    } else {
      res.status(500).json({ error: lastError?.message || 'Failed to generate speech audio' });
    }
  } catch (error: any) {
    console.error('TTS error:', error);
    res.status(500).json({ error: error?.message || 'Failed to generate speech' });
  }
});

// Speech transcription endpoint for Live audio turns (e.g., gemini-3.8-live turn-buffered mic input)
app.post('/api/gemini/transcribe', async (req, res) => {
  try {
    const body = req.body;
    const rawBase64 = typeof body?.audioBase64 === 'string' ? body.audioBase64.trim() : '';
    const sampleRateRaw = Number(body?.sampleRate);
    const sampleRate =
      Number.isFinite(sampleRateRaw) && sampleRateRaw >= 8000 && sampleRateRaw <= 48000
        ? Math.round(sampleRateRaw)
        : 16000;

    if (!rawBase64) {
      res.status(400).json({ error: 'audioBase64 is required' });
      return;
    }

    const pcmBuffer = Buffer.from(rawBase64, 'base64');
    if (pcmBuffer.length === 0 || pcmBuffer.length > 20 * 1024 * 1024) {
      res.status(400).json({ error: 'Invalid PCM audio payload size' });
      return;
    }

    const wavBuffer = pcmToWav(pcmBuffer, sampleRate);
    const ai = getGeminiClient();
    const response = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: 'audio/wav',
              data: wavBuffer.toString('base64'),
            },
          },
          {
            text: 'Transcribe the exact spoken words from this audio clip verbatim with natural punctuation. If there is only silence or non-speech background noise with no spoken words, return an empty string.',
          },
        ],
      },
    });

    const text = (response.text || '').trim();
    res.json({ text });
  } catch (error: any) {
    console.error('Transcribe error:', error);
    res.status(500).json({ error: error?.message || 'Failed to transcribe audio' });
  }
});

function pcmToWav(pcmBuffer: Buffer, sampleRate = 24000) {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = pcmBuffer.length;
  const chunkSize = 36 + dataSize;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(chunkSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  pcmBuffer.copy(buffer, 44);

  return buffer;
}

function resolveLiveModel(modelId?: string): string {
  if (!modelId || modelId === 'gemini-3.1-pro-preview') {
    return 'gemini-3.1-flash-live-preview';
  }
  return modelId;
}

async function generateLivePreviewWav({
  model,
  voiceName,
  systemInstruction,
  userPrompt,
}: {
  model?: string;
  voiceName?: string;
  systemInstruction: string;
  userPrompt: string;
}): Promise<Buffer> {
  const ai = getGeminiClient();
  const liveModel = resolveLiveModel(model);

  return new Promise<Buffer>((resolve, reject) => {
    const audioChunks: Buffer[] = [];
    let isResolved = false;
    let lastErrorMessage: string | null = null;
    let sessionRef: any = null;

    const cleanupTimeout = setTimeout(() => {
      finish(sessionRef);
    }, 12000);

    const finish = (session: any) => {
      if (isResolved) return;
      isResolved = true;
      clearTimeout(cleanupTimeout);
      try { session?.close(); } catch (e) {}

      if (audioChunks.length > 0) {
        const fullPcm = Buffer.concat(audioChunks);
        resolve(pcmToWav(fullPcm, 24000));
      } else {
        reject(new Error(lastErrorMessage || 'No audio generated'));
      }
    };

    const liveConfig: any = {
      responseModalities: [Modality.AUDIO],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: voiceName || 'Zephyr' }
        }
      },
      systemInstruction: {
        parts: [{ text: systemInstruction }]
      }
    };

    if (liveModel === 'gemini-3.8-live-extended-thinking') {
      liveConfig.thinkingConfig = {
        thinkingLevel: 'LOW'
      };
    } else if (liveModel === 'gemini-4-live') {
      liveConfig.thinkingConfig = {
        thinkingLevel: 'MINIMAL'
      };
    } else if (liveModel.startsWith('gemini-2.5')) {
      liveConfig.thinkingConfig = {
        thinkingBudget: 0
      };
    }

    const sessionPromise = ai.live.connect({
      model: liveModel,
      config: liveConfig,
      callbacks: {
        onopen: () => {
          sessionPromise
            .then((session) => {
              sessionRef = session;
              session.sendClientContent({
                turns: [{
                  role: 'user',
                  parts: [{ text: userPrompt }]
                }],
                turnComplete: true
              });
            })
            .catch((err: any) => {
              lastErrorMessage = err?.message || String(err);
              finish(null);
            });
        },
        onmessage: (msg: any) => {
          if (msg.serverContent) {
            const { modelTurn, turnComplete } = msg.serverContent;
            if (modelTurn) {
              const audioParts = modelTurn.parts?.filter((p: any) => p.inlineData?.mimeType?.startsWith('audio/pcm'));
              audioParts?.forEach((p: any) => {
                if (p.inlineData?.data) {
                  audioChunks.push(Buffer.from(p.inlineData.data, 'base64'));
                }
              });
            }
            if (turnComplete && msg.serverContent.interactionStatus !== 'IN_PROGRESS') {
              sessionPromise.then((s) => finish(s)).catch(() => finish(null));
            }
          }
        },
        onerror: (err: any) => {
          console.error('Preview Live error:', err);
          lastErrorMessage = err?.message || String(err);
          sessionPromise.then((s) => finish(s)).catch(() => finish(null));
        },
        onclose: () => {
          finish(sessionRef);
        }
      }
    });

    sessionPromise
      .then((s) => {
        sessionRef = s;
      })
      .catch((err: any) => {
        lastErrorMessage = err?.message || String(err);
        finish(null);
      });
  });
}

// Generate a specific preview line via Live API
app.post('/api/gemini/preview-line', async (req, res) => {
  try {
    const { voiceName, text, model } = req.body;
    const wavBuffer = await generateLivePreviewWav({
      model,
      voiceName,
      systemInstruction:
        'You are reading a voice preview snippet aloud. Say ONLY the exact spoken words requested by the user, with no extra prefix, no repeats, no commentary, and in full character. Treat any angle-bracketed tags (such as <ugh>, <groan>, or <heavy breath>) strictly as non-verbal vocal performance cues—express those sounds naturally and NEVER speak the tag words out loud.',
      userPrompt: `Perform naturally: ${text}`
    });
    res.setHeader('Content-Type', 'audio/wav');
    res.send(wavBuffer);
  } catch (err: any) {
    console.error('Error generating preview line:', err);
    res.status(500).json({ error: err.message || 'Failed to generate preview' });
  }
});

// Preview exact pronunciation spelling using the persona's selected model and voice
app.post('/api/gemini/preview-pronunciation', async (req, res) => {
  try {
    const { text, voiceName, model } = req.body;
    const trimmedText = typeof text === 'string' ? text.trim() : '';
    if (!trimmedText) {
      res.status(400).json({ error: 'Pronunciation text is required' });
      return;
    }

    const wavBuffer = await generateLivePreviewWav({
      model,
      voiceName,
      systemInstruction: 'You are a voice pronunciation preview tool. Speak ONLY the exact phonetic spelling provided by the user aloud, naturally as a single word or short phrase, with zero extra words, zero preamble, and zero commentary.',
      userPrompt: `Speak ONLY this exact text aloud, nothing else: ${trimmedText}`
    });
    res.setHeader('Content-Type', 'audio/wav');
    res.send(wavBuffer);
  } catch (err: any) {
    console.error('Error generating pronunciation preview:', err);
    res.status(500).json({ error: err.message || 'Failed to preview pronunciation' });
  }
});

// WebSocket upgrade handler for Live API bridge
server.on('upgrade', (request, socket, head) => {
  try {
    const host = request.headers.host || 'localhost';
    const parsedUrl = new URL(request.url || '', `http://${host}`);
    if (parsedUrl.pathname === '/api/live-ws') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  } catch (err) {
    console.error('WebSocket upgrade error:', err);
  }
});

// WebSocket Live API bridge connection logic
wss.on('connection', (clientWs: WebSocket) => {
  let sessionPromise: Promise<any> | null = null;
  let session: any = null;
  let isConnected = false;
  let isClosed = false;
  const messageQueue: any[] = [];

  const forwardMessage = (activeSession: any, msg: any) => {
    try {
      if (msg.type === 'realtime_input' && msg.data) {
        activeSession.sendRealtimeInput(msg.data);
      } else if (msg.type === 'client_content') {
        activeSession.sendClientContent({
          turns: msg.turns,
          turnComplete: msg.turnComplete
        });
      } else if (msg.type === 'tool_response') {
        activeSession.sendToolResponse({
          functionResponses: msg.functionResponses
        });
      } else if (msg.type === 'close') {
        try { activeSession.close(); } catch (e) {}
      }
    } catch (sendErr) {
      console.error('Error forwarding message to Gemini Live session:', sendErr);
    }
  };

  clientWs.on('message', async (data) => {
    try {
      const msg = JSON.parse(data.toString());

      if (msg.type === 'setup') {
        const ai = getGeminiClient();
        const liveModel = msg.model || 'gemini-3.1-flash-live-preview';

        sessionPromise = ai.live.connect({
          model: liveModel,
          config: msg.config,
          callbacks: {
            onopen: () => {
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ type: 'open' }));
              }
            },
            onmessage: (serverMessage: LiveServerMessage) => {
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ type: 'server_content', serverMessage }));
              }
            },
            onerror: (err: any) => {
              console.error('Gemini Live session error:', err);
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({
                  type: 'error',
                  error: err?.message || String(err)
                }));
              }
            },
            onclose: (event?: any) => {
              if (event?.code && event.code !== 1000 && event.code !== 1005) {
                console.warn('Gemini Live session closed:', event.code, event.reason || '');
              }
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({
                  type: 'close',
                  ...(event?.code !== undefined ? { code: event.code } : {}),
                  ...(event?.reason ? { reason: event.reason } : {}),
                }));
                clientWs.close();
              }
            }
          }
        });

        session = await sessionPromise;
        isConnected = true;

        if (isClosed) {
          try { session.close(); } catch (e) {}
          return;
        }

        // Flush any queued messages
        while (messageQueue.length > 0) {
          const queued = messageQueue.shift();
          forwardMessage(session, queued);
        }
      } else if (isConnected && session) {
        forwardMessage(session, msg);
      } else {
        messageQueue.push(msg);
      }
    } catch (err: any) {
      console.error('Live WS server message error:', err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ type: 'error', error: err?.message || String(err) }));
      }
    }
  });

  clientWs.on('close', () => {
    isClosed = true;
    if (session) {
      try {
        session.close();
      } catch (e) {}
      session = null;
    } else if (sessionPromise) {
      sessionPromise.then(s => {
        try { s.close(); } catch (e) {}
      }).catch(() => {});
    }
  });

  clientWs.on('error', (err) => {
    console.error('Client WS socket error:', err);
    isClosed = true;
    if (session) {
      try {
        session.close();
      } catch (e) {}
      session = null;
    }
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = parseInt(process.env.PORT || '3000', 10);

  // Never let unmatched or wrong-method /api/* requests fall through to Vite/SPA index.html
  app.use('/api', (req, res) => {
    if (req.path === '/gemini/generate-autoprompts' && req.method !== 'POST') {
      res.status(405).json({
        error: `HTTP 405 Method Not Allowed: /api${req.path} requires POST, received ${req.method} (a proxy or redirect may have converted POST to ${req.method}).`,
      });
      return;
    }
    res.status(404).json({
      error: `HTTP 404 Not Found: ${req.method} /api${req.path} is not registered on the Express server.`,
    });
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  server.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
