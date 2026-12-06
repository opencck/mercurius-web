// @vitest-environment node
import { createPrivateKey, createPublicKey, createHash, sign as nodeSign, verify as nodeVerify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocketServer, type WebSocket as WsSocket } from 'ws';
import type { LinkEvents } from '../src/connection.js';
import { audience, generateKey, publicPem } from '../src/device.js';
import { browserDial, type DeviceIdentity } from '../src/link.js';

const v = JSON.parse(readFileSync(join(import.meta.dirname, 'handshake.json'), 'utf8')) as Record<string, string>;

const fp = (pem: string) => 'SHA256:' + createHash('sha256').update(createPublicKey(pem).export({ type: 'spki', format: 'der' })).digest('hex');
const serverData = (aud: string, cn: string, sn: string, cfp: string) => ['mercurius-device-server', aud, cn, sn, cfp].join('\n');
const clientData = (aud: string, sn: string, cn: string, sfp: string) => ['mercurius-device-client', aud, sn, cn, sfp].join('\n');

let wss: WebSocketServer | null = null;
afterEach(() => { wss?.close(); wss = null; });

async function agent(after: (ws: WsSocket, hello: Record<string, unknown>) => void, deny?: string): Promise<string> {
  wss = new WebSocketServer({ port: 0, handleProtocols: (p) => (p.has('mercurius-device.1') ? 'mercurius-device.1' : false) });
  await new Promise(r => wss!.once('listening', r));
  const port = (wss.address() as AddressInfo).port;
  const aud = audience(`http://127.0.0.1:${port}`);
  wss.on('connection', (ws) => {
    let hello: Record<string, unknown> | null = null;
    const sn = Buffer.alloc(32, 9).toString('base64');
    ws.on('message', (raw) => {
      const m = JSON.parse((raw as Buffer).toString('utf8')) as Record<string, unknown>;
      if (hello === null) {
        hello = m;
        if (deny !== undefined) {
          ws.send(JSON.stringify({ type: 'denied', code: deny, message: 'no' }));
          ws.close();
          return;
        }
        const signature = nodeSign('sha256', Buffer.from(serverData(aud, String(m.nonce), sn, fp(String(m.key)))), createPrivateKey(v.server_private_test_only!)).toString('base64');
        ws.send(JSON.stringify({ type: 'challenge', protocol: 1, key: v.server_public, nonce: sn, signature, policy: { ping: 25, pong: 10, frame: 32768, window: 262144, streams: 16 } }));
        return;
      }
      if (m.type === 'auth') {
        const ok = nodeVerify('sha256', Buffer.from(clientData(aud, sn, String(hello.nonce), v.server_fingerprint!)), createPublicKey(String(hello.key)), Buffer.from(String(m.signature), 'base64'));
        ws.send(JSON.stringify(ok ? { type: 'ready', device: '7', name: 'browser', status: 'pending' } : { type: 'denied', code: 'auth', message: 'bad' }));
        if (ok) {
          after(ws, hello);
        }
      }
    });
  });
  return `ws://127.0.0.1:${port}/connect/ws`;
}

async function identity(serverKey = v.server_fingerprint!): Promise<DeviceIdentity> {
  const keys = await generateKey();
  return { keys, publicPem: await publicPem(keys.publicKey), serverKey };
}

function recorder() {
  const seen = { open: 0, messages: [] as string[], closed: [] as (number | undefined)[] };
  let done: () => void = () => undefined;
  const closed = new Promise<void>(r => { done = r; });
  const events: LinkEvents = { open: () => { seen.open++; }, message: (t) => { seen.messages.push(t); }, closed: (r) => { seen.closed.push(r); done(); } };
  return { seen, events, closed };
}

const until = async (check: () => boolean) => {
  for (let i = 0; i < 150 && !check(); i++) {
    await new Promise(r => setTimeout(r, 20));
  }
};

describe('browserDial', () => {
  it('signs in with WebCrypto, tells the status and carries frames both ways', async () => {
    let hello: Record<string, unknown> = {};
    const fromBrowser: unknown[] = [];
    const url = await agent((ws, h) => {
      hello = h;
      ws.on('message', (raw) => fromBrowser.push(JSON.parse((raw as Buffer).toString('utf8'))));
      ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'chat.frame', params: { type: 'typing' } }));
    });
    const r = recorder();
    const statuses: string[] = [];
    const link = browserDial(await identity(), () => 'B'.repeat(32), (s) => statuses.push(s), WebSocket)(url, '', r.events);
    await until(() => r.seen.messages.length > 0);

    expect(hello).toMatchObject({ role: 'chat', enroll: 'B'.repeat(32), client: 'mercurius-web/0.1.0' });
    expect(statuses).toEqual(['pending']);
    expect(r.seen.messages).toEqual(['{"type":"typing"}']);
    expect(link.send(JSON.stringify({ type: 'message', text: 'hi' }))).toBe(true);
    await until(() => fromBrowser.length > 0);
    expect(fromBrowser[0]).toMatchObject({ method: 'chat.send', params: { type: 'message', text: 'hi' } });
    link.close();
  });

  it('refuses an agent whose key is not the pinned one', async () => {
    let signedIn = false;
    const url = await agent(() => { signedIn = true; });
    const r = recorder();
    browserDial(await identity('SHA256:' + '0'.repeat(64)), () => undefined, () => undefined, WebSocket)(url, '', r.events);
    await r.closed;
    expect(r.seen.closed).toEqual([403]);
    expect(signedIn).toBe(false);
  });

  it('tells a revoked device apart', async () => {
    const r = recorder();
    browserDial(await identity(), () => undefined, () => undefined, WebSocket)(await agent(() => undefined, 'revoked'), '', r.events);
    await r.closed;
    expect(r.seen.closed).toEqual([401]);
  });
});
