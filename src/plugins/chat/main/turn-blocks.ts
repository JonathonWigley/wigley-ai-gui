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
