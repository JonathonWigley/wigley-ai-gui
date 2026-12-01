import { describe, expect, it } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import {
  createFactoryStore,
  EMPTY_FACTORY_STORE,
  type FactoryStore,
  STORE_FILE,
} from './factory-store';

const SAVED: FactoryStore = {
  decisions: {
    'retro/one-rule': { decision: 'approve', reason: 'clear win' },
    'watch/b': { decision: 'keep', reason: null },
  },
  failures: { 'retro/two-rule': 'edit did not apply' },
  apply: {
    phase: 'running',
    sessionRow: 'row-7',
    steps: [
      {
        key: 'retro/one-rule',
        decision: 'approve',
        result: 'done',
        detail: 'abc1234',
      },
      { key: 'watch/b', decision: 'keep', result: 'pending', detail: null },
    ],
    file: 'apply/decisions-20261130T091500Z.json',
  },
  seenRuns: ['a1b2c3d4/1000/2000'],
  toastedDay: '2026-11-29',
  batchToastDay: '2026-11-30',
  openPendingDay: '2026-11-30',
};

describe('createFactoryStore', () => {
  it('loads a saved store back through a new store over the same files', async () => {
    const files = createMemoryFiles();
    const first = createFactoryStore(files, () => undefined);
    await first.save(SAVED);

    const loaded = await createFactoryStore(files, () => undefined).load();

    expect(loaded).toEqual(SAVED);
  });

  it('loads empty from a missing file', async () => {
    const store = createFactoryStore(createMemoryFiles(), () => undefined);

    expect(await store.load()).toEqual(EMPTY_FACTORY_STORE);
  });

  it.each<{ case: string; text: string }>([
    { case: 'not JSON', text: '{"decisions": {' },
    {
      case: 'decisions an array',
      text: JSON.stringify({ ...SAVED, decisions: [] }),
    },
    {
      case: 'failures a string',
      text: JSON.stringify({ ...SAVED, failures: 'x' }),
    },
    {
      case: 'apply without steps',
      text: JSON.stringify({ ...SAVED, apply: { phase: 'idle' } }),
    },
    {
      case: 'apply with a numeric phase',
      text: JSON.stringify({ ...SAVED, apply: { ...SAVED.apply, phase: 1 } }),
    },
    {
      case: 'seenRuns holding a number',
      text: JSON.stringify({ ...SAVED, seenRuns: [1] }),
    },
  ])(
    'createFactoryStore_Unreadable: $case loads empty, logs and is never written',
    async ({ text }) => {
      const files = createMemoryFiles();
      await files.write(STORE_FILE, text);
      const lines: string[] = [];
      const store = createFactoryStore(files, (line) => lines.push(line));

      const loaded = await store.load();
      await store.save(SAVED);
      await store.settled();

      expect(loaded).toEqual(EMPTY_FACTORY_STORE);
      expect(lines).toEqual([expect.stringMatching(/^store\.json not read: /)]);
      expect(await files.read(STORE_FILE)).toBe(text);
    },
  );
});
