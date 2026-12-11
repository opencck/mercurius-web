// The device of this browser: its key pair (the private key non-extractable, kept as a CryptoKey) and the server key
// it pinned, in IndexedDB. Signing out deletes it (plan Б66). Next to it — the chats kept for work without the network.
import type { OfflineStore } from '@opencck/mercurius-ui/app';

/** `telegramUser` — the Telegram account a Mini App device signed in with: another account in the same Telegram signs in anew */
export type Saved = { keys: CryptoKeyPair; publicPem: string; serverKey: string; telegramUser?: string };

const DB = 'mercurius';
const STORE = 'device';
/** the chats kept for work without the network (spec: brief/client-app.md#работа-без-сети, main repository) */
const OFFLINE = 'offline';
const KEY = 'current';
/** the key of a sign-in through Telegram OpenID Connect while the browser is away at Telegram */
const PENDING = 'pending';
/** a pending key older than this is not used: the agent keeps the sign-in for 10 minutes */
const PENDING_FOR = 15 * 60 * 1000;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      for (const name of [STORE, OFFLINE]) {
        if (!req.result.objectStoreNames.contains(name)) {
          req.result.createObjectStore(name);
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexedDB'));
  });
}

function run<T>(mode: IDBTransactionMode, act: (store: IDBObjectStore) => IDBRequest, name = STORE): Promise<T> {
  return open().then(db => new Promise<T>((resolve, reject) => {
    const req = act(db.transaction(name, mode).objectStore(name));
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
  const { keys, publicPem, serverKey, telegramUser } = v as Record<string, unknown>;
  return typeof publicPem === 'string' && typeof serverKey === 'string' && typeof keys === 'object' && keys !== null
    ? { keys: keys as CryptoKeyPair, publicPem, serverKey, ...(typeof telegramUser === 'string' ? { telegramUser } : {}) }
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

/**
 * The key made for a sign-in through Telegram OpenID Connect: the page leaves for Telegram and comes back, so the key
 * waits here — a non-extractable CryptoKey as the device's own, apart from it — until the code comes back once.
 */
export async function savePending(saved: Saved, now = Date.now()): Promise<void> {
  await run('readwrite', s => s.put({ ...saved, created: now }, PENDING));
}

/** The pending key of a sign-in that came back, and it is gone from the store at once, whatever happens next. */
export async function takePending(now = Date.now()): Promise<Saved | null> {
  const v = await run<unknown>('readonly', s => s.get(PENDING)).catch(() => null);
  await run('readwrite', s => s.delete(PENDING)).catch(() => undefined);
  if (typeof v !== 'object' || v === null) {
    return null;
  }
  const { keys, publicPem, created } = v as Record<string, unknown>;
  return typeof publicPem === 'string' && typeof keys === 'object' && keys !== null && typeof created === 'number' && now - created < PENDING_FOR
    ? { keys: keys as CryptoKeyPair, publicPem, serverKey: '' }
    : null;
}

/**
 * The chats of this browser kept for work without the network, in IndexedDB without encryption (the key would lie
 * next to them; the profile of the system and the strict CSP protect them). One store per signed-in session: once
 * cleared it writes nothing more, so a write of the session that is ending cannot bring the data back.
 */
export function offlineStore(): OfflineStore {
  let closed = false;
  return {
    async readAll() {
      const db = await open();
      // keys and values in one transaction, so they match
      return new Promise<Map<string, unknown>>((resolve, reject) => {
        const tx = db.transaction(OFFLINE, 'readonly');
        const keys = tx.objectStore(OFFLINE).getAllKeys();
        const values = tx.objectStore(OFFLINE).getAll();
        tx.oncomplete = () => {
          db.close();
          // the keys are the strings this store was given
          resolve(new Map(keys.result.map((k, i) => [typeof k === 'string' ? k : '', values.result[i] as unknown] as const)));
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error ?? new Error('indexedDB'));
        };
      });
    },
    async write(key, value) {
      if (!closed) {
        await run('readwrite', s => s.put(value, key), OFFLINE);
      }
    },
    async remove(key) {
      if (!closed) {
        await run('readwrite', s => s.delete(key), OFFLINE);
      }
    },
    async clear() {
      closed = true;
      await clearOffline();
    },
  };
}

/** Wipes the kept chats: on signing out and when the agent refused the device. */
export async function clearOffline(): Promise<void> {
  await run('readwrite', s => s.clear(), OFFLINE).catch(() => undefined);
}
