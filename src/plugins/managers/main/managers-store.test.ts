import { describe, expect, it, vi } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { EMPTY_MANAGERS_STATE, type ManagersState } from '../contract';
import { createManagersStore, MANAGERS_FILE } from './managers-store';

const STATE: ManagersState = {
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
  it.each([
    { given: 'a missing file', text: null, expected: EMPTY_MANAGERS_STATE },
    {
      given: 'a valid state',
      text: JSON.stringify(STATE),
      expected: STATE,
    },
    {
      given: 'a manager saved before worker rules',
      text: '{"managers":{"m":{"answersForms":true}},"workers":{"w":"m"}}',
      expected: {
        managers: { m: { answersForms: true, workerRules: '' } },
        workers: { w: 'm' },
      },
    },
    {
      given: 'a worker naming no manager and a worker that is a manager',
      text: JSON.stringify({
        managers: STATE.managers,
        workers: { w: 'm', lost: 'gone', n: 'm' },
      }),
      expected: STATE,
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
  ])('load_FileStates: $given rejects', async ({ text }) => {
    const { data, store } = setUp();
    await data.write(MANAGERS_FILE, text);

    await expect(store.load()).rejects.toThrow(UNREADABLE);
  });

  // Breaks if a save writes before the earlier one settled, so a slow first write lands last.
  it('save_QueuesWrites', async () => {
    const { data, store } = setUp();
    const second: ManagersState = { managers: {}, workers: {} };
    const realWrite = data.write.bind(data);
    const firstWrite = deferred<void>();
    const write = vi
      .spyOn(data, 'write')
      .mockImplementationOnce(async (path, text) => {
        await firstWrite.promise;
        await realWrite(path, text);
      });

    void store.save(STATE);
    void store.save(second);
    await flush();
    const writesWhileFirstHeld = write.mock.calls.length;
    firstWrite.resolve();
    await store.settled();

    expect({
      writesWhileFirstHeld,
      file: JSON.parse(await data.read(MANAGERS_FILE)) as unknown,
    }).toEqual({ writesWhileFirstHeld: 1, file: second });
  });
});
