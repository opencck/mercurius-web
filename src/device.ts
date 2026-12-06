// The device key of the browser and the signed phrases of mercurius-device.1, on WebCrypto. The private key is
// created non-extractable: a script of the page can sign with it, but cannot take it away (plan Б54, Б66).
// spec: brief/connections.md#веб-приложение (main repository)
// ref: clients/desktop/electron/device.ts@551dedb — the same rules on node:crypto; the vectors are shared
//      (test/handshake.json, from mercurius-connect)

export type Invite = { server: string; serverKey: string; code: string };
export type Policy = { ping: number; pong: number; frame: number; window: number; streams: number };

const ALGO = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGN = { name: 'ECDSA', hash: 'SHA-256' } as const;
const text = new TextEncoder();

const toBase64 = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes));
const fromBase64 = (b64: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(b64), c => c.charCodeAt(0));
const hex = (bytes: ArrayBuffer): string => [...new Uint8Array(bytes)].map(b => b.toString(16).padStart(2, '0')).join('');

/** A new key pair: the private key never leaves WebCrypto. */
export function generateKey(): Promise<CryptoKeyPair> {
  return crypto.subtle.generateKey(ALGO, false, ['sign', 'verify']);
}

export async function publicPem(key: CryptoKey): Promise<string> {
  const der = new Uint8Array(await crypto.subtle.exportKey('spki', key));
  const lines = toBase64(der).match(/.{1,64}/g) ?? [];
  return `-----BEGIN PUBLIC KEY-----\n${lines.join('\n')}\n-----END PUBLIC KEY-----\n`;
}

function pemDer(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '');
  return fromBase64(body);
}

/** `SHA256:` and 64 hex of the DER public key; throws on a key that is not P-256. */
export async function fingerprintOf(pem: string): Promise<string> {
  const der = pemDer(pem);
  await crypto.subtle.importKey('spki', der, ALGO, true, ['verify']);
  return 'SHA256:' + hex(await crypto.subtle.digest('SHA-256', der));
}

/** ECDSA r‖s (WebCrypto) → DER (the protocol). */
export function rawToDer(raw: Uint8Array): Uint8Array {
  const int = (half: Uint8Array): number[] => {
    let i = 0;
    while (i < half.length - 1 && half[i] === 0) {
      i++;
    }
    const v = [...half.slice(i)];
    return (v[0] ?? 0) & 0x80 ? [0, ...v] : v;
  };
  const r = int(raw.slice(0, 32));
  const s = int(raw.slice(32, 64));
  const body = [0x02, r.length, ...r, 0x02, s.length, ...s];
  return new Uint8Array([0x30, body.length, ...body]);
}

/** DER (the protocol) → r‖s (WebCrypto); null — not a signature of P-256. */
export function derToRaw(der: Uint8Array): Uint8Array<ArrayBuffer> | null {
  if (der.length < 8 || der[0] !== 0x30 || der[1] !== der.length - 2) {
    return null;
  }
  const out = new Uint8Array(64);
  let at = 2;
  for (const half of [0, 1]) {
    if (der[at] !== 0x02) {
      return null;
    }
    const len = der[at + 1] ?? 0;
    let v = der.slice(at + 2, at + 2 + len);
    at += 2 + len;
    while (v.length > 32 && v[0] === 0) {
      v = v.slice(1);
    }
    if (v.length > 32 || v.length === 0) {
      return null;
    }
    out.set(v, half * 32 + (32 - v.length));
  }
  return at === der.length ? out : null;
}

export async function sign(key: CryptoKey, data: string): Promise<string> {
  const raw = new Uint8Array(await crypto.subtle.sign(SIGN, key, text.encode(data)));
  return toBase64(rawToDer(raw));
}

export async function verify(pem: string, data: string, signature: string): Promise<boolean> {
  try {
    const key = await crypto.subtle.importKey('spki', pemDer(pem), ALGO, false, ['verify']);
    const raw = derToRaw(fromBase64(signature));
    return raw !== null && await crypto.subtle.verify(SIGN, key, raw, text.encode(data));
  } catch {
    return false;
  }
}

/** The address of the server in one spelling: ws/http → http, wss/https → https, host in lower case, port if not default. */
export function audience(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return '';
  }
  const scheme = url.protocol === 'ws:' || url.protocol === 'http:' ? 'http' : 'https';
  const port = url.port;
  const keep = port !== '' && !(scheme === 'http' && port === '80') && !(scheme === 'https' && port === '443');
  return `${scheme}://${url.hostname.toLowerCase()}${keep ? ':' + port : ''}`;
}

export const serverData = (aud: string, clientNonce: string, serverNonce: string, clientFp: string): string =>
  ['mercurius-device-server', aud, clientNonce, serverNonce, clientFp].join('\n');

export const clientData = (aud: string, serverNonce: string, clientNonce: string, serverFp: string): string =>
  ['mercurius-device-client', aud, serverNonce, clientNonce, serverFp].join('\n');

const int = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

export function validPolicy(p: unknown): p is Policy {
  if (typeof p !== 'object' || p === null) {
    return false;
  }
  const { ping, pong, frame, window, streams } = p as Record<string, unknown>;
  return int(ping) && ping >= 5 && ping <= 300 && int(pong) && pong >= 1 && pong <= ping
    && int(frame) && frame >= 1024 && frame <= 1 << 20 && int(window) && window >= frame && window <= 16 << 20
    && int(streams) && streams >= 1 && streams <= 256;
}

export const validServerKey = (key: string): boolean => /^SHA256:[0-9a-f]{64}$/.test(key);
export const validCode = (code: string): boolean => /^[A-Z2-7]{32}$/.test(code);

/** The `mdc1.` line of bin/desktop-code.php: base64url of {server, key, code}; null — anything else. */
export function parseInvite(line: string): Invite | null {
  const t = line.trim();
  if (!t.startsWith('mdc1.') || t.length > 2000) {
    return null;
  }
  try {
    const json = atob(t.slice(5).replace(/-/g, '+').replace(/_/g, '/'));
    const v: unknown = JSON.parse(json);
    if (typeof v !== 'object' || v === null) {
      return null;
    }
    const { server, key, code } = v as Record<string, unknown>;
    return typeof server === 'string' && typeof key === 'string' && typeof code === 'string' && validServerKey(key) && validCode(code)
      ? { server, serverKey: key, code }
      : null;
  } catch {
    return null;
  }
}

export const nonce = (): string => toBase64(crypto.getRandomValues(new Uint8Array(32)));
