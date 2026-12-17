// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { MAX_AUDIO, MAX_IMAGE } from '@opencck/mercurius-ui/app';
import { originFetch, originPut, originStream } from '../src/files.js';

const TOKEN = 'a'.repeat(32);

describe('files of a chat in the browser', () => {
  it('fetches only ticket paths of the own origin, and only pictures within the bound', async () => {
    const asked: string[] = [];
    const fetchFn = ((url: string) => {
      asked.push(url);
      if (url.endsWith('b'.repeat(32))) {
        return Promise.resolve(new Response('x', { headers: { 'content-length': String(MAX_IMAGE + 1), 'content-type': 'image/png' } }));
      }
      if (url.endsWith('c'.repeat(32))) {
        return Promise.resolve(new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }));
      }
      return Promise.resolve(new Response(new Uint8Array([1, 2]), { headers: { 'content-type': 'image/png' } }));
    }) as unknown as typeof fetch;
    const get = originFetch('https://a.example', fetchFn);

    expect(await get('https://evil.example/x.png')).toBeNull();
    expect(await get('/api/app/files/../x')).toBeNull();
    expect(await get('/api/app/files/' + 'b'.repeat(32))).toBeNull();
    expect(await get('/api/app/files/' + 'c'.repeat(32))).toBeNull();
    expect((await get('/api/app/files/' + TOKEN))?.size).toBe(2);
    expect(asked).toHaveLength(3);
  });

  it('fetches a sound of a voice message within its own bound', async () => {
    const fetchFn = ((url: string) => {
      if (url.endsWith('d'.repeat(32))) {
        return Promise.resolve(new Response('x', { headers: { 'content-length': String(MAX_AUDIO + 1), 'content-type': 'audio/webm' } }));
      }
      if (url.endsWith('e'.repeat(32))) {
        return Promise.resolve(new Response('x', { headers: { 'content-type': 'application/octet-stream' } }));
      }
      return Promise.resolve(new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'audio/webm' } }));
    }) as unknown as typeof fetch;
    const get = originFetch('https://a.example', fetchFn);
    expect((await get('/api/app/files/' + TOKEN))?.type).toBe('audio/webm');
    expect(await get('/api/app/files/' + 'd'.repeat(32))).toBeNull();
    expect(await get('/api/app/files/' + 'e'.repeat(32))).toBeNull();
    // asked for as a text: bytes of any type, but few
    expect((await get('/api/app/files/' + 'e'.repeat(32), 'text'))?.size).toBe(1);
    expect(await get('/api/app/files/' + 'd'.repeat(32), 'text')).toBeNull();
  });

  it('puts an upload of any size only to a ticket path of the own origin, tells how much went, stops, and counts only 204 as sent', async () => {
    const sent: [string, string, unknown][] = [];
    let status = 204;
    class FakeXhr {
      upload: { onprogress?: (e: { loaded: number }) => void } = {};
      onload?: () => void;
      onabort?: () => void;
      status = 0;
      private to: [string, string] = ['', ''];
      open(method: string, url: string) { this.to = [method, url]; }
      setRequestHeader() { /* not looked at */ }
      abort() { this.onabort?.(); }
      send(body: unknown) {
        sent.push([...this.to, body]);
        this.upload.onprogress?.({ loaded: 2 });
        if (status !== 0) {
          this.status = status;
          this.onload?.();
        }
      }
    }
    const put = originPut('https://a.example', () => new FakeXhr() as unknown as XMLHttpRequest);
    const file = { name: 'a.txt', size: 3, type: 'text/plain', blob: new Blob(['abc']) };
    const told: number[] = [];

    expect(await put('https://evil.example/api/app/files/' + TOKEN, file)).toBe(false);
    expect(await put('/api/app/files/' + TOKEN, { ...file, size: 4 })).toBe(false);
    expect(sent).toEqual([]);
    expect(await put('/api/app/files/' + TOKEN, file, n => told.push(n))).toBe(true);
    expect(told).toEqual([2]);
    status = 413;
    expect(await put('/api/app/files/' + TOKEN, file)).toBe(false);
    status = 0;
    const stop = new AbortController();
    const going = put('/api/app/files/' + TOKEN, file, undefined, stop.signal);
    stop.abort();
    expect(await going).toBe(false);
    expect(sent[0]).toEqual(['PUT', 'https://a.example/api/app/files/' + TOKEN, file.blob]);
  });

  it('gives a player an address of the own origin behind a ticket only', () => {
    expect(originStream('https://a.example', '/api/app/files/' + TOKEN)).toBe('https://a.example/api/app/files/' + TOKEN);
    expect(originStream('https://a.example', '//evil.example/x')).toBeNull();
    expect(originStream('https://a.example', null)).toBeNull();
  });
});
