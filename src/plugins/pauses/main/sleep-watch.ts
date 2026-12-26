import type { Clock, Timers } from '../../../contracts/ambient';
import { errorText } from '../../../shared/error-text';

const TICK_MS = 5_000;
const LONGEST_AWAKE_GAP_MS = 10_000;
// The two clocks behind a reading are read one after the other, so a machine
// that never slept can still show a trace of growth.
const SHORTEST_SLEEP_MS = 1_000;
// A reading that takes longer counts as failed: a tool call's hook waits for
// it, and gives up after 3 s.
const READING_CAP_MS = 1_500;

// Time the machine slept, between two looks.
export interface Slept {
  from: number;
  to: number;
  ms: number;
}

export interface SleepWatchDeps {
  clock: Clock;
  timers: Timers;
  asleepMs(): Promise<number | null>;
  log(message: string): void;
  isAnyAgentRunning(): boolean;
  // Called at the moment a gap is found; what it returns is given the sleep
  // once that is read, and is not called when there was none.
  heldUpNow(): (slept: Slept) => void;
}

export interface SleepWatch {
  // Checks for a gap since the last look. Call it before applying anything
  // that changes who is running or what is paused.
  look(): void;
  // Starts or stops the tick, by whether any agent runs.
  runningChanged(): void;
  // Runs `run` once the sleep of every gap found so far is given: at once
  // when no reading for one is under way.
  afterReadings(run: () => void): void;
  // Runs what waits on a reading, and gives no more sleep.
  stop(): void;
}

export function createSleepWatch(deps: SleepWatchDeps): SleepWatch {
  const { clock, timers, log } = deps;
  let isStopped = false;
  let tick: number | null = null;
  // Null while no agent runs.
  let lastLook: number | null = null;
  let lastReading: number | null = null;
  let readings: Promise<unknown> = Promise.resolve();
  let underWay = 0;
  let waiting: (() => void)[] = [];

  function cappedReading(): Promise<number | null> {
    return new Promise((resolve, reject) => {
      const cap = timers.set(
        () => reject(new Error(`no answer in ${READING_CAP_MS} ms`)),
        READING_CAP_MS,
      );
      deps
        .asleepMs()
        .then(resolve, reject)
        .finally(() => timers.clear(cap));
    });
  }

  async function readAsleep(): Promise<number | null> {
    try {
      return await cappedReading();
    } catch (error) {
      log(`time asleep not read: ${errorText(error)}`);
      return null;
    }
  }

  function runWaiting() {
    const due = waiting;
    waiting = [];
    due.forEach((run) => run());
  }

  function readFirst() {
    readings = readings.then(async () => {
      lastReading = isStopped ? null : await readAsleep();
    });
  }

  // The sleep in a gap: how much the time asleep grew, or all of the gap when
  // it could not be read. Growth past the gap is a later sleep, read already,
  // so it is left for the next gap.
  function readSlept(gap: number): Promise<number> {
    const slept = readings.then(async () => {
      const before = lastReading;
      const reading = isStopped ? null : await readAsleep();
      if (reading === null || before === null) {
        lastReading = reading;
        return gap;
      }
      const ms = Math.min(reading - before, gap);
      lastReading = before + ms;
      return ms;
    });
    readings = slept;
    return slept;
  }

  async function giveSleep(
    from: number,
    to: number,
    give: (slept: Slept) => void,
  ) {
    underWay++;
    const ms = await readSlept(to - from);
    underWay--;
    if (isStopped) {
      return;
    }
    if (ms >= SHORTEST_SLEEP_MS) {
      give({ from, to, ms });
    }
    if (underWay === 0) {
      runWaiting();
    }
  }

  function look() {
    if (lastLook === null) {
      return;
    }
    const from = lastLook;
    const to = clock.now();
    lastLook = to;
    if (to - from > LONGEST_AWAKE_GAP_MS) {
      void giveSleep(from, to, deps.heldUpNow());
    }
  }

  function setTick() {
    tick = timers.set(() => {
      look();
      setTick();
    }, TICK_MS);
  }

  return {
    look,
    runningChanged() {
      const isRunning = deps.isAnyAgentRunning();
      if (isRunning && lastLook === null) {
        lastLook = clock.now();
        readFirst();
        setTick();
      } else if (!isRunning && tick !== null) {
        timers.clear(tick);
        tick = null;
        lastLook = null;
      }
    },
    afterReadings(run) {
      if (underWay === 0) {
        run();
      } else {
        waiting.push(run);
      }
    },
    stop() {
      isStopped = true;
      if (tick !== null) {
        timers.clear(tick);
      }
      lastLook = null;
      runWaiting();
    },
  };
}
