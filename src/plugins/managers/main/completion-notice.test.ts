import { describe, expect, it } from 'vitest';
import type { CardId, Initiative } from '../contract';
import type { WriteOutcome } from './board-writer';
import type { CardEvent } from './card-sync';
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

const flush = () => new Promise<void>((settle) => setImmediate(settle));

function card(id: CardId, overrides: Partial<Initiative> = {}): Initiative {
  return {
    id,
    text: 'fix the dock',
    title: null,
    state: 'in progress',
    open: true,
    owner: null,
    waits: [],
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

// A notice over `cards`, recording each post, mark, sync event and log line in call order; `fail` names the step
// that throws, and each event resolves with `outcome`, or never when it is `never`.
function setup(
  options: {
    cards?: ReadonlyMap<CardId, Initiative>;
    fail?: 'post' | 'mark';
    outcome?: WriteOutcome | 'never';
  } = {},
) {
  const cards = options.cards ?? CARDS;
  const outcome: WriteOutcome | 'never' = options.outcome ?? {
    kind: 'written',
    card: I29,
  };
  const posts: { row: string; text: string }[] = [];
  const marks: string[] = [];
  const events: CardEvent[] = [];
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
    sync: {
      event: (move) => {
        steps.push('event');
        events.push(move);
        return outcome === 'never'
          ? new Promise<WriteOutcome>(() => {})
          : Promise.resolve(outcome);
      },
    },
    log: (line) => logs.push(line),
  };
  return {
    notice: createCompletionNotice(deps),
    posts,
    marks,
    events,
    logs,
    steps,
  };
}

describe('createCompletionNotice', () => {
  // Breaks if a result that closes no card posts, if the mark or the install event is dropped, or if the install card
  // opens on a card other than the first.
  it.each<{
    case: string;
    cards: CardId[];
    text: string;
    posts: { row: string; text: string }[];
    marks: string[];
    events: CardEvent[];
  }>([
    {
      case: 'one closing card',
      cards: [I29],
      text: RESULT,
      posts: [
        {
          row: MANAGER,
          text: 'Finished: Dock fix (managers/I29) — Dock worker.\nStatus: done',
        },
      ],
      marks: [MANAGER],
      events: [],
    },
    {
      case: 'no closing card',
      cards: [],
      text: INSTALL_RESULT,
      posts: [],
      marks: [],
      events: [],
    },
    {
      case: 'two closing cards with an install item',
      cards: [I29, I30],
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
      events: [{ card: I29, kind: 'install', text: 'install Auri 1.79.0' }],
    },
  ])(
    'result_PostsForTheClosingCards: $case',
    async ({
      cards,
      text,
      posts: expectedPosts,
      marks: expectedMarks,
      events: expectedEvents,
    }) => {
      const { notice, posts, marks, events } = setup();

      await notice.result(WORKER, { text, managerRow: MANAGER, cards });

      expect({ posts, marks, events }).toEqual({
        posts: expectedPosts,
        marks: expectedMarks,
        events: expectedEvents,
      });
    },
  );

  // Breaks if a throw of one step skips the steps after it, or goes unlogged.
  it.each<{ fail: 'post' | 'mark'; log: string }>([
    { fail: 'post', log: 'completion notice: not posted to row-m: ' },
    { fail: 'mark', log: 'completion notice: row-m not marked: ' },
  ])('result_EachStepIsGuarded: $fail throws', async ({ fail, log }) => {
    const { notice, logs, steps } = setup({ fail });

    await notice.result(WORKER, {
      text: INSTALL_RESULT,
      managerRow: MANAGER,
      cards: [I29],
    });

    expect({ steps, logs }).toEqual({
      steps: ['post', 'mark', 'event'],
      logs: [expect.stringContaining(log)],
    });
  });

  // Breaks if the install event goes before the notice, a `written` outcome logs, another outcome goes unlogged, a
  // result with no install item sends an event, or `result` waits on the install write.
  it.each<{
    case: string;
    text: string;
    outcome: WriteOutcome | 'never';
    steps: string[];
    logs: string[];
  }>([
    {
      case: 'written',
      text: INSTALL_RESULT,
      outcome: { kind: 'written', card: 'managers/I31' },
      steps: ['post', 'mark', 'event'],
      logs: [],
    },
    {
      case: 'unchanged',
      text: INSTALL_RESULT,
      outcome: { kind: 'unchanged', card: 'managers/I31' },
      steps: ['post', 'mark', 'event'],
      logs: ['completion notice: install card for managers/I29 unchanged'],
    },
    {
      case: 'refused',
      text: INSTALL_RESULT,
      outcome: { kind: 'refused', card: I29, reasons: ['card is closed'] },
      steps: ['post', 'mark', 'event'],
      logs: ['completion notice: install card for managers/I29 refused'],
    },
    {
      case: 'failed',
      text: INSTALL_RESULT,
      outcome: { kind: 'failed', error: 'intake exited 1' },
      steps: ['post', 'mark', 'event'],
      logs: ['completion notice: install card for managers/I29 failed'],
    },
    {
      case: 'not-yet',
      text: INSTALL_RESULT,
      outcome: { kind: 'not-yet', card: I29, reasons: ['card is newer'] },
      steps: ['post', 'mark', 'event'],
      logs: ['completion notice: install card for managers/I29 not-yet'],
    },
    {
      case: 'no install item',
      text: RESULT,
      outcome: { kind: 'written', card: 'managers/I31' },
      steps: ['post', 'mark'],
      logs: [],
    },
    {
      case: 'an install event that never resolves',
      text: INSTALL_RESULT,
      outcome: 'never',
      steps: ['post', 'mark', 'event'],
      logs: [],
    },
  ])(
    'result_OpensTheInstallCardAfterTheNotice ($case)',
    async ({ text, outcome, steps: expectedSteps, logs: expectedLogs }) => {
      const { notice, steps, logs } = setup({ outcome });

      await notice.result(WORKER, { text, managerRow: MANAGER, cards: [I29] });
      await flush();

      expect({ steps, logs }).toEqual({
        steps: expectedSteps,
        logs: expectedLogs,
      });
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
