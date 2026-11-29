import { ConversationTurn, PersonaColorTheme, StoryMemoryState } from './types';

export interface SavedCheckpoint {
  id: string;
  name: string;
  savedAt: string;
  savedAtMs?: number;
  turnCount: number;
  personaName: string;
  template: string;
  voice: string;
  model: string;
  thinkingLevel: string;
  systemPrompt: string;
  userName: string;
  userInfo: string;
  userAvatar?: string;
  userColors?: PersonaColorTheme;
  isUserInfoEnabled: boolean;
  isUserAvatarContextEnabled?: boolean;
  storyMemory?: StoryMemoryState;
  turns: ConversationTurn[];
}

const DB_NAME = 'live_persona_studio_db';
const DB_VERSION = 1;
const STORE_NAME = 'checkpoints';
const LEGACY_CHECKPOINTS_STORAGE_KEY = 'live_chat_session_checkpoints';

function parseCheckpointTimestamp(cp: SavedCheckpoint): number {
  if (typeof cp.savedAtMs === 'number' && Number.isFinite(cp.savedAtMs)) {
    return cp.savedAtMs;
  }
  const idMatch = /^cp-(\d+)$/.exec(cp.id);
  if (idMatch) {
    const parsed = Number(idMatch[1]);
    if (Number.isFinite(parsed)) return parsed;
  }
  const dateMs = Date.parse(cp.savedAt);
  return Number.isFinite(dateMs) ? dateMs : 0;
}

function sortCheckpointsNewestFirst(list: SavedCheckpoint[]): SavedCheckpoint[] {
  return [...list].sort(
    (a, b) => parseCheckpointTimestamp(b) - parseCheckpointTimestamp(a)
  );
}

function openCheckpointDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser context.'));
      return;
    }

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = () => {
      reject(request.error || new Error('Failed to open checkpoint database.'));
    };
  });
}

function readLegacyLocalStorageCheckpoints(): SavedCheckpoint[] {
  try {
    const raw = localStorage.getItem(LEGACY_CHECKPOINTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export async function loadCheckpoints(): Promise<SavedCheckpoint[]> {
  try {
    const db = await openCheckpointDB();
    try {
      const existing = await new Promise<SavedCheckpoint[]>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as SavedCheckpoint[]) || []);
        req.onerror = () => reject(req.error || new Error('Failed to read checkpoints.'));
      });

      // Migrate any legacy localStorage checkpoints into IndexedDB once
      const legacy = readLegacyLocalStorageCheckpoints();
      if (legacy.length > 0) {
        const existingIds = new Set(existing.map((c) => c.id));
        const toMigrate = legacy.filter((c) => c && c.id && !existingIds.has(c.id));

        if (toMigrate.length > 0) {
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const store = tx.objectStore(STORE_NAME);
            for (const cp of toMigrate) {
              store.put(cp);
            }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error || new Error('Migration write failed.'));
            tx.onabort = () => reject(tx.error || new Error('Migration transaction aborted.'));
          });
        }

        try {
          localStorage.removeItem(LEGACY_CHECKPOINTS_STORAGE_KEY);
        } catch {
          // Ignore cleanup errors
        }

        return sortCheckpointsNewestFirst([...existing, ...toMigrate]);
      }

      return sortCheckpointsNewestFirst(existing);
    } finally {
      db.close();
    }
  } catch (err) {
    console.warn('IndexedDB unavailable for checkpoints, reading legacy localStorage:', err);
    return sortCheckpointsNewestFirst(readLegacyLocalStorageCheckpoints());
  }
}

export async function saveCheckpoint(checkpoint: SavedCheckpoint): Promise<void> {
  try {
    const db = await openCheckpointDB();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.put(checkpoint);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Failed to write checkpoint to IndexedDB.'));
        tx.onabort = () => reject(tx.error || new Error('Checkpoint save transaction aborted.'));
      });
    } finally {
      db.close();
    }
  } catch (err) {
    // Fallback to localStorage only if IndexedDB itself is unavailable
    if (typeof indexedDB === 'undefined') {
      const existing = readLegacyLocalStorageCheckpoints().filter((c) => c.id !== checkpoint.id);
      localStorage.setItem(
        LEGACY_CHECKPOINTS_STORAGE_KEY,
        JSON.stringify(sortCheckpointsNewestFirst([checkpoint, ...existing]))
      );
      return;
    }
    throw err;
  }
}

export async function deleteCheckpoint(id: string): Promise<void> {
  try {
    const db = await openCheckpointDB();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        store.delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error('Failed to delete checkpoint from IndexedDB.'));
        tx.onabort = () => reject(tx.error || new Error('Checkpoint delete transaction aborted.'));
      });
    } finally {
      db.close();
    }
  } catch (err) {
    if (typeof indexedDB === 'undefined') {
      const remaining = readLegacyLocalStorageCheckpoints().filter((c) => c.id !== id);
      localStorage.setItem(LEGACY_CHECKPOINTS_STORAGE_KEY, JSON.stringify(remaining));
      return;
    }
    throw err;
  }
}
