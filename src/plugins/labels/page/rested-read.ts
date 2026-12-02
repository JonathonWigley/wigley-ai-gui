import type { Timers } from '../../../contracts/ambient';

export interface RestedReadDeps<T, R> {
  timers: Timers;
  // How long a target rests before `afterRest` asks for it.
  restMs: number;
  // Names the read `target` asks for: two targets with one key are one read.
  key(target: T): string;
  ask(target: T): Promise<R>;
  // The latest ask's reply or failure; one a later ask or `dispose` replaced
  // never arrives.
  landed(target: T, reply: R): void;
  failed(target: T, error: unknown): void;
}

// One read the view asks for as a cursor moves, the latest ask winning.
export interface RestedRead<T> {
  // Asks for `target` now, replacing any ask before it.
  now(target: T): void;
  // Asks for `target` once it rests `restMs`, unless it is the read last
  // asked for; a further target restarts the wait, and null cancels the wait
  // and drops any reply still out.
  afterRest(target: T | null): void;
  // Cancels the wait and drops any reply still out.
  dispose(): void;
}

export function createRestedRead<T, R>(
  deps: RestedReadDeps<T, R>,
): RestedRead<T> {
  let askedKey: string | null = null;
  let timer: number | null = null;
  let askCount = 0;
  let isDisposed = false;

  const clearTimer = () => {
    if (timer !== null) {
      deps.timers.clear(timer);
      timer = null;
    }
  };

  const now = (target: T) => {
    clearTimer();
    askedKey = deps.key(target);
    const ask = ++askCount;
    const isLatest = () => !isDisposed && ask === askCount;
    deps.ask(target).then(
      (reply) => {
        if (isLatest()) {
          deps.landed(target, reply);
        }
      },
      (error: unknown) => {
        if (isLatest()) {
          deps.failed(target, error);
        }
      },
    );
  };

  return {
    now,
    afterRest(target) {
      const key = target === null ? null : deps.key(target);
      if (key === askedKey) {
        return;
      }
      askedKey = key;
      clearTimer();
      askCount += 1;
      if (target !== null) {
        timer = deps.timers.set(() => {
          timer = null;
          now(target);
        }, deps.restMs);
      }
    },
    dispose() {
      isDisposed = true;
      clearTimer();
    },
  };
}
