import type { TurnBlock } from '../../../contracts/agent';
import type { Clock, Timers } from '../../../contracts/ambient';
import { resetTimeText } from '../../../shared/clock-text';

// How long past its reset time a limit is tried again: the provider's clock
// and this machine's differ.
const RESET_GRACE_MS = 60_000;
// The longest single wait: a timer runs late over a sleep, and one past 24.8
// days fires at once.
const MAX_WAIT_MS = 15 * 60_000;

// Whether a limit that names `resetsAt` should be over by `now`.
export function isResetOver(resetsAt: number, now: number): boolean {
  return now >= resetsAt + RESET_GRACE_MS;
}

// The notice a row shows once its turn is refused.
export function blockNoticeText(block: TurnBlock, now: number): string {
  switch (block.reason) {
    case 'limit':
      return block.resetsAt === null
        ? 'Limit reached: messages from other sessions wait until you send one here'
        : `Limit reached: messages from other sessions wait until it resets at ${resetTimeText(block.resetsAt, now)}, or until you send one here`;
    case 'contextFull':
      return 'Context full: messages from other sessions wait until you compact, clear or send one here';
    case 'signIn':
      return 'Signed out: messages from other sessions wait until you sign in or send one here';
  }
}

export interface BlockResets {
  // Waits for the row's reset time in place of the one it waited for; null
  // waits for none.
  set(sessionId: string, resetsAt: number | null): void;
  dispose(): void;
}

// Calls `reset` once for each row `RESET_GRACE_MS` past its reset time.
export function createBlockResets(deps: {
  clock: Clock;
  timers: Timers;
  reset(sessionId: string): void;
}): BlockResets {
  const { clock, timers } = deps;
  const waits = new Map<string, number>();

  const waitFor = (sessionId: string, dueAt: number): void => {
    const leftMs = Math.max(0, dueAt - clock.now());
    const timer = timers.set(
      () => {
        if (clock.now() < dueAt) {
          waitFor(sessionId, dueAt);
          return;
        }
        waits.delete(sessionId);
        deps.reset(sessionId);
      },
      Math.min(leftMs, MAX_WAIT_MS),
    );
    waits.set(sessionId, timer);
  };

  const stop = (sessionId: string): void => {
    const timer = waits.get(sessionId);
    if (timer !== undefined) {
      timers.clear(timer);
      waits.delete(sessionId);
    }
  };

  return {
    set(sessionId, resetsAt) {
      stop(sessionId);
      if (resetsAt !== null) {
        waitFor(sessionId, resetsAt + RESET_GRACE_MS);
      }
    },
    dispose() {
      [...waits.keys()].forEach(stop);
    },
  };
}

const FIRST_LOGIN_WAIT_MS = 5 * 60_000;
const MAX_LOGIN_WAIT_MS = 60 * 60_000;

export interface LoginRetries {
  refused(sessionId: string, at: number): void;
  isDue(sessionId: string, loginAt: number): boolean;
  freed(sessionId: string): void;
  turnEnded(sessionId: string, at: number): void;
  compacted(sessionId: string, at: number): void;
  forget(sessionId: string): void;
}

export function createLoginRetries(): LoginRetries {
  interface Refusals {
    refusedAt: number;
    refusedAfterLogin: number;
    isFreed: boolean;
  }
  const rows = new Map<string, Refusals>();
  const endedRows = new Map<string, Refusals>();

  const forget = (sessionId: string): void => {
    rows.delete(sessionId);
    endedRows.delete(sessionId);
  };

  const isAfterRefusal = (sessionId: string, at: number): boolean => {
    const row = rows.get(sessionId) ?? endedRows.get(sessionId);
    return row === undefined || at > row.refusedAt;
  };

  return {
    refused(sessionId, at) {
      const before = endedRows.get(sessionId) ?? rows.get(sessionId);
      forget(sessionId);
      const earlier = before?.refusedAfterLogin ?? 0;
      rows.set(sessionId, {
        refusedAt: Math.max(at, before?.refusedAt ?? at),
        refusedAfterLogin: before?.isFreed === true ? earlier + 1 : earlier,
        isFreed: false,
      });
    },
    isDue(sessionId, loginAt) {
      const row = rows.get(sessionId);
      if (row === undefined) {
        return false;
      }
      const waitMs =
        row.refusedAfterLogin === 0
          ? 0
          : Math.min(
              FIRST_LOGIN_WAIT_MS * 2 ** (row.refusedAfterLogin - 1),
              MAX_LOGIN_WAIT_MS,
            );
      return loginAt > row.refusedAt + waitMs;
    },
    freed(sessionId) {
      const row = rows.get(sessionId);
      if (row !== undefined) {
        row.isFreed = true;
      }
    },
    turnEnded(sessionId, at) {
      if (!isAfterRefusal(sessionId, at)) {
        return;
      }
      const row = rows.get(sessionId);
      forget(sessionId);
      if (row !== undefined) {
        endedRows.set(sessionId, row);
      }
    },
    compacted(sessionId, at) {
      if (isAfterRefusal(sessionId, at)) {
        forget(sessionId);
      }
    },
    forget,
  };
}
