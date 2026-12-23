import { describe, expect, it } from 'vitest';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import type { EventData, SendResult } from '../../mailbox/contract';
import {
  type CardId,
  type CardMove,
  cardRefOf,
  type HeldWaits,
  type HeldWaitsKind,
  type Initiative,
} from '../contract';
import { initiativeOf } from '../contract.test-support';
import type { WriteOutcome } from './board-writer';
import {
  type CardEvent,
  createCardSync,
  type EventTries,
  type EventTry,
  type LedgerState,
} from './card-sync';
import type { WantsRecord } from './managers-store';

const flush = () => new Promise((settle) => setImmediate(settle));

const A = 'managers/I12';
const C = 'managers/I14';
// A card whose ledger no manager owns.
const X = 'auri/I3';
// A card on a ledger no read lists.
const G = 'gone/I4';
// A card under its domain's old name, and the same card under its folder's.
const H = 'harness/I5';
const F = 'auri-engine/I5';
const MANAGER = 'row-m';
// The one live worker of MANAGER.
const WORKER = 'w';
const REASONS = ['managers/I12 is done'];
const EVIDENCE = 'Pushed the fix.';
const REFUSED_LINE =
  'The card stays as the ledger holds it; reopen it or let it be.';
const UNREADABLE_REASON = 'intake show printed version 9';

const NONE: WantsRecord = {
  rows: {},
  unlinks: {},
  waits: {},
  clears: {},
  stops: {},
  plans: {},
  kept: {},
};

const NO_ITEMS: LedgerState = { kind: 'read', initiatives: [], asOf: 0 };

// One listed snapshot's items keyed by their card; a card it lacks reads as undefined.
type Reads = Readonly<Record<CardId, Initiative>>;

// The states a read lists over the read ledgers its items sit on, null dropping a ledger, and its aliases.
interface ReadOptions {
  states?: Readonly<Record<string, LedgerState | null>>;
  aliases?: Readonly<Record<string, string>>;
  // Every read ledger's `asOf`; left out, the read is as new as the last write, a failed one included.
  asOf?: number;
}

const UNREAD: ReadOptions = { states: { managers: { kind: 'unread' } } };
const UNREADABLE: ReadOptions = {
  states: { managers: { kind: 'unreadable', reason: UNREADABLE_REASON } },
};
const ALIAS = { harness: 'auri-engine' };

const SLOW = 'slow';

// A card sync over a store holding `saved`; each write answers the next of `script`, `written` on its own card once the
// script runs out.
function setUp(saved: WantsRecord = NONE) {
  const writes: CardMove[] = [];
  const script: (WriteOutcome | typeof SLOW)[] = [];
  const slowWrites: ReturnType<typeof deferred<WriteOutcome>>[] = [];
  const saves: WantsRecord[] = [];
  const sends: { to: readonly string[]; body: string; data: EventData }[] = [];
  const logs: string[] = [];
  const rereads: string[] = [];
  const fail = { save: false };
  const sync = createCardSync({
    writer: {
      write: (move) => {
        writes.push(move);
        const next = script.shift() ?? written(move.card);
        if (next !== SLOW) {
          return Promise.resolve(next);
        }
        const slowWrite = deferred<WriteOutcome>();
        slowWrites.push(slowWrite);
        return slowWrite.promise;
      },
    },
    store: {
      loadedWants: () => saved,
      saveWants: (wants) => {
        saves.push(wants);
        return fail.save
          ? Promise.reject(new Error('disk full'))
          : Promise.resolve();
      },
    },
    managerOf: (card) => (card.startsWith('auri/') ? null : MANAGER),
    isWorkerOf: (row, managerRow) => row === WORKER && managerRow === MANAGER,
    mailbox: {
      send: async (request): Promise<SendResult> => {
        if (request.data === null) {
          throw new Error('a plain mail, not an app event');
        }
        sends.push({ to: request.to, body: request.body, data: request.data });
        return { ok: true, id: sends.length, receipts: Promise.resolve([]) };
      },
    },
    reread: (ledger) => {
      rereads.push(ledger);
    },
    log: (line) => {
      logs.push(line);
    },
  });
  // Reads `reads` as one snapshot: `managers`, the one owned ledger, `auri` and each ledger an item sits on read, then
  // `options` over them.
  const read = async (reads: Reads, options: ReadOptions = {}) => {
    const ledgers = new Map<string, LedgerState>([
      ['managers', NO_ITEMS],
      ['auri', NO_ITEMS],
    ]);
    for (const item of Object.values(reads)) {
      const ledger = cardRefOf(item.id)?.ledger ?? '';
      const state = ledgers.get(ledger);
      const initiatives = state?.kind === 'read' ? state.initiatives : [];
      ledgers.set(ledger, {
        kind: 'read',
        initiatives: [...initiatives, item],
        asOf: 0,
      });
    }
    for (const [ledger, state] of Object.entries(options.states ?? {})) {
      if (state === null) {
        ledgers.delete(ledger);
      } else {
        ledgers.set(ledger, state);
      }
    }
    const asOf = options.asOf ?? sync.writesLanded();
    for (const [ledger, state] of ledgers) {
      if (state.kind === 'read') {
        ledgers.set(ledger, { ...state, asOf });
      }
    }
    sync.read({
      ledgers,
      aliases: new Map(Object.entries(options.aliases ?? {})),
      owned: new Set(['managers']),
    });
    await flush();
  };
  const forgetCalls = () => {
    writes.length = 0;
    saves.length = 0;
    sends.length = 0;
    logs.length = 0;
    rereads.length = 0;
  };
  return {
    sync,
    writes,
    script,
    slowWrites,
    saves,
    sends,
    logs,
    rereads,
    fail,
    read,
    forgetCalls,
  };
}

type Setup = ReturnType<typeof setUp>;

// One step of a scenario: a read or a want change, flushed.
type Step = (setup: Setup) => Promise<void>;

// The writes each step ran, in step order.
async function writesOfSteps(
  setup: Setup,
  steps: readonly Step[],
): Promise<CardMove[][]> {
  const perStep: CardMove[][] = [];
  for (const step of steps) {
    const before = setup.writes.length;
    await step(setup);
    perStep.push(setup.writes.slice(before));
  }
  return perStep;
}

function readsStep(item: Initiative, options?: ReadOptions): Step {
  return ({ read }) => read({ [item.id]: item }, options);
}

function changes(apply: (sync: Setup['sync']) => void): Step {
  return async ({ sync }) => {
    apply(sync);
    await flush();
  };
}

function answersOldestSlowWrite(outcome: WriteOutcome): Step {
  return async ({ slowWrites }) => {
    slowWrites.shift()?.resolve(outcome);
    await flush();
  };
}

function owedOf(record: WantsRecord = NONE): string[] {
  return [
    ...Object.entries(record.unlinks).flatMap(([row, cards]) =>
      cards.map(() => `unlink ${row}`),
    ),
    ...Object.values(record.clears)
      .flat()
      .map((kind) => `clear ${kind}`),
    ...Object.values(record.plans).map((folder) => `plan ${folder ?? 'none'}`),
  ];
}

async function triesOf(tries: EventTries): Promise<EventTry[]> {
  const records: EventTry[] = [];
  for await (const record of tries) {
    records.push(record);
  }
  return records;
}

function written(card: CardId): WriteOutcome {
  return { kind: 'written', card };
}

function unchanged(card: CardId): WriteOutcome {
  return { kind: 'unchanged', card };
}

function notYet(card: CardId): WriteOutcome {
  return { kind: 'not-yet', card, reasons: ['managers/I12 is captured'] };
}

function refused(card: CardId): WriteOutcome {
  return { kind: 'refused', card, reasons: REASONS };
}

// What the sync answers for a card it cannot write to any ledger.
function unknownLedger(reason: string): WriteOutcome {
  return { kind: 'refused', card: null, reasons: [reason] };
}

const FAILED: WriteOutcome = { kind: 'failed', error: 'intake timed out' };
const STOPPED: WriteOutcome = { kind: 'failed', error: 'card sync stopped' };
const STOPPED_TRY: EventTry = {
  outcome: STOPPED,
  isFirst: false,
  isLast: true,
};

function firstTry(outcome: WriteOutcome, isLast: boolean): EventTry {
  return { outcome, isFirst: true, isLast };
}

function laterTry(outcome: WriteOutcome, isLast: boolean): EventTry {
  return { outcome, isFirst: false, isLast };
}

function link(card: CardId, row: string): CardMove {
  return { card, kind: 'link', row };
}

function unlink(
  card: CardId,
  row: string,
  stopped: string | null = null,
): CardMove {
  return { card, kind: 'unlink', row, stopped };
}

function plan(card: CardId, folder: string | null): CardMove {
  return { card, kind: 'plan', folder };
}

function waits(card: CardId, want: HeldWaits): CardMove {
  return { card, kind: 'waits', waits: want };
}

function clear(card: CardId, kind: HeldWaitsKind): CardMove {
  return { card, kind: 'clearWaits', clears: kind };
}

function close(card: CardId): CardEvent {
  return { card, kind: 'close', evidence: EVIDENCE, cause: 'result' };
}

const REVIEW: HeldWaits = { kind: 'review', text: null };
const ANSWER: HeldWaits = { kind: 'answer', text: 'Q' };
const VERDICT_ANSWER: HeldWaits = {
  kind: 'answer',
  text: 'verdict disproved: m (s)',
};

function shown(
  card: CardId,
  fields: Partial<Pick<Initiative, 'rows' | 'waits' | 'updated' | 'plan'>> = {},
): Initiative {
  return initiativeOf({
    id: card,
    text: 'Fix the link',
    state: 'in progress',
    open: true,
    updated: '2026-12-15T09:00:00.000Z',
    ...fields,
  });
}

function refusal(
  card: CardId,
  move: string,
  reasons: readonly string[] = REASONS,
) {
  return {
    to: [MANAGER],
    body: [
      `The app could not ${move} on ${card}:`,
      ...reasons,
      REFUSED_LINE,
    ].join('\n'),
    data: { kind: 'card-refused', card, move, reasons },
  };
}

// A mailbox event to the manager, its body left out.
interface Mail {
  to: readonly string[];
  data: EventData;
}

function refusedMail(card: CardId, move: string, reason: string): Mail {
  return {
    to: [MANAGER],
    data: { kind: 'card-refused', card, move, reasons: [reason] },
  };
}

function unreadableMail(ledger: string): Mail {
  return {
    to: [MANAGER],
    data: { kind: 'ledger-unreadable', ledger, reason: UNREADABLE_REASON },
  };
}

function mailsOf(setup: Setup): Mail[] {
  return setup.sends.map(({ to, data }) => ({ to, data }));
}

async function started(setup: Setup) {
  setup.sync.start();
  await flush();
}

// A confirmed verdict event on `card`.
function verdictOn(card: CardId, measured: string, source: string): CardEvent {
  return {
    card,
    kind: 'verdict',
    verdict: { kind: 'confirmed', measured, source },
  };
}

const VERDICT = verdictOn(A, '2x', 'r.md');

describe('createCardSync', () => {
  // Breaks if a want change or an event writes before the wiring's restore and first reconcile are done, the start sends
  // anything ahead of the first read, or a waiting event goes out ahead of that read's wants.
  it('sync_HoldsEverythingUntilStart', async () => {
    const { sync, writes, read } = setUp();
    sync.link('w', [A]);
    const tries = sync.event(close(A));
    await read({ [A]: shown(A) });
    const before = [...writes];

    sync.start();
    await flush();
    const atStart = [...writes];
    await read({ [A]: shown(A) });

    expect({
      before,
      atStart,
      after: writes,
      tries: await triesOf(tries),
    }).toEqual({
      before: [],
      atStart: [],
      after: [link(A, 'w'), close(A)],
      tries: [firstTry(written(A), true)],
    });
  });

  // Breaks if a want change resends what the card's last read shows, writes before the first read, drops a pending
  // clear the last read predates, or resends a held move.
  it.each<{
    case: string;
    given: (setup: Setup) => void;
    // A read after the start, before the act.
    read?: Reads;
    act: (setup: Setup) => void;
    writes: CardMove[];
    isSaved: boolean;
  }>([
    {
      case: 'a want change before the first read sends nothing',
      given: ({ sync }) => sync.link('v', [A]),
      act: ({ sync }) => sync.link('w', [A]),
      writes: [],
      isSaved: true,
    },
    {
      case: 'a new link sends only what the last read lacks',
      given: ({ sync }) => sync.link('v', [A]),
      read: { [A]: shown(A, { rows: ['v'] }) },
      act: ({ sync }) => sync.link('w', [A]),
      writes: [link(A, 'w')],
      isSaved: true,
    },
    {
      case: 'an unlink of one card of two sends it with no line',
      given: ({ sync }) => sync.link('w', [A, C]),
      read: {
        [A]: shown(A, { rows: ['w'] }),
        [C]: shown(C, { rows: ['w'] }),
      },
      act: ({ sync }) => sync.unlink('w', [A]),
      writes: [unlink(A, 'w')],
      isSaved: true,
    },
    {
      case: 'a plan the last read shows another of',
      given: () => undefined,
      read: { [A]: shown(A, { plan: '/a' }) },
      act: ({ sync }) => sync.setPlan(A, '/b'),
      writes: [plan(A, '/b')],
      isSaved: true,
    },
    {
      case: 'a waits want the last read lacks',
      given: ({ sync }) => sync.link('w', [A]),
      read: { [A]: shown(A, { rows: ['w'] }) },
      act: ({ sync }) => sync.setWaits('stage', A, REVIEW),
      writes: [waits(A, REVIEW)],
      isSaved: true,
    },
    {
      case: 'an ended want sends its clear though the last read lacks the mark',
      given: ({ sync, script }) => {
        // The ledger held the mark already, so the read is not older than a write.
        script.push(unchanged(A));
        sync.link('w', [A]);
        sync.setWaits('stage', A, REVIEW);
      },
      read: { [A]: shown(A, { rows: ['w'] }) },
      act: ({ sync }) => sync.setWaits('stage', A, null),
      writes: [clear(A, 'review')],
      isSaved: true,
    },
    {
      case: "an ended form's answer clear is held while the last read shows a verdict's answer",
      given: ({ sync }) => {
        sync.link('w', [A]);
        sync.setWaits('managerForm', A, { kind: 'answer', text: 'Q' });
      },
      read: {
        [A]: shown(A, {
          rows: ['w'],
          waits: [
            {
              kind: 'answer',
              text: 'verdict disproved: keep, re-scope or drop',
            },
          ],
        }),
      },
      act: ({ sync }) => sync.setWaits('managerForm', A, null),
      writes: [],
      isSaved: true,
    },
    {
      case: 'a held not-yet move is not resent',
      given: ({ sync, script }) => {
        script.push(notYet(A));
        sync.link('w', [A]);
      },
      read: {},
      act: ({ sync }) => sync.setWaits('stage', A, REVIEW),
      writes: [waits(A, REVIEW)],
      isSaved: true,
    },
    {
      case: 'an equal want sends nothing',
      given: ({ sync }) => sync.setWaits('stage', A, REVIEW),
      act: ({ sync }) => sync.setWaits('stage', A, REVIEW),
      writes: [],
      isSaved: false,
    },
  ])('wantChange_SendsWhatTheLastReadLacks ($case)', async (row) => {
    const setup = setUp();
    row.given(setup);
    await started(setup);
    if (row.read !== undefined) {
      await setup.read(row.read);
    }
    setup.forgetCalls();

    row.act(setup);
    await flush();

    expect({ writes: setup.writes, isSaved: setup.saves.length > 0 }).toEqual({
      writes: row.writes,
      isSaved: row.isSaved,
    });
  });

  // Breaks if a ledger link is taken for a row that is no live worker of the manager or from a closed card, is missed
  // because the card was written since the read began, is not saved, or is written back to a ledger that already shows
  // it.
  it.each<{
    given: string;
    // The card `w` holds before the read, none by default.
    held?: CardId;
    row: string;
    open: boolean;
    cardsOf: CardId[];
    isSaved: boolean;
    // A write on the card lands after the read began, none by default.
    isWrittenSince?: boolean;
    // None by default.
    writes?: CardMove[];
  }>([
    {
      given: 'a card written since the read began',
      row: WORKER,
      open: true,
      cardsOf: [A],
      isSaved: true,
      isWrittenSince: true,
      writes: [link(A, WORKER)],
    },
    {
      given: 'a live worker of the manager on an open card',
      row: WORKER,
      open: true,
      cardsOf: [A],
      isSaved: true,
    },
    {
      given: 'a row that is no live worker of the manager',
      row: 'v',
      open: true,
      cardsOf: [],
      isSaved: false,
    },
    {
      given: 'a closed card',
      row: WORKER,
      open: false,
      cardsOf: [],
      isSaved: false,
    },
    {
      given: 'a card the wants already hold',
      held: A,
      row: WORKER,
      open: true,
      cardsOf: [A],
      isSaved: false,
    },
  ])('takeLedgerLinks_TakesOpenCardsOfLiveWorkers: $given', async (row) => {
    const setup = setUp();
    if (row.held !== undefined) {
      setup.sync.link(WORKER, [row.held]);
    }
    await started(setup);
    const card = { ...shown(A, { rows: [row.row] }), open: row.open };
    await setup.read({ [A]: card });
    if (row.isWrittenSince === true) {
      void setup.sync.event(verdictOn(A, 'm', 's'));
      await flush();
    }
    setup.forgetCalls();

    setup.sync.takeLedgerLinks(MANAGER, [card]);
    await flush();

    expect({
      cardsOf: setup.sync.cardsOf(row.row),
      isSaved: setup.saves.length > 0,
      writes: setup.writes,
    }).toEqual({
      cardsOf: row.cardsOf,
      isSaved: row.isSaved,
      writes: row.writes ?? [],
    });
  });

  // Breaks if the sync sends only on a want change, trusting the first answer over a read that lags it, or clears a
  // stray mark on a ledger this app's managers do not own.
  it.each<{
    case: string;
    // The card `w` is linked to, A by default.
    card?: CardId;
    reads: Reads[];
    writes: CardMove[][];
  }>([
    {
      case: 'a lagging read resends once, then the read shows it',
      reads: [{ [A]: shown(A) }, { [A]: shown(A, { rows: ['w'] }) }],
      writes: [[link(A, 'w')], []],
    },
    {
      case: 'a read still lagging resends again',
      reads: [{ [A]: shown(A) }, { [A]: shown(A) }],
      writes: [[link(A, 'w')], [link(A, 'w')]],
    },
    {
      case: 'a read showing the want sends nothing',
      reads: [{ [A]: shown(A, { rows: ['w'] }) }],
      writes: [[]],
    },
    {
      case: 'a stray mark of a held kind is cleared',
      reads: [
        {
          [A]: shown(A, {
            rows: ['w'],
            waits: [{ kind: 'review', text: 'R' }],
          }),
        },
      ],
      writes: [[clear(A, 'review')]],
    },
    {
      case: 'a held-kind mark on a card no want names is cleared, a pick left',
      reads: [
        {
          [A]: shown(A, { rows: ['w'] }),
          [C]: shown(C, { waits: [{ kind: 'review', text: 'R' }] }),
          [X]: shown(X, { waits: [{ kind: 'pick', text: 'P' }] }),
        },
      ],
      writes: [[clear(C, 'review')]],
    },
    {
      case: 'a card the read lacks is sent every move',
      reads: [{}],
      writes: [[link(A, 'w')]],
    },
    {
      case: 'a held-kind mark on a ledger no own manager owns is left',
      reads: [
        {
          [A]: shown(A, { rows: ['w'] }),
          [X]: shown(X, { waits: [{ kind: 'review', text: 'R' }] }),
        },
      ],
      writes: [[]],
    },
    {
      case: 'a stray mark on a wanted card of a ledger no own manager owns is left',
      card: X,
      reads: [
        {
          [X]: shown(X, {
            rows: ['w'],
            waits: [{ kind: 'answer', text: 'Q' }],
          }),
        },
      ],
      writes: [[]],
    },
  ])('read_ResendsWhatTheReadLacks ($case)', async (row) => {
    const setup = setUp();
    setup.sync.link('w', [row.card ?? A]);
    await started(setup);

    const writes: CardMove[][] = [];
    for (const reads of row.reads) {
      setup.forgetCalls();
      await setup.read(reads);
      writes.push([...setup.writes]);
    }

    expect(writes).toEqual(row.writes);
  });

  // Breaks if a card on an unread or unreadable ledger is written, its held writes never go out at the ledger's first
  // read, a failed event is resent to an unreadable ledger, a manager hears of an unread ledger or of one outage twice,
  // or a card on no listed ledger or with no card id is written rather than refused.
  it.each<{
    case: string;
    // Before the start.
    given?: (setup: Setup) => void;
    script?: WriteOutcome[];
    steps: Step[];
    writes: CardMove[][];
    sends: Mail[];
    logs?: string[];
    cards: CardId[];
  }>([
    {
      case: 'read: the card is sent what the read lacks',
      given: ({ sync }) => sync.link('w', [A]),
      steps: [({ read }) => read({})],
      writes: [[link(A, 'w')]],
      sends: [],
      cards: [A],
    },
    {
      case: 'unread: held with no notice, sent at the first read',
      given: ({ sync }) => sync.link('w', [A]),
      steps: [
        ({ read }) => read({}, UNREAD),
        ({ read }) => read({}, UNREAD),
        ({ read }) => read({}),
      ],
      writes: [[], [], [link(A, 'w')]],
      sends: [],
      cards: [A],
    },
    {
      case: 'unreadable: held with one notice, sent at the first read',
      given: ({ sync }) => sync.link('w', [A]),
      steps: [
        ({ read }) => read({}, UNREADABLE),
        ({ read }) => read({}, UNREADABLE),
        ({ read }) => read({}),
      ],
      writes: [[], [], [link(A, 'w')]],
      sends: [unreadableMail('managers')],
      cards: [A],
    },
    {
      case: 'unreadable: a want change keeps its pending unlink for the first read, though that read lacks the link',
      steps: [
        async ({ sync, read }) => {
          sync.link('w', [A]);
          await read({});
        },
        ({ read }) => read({}, UNREADABLE),
        async ({ sync }) => {
          sync.forget('w');
          await flush();
        },
        ({ read }) => read({ [A]: shown(A) }),
      ],
      writes: [[link(A, 'w')], [], [], [unlink(A, 'w')]],
      sends: [unreadableMail('managers')],
      cards: [],
    },
    {
      case: 'unreadable: a failed event is held, not resent',
      given: ({ sync }) => void sync.event(close(A)),
      script: [FAILED],
      steps: [
        ({ read }) => read({}),
        ({ read }) => read({}, UNREADABLE),
        ({ read }) => read({}),
      ],
      writes: [[close(A)], [], [close(A)]],
      sends: [unreadableMail('managers')],
      logs: [`card sync: close on ${A} later written`],
      cards: [],
    },
    {
      case: 'unreadable with no manager: the no-manager line logs once over two reads',
      given: ({ sync }) => sync.link('w', [X]),
      steps: [
        ({ read }) =>
          read({}, { states: { auri: { kind: 'unreadable', reason: 'R' } } }),
        ({ read }) =>
          read({}, { states: { auri: { kind: 'unreadable', reason: 'R' } } }),
      ],
      writes: [[], []],
      sends: [],
      logs: ['card sync: ledger-unreadable on auri not sent: no manager'],
      cards: [X],
    },
    {
      case: 'unknown: refused at the read with no write',
      given: ({ sync }) => sync.link('w', [G]),
      steps: [({ read }) => read({}), ({ read }) => read({})],
      writes: [[], []],
      sends: [
        refusedMail(G, 'link worker w', 'no domain ledger is named gone'),
      ],
      cards: [],
    },
    {
      case: 'unknown: refused at the want change with no write',
      steps: [
        ({ read }) => read({}),
        async ({ sync }) => {
          sync.link('w', [G]);
          await flush();
        },
      ],
      writes: [[], []],
      sends: [
        refusedMail(G, 'link worker w', 'no domain ledger is named gone'),
      ],
      cards: [],
    },
    {
      case: 'an id that names no card is refused with no write',
      given: ({ sync }) =>
        void sync.event({
          card: 'managers-I12',
          kind: 'close',
          evidence: EVIDENCE,
          cause: 'result',
        }),
      steps: [({ read }) => read({})],
      writes: [[]],
      sends: [
        refusedMail(
          'managers-I12',
          "close it on a worker's result",
          'managers-I12 is not a card id',
        ),
      ],
      cards: [],
    },
  ])('read_JudgesEachCardByItsLedgerState ($case)', async (row) => {
    const setup = setUp();
    setup.script.push(...(row.script ?? []));
    row.given?.(setup);
    await started(setup);

    const writes = await writesOfSteps(setup, row.steps);

    expect({
      writes,
      sends: mailsOf(setup),
      logs: setup.logs,
      cards: setup.sync.cardsOf('w'),
    }).toEqual({
      writes: row.writes,
      sends: row.sends,
      logs: row.logs ?? [],
      cards: row.cards,
    });
  });

  // Breaks if the told mark outlives a good read, so a second outage goes unheard, or is never set, so every read of
  // one outage tells again.
  it('unreadable_TellsTheManagerOncePerOutage', async () => {
    const setup = setUp();
    setup.sync.link('w', [A]);
    await started(setup);

    await setup.read({}, UNREADABLE);
    await setup.read({}, UNREADABLE);
    await setup.read({});
    await setup.read({}, UNREADABLE);

    expect(mailsOf(setup)).toEqual([
      unreadableMail('managers'),
      unreadableMail('managers'),
    ]);
  });

  // Breaks if a card held under a domain's old name keeps it past a read naming the alias, so the folder's read never
  // covers it; a rename skips the held moves or the waiting events; the record saves once per renamed card; or a card
  // on an alias between reads is refused as on no ledger.
  it.each<{
    case: string;
    // Before the start.
    given?: (setup: Setup) => void;
    script?: WriteOutcome[];
    steps: Step[];
    writes: CardMove[][];
    saves: WantsRecord['rows'][];
    cards: CardId[];
  }>([
    {
      case: 'a want and a waiting event',
      given: ({ sync }) => {
        sync.link('w', [H]);
        void sync.event(close(H));
      },
      steps: [
        ({ read }) =>
          read({}, { aliases: ALIAS, states: { 'auri-engine': NO_ITEMS } }),
      ],
      writes: [[link(F, 'w'), close(F)]],
      saves: [{ w: [F] }],
      cards: [F],
    },
    {
      case: 'a held move',
      given: ({ sync }) => sync.link('w', [H]),
      script: [notYet(H)],
      steps: [
        ({ read }) => read({ [H]: shown(H, { updated: 't1' }) }),
        ({ read }) =>
          read({ [F]: shown(F, { updated: 't1' }) }, { aliases: ALIAS }),
        ({ read }) =>
          read({ [F]: shown(F, { updated: 't2' }) }, { aliases: ALIAS }),
      ],
      writes: [[link(H, 'w')], [], [link(F, 'w')]],
      saves: [{ w: [F] }],
      cards: [F],
    },
    {
      case: 'a link on an alias id after a read',
      steps: [
        ({ read }) =>
          read({}, { aliases: ALIAS, states: { 'auri-engine': NO_ITEMS } }),
        async ({ sync }) => {
          sync.link('w', [H]);
          await flush();
        },
        ({ read }) =>
          read({ [F]: shown(F, { rows: ['w'] }) }, { aliases: ALIAS }),
      ],
      writes: [[], [link(H, 'w')], []],
      saves: [{ w: [H] }, { w: [F] }],
      cards: [F],
    },
    {
      case: 'a pending failure',
      script: [FAILED],
      steps: [
        readsStep(shown(H, { plan: '/a' })),
        changes((sync) => sync.setPlan(H, '/b')),
        changes((sync) => sync.setPlan(H, '/a')),
        readsStep(shown(F, { plan: '/a' }), { aliases: ALIAS, asOf: 0 }),
        readsStep(shown(F, { plan: '/b' }), { aliases: ALIAS }),
      ],
      writes: [[], [plan(H, '/b')], [], [], [plan(F, '/a')]],
      saves: [{}, {}, {}, {}],
      cards: [],
    },
  ])('read_RenamesAliasCardsToTheirFolder ($case)', async (row) => {
    const setup = setUp();
    setup.script.push(...(row.script ?? []));
    row.given?.(setup);
    await started(setup);
    setup.saves.length = 0;

    const writes = await writesOfSteps(setup, row.steps);

    expect({
      writes,
      saves: setup.saves.map(({ rows }) => rows),
      sends: setup.sends,
      cards: setup.sync.cardsOf('w'),
    }).toEqual({
      writes: row.writes,
      saves: row.saves,
      sends: [],
      cards: row.cards,
    });
  });

  // Breaks if a held event is judged by `updated` across a gap the ledger could not be read in, so a card that changed
  // and changed back, or whose change the outage hid, never gets its close.
  it('read_ReleasesHeldWritesAfterAGap', async () => {
    const setup = setUp();
    setup.script.push(notYet(A));
    await started(setup);
    await setup.read({ [A]: shown(A, { updated: 't1' }) });
    const tries = setup.sync.event(close(A));
    await flush();

    const writes = await writesOfSteps(setup, [
      ({ read }) => read({}, UNREADABLE),
      ({ read }) => read({ [A]: shown(A, { updated: 't1' }) }),
    ]);

    expect({ writes, tries: await triesOf(tries) }).toEqual({
      writes: [[], [close(A)]],
      tries: [firstTry(notYet(A), false), laterTry(written(A), true)],
    });
  });

  it.each<{
    case: string;
    given: (setup: Setup) => void;
    script: WriteOutcome[];
    // The first read after the start, listing no item by default.
    first?: Reads;
    reads: Reads[];
    writes: CardMove[];
    sends?: ReturnType<typeof refusal>[];
    logs?: string[];
    cards: CardId[];
  }>([
    {
      case: 'written',
      given: ({ sync }) => sync.link('w', [A]),
      script: [written(A)],
      reads: [{ [A]: shown(A, { rows: ['w'] }) }],
      writes: [link(A, 'w')],
      cards: [A],
    },
    {
      case: 'unchanged',
      given: ({ sync }) => sync.link('w', [A]),
      script: [unchanged(A)],
      reads: [{ [A]: shown(A, { rows: ['w'] }) }],
      writes: [link(A, 'w')],
      cards: [A],
    },
    {
      case: 'a renamed id is followed at once',
      given: ({ sync }) => sync.link('w', [A]),
      script: [written(C)],
      reads: [],
      writes: [link(A, 'w')],
      cards: [C],
    },
    {
      case: 'not-yet held, resent on a changed updated and not on the same',
      given: ({ sync }) => sync.link('w', [A]),
      script: [notYet(A), notYet(A), written(A)],
      reads: [
        { [A]: shown(A, { updated: 't1' }) },
        { [A]: shown(A, { updated: 't1' }) },
        { [A]: shown(A, { updated: 't2' }) },
      ],
      writes: [link(A, 'w'), link(A, 'w'), link(A, 'w')],
      cards: [A],
    },
    {
      case: 'a refused link sends one card-refused and drops the want',
      given: ({ sync }) => sync.link('w', [A]),
      script: [refused(A)],
      reads: [{ [A]: shown(A) }, { [A]: shown(A) }],
      writes: [link(A, 'w')],
      sends: [refusal(A, 'link worker w')],
      cards: [],
    },
    {
      case: 'a refused waits is logged and dropped',
      given: ({ sync }) => {
        sync.link('w', [A]);
        sync.setWaits('stage', A, REVIEW);
      },
      script: [written(A), refused(A)],
      reads: [{ [A]: shown(A, { rows: ['w'] }) }],
      writes: [link(A, 'w'), waits(A, REVIEW)],
      logs: [`card sync: waits review on ${A} refused: ${REASONS[0]}`],
      cards: [A],
    },
    {
      case: 'a refused unlink is logged and dropped',
      given: ({ sync }) => {
        sync.link('w', [A]);
        sync.forget('w');
      },
      script: [refused(A)],
      first: { [A]: shown(A, { rows: ['w'] }) },
      reads: [{ [A]: shown(A, { rows: ['w'] }) }],
      writes: [unlink(A, 'w')],
      logs: [`card sync: unlink worker w on ${A} refused: ${REASONS[0]}`],
      cards: [],
    },
    {
      case: 'a refused plan is logged and dropped',
      given: ({ sync }) => sync.setPlan(A, '/a'),
      script: [refused(A)],
      reads: [{ [A]: shown(A) }, { [A]: shown(A) }],
      writes: [plan(A, '/a')],
      logs: [`card sync: plan /a on ${A} refused: ${REASONS[0]}`],
      cards: [],
    },
    {
      case: 'a refusal on a card no manager owns is logged, not sent',
      given: ({ sync }) => sync.link('w', [X]),
      script: [refused(X)],
      reads: [],
      writes: [link(X, 'w')],
      logs: [`card sync: card-refused on ${X} not sent: no manager`],
      cards: [],
    },
    {
      case: 'failed is resent at the next read',
      given: ({ sync }) => sync.link('w', [A]),
      script: [FAILED, written(A)],
      reads: [{ [A]: shown(A, { updated: 't1' }) }],
      writes: [link(A, 'w'), link(A, 'w')],
      cards: [A],
    },
  ])('outcome_ ($case)', async (row) => {
    const setup = setUp();
    row.given(setup);
    setup.script.push(...row.script);

    await started(setup);
    // The first read sends what each card lacks.
    await setup.read(row.first ?? {});
    for (const reads of row.reads) {
      await setup.read(reads);
    }

    expect({
      writes: setup.writes,
      sends: setup.sends,
      logs: setup.logs,
      cards: setup.sync.cardsOf('w'),
    }).toEqual({
      writes: row.writes,
      sends: row.sends ?? [],
      logs: row.logs ?? [],
      cards: row.cards,
    });
  });

  // Breaks if a stream ends on a not-yet or failed try the sync sends again, a later try never reaches it, a record
  // other than the sender's first is marked first, a joiner hears a written close as written, a second event on a card
  // whose ledger cannot be read is written again at its first read, or a card on no listed ledger is written rather
  // than refused.
  it.each<{
    case: string;
    event: CardEvent;
    script: WriteOutcome[];
    // Run before the event is sent.
    before?: Step;
    // An event of the same card and kind, sent once the first one was flushed.
    second?: CardEvent;
    // Run once the events are sent.
    after?: Step;
    // Each event's stream, in the order sent.
    tries: EventTry[][];
    writes: CardMove[];
    sends?: ReturnType<typeof refusal>[];
    logs?: string[];
  }>([
    {
      case: 'written on the first try',
      event: close(A),
      script: [written(A)],
      tries: [[firstTry(written(A), true)]],
      writes: [close(A)],
    },
    {
      case: 'unchanged',
      event: close(A),
      script: [unchanged(A)],
      tries: [[firstTry(unchanged(A), true)]],
      writes: [close(A)],
    },
    {
      case: 'a refused close',
      event: close(A),
      script: [refused(A)],
      after: ({ read }) => read({ [A]: shown(A, { updated: 't1' }) }),
      tries: [[firstTry(refused(A), true)]],
      writes: [close(A)],
      sends: [refusal(A, "close it on a worker's result")],
    },
    {
      case: 'a refused close of an installed card',
      event: {
        card: A,
        kind: 'close',
        evidence: EVIDENCE,
        cause: 'installed',
      },
      script: [refused(A)],
      tries: [[firstTry(refused(A), true)]],
      writes: [
        { card: A, kind: 'close', evidence: EVIDENCE, cause: 'installed' },
      ],
      sends: [refusal(A, 'close it as installed')],
    },
    {
      case: 'a refused install',
      event: { card: A, kind: 'install', text: 'install Auri 1.79.0' },
      script: [refused(A)],
      tries: [[firstTry(refused(A), true)]],
      writes: [{ card: A, kind: 'install', text: 'install Auri 1.79.0' }],
      sends: [refusal(A, 'open an install card')],
    },
    {
      case: 'a refused verdict is logged, its refusal left to its sender',
      event: verdictOn(A, '2x', 'r.md'),
      script: [refused(A)],
      tries: [[firstTry(refused(A), true)]],
      writes: [verdictOn(A, '2x', 'r.md')],
      logs: [`card sync: verdict on ${A} refused: ${REASONS[0]}`],
    },
    {
      case: 'a second verdict with another measured value is its own event',
      event: verdictOn(A, '2x', 'r.md'),
      script: [notYet(A), written(A), written(A)],
      second: verdictOn(A, '3x', 'r.md'),
      after: ({ read }) => read({ [A]: shown(A, { updated: 't1' }) }),
      tries: [
        [firstTry(notYet(A), false), laterTry(written(A), true)],
        [firstTry(written(A), true)],
      ],
      writes: [
        verdictOn(A, '2x', 'r.md'),
        verdictOn(A, '3x', 'r.md'),
        verdictOn(A, '2x', 'r.md'),
      ],
      logs: [`card sync: verdict on ${A} later written`],
    },
    {
      case: 'a second verdict with another source is its own event',
      event: verdictOn(A, '2x', 'r.md'),
      script: [notYet(A), written(A), written(A)],
      second: verdictOn(A, '2x', 's.md'),
      after: ({ read }) => read({ [A]: shown(A, { updated: 't1' }) }),
      tries: [
        [firstTry(notYet(A), false), laterTry(written(A), true)],
        [firstTry(written(A), true)],
      ],
      writes: [
        verdictOn(A, '2x', 'r.md'),
        verdictOn(A, '2x', 's.md'),
        verdictOn(A, '2x', 'r.md'),
      ],
      logs: [`card sync: verdict on ${A} later written`],
    },
    {
      case: 'a refused start is logged',
      event: { card: A, kind: 'start' },
      script: [refused(A)],
      tries: [[firstTry(refused(A), true)]],
      writes: [{ card: A, kind: 'start' }],
      logs: [`card sync: start on ${A} refused: ${REASONS[0]}`],
    },
    {
      case: 'a close on no listed ledger is refused with no write',
      event: close(G),
      script: [],
      tries: [
        [firstTry(unknownLedger('no domain ledger is named gone'), true)],
      ],
      writes: [],
      sends: [
        refusal(G, "close it on a worker's result", [
          'no domain ledger is named gone',
        ]),
      ],
    },
    {
      case: 'not-yet, then a later written on a changed card',
      event: close(A),
      script: [notYet(A), written(A)],
      after: async ({ read }) => {
        await read({ [A]: shown(A, { updated: 't1' }) });
        await read({ [A]: shown(A, { updated: 't1' }) });
      },
      tries: [[firstTry(notYet(A), false), laterTry(written(A), true)]],
      writes: [close(A), close(A)],
      logs: [`card sync: close on ${A} later written`],
    },
    {
      case: 'not-yet, then the next read drops the ledger',
      event: close(X),
      script: [notYet(X)],
      after: ({ read }) => read({}, { states: { auri: null } }),
      tries: [
        [
          firstTry(notYet(X), false),
          laterTry(unknownLedger('no domain ledger is named auri'), true),
        ],
      ],
      writes: [close(X)],
      logs: [
        `card sync: close on ${X} later refused`,
        `card sync: card-refused on ${X} not sent: no manager`,
      ],
    },
    {
      case: 'failed, then resent at the next read',
      event: close(A),
      script: [FAILED, written(A)],
      after: ({ read }) => read({}),
      tries: [[firstTry(FAILED, false), laterTry(written(A), true)]],
      writes: [close(A), close(A)],
      logs: [`card sync: close on ${A} later written`],
    },
    {
      case: 'failed again at each read, logged once',
      event: close(A),
      script: [FAILED, FAILED, FAILED, written(A)],
      after: async ({ read }) => {
        await read({});
        await read({});
        await read({});
      },
      tries: [
        [
          firstTry(FAILED, false),
          laterTry(FAILED, false),
          laterTry(FAILED, false),
          laterTry(written(A), true),
        ],
      ],
      writes: [close(A), close(A), close(A), close(A)],
      logs: [
        `card sync: close on ${A} later failed`,
        `card sync: close on ${A} later written`,
      ],
    },
    {
      case: 'a second close joins a held one and reads unchanged',
      event: close(A),
      script: [notYet(A), written(A)],
      second: close(A),
      after: ({ read }) => read({ [A]: shown(A, { updated: 't1' }) }),
      tries: [
        [firstTry(notYet(A), false), laterTry(written(A), true)],
        [laterTry(unchanged(A), true)],
      ],
      writes: [close(A), close(A)],
      logs: [`card sync: close on ${A} later written`],
    },
    {
      case: 'a second close joins one waiting on an unreadable ledger',
      event: close(X),
      script: [],
      before: ({ read }) =>
        read({}, { states: { auri: { kind: 'unreadable', reason: 'R' } } }),
      second: close(X),
      after: ({ read }) => read({}),
      tries: [[firstTry(written(X), true)], [laterTry(unchanged(X), true)]],
      writes: [close(X)],
      logs: ['card sync: ledger-unreadable on auri not sent: no manager'],
    },
  ])('event_StreamsEachTryWithTheFirstMarked ($case)', async (row) => {
    const setup = setUp();
    setup.script.push(...row.script);
    await started(setup);
    await setup.read({});
    await row.before?.(setup);

    const streams = [setup.sync.event(row.event)];
    await flush();
    if (row.second !== undefined) {
      streams.push(setup.sync.event(row.second));
    }
    await row.after?.(setup);

    expect({
      tries: await Promise.all(streams.map(triesOf)),
      writes: setup.writes,
      sends: setup.sends,
      logs: setup.logs,
    }).toEqual({
      tries: row.tries,
      writes: row.writes,
      sends: row.sends ?? [],
      logs: row.logs ?? [],
    });
  });

  // Breaks if a read that only clears a stray mark rewrites the wants file, since a clear changes no want.
  it('read_ClearingAStrayMarkSavesNothing', async () => {
    const setup = setUp();
    setup.sync.link('w', [A]);
    await started(setup);
    setup.forgetCalls();

    await setup.read({
      [A]: shown(A, { rows: ['w'] }),
      [C]: shown(C, { waits: [{ kind: 'review', text: 'R' }] }),
    });

    expect({ writes: setup.writes, saves: setup.saves }).toEqual({
      writes: [clear(C, 'review')],
      saves: [],
    });
  });

  // Breaks if a stopped sync leaves a caller's stream open on an event it will never send.
  it.each<{
    case: string;
    isStarted: boolean;
    script: WriteOutcome[];
    // The events sent in order, each after the one before has been answered.
    sent: CardEvent[];
    // Sends the events after the dispose.
    isSentAfter?: true;
    tries: EventTry[][];
  }>([
    {
      case: 'an event waiting for the start',
      isStarted: false,
      script: [],
      sent: [close(A)],
      tries: [[STOPPED_TRY]],
    },
    {
      case: 'a second close joining a held one',
      isStarted: true,
      script: [notYet(A)],
      sent: [close(A), close(A)],
      tries: [[firstTry(notYet(A), false), STOPPED_TRY], [STOPPED_TRY]],
    },
    {
      case: 'a failed event awaiting its resend',
      isStarted: true,
      script: [FAILED],
      sent: [close(A)],
      tries: [[firstTry(FAILED, false), STOPPED_TRY]],
    },
    {
      case: 'an event sent after the dispose',
      isStarted: true,
      script: [],
      sent: [close(A)],
      isSentAfter: true,
      tries: [[STOPPED_TRY]],
    },
  ])('dispose_EndsEveryOpenStreamFailed ($case)', async (row) => {
    const setup = setUp();
    setup.script.push(...row.script);
    if (row.isStarted) {
      await started(setup);
      await setup.read({});
    }
    const sendAll = async () => {
      const streams: EventTries[] = [];
      for (const event of row.sent) {
        streams.push(setup.sync.event(event));
        await flush();
      }
      return streams;
    };
    let streams: EventTries[];
    if (row.isSentAfter) {
      setup.sync.dispose();
      streams = await sendAll();
    } else {
      streams = await sendAll();
      setup.sync.dispose();
    }

    expect(await Promise.all(streams.map(triesOf))).toEqual(row.tries);
  });

  // Breaks if a held move or event keeps the old id, so the renumbered card never gets it.
  it('rename_RewritesHeldMoves', async () => {
    const setup = setUp();
    setup.script.push(notYet(A), notYet(A));
    setup.sync.link('w', [A]);
    await started(setup);
    await setup.read({});
    setup.sync.event(close(A));
    await flush();
    setup.forgetCalls();

    setup.sync.rename(new Map([[A, C]]));
    await setup.read({ [C]: shown(C, { updated: 't1' }) });

    expect({
      writes: setup.writes,
      cards: setup.sync.cardsOf('w'),
      isSaved: setup.saves.length > 0,
    }).toEqual({
      writes: [link(C, 'w'), close(C)],
      cards: [C],
      isSaved: true,
    });
  });

  it.each<{
    case: string;
    act: (setup: Setup) => Promise<void>;
    rows: WantsRecord['rows'];
    logs: string[];
  }>([
    {
      case: 'after an outcome drops a want',
      act: async (setup) => {
        setup.script.push(refused(A));
        setup.sync.link('w', [A]);
        await started(setup);
        await setup.read({});
      },
      rows: {},
      logs: [],
    },
    {
      case: 'after a rename',
      act: async (setup) => {
        setup.sync.link('w', [A]);
        await started(setup);
        setup.forgetCalls();
        setup.sync.rename(new Map([[A, C]]));
        await flush();
      },
      rows: { w: [C] },
      logs: [],
    },
    {
      case: 'a failing save is logged',
      act: async (setup) => {
        setup.fail.save = true;
        setup.sync.link('w', [A]);
        await flush();
      },
      rows: { w: [A] },
      logs: ['card wants not saved: disk full'],
    },
  ])('save_ ($case)', async (row) => {
    const setup = setUp();

    await row.act(setup);

    expect({ rows: setup.saves.at(-1)?.rows, logs: setup.logs }).toEqual({
      rows: row.rows,
      logs: row.logs,
    });
  });

  // Breaks if a restart loses an unlink or a clear the app still owed the board.
  it('restart_KeepsPendingUnlinksAndClears', async () => {
    const setup = setUp({
      ...NONE,
      unlinks: { g: [A] },
      clears: { [A]: ['input'] },
    });
    setup.sync.restore(() => true);

    await started(setup);
    await setup.read({
      [A]: shown(A, { rows: ['g'], waits: [{ kind: 'input', text: 'I' }] }),
    });
    await setup.read({ [A]: shown(A) });

    expect({ writes: setup.writes, last: setup.saves.at(-1) }).toEqual({
      writes: [unlink(A, 'g'), clear(A, 'input')],
      last: NONE,
    });
  });

  it('restart_KeepsTheStoppedLineOfAnUnreadLedger', async () => {
    const closing = setUp();
    closing.sync.link('w', [A]);
    await started(closing);
    await closing.read({}, UNREAD);
    closing.sync.forget('w', {
      session: 's',
      stoppedOf: () => 'stopped at step 2',
    });
    const reopened = setUp(closing.saves.at(-1));
    reopened.sync.restore(() => false);

    await started(reopened);
    await reopened.read({ [A]: shown(A, { rows: ['w'] }) });

    expect({ closing: closing.writes, reopened: reopened.writes }).toEqual({
      closing: [],
      reopened: [unlink(A, 'w', 'stopped at step 2')],
    });
  });

  it('link_AgainSendsNoPendingUnlink', async () => {
    const setup = setUp();
    setup.sync.link('w', [A]);
    await started(setup);
    await setup.read({}, UNREAD);

    setup.sync.forget('w', { session: null, stoppedOf: () => 'stopped' });
    setup.sync.link('w', [A]);
    await setup.read({ [A]: shown(A) });

    expect(setup.writes).toEqual([link(A, 'w')]);
  });

  it('unlink_StaysPendingUntilAReadShowsTheRowGone', async () => {
    const setup = setUp();
    setup.sync.link(WORKER, [A]);
    await started(setup);
    const linked = shown(A, { rows: [WORKER] });
    await setup.read({ [A]: linked });
    setup.sync.unlink(WORKER, [A]);
    await flush();

    await setup.read({ [A]: linked });
    setup.sync.takeLedgerLinks(MANAGER, [linked]);
    await flush();
    const afterStale = setup.sync.cardsOf(WORKER);
    await setup.read({ [A]: shown(A) });

    expect({ afterStale, last: setup.saves.at(-1) }).toEqual({
      afterStale: [],
      last: NONE,
    });
  });

  it.each<{ case: string; folders: string[]; resent: CardMove[] }>([
    { case: 'a newer folder', folders: ['/a', '/b'], resent: [] },
    {
      case: 'the first folder again',
      folders: ['/a', '/b', '/a'],
      resent: [plan(A, '/a')],
    },
  ])('plan_NewestWins ($case)', async ({ folders, resent }) => {
    const setup = setUp();
    await started(setup);
    await setup.read({ [A]: shown(A) });

    for (const folder of folders) {
      setup.sync.setPlan(A, folder);
    }
    await flush();
    const sent = [...setup.writes];
    setup.forgetCalls();
    await setup.read({ [A]: shown(A, { plan: '/b' }) });

    expect({ sent, resent: setup.writes }).toEqual({
      sent: [plan(A, '/a'), plan(A, '/b')],
      resent,
    });
  });

  it.each<{
    case: string;
    script?: readonly (WriteOutcome | typeof SLOW)[];
    steps: Step[];
    writes: CardMove[][];
    owed?: string[][];
    rereads?: number[];
  }>([
    {
      case: 'an unlink answered unchanged ends, a later read showing the row',
      script: [unchanged(A), unchanged(A)],
      steps: [
        readsStep(shown(A)),
        changes((sync) => sync.link('w', [A])),
        changes((sync) => sync.unlink('w', [A])),
        readsStep(shown(A, { rows: ['w'] })),
      ],
      writes: [[], [link(A, 'w')], [unlink(A, 'w')], []],
    },
    {
      case: 'a clear answered unchanged ends, a later read showing the mark',
      script: [unchanged(X), unchanged(X)],
      steps: [
        readsStep(shown(X)),
        changes((sync) => sync.setWaits('stage', X, REVIEW)),
        changes((sync) => sync.setWaits('stage', X, null)),
        readsStep(shown(X, { waits: [REVIEW] })),
      ],
      writes: [[], [waits(X, REVIEW)], [clear(X, 'review')], []],
    },
    ...[
      {
        end: 'unlink v',
        want: (sync: Setup['sync']) => sync.link('v', [X]),
        before: shown(X, { rows: ['v'] }),
        act: (sync: Setup['sync']) => sync.unlink('v', [X]),
        move: unlink(X, 'v'),
        done: shown(X, { rows: ['w'] }),
        later: shown(X, { rows: ['w', 'v'] }),
      },
      {
        end: 'clear review',
        want: (sync: Setup['sync']) => sync.setWaits('stage', X, REVIEW),
        before: shown(X, { waits: [REVIEW] }),
        act: (sync: Setup['sync']) => sync.setWaits('stage', X, null),
        move: clear(X, 'review'),
        done: shown(X, { rows: ['w'] }),
        later: shown(X, { rows: ['w'], waits: [REVIEW] }),
      },
      {
        end: 'plan /a',
        want: () => undefined,
        before: shown(X),
        act: (sync: Setup['sync']) => sync.setPlan(X, '/a'),
        move: plan(X, '/a'),
        done: shown(X, { rows: ['w'], plan: '/a' }),
        later: shown(X, { rows: ['w'], plan: '/b' }),
      },
    ].flatMap(({ end, want, before, act, move, done, later }) =>
      [unchanged(X), refused(X)].map((outcome) => ({
        case: `${end} a running link held back ends once that is ${outcome.kind}`,
        script: [SLOW, FAILED] as const,
        steps: [
          changes(want),
          readsStep(before),
          changes((sync) => sync.link('w', [X])),
          changes(act),
          readsStep(done),
          answersOldestSlowWrite(outcome),
          readsStep(later),
        ],
        writes: [[], [], [link(X, 'w')], [move], [], [], []],
        owed: [[], [], [], [end], [end], [], []],
      })),
    ),
    {
      case: 'of two running writes only the last answer ends an unlink',
      script: [SLOW, SLOW, FAILED],
      steps: [
        changes((sync) => sync.link('v', [A])),
        readsStep(shown(A, { rows: ['v'] })),
        changes((sync) => sync.link('w', [A])),
        changes((sync) => sync.link('u', [A])),
        changes((sync) => sync.unlink('v', [A])),
        readsStep(shown(A, { rows: ['w', 'u'] })),
        answersOldestSlowWrite(unchanged(A)),
        answersOldestSlowWrite(unchanged(A)),
      ],
      writes: [
        [],
        [],
        [link(A, 'w')],
        [link(A, 'u')],
        [unlink(A, 'v')],
        [],
        [],
        [],
      ],
      owed: [[], [], [], [], ['unlink v'], ['unlink v'], ['unlink v'], []],
    },
    {
      case: 'a written unlink ends at the first read as new as it',
      script: [unchanged(A), written(A)],
      steps: [
        readsStep(shown(A)),
        changes((sync) => sync.link('w', [A])),
        changes((sync) => sync.unlink('w', [A])),
        readsStep(shown(A), { asOf: 0 }),
        readsStep(shown(A)),
      ],
      writes: [[], [link(A, 'w')], [unlink(A, 'w')], [], []],
      owed: [[], [], ['unlink w'], ['unlink w'], []],
    },
    {
      case: 'a failed unlink ends at a show from after it, not at an old one',
      script: [unchanged(A), FAILED],
      steps: [
        readsStep(shown(A)),
        changes((sync) => sync.link('w', [A])),
        changes((sync) => sync.unlink('w', [A])),
        readsStep(shown(A), { asOf: 0 }),
        readsStep(shown(A)),
      ],
      writes: [[], [link(A, 'w')], [unlink(A, 'w')], [], []],
      owed: [[], [], ['unlink w'], ['unlink w'], []],
    },
    {
      case: 'a failed link asks for no reread, is resent at an old show, and its clean answer asks for one',
      script: [FAILED, FAILED, unchanged(A)],
      steps: [
        readsStep(shown(A)),
        changes((sync) => sync.link('w', [A])),
        readsStep(shown(A), { asOf: 0 }),
        readsStep(shown(A), { asOf: 0 }),
        readsStep(shown(A, { rows: ['w'] })),
      ],
      writes: [[], [link(A, 'w')], [link(A, 'w')], [link(A, 'w')], []],
      rereads: [0, 0, 0, 1, 0],
    },
    {
      case: 'a failed plan that landed leaves the plan wanted again to a show from after it',
      script: [FAILED],
      steps: [
        readsStep(shown(A, { plan: '/a' })),
        changes((sync) => sync.setPlan(A, '/b')),
        changes((sync) => sync.setPlan(A, '/a')),
        readsStep(shown(A, { plan: '/a' }), { asOf: 0 }),
        readsStep(shown(A, { plan: '/b' })),
      ],
      writes: [[], [plan(A, '/b')], [], [], [plan(A, '/a')]],
      owed: [[], ['plan /b'], ['plan /a'], ['plan /a'], []],
    },
    {
      case: 'an unlink asked through an outage goes out at an old show behind a failed link',
      script: [FAILED, unchanged(A), unchanged(A)],
      steps: [
        changes((sync) => sync.link('v', [A])),
        readsStep(shown(A, { rows: ['v'] })),
        changes((sync) => sync.link('w', [A])),
        ({ read }) => read({}, UNREADABLE),
        changes((sync) => sync.unlink('v', [A])),
        readsStep(shown(A), { asOf: 0 }),
        readsStep(shown(A, { rows: ['w'] })),
      ],
      writes: [
        [],
        [],
        [link(A, 'w')],
        [],
        [],
        [unlink(A, 'v'), link(A, 'w')],
        [],
      ],
      owed: [[], [], [], [], ['unlink v'], ['unlink v'], []],
    },
    {
      case: 'a pending verdict failure follows its renumbered card',
      script: [FAILED, unchanged(C), unchanged(C)],
      steps: [
        readsStep(shown(A)),
        changes((sync) => void sync.event(VERDICT)),
        readsStep(shown(A), { asOf: 0 }),
        changes((sync) => sync.setWaits('managerForm', C, ANSWER)),
        readsStep(shown(C)),
      ],
      writes: [[], [VERDICT], [VERDICT], [], [waits(C, ANSWER)]],
      rereads: [0, 0, 1, 0, 0],
    },
    {
      case: "a failed unlink outlives another write's answer before a show from after it",
      script: [SLOW, unchanged(A), FAILED],
      steps: [
        readsStep(shown(A)),
        changes((sync) => sync.link('w', [A])),
        changes((sync) => sync.link('v', [A])),
        changes((sync) => sync.unlink('v', [A])),
        answersOldestSlowWrite(unchanged(A)),
        readsStep(shown(A, { rows: ['w'] })),
      ],
      writes: [[], [link(A, 'w')], [link(A, 'v')], [unlink(A, 'v')], [], []],
      owed: [[], [], [], ['unlink v'], ['unlink v'], []],
    },
    {
      case: 'a not-yet unlink stays held, another finished one ends',
      script: [SLOW, FAILED],
      steps: [
        changes((sync) => {
          sync.link('v', [A]);
          sync.link('u', [A]);
        }),
        readsStep(shown(A, { rows: ['v', 'u'] })),
        changes((sync) => sync.unlink('v', [A])),
        changes((sync) => sync.unlink('u', [A])),
        readsStep(shown(A)),
        answersOldestSlowWrite(notYet(A)),
        readsStep(shown(A, { rows: ['v', 'u'] })),
      ],
      writes: [[], [], [unlink(A, 'v')], [unlink(A, 'u')], [], [], []],
      owed: [
        [],
        [],
        ['unlink v'],
        ['unlink v', 'unlink u'],
        ['unlink v', 'unlink u'],
        ['unlink v'],
        ['unlink v'],
      ],
    },
    {
      case: 'an unlink on a card the answer renumbers ends under the new id',
      script: [SLOW, FAILED],
      steps: [
        changes((sync) => sync.link('v', [A])),
        readsStep(shown(A, { rows: ['v'] })),
        changes((sync) => sync.link('w', [A])),
        changes((sync) => sync.unlink('v', [A])),
        readsStep(shown(A, { rows: ['w'] })),
        answersOldestSlowWrite(unchanged(C)),
        readsStep(shown(C, { rows: ['w', 'v'] })),
      ],
      writes: [[], [], [link(A, 'w')], [unlink(A, 'v')], [], [], []],
      owed: [[], [], [], ['unlink v'], ['unlink v'], [], []],
    },
    {
      case: 'an unchanged link the last read lacks is not resent on its answer',
      script: [unchanged(A), unchanged(A)],
      steps: [readsStep(shown(A)), changes((sync) => sync.link('w', [A]))],
      writes: [[], [link(A, 'w')]],
    },
    {
      case: 'a plan wanted again while another folder is in flight stays',
      script: [SLOW],
      steps: [
        readsStep(shown(A, { plan: '/a' })),
        changes((sync) => sync.setPlan(A, '/b')),
        changes((sync) => sync.setPlan(A, '/a')),
        readsStep(shown(A, { plan: '/a' })),
        answersOldestSlowWrite(written(A)),
        readsStep(shown(A, { plan: '/b' })),
      ],
      writes: [[], [plan(A, '/b')], [], [], [], [plan(A, '/a')]],
      owed: [[], ['plan /b'], ['plan /a'], ['plan /a'], ['plan /a'], []],
    },
    {
      case: 'a plan stays through a read older than the write that cleared it',
      script: [written(A), FAILED],
      steps: [
        readsStep(shown(A, { plan: '/a' })),
        changes((sync) => sync.setPlan(A, null)),
        changes((sync) => sync.setPlan(A, '/a')),
        readsStep(shown(A, { plan: '/a' }), { asOf: 0 }),
        readsStep(shown(A)),
      ],
      writes: [[], [plan(A, null)], [plan(A, '/a')], [], [plan(A, '/a')]],
      owed: [[], [], ['plan /a'], ['plan /a'], []],
    },
    ...[
      {
        end: 'clear review',
        card: X,
        act: (sync: Setup['sync']) => sync.setWaits('stage', X, REVIEW),
        undo: (sync: Setup['sync']) => sync.setWaits('stage', X, null),
        made: waits(X, REVIEW),
        undone: clear(X, 'review'),
        after: shown(X, { waits: [REVIEW] }),
      },
      {
        end: 'unlink w',
        card: A,
        act: (sync: Setup['sync']) => sync.link('w', [A]),
        undo: (sync: Setup['sync']) => sync.unlink('w', [A]),
        made: link(A, 'w'),
        undone: unlink(A, 'w'),
        after: shown(A, { rows: ['w'] }),
      },
    ].map(({ end, card, act, undo, made, undone, after }) => ({
      case: `${end} asked again behind slow writes goes out at the last read`,
      script: [written(card), SLOW, SLOW] as const,
      steps: [
        readsStep(shown(card)),
        changes(act),
        changes(undo),
        changes(act),
        changes(undo),
        answersOldestSlowWrite(written(card)),
        readsStep(shown(card)),
        answersOldestSlowWrite(written(card)),
        readsStep(after),
      ],
      writes: [[], [made], [undone], [made], [], [], [], [], [undone]],
      owed: [[], [], [end], [], [end], [end], [end], [end], [end]],
    })),
    ...[unchanged(A), refused(A), notYet(A)].flatMap((outcome) => [
      {
        case: `an answer want a verdict held back goes out once on ${outcome.kind}`,
        script: [SLOW, unchanged(A)] as const,
        steps: [
          readsStep(shown(A)),
          changes((sync) => void sync.event(VERDICT)),
          changes((sync) => sync.setWaits('managerForm', A, ANSWER)),
          answersOldestSlowWrite(outcome),
          readsStep(shown(A, { waits: [ANSWER] })),
        ],
        writes: [[], [VERDICT], [], [waits(A, ANSWER)], []],
      },
      {
        case: `an answer clear a verdict held back goes out once on ${outcome.kind}`,
        script: [SLOW, unchanged(A)] as const,
        steps: [
          changes((sync) => sync.setWaits('managerForm', A, ANSWER)),
          readsStep(shown(A, { waits: [ANSWER] })),
          changes((sync) => void sync.event(VERDICT)),
          changes((sync) => sync.setWaits('managerForm', A, null)),
          answersOldestSlowWrite(outcome),
          readsStep(shown(A)),
        ],
        writes: [[], [], [VERDICT], [], [clear(A, 'answer')], []],
        owed: [[], [], [], ['clear answer'], ['clear answer'], []],
      },
    ]),
    {
      case: 'an answer clear a verdict held back goes out though the read lacks the mark',
      script: [unchanged(A), SLOW, unchanged(A)],
      steps: [
        readsStep(shown(A)),
        changes((sync) => sync.setWaits('managerForm', A, ANSWER)),
        changes((sync) => void sync.event(VERDICT)),
        changes((sync) => sync.setWaits('managerForm', A, null)),
        answersOldestSlowWrite(unchanged(A)),
      ],
      writes: [[], [waits(A, ANSWER)], [VERDICT], [], [clear(A, 'answer')]],
      owed: [[], [], [], ['clear answer'], []],
    },
    {
      case: 'an answer want a verdict held back follows its renumbered card',
      script: [SLOW, unchanged(C)],
      steps: [
        readsStep(shown(A)),
        changes((sync) => void sync.event(VERDICT)),
        changes((sync) => sync.setWaits('managerForm', A, ANSWER)),
        answersOldestSlowWrite(unchanged(C)),
      ],
      writes: [[], [VERDICT], [], [waits(C, ANSWER)]],
    },
    {
      case: "an answer want leaves a written verdict's mark",
      script: [SLOW],
      steps: [
        readsStep(shown(A)),
        changes((sync) => void sync.event(VERDICT)),
        changes((sync) => sync.setWaits('managerForm', A, ANSWER)),
        answersOldestSlowWrite(written(A)),
        readsStep(shown(A, { waits: [VERDICT_ANSWER] })),
      ],
      writes: [[], [VERDICT], [], [], []],
    },
    {
      case: "an answer clear leaves a written verdict's mark",
      script: [SLOW],
      steps: [
        changes((sync) => sync.setWaits('managerForm', A, ANSWER)),
        readsStep(shown(A, { waits: [ANSWER] })),
        changes((sync) => void sync.event(VERDICT)),
        changes((sync) => sync.setWaits('managerForm', A, null)),
        answersOldestSlowWrite(written(A)),
        readsStep(shown(A, { waits: [VERDICT_ANSWER] })),
      ],
      writes: [[], [], [VERDICT], [], [], []],
      owed: [[], [], [], ['clear answer'], ['clear answer'], ['clear answer']],
    },
    {
      case: 'an answer want behind a failed verdict waits for a show from after it, past a want change',
      script: [SLOW, unchanged(A)],
      steps: [
        readsStep(shown(A)),
        changes((sync) => void sync.event(VERDICT)),
        changes((sync) => sync.setWaits('managerForm', A, ANSWER)),
        answersOldestSlowWrite(FAILED),
        changes((sync) => sync.setPlan(A, '/a')),
        readsStep(shown(A, { plan: '/a' })),
      ],
      writes: [
        [],
        [VERDICT],
        [],
        [],
        [plan(A, '/a')],
        [waits(A, ANSWER), VERDICT],
      ],
    },
    {
      case: 'an answer clear behind a failed verdict waits for a show from after it',
      script: [SLOW],
      steps: [
        changes((sync) => sync.setWaits('managerForm', A, ANSWER)),
        readsStep(shown(A, { waits: [ANSWER] })),
        changes((sync) => void sync.event(VERDICT)),
        changes((sync) => sync.setWaits('managerForm', A, null)),
        answersOldestSlowWrite(FAILED),
        readsStep(shown(A, { waits: [ANSWER] })),
      ],
      writes: [[], [], [VERDICT], [], [], [clear(A, 'answer'), VERDICT]],
      owed: [[], [], [], ['clear answer'], ['clear answer'], ['clear answer']],
    },
    {
      case: 'an answer want on a card with a failed link goes out at once',
      script: [FAILED, unchanged(A), unchanged(A)],
      steps: [
        readsStep(shown(A)),
        changes((sync) => sync.link('w', [A])),
        changes((sync) => sync.setWaits('managerForm', A, ANSWER)),
      ],
      writes: [[], [link(A, 'w')], [link(A, 'w'), waits(A, ANSWER)]],
    },
    {
      case: 'an answer want a verdict held back beside a failed link goes out at the reread',
      script: [FAILED, SLOW, FAILED, unchanged(A)],
      steps: [
        readsStep(shown(A)),
        changes((sync) => sync.link('w', [A])),
        changes((sync) => void sync.event(VERDICT)),
        changes((sync) => sync.setWaits('managerForm', A, ANSWER)),
        answersOldestSlowWrite(unchanged(A)),
        readsStep(shown(A, { rows: ['w'] })),
      ],
      writes: [
        [],
        [link(A, 'w')],
        [VERDICT],
        [link(A, 'w')],
        [],
        [waits(A, ANSWER)],
      ],
      rereads: [0, 0, 0, 0, 1, 0],
    },
    {
      case: 'an answer want on the folder id waits for a verdict under the alias, written',
      script: [SLOW, unchanged(F)],
      steps: [
        readsStep(shown(F), { aliases: ALIAS }),
        changes((sync) => void sync.event(verdictOn(H, '2x', 'r.md'))),
        changes((sync) => sync.setWaits('managerForm', F, ANSWER)),
        answersOldestSlowWrite(written(H)),
        readsStep(shown(F, { waits: [VERDICT_ANSWER] }), { aliases: ALIAS }),
        readsStep(shown(F), { aliases: ALIAS }),
      ],
      writes: [
        [],
        [verdictOn(H, '2x', 'r.md')],
        [],
        [],
        [],
        [waits(F, ANSWER)],
      ],
    },
    {
      case: 'an answer want on the folder id goes out once a verdict under the alias is unchanged',
      script: [SLOW, unchanged(F)],
      steps: [
        readsStep(shown(F), { aliases: ALIAS }),
        changes((sync) => void sync.event(verdictOn(H, '2x', 'r.md'))),
        changes((sync) => sync.setWaits('managerForm', F, ANSWER)),
        answersOldestSlowWrite(unchanged(H)),
      ],
      writes: [[], [verdictOn(H, '2x', 'r.md')], [], [waits(F, ANSWER)]],
    },
    {
      case: 'an answer want on the folder id waits after a failed verdict under the alias',
      script: [FAILED, unchanged(F), unchanged(F)],
      steps: [
        readsStep(shown(F), { aliases: ALIAS }),
        changes((sync) => void sync.event(verdictOn(H, '2x', 'r.md'))),
        changes((sync) => sync.setWaits('managerForm', F, ANSWER)),
        readsStep(shown(F), { aliases: ALIAS, asOf: 0 }),
        readsStep(shown(F), { aliases: ALIAS }),
      ],
      writes: [
        [],
        [verdictOn(H, '2x', 'r.md')],
        [],
        [verdictOn(F, '2x', 'r.md')],
        [waits(F, ANSWER)],
      ],
    },
    ...[unchanged(A), refused(A), notYet(A)].map((outcome) => ({
      case: `an answer want made after a failed verdict waits past an old show, the resend ${outcome.kind}`,
      script: [FAILED, outcome, unchanged(A)] as const,
      steps: [
        readsStep(shown(A)),
        changes((sync) => void sync.event(VERDICT)),
        changes((sync) => sync.setWaits('managerForm', A, ANSWER)),
        readsStep(shown(A), { asOf: 0 }),
        readsStep(shown(A)),
      ],
      writes: [[], [VERDICT], [], [VERDICT], [waits(A, ANSWER)]],
      rereads: [0, 0, 0, 1, 0],
    })),
    {
      case: 'an answer clear made after a failed verdict waits past an old show',
      script: [FAILED, unchanged(A), unchanged(A)],
      steps: [
        changes((sync) => sync.setWaits('managerForm', A, ANSWER)),
        readsStep(shown(A, { waits: [ANSWER] })),
        changes((sync) => void sync.event(VERDICT)),
        changes((sync) => sync.setWaits('managerForm', A, null)),
        readsStep(shown(A, { waits: [ANSWER] }), { asOf: 0 }),
        readsStep(shown(A, { waits: [ANSWER] })),
      ],
      writes: [[], [], [VERDICT], [], [VERDICT], [clear(A, 'answer')]],
      owed: [[], [], [], ['clear answer'], ['clear answer'], ['clear answer']],
    },
    {
      case: 'a read while a verdict runs sends every lacking move but the answer',
      script: [SLOW, unchanged(A), unchanged(A)],
      steps: [
        changes((sync) => {
          sync.link('w', [A]);
          sync.setWaits('managerForm', A, ANSWER);
        }),
        readsStep(shown(A, { rows: ['w'], waits: [ANSWER] })),
        changes((sync) => void sync.event(VERDICT)),
        readsStep(shown(A)),
        answersOldestSlowWrite(unchanged(A)),
      ],
      writes: [[], [], [VERDICT], [link(A, 'w')], [waits(A, ANSWER)]],
    },
    {
      case: "an answer want on a stale card leaves a verdict's answer",
      steps: [
        readsStep(shown(A, { rows: ['w'], waits: [VERDICT_ANSWER] })),
        changes((sync) => {
          sync.link('w', [A]);
          sync.setWaits('managerForm', A, ANSWER);
        }),
        changes((sync) => sync.setPlan(A, '/a')),
        changes((sync) => sync.setWaits('stage', A, REVIEW)),
      ],
      writes: [[], [], [plan(A, '/a')], [link(A, 'w'), waits(A, REVIEW)]],
    },
    {
      case: "an answer clear on a stale card leaves a verdict's answer",
      steps: [
        readsStep(shown(A, { rows: ['w'], waits: [VERDICT_ANSWER] })),
        changes((sync) => {
          sync.link('w', [A]);
          sync.setWaits('managerForm', A, ANSWER);
          sync.setWaits('managerForm', A, null);
        }),
        changes((sync) => sync.setPlan(A, '/a')),
        changes((sync) => sync.setWaits('stage', A, REVIEW)),
      ],
      writes: [[], [], [plan(A, '/a')], [link(A, 'w'), waits(A, REVIEW)]],
      owed: [[], ['clear answer'], ['clear answer'], ['clear answer']],
    },
    {
      case: 'an answer want held back on a stale card goes out at the fresh read',
      steps: [
        readsStep(shown(A)),
        changes((sync) => sync.link('w', [A])),
        changes((sync) => sync.setWaits('managerForm', A, ANSWER)),
        readsStep(shown(A, { rows: ['w'] })),
      ],
      writes: [[], [link(A, 'w')], [link(A, 'w')], [waits(A, ANSWER)]],
    },
    {
      case: 'an answer clear held back on a stale card goes out at the fresh read',
      steps: [
        changes((sync) => {
          sync.link('w', [A]);
          sync.setWaits('managerForm', A, ANSWER);
        }),
        readsStep(shown(A, { rows: ['w'], waits: [ANSWER] })),
        changes((sync) => sync.setPlan(A, '/a')),
        changes((sync) => sync.setWaits('managerForm', A, null)),
        readsStep(shown(A, { rows: ['w'], waits: [ANSWER], plan: '/a' })),
      ],
      writes: [[], [], [plan(A, '/a')], [link(A, 'w')], [clear(A, 'answer')]],
      owed: [[], [], [], ['clear answer'], ['clear answer']],
    },
  ])('owedChanges_EndOrWait ($case)', async (row) => {
    const setup = setUp();
    setup.script.push(...(row.script ?? []));
    await started(setup);

    const owed: string[][] = [];
    const rereads: number[] = [];
    const writes = await writesOfSteps(
      setup,
      row.steps.map((step): Step => async (stepped) => {
        const before = stepped.rereads.length;
        await step(stepped);
        owed.push(owedOf(stepped.saves.at(-1)));
        rereads.push(stepped.rereads.length - before);
      }),
    );

    expect({ writes, owed, rereads }).toEqual({
      writes: row.writes,
      owed: row.owed ?? row.steps.map(() => []),
      rereads: row.rereads ?? rereads,
    });
  });

  // Breaks if a read begun before the card's last write is taken for the card's state after it, so it ends a want the
  // write left pending, takes back a link the write removed or judges a new want already met; or if a `written` answer
  // asks for no new read.
  it.each<{
    case: string;
    script?: WriteOutcome[];
    steps: Step[];
    writes: CardMove[][];
    cards: CardId[];
    rereads: string[];
  }>([
    {
      case: 'a read from before an unlink does not take the row back',
      steps: [
        ({ read }) => read({ [A]: shown(A) }),
        async ({ sync }) => {
          sync.link('w', [A]);
          await flush();
          sync.unlink('w', [A]);
          await flush();
        },
        async ({ sync, read }) => {
          const linked = shown(A, { rows: ['w'] });
          await read({ [A]: shown(A) }, { asOf: 0 });
          await read({ [A]: linked }, { asOf: 1 });
          sync.takeLedgerLinks(MANAGER, [linked]);
          await flush();
        },
      ],
      writes: [[], [link(A, 'w'), unlink(A, 'w')], []],
      cards: [],
      rereads: ['managers', 'managers'],
    },
    {
      case: 'unlink, link, unlink with a line: the later unlink goes out',
      steps: [
        ({ read }) => read({ [A]: shown(A) }),
        async ({ sync }) => {
          sync.link('w', [A]);
          await flush();
        },
        async ({ sync }) => {
          sync.unlink('w', [A]);
          sync.link('w', [A]);
          sync.forget('w', { session: null, stoppedOf: () => 'second' });
          await flush();
        },
        ({ read }) => read({ [A]: shown(A, { rows: ['w'] }) }),
      ],
      writes: [
        [],
        [link(A, 'w')],
        [unlink(A, 'w'), link(A, 'w')],
        [unlink(A, 'w', 'second')],
      ],
      cards: [],
      rereads: ['managers', 'managers', 'managers', 'managers'],
    },
    {
      case: 'a card linked again is sent its link',
      steps: [
        ({ read }) => read({ [A]: shown(A, { rows: ['w'] }) }),
        async ({ sync }) => {
          sync.link('w', [A]);
          sync.unlink('w', [A]);
          await flush();
        },
        async ({ sync }) => {
          sync.link('w', [A]);
          await flush();
        },
      ],
      writes: [[], [unlink(A, 'w')], [link(A, 'w')]],
      cards: [A],
      rereads: ['managers', 'managers'],
    },
    {
      case: 'an unchanged answer asks for no read and leaves the last one comparable',
      script: [unchanged(A)],
      steps: [
        ({ read }) => read({ [A]: shown(A, { rows: ['w'] }) }),
        async ({ sync }) => {
          sync.link('w', [A]);
          sync.unlink('w', [A]);
          await flush();
        },
        async ({ sync }) => {
          sync.link('w', [A]);
          await flush();
        },
      ],
      writes: [[], [unlink(A, 'w')], []],
      cards: [A],
      rereads: [],
    },
    {
      case: 'a written event asks for a read',
      steps: [
        ({ read }) => read({ [A]: shown(A) }),
        async ({ sync }) => {
          void sync.event(close(A));
          await flush();
        },
      ],
      writes: [[], [close(A)]],
      cards: [],
      rereads: ['managers'],
    },
  ])('staleRead_JudgesNothing ($case)', async (row) => {
    const setup = setUp();
    setup.script.push(...(row.script ?? []));
    await started(setup);

    const writes = await writesOfSteps(setup, row.steps);

    expect({
      writes,
      cards: setup.sync.cardsOf('w'),
      rereads: setup.rereads,
    }).toEqual({
      writes: row.writes,
      cards: row.cards,
      rereads: row.rereads,
    });
  });

  it('takeKept_SavesAndFollowsAnAlias', async () => {
    const setup = setUp({ ...NONE, kept: { s: [H] } });
    setup.sync.restore(() => true);
    await started(setup);
    await setup.read({}, { aliases: ALIAS });

    const taken = setup.sync.takeKept('s');

    expect({ taken, last: setup.saves.at(-1) }).toEqual({
      taken: [F],
      last: NONE,
    });
  });
});
