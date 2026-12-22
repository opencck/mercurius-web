// Notifications of the browser and the number of unread messages, for a person who looks at another window. The
// permission is asked only by a press of the person; nothing is pushed from a server: a closed app tells nothing.
// spec: brief/client-app.md#уведомления-и-отметки (main repository)
import type { Notice } from '@opencck/mercurius-ui/app';

export type Permission = 'default' | 'granted' | 'denied' | 'none';

/** What the browser says of notifications; none — it has none (an iPhone outside an installed app, an insecure page). */
export const permissionOf = (scope: { Notification?: { permission: string } }): Permission => {
  const p = scope.Notification?.permission;
  return p === 'default' || p === 'granted' || p === 'denied' ? p : 'none';
};

const FOCUS_LOCK = 'mercurius-focus';
type Locks = {
  request(name: string, options: { mode: 'shared' }, fn: () => Promise<void>): Promise<unknown>;
  query(): Promise<{ held?: { name?: string }[] }>;
};
type Page = { hasFocus(): boolean; addEventListener(type: 'focus' | 'blur', fn: () => void): void; removeEventListener(type: 'focus' | 'blur', fn: () => void): void };

/**
 * Whether the person looks at any window of the app of this browser. A window holds a shared lock while it has the
 * focus; the browser lets the lock go with the window, so a window that crashed is not taken for a watched one.
 */
export function watchFocus(page: Page, locks: Locks | null, focused: () => void): { looks: () => boolean; anywhere: () => Promise<boolean>; stop: () => void } {
  let release: (() => void) | null = null;
  const hold = (): void => {
    if (locks === null || release !== null) {
      return;
    }
    const until = new Promise<void>((resolve) => { release = resolve; });
    void locks.request(FOCUS_LOCK, { mode: 'shared' }, () => until).catch(() => undefined);
  };
  const drop = (): void => {
    release?.();
    release = null;
  };
  const onFocus = (): void => {
    hold();
    focused();
  };
  page.addEventListener('focus', onFocus);
  page.addEventListener('blur', drop);
  if (page.hasFocus()) {
    hold();
  }
  return {
    looks: () => page.hasFocus(),
    anywhere: async () => page.hasFocus() || (locks !== null && await locks.query().then(q => (q.held ?? []).some(l => l.name === FOCUS_LOCK)).catch(() => false)),
    stop() {
      drop();
      page.removeEventListener('focus', onFocus);
      page.removeEventListener('blur', drop);
    },
  };
}

type Shown = { onclick: ((this: never, e: never) => unknown) | null; close(): void };
export type Shower = {
  create(title: string, options: NotificationOptions): Shown;
  /** a phone shows a notification only through the worker of the app; its click comes back as a message */
  worker(): Promise<{ showNotification(title: string, options: NotificationOptions): Promise<void> } | null>;
};

/** Shows a notice; a press opens its chat. A newer one of the same chat takes the place of the older. */
export async function showNotice(n: Notice, by: Shower, open: (chat: string) => void): Promise<void> {
  const options: NotificationOptions = { body: n.body, tag: n.chat, icon: '/icons/icon-192.png', data: { chat: n.chat } };
  try {
    const shown = by.create(n.title, options);
    shown.onclick = () => {
      shown.close();
      open(n.chat);
    };
  } catch {
    const worker = await by.worker().catch(() => null);
    await worker?.showNotification(n.title, options).catch(() => undefined);
  }
}

/** The chat a message of the worker names: a pressed notification; null — another message. */
export function pressedChat(data: unknown): string | null {
  const o = typeof data === 'object' && data !== null ? data as Record<string, unknown> : {};
  return o.type === 'open-chat' && typeof o.chat === 'string' && o.chat.length <= 255 ? o.chat : null;
}

/** The number on the icon of the installed app; a browser without it shows none. */
export function badge(nav: { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> }, unread: number): void {
  void (unread > 0 ? nav.setAppBadge?.(unread) : nav.clearAppBadge?.())?.catch(() => undefined);
}
