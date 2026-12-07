import type { Clock, Timers } from '../../../contracts/ambient';

// The shortest interval between sweeps, for any non-zero `intervalMinutes`.
export const MIN_SWEEP_MINUTES = 1;

const MINUTE_MS = 60_000;

export interface SweepTimerDeps {
  timers: Timers;
  clock: Clock;
  intervalMinutes(): number; // work.intervalMinutes, read at each arming
  sweep(): void; // queues a sweep
}

// The automatic sweeps: every one the app starts without the user's `W`. An interval of 0 means none.
// - `start`, once the runner has started: sweeps at once when the interval is above 0 (the start sweep); at 0 it
//   sweeps nothing. A second `start` does nothing.
// - `sweepEnded` records the end and arms one timer for the interval, replacing any armed one; nothing is armed
//   before the first end. An interval of 0 arms nothing; one above 0 and below `MIN_SWEEP_MINUTES` counts as
//   `MIN_SWEEP_MINUTES`. The timer's fire calls `sweep` and arms nothing.
// - `reschedule`, after an `intervalMinutes` change: does nothing before `start`; clears the timer at 0; before the
//   first end, sweeps at once unless this timer already asked for a sweep (its start sweep, still running); after
//   it, sweeps at once when the last end plus the interval has passed, else arms for the time left.
// - `dispose` clears the timer, and every later call does nothing.
export interface SweepTimer {
  start(): void;
  sweepEnded(): void;
  reschedule(): void;
  dispose(): void;
}

// Sweeps every `intervalMinutes` counted from each sweep's end, so a slow sweep never stacks the next one behind it.
export function createSweepTimer(deps: SweepTimerDeps): SweepTimer {
  let timer: number | null = null;
  let lastEndAt: number | null = null;
  let isStarted = false;
  let hasAsked = false; // this timer has asked for a sweep: its start sweep, or one since
  let isDisposed = false;

  // The interval in ms, null for never.
  const intervalMs = (): number | null => {
    const minutes = deps.intervalMinutes();
    if (minutes <= 0) {
      return null;
    }
    return Math.max(minutes, MIN_SWEEP_MINUTES) * MINUTE_MS;
  };

  const clearTimer = () => {
    if (timer !== null) {
      deps.timers.clear(timer);
      timer = null;
    }
  };

  const sweep = () => {
    hasAsked = true;
    deps.sweep();
  };

  const arm = (ms: number) => {
    clearTimer();
    timer = deps.timers.set(() => {
      timer = null;
      sweep();
    }, ms);
  };

  return {
    start() {
      if (isDisposed || isStarted) {
        return;
      }
      isStarted = true;
      if (intervalMs() !== null) {
        sweep();
      }
    },
    sweepEnded() {
      if (isDisposed) {
        return;
      }
      lastEndAt = deps.clock.now();
      const ms = intervalMs();
      if (ms === null) {
        clearTimer();
        return;
      }
      arm(ms);
    },
    reschedule() {
      if (isDisposed || !isStarted) {
        return;
      }
      const ms = intervalMs();
      if (ms === null) {
        clearTimer();
        return;
      }
      if (lastEndAt === null) {
        if (!hasAsked) {
          sweep();
        }
        return;
      }
      const dueAt = lastEndAt + ms;
      const now = deps.clock.now();
      if (dueAt <= now) {
        clearTimer();
        sweep();
        return;
      }
      arm(dueAt - now);
    },
    dispose() {
      isDisposed = true;
      clearTimer();
    },
  };
}
