import type { StoredAudio } from "./model";

/** Recordings live outside the 2 MB localStorage state and are never exported. */
export interface AudioStore {
  put(id: string, blob: Blob, at?: number): Promise<void>;
  get(id: string): Promise<Blob | null>;
  list(): Promise<StoredAudio[]>;
  deleteMany(ids: string[]): Promise<void>;
  clear(): Promise<void>;
}

export function memoryAudioStore(): AudioStore & { size(): number } {
  const items = new Map<string, { blob: Blob; at: number }>();
  return {
    async put(id, blob, at = Date.now()) {
      items.set(id, { blob, at });
    },
    async get(id) {
      return items.get(id)?.blob ?? null;
    },
    async list() {
      return [...items].map(([id, item]) => ({ id, at: item.at }));
    },
    async deleteMany(ids) {
      for (const id of ids) items.delete(id);
    },
    async clear() {
      items.clear();
    },
    size: () => items.size,
  };
}

const DB_NAME = "doroboty.voice.v1";
const STORE = "recordings";

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** IndexedDB-backed store, or null when the browser does not provide it. */
export function indexedDbAudioStore(): AudioStore | null {
  if (typeof indexedDB === "undefined") return null;
  let opened: Promise<IDBDatabase> | null = null;
  const open = () => {
    opened ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return opened;
  };
  const store = async (mode: IDBTransactionMode) => {
    const tx = (await open()).transaction(STORE, mode);
    return { tx, os: tx.objectStore(STORE) };
  };
  return {
    async put(id, blob, at = Date.now()) {
      const { tx, os } = await store("readwrite");
      os.put({ id, blob, at });
      await done(tx);
    },
    async get(id) {
      const { os } = await store("readonly");
      const row = (await request(os.get(id))) as { blob: Blob } | undefined;
      return row?.blob ?? null;
    },
    async list() {
      const { os } = await store("readonly");
      const rows = (await request(os.getAll())) as { id: string; at: number }[];
      return rows.map((row) => ({ id: row.id, at: row.at }));
    },
    async deleteMany(ids) {
      if (!ids.length) return;
      const { tx, os } = await store("readwrite");
      for (const id of ids) os.delete(id);
      await done(tx);
    },
    async clear() {
      const { tx, os } = await store("readwrite");
      os.clear();
      await done(tx);
    },
  };
}

let shared: AudioStore | null | undefined;
/** One store per page; null when recordings cannot be kept. */
export function browserAudioStore(): AudioStore | null {
  if (shared === undefined) {
    try {
      shared = indexedDbAudioStore();
    } catch {
      shared = null;
    }
  }
  return shared;
}
