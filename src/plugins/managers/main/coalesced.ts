import type { Timers } from '../../../contracts/ambient';

// A burst of ledger changes: each `intake` write shows a ledger again and each `decision` write re-reads its domain's
// blocks, so one settled change runs the check once rather than once per write and per re-read.
export const COALESCE_QUIET_MS = 2_000;
// A stream of writes never quiet for `COALESCE_QUIET_MS` still runs the check this long after its first request.
export const COALESCE_MAX_WAIT_MS = 10_000;

// Runs `run` once a burst of requests settles: `quietMs` after the last request, or `maxWaitMs` after the burst's
// first, whichever comes first. A request while no run is pending starts a burst. `dispose` drops a pending run.
export function createCoalesced(deps: {
  run: () => void;
  timers: Timers;
  quietMs?: number;
  maxWaitMs?: number;
}): { request(): void; dispose(): void } {
  const { timers } = deps;
  const quietMs = deps.quietMs ?? COALESCE_QUIET_MS;
  const maxWaitMs = deps.maxWaitMs ?? COALESCE_MAX_WAIT_MS;
  let quiet: number | null = null;
  let deadline: number | null = null;

  const cancel = (): void => {
    if (quiet !== null) {
      timers.clear(quiet);
      quiet = null;
    }
    if (deadline !== null) {
      timers.clear(deadline);
      deadline = null;
    }
  };

  const fire = (): void => {
    cancel();
    deps.run();
  };

  return {
    request() {
      if (quiet !== null) {
        timers.clear(quiet);
      }
      quiet = timers.set(fire, quietMs);
      deadline ??= timers.set(fire, maxWaitMs);
    },
    dispose: cancel,
  };
}
