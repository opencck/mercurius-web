// The bytes of files of a chat for this page: pictures, sounds, videos and texts fetched from the page's own origin by a one-time ticket, and
// uploads sent there the same way. Only ticket paths of the agent, never another address; bounded.
// spec: brief/client-app.md#файлы-клиентского-приложения (main repository)
import { MAX_TEXT, MAX_UPLOAD, mediaBound, type FetchImage, type PutFile } from '@opencck/mercurius-ui/app';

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

/** Sends the bytes of an upload to its ticket path on the page's own origin; true — the agent took them (204). */
export function originPut(origin: string, fetchFn: typeof fetch = fetch): PutFile {
  return async (path, file) => {
    if (!TICKET.test(path) || file.size > MAX_UPLOAD || file.blob.size !== file.size) {
      return false;
    }
    try {
      const res = await fetchFn(origin + path, {
        method: 'PUT', body: file.blob, credentials: 'omit', cache: 'no-store', redirect: 'error',
        headers: { 'content-type': 'application/octet-stream' },
      });
      return res.status === 204;
    } catch {
      return false;
    }
  };
}
