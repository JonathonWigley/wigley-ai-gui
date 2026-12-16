import { describe, expect, it } from 'vitest';
import type { CardId } from '../contract';
import type { WriteOutcome } from './board-writer';
import type { CardEvent, EventTry } from './card-sync';
import {
  closesCards,
  createResultCards,
  installNeededOf,
  type ResultCardsDeps,
} from './result-cards';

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

function close(id: CardId): CardEvent {
  return { card: id, kind: 'close', evidence: INSTALL_RESULT };
}

function install(id: CardId): CardEvent {
  return { card: id, kind: 'install', text: 'install Auri 1.79.0' };
}

// Result cards recording each sync event and log line in call order; `stopping` is the app's stop. Each close tries
// as `closes` scripts for its card, `written` on its first try by default. Each install tries as `install` scripts,
// `written` on its first try by default. `held` names the cards whose ledger the sync holds.
function setup(
  options: {
    stopping?: true;
    closes?: ReadonlyMap<CardId, TriesScript>;
    install?: TriesScript;
    held?: readonly CardId[];
  } = {},
) {
  const installTries: TriesScript = options.install ?? [
    { kind: 'written', card: 'managers/I31' },
  ];
  const events: CardEvent[] = [];
  const logs: string[] = [];
  const steps: string[] = [];
  const deps: ResultCardsDeps = {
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
  return { resultCards: createResultCards(deps), events, logs, steps };
}

describe('createResultCards', () => {
  // Breaks if a close is not sent, the install card opens twice, on a card whose close was not written, or not on the
  // first written close.
  it.each<{
    case: string;
    cards: CardId[];
    text: string;
    // An outcome is the close's first try; `later` settles a `not-yet` first try.
    closes?: [CardId, WriteOutcome | { later: WriteOutcome }][];
    events: CardEvent[];
  }>([
    {
      case: 'one closing card',
      cards: [I29],
      text: RESULT,
      events: [{ card: I29, kind: 'close', evidence: RESULT }],
    },
    {
      case: 'no closing card',
      cards: [],
      text: INSTALL_RESULT,
      events: [],
    },
    {
      case: 'two closing cards with an install item',
      cards: [I29, I30],
      text: INSTALL_RESULT,
      events: [close(I29), close(I30), install(I29)],
    },
    {
      case: 'a close written on a later try, after the first-try close took the install',
      cards: [I29, I30],
      text: INSTALL_RESULT,
      closes: [[I29, { later: { kind: 'written', card: I29 } }]],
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
      events: [close(I29), close(I30), install(I29)],
    },
    {
      case: 'the first close unchanged, the install opening with the second',
      cards: [I29, I30],
      text: INSTALL_RESULT,
      closes: [[I29, { kind: 'unchanged', card: I29 }]],
      events: [close(I29), close(I30), install(I30)],
    },
    {
      case: 'a refused close',
      cards: [I29],
      text: INSTALL_RESULT,
      closes: [[I29, { kind: 'refused', card: I29, reasons: ['done'] }]],
      events: [close(I29)],
    },
  ])(
    'result_ClosesEachCardAndOpensTheInstallOnTheFirstWrittenClose: $case',
    async ({ cards, text, closes, events: expectedEvents }) => {
      const { resultCards, events } = setup({
        closes: new Map(
          (closes ?? []).map(([id, close]): [CardId, TriesScript] => [
            id,
            'later' in close ? [NOT_YET, close.later] : [close],
          ]),
        ),
      });

      await resultCards.result(WORKER, {
        text,
        managerRow: MANAGER,
        cards,
        close: true,
      });

      expect(events).toEqual(expectedEvents);
    },
  );

  // Breaks if a close written later or held for its ledger holds the first written close's install card, or `result`
  // resolves before it settles.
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
  ])('result_ResolvesOnceEveryCloseSettles ($case)', async ({ script, held }) => {
    let settleI29: (outcome: WriteOutcome) => void = () => undefined;
    const writtenI29 = new Promise<WriteOutcome>((resolve) => {
      settleI29 = resolve;
    });
    const { resultCards, events } = setup({
      closes: new Map([[I29, script(writtenI29)]]),
      held,
    });
    let isResolved = false;

    const result = resultCards
      .result(WORKER, {
        text: INSTALL_RESULT,
        managerRow: MANAGER,
        cards: [I29, I30],
        close: true,
      })
      .then(() => {
        isResolved = true;
      });
    await flush();
    const before = { events: [...events], isResolved };
    settleI29({ kind: 'written', card: I29 });
    await result;

    expect({ before, after: { events, isResolved } }).toEqual({
      before: {
        events: [close(I29), close(I30), install(I30)],
        isResolved: false,
      },
      after: {
        events: [close(I29), close(I30), install(I30)],
        isResolved: true,
      },
    });
  });

  // Breaks if a close written while the app stops opens the install card.
  it('result_OpensNoInstallCardWhileStopping', async () => {
    const { resultCards, steps } = setup({ stopping: true });

    await resultCards.result(WORKER, {
      text: INSTALL_RESULT,
      managerRow: MANAGER,
      cards: [I29],
      close: true,
    });
    await flush();

    expect(steps).toEqual(['close']);
  });

  // Breaks if a result that keeps its cards open sends a close, opens no install card for an install item, opens one
  // while the app stops, or opens one with no install item.
  it.each<{
    given: string;
    text: string;
    stopping?: true;
    events: CardEvent[];
  }>([
    {
      given: 'an install item',
      text: INSTALL_RESULT,
      events: [install(I29)],
    },
    {
      given: 'an install item while the app stops',
      text: INSTALL_RESULT,
      stopping: true,
      events: [],
    },
    { given: 'You need to: nothing', text: RESULT, events: [] },
  ])(
    'result_WithoutClose ($given)',
    async ({ text, stopping, events: expectedEvents }) => {
      const { resultCards, events } = setup({ stopping });

      await resultCards.result(WORKER, {
        text,
        managerRow: MANAGER,
        cards: [I29, I30],
        close: false,
      });
      await flush();

      expect(events).toEqual(expectedEvents);
    },
  );

  // Breaks if the install event goes before the close, a `written` outcome logs, another outcome goes unlogged, a try
  // before the last one logs, a result with no install item sends an event, or `result` waits on the install write.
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
      steps: ['close', 'install'],
      logs: [],
    },
    {
      case: 'unchanged',
      text: INSTALL_RESULT,
      install: { kind: 'unchanged', card: 'managers/I31' },
      steps: ['close', 'install'],
      logs: ['result cards: install card for managers/I29 unchanged'],
    },
    {
      case: 'refused',
      text: INSTALL_RESULT,
      install: { kind: 'refused', card: I29, reasons: ['card is closed'] },
      steps: ['close', 'install'],
      logs: ['result cards: install card for managers/I29 refused'],
    },
    {
      case: 'failed at the sync stop',
      text: INSTALL_RESULT,
      install: { kind: 'failed', error: 'card sync stopped' },
      steps: ['close', 'install'],
      logs: ['result cards: install card for managers/I29 failed'],
    },
    {
      case: 'written on a later try',
      text: INSTALL_RESULT,
      install: { later: { kind: 'written', card: 'managers/I31' } },
      steps: ['close', 'install'],
      logs: [],
    },
    {
      case: 'refused on a later try',
      text: INSTALL_RESULT,
      install: {
        later: { kind: 'refused', card: I29, reasons: ['card is closed'] },
      },
      steps: ['close', 'install'],
      logs: ['result cards: install card for managers/I29 refused'],
    },
    {
      case: 'no install item',
      text: RESULT,
      install: { kind: 'written', card: 'managers/I31' },
      steps: ['close'],
      logs: [],
    },
    {
      case: 'an install event that never resolves',
      text: INSTALL_RESULT,
      install: 'never',
      steps: ['close', 'install'],
      logs: [],
    },
  ])(
    'result_OpensTheInstallCardAfterTheClose ($case)',
    async ({
      text,
      install: outcome,
      steps: expectedSteps,
      logs: expectedLogs,
    }) => {
      const { resultCards, steps, logs } = setup({
        install:
          outcome === 'never'
            ? [new Promise<WriteOutcome>(() => {})]
            : 'later' in outcome
              ? [NOT_YET, outcome.later]
              : [outcome],
      });

      await resultCards.result(WORKER, {
        text,
        managerRow: MANAGER,
        cards: [I29],
        close: true,
      });
      await flush();

      expect({ steps, logs }).toEqual({
        steps: expectedSteps,
        logs: expectedLogs,
      });
    },
  );
});

describe('installNeededOf', () => {
  // Breaks if a non-first install item loses, `Install` is matched case-sensitively, `installer` counts as `install`,
  // or a line other than `You need to:` is read.
  it.each<{ text: string; expected: string | null }>([
    {
      text: 'You need to: install Auri 1.79.0',
      expected: 'install Auri 1.79.0',
    },
    {
      text: 'You need to: review the copy; Install the app from main ',
      expected: 'Install the app from main',
    },
    { text: 'You need to: install x; install y', expected: 'install x' },
    { text: 'You need to: nothing', expected: null },
    { text: 'You need to: run the installer', expected: null },
    { text: 'You need to: installer check', expected: null },
    { text: 'Install needed: x', expected: null },
    { text: 'Status: done\nYou need to: install x', expected: 'install x' },
  ])('installNeededOf_ReadsTheYouNeedToLine: $text', ({ text, expected }) => {
    expect(installNeededOf(text)).toBe(expected);
  });
});

describe('closesCards', () => {
  // Breaks if a status other than `done` closes, `done.` or a bold `done` does not, a `You need to:` other than
  // `nothing` or installs closes, one non-install item among installs is missed, or an absent label or empty value
  // closes.
  it.each<{ given: string; text: string; expected: boolean }>([
    {
      given: 'done, owing nothing',
      text: 'Status: done — x\nYou need to: nothing',
      expected: true,
    },
    {
      given: 'done alone, owing nothing.',
      text: 'Status: done\nYou need to: nothing.',
      expected: true,
    },
    {
      given: 'a bold done',
      text: 'Status: **done** — x\nYou need to: nothing',
      expected: true,
    },
    {
      given: 'done, owing one install',
      text: 'Status: done — x\nYou need to: install Auri 1.94.0',
      expected: true,
    },
    {
      given: 'done, owing two installs',
      text: 'Status: done — x\nYou need to: install A; install B',
      expected: true,
    },
    {
      given: 'done, owing an install and a /clear',
      text: 'Status: done — x\nYou need to: install A; /clear the worker',
      expected: false,
    },
    {
      given: 'done, owing a push approval',
      text: 'Status: done — x\nYou need to: approve the push',
      expected: false,
    },
    {
      given: 'partial',
      text: 'Status: partial — x\nYou need to: nothing',
      expected: false,
    },
    {
      given: 'blocked',
      text: 'Status: blocked — x\nYou need to: nothing',
      expected: false,
    },
    { given: 'no Status: line', text: 'You need to: nothing', expected: false },
    {
      given: 'no You need to: line',
      text: 'Status: done — x',
      expected: false,
    },
    {
      given: 'an empty You need to:',
      text: 'Status: done — x\nYou need to:',
      expected: false,
    },
  ])('closesCards_ReadsStatusAndYouNeedTo ($given)', ({ text, expected }) => {
    expect(closesCards(text)).toBe(expected);
  });
});
