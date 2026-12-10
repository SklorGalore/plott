import { validateProjectData } from './schema';
import { createDefaultProject } from './templates';
import { countAllItems } from './tree';
import type { GanttProject } from './types';

export const STORAGE_KEY = 'plott:v1:project';
export const LEGACY_STORAGE_KEY = 'p-gantt:v1:project';

const IDB_NAME = 'plott-studio-db';
const IDB_VERSION = 1;
const IDB_STORE = 'projects';
const IDB_ACTIVE_KEY = 'active-project';
const IDB_MARKER = '{"__plott_idb__":true}';
const LOCAL_STORAGE_MAX_ITEMS = 400;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && typeof indexedDB.open === 'function';
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB.'));
  });
}

export async function loadProjectFromIndexedDb(): Promise<GanttProject | null> {
  if (!hasIndexedDb()) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const raw = await new Promise<unknown>((resolve, reject) => {
      const tx = db!.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_ACTIVE_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    if (!raw || typeof raw !== 'object') return null;
    const validated = validateProjectData(raw);
    return validated.ok ? validated.project : null;
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

export interface SaveProjectResult {
  ok: boolean;
  backend: 'indexeddb' | 'localstorage' | 'none';
  error?: string;
}

export async function saveProjectToStorage(
  project: GanttProject,
  precomputedItemCount?: number,
): Promise<SaveProjectResult> {
  const itemCount = precomputedItemCount ?? countAllItems(project.items);

  // Prefer IndexedDB when available (supports 4,000–50,000+ entries asynchronously without 5MB quota)
  if (hasIndexedDb()) {
    let db: IDBDatabase | null = null;
    try {
      db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db!.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(project, IDB_ACTIVE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed.'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
      });

      // Keep small projects mirrored in localStorage for instant zero-flash initial paint;
      // for large projects, store a lightweight pointer so localStorage never blows its 5MB quota.
      try {
        if (typeof window !== 'undefined' && typeof window.localStorage?.setItem === 'function') {
          if (itemCount <= LOCAL_STORAGE_MAX_ITEMS) {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
          } else {
            window.localStorage.setItem(STORAGE_KEY, IDB_MARKER);
          }
        }
      } catch {
        // IndexedDB already succeeded; ignore secondary localStorage quota errors
      }

      return { ok: true, backend: 'indexeddb' };
    } catch (err) {
      // Fall through to localStorage fallback if IndexedDB is blocked
      void err;
    } finally {
      db?.close();
    }
  }

  // Fallback to localStorage
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.setItem === 'function') {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
      return { ok: true, backend: 'localstorage' };
    }
    return { ok: false, backend: 'none' };
  } catch (err) {
    return {
      ok: false,
      backend: 'localstorage',
      error:
        err instanceof Error
          ? err.message
          : 'Browser storage quota exceeded. Export JSON/YAML to save your chart.',
    };
  }
}

export function loadInitialProjectSync(): {
  project: GanttProject;
  shouldHydrateIdb: boolean;
} {
  try {
    if (typeof window !== 'undefined' && typeof window.localStorage?.getItem === 'function') {
      const raw =
        window.localStorage.getItem(STORAGE_KEY) ??
        window.localStorage.getItem(LEGACY_STORAGE_KEY);
      if (raw === IDB_MARKER) {
        return { project: createDefaultProject(), shouldHydrateIdb: true };
      }
      if (raw) {
        const parsed = JSON.parse(raw);
        const validated = validateProjectData(parsed);
        if (validated.ok) {
          return { project: validated.project, shouldHydrateIdb: false };
        }
      }
    }
  } catch {
    // Fallback to default template
  }
  return { project: createDefaultProject(), shouldHydrateIdb: hasIndexedDb() };
}
