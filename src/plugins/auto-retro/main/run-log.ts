import type { RetroTrigger } from '../../../contracts/contributions';
import type { Files } from '../../../contracts/files';
import { errorText } from '../../../shared/error-text';
import type { RetroItem } from './retro-queue';

// The plugin data file that keeps one line per launched retro run, past the run's request file.
export const RUNS_FILE = 'runs.jsonl';

// One launched retro run: `at` (ISO 8601 UTC) its launch, `retroHostId` the retro row's host session id, and each
// session it reads with the trigger that queued it and `asked`, whether an ask queued it or merged into it, a close or
// clear that took the ask's trigger over included.
export interface RetroRunRecord {
  at: string;
  retroHostId: string;
  profile: string;
  sessions: { hostId: string; trigger: RetroTrigger; asked: boolean }[];
}

// The record of the run of `items` launched at `at` (epoch ms) as `retroHostId`. An item an earlier build queued has
// no trigger and reads as a close.
export function runRecord(
  items: readonly RetroItem[],
  retroHostId: string,
  at: number,
): RetroRunRecord {
  return {
    at: new Date(at).toISOString(),
    retroHostId,
    profile: items[0].profile,
    sessions: items.flatMap((item) =>
      item.hostIds.map((hostId) => ({
        hostId,
        trigger: item.trigger ?? 'close',
        asked: item.asked === true || item.trigger === 'asked',
      })),
    ),
  };
}

// Appends `record` to `runs.jsonl` in the plugin data `data` as one JSON line; a failure is logged through `log`,
// never thrown. Appends are not atomic, so a caller awaits each before the next.
export async function appendRunRecord(
  data: Pick<Files, 'append'>,
  log: (line: string) => void,
  record: RetroRunRecord,
): Promise<void> {
  try {
    await data.append(RUNS_FILE, `${JSON.stringify(record)}\n`);
  } catch (error) {
    log(`retro run ${record.retroHostId} not recorded: ${errorText(error)}`);
  }
}
