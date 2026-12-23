import { describe, expect, it, vi } from 'vitest';
import { readIfPresent } from '../../../contracts/files';
import { createMemoryFiles } from '../../../shared/memory-files';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import {
  EMPTY_MANAGERS_STATE,
  type EndedManager,
  type ManagersState,
} from '../contract';
import {
  createManagersStore,
  MANAGERS_FILE,
  type ManagersStore,
  type WantsRecord,
} from './managers-store';

const STATE: ManagersState = {
  managers: {
    m: { answersForms: true },
    n: { answersForms: false },
  },
  workers: { w: 'm' },
  ended: {},
};

const ENDED: EndedManager = {
  title: 'Old Docs',
  hostSessionId: null,
  profile: 'work',
  answersForms: true,
  workers: ['w', 'gone'],
  endedAt: '2026-12-01T09:00:00.000Z',
};

// The state as saved while managers held worker rules.
const SAVED_WITH_RULES = {
  managers: {
    m: { answersForms: true, workerRules: 'Post to Docs first.' },
    n: { answersForms: false, workerRules: '' },
  },
  workers: { w: 'm' },
};

const UNREADABLE = `${MANAGERS_FILE} is not a managers state`;

const flush = () => new Promise((settle) => setImmediate(settle));

function setUp() {
  const data = createMemoryFiles();
  return { data, store: createManagersStore(data) };
}

const CARDS = { w: ['managers/I12', 'auri/I3'], x: ['managers/I14'] };

const NO_WANTS: WantsRecord = {
  rows: {},
  unlinks: {},
  waits: {},
  clears: {},
  stops: {},
  plans: {},
  kept: {},
};

const WANTS: WantsRecord = {
  rows: CARDS,
  unlinks: { gone: ['managers/I9'] },
  waits: {
    'managers/I12': {
      managerForm: { kind: 'answer', text: 'Pick a name' },
      stage: { kind: 'review', text: null },
    },
  },
  clears: { 'auri/I3': ['input'] },
  stops: { gone: { 'managers/I9': 'stopped at step 2' } },
  plans: { 'managers/I12': '/repo/plan-a', 'auri/I3': null },
  kept: { 'session-1': ['managers/I12', 'auri/I3'] },
};

// Two row kinds under one profile.
const RESETS = {
  main: {
    five_hour: { ahead: 1_700_018_000_000, sent: 1_700_000_000_000 },
    seven_day: { ahead: 1_700_600_000_000, sent: null },
  },
};

interface StoreRow {
  case: string;
  // The file before `act`; null for none.
  saved: string | null;
  act: (store: ManagersStore) => Promise<void>;
  // The file `act` left, parsed; null when `act` left the file as it was.
  written: unknown;
  // What the store's own read gives after `act`; checked only when given.
  held?: unknown;
  // What a new store's read gives after it loads the file; checked only when given.
  reread?: unknown;
}

async function runStoreRow(
  row: StoreRow,
  read: (store: ManagersStore) => unknown,
): Promise<{ written: unknown; held: unknown; reread: unknown }> {
  const { data, store } = setUp();
  if (row.saved !== null) {
    await data.write(MANAGERS_FILE, row.saved);
  }

  await row.act(store);
  await store.settled();

  const text = await readIfPresent(data, MANAGERS_FILE);
  const isUnchanged = text === row.saved;
  const written =
    isUnchanged || text === null ? null : (JSON.parse(text) as unknown);
  let reread: unknown;
  if (row.reread !== undefined) {
    const fresh = createManagersStore(data);
    await fresh.load();
    reread = read(fresh);
  }
  return {
    written,
    held: row.held === undefined ? undefined : read(store),
    reread,
  };
}

describe('createManagersStore', () => {
  // Breaks if an old file fails to load, which costs the user's managers, or a retired field survives the load and so
  // the next save.
  it.each<{ given: string; text: string | null; expected: ManagersState }>([
    {
      given: 'a missing file',
      text: null,
      expected: EMPTY_MANAGERS_STATE,
    },
    {
      given: 'a valid state',
      text: JSON.stringify(STATE),
      expected: STATE,
    },
    {
      given: 'a manager saved with worker rules drops them',
      text: JSON.stringify(SAVED_WITH_RULES),
      expected: STATE,
    },
    {
      given: 'an ended manager saved with worker rules drops them',
      text: JSON.stringify({
        ...STATE,
        ended: { old: { ...ENDED, workerRules: 'R' } },
      }),
      expected: { ...STATE, ended: { old: ENDED } },
    },
    {
      given: 'a manager saved with worker rules that are no string',
      text: '{"managers":{"m":{"answersForms":false,"workerRules":1}},"workers":{}}',
      expected: {
        managers: { m: { answersForms: false } },
        workers: {},
        ended: {},
      },
    },
    {
      given: 'an ended manager saved with worker rules that are no string',
      text: JSON.stringify({
        ...STATE,
        ended: { old: { ...ENDED, workerRules: 1 } },
      }),
      expected: { ...STATE, ended: { old: ENDED } },
    },
    {
      given: 'a file saved before ended managers',
      text: JSON.stringify({
        managers: STATE.managers,
        workers: STATE.workers,
      }),
      expected: STATE,
    },
    {
      given: 'an ended manager',
      text: JSON.stringify({ ...STATE, ended: { old: ENDED } }),
      expected: { ...STATE, ended: { old: ENDED } },
    },
    {
      given: 'a worker naming no manager and a worker that is a manager',
      text: JSON.stringify({
        managers: STATE.managers,
        workers: { w: 'm', lost: 'gone', n: 'm' },
      }),
      expected: STATE,
    },
    {
      given: "an earlier run's notifications",
      text: JSON.stringify({
        ...STATE,
        ended: { old: ENDED },
        notifications: { m: [{ id: 'a', kind: 'gossip' }] },
      }),
      expected: { ...STATE, ended: { old: ENDED } },
    },
  ])('load_FileStates: $given loads', async ({ text, expected }) => {
    const { data, store } = setUp();
    if (text !== null) {
      await data.write(MANAGERS_FILE, text);
    }

    expect(await store.load()).toEqual(expected);
  });

  it.each([
    { given: 'an array', text: '[]' },
    { given: 'managers that is no object', text: '{"managers":1}' },
    { given: 'text that is no JSON', text: 'not json' },
    {
      given: 'a manager with no answers switch',
      text: '{"managers":{"m":{}},"workers":{}}',
    },
    {
      given: 'a link that is no string',
      text: '{"managers":{"m":{"answersForms":false}},"workers":{"w":1}}',
    },
    {
      given: 'an ended manager with no title',
      text: JSON.stringify({
        managers: {},
        workers: {},
        ended: { old: { ...ENDED, title: undefined } },
      }),
    },
    {
      given: 'an ended manager whose workers are no list',
      text: JSON.stringify({
        managers: {},
        workers: {},
        ended: { old: { ...ENDED, workers: 'w' } },
      }),
    },
    {
      given: 'an ended manager whose end time is no date',
      text: JSON.stringify({
        managers: {},
        workers: {},
        ended: { old: { ...ENDED, endedAt: 'yesterday' } },
      }),
    },
  ])('load_FileStates: $given rejects', async ({ text }) => {
    const { data, store } = setUp();
    await data.write(MANAGERS_FILE, text);

    await expect(store.load()).rejects.toThrow(UNREADABLE);
  });

  // Breaks if a save writes a key the state does not hold, such as a dropped `notifications`, or drops the ended
  // managers.
  it('save_WritesTheStateAlone', async () => {
    const { data, store } = setUp();
    const state: ManagersState = { ...STATE, ended: { old: ENDED } };

    await store.save(state);

    expect(JSON.parse(await data.read(MANAGERS_FILE)) as unknown).toEqual({
      managers: STATE.managers,
      workers: STATE.workers,
      ended: { old: ENDED },
      wants: NO_WANTS,
      renamedSeq: {},
      resets: {},
    });
  });

  // Breaks if a save drops the wants or writes the old `cards` field, a save writes before the managers were read, the
  // old links are lost across the upgrade, or a bad entry fails the load.
  it.each<StoreRow>([
    {
      case: 'save then saveWants writes both and a new store reads them',
      saved: null,
      act: async (store) => {
        await store.save(STATE);
        await store.saveWants(WANTS);
      },
      written: { ...STATE, wants: WANTS, renamedSeq: {}, resets: {} },
      held: WANTS,
      reread: WANTS,
    },
    {
      case: 'saveWants before load writes nothing and resolves',
      saved: null,
      act: (store) => store.saveWants(WANTS),
      written: null,
      held: WANTS,
    },
    {
      case: 'saveWants after a rejected load writes nothing',
      saved: 'not json',
      act: async (store) => {
        await store.load().catch(() => undefined);
        await store.saveWants(WANTS);
      },
      written: null,
    },
    {
      case: 'saveWants after a load of the old cards writes only wants',
      saved: JSON.stringify({ ...STATE, cards: { v: ['auri/I4'] } }),
      act: async (store) => {
        await store.load();
        await store.saveWants(WANTS);
      },
      written: { ...STATE, wants: WANTS, renamedSeq: {}, resets: {} },
      held: WANTS,
    },
    {
      case: 'a file with only the old cards loads them as rows',
      saved: JSON.stringify({ ...STATE, cards: CARDS }),
      act: (store) => store.load().then(() => undefined),
      written: null,
      held: { ...NO_WANTS, rows: CARDS },
    },
    {
      case: 'wants win over the old cards',
      saved: JSON.stringify({
        ...STATE,
        cards: { v: ['auri/I4'] },
        wants: WANTS,
      }),
      act: (store) => store.load().then(() => undefined),
      written: null,
      held: WANTS,
    },
    {
      case: 'a load drops a bad id, source or kind',
      saved: JSON.stringify({
        ...STATE,
        wants: {
          rows: {
            w: ['managers/I3', 7],
            u: ['no card'],
            t: 'managers/I5',
            v: ['auri/I4'],
          },
          unlinks: { g: ['bad id'], h: ['auri/I5'] },
          waits: {
            'managers/I12': {
              managerForm: { kind: 'answer', text: 'Q' },
              someone: { kind: 'answer', text: 'Q' },
              stage: { kind: 'pick', text: null },
              workerForm: { kind: 'answer', text: 7 },
            },
            'no card': { managerForm: { kind: 'answer', text: null } },
            'auri/I6': { routeGate: { kind: 'install', text: 'x' } },
          },
          clears: {
            'auri/I3': ['input', 'install', 'review'],
            'no card': ['answer'],
            'auri/I7': ['pick'],
          },
          stops: {
            h: { 'auri/I5': 'stopped', 'no card': 'x', 'auri/I6': 7 },
            g: { 'auri/I5': '' },
            f: 'stopped',
          },
          plans: {
            'auri/I3': '/repo/plan-a',
            'auri/I4': null,
            'auri/I5': 7,
            'auri/I6': '',
            'no card': '/repo/plan-b',
          },
          kept: { s: ['auri/I4'], t: ['auri/I4', 7], u: 'auri/I4' },
        },
      }),
      act: (store) => store.load().then(() => undefined),
      written: null,
      held: {
        rows: { v: ['auri/I4'] },
        unlinks: { h: ['auri/I5'] },
        waits: {
          'managers/I12': { managerForm: { kind: 'answer', text: 'Q' } },
        },
        clears: { 'auri/I3': ['input', 'review'] },
        stops: { h: { 'auri/I5': 'stopped' } },
        plans: { 'auri/I3': '/repo/plan-a', 'auri/I4': null },
        kept: { s: ['auri/I4'] },
      },
    },
    {
      case: 'wants saved without stops, plans or kept read each empty',
      saved: JSON.stringify({
        ...STATE,
        wants: { rows: CARDS, unlinks: {}, waits: {}, clears: {} },
      }),
      act: (store) => store.load().then(() => undefined),
      written: null,
      held: { ...NO_WANTS, rows: CARDS },
    },
    {
      case: 'a file without wants or cards reads none',
      saved: JSON.stringify(STATE),
      act: (store) => store.load().then(() => undefined),
      written: null,
      held: NO_WANTS,
    },
  ])('wants_RoundTrip ($case)', async (row) => {
    const result = await runStoreRow(row, (store) => store.loadedWants());

    expect(result).toEqual({
      written: row.written,
      held: row.held,
      reread: row.reread,
    });
  });

  // Breaks if a seq is lost across a restart, by a links save, or written before the managers were read.
  it.each<StoreRow>([
    {
      case: 'save then saveRenamedSeq writes both and a new store reads it',
      saved: null,
      act: async (store) => {
        await store.save(STATE);
        await store.saveRenamedSeq({ managers: 5 });
      },
      written: {
        ...STATE,
        wants: NO_WANTS,
        renamedSeq: { managers: 5 },
        resets: {},
      },
      held: { managers: 5 },
      reread: { managers: 5 },
    },
    {
      case: 'saveRenamedSeq before load writes nothing',
      saved: null,
      act: (store) => store.saveRenamedSeq({ managers: 5 }),
      written: null,
      held: { managers: 5 },
    },
    {
      case: 'saveRenamedSeq after a rejected load writes nothing',
      saved: 'not json',
      act: async (store) => {
        await store.load().catch(() => undefined);
        await store.saveRenamedSeq({ managers: 5 });
      },
      written: null,
    },
    {
      case: 'a load drops an entry that is no whole number',
      saved: JSON.stringify({
        ...STATE,
        renamedSeq: { managers: 4, auri: 'x', docs: 1.5, art: -1 },
      }),
      act: (store) => store.load().then(() => undefined),
      written: null,
      held: { managers: 4 },
    },
    {
      case: 'a file without renamedSeq reads none',
      saved: JSON.stringify(STATE),
      act: (store) => store.load().then(() => undefined),
      written: null,
      held: {},
    },
    {
      case: 'saveWants after saveRenamedSeq keeps the seqs',
      saved: JSON.stringify(STATE),
      act: async (store) => {
        await store.load();
        await store.saveRenamedSeq({ managers: 5 });
        await store.saveWants(WANTS);
      },
      written: {
        ...STATE,
        wants: WANTS,
        renamedSeq: { managers: 5 },
        resets: {},
      },
      held: { managers: 5 },
      reread: { managers: 5 },
    },
  ])('renamedSeq_RoundTrip ($case)', async (row) => {
    const result = await runStoreRow(row, (store) => store.loadedRenamedSeq());

    expect(result).toEqual({
      written: row.written,
      held: row.held,
      reread: row.reread,
    });
  });

  // Breaks if a reset record is lost across a restart, by a links save, written before the managers were read, or a bad
  // entry fails the load.
  it.each<StoreRow>([
    {
      case: 'save then saveResets writes both, wants kept',
      saved: JSON.stringify({ ...STATE, wants: WANTS }),
      act: async (store) => {
        await store.load();
        await store.saveResets(RESETS);
      },
      written: { ...STATE, wants: WANTS, renamedSeq: {}, resets: RESETS },
      held: RESETS,
      reread: RESETS,
    },
    {
      case: 'saveResets before load writes nothing',
      saved: null,
      act: (store) => store.saveResets(RESETS),
      written: null,
      held: RESETS,
    },
    {
      case: 'a load drops an entry that does not read',
      saved: JSON.stringify({
        ...STATE,
        resets: {
          main: {
            five_hour: { ahead: '1700000000000', sent: null },
            seven_day: { ahead: 1_700_000_000_000, sent: null },
          },
          work: 'nope',
        },
      }),
      act: (store) => store.load().then(() => undefined),
      written: null,
      held: { main: { seven_day: { ahead: 1_700_000_000_000, sent: null } } },
    },
    {
      case: 'a file without resets reads none',
      saved: JSON.stringify(STATE),
      act: (store) => store.load().then(() => undefined),
      written: null,
      held: {},
    },
  ])('resets_RoundTrip ($case)', async (row) => {
    const result = await runStoreRow(row, (store) => store.loadedResets());

    expect(result).toEqual({
      written: row.written,
      held: row.held,
      reread: row.reread,
    });
  });

  // Breaks if a save writes before the earlier one settled, so a slow first write lands last.
  it('save_QueuesWrites', async () => {
    const { data, store } = setUp();
    const realWrite = data.write.bind(data);
    const firstWrite = deferred<void>();
    const write = vi
      .spyOn(data, 'write')
      .mockImplementationOnce(async (path, text) => {
        await firstWrite.promise;
        await realWrite(path, text);
      });

    void store.save(STATE);
    void store.save(EMPTY_MANAGERS_STATE);
    await flush();
    const writesWhileFirstHeld = write.mock.calls.length;
    firstWrite.resolve();
    await store.settled();

    expect({
      writesWhileFirstHeld,
      file: JSON.parse(await data.read(MANAGERS_FILE)) as unknown,
    }).toEqual({
      writesWhileFirstHeld: 1,
      file: {
        managers: {},
        workers: {},
        ended: {},
        wants: NO_WANTS,
        renamedSeq: {},
        resets: {},
      },
    });
  });
});
