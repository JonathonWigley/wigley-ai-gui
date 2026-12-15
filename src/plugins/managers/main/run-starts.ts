import type { AgentEvent } from '../../../contracts/agent';

// When a session's run began: `known` is false when no turn start of it was heard in this app run, and `at` is then
// the part's start, or the session's last forget.
export interface RunStart {
  at: number;
  known: boolean;
}

export interface RunStartsDeps {
  now(): number;
}

// `turnStarted`, `agentEvent` (live ones), `messageSent` and `turnFinished` take chat's events of a session; `forget`
// takes a close, an end or a clear.
export interface RunStarts {
  turnStarted(sessionId: string): void;
  agentEvent(sessionId: string, event: AgentEvent): void;
  messageSent(sessionId: string): void;
  turnFinished(sessionId: string): void;
  forget(sessionId: string): void;
  of(sessionId: string): RunStart;
}

interface SessionRun {
  start: RunStart;
  // The start before the running crossing's.
  prior: RunStart;
  isAppCompacting: boolean;
  hasMessageSinceTurnEnd: boolean;
  // The running crossing has run an app compaction and taken in no message.
  isOnlyAppCompaction: boolean;
  isCrossing: boolean;
}

// Each session's run start: a turn start begins a run, except a crossing that only runs an app compaction, which
// keeps the run it came in.
export function createRunStarts(deps: RunStartsDeps): RunStarts {
  const heardSince = deps.now();
  const runs = new Map<string, SessionRun>();
  // The time of each session's last forget; a session never forgotten was heard from the part's start.
  const forgottenAt = new Map<string, number>();

  const unknownStart = (sessionId: string): RunStart => ({
    at: forgottenAt.get(sessionId) ?? heardSince,
    known: false,
  });

  const runOf = (sessionId: string): SessionRun => {
    let run = runs.get(sessionId);
    if (run === undefined) {
      const start = unknownStart(sessionId);
      run = {
        start,
        prior: start,
        isAppCompacting: false,
        hasMessageSinceTurnEnd: false,
        isOnlyAppCompaction: false,
        isCrossing: false,
      };
      runs.set(sessionId, run);
    }
    return run;
  };

  return {
    turnStarted(sessionId) {
      const run = runOf(sessionId);
      run.prior = run.start;
      run.start = { at: deps.now(), known: true };
      run.isCrossing = true;
      run.isOnlyAppCompaction =
        run.isAppCompacting && !run.hasMessageSinceTurnEnd;
    },
    agentEvent(sessionId, event) {
      const isAppCompaction =
        (event.type === 'compactionStarted' ||
          event.type === 'compactionEnded') &&
        event.trigger === 'app';
      if (!isAppCompaction) {
        return;
      }
      const run = runOf(sessionId);
      run.isAppCompacting = event.type === 'compactionStarted';
      const isCompactionOfTheCrossing =
        run.isAppCompacting && run.isCrossing && !run.hasMessageSinceTurnEnd;
      if (isCompactionOfTheCrossing) {
        run.isOnlyAppCompaction = true;
      }
    },
    messageSent(sessionId) {
      const run = runOf(sessionId);
      run.hasMessageSinceTurnEnd = true;
      run.isOnlyAppCompaction = false;
    },
    turnFinished(sessionId) {
      const run = runOf(sessionId);
      if (run.isOnlyAppCompaction) {
        run.start = run.prior;
      }
      run.isCrossing = false;
      run.hasMessageSinceTurnEnd = false;
      run.isOnlyAppCompaction = false;
    },
    forget(sessionId) {
      runs.delete(sessionId);
      forgottenAt.set(sessionId, deps.now());
    },
    of(sessionId) {
      const run = runs.get(sessionId);
      if (run === undefined) {
        return unknownStart(sessionId);
      }
      return run.isOnlyAppCompaction ? run.prior : run.start;
    },
  };
}
