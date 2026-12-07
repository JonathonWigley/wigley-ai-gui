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

// Every sweep goes through the timer, the user's `W` included, so it knows when one is in flight. The interval sets
// the automatic ones; 0 means none.
// - `sweep` queues a sweep now and marks one in flight until the next `sweepEnded`.
// - `start`, once the runner has started: sweeps at once when the interval is above 0 (the start sweep); at 0 it
//   sweeps nothing. A second `start` does nothing.
// - `sweepEnded` clears the in-flight mark, records the end and arms one timer for the interval, replacing any armed
//   one; nothing is armed before the first end. An interval of 0 arms nothing; one above 0 and below
//   `MIN_SWEEP_MINUTES` counts as `MIN_SWEEP_MINUTES`. The timer's fire sweeps and arms nothing.
// - `reschedule`, after an `intervalMinutes` change: does nothing before `start`; clears the timer at 0; does nothing
//   more while a sweep is in flight, whose end arms the next; sweeps at once when the interval was 0 before, or no
//   sweep has ended yet, or the last end plus the interval has passed; else arms for the time left.
// - `dispose` clears the timer, and every later call does nothing.
export interface SweepTimer {
  sweep(): void;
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
  let isInFlight = false;
  let wasOn = false; // the interval was above 0 at the last start, end or reschedule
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
    if (isDisposed) {
      return;
    }
    clearTimer();
    isInFlight = true;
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
    sweep,
    start() {
      if (isDisposed || isStarted) {
        return;
      }
      isStarted = true;
      wasOn = intervalMs() !== null;
      if (wasOn) {
        sweep();
      }
    },
    sweepEnded() {
      if (isDisposed) {
        return;
      }
      isInFlight = false;
      lastEndAt = deps.clock.now();
      const ms = intervalMs();
      wasOn = ms !== null;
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
      const isTurnedOn = !wasOn;
      wasOn = ms !== null;
      if (ms === null) {
        clearTimer();
        return;
      }
      if (isInFlight) {
        return;
      }
      if (isTurnedOn || lastEndAt === null) {
        sweep();
        return;
      }
      const dueAt = lastEndAt + ms;
      const now = deps.clock.now();
      if (dueAt <= now) {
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
