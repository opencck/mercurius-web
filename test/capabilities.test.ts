// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { loginWays, NO_WAYS, webCapabilities } from '../src/capabilities.js';

const answer = (body: string, init: ResponseInit = {}) => (() => Promise.resolve(new Response(body, init))) as unknown as typeof fetch;

describe('the capabilities of the web app', () => {
  it('reads the ways the agent offers from its own origin, without credentials', async () => {
    const asked: [string, RequestInit | undefined][] = [];
    const fetchFn = ((url: string, init?: RequestInit) => {
      asked.push([url, init]);
      return Promise.resolve(new Response('{"bot":true,"oidc":true,"miniApp":false}'));
    }) as unknown as typeof fetch;
    expect(await loginWays('https://a.example', fetchFn)).toEqual({ bot: true, oidc: true, miniApp: false });
    expect(asked[0]![0]).toBe('https://a.example/web/login/ways');
    expect(asked[0]![1]).toMatchObject({ credentials: 'omit', cache: 'no-store' });
  });

  it('takes nothing from an error, a big or a malformed answer', async () => {
    expect(await loginWays('https://a', answer('{"oidc":true}', { status: 404 }))).toEqual(NO_WAYS);
    expect(await loginWays('https://a', answer('{"oidc":true}', { headers: { 'content-length': '99999' } }))).toEqual(NO_WAYS);
    expect(await loginWays('https://a', answer('{"oidc":true,"x":"' + 'a'.repeat(5000) + '"}'))).toEqual(NO_WAYS);
    expect(await loginWays('https://a', answer('not json'))).toEqual(NO_WAYS);
    expect(await loginWays('https://a', answer('[true]'))).toEqual(NO_WAYS);
    expect(await loginWays('https://a', answer('{"oidc":"yes"}'))).toEqual(NO_WAYS);
    expect(await loginWays('https://a', () => Promise.reject(new Error('down')))).toEqual(NO_WAYS);
  });

  it('installs outside Telegram, signs in by initData inside it, by OIDC only when the agent says so', () => {
    expect(webCapabilities({ miniApp: false, oidc: false })).toMatchObject({ install: true, telegramInitData: false, telegramOidc: false, tray: false });
    expect(webCapabilities({ miniApp: true, oidc: true })).toMatchObject({ install: false, telegramInitData: true, telegramOidc: true });
  });
});
