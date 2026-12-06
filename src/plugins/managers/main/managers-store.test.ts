import { describe, expect, it, vi } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import {
  EMPTY_MANAGERS_STATE,
  type EndedManager,
  type ManagersState,
} from '../contract';
import { createManagersStore, MANAGERS_FILE } from './managers-store';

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
      file: { managers: {}, workers: {}, ended: {} },
    });
  });
});
