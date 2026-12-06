import { describe, expect, it } from 'vitest';
import { askCode, initDataSlot, takeInitData } from '../src/miniapp.js';

describe('takeInitData', () => {
  it('takes the signed initData out of the fragment and wipes the fragment', () => {
    const replaced: (string | undefined)[] = [];
    const init = 'query_id=AAH&user=%7B%22id%22%3A1%7D&auth_date=1&hash=' + 'a'.repeat(64);
    const hash = '#tgWebAppData=' + encodeURIComponent(init) + '&tgWebAppVersion=8.0&tgWebAppPlatform=web';

    expect(takeInitData({ hash }, { replaceState: (_d, _u, url) => replaced.push(url) })).toBe(init);
    expect(replaced).toEqual(['/']);
  });

  it('is null outside Telegram', () => {
    expect(takeInitData({ hash: '' })).toBeNull();
    expect(takeInitData({ hash: '#other=1' })).toBeNull();
  });
});

describe('askCode', () => {
  it('sends only initData and the key, without cookies, and reads the code', async () => {
    let sent: RequestInit | undefined;
    const fake = ((_url: string, init?: RequestInit) => {
      sent = init;
      return Promise.resolve(new Response(JSON.stringify({ code: 'C'.repeat(32), server_key: 'SHA256:' + '1'.repeat(64), owner: false }), { status: 200 }));
    }) as typeof fetch;

    expect(await askCode('init', 'PEM', fake)).toEqual({ code: 'C'.repeat(32), serverKey: 'SHA256:' + '1'.repeat(64), owner: false });
    expect(sent?.credentials).toBe('omit');
    expect(JSON.parse(sent?.body as string)).toEqual({ init_data: 'init', key: 'PEM' });
  });

  it('passes the error of the agent on', async () => {
    const fake = (() => Promise.resolve(new Response(JSON.stringify({ error: 'unknown' }), { status: 403 }))) as typeof fetch;
    expect(await askCode('init', 'PEM', fake)).toBe('unknown');
  });
});

describe('initDataSlot', () => {
  it('gives the initData of the launch once: a refused saved key may sign in anew with it, a second refusal may not', () => {
    const slot = initDataSlot('query_id=1&hash=abc');
    expect(slot.take()).toBe('query_id=1&hash=abc');
    expect(slot.take()).toBeNull();
    expect(initDataSlot(null).take()).toBeNull();
  });
});
