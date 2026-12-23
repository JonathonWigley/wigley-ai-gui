import { describe, expect, it } from 'vitest';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import type { PendingKeys } from '../../../contracts/keymap';
import { startWhichKey } from './which-key-controller';

const DELAY_MS = 200;
const TIMEOUT_MS = 1000;

function setup(
  timeoutMs: number | null = null,
  delayMs: () => number = () => DELAY_MS,
) {
  const clock = fakeTimers();
  const calls: string[] = [];
  const logs: string[] = [];
  let report: (pending: PendingKeys | null) => void = () => undefined;
  let reportKeymap: () => void = () => undefined;
  let name: string | null = null;
  startWhichKey({
    onPending: (listener) => {
      report = listener;
    },
    onKeymapChanged: (listener) => {
      reportKeymap = listener;
    },
    holdPending: () => calls.push('hold'),
    cancelPending: () => {
      calls.push('cancel');
      report(null);
    },
    model: (pending) => ({ title: pending.keys.join(' '), name, entries: [] }),
    view: {
      show: (model) =>
        calls.push(
          `show ${model.title}${model.name === null ? '' : ` ${model.name}`}`,
        ),
      hide: () => calls.push('hide'),
    },
    timers: clock.timers,
    delayMs,
    timeoutMs: () => timeoutMs,
    log: (message) => logs.push(message),
  });
  const pend = (...keys: string[]) =>
    report({ where: 'page', keys, scope: 's' });
  const changeKeymap = (changed: string) => {
    name = changed;
    reportKeymap();
  };
  return { ...clock, calls, logs, pend, changeKeymap, end: () => report(null) };
}

describe('startWhichKey', () => {
  it('startWhichKey_OpensAfterDelay_AndHolds', () => {
    const run = setup();

    run.pend('Space');
    expect(run.calls).toEqual([]);
    run.runAfter(DELAY_MS);

    expect(run.calls).toEqual(['hold', 'show Space']);
    expect(run.logs).toEqual(['which-key shows Space']);
  });

  it('startWhichKey_OpenAndDeeperPrefix_RedrawsAtOnce', () => {
    const run = setup();
    run.pend('Space');
    run.runAfter(DELAY_MS);

    run.pend('Space', 'a');

    expect(run.calls).toEqual(['hold', 'show Space', 'show Space a']);
    expect(run.logs).toContain('which-key shows Space a');
  });

  it('startWhichKey_KeymapChanged_ShowsTheNewKeysBeforeAndAfterOpening', () => {
    const run = setup();
    run.changeKeymap('idle');
    run.pend('Space');
    run.changeKeymap('waiting');
    run.runAfter(DELAY_MS);
    run.changeKeymap('open');

    expect(run.calls).toEqual([
      'hold',
      'show Space waiting',
      'show Space open',
    ]);
  });

  it('startWhichKey_NullReport_HidesAndLogsClosed', () => {
    const run = setup();
    run.pend('Space');
    run.runAfter(DELAY_MS);

    run.end();

    expect(run.calls.at(-1)).toBe('hide');
    expect(run.logs.at(-1)).toBe('which-key closed');
  });

  it('startWhichKey_ClosedBeforeDelay_NeverShowsOrHolds', () => {
    const run = setup();
    run.pend('Space');

    run.end();
    run.runAfter(DELAY_MS);

    expect(run.calls).toEqual([]);
    expect(run.logs).toEqual([]);
    expect(run.armed.size).toBe(0);
  });

  it('startWhichKey_TimeoutSet_CancelsPending', () => {
    const run = setup(TIMEOUT_MS);
    run.pend('Space');
    run.runAfter(DELAY_MS);

    run.runAfter(TIMEOUT_MS);

    expect(run.calls).toEqual(['hold', 'show Space', 'cancel', 'hide']);
    expect(run.logs.at(-1)).toBe('which-key closed');
  });

  it('startWhichKey_TimeoutNull_NeverCancels', () => {
    const run = setup(null);
    run.pend('Space');
    run.runAfter(DELAY_MS);

    expect(run.armed.size).toBe(0);
    expect(run.calls).not.toContain('cancel');
  });

  it('reads the delay when it schedules', () => {
    let delayMs = 200;
    const run = setup(null, () => delayMs);
    run.pend('Space');
    run.runAfter(200);
    run.end();

    delayMs = 50;
    run.pend('Space', 'a');
    run.runAfter(50);

    expect(run.calls).toEqual([
      'hold',
      'show Space',
      'hide',
      'hold',
      'show Space a',
    ]);
  });
});
