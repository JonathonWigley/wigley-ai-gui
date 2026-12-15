import { describe, expect, it } from 'vitest';
import type { CardId, CardMove, Initiative } from '../contract';
import {
  createCompletionNotice,
  type CompletionNoticeDeps,
  installNeededOf,
} from './completion-notice';

const WORKER = 'row-w';
const MANAGER = 'row-m';
const I29 = 'managers/I29';
const I30 = 'managers/I30';
const RESULT = 'Status: done\nYou need to: nothing\nCommits: a1b2 (pushed)';
const INSTALL_RESULT =
  'Status: done\nYou need to: review the copy; install Auri 1.79.0\nCommits: a1b2 (pushed)';

function card(id: CardId, overrides: Partial<Initiative> = {}): Initiative {
  return {
    id,
    text: 'fix the dock',
    title: null,
    state: 'in progress',
    open: true,
    owner: null,
    waits: null,
    updated: '2026-12-14T10:00:00.000Z',
    rows: [WORKER],
    until: null,
    origin: null,
    closed: null,
    unrouted: false,
    ...overrides,
  };
}

const CARDS: ReadonlyMap<CardId, Initiative> = new Map([
  [I29, card(I29, { title: 'Dock fix' })],
  [I30, card(I30, { title: 'Dock copy' })],
]);

// A notice over `cards`, recording each post, mark, board apply and log line in call order; `fail` names the step
// that throws (or, for `apply`, rejects).
function setup(
  options: {
    cards?: ReadonlyMap<CardId, Initiative>;
    fail?: 'post' | 'mark' | 'apply';
  } = {},
) {
  const cards = options.cards ?? CARDS;
  const posts: { row: string; text: string }[] = [];
  const marks: string[] = [];
  const moves: CardMove[][] = [];
  const logs: string[] = [];
  const steps: string[] = [];
  const deps: CompletionNoticeDeps = {
    initiative: (id) => cards.get(id),
    workerTitle: (row) => (row === WORKER ? 'Dock worker' : row),
    post: (row, text) => {
      steps.push('post');
      if (options.fail === 'post') {
        throw new Error('chat gone');
      }
      posts.push({ row, text });
    },
    mark: (row) => {
      steps.push('mark');
      if (options.fail === 'mark') {
        throw new Error('row gone');
      }
      marks.push(row);
    },
    board: {
      apply: async (applied) => {
        steps.push('apply');
        if (options.fail === 'apply') {
          throw new Error('intake failed');
        }
        moves.push([...applied]);
      },
    },
    log: (line) => logs.push(line),
  };
  return {
    notice: createCompletionNotice(deps),
    posts,
    marks,
    moves,
    logs,
    steps,
  };
}

describe('createCompletionNotice', () => {
  // Breaks if a result posts without a manager, a linked card or a full push, if the mark or the install move is
  // dropped, or if the install card opens on a card other than the first.
  it.each<{
    case: string;
    managerRow: string | undefined;
    cards: CardId[];
    pushed: boolean;
    text: string;
    posts: { row: string; text: string }[];
    marks: string[];
    moves: CardMove[][];
  }>([
    {
      case: 'linked, pushed',
      managerRow: MANAGER,
      cards: [I29],
      pushed: true,
      text: RESULT,
      posts: [
        {
          row: MANAGER,
          text: 'Finished: Dock fix (managers/I29) — Dock worker.\nStatus: done',
        },
      ],
      marks: [MANAGER],
      moves: [],
    },
    {
      case: 'not pushed',
      managerRow: MANAGER,
      cards: [I29],
      pushed: false,
      text: INSTALL_RESULT,
      posts: [],
      marks: [],
      moves: [],
    },
    {
      case: 'no cards',
      managerRow: MANAGER,
      cards: [],
      pushed: true,
      text: INSTALL_RESULT,
      posts: [],
      marks: [],
      moves: [],
    },
    {
      case: 'no manager',
      managerRow: undefined,
      cards: [I29],
      pushed: true,
      text: INSTALL_RESULT,
      posts: [],
      marks: [],
      moves: [],
    },
    {
      case: 'with an install item',
      managerRow: MANAGER,
      cards: [I29, I30],
      pushed: true,
      text: INSTALL_RESULT,
      posts: [
        {
          row: MANAGER,
          text:
            'Finished: Dock fix (managers/I29); Dock copy (managers/I30) — Dock worker.\n' +
            'Status: done\n' +
            'An install card waits on you: install Auri 1.79.0.',
        },
      ],
      marks: [MANAGER],
      moves: [[{ card: I29, kind: 'install', text: 'install Auri 1.79.0' }]],
    },
  ])(
    'result_PostsOnlyForAPushedResultOfALinkedWorker: $case',
    async ({ managerRow, cards, pushed, text, ...expected }) => {
      const { notice, posts, marks, moves } = setup();

      await notice.result(WORKER, { text, pushed, managerRow, cards });

      expect({ posts, marks, moves }).toEqual(expected);
    },
  );

  // Breaks if a rejected install move escapes the notice or goes unlogged.
  it('result_AnInstallCardThatFailsIsLogged', async () => {
    const { notice, posts, marks, logs } = setup({ fail: 'apply' });

    await notice.result(WORKER, {
      text: INSTALL_RESULT,
      pushed: true,
      managerRow: MANAGER,
      cards: [I29],
    });

    expect(posts).toHaveLength(1);
    expect(marks).toEqual([MANAGER]);
    expect(logs).toEqual([
      expect.stringContaining(
        'completion notice: install card from managers/I29 not opened:',
      ),
    ]);
  });

  // Breaks if a throw of one step skips the steps after it, or goes unlogged.
  it.each<{ fail: 'post' | 'mark'; log: string }>([
    { fail: 'post', log: 'completion notice: not posted to row-m: ' },
    { fail: 'mark', log: 'completion notice: row-m not marked: ' },
  ])('result_EachStepIsGuarded: $fail throws', async ({ fail, log }) => {
    const { notice, logs, steps } = setup({ fail });

    await notice.result(WORKER, {
      text: INSTALL_RESULT,
      pushed: true,
      managerRow: MANAGER,
      cards: [I29],
    });

    expect({ steps, logs }).toEqual({
      steps: ['post', 'mark', 'apply'],
      logs: [expect.stringContaining(log)],
    });
  });

  // Breaks if a closed card gets an install card, or the notice still names one it did not open.
  it.each<{
    case: string;
    source: Initiative | undefined;
    installs: boolean;
  }>([
    { case: 'in progress', source: card(I29), installs: true },
    {
      case: 'done',
      source: card(I29, { state: 'done', open: false }),
      installs: false,
    },
    { case: 'undefined', source: undefined, installs: true },
  ])(
    'result_InstallCardOnlyForAnOpenCard: $case',
    async ({ source, installs }) => {
      const { notice, posts, moves } = setup({
        cards: new Map(source === undefined ? [] : [[I29, source]]),
      });

      await notice.result(WORKER, {
        text: INSTALL_RESULT,
        pushed: true,
        managerRow: MANAGER,
        cards: [I29],
      });

      expect({
        moved: moves.length > 0,
        installLine: posts[0]?.text.includes('An install card waits on you'),
      }).toEqual({ moved: installs, installLine: installs });
    },
  );

  // Breaks if a card's label loses its title, cuts its text at the wrong length, drops an unknown card's id, joins
  // cards wrongly, or the summary line is not the first non-blank line cut to its length.
  it.each<{
    case: string;
    cards: [CardId, Initiative | undefined][];
    text: string;
    expected: string;
  }>([
    {
      case: 'a titled card',
      cards: [[I29, card(I29, { title: 'Dock fix' })]],
      text: 'Status: done',
      expected:
        'Finished: Dock fix (managers/I29) — Dock worker.\nStatus: done',
    },
    {
      case: 'an untitled card with 70 characters of text',
      cards: [[I29, card(I29, { text: 'a'.repeat(70) })]],
      text: 'Status: done',
      expected: `Finished: ${'a'.repeat(59)}… (managers/I29) — Dock worker.\nStatus: done`,
    },
    {
      case: 'an unknown card',
      cards: [[I29, undefined]],
      text: 'Status: done',
      expected: 'Finished: managers/I29 — Dock worker.\nStatus: done',
    },
    {
      case: 'two cards',
      cards: [
        [I29, card(I29, { title: 'Dock fix' })],
        [I30, card(I30, { title: 'Dock copy' })],
      ],
      text: 'Status: done',
      expected:
        'Finished: Dock fix (managers/I29); Dock copy (managers/I30) — Dock worker.\nStatus: done',
    },
    {
      case: 'a blank result text',
      cards: [[I29, card(I29, { title: 'Dock fix' })]],
      text: ' \n\n',
      expected: 'Finished: Dock fix (managers/I29) — Dock worker.',
    },
    {
      case: 'a 250-character first line after a blank one',
      cards: [[I29, card(I29, { title: 'Dock fix' })]],
      text: `\n  ${'b'.repeat(250)}\nStatus: done`,
      expected: `Finished: Dock fix (managers/I29) — Dock worker.\n${'b'.repeat(199)}…`,
    },
  ])(
    'completionText_LabelsEachCard: $case',
    async ({ cards, text, expected }) => {
      const known = new Map(
        cards.filter(
          (entry): entry is [CardId, Initiative] => entry[1] !== undefined,
        ),
      );
      const { notice, posts } = setup({ cards: known });

      await notice.result(WORKER, {
        text,
        pushed: true,
        managerRow: MANAGER,
        cards: cards.map(([id]) => id),
      });

      expect(posts.map((post) => post.text)).toEqual([expected]);
    },
  );
});

describe('installNeededOf', () => {
  // Breaks if the label is matched case-sensitively, a list or bold mark hides it, a non-first install item wins,
  // `installer` counts as `install`, or a line other than `You need to:` is read.
  it.each<{ text: string; expected: string | null }>([
    {
      text: 'You need to: install Auri 1.79.0',
      expected: 'install Auri 1.79.0',
    },
    {
      text: '- **You need to:** review the copy; Install the app from main ',
      expected: 'Install the app from main',
    },
    { text: 'you NEED to: install x; install y', expected: 'install x' },
    { text: 'You need to: nothing', expected: null },
    { text: 'You need to: run the installer', expected: null },
    { text: 'You need to: installer check', expected: null },
    { text: 'Install needed: x', expected: null },
    { text: 'Status: done\nYou need to: install x', expected: 'install x' },
  ])('installNeededOf_ReadsTheYouNeedToLine: $text', ({ text, expected }) => {
    expect(installNeededOf(text)).toBe(expected);
  });
});
