import { describe, expect, it } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import { loadNoteStates, NOTE_STATE_FILE, type NoteState } from './note-state';

const READY: NoteState = {
  hostSessionId: 'host-a',
  isReady: true,
  reason: 'auto',
  failures: 0,
};
const FAILED_TWICE: NoteState = {
  hostSessionId: 'host-c',
  isReady: false,
  reason: 'restart',
  failures: 2,
};

function setUp() {
  const data = createMemoryFiles();
  const logged: string[] = [];
  return {
    data,
    logged,
    load: () => loadNoteStates(data, (line) => logged.push(line)),
    saved: async (): Promise<unknown> =>
      JSON.parse(await data.read(NOTE_STATE_FILE)),
  };
}

describe('loadNoteStates', () => {
  it('of_OtherConversation_NullAndKept', async () => {
    const test = setUp();
    const states = await test.load();
    await states.save('row-1', READY);

    expect(states.of('row-1', 'host-b')).toBeNull();
    expect(states.of('row-2', 'host-a')).toBeNull();
    expect(states.of('row-1', 'host-a')).toEqual(READY);
  });

  it('save_ThenLoad_ReadsBack', async () => {
    const test = setUp();
    const states = await test.load();
    await states.save('row-1', READY);
    await states.save('row-2', FAILED_TWICE);
    await states.save('row-3', READY);
    await states.drop('row-3');

    const loaded = await test.load();

    expect(loaded.of('row-1', 'host-a')).toEqual(READY);
    expect(loaded.of('row-2', 'host-c')).toEqual(FAILED_TWICE);
    expect(loaded.of('row-3', 'host-a')).toBeNull();
    expect(test.logged).toEqual([]);
  });

  it.each([
    { file: 'missing', text: null, expected: null, logged: [] },
    {
      file: 'one bad item',
      text: JSON.stringify({
        'row-bad': { ...READY, failures: 'two' },
        'row-1': READY,
      }),
      expected: READY,
      logged: [expect.stringContaining('row-bad')],
    },
    {
      file: 'not JSON',
      text: '{oops',
      expected: null,
      logged: [expect.stringContaining(NOTE_STATE_FILE)],
    },
  ])('load_File_Reads: $file', async (row) => {
    const test = setUp();
    if (row.text !== null) {
      await test.data.write(NOTE_STATE_FILE, row.text);
    }

    const states = await test.load();

    expect(states.of('row-1', 'host-a')).toEqual(row.expected);
    expect(states.of('row-bad', 'host-a')).toBeNull();
    expect(test.logged).toEqual(row.logged);
  });

  it.each(['{oops', '[]'])(
    'save_AfterUnreadableLoad_LeavesTheFile: %s',
    async (text) => {
      const test = setUp();
      await test.data.write(NOTE_STATE_FILE, text);
      const states = await test.load();

      await states.save('row-1', READY);

      expect(states.of('row-1', 'host-a')).toEqual(READY);
      await expect(test.data.read(NOTE_STATE_FILE)).resolves.toBe(text);
    },
  );

  it('save_WriteFails_ResolvesAndLogs', async () => {
    const test = setUp();
    const states = await test.load();
    test.data.write = () => Promise.reject(new Error('disk full'));

    await states.save('row-1', READY);

    expect(states.of('row-1', 'host-a')).toEqual(READY);
    expect(test.logged).toEqual([expect.stringContaining('disk full')]);
  });

  it('save_Twice_WritesInOrder', async () => {
    const test = setUp();
    const states = await test.load();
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

    const first = states.save('row-1', READY);
    const second = states.save('row-1', FAILED_TWICE);
    expect(states.of('row-1', 'host-c')).toEqual(FAILED_TWICE);
    await new Promise((resolve) => setImmediate(resolve));
    expect(started).toHaveLength(1);
    firstWrite.resolve();
    await Promise.all([first, second]);

    expect(started).toHaveLength(2);
    await expect(test.saved()).resolves.toEqual({ 'row-1': FAILED_TWICE });
  });
});
