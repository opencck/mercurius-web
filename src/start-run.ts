// The run a link named: the start parameter `run_<run>[_<step>]` of the Mini App, or `?run=<run>[&step=<step>]` of the
// address; or the tab of the browser: `tab_<context>_<tab>` and `?tab=<tab>&ctx=<context>`. Numbers only; whose it is the
// agent says when it is opened, so a forged one opens nothing foreign.
// spec: brief/channels.md#сводка-хода (main repository)
// spec: brief/internet.md#ссылка-на-вкладку (main repository)
import { tabOfParameter, type StartRun, type StartTab } from '@opencck/mercurius-ui';

const KEY = 'mercurius.start-run';
const NUMBER = /^[1-9][0-9]{0,14}$/;
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function runOf(run: string | null | undefined, step: string | null | undefined): StartRun | null {
  return run != null && NUMBER.test(run) ? { run: Number(run), step: step != null && NUMBER.test(step) ? Number(step) : null } : null;
}

/** The run or the tab the launch of the Mini App names. */
export function startRunOf(initData: string | null): StartRun | StartTab | null {
  const given = initData === null ? '' : new URLSearchParams(initData).get('start_param') ?? '';
  if (given.startsWith('tab_')) {
    return tabOfParameter(given.slice(4));
  }
  const m = /^run_([0-9]+)(?:_([0-9]+))?$/.exec(given);
  return m === null ? null : runOf(m[1], m[2]);
}

/** The run or the tab the address names; kept in the tab, for signing in through Telegram leaves the page and comes back. */
export function addressRun(search: string, store: Store | null): StartRun | StartTab | null {
  const p = new URLSearchParams(search);
  const tab = tabOfParameter(`${p.get('ctx') ?? ''}_${p.get('tab') ?? ''}`);
  if (tab !== null) {
    store?.setItem(KEY, `tab_${tab.place}_${tab.tab}`);
    return tab;
  }
  const named = runOf(p.get('run'), p.get('step'));
  if (named !== null) {
    store?.setItem(KEY, `${String(named.run)}_${named.step === null ? '' : String(named.step)}`);
    return named;
  }
  const before = store?.getItem(KEY);
  if (before?.startsWith('tab_') === true) {
    return tabOfParameter(before.slice(4));
  }
  const kept = before?.split('_');
  return kept == null ? null : runOf(kept[0], kept[1]);
}

/** It was opened: a reload of the tab does not open it again. */
export function forgetRun(store: Store | null): void {
  store?.removeItem(KEY);
}
