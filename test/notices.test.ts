// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { badge, permissionOf, pressedChat, showNotice, watchFocus } from '../src/notices.js';

const notice = { kind: 'answer' as const, title: 'Site', body: 'Done', chat: 'ws:c1' };

function page(focus: boolean) {
  const on: Record<string, (() => void)[]> = {};
  const p = {
    focus,
    hasFocus: () => p.focus,
    addEventListener: (type: string, fn: () => void) => { (on[type] ??= []).push(fn); },
    removeEventListener: (type: string, fn: () => void) => { on[type] = (on[type] ?? []).filter(f => f !== fn); },
    set(v: boolean) {
      p.focus = v;
      (on[v ? 'focus' : 'blur'] ?? []).forEach(fn => fn());
    },
  };
  return p;
}

function lockManager() {
  const held: { name: string }[] = [];
  return {
    async request(name: string, _o: object, fn: () => Promise<void>) {
      const lock = { name };
      held.push(lock);
      await fn();
      held.splice(held.indexOf(lock), 1);
    },
    query: () => Promise.resolve({ held: [...held] }),
  };
}

// spec: brief/client-app.md#уведомления-и-отметки (main repository)
describe('notifications of the browser', () => {
  it('knows that another window of the app is looked at', async () => {
    const locks = lockManager();
    const [first, second] = [page(false), page(true)];
    let seen = 0;
    const a = watchFocus(first, locks, () => { seen++; });
    const b = watchFocus(second, locks, () => undefined);
    expect(a.looks()).toBe(false);
    expect(await a.anywhere()).toBe(true);
    second.set(false);
    await Promise.resolve();
    expect(await a.anywhere()).toBe(false);
    first.set(true);
    expect([seen, a.looks(), await b.anywhere()]).toEqual([1, true, true]);
    a.stop();
    await Promise.resolve();
    expect(await b.anywhere()).toBe(false);
    expect(await watchFocus(page(false), null, () => undefined).anywhere()).toBe(false);
  });

  it('opens the chat of a pressed notice, and shows through the worker where a page may not', async () => {
    const opened: string[] = [];
    const shown = { onclick: null as (() => void) | null, close: () => undefined };
    await showNotice(notice, { create: () => shown, worker: () => Promise.resolve(null) }, c => opened.push(c));
    shown.onclick?.();
    expect(opened).toEqual(['ws:c1']);
    const byWorker: unknown[] = [];
    await showNotice(notice, {
      create: () => { throw new TypeError('Illegal constructor'); },
      worker: () => Promise.resolve({ showNotification: (title, o) => { byWorker.push([title, o.body, o.tag, o.data]); return Promise.resolve(); } }),
    }, () => undefined);
    expect(byWorker).toEqual([['Site', 'Done', 'ws:c1', { chat: 'ws:c1' }]]);
  });

  it('takes only a chat from a message of the worker', () => {
    expect(pressedChat({ type: 'open-chat', chat: 'ws:c1' })).toBe('ws:c1');
    expect([pressedChat({ type: 'open-chat', chat: 5 }), pressedChat({ chat: 'ws:c1' }), pressedChat('x'), pressedChat(null), pressedChat({ type: 'open-chat', chat: 'x'.repeat(256) })]).toEqual([null, null, null, null, null]);
  });

  it('reads the permission and puts the number on the icon where there is one', () => {
    expect([permissionOf({}), permissionOf({ Notification: { permission: 'denied' } })]).toEqual(['none', 'denied']);
    const set: (number | null)[] = [];
    const nav = { setAppBadge: (n: number) => { set.push(n); return Promise.resolve(); }, clearAppBadge: () => { set.push(null); return Promise.resolve(); } };
    badge(nav, 3);
    badge(nav, 0);
    badge({}, 3);
    expect(set).toEqual([3, null]);
  });
});
