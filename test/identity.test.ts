// @vitest-environment node
import 'fake-indexeddb/auto';
import { createHash, createPrivateKey, createPublicKey, sign as nodeSign, verify as nodeVerify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { WebSocketServer, type WebSocket as WsSocket } from 'ws';
import { audience, type LinkEvents, type Ready } from '@opencck/mercurius-ui/protocol';
import { CLIENT, entranceOf, identityOf, newDevice, webDial } from '../src/identity.js';
import { clear, clearOffline, load, offlineStore, save, savePending, takePending, type Saved } from '../src/keystore.js';

const v = JSON.parse(readFileSync(join(import.meta.dirname, 'handshake.json'), 'utf8')) as Record<string, string>;

const fp = (pem: string) => 'SHA256:' + createHash('sha256').update(createPublicKey(pem).export({ type: 'spki', format: 'der' })).digest('hex');
const serverData = (aud: string, cn: string, sn: string, cfp: string) => ['mercurius-device-server', aud, cn, sn, cfp].join('\n');
const clientData = (aud: string, sn: string, cn: string, sfp: string) => ['mercurius-device-client', aud, sn, cn, sfp].join('\n');

let wss: WebSocketServer | null = null;
afterEach(async () => {
  wss?.close();
  wss = null;
  await clear();
});

/** An agent that signs with the test key of the shared vectors, then hands the socket to `after`. */
async function agent(after: (ws: WsSocket, hello: Record<string, unknown>) => void, deny?: string, status = 'active'): Promise<string> {
  wss = new WebSocketServer({ port: 0, handleProtocols: (p) => (p.has('mercurius-device.1') ? 'mercurius-device.1' : false) });
  await new Promise(r => wss!.once('listening', r));
  const port = (wss.address() as AddressInfo).port;
  const aud = audience(`http://127.0.0.1:${port}`);
  wss.on('connection', (ws) => {
    let hello: Record<string, unknown> | null = null;
    const sn = Buffer.alloc(32, 9).toString('base64');
    ws.on('message', (raw) => {
      if (hello !== null && (raw as Buffer).toString('utf8').startsWith('{"jsonrpc"')) {
        return;
      }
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
        ws.send(JSON.stringify(ok ? { type: 'ready', device: '7', name: 'browser', status } : { type: 'denied', code: 'auth', message: 'bad' }));
        if (ok) {
          after(ws, hello);
        }
      }
    });
  });
  return `ws://127.0.0.1:${port}/connect/ws`;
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

describe('the device of the browser', () => {
  it('keeps a non-extractable key in IndexedDB that still signs after a reload', async () => {
    const fresh = await newDevice(v.server_fingerprint!);
    expect(fresh.keys.privateKey.extractable).toBe(false);
    await save(fresh);

    const loaded = await load();
    expect(loaded).not.toBeNull();
    const id = identityOf(loaded!);
    expect(id.publicPem).toBe(fresh.publicPem);
    expect(id.serverKey).toBe(v.server_fingerprint);
    // the protocol wants DER: node:crypto verifies it as is
    const signature = await id.sign('phrase');
    expect(nodeVerify('sha256', Buffer.from('phrase'), createPublicKey(id.publicPem), Buffer.from(signature, 'base64'))).toBe(true);

    await clear();
    expect(await load()).toBeNull();
  });

  it('remembers the Telegram account a Mini App device signed in with', async () => {
    const fresh = await newDevice('sk');
    await save({ ...fresh, telegramUser: '42' });
    expect((await load())?.telegramUser).toBe('42');
    await save(fresh);
    expect((await load())?.telegramUser).toBeUndefined();
    await clear();
  });

  it('reads nothing from a damaged record', async () => {
    await save({ keys: null, publicPem: 1, serverKey: '' } as unknown as Saved);
    expect(await load()).toBeNull();
  });

  it('keeps the key of a sign-in at Telegram once, and not for long', async () => {
    const fresh = await newDevice('');
    await savePending(fresh, 1000);
    const back = await takePending(2000);
    expect(back?.publicPem).toBe(fresh.publicPem);
    expect(await takePending(2000)).toBeNull();
    await savePending(fresh, 0);
    expect(await takePending(16 * 60 * 1000)).toBeNull();
    // the device itself is not touched
    expect(await load()).toBeNull();
  });

  it('keeps the chats for work without the network until it is cleared, then writes nothing more', async () => {
    const store = offlineStore();
    await store.write('chats', [{ id: 'ws:p5' }]);
    await store.write('chat:ws:p5', [{ id: 'm1', text: 'hi' }]);
    expect([...(await store.readAll()).keys()].sort()).toEqual(['chat:ws:p5', 'chats']);
    await store.remove('chats');
    expect([...(await store.readAll()).keys()]).toEqual(['chat:ws:p5']);
    await store.clear();
    await store.write('chats', []);
    expect((await offlineStore().readAll()).size).toBe(0);
    const next = offlineStore();
    await next.write('queue', []);
    await clearOffline();
    expect((await next.readAll()).size).toBe(0);
  });

  it('names the device endpoint of the page', () => {
    expect(entranceOf('https://agent.example')).toBe('wss://agent.example/connect/ws');
    expect(entranceOf('http://localhost:8080')).toBe('ws://localhost:8080/connect/ws');
  });
});

describe('webDial', () => {
  it('signs in as the web app with its code and carries raw JSON-RPC both ways', async () => {
    let hello: Record<string, unknown> = {};
    const fromBrowser: unknown[] = [];
    const url = await agent((ws, h) => {
      hello = h;
      ws.on('message', (raw) => fromBrowser.push(JSON.parse((raw as Buffer).toString('utf8'))));
      // later, as a browser gets it: one message event per task, the end of the handshake handled in between
      setTimeout(() => ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'chat.event', params: { chat: 'ws:p1', type: 'typing', payload: {} } })), 50);
    });
    const r = recorder();
    const ready: Ready[] = [];
    const link = webDial(await newDevice(v.server_fingerprint!), () => 'B'.repeat(32), (x) => ready.push(x), WebSocket)(url, '', r.events);
    await until(() => r.seen.messages.length > 0);

    expect(hello).toMatchObject({ role: 'chat', enroll: 'B'.repeat(32), client: CLIENT, info: { os: 'web', host: 'browser' } });
    expect(ready.map(x => x.status)).toEqual(['active']);
    expect(r.seen.open).toBe(1);
    expect(ready[0]!.policy.ping).toBe(25);
    expect(JSON.parse(r.seen.messages[0]!)).toMatchObject({ method: 'chat.event' });
    const call = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'app.hello' });
    expect(link.send(call)).toBe(true);
    await until(() => fromBrowser.length > 0);
    // no chat.send wrapping any more: the text goes as it is
    expect(fromBrowser[0]).toEqual({ jsonrpc: '2.0', id: 1, method: 'app.hello' });
    link.close();
  });

  it('opens the link of a device that waits for the owner with status pending', async () => {
    const url = await agent((ws) => {
      setTimeout(() => ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'chats.changed', params: {} })), 30);
      setTimeout(() => ws.close(), 120);
    }, undefined, 'pending');
    const r = recorder();
    const statuses: (string | undefined)[] = [];
    const ready: Ready[] = [];
    webDial(await newDevice(v.server_fingerprint!), () => undefined, (x) => ready.push(x), WebSocket)(url, '', { ...r.events, open: (s) => statuses.push(s) });
    await r.closed;
    expect(ready.map(x => x.status)).toEqual(['pending']);
    expect(statuses).toEqual(['pending']);
    expect(r.seen.closed).toEqual([undefined]);
  });

  it('refuses an agent whose key is not the pinned one, before signing', async () => {
    let signedIn = false;
    const url = await agent(() => { signedIn = true; });
    const r = recorder();
    webDial(await newDevice('SHA256:' + '0'.repeat(64)), () => undefined, () => undefined, WebSocket)(url, '', r.events);
    await r.closed;
    expect(r.seen.closed).toEqual([403]);
    expect(signedIn).toBe(false);
  });

  it('tells a revoked device apart', async () => {
    const r = recorder();
    webDial(await newDevice(v.server_fingerprint!), () => undefined, () => undefined, WebSocket)(await agent(() => undefined, 'revoked'), '', r.events);
    await r.closed;
    expect(r.seen.closed).toEqual([401]);
  });
});

describe('the name of the browser in the card of a sign-in', () => {
  it('says the browser and the system in plain letters', async () => {
    const { deviceName } = await import('../src/identity.js');
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36')).toBe('Chrome (Windows)');
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1')).toBe('Safari (iOS)');
    expect(deviceName('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36 EdgA/140 Edg/140')).toBe('Edge (Android)');
    expect(deviceName('curl/8')).toBe('Browser');
  });
});
