// Pictures of a chat, shown only from the agent's own files: a one-time ticket (files.get), the bytes fetched by the
// carrier, a blob: address the page made itself. Any other address of an image is shown as text.
// spec: brief/client-app.md#файлы-клиентского-приложения (main repository) — pictures through blob:
import { shallowRef, type ShallowRef } from 'vue';

/** a picture bigger than this is named, not shown */
export const MAX_IMAGE = 10 * 1024 * 1024;
const MAX_KEPT = 64;
const IMAGE = /^image\/(png|jpeg|gif|webp|avif)$/;

/** The bytes behind a ticket path, or null when there are none to show (an error, too big, not a picture). */
export type FetchImage = (path: string) => Promise<Blob | null>;

export interface Images {
  /** a blob: address of the file, or null while it loads or when it cannot be shown; asking starts the load */
  url(chat: string, file: string): string | null;
  /** an `attachment:<file>` source of an answer, resolved in its chat */
  resolver(chat: string): (src: string) => string | null;
  clear(): void;
  /** bumps on every change, so a view that read `url` draws again */
  readonly version: ShallowRef<number>;
}

const ATTACHMENT = /^attachment:([A-Za-z0-9_.:-]{1,128})$/;

/** Whether a file of a message is a picture by its type or, without one, by its name. */
export function isImage(name: string, mime: string | null): boolean {
  if (mime !== null) {
    return IMAGE.test(mime);
  }
  return /\.(png|jpe?g|gif|webp|avif)$/i.test(name);
}

/** Fetches a ticket path from the page's own origin, bounded and checked to be a picture. */
export function originFetch(origin: string, fetchFn: typeof fetch = fetch): FetchImage {
  return async (path) => {
    if (!path.startsWith('/api/app/files/')) {
      return null;
    }
    try {
      const res = await fetchFn(origin + path, { credentials: 'omit', cache: 'no-store', redirect: 'error' });
      const size = Number(res.headers.get('content-length') ?? '0');
      if (!res.ok || size > MAX_IMAGE) {
        return null;
      }
      const blob = await res.blob();
      return blob.size <= MAX_IMAGE && IMAGE.test(blob.type) ? blob : null;
    } catch {
      return null;
    }
  };
}

export function createImages(ticket: (chat: string, file: string) => Promise<string>, fetchImage: FetchImage, urls = {
  make: (b: Blob) => URL.createObjectURL(b),
  revoke: (u: string) => URL.revokeObjectURL(u),
}): Images {
  const version = shallowRef(0);
  /** null — loading or cannot be shown; the order of keys is the order of use */
  const known = new Map<string, string | null>();
  let generation = 0;

  function remember(key: string, value: string | null): void {
    known.delete(key);
    known.set(key, value);
    while (known.size > MAX_KEPT) {
      const [oldest, url] = known.entries().next().value as [string, string | null];
      known.delete(oldest);
      if (url !== null) {
        urls.revoke(url);
      }
    }
    version.value++;
  }

  async function load(key: string, chat: string, file: string): Promise<void> {
    const mine = generation;
    let blob: Blob | null;
    try {
      blob = await fetchImage(await ticket(chat, file));
    } catch {
      blob = null;
    }
    if (mine === generation) {
      remember(key, blob === null ? null : urls.make(blob));
    }
  }

  function url(chat: string, file: string): string | null {
    const key = `${chat}\n${file}`;
    if (!known.has(key)) {
      known.set(key, null);
      void load(key, chat, file);
    }
    return known.get(key) ?? null;
  }

  return {
    url,
    resolver: (chat) => (src) => {
      const m = ATTACHMENT.exec(src);
      return m === null ? null : url(chat, m[1]!);
    },
    clear() {
      generation++;
      for (const u of known.values()) {
        if (u !== null) {
          urls.revoke(u);
        }
      }
      known.clear();
      version.value++;
    },
    version,
  };
}
