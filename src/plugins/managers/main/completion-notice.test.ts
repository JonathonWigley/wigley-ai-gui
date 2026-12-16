import { describe, expect, it } from 'vitest';
import type { CardId, Initiative } from '../contract';
import type { WriteOutcome } from './board-writer';
import type { CardEvent, EventTry } from './card-sync';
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

const NOT_YET: WriteOutcome = {
  kind: 'not-yet',
  card: I29,
  reasons: ['the item changed since it was read'],
};

// One outcome or promised outcome per try, the last settling the event.
type TriesScript = readonly (WriteOutcome | Promise<WriteOutcome>)[];

// The sender's stream of `script`, each try heard once its outcome settles.
async function* triesOf(script: TriesScript): AsyncGenerator<EventTry> {
  for (const [at, outcome] of script.entries()) {
    yield {
      outcome: await outcome,
      isFirst: at === 0,
      isLast: at === script.length - 1,
    };
  }
}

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
    route: null,
    rank: null,
    ...overrides,
  };
}

const CARDS: ReadonlyMap<CardId, Initiative> = new Map([
  [I29, card(I29, { title: 'Dock fix' })],
  [I30, card(I30, { title: 'Dock copy' })],
]);

function close(id: CardId): CardEvent {
  return { card: id, kind: 'close', evidence: INSTALL_RESULT };
}

function install(id: CardId): CardEvent {
  return { card: id, kind: 'install', text: 'install Auri 1.79.0' };
}

// A notice over `cards`, recording each post, mark, sync event and log line in call order; `fail` names the step
// that throws, and `stopping` is the app's stop. Each close tries as `closes` scripts for its card, `written` on its
// first try by default. Each install tries as `install` scripts, `written` on its first try by default. `held` names
// the cards whose ledger the sync holds.
function setup(
  options: {
    cards?: ReadonlyMap<CardId, Initiative>;
    fail?: 'post' | 'mark';
    stopping?: true;
    closes?: ReadonlyMap<CardId, TriesScript>;
    install?: TriesScript;
    held?: readonly CardId[];
  } = {},
) {
  const cards = options.cards ?? CARDS;
  const installTries: TriesScript = options.install ?? [
    { kind: 'written', card: 'managers/I31' },
  ];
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
    isStopping: () => options.stopping === true,
    sync: {
      event: (move) => {
        steps.push(move.kind);
        events.push(move);
        if (move.kind === 'close') {
          return triesOf(
            options.closes?.get(move.card) ?? [
              { kind: 'written', card: move.card },
            ],
          );
        }
        return triesOf(installTries);
      },
      isLedgerHeld: (id) => options.held?.includes(id) === true,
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
  // Breaks if a close is not sent, a close not written posts, a written one does not, the closes written on their first
  // try post a line each, a later write joins the first-try line, the mark or the install event is dropped, or the
  // install card opens twice, on a card whose close was not written, or not with the first line posted.
  it.each<{
    case: string;
    cards: CardId[];
    text: string;
    // An outcome is the close's first try; `later` settles a `not-yet` first try.
    closes?: [CardId, WriteOutcome | { later: WriteOutcome }][];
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
      events: [{ card: I29, kind: 'close', evidence: RESULT }],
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
            'An install card is being opened: install Auri 1.79.0.',
        },
      ],
      marks: [MANAGER],
      events: [close(I29), close(I30), install(I29)],
    },
    {
      case: 'a close written on a later try, after the first-try line took the install',
      cards: [I29, I30],
      text: INSTALL_RESULT,
      closes: [[I29, { later: { kind: 'written', card: I29 } }]],
      posts: [
        {
          row: MANAGER,
          text:
            'Finished: Dock copy (managers/I30) — Dock worker.\n' +
            'Status: done\n' +
            'An install card is being opened: install Auri 1.79.0.',
        },
        {
          row: MANAGER,
          text: 'Finished: Dock fix (managers/I29) — Dock worker.\nStatus: done',
        },
      ],
      marks: [MANAGER, MANAGER],
      events: [close(I29), close(I30), install(I30)],
    },
    {
      case: 'the only written close on a later try, taking the install',
      cards: [I29, I30],
      text: INSTALL_RESULT,
      closes: [
        [I29, { later: { kind: 'written', card: I29 } }],
        [I30, { kind: 'unchanged', card: I30 }],
      ],
      posts: [
        {
          row: MANAGER,
          text:
            'Finished: Dock fix (managers/I29) — Dock worker.\n' +
            'Status: done\n' +
            'An install card is being opened: install Auri 1.79.0.',
        },
      ],
      marks: [MANAGER],
      events: [close(I29), close(I30), install(I29)],
    },
    {
      case: 'the first close unchanged, the install opening with the second',
      cards: [I29, I30],
      text: INSTALL_RESULT,
      closes: [[I29, { kind: 'unchanged', card: I29 }]],
      posts: [
        {
          row: MANAGER,
          text:
            'Finished: Dock copy (managers/I30) — Dock worker.\n' +
            'Status: done\n' +
            'An install card is being opened: install Auri 1.79.0.',
        },
      ],
      marks: [MANAGER],
      events: [close(I29), close(I30), install(I30)],
    },
    {
      case: 'a refused close',
      cards: [I29],
      text: RESULT,
      closes: [[I29, { kind: 'refused', card: I29, reasons: ['done'] }]],
      posts: [],
      marks: [],
      events: [{ card: I29, kind: 'close', evidence: RESULT }],
    },
  ])(
    'result_PostsOneLineForTheFirstTryAndOneForEachLaterWrite: $case',
    async ({
      cards,
      text,
      closes,
      posts: expectedPosts,
      marks: expectedMarks,
      events: expectedEvents,
    }) => {
      const { notice, posts, marks, events } = setup({
        closes: new Map(
          (closes ?? []).map(([id, close]): [CardId, TriesScript] => [
            id,
            'later' in close ? [NOT_YET, close.later] : [close],
          ]),
        ),
      });

      await notice.result(WORKER, { text, managerRow: MANAGER, cards });

      expect({ posts, marks, events }).toEqual({
        posts: expectedPosts,
        marks: expectedMarks,
        events: expectedEvents,
      });
    },
  );

  // Breaks if a close written later posts nothing, it or a close held for its ledger holds the first-try line and its
  // install card, or `result` resolves before it settles.
  it.each<{
    case: string;
    // I29's tries, `written` being its write once it settles.
    script: (written: Promise<WriteOutcome>) => TriesScript;
    held: CardId[];
  }>([
    {
      case: 'written on a later try',
      script: (written) => [NOT_YET, written],
      held: [],
    },
    {
      case: 'held for its unreadable ledger',
      script: (written) => [written],
      held: [I29],
    },
  ])(
    'result_PostsAWrittenCloseWhenItSettles ($case)',
    async ({ script, held }) => {
      let settleI29: (outcome: WriteOutcome) => void = () => undefined;
      const writtenI29 = new Promise<WriteOutcome>((resolve) => {
        settleI29 = resolve;
      });
      const { notice, posts, events } = setup({
        closes: new Map([[I29, script(writtenI29)]]),
        held,
      });
      let isResolved = false;

      const result = notice
        .result(WORKER, {
          text: INSTALL_RESULT,
          managerRow: MANAGER,
          cards: [I29, I30],
        })
        .then(() => {
          isResolved = true;
        });
      await flush();
      const before = {
        labels: posts.map(({ text }) => text),
        events: [...events],
        isResolved,
      };
      settleI29({ kind: 'written', card: I29 });
      await result;

      const batchLine =
        'Finished: Dock copy (managers/I30) — Dock worker.\n' +
        'Status: done\n' +
        'An install card is being opened: install Auri 1.79.0.';
      expect({ before, after: posts.map(({ text }) => text) }).toEqual({
        before: {
          labels: [batchLine],
          events: [close(I29), close(I30), install(I30)],
          isResolved: false,
        },
        after: [
          batchLine,
          'Finished: Dock fix (managers/I29) — Dock worker.\nStatus: done',
        ],
      });
    },
  );

  // Breaks if a close written while the app stops opens the install card or promises one, or posts no line or mark.
  it('result_OpensNoInstallCardWhileStopping', async () => {
    const { notice, posts, marks, steps } = setup({ stopping: true });

    await notice.result(WORKER, {
      text: INSTALL_RESULT,
      managerRow: MANAGER,
      cards: [I29],
    });
    await flush();

    expect({ posts, marks, steps }).toEqual({
      posts: [
        {
          row: MANAGER,
          text: 'Finished: Dock fix (managers/I29) — Dock worker.\nStatus: done',
        },
      ],
      marks: [MANAGER],
      steps: ['close', 'post', 'mark'],
    });
  });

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
      steps: ['close', 'post', 'mark', 'install'],
      logs: [expect.stringContaining(log)],
    });
  });

  // Breaks if the install event goes before the notice, a `written` outcome logs, another outcome goes unlogged, a
  // try before the last one logs, a result with no install item sends an event, or `result` waits on the install write.
  it.each<{
    case: string;
    text: string;
    // An outcome is the install's first try; `later` settles a `not-yet` first try.
    install: WriteOutcome | { later: WriteOutcome } | 'never';
    steps: string[];
    logs: string[];
  }>([
    {
      case: 'written',
      text: INSTALL_RESULT,
      install: { kind: 'written', card: 'managers/I31' },
      steps: ['close', 'post', 'mark', 'install'],
      logs: [],
    },
    {
      case: 'unchanged',
      text: INSTALL_RESULT,
      install: { kind: 'unchanged', card: 'managers/I31' },
      steps: ['close', 'post', 'mark', 'install'],
      logs: ['completion notice: install card for managers/I29 unchanged'],
    },
    {
      case: 'refused',
      text: INSTALL_RESULT,
      install: { kind: 'refused', card: I29, reasons: ['card is closed'] },
      steps: ['close', 'post', 'mark', 'install'],
      logs: ['completion notice: install card for managers/I29 refused'],
    },
    {
      case: 'failed at the sync stop',
      text: INSTALL_RESULT,
      install: { kind: 'failed', error: 'card sync stopped' },
      steps: ['close', 'post', 'mark', 'install'],
      logs: ['completion notice: install card for managers/I29 failed'],
    },
    {
      case: 'written on a later try',
      text: INSTALL_RESULT,
      install: { later: { kind: 'written', card: 'managers/I31' } },
      steps: ['close', 'post', 'mark', 'install'],
      logs: [],
    },
    {
      case: 'refused on a later try',
      text: INSTALL_RESULT,
      install: {
        later: { kind: 'refused', card: I29, reasons: ['card is closed'] },
      },
      steps: ['close', 'post', 'mark', 'install'],
      logs: ['completion notice: install card for managers/I29 refused'],
    },
    {
      case: 'no install item',
      text: RESULT,
      install: { kind: 'written', card: 'managers/I31' },
      steps: ['close', 'post', 'mark'],
      logs: [],
    },
    {
      case: 'an install event that never resolves',
      text: INSTALL_RESULT,
      install: 'never',
      steps: ['close', 'post', 'mark', 'install'],
      logs: [],
    },
  ])(
    'result_OpensTheInstallCardAfterTheNotice ($case)',
    async ({
      text,
      install: outcome,
      steps: expectedSteps,
      logs: expectedLogs,
    }) => {
      const { notice, steps, logs } = setup({
        install:
          outcome === 'never'
            ? [new Promise<WriteOutcome>(() => {})]
            : 'later' in outcome
              ? [NOT_YET, outcome.later]
              : [outcome],
      });

      await notice.result(WORKER, { text, managerRow: MANAGER, cards: [I29] });
      await flush();

      expect({ steps, logs }).toEqual({
        steps: expectedSteps,
        logs: expectedLogs,
      });
    },
  );

  // Breaks if a card's label loses its title, cuts its text at the wrong length, drops an unknown card's id, or the
  // summary line is not the first non-blank line cut to its length.
  it.each<{
    case: string;
    initiative: Initiative | undefined;
    text: string;
    expected: string;
  }>([
    {
      case: 'a titled card',
      initiative: card(I29, { title: 'Dock fix' }),
      text: 'Status: done',
      expected:
        'Finished: Dock fix (managers/I29) — Dock worker.\nStatus: done',
    },
    {
      case: 'an untitled card with 70 characters of text',
      initiative: card(I29, { text: 'a'.repeat(70) }),
      text: 'Status: done',
      expected: `Finished: ${'a'.repeat(59)}… (managers/I29) — Dock worker.\nStatus: done`,
    },
    {
      case: 'an unknown card',
      initiative: undefined,
      text: 'Status: done',
      expected: 'Finished: managers/I29 — Dock worker.\nStatus: done',
    },
    {
      case: 'a blank result text',
      initiative: card(I29, { title: 'Dock fix' }),
      text: ' \n\n',
      expected: 'Finished: Dock fix (managers/I29) — Dock worker.',
    },
    {
      case: 'a 250-character first line after a blank one',
      initiative: card(I29, { title: 'Dock fix' }),
      text: `\n  ${'b'.repeat(250)}\nStatus: done`,
      expected: `Finished: Dock fix (managers/I29) — Dock worker.\n${'b'.repeat(199)}…`,
    },
  ])(
    'completionText_LabelsTheCard: $case',
    async ({ initiative, text, expected }) => {
      const known = new Map<CardId, Initiative>(
        initiative === undefined ? [] : [[I29, initiative]],
      );
      const { notice, posts } = setup({ cards: known });

      await notice.result(WORKER, { text, managerRow: MANAGER, cards: [I29] });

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
