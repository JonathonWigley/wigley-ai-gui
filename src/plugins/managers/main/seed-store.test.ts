import { describe, expect, it } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import { createSeedStore, SEED_FILE, type SeedRecord } from './seed-store';

const EMPTY: SeedRecord = { managerDir: null, workerDirs: [] };
const UNREADABLE = `${SEED_FILE} unreadable; the next seed closes nothing from earlier runs`;

describe('seed store', () => {
  // Breaks if a save drops a folder, a missing file throws, or a file of the wrong shape reaches a seed's closes.
  it.each([
    {
      given: 'a saved record',
      saved: {
        managerDir: '/home/dev/managers-seed/boss',
        workerDirs: [
          '/home/dev/managers-seed/worker-1',
          '/home/dev/managers-seed/worker-2',
        ],
      },
      text: null,
      record: {
        managerDir: '/home/dev/managers-seed/boss',
        workerDirs: [
          '/home/dev/managers-seed/worker-1',
          '/home/dev/managers-seed/worker-2',
        ],
      },
      logged: [],
    },
    { given: 'no file', saved: null, text: null, record: EMPTY, logged: [] },
    {
      given: 'text that is not JSON',
      saved: null,
      text: 'not json',
      record: EMPTY,
      logged: [UNREADABLE],
    },
    {
      given: 'JSON of the wrong shape',
      saved: null,
      text: '{"managerDir":7}',
      record: EMPTY,
      logged: [UNREADABLE],
    },
  ])('load_ReadsWhatWasSaved: $given', async (row) => {
    const data = createMemoryFiles();
    const logged: string[] = [];
    const store = createSeedStore(data, (line) => logged.push(line));
    if (row.saved !== null) {
      await store.save(row.saved);
    }
    if (row.text !== null) {
      await data.write(SEED_FILE, row.text);
    }

    const record = await store.load();

    expect({ record, logged }).toEqual({
      record: row.record,
      logged: row.logged,
    });
  });
});
