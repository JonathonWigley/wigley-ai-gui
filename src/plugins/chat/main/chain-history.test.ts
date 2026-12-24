import { describe, expect, it } from 'vitest';
import { type ChatEntry, MAIN_AGENT_ID } from '../../../contracts/agent';
import type { CarriedSwap, NoteSpan } from './carried-conversations';
import { chainHistory, withHistoryAhead } from './chain-history';

const CARRIED =
  '[carry-over v1 row row-1]\n**Note**\n[end of the carried text]';
const IMAGE = { mediaType: 'image/png', data: 'iVBORw0K' };

function swapOf(from: string, to: string): CarriedSwap {
  return {
    from,
    to,
    at: 1000,
    line: {
      beforeTokens: 202_000,
      afterTokens: 29_000,
      reason: 'auto',
      durationMs: 9000,
      path: `/carried/${to}.md`,
    },
  };
}

function reply(id: string, at = 1000): ChatEntry {
  return {
    kind: 'assistant',
    id,
    at,
    agentId: MAIN_AGENT_ID,
    text: `text of ${id}`,
    streaming: false,
    raw: [],
  };
}

// `entry` as the last its process or conversation wrote, whose turn so ended.
function ended(entry: ChatEntry): ChatEntry {
  return { ...entry, endsTurn: true };
}

function lineOf(from: string, to: string, afterTokens = 29_000): ChatEntry {
  const { at, line } = swapOf(from, to);
  return {
    kind: 'restart',
    id: `restart:${to}`,
    at,
    ...line,
    afterTokens,
    raw: [],
  };
}

function setUp(
  saved: Record<string, ChatEntry[]>,
  spans: readonly NoteSpan[] = [],
) {
  const reads: [string, number | null][] = [];
  return {
    reads,
    history: (
      chain: readonly CarriedSwap[],
      hostSessionId: string,
      before: number | null = null,
    ) =>
      chainHistory(
        chain,
        hostSessionId,
        before,
        (id, cut) => {
          reads.push([id, cut]);
          return Promise.resolve(saved[id]);
        },
        (id) => spans.filter((span) => span.hostSessionId === id),
      ),
  };
}

describe('chainHistory', () => {
  it.each<{
    given: string;
    chain: CarriedSwap[];
    lastPart: ChatEntry[];
    expected: ChatEntry[];
  }>([
    {
      given: 'no swap',
      chain: [],
      lastPart: [reply('c1'), reply('c2')],
      expected: [reply('c1'), ended(reply('c2'))],
    },
    {
      given: 'one swap',
      chain: [swapOf('b', 'c')],
      lastPart: [reply('c1')],
      expected: [ended(reply('b1')), lineOf('b', 'c'), ended(reply('c1'))],
    },
    {
      given: 'two swaps',
      chain: [swapOf('a', 'b'), swapOf('b', 'c')],
      lastPart: [reply('c1')],
      expected: [
        reply('a1'),
        ended(reply('a2')),
        lineOf('a', 'b'),
        ended(reply('b1')),
        lineOf('b', 'c'),
        ended(reply('c1')),
      ],
    },
    {
      given: 'an empty last part',
      chain: [swapOf('b', 'c')],
      lastPart: [],
      expected: [ended(reply('b1')), lineOf('b', 'c')],
    },
  ])(
    'chainHistory_Chain_InOrderWithLines: $given',
    async ({ chain, lastPart, expected }) => {
      const test = setUp({
        a: [reply('a1'), reply('a2')],
        b: [reply('b1')],
        c: lastPart,
      });

      expect(await test.history(chain, 'c')).toEqual(expected);
    },
  );

  it('chainHistory_Before_OnlyTheLast', async () => {
    const test = setUp({ a: [], b: [], c: [] });

    await test.history([swapOf('a', 'b'), swapOf('b', 'c')], 'c', 5000);

    expect(test.reads).toEqual([
      ['a', null],
      ['b', null],
      ['c', 5000],
    ]);
  });

  it.each([
    { given: 'before', at: 1999, isShown: true },
    { given: 'at its start', at: 2000, isShown: false },
    { given: 'inside', at: 2500, isShown: false },
    { given: 'at its end', at: 3000, isShown: false },
    { given: 'after', at: 3001, isShown: true },
    { given: 'in a span of another conversation', at: 7000, isShown: true },
  ])('chainHistory_NoteSpan_LeftOut: $given', async ({ at, isShown }) => {
    const test = setUp({ a: [reply('a1', at)], b: [] }, [
      { hostSessionId: 'a', from: 2000, to: 3000 },
      { hostSessionId: 'b', from: 6000, to: 8000 },
    ]);

    const entries = await test.history([swapOf('a', 'b')], 'b');

    expect(entries.some(({ id }) => id === 'a1')).toBe(isShown);
  });

  it.each<{
    given: string;
    text: string;
    images: (typeof IMAGE)[];
    shownTexts: string[];
  }>([
    {
      given: 'text after it',
      text: `${CARRIED}\n\nfix it`,
      images: [],
      shownTexts: ['fix it'],
    },
    { given: 'nothing after it', text: CARRIED, images: [], shownTexts: [] },
    {
      given: 'nothing but an image',
      text: CARRIED,
      images: [IMAGE],
      shownTexts: [''],
    },
  ])(
    'chainHistory_CarriedText_Cut: $given',
    async ({ text, images, shownTexts }) => {
      const first = {
        kind: 'user' as const,
        id: 'b1',
        at: 1000,
        text,
        images,
        delivery: null,
        raw: [{ text }],
      };
      const test = setUp({ a: [], b: [first] });

      const entries = await test.history([swapOf('a', 'b')], 'b');

      expect(entries).toEqual([
        lineOf('a', 'b'),
        ...shownTexts.map((shown) => ended({ ...first, text: shown })),
      ]);
    },
  );

  it('chainHistory_SameEntryId_BothKept', async () => {
    const test = setUp({
      a: [reply('one')],
      b: [reply('one'), reply('two')],
      c: [reply('two'), reply('three')],
    });

    const entries = await test.history(
      [swapOf('a', 'b'), swapOf('b', 'c')],
      'c',
    );

    expect(entries.map(({ id }) => id)).toEqual([
      'one',
      'restart:b',
      'b:one',
      'two',
      'restart:c',
      'c:two',
      'three',
    ]);
  });
});

describe('withHistoryAhead', () => {
  it('withHistoryAhead_ShownLine_OnceInTheHistorysPlace', () => {
    const history = [reply('a1'), lineOf('a', 'b')];
    const shown = [lineOf('a', 'b', 31_000), reply('b1'), lineOf('b', 'c')];

    expect(withHistoryAhead(history, shown)).toEqual([
      reply('a1'),
      lineOf('a', 'b', 31_000),
      reply('b1'),
      lineOf('b', 'c'),
    ]);
  });
});
