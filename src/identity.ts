// The device of this browser for the shared protocol core: the key pair the keystore keeps (the private key a
// non-extractable CryptoKey) signs the handshake through WebCrypto, the page's WebSocket carries the link. The
// handshake, the JSON-RPC and the reconnects are the library's.
// spec: brief/client-app.md#носители-и-возможности (main repository) — the transport and the key store are the carrier's
import {
  deviceDial, generateKey, publicPem, webCryptoIdentity, webSocketOpener, type DeviceIdentity, type DeviceInfo, type Dial,
  type Ready, type WebSocketConstructor,
} from '@opencck/mercurius-ui/protocol';
import type { Saved } from './keystore.js';

export const CLIENT = 'mercurius-web/0.2.0';
/** what the browser tells about itself: nothing of the machine */
export const INFO: DeviceInfo = { os: 'web', arch: '', host: 'browser', user: '' };

/** A new device: its key is made here and never leaves WebCrypto; `serverKey` — the pinned key of the agent. */
export async function newDevice(serverKey: string): Promise<Saved> {
  const keys = await generateKey();
  return { keys, publicPem: await publicPem(keys.publicKey), serverKey };
}

export const identityOf = (saved: Saved): DeviceIdentity => webCryptoIdentity(saved.keys.privateKey, saved.publicPem, saved.serverKey);

/**
 * The dial of this device over /connect/ws.
 * @param enroll the one-time code for the first connection, asked once per dial; undefined — the device is known
 * @param onReady the agent let the device in; status "pending" — it waits for the owner's card
 */
export function webDial(saved: Saved, enroll: () => string | undefined, onReady: (ready: Ready) => void, Socket: WebSocketConstructor = WebSocket): Dial {
  // a pending device opens the link with status "pending": the protocol client sends nothing until it is approved
  return deviceDial({ identity: identityOf(saved), openSocket: webSocketOpener(Socket), client: CLIENT, info: INFO, enroll, onReady });
}

/** The device endpoint of the agent this page came from. */
export const entranceOf = (origin: string): string => origin.replace(/^http/, 'ws') + '/connect/ws';
