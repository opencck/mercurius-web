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
  return heldWhilePending(onReady, (ready) => deviceDial({
    identity: identityOf(saved), openSocket: webSocketOpener(Socket), client: CLIENT, info: INFO, enroll, onReady: ready,
  }));
}

/**
 * A device that waits for the owner's card is not served: a call would make the agent close the link, and the client
 * would dial again at once. So a pending link is held without opening it to the protocol; the agent closes it when
 * the owner decides, and the next dial is let in.
 * spec: brief/client-app.md#вход-в-клиентское-приложение (main repository)
 */
export function heldWhilePending(onReady: (ready: Ready) => void, make: (onReady: (ready: Ready) => void) => Dial): Dial {
  let pending = false;
  const dial = make((ready) => {
    pending = ready.status === 'pending';
    onReady(ready);
  });
  return (url, key, events) => {
    pending = false;
    return dial(url, key, {
      open: () => {
        if (!pending) {
          events.open();
        }
      },
      message: (text) => {
        if (!pending) {
          events.message(text);
        }
      },
      closed: (refused) => events.closed(refused),
    });
  };
}

/** The device endpoint of the agent this page came from. */
export const entranceOf = (origin: string): string => origin.replace(/^http/, 'ws') + '/connect/ws';
