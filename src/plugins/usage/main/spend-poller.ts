import type { Clock } from '../../../contracts/ambient';
import { errorText } from '../../../shared/error-text';
import type { SpendReport } from '../contract';
import type { SpendLineEntry } from './spend-line-entries';

export type SpendReadResult =
  | { ok: true; report: SpendReport }
  | { ok: false; error: string };

type RunnableEntry = Extract<SpendLineEntry, { problem: null }>;

export interface SpendPollerDeps {
  clock: Clock;
  entries(): readonly SpendLineEntry[];
  read(entry: RunnableEntry): Promise<SpendReport>;
  polled(entry: RunnableEntry, result: SpendReadResult): void;
}

export interface SpendPoller {
  pollDue(): Promise<void>;
  dispose(): void;
}

export function createSpendPoller(deps: SpendPollerDeps): SpendPoller {
  const lastStartedAt = new Map<string, number>();
  const inFlight = new Map<string, Promise<void>>();
  let disposed = false;

  function read(entry: RunnableEntry): Promise<void> {
    lastStartedAt.set(entry.key, deps.clock.now());
    const running = readAndReport(entry).finally(() =>
      inFlight.delete(entry.key),
    );
    inFlight.set(entry.key, running);
    return running;
  }

  async function readAndReport(entry: RunnableEntry): Promise<void> {
    let result: SpendReadResult;
    try {
      result = { ok: true, report: await deps.read(entry) };
    } catch (reason) {
      result = { ok: false, error: errorText(reason) };
    }
    const isStillListed = deps
      .entries()
      .some((listed) => listed.key === entry.key);
    if (!disposed && isStillListed) {
      deps.polled(entry, result);
    }
  }

  function forgetUnlisted(entries: readonly SpendLineEntry[]) {
    const listed = new Set(entries.map((entry) => entry.key));
    for (const key of lastStartedAt.keys()) {
      if (!listed.has(key) && !inFlight.has(key)) {
        lastStartedAt.delete(key);
      }
    }
  }

  function isDue(entry: RunnableEntry, now: number): boolean {
    const startedAt = lastStartedAt.get(entry.key);
    return startedAt === undefined || now - startedAt >= entry.minIntervalMs;
  }

  return {
    async pollDue() {
      if (disposed) {
        return;
      }
      const entries = deps.entries();
      forgetUnlisted(entries);
      const now = deps.clock.now();
      const reads: Promise<void>[] = [];
      for (const entry of entries) {
        if (entry.problem !== null) {
          continue;
        }
        const running = inFlight.get(entry.key);
        if (running !== undefined) {
          reads.push(running);
        } else if (isDue(entry, now)) {
          reads.push(read(entry));
        }
      }
      await Promise.all(reads);
    },
    dispose() {
      disposed = true;
    },
  };
}
