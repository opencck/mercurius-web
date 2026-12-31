import { describe, expect, it } from 'vitest';
import { addressRun, forgetRun, startRunOf } from '../src/start-run.js';

function tab() {
  const data = new Map<string, string>();
  return { data, getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v), removeItem: (k: string) => void data.delete(k) };
}

// spec: brief/channels.md#сводка-хода (main repository)
describe('a link to a run', () => {
  it('is read from the launch of the Mini App, numbers only', () => {
    expect(startRunOf('user=%7B%7D&start_param=run_12_3&hash=x')).toEqual({ run: 12, step: 3 });
    expect(startRunOf('start_param=run_12')).toEqual({ run: 12, step: null });
    for (const bad of ['start_param=run_', 'start_param=run_0', 'start_param=run_12_3_4', 'start_param=run_1e3', 'start_param=chat_ws_c1', 'start_param=run_99999999999999999999', '']) {
      expect(startRunOf(bad), bad).toBeNull();
    }
    expect(startRunOf(null)).toBeNull();
  });

  it('is read from the address and waits in the tab for the sign-in, until it was opened', () => {
    const store = tab();
    expect(addressRun('?run=7&step=2', store)).toEqual({ run: 7, step: 2 });
    expect(addressRun('', store), 'back from signing in').toEqual({ run: 7, step: 2 });
    expect(addressRun('?run=8', store)).toEqual({ run: 8, step: null });
    expect(addressRun('', store)).toEqual({ run: 8, step: null });
    forgetRun(store);
    expect(addressRun('', store)).toBeNull();
    expect(addressRun('?run=<b>&step=2', store)).toBeNull();
    expect(addressRun('?run=7&step=x', null)).toEqual({ run: 7, step: null });
  });

  // spec: brief/internet.md#ссылка-на-вкладку (main repository)
  it('names a tab of the browser the same two ways', () => {
    expect(startRunOf('start_param=tab_c12_a1b2c3')).toEqual({ place: 'c12', tab: 'a1b2c3' });
    expect([startRunOf('start_param=tab_x_a1'), startRunOf('start_param=tab_p_')]).toEqual([null, null]);
    const store = tab();
    expect(addressRun('?tab=a1b2c3&ctx=p', store)).toEqual({ place: 'p', tab: 'a1b2c3' });
    expect(addressRun('', store), 'back from signing in').toEqual({ place: 'p', tab: 'a1b2c3' });
    forgetRun(store);
    expect([addressRun('', store), addressRun('?tab=<b>&ctx=p', store)]).toEqual([null, null]);
  });
});
