// A new version of the web app: its service worker installs next to the running one and waits; the page offers to
// reload, and only after the person agreed does the new worker take over and the page reload — never mid-sentence.
// spec: brief/client-app.md#работа-без-сети (main repository)

/** how often the page asks whether there is a new version, besides each start */
export const CHECK_EVERY = 60 * 60 * 1000;

type Worker = { state: string; postMessage(message: unknown): void; addEventListener(type: 'statechange', fn: () => void): void };
type Registration = {
  waiting: Worker | null;
  installing: Worker | null;
  update(): Promise<unknown>;
  addEventListener(type: 'updatefound', fn: () => void): void;
};
type Container = {
  controller: unknown;
  register(url: string): Promise<Registration>;
  addEventListener(type: 'controllerchange', fn: () => void): void;
};

/**
 * Registers the worker and calls `offer` with a way to take the new version when one waits. A first install (no
 * worker controlled the page) is no update. `reload` runs once the new worker took over at the person's request.
 */
export async function watchUpdates(container: Container, offer: (take: () => void) => void, reload: () => void, every: (fn: () => void) => void = (fn) => void setInterval(fn, CHECK_EVERY)): Promise<void> {
  let asked = false;
  const had = container.controller !== null;
  const reg = await container.register('/sw.js');
  const ready = (worker: Worker): void => {
    if (!had) {
      return;
    }
    offer(() => {
      asked = true;
      worker.postMessage('take-over');
    });
  };
  container.addEventListener('controllerchange', () => {
    if (asked) {
      reload();
    }
  });
  if (reg.waiting !== null) {
    ready(reg.waiting);
  }
  reg.addEventListener('updatefound', () => {
    const worker = reg.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed') {
        ready(worker);
      }
    });
  });
  every(() => void reg.update().catch(() => undefined));
}
