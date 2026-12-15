import { describe, expect, it } from 'vitest';
import type { EventData, SendResult } from '../../mailbox/contract';
import type {
  CardId,
  CardMove,
  HeldWaits,
  HeldWaitsKind,
  Initiative,
} from '../contract';
import type { WriteOutcome } from './board-writer';
import { type CardEvent, createCardSync } from './card-sync';
import type { WantsRecord } from './managers-store';

const flush = () => new Promise((settle) => setImmediate(settle));

const A = 'managers/I12';
const C = 'managers/I14';
// A card whose ledger no manager owns.
const X = 'auri/I3';
const MANAGER = 'row-m';
const REASONS = ['managers/I12 is done'];
const EVIDENCE = 'Pushed the fix.';
const REFUSED_LINE =
  'The card stays as the ledger holds it; reopen it or let it be.';

const NONE: WantsRecord = { rows: {}, unlinks: {}, waits: {}, clears: {} };

// One listed snapshot's items keyed by their card; a card it lacks reads as undefined.
type Reads = Readonly<Record<CardId, Initiative>>;

// A card sync over a store holding `saved`; each write answers the next of `script`, `written` on its own card once the
// script runs out.
function setUp(saved: WantsRecord = NONE) {
  const writes: CardMove[] = [];
  const script: WriteOutcome[] = [];
  const saves: WantsRecord[] = [];
  const sends: { to: readonly string[]; body: string; data: EventData }[] = [];
  const logs: string[] = [];
  const fail = { save: false };
  const sync = createCardSync({
    writer: {
      write: (move) => {
        writes.push(move);
        return Promise.resolve(script.shift() ?? written(move.card));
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
    managerOf: (card) => (card.startsWith('managers/') ? MANAGER : null),
    mailbox: {
      send: async (request): Promise<SendResult> => {
        if (request.data === null) {
          throw new Error('a plain mail, not a card-refused');
        }
        sends.push({ to: request.to, body: request.body, data: request.data });
        return { ok: true, id: sends.length, receipts: Promise.resolve([]) };
      },
    },
    log: (line) => {
      logs.push(line);
    },
  });
  const read = async (reads: Reads) => {
    sync.read(Object.values(reads));
    await flush();
  };
  const forgetCalls = () => {
    writes.length = 0;
    saves.length = 0;
    sends.length = 0;
    logs.length = 0;
  };
  return { sync, writes, script, saves, sends, logs, fail, read, forgetCalls };
}

type Setup = ReturnType<typeof setUp>;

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

const FAILED: WriteOutcome = { kind: 'failed', error: 'intake timed out' };
const STOPPED: WriteOutcome = { kind: 'failed', error: 'card sync stopped' };

function link(card: CardId, row: string): CardMove {
  return { card, kind: 'link', row };
}

function unlink(card: CardId, row: string): CardMove {
  return { card, kind: 'unlink', row };
}

function waits(card: CardId, want: HeldWaits): CardMove {
  return { card, kind: 'waits', waits: want };
}

function clear(card: CardId, kind: HeldWaitsKind): CardMove {
  return { card, kind: 'clearWaits', clears: kind };
}

function close(card: CardId): CardEvent {
  return { card, kind: 'close', evidence: EVIDENCE };
}

const REVIEW: HeldWaits = { kind: 'review', text: null };

function shown(
  card: CardId,
  fields: Partial<Pick<Initiative, 'rows' | 'waits' | 'updated'>> = {},
): Initiative {
  return {
    id: card,
    text: 'Fix the link',
    title: null,
    state: 'in progress',
    open: true,
    owner: null,
    waits: [],
    updated: '2026-12-15T09:00:00.000Z',
    rows: [],
    until: null,
    origin: null,
    closed: null,
    unrouted: false,
    ...fields,
  };
}

function refusal(card: CardId, move: string) {
  return {
    to: [MANAGER],
    body: [
      `The app could not ${move} on ${card}:`,
      ...REASONS,
      REFUSED_LINE,
    ].join('\n'),
    data: { kind: 'card-refused', card, move, reasons: REASONS },
  };
}

async function started(setup: Setup) {
  setup.sync.start();
  await flush();
}

describe('createCardSync', () => {
  // Breaks if a want change or an event writes before the wiring's restore and first reconcile are done.
  it('sync_HoldsEverythingUntilStart', async () => {
    const { sync, writes, read } = setUp();
    sync.link('w', [A]);
    const outcome = sync.event(close(A));
    await read({ [A]: shown(A) });
    const before = [...writes];

    sync.start();
    await flush();

    expect({ before, after: writes, outcome: await outcome }).toEqual({
      before: [],
      after: [link(A, 'w'), close(A)],
      outcome: written(A),
    });
  });

  it.each<{
    case: string;
    given: (setup: Setup) => void;
    act: (setup: Setup) => void;
    writes: CardMove[];
    isSaved: boolean;
  }>([
    {
      case: 'a new link sends the card’s other link too',
      given: ({ sync }) => sync.link('v', [A]),
      act: ({ sync }) => sync.link('w', [A]),
      writes: [link(A, 'v'), link(A, 'w')],
      isSaved: true,
    },
    {
      case: 'a waits want sends with the link',
      given: ({ sync }) => sync.link('w', [A]),
      act: ({ sync }) => sync.setWaits('stage', A, REVIEW),
      writes: [link(A, 'w'), waits(A, REVIEW)],
      isSaved: true,
    },
    {
      case: 'a held not-yet move is not resent',
      given: ({ sync, script }) => {
        script.push(notYet(A));
        sync.link('w', [A]);
      },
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
  ])('wantChange_SendsEveryMoveOfTheCard ($case)', async (row) => {
    const setup = setUp();
    row.given(setup);
    await started(setup);
    setup.forgetCalls();

    row.act(setup);
    await flush();

    expect({ writes: setup.writes, isSaved: setup.saves.length > 0 }).toEqual({
      writes: row.writes,
      isSaved: row.isSaved,
    });
  });

  // Breaks if the sync sends only on a want change, trusting the first answer over a read that lags it.
  it.each<{ case: string; reads: Reads[]; writes: CardMove[][] }>([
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
  ])('read_ResendsWhatTheReadLacks ($case)', async (row) => {
    const setup = setUp();
    setup.sync.link('w', [A]);
    await started(setup);

    const writes: CardMove[][] = [];
    for (const reads of row.reads) {
      setup.forgetCalls();
      await setup.read(reads);
      writes.push([...setup.writes]);
    }

    expect(writes).toEqual(row.writes);
  });

  it.each<{
    case: string;
    given: (setup: Setup) => void;
    script: WriteOutcome[];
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
      reads: [{ [A]: shown(A, { rows: ['w'] }) }],
      writes: [unlink(A, 'w')],
      logs: [`card sync: unlink worker w on ${A} refused: ${REASONS[0]}`],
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

  it.each<{
    case: string;
    event: CardEvent;
    script: WriteOutcome[];
    // An event of the same card and kind sent once the first outcome came back.
    second?: CardEvent;
    reads: Reads[];
    outcomes: WriteOutcome[];
    writes: CardMove[];
    sends?: ReturnType<typeof refusal>[];
    logs?: string[];
  }>([
    {
      case: 'written',
      event: close(A),
      script: [written(A)],
      reads: [],
      outcomes: [written(A)],
      writes: [close(A)],
    },
    {
      case: 'unchanged',
      event: close(A),
      script: [unchanged(A)],
      reads: [],
      outcomes: [unchanged(A)],
      writes: [close(A)],
    },
    {
      case: 'a refused close',
      event: close(A),
      script: [refused(A)],
      reads: [{ [A]: shown(A, { updated: 't1' }) }],
      outcomes: [refused(A)],
      writes: [close(A)],
      sends: [refusal(A, "close it on a worker's result")],
    },
    {
      case: 'a refused install',
      event: { card: A, kind: 'install', text: 'install Auri 1.79.0' },
      script: [refused(A)],
      reads: [],
      outcomes: [refused(A)],
      writes: [{ card: A, kind: 'install', text: 'install Auri 1.79.0' }],
      sends: [refusal(A, 'open an install card')],
    },
    {
      case: 'a refused start is logged',
      event: { card: A, kind: 'start' },
      script: [refused(A)],
      reads: [],
      outcomes: [refused(A)],
      writes: [{ card: A, kind: 'start' }],
      logs: [`card sync: start on ${A} refused: ${REASONS[0]}`],
    },
    {
      case: 'not-yet, then a later written on a changed card',
      event: close(A),
      script: [notYet(A), written(A)],
      reads: [
        { [A]: shown(A, { updated: 't1' }) },
        { [A]: shown(A, { updated: 't1' }) },
      ],
      outcomes: [notYet(A)],
      writes: [close(A), close(A)],
      logs: [`card sync: close on ${A} later written`],
    },
    {
      case: 'failed, then resent at the next read',
      event: close(A),
      script: [FAILED, written(A)],
      reads: [{}],
      outcomes: [FAILED],
      writes: [close(A), close(A)],
      logs: [`card sync: close on ${A} later written`],
    },
    {
      case: 'failed again at each read, logged once',
      event: close(A),
      script: [FAILED, FAILED, FAILED, written(A)],
      reads: [{}, {}, {}],
      outcomes: [FAILED],
      writes: [close(A), close(A), close(A), close(A)],
      logs: [
        `card sync: close on ${A} later failed`,
        `card sync: close on ${A} later written`,
      ],
    },
    {
      case: 'a second close joins a held one',
      event: close(A),
      script: [notYet(A), written(A)],
      second: close(A),
      reads: [{ [A]: shown(A, { updated: 't1' }) }],
      outcomes: [notYet(A), written(A)],
      writes: [close(A), close(A)],
      logs: [`card sync: close on ${A} later written`],
    },
  ])('event_ResolvesWithItsFirstOutcome ($case)', async (row) => {
    const setup = setUp();
    setup.script.push(...row.script);
    await started(setup);

    const outcomes = [setup.sync.event(row.event)];
    await flush();
    if (row.second !== undefined) {
      outcomes.push(setup.sync.event(row.second));
    }
    for (const reads of row.reads) {
      await setup.read(reads);
    }

    expect({
      outcomes: await Promise.all(outcomes),
      writes: setup.writes,
      sends: setup.sends,
      logs: setup.logs,
    }).toEqual({
      outcomes: row.outcomes,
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

  // Breaks if a stopped sync leaves a caller waiting on an event it will never send.
  it.each<{
    case: string;
    isStarted: boolean;
    script: WriteOutcome[];
    // The events sent in order, each after the one before has been answered.
    sent: CardEvent[];
    outcomes: WriteOutcome[];
  }>([
    {
      case: 'an event waiting for the start',
      isStarted: false,
      script: [],
      sent: [close(A)],
      outcomes: [STOPPED],
    },
    {
      case: 'a second close joining a held one',
      isStarted: true,
      script: [notYet(A)],
      sent: [close(A), close(A)],
      outcomes: [notYet(A), STOPPED],
    },
  ])('dispose_ResolvesWhatIsOwedFailed ($case)', async (row) => {
    const setup = setUp();
    setup.script.push(...row.script);
    if (row.isStarted) {
      await started(setup);
    }
    const outcomes: Promise<WriteOutcome>[] = [];
    for (const event of row.sent) {
      outcomes.push(setup.sync.event(event));
      await flush();
    }

    setup.sync.dispose();

    expect(await Promise.all(outcomes)).toEqual(row.outcomes);
  });

  // Breaks if a held move or event keeps the old id, so the renumbered card never gets it.
  it('rename_RewritesHeldMoves', async () => {
    const setup = setUp();
    setup.script.push(notYet(A), notYet(A));
    setup.sync.link('w', [A]);
    await started(setup);
    void setup.sync.event(close(A));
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

    expect({ writes: setup.writes, last: setup.saves.at(-1) }).toEqual({
      writes: [unlink(A, 'g'), clear(A, 'input')],
      last: NONE,
    });
  });
});
