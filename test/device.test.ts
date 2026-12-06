import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { audience, clientData, derToRaw, fingerprintOf, generateKey, parseInvite, publicPem, rawToDer, serverData, sign, verify } from '../src/device.js';

const v = JSON.parse(readFileSync(join(import.meta.dirname, 'handshake.json'), 'utf8')) as Record<string, string> & { audiences: Record<string, string> };

describe('the device protocol on WebCrypto, against the vectors of mercurius-connect', () => {
  it('spells the audience and the phrases the same way', () => {
    for (const [raw, want] of Object.entries(v.audiences)) {
      expect(audience(raw), raw).toBe(want);
    }
    expect(serverData(v.audience!, v.client_nonce!, v.server_nonce!, v.client_fingerprint!)).toBe(v.server_data);
    expect(clientData(v.audience!, v.server_nonce!, v.client_nonce!, v.server_fingerprint!)).toBe(v.client_data);
  });

  it('computes the same fingerprints', async () => {
    expect(await fingerprintOf(v.client_public!)).toBe(v.client_fingerprint);
    expect(await fingerprintOf(v.server_public!)).toBe(v.server_fingerprint);
  });

  it('verifies the DER signatures of both sides and refuses a changed phrase', async () => {
    expect(await verify(v.server_public!, v.server_data!, v.server_signature!)).toBe(true);
    expect(await verify(v.client_public!, v.client_data!, v.client_signature!)).toBe(true);
    expect(await verify(v.server_public!, v.server_data! + 'x', v.server_signature!)).toBe(false);
    expect(await verify(v.server_public!, v.server_data!, 'AAAA')).toBe(false);
  });

  it('turns r‖s into DER and back, keeping the leading zero bytes right', () => {
    const raw = new Uint8Array(64);
    raw[0] = 0x80;
    raw[33] = 0x01;
    const der = rawToDer(raw);
    expect(der[3]).toBe(33);
    expect(derToRaw(der)).toEqual(raw);
    expect(derToRaw(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('makes a key that cannot be exported, whose signatures verify as DER', async () => {
    const pair = await generateKey();
    expect(pair.privateKey.extractable).toBe(false);
    const pem = await publicPem(pair.publicKey);
    expect(await fingerprintOf(pem)).toMatch(/^SHA256:[0-9a-f]{64}$/);
    expect(await verify(pem, 'phrase', await sign(pair.privateKey, 'phrase'))).toBe(true);
  });
});

describe('parseInvite', () => {
  const make = (o: unknown) => 'mdc1.' + btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  it('reads the line of the server command and refuses anything else', () => {
    const key = 'SHA256:' + 'ab'.repeat(32);
    const code = 'A'.repeat(32);
    expect(parseInvite(make({ server: 'https://a', key, code }))).toEqual({ server: 'https://a', serverKey: key, code });
    expect(parseInvite(make({ server: 'https://a', key: 'x', code }))).toBeNull();
    expect(parseInvite('mk_' + 'a'.repeat(48))).toBeNull();
  });
});
