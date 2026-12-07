import { describe, expect, it } from 'vitest';
import { fakeTimers } from './fake-timers.test-support';
import { TIMED_OUT, withinDeadline } from './within-deadline';

const DEADLINE_MS = 2_000;

describe('withinDeadline', () => {
  // Breaks if a value or a rejection in time leaves the deadline's timer armed, the deadline resolves to anything but
  // `TIMED_OUT` or waits on another delay, or a rejection in time hangs or resolves.
  it.each<{
    given: string;
    work: () => Promise<string>;
    deadlinePasses: boolean;
    settled: { value: string | typeof TIMED_OUT } | { error: string };
  }>([
    {
      given: 'a value before the deadline',
      work: () => Promise.resolve('facts'),
      deadlinePasses: false,
      settled: { value: 'facts' },
    },
    {
      given: 'the deadline first',
      work: () => new Promise<string>(() => {}),
      deadlinePasses: true,
      settled: { value: TIMED_OUT },
    },
    {
      given: 'a rejection before the deadline',
      work: () => Promise.reject(new Error('git missing')),
      deadlinePasses: false,
      settled: { error: 'git missing' },
    },
  ])('withinDeadline ($given)', async ({ work, deadlinePasses, settled }) => {
    const { timers, armed, runAfter } = fakeTimers();

    const outcome = withinDeadline(work(), timers, DEADLINE_MS).then(
      (value) => ({ value }),
      (error: Error) => ({ error: error.message }),
    );
    if (deadlinePasses) {
      runAfter(DEADLINE_MS);
    }

    expect({ settled: await outcome, armed: armed.size }).toEqual({
      settled,
      armed: 0,
    });
  });
});
