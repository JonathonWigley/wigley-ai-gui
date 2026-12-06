import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import { isJsonObject, isStringArray } from '../../../shared/json';
import { createSerialQueue } from '../../../shared/serial-queue';

export const SEED_FILE = 'seed.json';

// The folders `managers.seed` made last, whose sessions the next seed closes.
export interface SeedRecord {
  managerDir: string | null;
  workerDirs: string[];
}

export interface SeedStore {
  // The saved record; the empty record when the file is missing or unreadable.
  load(): Promise<SeedRecord>;
  // Writes `record` whole, after every earlier write has settled.
  save(record: SeedRecord): Promise<void>;
  // Resolves once every write asked so far has settled.
  settled(): Promise<void>;
}

function emptyRecord(): SeedRecord {
  return { managerDir: null, workerDirs: [] };
}

function isSeedRecord(value: unknown): value is SeedRecord {
  if (!isJsonObject(value)) {
    return false;
  }
  const hasManagerDir =
    value.managerDir === null || typeof value.managerDir === 'string';
  return hasManagerDir && isStringArray(value.workerDirs);
}

// The text as a record; null when it is not JSON or not the shape.
function parseRecord(text: string): SeedRecord | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  return isSeedRecord(parsed)
    ? { managerDir: parsed.managerDir, workerDirs: parsed.workerDirs }
    : null;
}

// What the last `managers.seed` made, in `seed.json` in the plugin's data folder, so a seed after an app restart
// still closes it. The file is the drive fixture's own scratch: one `load` cannot read is logged and overwritten.
export function createSeedStore(data: Files, log: PluginLog): SeedStore {
  const writes = createSerialQueue();
  return {
    async load() {
      const text = await readIfPresent(data, SEED_FILE);
      if (text === null) {
        return emptyRecord();
      }
      const record = parseRecord(text);
      if (record === null) {
        log(
          `${SEED_FILE} unreadable; the next seed closes nothing from earlier runs`,
        );
        return emptyRecord();
      }
      return record;
    },
    save(record) {
      const text = JSON.stringify(
        { managerDir: record.managerDir, workerDirs: record.workerDirs },
        null,
        2,
      );
      return writes.run(() => data.write(SEED_FILE, text));
    },
    settled: () => writes.settled(),
  };
}
