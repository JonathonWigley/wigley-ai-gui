import type { Clock, Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { dayOf, type MailStore } from './mail-store';
import { daysToDelete } from './retention';

// How often retention looks for old day files after the one at start.
export const RETENTION_INTERVAL_MS = 86_400_000;

export interface RetentionDeps {
  store: Pick<MailStore, 'days' | 'deleteDays'>;
  keepDays(): number;
  owedDays(): ReadonlySet<string>;
  clock: Clock;
  timers: Timers;
  log: PluginLog;
}

async function deleteOldDays(deps: RetentionDeps): Promise<void> {
  const days = await deps.store.days();
  const doomed = daysToDelete({
    messageDays: days.messages,
    receiptDays: days.receipts,
    today: dayOf(deps.clock.now()),
    keepDays: deps.keepDays(),
    owedDays: deps.owedDays(),
  });
  const hasDoomed = doomed.messages.length > 0 || doomed.receipts.length > 0;
  if (hasDoomed) {
    await deps.store.deleteDays(doomed);
  }
}

// Deletes the day files past `keepDays` now and every `RETENTION_INTERVAL_MS`.
export function startRetention(deps: RetentionDeps): Disposable {
  let handle: number | null = null;
  const run = (): void => {
    deleteOldDays(deps).catch((error: unknown) => {
      deps.log(`old day files not deleted: ${errorText(error)}`);
    });
    handle = deps.timers.set(run, RETENTION_INTERVAL_MS);
  };
  run();
  return {
    dispose() {
      if (handle !== null) {
        deps.timers.clear(handle);
        handle = null;
      }
    },
  };
}
