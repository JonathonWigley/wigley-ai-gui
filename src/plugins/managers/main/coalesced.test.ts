import { describe, expect, it } from 'vitest';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { createCoalesced } from './coalesced';

const QUIET = 2_000;
const MAX = 10_000;

function coalescedOver() {
  const clock = fakeTimers();
  let runs = 0;
  const coalesced = createCoalesced({
    run: () => {
      runs += 1;
    },
    timers: clock.timers,
    quietMs: QUIET,
    maxWaitMs: MAX,
  });
  return { coalesced, clock, runs: () => runs };
}

describe('createCoalesced', () => {
  // Breaks if each request of a burst runs the check: the 2026-12-19 flood sent every manager one message per re-read.
  it('request_Burst_RunsOnceAfterQuiet', () => {
    const { coalesced, clock, runs } = coalescedOver();

    for (let i = 0; i < 25; i += 1) {
      coalesced.request();
    }
    expect(runs()).toBe(0);
    clock.runAfter(QUIET);

    expect(runs()).toBe(1);
    expect(clock.armed.size).toBe(0);
  });

  // Breaks if a stream that never goes quiet holds the check back for good.
  it('request_NeverQuiet_RunsAtMaxWait', () => {
    const { coalesced, clock, runs } = coalescedOver();

    coalesced.request();
    coalesced.request();
    clock.runAfter(MAX);

    expect(runs()).toBe(1);
    expect(clock.armed.size).toBe(0);
  });

  // Breaks if a request after a run is lost, or a disposed run still fires.
  it('request_AfterRunAndDispose', () => {
    const { coalesced, clock, runs } = coalescedOver();

    coalesced.request();
    clock.runAfter(QUIET);
    coalesced.request();
    clock.runAfter(QUIET);
    coalesced.request();
    coalesced.dispose();
    clock.fireAll();

    expect(runs()).toBe(2);
  });
});
