// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { createImages, isImage, MAX_IMAGE, originFetch } from '../src/images.js';

const tick = () => new Promise(r => setTimeout(r, 0));

describe('pictures of a chat', () => {
  it('fetches only ticket paths of the own origin, and only pictures within the bound', async () => {
    const asked: string[] = [];
    const fetchFn = ((url: string) => {
      asked.push(url);
      if (url.endsWith('/big')) {
        return Promise.resolve(new Response('x', { headers: { 'content-length': String(MAX_IMAGE + 1), 'content-type': 'image/png' } }));
      }
      if (url.endsWith('/text')) {
        return Promise.resolve(new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }));
      }
      return Promise.resolve(new Response(new Uint8Array([1, 2]), { headers: { 'content-type': 'image/png' } }));
    }) as unknown as typeof fetch;
    const get = originFetch('https://a.example', fetchFn);

    expect(await get('https://evil.example/x.png')).toBeNull();
    expect(await get('/api/app/files/big')).toBeNull();
    expect(await get('/api/app/files/text')).toBeNull();
    expect((await get('/api/app/files/ok'))?.size).toBe(2);
    expect(asked).toEqual(['https://a.example/api/app/files/big', 'https://a.example/api/app/files/text', 'https://a.example/api/app/files/ok']);
  });

  it('asks one ticket per file, gives a blob address, and revokes them on clear', async () => {
    const tickets: string[] = [];
    const revoked: string[] = [];
    let n = 0;
    const images = createImages(
      (chat, file) => {
        tickets.push(chat + '/' + file);
        return Promise.resolve('/api/app/files/t' + file);
      },
      (path) => Promise.resolve(path.endsWith('bad') ? null : new Blob(['x'], { type: 'image/png' })),
      { make: () => 'blob:u' + ++n, revoke: (u) => revoked.push(u) },
    );

    expect(images.url('c', '1')).toBeNull();
    expect(images.url('c', '1')).toBeNull();
    await tick();
    expect(images.url('c', '1')).toBe('blob:u1');
    expect(images.resolver('c')('attachment:1')).toBe('blob:u1');
    expect(images.resolver('c')('https://evil.example/a.png')).toBeNull();
    images.url('c', 'bad');
    await tick();
    expect(images.url('c', 'bad')).toBeNull();
    expect(tickets).toEqual(['c/1', 'c/bad']);

    images.clear();
    expect(revoked).toEqual(['blob:u1']);
  });

  it('tells a picture by its type, or by its name without one', () => {
    expect(isImage('a.bin', 'image/png')).toBe(true);
    expect(isImage('a.svg', 'image/svg+xml')).toBe(false);
    expect(isImage('photo.JPG', null)).toBe(true);
    expect(isImage('notes.txt', null)).toBe(false);
  });
});
