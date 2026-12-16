// The page inside Telegram as a Mini App, without the script of telegram.org: it talks to the Telegram client
// directly — methods go through TelegramWebviewProxy (the desktop and phone apps) or to the parent frame of Telegram
// Web, events come through receiveEvent or as messages from that frame only. The theme follows Telegram, the back
// button of Telegram takes the app's step back, the height of the window and the safe areas become CSS variables, and
// closing asks first while something typed would be lost.
// spec: brief/connections.md#веб-приложение (main repository)
// ref: docs/notes/telegram-mini-apps.md (main repository, fetched 2026-12-10) — methods and events without the script
import type { Theme } from '@opencck/mercurius-ui';

/** the only origin of a frame of Telegram Web that may talk to this page */
export const TELEGRAM_WEB = 'https://web.telegram.org';
/** our background in each theme: Telegram paints its header and the bottom of the window with it */
const BACKGROUND: Record<Theme, string> = { dark: '#070d18', black: '#000000', light: '#f6f9fc' };
const COLOR = /^#[0-9a-fA-F]{6}$/;

export type MiniAppEvent = { type: string; data: Record<string, unknown> };

type Proxy = { postEvent(type: string, data: string): void };
type Win = {
  parent: unknown;
  TelegramWebviewProxy?: Proxy;
  Telegram?: { WebView?: { receiveEvent?: (type: string, data: unknown) => void } };
  TelegramGameProxy?: { receiveEvent?: (type: string, data: unknown) => void };
  addEventListener(type: 'message', fn: (e: MessageEvent) => void): void;
  removeEventListener(type: 'message', fn: (e: MessageEvent) => void): void;
};

export interface MiniAppBridge {
  post(method: string, data?: Record<string, unknown>): void;
  /** Follows the events of Telegram; the result stops following. */
  listen(handler: (event: MiniAppEvent) => void): () => void;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** An event as Telegram gives it: a name and an object, or a JSON string of an object; anything else is dropped. */
function eventOf(type: unknown, data: unknown): MiniAppEvent | null {
  if (typeof type !== 'string' || !/^[a-z_]{1,64}$/.test(type)) {
    return null;
  }
  let d: unknown = data ?? {};
  if (typeof d === 'string') {
    try {
      d = JSON.parse(d);
    } catch {
      return null;
    }
  }
  return isObject(d) ? { type, data: d } : null;
}

/** The bridge to the Telegram client this page runs in. */
export function miniAppBridge(win: Win = window): MiniAppBridge {
  const framed = win.parent !== win;
  return {
    post(method, data = {}) {
      try {
        if (win.TelegramWebviewProxy !== undefined) {
          win.TelegramWebviewProxy.postEvent(method, JSON.stringify(data));
        } else if (framed) {
          (win.parent as Window).postMessage(JSON.stringify({ eventType: method, eventData: data }), TELEGRAM_WEB);
        }
      } catch {
        // an old client without the method: nothing to do
      }
    },
    listen(handler) {
      const receive = (type: unknown, data: unknown): void => {
        const e = eventOf(type, data);
        if (e !== null) {
          handler(e);
        }
      };
      win.Telegram ??= {};
      win.Telegram.WebView ??= {};
      win.Telegram.WebView.receiveEvent = receive;
      win.TelegramGameProxy ??= {};
      win.TelegramGameProxy.receiveEvent = receive;
      // in Telegram Web: only the frame of Telegram, and only the window that holds this page
      const onMessage = (m: MessageEvent): void => {
        if (m.origin !== TELEGRAM_WEB || m.source !== win.parent || typeof m.data !== 'string') {
          return;
        }
        try {
          const v: unknown = JSON.parse(m.data);
          if (isObject(v)) {
            receive(v.eventType, v.eventData);
          }
        } catch {
          // not a message of Telegram
        }
      };
      win.addEventListener('message', onMessage);
      return () => {
        win.removeEventListener('message', onMessage);
        if (win.Telegram?.WebView?.receiveEvent === receive) {
          delete win.Telegram.WebView.receiveEvent;
        }
        if (win.TelegramGameProxy?.receiveEvent === receive) {
          delete win.TelegramGameProxy.receiveEvent;
        }
      };
    },
  };
}

/** the launch of this tab, remembered for a reload (the fragment with initData is wiped at once) */
const LAUNCH_KEY = 'mercurius.telegram';

/**
 * The launch of the Mini App in this tab: the one of the address, remembered for this tab; without one — the one
 * remembered before a reload (an update of the app reloads the page, and the fragment is gone by then); null — this
 * tab was never opened by Telegram. Only inside Telegram (`inTelegram`) is either used.
 */
export function tabLaunch(fresh: Launch | null, store: { getItem(k: string): string | null; setItem(k: string, v: string): void } | null): Launch | null {
  try {
    if (fresh !== null) {
      store?.setItem(LAUNCH_KEY, JSON.stringify(fresh.themeParams));
      return fresh;
    }
    const kept = store?.getItem(LAUNCH_KEY) ?? null;
    return kept === null ? null : { themeParams: colorsOf(JSON.parse(kept)), startParam: null };
  } catch {
    return fresh;
  }
}

/** The parameters of the launch in the fragment of the address; read before the fragment is wiped. */
export type Launch = { themeParams: Record<string, string>; startParam: string | null };

/** Reads the theme and the start parameter of the launch (`tgWebAppThemeParams`, `tgWebAppStartParam`). */
export function launchOf(location: { hash: string; search: string }): Launch {
  const hash = new URLSearchParams(location.hash.startsWith('#') ? location.hash.slice(1) : '');
  let themeParams: Record<string, string>;
  try {
    themeParams = colorsOf(JSON.parse(hash.get('tgWebAppThemeParams') ?? '{}'));
  } catch {
    themeParams = {};
  }
  const start = hash.get('tgWebAppStartParam') ?? new URLSearchParams(location.search).get('tgWebAppStartParam');
  return { themeParams, startParam: start !== null && /^[A-Za-z0-9_-]{1,512}$/.test(start) ? start : null };
}

/** The colors of a theme of Telegram: only `#RRGGBB` values of known-looking names. */
export function colorsOf(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (isObject(v)) {
    for (const [k, c] of Object.entries(v)) {
      if (/^[a-z_]{1,40}$/.test(k) && typeof c === 'string' && COLOR.test(c)) {
        out[k] = c;
      }
    }
  }
  return out;
}

/** Dark or light by the background of Telegram's theme; null — the theme says nothing. */
export function themeOf(colors: Record<string, string>): Theme | null {
  const bg = colors.bg_color ?? colors.secondary_bg_color;
  if (bg === undefined) {
    return null;
  }
  const [r, g, b] = [1, 3, 5].map(i => parseInt(bg.slice(i, i + 2), 16) / 255) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5 ? 'dark' : 'light';
}

/**
 * Whether the page runs inside a Telegram client: the apps put their proxy into the page, Telegram Web holds it in its
 * frame. A fragment with tgWebAppData alone proves nothing — any link can carry one — so the Mini App (its theme, its
 * button, a chat from the link, a check of the account) starts only here.
 */
export function inTelegram(win: { parent: unknown; TelegramWebviewProxy?: unknown; location?: { ancestorOrigins?: { length: number; [i: number]: string } } }, referrer: string): boolean {
  if (win.TelegramWebviewProxy !== undefined) {
    return true;
  }
  if (win.parent === win) {
    return false;
  }
  const ancestors = win.location?.ancestorOrigins;
  return ancestors !== undefined && ancestors.length > 0 ? ancestors[0] === TELEGRAM_WEB : referrer.startsWith(TELEGRAM_WEB + '/');
}

/** The Telegram account of a launch (`user.id` of initData); null — none. The server checks the signature when it signs in. */
export function telegramUserOf(initData: string | null): string | null {
  const user = initData === null ? null : new URLSearchParams(initData).get('user');
  if (user === null) {
    return null;
  }
  try {
    const v: unknown = JSON.parse(user);
    const id = isObject(v) ? v.id : null;
    return typeof id === 'number' && Number.isSafeInteger(id) ? String(id) : null;
  } catch {
    return null;
  }
}

/**
 * The chat a launch opens: the start parameter `chat_<address>` of the initData, only inside Telegram (which wrote it;
 * the page does not check the signature — the agent does, at sign-in) and only in the form of an address of a chat of
 * the app; the chat opens only if it is in the member's list, so a forged one opens nothing foreign.
 */
export function startChatOf(initData: string | null): string | null {
  if (initData === null) {
    return null;
  }
  const start = new URLSearchParams(initData).get('start_param');
  const m = start === null ? null : /^chat_(ws_[pc][0-9]{1,18})$/.exec(start);
  return m === null ? null : m[1]!.replace('_', ':');
}

/** What the app gives the Mini App to follow (the step back and the unsaved input — the shared library's guards). */
export interface MiniAppHost {
  setTheme(theme: Theme): void;
  /** the theme the app has now, for the colors of Telegram's header */
  theme(): Theme;
  canGoBack(): boolean;
  goBack(): void;
  hasUnsaved(): boolean;
  /** Calls fn when any of the three changes; the result stops. */
  watch(fn: () => void): () => void;
}

/**
 * Starts the Mini App: ready and expanded, the theme of Telegram (at launch and when it changes), the back button
 * and the confirm before closing as the app needs them, the height and the safe areas as CSS variables on `root`.
 */
export function startMiniApp(bridge: MiniAppBridge, launch: Launch, host: MiniAppHost, root: HTMLElement): () => void {
  const style = (name: string, px: unknown): void => {
    if (typeof px === 'number' && Number.isFinite(px) && px >= 0 && px < 100_000) {
      root.style.setProperty(name, `${Math.round(px)}px`);
    }
  };
  let painted: Theme | null = null;
  const paint = (): void => {
    painted = host.theme();
    const color = BACKGROUND[painted];
    bridge.post('web_app_set_header_color', { color });
    bridge.post('web_app_set_background_color', { color });
    bridge.post('web_app_set_bottom_bar_color', { color });
  };
  const follow = (colors: Record<string, string>): void => {
    const theme = themeOf(colors);
    // Telegram knows dark and light: the black theme of the app is a dark one and stays
    if (theme !== null && !(theme === 'dark' && host.theme() === 'black')) {
      host.setTheme(theme);
    }
    paint();
  };
  let back = false;
  let confirm = false;
  const sync = (): void => {
    // the person chose the other theme in the app: the header of Telegram follows
    if (host.theme() !== painted) {
      paint();
    }
    if (host.canGoBack() !== back) {
      back = !back;
      bridge.post('web_app_setup_back_button', { is_visible: back });
    }
    if (host.hasUnsaved() !== confirm) {
      confirm = !confirm;
      bridge.post('web_app_setup_closing_behavior', { need_confirmation: confirm });
    }
  };

  root.classList.add('tg-mini-app');
  const stopListening = bridge.listen((e) => {
    switch (e.type) {
      case 'theme_changed':
        follow(colorsOf(e.data.theme_params));
        break;
      case 'viewport_changed':
        style('--tg-viewport-height', e.data.height);
        break;
      case 'safe_area_changed':
      case 'content_safe_area_changed': {
        const prefix = e.type === 'safe_area_changed' ? '--tg-safe' : '--tg-content-safe';
        for (const side of ['top', 'bottom', 'left', 'right']) {
          style(`${prefix}-${side}`, e.data[side]);
        }
        break;
      }
      case 'back_button_pressed':
        host.goBack();
        break;
    }
  });
  bridge.post('iframe_ready', { reload_supported: false });
  bridge.post('web_app_ready');
  bridge.post('web_app_expand');
  follow(launch.themeParams);
  bridge.post('web_app_request_theme');
  bridge.post('web_app_request_viewport');
  bridge.post('web_app_request_safe_area');
  bridge.post('web_app_request_content_safe_area');
  sync();
  const stopWatching = host.watch(sync);
  return () => {
    stopListening();
    stopWatching();
  };
}
