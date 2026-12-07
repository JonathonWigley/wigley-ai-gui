import type { Timers } from '../contracts/ambient';

export const TIMED_OUT = Symbol('timed out');

// `work`'s value, or `TIMED_OUT` once `ms` pass first; a rejection of `work` in time rejects with its error, and a
// later one is dropped.
export function withinDeadline<T>(
  work: Promise<T>,
  timers: Timers,
  ms: number,
): Promise<T | typeof TIMED_OUT> {
  return new Promise((resolve, reject) => {
    const handle = timers.set(() => resolve(TIMED_OUT), ms);
    work.then(
      (value) => {
        timers.clear(handle);
        resolve(value);
      },
      (error: unknown) => {
        timers.clear(handle);
        reject(error);
      },
    );
  });
}
