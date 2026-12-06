// A link over /connect/ws from the browser as a device with role "chat": the handshake of mercurius-device.1 on
// WebCrypto, then JSON-RPC — frames of the agent come as chat.frame, the page's frames go as chat.send.
// spec: brief/connections.md#веб-приложение (main repository)
// ref: clients/desktop/electron/device-dial.ts@551dedb — the same steps over the ws library; here the browser
//      WebSocket, which cannot set headers but can name the subprotocol
import type { Dial, LinkEvents } from './connection.js';
import { audience, clientData, fingerprintOf, nonce, serverData, sign, validPolicy, verify } from './device.js';

export const SUBPROTOCOL = 'mercurius-device.1';
const CLIENT = 'mercurius-web/0.1.0';
const MAX_TEXT = 1 << 20;
const HANDSHAKE_TIMEOUT = 30_000;
/** only "revoked" forgets the device (401); other refusals stop but keep it (403) */
const FOR_GOOD = new Set(['auth', 'enroll', 'role', 'version', 'pending_limit']);

export type DeviceIdentity = { keys: CryptoKeyPair; publicPem: string; serverKey: string };

const parse = (t: string): Record<string, unknown> | null => {
  try {
    const v: unknown = JSON.parse(t);
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/**
 * @param enroll the one-time code for the first connection; undefined — the device is known
 * @param onReady the agent let the device in; status "pending" — it waits for the owner's card
 */
export function browserDial(identity: DeviceIdentity, enroll: () => string | undefined, onReady: (status: string) => void, Socket: typeof WebSocket = WebSocket): Dial {
  return (url: string, _key: string, events: LinkEvents) => {
    let done = false;
    let ready = false;
    let nextId = 0;
    let serverNonce = '';
    const clientNonce = nonce();
    const aud = audience(url);
    const socket = new Socket(url, SUBPROTOCOL);
    const timer = setTimeout(() => finish(), HANDSHAKE_TIMEOUT);

    function finish(refused?: number): void {
      clearTimeout(timer);
      if (!done) {
        done = true;
        socket.close();
        events.closed(refused);
      }
    }

    socket.addEventListener('open', () => {
      if (socket.protocol !== SUBPROTOCOL) {
        finish();
        return;
      }
      const code = enroll();
      socket.send(JSON.stringify({
        type: 'hello', protocol: { min: 1, max: 1 }, client: CLIENT, role: 'chat', key: identity.publicPem, nonce: clientNonce,
        info: { os: 'web', arch: '', host: 'browser', user: '' }, capabilities: [], ...(code === undefined ? {} : { enroll: code }),
      }));
    });

    const handshake = async (m: Record<string, unknown>): Promise<void> => {
      if (m.type === 'denied') {
        finish(m.code === 'revoked' ? 401 : typeof m.code === 'string' && FOR_GOOD.has(m.code) ? 403 : undefined);
        return;
      }
      if (m.type === 'challenge' && serverNonce === '') {
        // the agent proves the key named by the code before the browser signs anything
        const theirs = typeof m.key === 'string' ? await fingerprintOf(m.key).catch(() => '') : '';
        const sNonce = typeof m.nonce === 'string' ? m.nonce : '';
        const me = await fingerprintOf(identity.publicPem);
        if (theirs !== identity.serverKey || m.protocol !== 1 || !validPolicy(m.policy) || typeof m.signature !== 'string'
          || atob(sNonce).length !== 32 || !(await verify(String(m.key), serverData(aud, clientNonce, sNonce, me), m.signature))) {
          finish(403);
          return;
        }
        serverNonce = sNonce;
        socket.send(JSON.stringify({ type: 'auth', signature: await sign(identity.keys.privateKey, clientData(aud, serverNonce, clientNonce, identity.serverKey)) }));
        return;
      }
      if (m.type === 'ready' && serverNonce !== '') {
        clearTimeout(timer);
        ready = true;
        onReady(typeof m.status === 'string' ? m.status : 'active');
        events.open();
        return;
      }
      finish();
    };

    const rpc = (m: Record<string, unknown>): void => {
      if (m.jsonrpc !== '2.0') {
        finish();
        return;
      }
      if (typeof m.method === 'string') {
        if (m.id === undefined) {
          if (m.method === 'chat.frame' && typeof m.params === 'object' && m.params !== null) {
            events.message(JSON.stringify(m.params));
          }
          return;
        }
        socket.send(JSON.stringify({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'method not found' } }));
      }
    };

    let queue: Promise<void> = Promise.resolve();
    socket.addEventListener('message', (event: MessageEvent) => {
      if (typeof event.data !== 'string') {
        finish();
        return;
      }
      const m = event.data.length <= MAX_TEXT ? parse(event.data) : null;
      if (m === null) {
        finish();
        return;
      }
      // the handshake is asynchronous (WebCrypto): messages are handled in order
      queue = queue.then(() => (ready ? rpc(m) : handshake(m))).catch(() => finish());
    });
    socket.addEventListener('close', () => finish());
    socket.addEventListener('error', () => finish());

    return {
      send: (t: string) => {
        const params = parse(t);
        if (!ready || params === null) {
          return false;
        }
        const out = JSON.stringify({ jsonrpc: '2.0', id: ++nextId, method: 'chat.send', params });
        if (new TextEncoder().encode(out).length > MAX_TEXT) {
          return false;
        }
        socket.send(out);
        return true;
      },
      close: () => {
        done = true;
        clearTimeout(timer);
        socket.close();
      },
    };
  };
}
