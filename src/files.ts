// The bytes of files of a chat for this page: pictures, sounds, videos and texts fetched from the page's own origin by a one-time ticket, and
// uploads sent there the same way. Only ticket paths of the agent, never another address; bounded.
// spec: brief/client-app.md#файлы-клиентского-приложения (main repository)
import { MAX_TEXT, mediaBound, type FetchImage, type PutFile } from '@opencck/mercurius-ui/app';

const TICKET = /^\/api\/app\/files\/[A-Za-z0-9_-]{16,128}$/;

/** Fetches a ticket path from the page's own origin, bounded: what the page shows of its type, or bytes asked for as a text. */
export function originFetch(origin: string, fetchFn: typeof fetch = fetch): FetchImage {
  return async (path, want = 'media') => {
    if (!TICKET.test(path)) {
      return null;
    }
    try {
      const res = await fetchFn(origin + path, { credentials: 'omit', cache: 'no-store', redirect: 'error' });
      const size = Number(res.headers.get('content-length') ?? '0');
      // the bound of what the agent says it sends, before reading: a text is smaller than a picture, a picture than a sound
      const bound = want === 'text' ? MAX_TEXT : mediaBound(res.headers.get('content-type') ?? '');
      if (!res.ok || bound === 0 || size > bound) {
        void res.body?.cancel();
        return null;
      }
      const blob = await res.blob();
      return blob.size <= bound ? blob : null;
    } catch {
      return null;
    }
  };
}

/**
 * Sends the bytes of an upload to its ticket path on the page's own origin; true — the agent took them (204). The browser
 * reads the file from the disk as it sends it, so its size does not matter; only XMLHttpRequest tells how much went.
 */
export function originPut(origin: string, request: () => XMLHttpRequest = () => new XMLHttpRequest()): PutFile {
  return (path, file, sent, signal) => {
    if (!TICKET.test(path) || file.blob.size !== file.size || signal?.aborted === true) {
      return Promise.resolve(false);
    }
    return new Promise((done) => {
      const xhr = request();
      const stop = (): void => xhr.abort();
      const end = (ok: boolean): void => {
        signal?.removeEventListener('abort', stop);
        done(ok);
      };
      xhr.upload.onprogress = e => sent?.(e.loaded);
      xhr.onload = () => end(xhr.status === 204);
      xhr.onerror = xhr.onabort = xhr.ontimeout = () => end(false);
      signal?.addEventListener('abort', stop);
      xhr.open('PUT', origin + path);
      xhr.setRequestHeader('content-type', 'application/octet-stream');
      xhr.send(file.blob);
    });
  };
}

/** The address a player reads a file by parts from: of the page's own origin, behind a ticket. */
export const originStream = (origin: string, path: string | null): string | null => (path !== null && TICKET.test(path) ? origin + path : null);
