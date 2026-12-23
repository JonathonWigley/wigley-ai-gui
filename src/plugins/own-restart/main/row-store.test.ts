import { describe, expect, it } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { loadRowStore } from './row-store';

const FILE = 'items.json';

interface Item {
  hostSessionId: string;
  size: number;
}

const FIRST: Item = { hostSessionId: 'host-a', size: 3 };
const SECOND: Item = { hostSessionId: 'host-c', size: 7 };

function isItem(value: unknown): value is Item {
  return typeof (value as Partial<Item> | null)?.size === 'number';
}

function setUp() {
  const data = createMemoryFiles();
  const logged: string[] = [];
  return {
    data,
    logged,
    load: () =>
      loadRowStore(data, (line) => logged.push(line), {
        file: FILE,
        isItem,
        itemName: 'item',
        itemsName: 'items',
      }),
    saved: async (): Promise<unknown> => JSON.parse(await data.read(FILE)),
  };
}

describe('loadRowStore', () => {
  it('of_OtherConversation_NullAndKept', async () => {
    const test = setUp();
    const store = await test.load();
    await store.save('row-1', FIRST);

    expect(store.of('row-1', 'host-b')).toBeNull();
    expect(store.of('row-2', 'host-a')).toBeNull();
    expect(store.of('row-1', 'host-a')).toEqual(FIRST);
  });

  it('save_ThenLoad_ReadsBack', async () => {
    const test = setUp();
    const store = await test.load();
    await store.save('row-1', FIRST);
    await store.save('row-2', SECOND);
    await store.save('row-3', FIRST);
    await store.drop('row-3');

    const loaded = await test.load();

    expect(loaded.of('row-1', 'host-a')).toEqual(FIRST);
    expect(loaded.of('row-2', 'host-c')).toEqual(SECOND);
    expect(loaded.of('row-3', 'host-a')).toBeNull();
    expect(test.logged).toEqual([]);
  });

  it('drop_NothingHeld_WritesNothing', async () => {
    const test = setUp();
    const store = await test.load();

    await store.drop('row-1');

    await expect(test.data.stat(FILE)).resolves.toBeNull();
  });

  it.each([
    { file: 'missing', text: null, expected: null, logged: [] },
    {
      file: 'one bad item',
      text: JSON.stringify({
        'row-bad': { ...FIRST, size: 'big' },
        'row-1': FIRST,
      }),
      expected: FIRST,
      logged: [expect.stringContaining('row-bad')],
    },
    {
      file: 'not JSON',
      text: '{oops',
      expected: null,
      logged: [expect.stringContaining(FILE)],
    },
  ])('load_File_Reads: $file', async (row) => {
    const test = setUp();
    if (row.text !== null) {
      await test.data.write(FILE, row.text);
    }

    const store = await test.load();

    expect(store.of('row-1', 'host-a')).toEqual(row.expected);
    expect(store.of('row-bad', 'host-a')).toBeNull();
    expect(test.logged).toEqual(row.logged);
  });

  it.each(['{oops', '[]'])(
    'save_AfterUnreadableLoad_LeavesTheFile: %s',
    async (text) => {
      const test = setUp();
      await test.data.write(FILE, text);
      const store = await test.load();

      await store.save('row-1', FIRST);

      expect(store.of('row-1', 'host-a')).toEqual(FIRST);
      await expect(test.data.read(FILE)).resolves.toBe(text);
    },
  );

  it('save_WriteFails_ResolvesAndLogs', async () => {
    const test = setUp();
    const store = await test.load();
    test.data.write = () => Promise.reject(new Error('disk full'));

    await store.save('row-1', FIRST);

    expect(store.of('row-1', 'host-a')).toEqual(FIRST);
    expect(test.logged).toEqual([expect.stringContaining('disk full')]);
  });

  it('save_Twice_WritesInOrder', async () => {
    const test = setUp();
    const store = await test.load();
    const firstWrite = deferred<void>();
    const write = test.data.write.bind(test.data);
    const started: string[] = [];
    test.data.write = async (path, text) => {
      started.push(text);
      if (started.length === 1) {
        await firstWrite.promise;
      }
      await write(path, text);
    };

    const first = store.save('row-1', FIRST);
    const second = store.save('row-1', SECOND);
    expect(store.of('row-1', 'host-c')).toEqual(SECOND);
    await new Promise((resolve) => setImmediate(resolve));
    expect(started).toHaveLength(1);
    firstWrite.resolve();
    await Promise.all([first, second]);

    expect(started).toHaveLength(2);
    await expect(test.saved()).resolves.toEqual({ 'row-1': SECOND });
  });
});
