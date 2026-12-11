// The bytes of files of a chat for this page: pictures and sounds fetched from the page's own origin by a one-time ticket, and
// uploads sent there the same way. Only ticket paths of the agent, never another address; bounded.
// spec: brief/client-app.md#файлы-клиентского-приложения (main repository)
import { isAudioType, isImageType, MAX_AUDIO, MAX_IMAGE, MAX_UPLOAD, type FetchImage, type PutFile } from '@opencck/mercurius-ui/app';

const TICKET = /^\/api\/app\/files\/[A-Za-z0-9_-]{16,128}$/;

/** Fetches a ticket path from the page's own origin, bounded and checked to be a picture or a sound (a voice message). */
export function originFetch(origin: string, fetchFn: typeof fetch = fetch): FetchImage {
  return async (path) => {
    if (!TICKET.test(path)) {
      return null;
    }
    try {
      const res = await fetchFn(origin + path, { credentials: 'omit', cache: 'no-store', redirect: 'error' });
      const size = Number(res.headers.get('content-length') ?? '0');
      // the bound of what the agent says it sends, before reading: a picture is smaller than a sound
      const bound = (res.headers.get('content-type') ?? '').startsWith('image/') ? MAX_IMAGE : MAX_AUDIO;
      if (!res.ok || size > bound) {
        return null;
      }
      const blob = await res.blob();
      if (isImageType(blob.type)) {
        return blob.size <= MAX_IMAGE ? blob : null;
      }
      return isAudioType(blob.type) && blob.size <= MAX_AUDIO ? blob : null;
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
