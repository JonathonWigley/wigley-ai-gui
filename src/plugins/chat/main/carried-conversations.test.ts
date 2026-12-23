import { describe, expect, it } from 'vitest';
import { createMemoryFiles } from '../../../shared/memory-files';
import {
  CARRIED_CONVERSATIONS_FILE,
  type CarriedSwap,
  type NoteSpan,
  createCarriedConversations,
} from './carried-conversations';

function swapOf(from: string, to: string, at = 1000): CarriedSwap {
  return {
    from,
    to,
    at,
    line: {
      beforeTokens: 202000,
      afterTokens: null,
      reason: 'auto',
      durationMs: 9000,
      path: `/carried/${to}.md`,
    },
  };
}

const NOTE_SPAN: NoteSpan = { hostSessionId: 'a', from: 100, to: 250 };

function setUp() {
  const data = createMemoryFiles();
  const logged: string[] = [];
  return {
    data,
    logged,
    carried: createCarriedConversations(data, (line) => logged.push(line)),
    saved: async (): Promise<unknown> =>
      JSON.parse(await data.read(CARRIED_CONVERSATIONS_FILE)),
  };
}

describe('createCarriedConversations', () => {
  it.each([
    { chain: 'none', swaps: [swapOf('x', 'y')], id: 'a', expected: [] },
    {
      chain: 'one',
      swaps: [swapOf('a', 'b')],
      id: 'b',
      expected: [swapOf('a', 'b')],
    },
    {
      chain: 'three',
      swaps: [swapOf('a', 'b'), swapOf('b', 'c'), swapOf('c', 'd')],
      id: 'd',
      expected: [swapOf('a', 'b'), swapOf('b', 'c'), swapOf('c', 'd')],
    },
    {
      chain: 'two swaps from one old conversation',
      swaps: [swapOf('a', 'b'), swapOf('b', 'c'), swapOf('b', 'd')],
      id: 'c',
      expected: [swapOf('a', 'b'), swapOf('b', 'c')],
    },
    {
      chain: 'a cycle',
      swaps: [swapOf('a', 'b'), swapOf('b', 'a')],
      id: 'a',
      expected: [swapOf('a', 'b'), swapOf('b', 'a')],
    },
  ])('chainOf_Conversation_OldestFirst: $chain', async (row) => {
    const test = setUp();
    for (const swap of row.swaps) {
      await test.carried.swapDone(swap);
    }

    expect(test.carried.chainOf(row.id)).toEqual(row.expected);
  });

  it.each([
    { given: 'not carried', swaps: [swapOf('x', 'y')], end: 'a' },
    { given: 'one', swaps: [swapOf('a', 'b')], end: 'b' },
    {
      given: 'three in a chain',
      swaps: [swapOf('a', 'b'), swapOf('b', 'c'), swapOf('c', 'd')],
      end: 'd',
    },
    {
      given: 'two swaps from one, the latest recorded first',
      swaps: [
        swapOf('a', 'late', 3000),
        swapOf('a', 'early', 2000),
        swapOf('late', 'end', 4000),
      ],
      end: 'end',
    },
    {
      given: 'a cycle',
      swaps: [swapOf('a', 'b'), swapOf('b', 'a')],
      end: 'b',
    },
  ])('endOf_Conversation_WhereItWent: $given', async ({ swaps, end }) => {
    const test = setUp();
    for (const swap of swaps) {
      await test.carried.swapDone(swap);
    }

    expect(test.carried.endOf('a')).toBe(end);
  });

  it.each([
    { file: 'missing', text: null, chain: [], spans: [], logged: [] },
    {
      file: 'valid',
      text: JSON.stringify({
        swaps: [swapOf('a', 'b'), swapOf('b', 'c')],
        noteSpans: [NOTE_SPAN],
      }),
      chain: [swapOf('a', 'b'), swapOf('b', 'c')],
      spans: [NOTE_SPAN],
      logged: [],
    },
    {
      file: 'one bad item among good ones',
      text: JSON.stringify({
        swaps: [
          swapOf('a', 'b'),
          { ...swapOf('x', 'y'), line: { reason: 'auto' } },
          swapOf('b', 'c'),
        ],
        noteSpans: [NOTE_SPAN],
      }),
      chain: [swapOf('a', 'b'), swapOf('b', 'c')],
      spans: [NOTE_SPAN],
      logged: [expect.stringContaining('1 item(s)')],
    },
    {
      file: 'not JSON',
      text: '{oops',
      chain: [],
      spans: [],
      logged: [expect.stringContaining(CARRIED_CONVERSATIONS_FILE)],
    },
  ])('load_File_Reads: $file', async (row) => {
    const test = setUp();
    if (row.text !== null) {
      await test.data.write(CARRIED_CONVERSATIONS_FILE, row.text);
    }

    await test.carried.load();

    expect(test.carried.chainOf('c')).toEqual(row.chain);
    expect(test.carried.noteSpansOf('a')).toEqual(row.spans);
    expect(test.logged).toEqual(row.logged);
  });

  it('swapDone_AfterUnreadableLoad_LeavesTheFile', async () => {
    const test = setUp();
    const text = '{"swaps": "x"}';
    await test.data.write(CARRIED_CONVERSATIONS_FILE, text);
    await test.carried.load();
    const loggedByLoad = test.logged.length;

    await test.carried.swapDone(swapOf('a', 'b'));

    expect(await test.data.read(CARRIED_CONVERSATIONS_FILE)).toBe(text);
    expect(test.carried.chainOf('b')).toEqual([swapOf('a', 'b')]);
    expect(test.logged).toHaveLength(loggedByLoad + 1);
  });

  it('swapDone_SameNewId_ReplacesTheItem', async () => {
    const test = setUp();
    await test.carried.swapDone(swapOf('a', 'b', 1000));
    await test.carried.swapDone(swapOf('x', 'b', 2000));

    expect(test.carried.chainOf('b')).toEqual([swapOf('x', 'b', 2000)]);
    expect(test.carried.isCarriedAway('a')).toBe(false);
    expect(await test.saved()).toEqual({
      swaps: [swapOf('x', 'b', 2000)],
      noteSpans: [],
    });
  });

  it('noteEnded_SameStart_ReplacesTheItem', async () => {
    const test = setUp();
    const laterEnd = { ...NOTE_SPAN, to: 400 };
    const laterNote = { ...NOTE_SPAN, from: 700, to: 900 };
    await test.carried.noteEnded(NOTE_SPAN);
    await test.carried.noteEnded(laterNote);
    await test.carried.noteEnded(laterEnd);

    expect(test.carried.noteSpansOf('a')).toEqual([laterEnd, laterNote]);
    expect(await test.saved()).toEqual({
      swaps: [],
      noteSpans: [laterEnd, laterNote],
    });
  });

  it('swapDone_WriteFails_ResolvesAndLogs', async () => {
    const test = setUp();
    const storeText = test.data.write;
    test.data.write = () => Promise.reject(new Error('disk full'));

    await test.carried.swapDone(swapOf('a', 'b'));

    expect(test.carried.chainOf('b')).toEqual([swapOf('a', 'b')]);
    expect(test.logged).toEqual([expect.stringContaining('disk full')]);

    test.data.write = storeText;
    await test.carried.swapDone(swapOf('b', 'c'));
    expect(await test.saved()).toEqual({
      swaps: [swapOf('a', 'b'), swapOf('b', 'c')],
      noteSpans: [],
    });
  });

  it.each([
    { id: 'a', role: 'the old one', expected: true },
    { id: 'b', role: 'the new one', expected: false },
    { id: 'x', role: 'one no swap names', expected: false },
  ])(
    'isCarriedAway_Conversation_OnlyTheOldOne: $role → $expected',
    async (row) => {
      const test = setUp();
      await test.carried.swapDone(swapOf('a', 'b'));

      expect(test.carried.isCarriedAway(row.id)).toBe(row.expected);
    },
  );
});
