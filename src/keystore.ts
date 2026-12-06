// The device of this browser: its key pair (the private key non-extractable, kept as a CryptoKey) and the server key
// it pinned, in IndexedDB. Signing out deletes it (plan Б66).
export type Saved = { keys: CryptoKeyPair; publicPem: string; serverKey: string };

const DB = 'mercurius';
const STORE = 'device';
const KEY = 'current';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexedDB'));
  });
}

function run<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  return open().then(db => new Promise<T>((resolve, reject) => {
    const req = act(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => {
      db.close();
      resolve(req.result as T);
    };
    req.onerror = () => {
      db.close();
      reject(req.error ?? new Error('indexedDB'));
    };
  }));
}

export async function load(): Promise<Saved | null> {
  const v = await run<unknown>('readonly', s => s.get(KEY)).catch(() => null);
  if (typeof v !== 'object' || v === null) {
    return null;
  }
  const { keys, publicPem, serverKey } = v as Record<string, unknown>;
  return typeof publicPem === 'string' && typeof serverKey === 'string' && typeof keys === 'object' && keys !== null
    ? { keys: keys as CryptoKeyPair, publicPem, serverKey }
    : null;
}

export async function save(saved: Saved): Promise<void> {
  await run('readwrite', s => s.put(saved, KEY));
  // ask the browser not to evict the device on its own
  await navigator.storage?.persist?.().catch(() => false);
}

export async function clear(): Promise<void> {
  await run('readwrite', s => s.delete(KEY)).catch(() => undefined);
}
