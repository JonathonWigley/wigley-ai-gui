import { describe, expect, it, vi } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import {
  EMPTY_MANAGERS_STATE,
  type EndedManager,
  type ManagerNotification,
  type ManagersState,
} from '../contract';
import {
  createManagersStore,
  MANAGERS_FILE,
  type ManagersFile,
} from './managers-store';
import { MANAGER_NOTIFICATIONS_KEPT } from './notifications';

const STATE: ManagersState = {
  managers: {
    m: { answersForms: true, workerRules: 'Post to Docs first.' },
    n: { answersForms: false, workerRules: '' },
  },
  workers: { w: 'm' },
  ended: {},
};

const ENDED: EndedManager = {
  title: 'Old Docs',
  hostSessionId: null,
  profile: 'work',
  answersForms: true,
  workerRules: 'R',
  workers: ['w', 'gone'],
  endedAt: '2026-12-01T09:00:00.000Z',
};

const UNREADABLE = `${MANAGERS_FILE} is not a managers state`;

function notification(id: string, at = 1): ManagerNotification {
  return {
    id,
    at,
    from: 'Fix login',
    kind: 'stopped',
    summary: 'finished its turn',
    takenIn: false,
  };
}

// `count` notifications, newest first.
function notifications(count: number): ManagerNotification[] {
  return Array.from({ length: count }, (_, i) =>
    notification(`n-${count - i}`, count - i),
  );
}

const flush = () => new Promise((settle) => setImmediate(settle));

function setUp() {
  const data = createMemoryFiles();
  return { data, store: createManagersStore(data) };
}

describe('createManagersStore', () => {
  it.each<{ given: string; text: string | null; expected: ManagersFile }>([
    {
      given: 'a missing file',
      text: null,
      expected: { state: EMPTY_MANAGERS_STATE, notifications: {} },
    },
    {
      given: 'a valid state with no notifications',
      text: JSON.stringify(STATE),
      expected: { state: STATE, notifications: {} },
    },
    {
      given: 'a manager saved before worker rules',
      text: '{"managers":{"m":{"answersForms":true}},"workers":{"w":"m"}}',
      expected: {
        state: {
          managers: { m: { answersForms: true, workerRules: '' } },
          workers: { w: 'm' },
          ended: {},
        },
        notifications: {},
      },
    },
    {
      given: 'a file saved before ended managers',
      text: JSON.stringify({
        managers: STATE.managers,
        workers: STATE.workers,
      }),
      expected: { state: STATE, notifications: {} },
    },
    {
      given: 'an ended manager',
      text: JSON.stringify({ ...STATE, ended: { old: ENDED } }),
      expected: {
        state: { ...STATE, ended: { old: ENDED } },
        notifications: {},
      },
    },
    {
      given: 'a worker naming no manager and a worker that is a manager',
      text: JSON.stringify({
        managers: STATE.managers,
        workers: { w: 'm', lost: 'gone', n: 'm' },
      }),
      expected: { state: STATE, notifications: {} },
    },
    {
      given: 'a valid list',
      text: JSON.stringify({
        ...STATE,
        notifications: { m: [notification('b', 2), notification('a', 1)] },
      }),
      expected: {
        state: STATE,
        notifications: { m: [notification('b', 2), notification('a', 1)] },
      },
    },
    {
      given: 'a list for a row that is no manager',
      text: JSON.stringify({
        ...STATE,
        notifications: { w: [notification('a')], n: [notification('b')] },
      }),
      expected: { state: STATE, notifications: { n: [notification('b')] } },
    },
    {
      given: 'a list past the kept count',
      text: JSON.stringify({
        ...STATE,
        notifications: { m: notifications(MANAGER_NOTIFICATIONS_KEPT + 10) },
      }),
      expected: {
        state: STATE,
        notifications: {
          m: notifications(MANAGER_NOTIFICATIONS_KEPT + 10).slice(
            0,
            MANAGER_NOTIFICATIONS_KEPT,
          ),
        },
      },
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
      given: 'worker rules that are no string',
      text: '{"managers":{"m":{"answersForms":false,"workerRules":1}},"workers":{}}',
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
    {
      given: 'notifications that is no object',
      text: '{"managers":{},"workers":{},"notifications":[]}',
    },
    {
      given: 'a notification with an unknown kind',
      text: JSON.stringify({
        managers: { m: { answersForms: false } },
        workers: {},
        notifications: { m: [{ ...notification('a'), kind: 'gossip' }] },
      }),
    },
  ])('load_FileStates: $given rejects', async ({ text }) => {
    const { data, store } = setUp();
    await data.write(MANAGERS_FILE, text);

    await expect(store.load()).rejects.toThrow(UNREADABLE);
  });

  // Breaks if a save writes before the earlier one settled, so a slow first write lands last.
  it('save_QueuesWrites', async () => {
    const { data, store } = setUp();
    const first: ManagersFile = {
      state: STATE,
      notifications: { m: [notification('a')] },
    };
    const second: ManagersFile = {
      state: EMPTY_MANAGERS_STATE,
      notifications: {},
    };
    const realWrite = data.write.bind(data);
    const firstWrite = deferred<void>();
    const write = vi
      .spyOn(data, 'write')
      .mockImplementationOnce(async (path, text) => {
        await firstWrite.promise;
        await realWrite(path, text);
      });

    void store.save(first);
    void store.save(second);
    await flush();
    const writesWhileFirstHeld = write.mock.calls.length;
    firstWrite.resolve();
    await store.settled();

    expect({
      writesWhileFirstHeld,
      file: JSON.parse(await data.read(MANAGERS_FILE)) as unknown,
    }).toEqual({
      writesWhileFirstHeld: 1,
      file: { managers: {}, workers: {}, ended: {}, notifications: {} },
    });
  });
});
