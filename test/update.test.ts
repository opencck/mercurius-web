import { describe, expect, it, vi } from 'vitest';
import { watchUpdates } from '../src/update.js';
import { serviceWorker, shellFiles, stamp, FILES_MARK, VERSION_MARK } from '../build/sw.js';

function worker(state = 'installing') {
  const listeners: (() => void)[] = [];
  return {
    state,
    postMessage: vi.fn(),
    addEventListener: (_: 'statechange', fn: () => void) => listeners.push(fn),
    become(next: string) {
      this.state = next;
      listeners.forEach(fn => fn());
    },
  };
}

function container(controller: unknown, waiting: ReturnType<typeof worker> | null = null, active: unknown = {}) {
  const found: (() => void)[] = [];
  const changed: (() => void)[] = [];
  const reg = {
    active,
    waiting,
    installing: null as ReturnType<typeof worker> | null,
    update: vi.fn(() => Promise.resolve()),
    addEventListener: (_: 'updatefound', fn: () => void) => found.push(fn),
  };
  return {
    reg,
    c: {
      controller,
      register: vi.fn(() => Promise.resolve(reg)),
      addEventListener: (_: 'controllerchange', fn: () => void) => changed.push(fn),
    },
    found: (w: ReturnType<typeof worker>) => {
      reg.installing = w;
      found.forEach(fn => fn());
    },
    changed: () => changed.forEach(fn => fn()),
  };
}

describe('a new version of the web app', () => {
  it('offers a version that waits, takes it over only when asked, then reloads', async () => {
    const w = worker('installed');
    const k = container({}, w);
    const offers: (() => void)[] = [];
    const reload = vi.fn();
    await watchUpdates(k.c, take => offers.push(take), reload, () => undefined);
    expect(offers).toHaveLength(1);
    k.changed();
    expect(reload).not.toHaveBeenCalled();
    offers[0]!();
    expect(w.postMessage).toHaveBeenCalledWith('take-over');
    k.changed();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('offers a version found later, and never the first install', async () => {
    const k = container({});
    const offers: (() => void)[] = [];
    let check: () => void = () => undefined;
    await watchUpdates(k.c, take => offers.push(take), () => undefined, fn => {
      check = fn;
    });
    const w = worker();
    k.found(w);
    expect(offers).toHaveLength(0);
    w.become('installed');
    expect(offers).toHaveLength(1);
    check();
    expect(k.reg.update).toHaveBeenCalledOnce();

    const first = container(null, null, null);
    const none: (() => void)[] = [];
    await watchUpdates(first.c, take => none.push(take), () => undefined, () => undefined);
    const w1 = worker();
    first.found(w1);
    w1.become('installed');
    expect(none).toEqual([]);
  });

  it('offers a reload in a tab where another tab took the new version over', async () => {
    const k = container({});
    const offers: (() => void)[] = [];
    const reload = vi.fn();
    await watchUpdates(k.c, take => offers.push(take), reload, () => undefined);
    k.changed();
    expect(offers).toHaveLength(1);
    offers[0]!();
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('the service worker of a build', () => {
  it('lists the hashed files without the older font format and stamps a version of them', () => {
    const files = shellFiles(['assets/index-a.js', 'assets/f.woff', 'assets/f.woff2', 'sw.js', 'index.html']);
    expect(files).toEqual(['/assets/f.woff2', '/assets/index-a.js']);
    const source = `const VERSION = ${VERSION_MARK};\nconst FILES = ${FILES_MARK};`;
    const out = stamp(source, files);
    expect(out).toMatch(/^const VERSION = "[0-9a-f]{12}";\nconst FILES = \["\/assets\/f.woff2","\/assets\/index-a.js"\];$/);
    expect(stamp(source, ['/assets/other.js'])).not.toBe(out);
    expect(() => stamp('nothing', files)).toThrow();
  });

  it('has the marks in public/sw.js', async () => {
    const { readFileSync } = await import('node:fs');
    const path = await import('node:path');
    const source = readFileSync(path.join(import.meta.dirname, '..', 'public', 'sw.js'), 'utf8');
    expect(source).toContain(VERSION_MARK);
    expect(source).toContain(FILES_MARK);
    expect(serviceWorker().name).toBe('mercurius-service-worker');
  });
});
