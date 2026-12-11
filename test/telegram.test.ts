import { describe, expect, it, vi } from 'vitest';
import { colorsOf, launchOf, miniAppBridge, startChatOf, startMiniApp, TELEGRAM_WEB, themeOf, type MiniAppBridge, type MiniAppEvent } from '../src/telegram.js';
import type { Theme } from '@opencck/mercurius-ui';

type Listener = (e: MessageEvent) => void;

/** a window in a frame of Telegram Web, or one with the proxy of the apps */
function fakeWindow(withProxy: boolean) {
  const listeners: Listener[] = [];
  const parent = { postMessage: vi.fn() };
  const proxy = { postEvent: vi.fn() };
  const win = {
    parent: withProxy ? undefined : parent,
    ...(withProxy ? { TelegramWebviewProxy: proxy } : {}),
    addEventListener: (_: 'message', fn: Listener) => listeners.push(fn),
    removeEventListener: (_: 'message', fn: Listener) => listeners.splice(listeners.indexOf(fn), 1),
  } as Parameters<typeof miniAppBridge>[0] & { Telegram?: { WebView?: { receiveEvent?: (t: string, d: unknown) => void } } };
  if (withProxy) {
    (win as { parent: unknown }).parent = win;
  }
  const message = (data: unknown, origin = TELEGRAM_WEB, source: unknown = parent) => {
    for (const l of [...listeners]) {
      l({ data, origin, source } as MessageEvent);
    }
  };
  return { win, parent, proxy, message, listeners };
}

describe('the bridge to Telegram without its script', () => {
  it('posts to the frame of Telegram Web only, and to the proxy in the apps', () => {
    const framed = fakeWindow(false);
    miniAppBridge(framed.win).post('web_app_setup_back_button', { is_visible: true });
    expect(framed.parent.postMessage).toHaveBeenCalledWith(JSON.stringify({ eventType: 'web_app_setup_back_button', eventData: { is_visible: true } }), TELEGRAM_WEB);
    const app = fakeWindow(true);
    miniAppBridge(app.win).post('web_app_ready');
    expect(app.proxy.postEvent).toHaveBeenCalledWith('web_app_ready', '{}');
  });

  it('takes events from Telegram Web only, and through receiveEvent in the apps', () => {
    const framed = fakeWindow(false);
    const got: MiniAppEvent[] = [];
    const stop = miniAppBridge(framed.win).listen(e => got.push(e));
    framed.message(JSON.stringify({ eventType: 'back_button_pressed' }));
    framed.message(JSON.stringify({ eventType: 'back_button_pressed' }), 'https://evil.example');
    framed.message(JSON.stringify({ eventType: 'back_button_pressed' }), TELEGRAM_WEB, {});
    framed.message('not json');
    framed.message(JSON.stringify({ eventType: 'Bad Name!' }));
    framed.win.Telegram!.WebView!.receiveEvent!('viewport_changed', JSON.stringify({ height: 600 }));
    expect(got).toEqual([{ type: 'back_button_pressed', data: {} }, { type: 'viewport_changed', data: { height: 600 } }]);
    stop();
    framed.message(JSON.stringify({ eventType: 'back_button_pressed' }));
    expect(got).toHaveLength(2);
    expect(framed.win.Telegram!.WebView!.receiveEvent).toBeUndefined();
  });
});

describe('the launch of the Mini App', () => {
  it('reads the theme and the start parameter, colors only as #RRGGBB', () => {
    const theme = encodeURIComponent(JSON.stringify({ bg_color: '#17212b', text_color: '#ffffff', link_color: 'red', 'bad key': '#000000' }));
    const launch = launchOf({ hash: `#tgWebAppData=x&tgWebAppThemeParams=${theme}&tgWebAppStartParam=chat_ws_c12`, search: '' });
    expect(launch).toEqual({ themeParams: { bg_color: '#17212b', text_color: '#ffffff' }, startParam: 'chat_ws_c12' });
    expect(launchOf({ hash: '#tgWebAppThemeParams=%7Bbroken', search: '?tgWebAppStartParam=a%20b' })).toEqual({ themeParams: {}, startParam: null });
    expect(colorsOf([1, 2])).toEqual({});
  });

  it('is dark or light by the background', () => {
    expect(themeOf({ bg_color: '#17212b' })).toBe('dark');
    expect(themeOf({ bg_color: '#ffffff' })).toBe('light');
    expect(themeOf({})).toBeNull();
  });

  it('opens a chat only from the signed start parameter, in the form of an address of the app', () => {
    expect(startChatOf('user=%7B%7D&start_param=chat_ws_c12&hash=x')).toBe('ws:c12');
    expect(startChatOf('start_param=chat_ws_p5')).toBe('ws:p5');
    expect(startChatOf('start_param=chat_tg_1')).toBeNull();
    expect(startChatOf('start_param=chat_ws_c12x')).toBeNull();
    expect(startChatOf(null)).toBeNull();
  });
});

describe('the Mini App follows the app', () => {
  function host() {
    let theme: Theme = 'dark';
    let back = false;
    let unsaved = false;
    let changed: () => void = () => undefined;
    return {
      setTheme: vi.fn((t: Theme) => {
        theme = t;
      }),
      theme: () => theme,
      canGoBack: () => back,
      goBack: vi.fn(),
      hasUnsaved: () => unsaved,
      watch: (fn: () => void) => {
        changed = fn;
        return () => undefined;
      },
      set(o: { back?: boolean; unsaved?: boolean; theme?: Theme }) {
        back = o.back ?? back;
        unsaved = o.unsaved ?? unsaved;
        theme = o.theme ?? theme;
        changed();
      },
    };
  }

  function bridge() {
    const posted: [string, Record<string, unknown> | undefined][] = [];
    let handler: (e: MiniAppEvent) => void = () => undefined;
    const b: MiniAppBridge = {
      post: (m, d) => void posted.push([m, d]),
      listen: (h) => {
        handler = h;
        return () => undefined;
      },
    };
    return { b, posted, send: (e: MiniAppEvent) => handler(e) };
  }

  it('starts ready and expanded in the theme of Telegram, and paints the header with ours', () => {
    const h = host();
    const br = bridge();
    const root = document.createElement('html');
    startMiniApp(br.b, { themeParams: { bg_color: '#ffffff' }, startParam: null }, h, root);
    expect(h.setTheme).toHaveBeenCalledWith('light');
    const names = br.posted.map(([m]) => m);
    expect(names).toEqual(expect.arrayContaining(['iframe_ready', 'web_app_ready', 'web_app_expand', 'web_app_request_viewport', 'web_app_request_safe_area']));
    expect(br.posted).toContainEqual(['web_app_set_header_color', { color: '#f6f9fc' }]);
    expect(root.classList.contains('tg-mini-app')).toBe(true);
    br.send({ type: 'theme_changed', data: { theme_params: { bg_color: '#000000' } } });
    expect(h.setTheme).toHaveBeenLastCalledWith('dark');
    expect(br.posted).toContainEqual(['web_app_set_header_color', { color: '#070d18' }]);
  });

  it('shows the back button and asks before closing only when the app needs it', () => {
    const h = host();
    const br = bridge();
    startMiniApp(br.b, { themeParams: {}, startParam: null }, h, document.createElement('html'));
    expect(br.posted.filter(([m]) => m === 'web_app_setup_back_button')).toEqual([]);
    h.set({ back: true });
    h.set({ back: true });
    expect(br.posted.filter(([m]) => m === 'web_app_setup_back_button')).toEqual([['web_app_setup_back_button', { is_visible: true }]]);
    br.send({ type: 'back_button_pressed', data: {} });
    expect(h.goBack).toHaveBeenCalledOnce();
    h.set({ unsaved: true });
    expect(br.posted).toContainEqual(['web_app_setup_closing_behavior', { need_confirmation: true }]);
  });

  it('puts the height and the safe areas into CSS variables, numbers only', () => {
    const br = bridge();
    const root = document.createElement('html');
    startMiniApp(br.b, { themeParams: {}, startParam: null }, host(), root);
    br.send({ type: 'viewport_changed', data: { height: 612.4, is_expanded: true } });
    br.send({ type: 'safe_area_changed', data: { top: 44, bottom: 'x', left: 0, right: -5 } });
    expect(root.style.getPropertyValue('--tg-viewport-height')).toBe('612px');
    expect(root.style.getPropertyValue('--tg-safe-top')).toBe('44px');
    expect(root.style.getPropertyValue('--tg-safe-bottom')).toBe('');
    expect(root.style.getPropertyValue('--tg-safe-right')).toBe('');
  });
});

describe('whether the page runs in Telegram', () => {
  it('trusts the proxy of the apps and the frame of Telegram Web, not a fragment', async () => {
    const { inTelegram, telegramUserOf } = await import('../src/telegram.js');
    const top = { parent: null as unknown };
    top.parent = top;
    expect(inTelegram(top, '')).toBe(false);
    expect(inTelegram({ ...top, TelegramWebviewProxy: {} }, '')).toBe(true);
    expect(inTelegram({ parent: {}, location: { ancestorOrigins: { length: 1, 0: 'https://web.telegram.org' } } }, '')).toBe(true);
    expect(inTelegram({ parent: {}, location: { ancestorOrigins: { length: 1, 0: 'https://evil.example' } } }, 'https://web.telegram.org/k/')).toBe(false);
    expect(inTelegram({ parent: {} }, 'https://web.telegram.org/a/')).toBe(true);
    expect(inTelegram({ parent: {} }, 'https://web.telegram.org.evil.example/')).toBe(false);
    expect(telegramUserOf('user=' + encodeURIComponent('{"id":42,"first_name":"A"}') + '&hash=x')).toBe('42');
    expect(telegramUserOf('user=%7Bbroken')).toBeNull();
    expect(telegramUserOf(null)).toBeNull();
  });
});

describe('the launch of a tab of the Mini App', () => {
  it('remembers the launch for a reload, and gives none to a tab Telegram never opened', async () => {
    const { tabLaunch } = await import('../src/telegram.js');
    const map = new Map<string, string>();
    const store = { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v) };
    expect(tabLaunch(null, store)).toBeNull();
    expect(tabLaunch({ themeParams: { bg_color: '#ffffff' }, startParam: 'chat_ws_c1' }, store)?.startParam).toBe('chat_ws_c1');
    // after a reload: the theme stays, the chat of the link does not open again
    expect(tabLaunch(null, store)).toEqual({ themeParams: { bg_color: '#ffffff' }, startParam: null });
    map.set('mercurius.telegram', '{broken');
    expect(tabLaunch(null, store)).toBeNull();
    expect(tabLaunch(null, null)).toBeNull();
  });
});
