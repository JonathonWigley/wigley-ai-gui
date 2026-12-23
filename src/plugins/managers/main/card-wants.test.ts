import { describe, expect, it } from 'vitest';
import type {
  CardId,
  CardMove,
  HeldWaits,
  HeldWaitsKind,
  InitiativeWaits,
} from '../contract';
import { createWantsState, type ReadCard, type WantsState } from './card-wants';
import type { WantsRecord } from './managers-store';

const A = 'managers/I12';
const B = 'auri/I3';
const C = 'managers/I14';

const NONE: WantsRecord = {
  rows: {},
  unlinks: {},
  waits: {},
  clears: {},
  stops: {},
  plans: {},
  kept: {},
};

const GONE = 'its session was gone when the app started';

function setUp() {
  const logs: string[] = [];
  const wants = createWantsState((line) => {
    logs.push(line);
  });
  return { wants, logs };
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

type PlanlessRead = Omit<ReadCard, 'plan'>;

function withNoPlan(read: PlanlessRead | undefined): ReadCard | undefined {
  return read === undefined ? undefined : { ...read, plan: null };
}

function waits(card: CardId, want: HeldWaits): CardMove {
  return { card, kind: 'waits', waits: want };
}

function clear(card: CardId, kind: HeldWaitsKind): CardMove {
  return { card, kind: 'clearWaits', clears: kind };
}

function entry(
  kind: InitiativeWaits['kind'],
  text: string | null,
): InitiativeWaits {
  return { kind, text };
}

const ANSWER_Q: HeldWaits = { kind: 'answer', text: 'Q' };
const UNROUTED: HeldWaits = { kind: 'input', text: 'U' };

// Wants on A: row `w` linked, row `g` forgotten, `managerForm` wanting `answer`, and `routeGate`'s `input` ended.
function wantsOnA(): WantsState {
  const { wants } = setUp();
  wants.link('w', [A]);
  wants.link('g', [A]);
  wants.forget('g');
  wants.setWaits('managerForm', A, ANSWER_Q);
  wants.setWaits('routeGate', A, UNROUTED);
  wants.setWaits('routeGate', A, null);
  return wants;
}

describe('createWantsState', () => {
  it.each<{
    case: string;
    act: (wants: WantsState) => readonly CardId[];
    changed: CardId[];
    record: Partial<WantsRecord>;
    logs?: string[];
  }>([
    {
      case: 'link adds the cards the row lacks, in order',
      act: (wants) => {
        wants.link('w', [A]);
        return wants.link('w', [B, A, C]);
      },
      changed: [B, C],
      record: { rows: { w: [A, B, C] } },
    },
    {
      case: 'link skips a bad id with a log line',
      act: (wants) => wants.link('w', [A, 'bad']),
      changed: [A],
      record: { rows: { w: [A] } },
      logs: ['card link skipped: bad is no card id'],
    },
    {
      case: 'forget moves the row’s cards to unlinks',
      act: (wants) => {
        wants.link('w', [A, B]);
        return wants.forget('w');
      },
      changed: [A, B],
      record: { unlinks: { w: [A, B] } },
    },
    {
      case: 'a link again takes the card out of unlinks',
      act: (wants) => {
        wants.link('w', [A, B]);
        wants.forget('w');
        return wants.link('w', [A]);
      },
      changed: [A],
      record: { rows: { w: [A] }, unlinks: { w: [B] } },
    },
    {
      case: 'a read from before a written unlink does not link the row again',
      act: (wants) => {
        wants.link('w', [A]);
        wants.unlink('w', [A]);
        wants.settled(unlink(A, 'w'));
        return wants.takeLinks('w', [A]);
      },
      changed: [],
      record: { unlinks: { w: [A] } },
    },
    {
      case: 'unlink moves the named cards the row holds, the rest staying linked',
      act: (wants) => {
        wants.link('w', [A, B]);
        return wants.unlink('w', [C, A]);
      },
      changed: [A],
      record: { rows: { w: [B] }, unlinks: { w: [A] } },
    },
    {
      case: 'forget with an ending keeps the cards and each line on one line',
      act: (wants) => {
        const lines = new Map([
          [A, ' stopped\n at  2 '],
          [B, ' '],
        ]);
        wants.link('w', [A, B, C]);
        return wants.forget('w', {
          session: 's',
          stoppedOf: (card) => lines.get(card) ?? null,
        });
      },
      changed: [A, B, C],
      record: {
        unlinks: { w: [A, B, C] },
        stops: { w: { [A]: 'stopped at 2' } },
        kept: { s: [A, B, C] },
      },
    },
    {
      case: 'a second forget keeps the first one’s lines and kept cards',
      act: (wants) => {
        wants.link('w', [A]);
        wants.forget('w', { session: 's', stoppedOf: () => 'first' });
        return wants.forget('w', { session: 's', stoppedOf: () => 'second' });
      },
      changed: [],
      record: {
        unlinks: { w: [A] },
        stops: { w: { [A]: 'first' } },
        kept: { s: [A] },
      },
    },
    {
      case: 'a link again drops the pending unlink’s line',
      act: (wants) => {
        wants.link('w', [A, B]);
        wants.forget('w', { session: null, stoppedOf: (card) => card });
        return wants.link('w', [A]);
      },
      changed: [A],
      record: {
        rows: { w: [A] },
        unlinks: { w: [B] },
        stops: { w: { [B]: B } },
      },
    },
    {
      case: 'restore keeps a saved line, plan and kept cards',
      act: (wants) =>
        wants.restore(
          {
            ...NONE,
            unlinks: { g: [A, B] },
            stops: { g: { [A]: 'saved' } },
            plans: { [C]: null },
            kept: { s: [A] },
          },
          () => false,
        ),
      changed: [A, B, C],
      record: {
        unlinks: { g: [A, B] },
        stops: { g: { [A]: 'saved' } },
        plans: { [C]: null },
        kept: { s: [A] },
      },
    },
    {
      case: 'restore keeps a current plan over the saved one',
      act: (wants) => {
        wants.setPlan(A, '/new');
        return wants.restore({ ...NONE, plans: { [A]: '/old' } }, () => true);
      },
      changed: [A],
      record: { plans: { [A]: '/new' } },
    },
    {
      case: 'setPlan replaces the card’s plan',
      act: (wants) => {
        wants.setPlan(A, '/a');
        return wants.setPlan(A, null);
      },
      changed: [A],
      record: { plans: { [A]: null } },
    },
    {
      case: 'an equal plan changes nothing',
      act: (wants) => {
        wants.setPlan(A, '/a');
        return wants.setPlan(A, '/a');
      },
      changed: [],
      record: { plans: { [A]: '/a' } },
    },
    {
      case: 'setPlan skips a bad id with a log line',
      act: (wants) => wants.setPlan('bad', '/a'),
      changed: [],
      record: {},
      logs: ['card plan skipped: bad is no card id'],
    },
    {
      case: 'forget of a row with no cards changes nothing',
      act: (wants) => wants.forget('w'),
      changed: [],
      record: {},
    },
    {
      case: 'restore keeps an open row, forgets a gone one, keeps unlinks and clears',
      act: (wants) =>
        wants.restore(
          {
            ...NONE,
            rows: { k: [A], g: [B] },
            unlinks: { old: [C] },
            waits: { [A]: { stage: { kind: 'review', text: null } } },
            clears: { [C]: ['answer'] },
          },
          (row) => row === 'k',
        ),
      changed: [A, B, C],
      record: {
        rows: { k: [A] },
        unlinks: { g: [B], old: [C] },
        stops: { g: { [B]: GONE } },
        waits: { [A]: { stage: { kind: 'review', text: null } } },
        clears: { [C]: ['answer'] },
      },
    },
    {
      case: 'restore stores a saved waits text as intake does',
      act: (wants) =>
        wants.restore(
          {
            ...NONE,
            waits: {
              [A]: {
                stage: { kind: 'review', text: ' R ' },
                workerForm: { kind: 'answer', text: ' ' },
              },
            },
          },
          () => true,
        ),
      changed: [A],
      record: {
        waits: {
          [A]: {
            stage: { kind: 'review', text: 'R' },
            workerForm: { kind: 'answer', text: null },
          },
        },
      },
    },
    {
      case: 'restore keeps a current row and want over the saved ones',
      act: (wants) => {
        wants.link('w', [A]);
        wants.setWaits('stage', A, { kind: 'review', text: 'now' });
        return wants.restore(
          {
            ...NONE,
            rows: { w: [B] },
            waits: { [A]: { stage: { kind: 'review', text: 'saved' } } },
          },
          () => true,
        );
      },
      changed: [A],
      record: {
        rows: { w: [A] },
        waits: { [A]: { stage: { kind: 'review', text: 'now' } } },
      },
    },
  ])('rows_FollowLinkForgetAndRestore ($case)', (row) => {
    const { wants, logs } = setUp();

    const changed = row.act(wants);

    expect({ changed, record: wants.record(), logs }).toEqual({
      changed: row.changed,
      record: { ...NONE, ...row.record },
      logs: row.logs ?? [],
    });
  });

  // Breaks if a ledger link re-adds a held card, brings back a link the app is removing, or takes a bad id.
  it.each<{
    given: string;
    act: (wants: WantsState) => readonly CardId[];
    changed: CardId[];
    record: Partial<WantsRecord>;
    logs?: string[];
  }>([
    {
      given: 'a card the row does not hold',
      act: (wants) => {
        wants.link('w', [A]);
        return wants.takeLinks('w', [B]);
      },
      changed: [B],
      record: { rows: { w: [A, B] } },
    },
    {
      given: 'a card the row holds',
      act: (wants) => {
        wants.link('w', [A]);
        return wants.takeLinks('w', [A]);
      },
      changed: [],
      record: { rows: { w: [A] } },
    },
    {
      given: 'a card a pending unlink of the row holds',
      act: (wants) => {
        wants.link('w', [A]);
        wants.forget('w');
        return wants.takeLinks('w', [A]);
      },
      changed: [],
      record: { unlinks: { w: [A] } },
    },
    {
      given: 'no card id',
      act: (wants) => wants.takeLinks('w', ['bad']),
      changed: [],
      record: {},
      logs: ['card link skipped: bad is no card id'],
    },
  ])('takeLinks_AddsOnlyNewLinks: $given', (row) => {
    const { wants, logs } = setUp();

    const changed = row.act(wants);

    expect({ changed, record: wants.record(), logs }).toEqual({
      changed: row.changed,
      record: { ...NONE, ...row.record },
      logs: row.logs ?? [],
    });
  });

  it.each<{
    case: string;
    act: (wants: WantsState) => readonly CardId[];
    changed: CardId[];
    moves: CardMove[];
    logs?: string[];
  }>([
    {
      case: 'managerForm’s heading over workerForm’s null for answer',
      act: (wants) => {
        wants.setWaits('workerForm', A, { kind: 'answer', text: null });
        return wants.setWaits('managerForm', A, {
          kind: 'answer',
          text: 'Pick a name',
        });
      },
      changed: [A],
      moves: [waits(A, { kind: 'answer', text: 'Pick a name' })],
    },
    {
      case: 'two sources, one ending, the other’s entry wanted',
      act: (wants) => {
        wants.setWaits('managerForm', A, ANSWER_Q);
        wants.setWaits('workerForm', A, { kind: 'answer', text: null });
        return wants.setWaits('managerForm', A, null);
      },
      changed: [A],
      moves: [waits(A, { kind: 'answer', text: null })],
    },
    {
      case: 'an equal want changes nothing',
      act: (wants) => {
        wants.setWaits('stage', A, { kind: 'review', text: null });
        return wants.setWaits('stage', A, { kind: 'review', text: null });
      },
      changed: [],
      moves: [waits(A, { kind: 'review', text: null })],
    },
    {
      case: 'a source switching review to answer queues the review clear',
      act: (wants) => {
        wants.setWaits('stage', A, { kind: 'review', text: null });
        return wants.setWaits('stage', A, ANSWER_Q);
      },
      changed: [A],
      moves: [waits(A, ANSWER_Q), clear(A, 'review')],
    },
    {
      case: 'the last source ending queues the clear',
      act: (wants) => {
        wants.setWaits('routeGate', A, UNROUTED);
        return wants.setWaits('routeGate', A, null);
      },
      changed: [A],
      moves: [clear(A, 'input')],
    },
    {
      case: 'a new set of the kind removes the pending clear',
      act: (wants) => {
        wants.setWaits('routeGate', A, UNROUTED);
        wants.setWaits('routeGate', A, null);
        return wants.setWaits('managerForm', A, { kind: 'input', text: 'Q' });
      },
      changed: [A],
      moves: [waits(A, { kind: 'input', text: 'Q' })],
    },
    {
      case: 'each kind’s entry, in kind order',
      act: (wants) => {
        wants.setWaits('stage', A, { kind: 'review', text: null });
        return wants.setWaits('workerForm', A, ANSWER_Q);
      },
      changed: [A],
      moves: [waits(A, ANSWER_Q), waits(A, { kind: 'review', text: null })],
    },
    {
      case: 'a text with spaces at the ends is wanted trimmed',
      act: (wants) =>
        wants.setWaits('stage', A, { kind: 'review', text: '  R \n' }),
      changed: [A],
      moves: [waits(A, { kind: 'review', text: 'R' })],
    },
    {
      case: 'an empty text is wanted as null, equal to a null want',
      act: (wants) => {
        wants.setWaits('stage', A, { kind: 'review', text: null });
        return wants.setWaits('stage', A, { kind: 'review', text: '  ' });
      },
      changed: [],
      moves: [waits(A, { kind: 'review', text: null })],
    },
    {
      case: 'ending a want no source holds changes nothing',
      act: (wants) => wants.setWaits('stage', A, null),
      changed: [],
      moves: [],
    },
    {
      case: 'a bad id is skipped with a log line',
      act: (wants) => wants.setWaits('stage', 'bad', ANSWER_Q),
      changed: [],
      moves: [],
      logs: ['card waits skipped: bad is no card id'],
    },
  ])('setWaits_WantsTheFirstSourcesEntry ($case)', (row) => {
    const { wants, logs } = setUp();

    const changed = row.act(wants);

    expect({ changed, moves: wants.movesOf(A), logs }).toEqual({
      changed: row.changed,
      moves: row.moves,
      logs: row.logs ?? [],
    });
  });

  it('reads_AnswerFromTheWants', () => {
    const { wants } = setUp();
    wants.link('w1', [A]);
    wants.link('w2', [B, A]);
    wants.link('w3', [B]);
    wants.setWaits('workerForm', B, ANSWER_Q);
    wants.setWaits('workerForm', C, ANSWER_Q);
    wants.setWaits('stage', A, { kind: 'review', text: null });

    const before = { a: wants.rowsOf(A), b: wants.rowsOf(B) };
    wants.forget('w1');
    wants.setWaits('workerForm', C, null);

    expect({
      before,
      after: wants.rowsOf(A),
      cards: wants.cardsOf('w2'),
      waitedBy: wants.cardsWaitedBy('workerForm'),
    }).toEqual({
      before: { a: ['w1', 'w2'], b: ['w2', 'w3'] },
      after: ['w2'],
      cards: [B, A],
      waitedBy: [B],
    });
  });

  it.each<{
    case: string;
    act: (wants: WantsState) => void;
    renamed: [CardId, CardId][];
    isRenamed: boolean;
    record: Partial<WantsRecord>;
  }>([
    {
      case: 'the old id in rows, unlinks, waits and clears',
      act: (wants) => {
        wants.link('w', [A, B]);
        wants.link('g', [A]);
        wants.forget('g');
        wants.setWaits('stage', A, { kind: 'review', text: null });
        wants.setWaits('routeGate', A, UNROUTED);
        wants.setWaits('routeGate', A, null);
      },
      renamed: [[A, C]],
      isRenamed: true,
      record: {
        rows: { w: [C, B] },
        unlinks: { g: [C] },
        waits: { [C]: { stage: { kind: 'review', text: null } } },
        clears: { [C]: ['input'] },
      },
    },
    {
      case: 'the old id in stops, plans and kept',
      act: (wants) => {
        wants.link('g', [A, B]);
        wants.forget('g', { session: 's', stoppedOf: (card) => `at ${card}` });
        wants.setPlan(A, '/a');
      },
      renamed: [[A, C]],
      isRenamed: true,
      record: {
        unlinks: { g: [C, B] },
        stops: { g: { [C]: `at ${A}`, [B]: `at ${B}` } },
        plans: { [C]: '/a' },
        kept: { s: [C, B] },
      },
    },
    {
      case: 'an old id only kept',
      act: (wants) => {
        wants.link('g', [A]);
        wants.forget('g', { session: 's', stoppedOf: () => null });
        wants.refused(unlink(A, 'g'));
      },
      renamed: [[A, C]],
      isRenamed: true,
      record: { kept: { s: [C] } },
    },
    {
      case: 'a pending unlink renamed to a card the row links is dropped',
      act: (wants) => {
        wants.link('w', [A, C]);
        wants.unlink('w', [A]);
      },
      renamed: [[A, C]],
      isRenamed: true,
      record: { rows: { w: [C] } },
    },
    {
      case: 'an id already held keeps its own wants',
      act: (wants) => {
        wants.link('w', [A, B, C]);
        wants.setWaits('stage', A, { kind: 'review', text: 'a' });
        wants.setWaits('workerForm', A, ANSWER_Q);
        wants.setWaits('workerForm', A, null);
        wants.setWaits('managerForm', C, { kind: 'answer', text: 'm' });
        wants.setWaits('stage', C, { kind: 'review', text: 'c' });
      },
      renamed: [[A, C]],
      isRenamed: true,
      record: {
        rows: { w: [B, C] },
        waits: {
          [C]: {
            managerForm: { kind: 'answer', text: 'm' },
            stage: { kind: 'review', text: 'c' },
          },
        },
      },
    },
    {
      case: 'a chain',
      act: (wants) => {
        wants.link('w', [A, B]);
      },
      renamed: [
        [A, B],
        [B, C],
      ],
      isRenamed: true,
      record: { rows: { w: [B, C] } },
    },
    {
      case: 'a map naming no held card',
      act: (wants) => {
        wants.link('w', [B]);
      },
      renamed: [[A, C]],
      isRenamed: false,
      record: { rows: { w: [B] } },
    },
  ])('rename_RewritesEveryHeldId ($case)', (row) => {
    const { wants } = setUp();
    row.act(wants);

    const isRenamed = wants.rename(new Map(row.renamed));

    expect({ isRenamed, record: wants.record() }).toEqual({
      isRenamed: row.isRenamed,
      record: { ...NONE, ...row.record },
    });
  });

  // Breaks if a want the read shows is resent, one it lacks is not, or a stray held-kind entry is cleared on a ledger
  // whose strays are not this app's to clear.
  it.each<{
    case: string;
    read: PlanlessRead | undefined;
    // Whether a held-kind entry no want names is cleared; true by default.
    clearsStrays?: false;
    moves: CardMove[];
  }>([
    {
      case: 'an undefined read lacks every move',
      read: undefined,
      moves: [
        link(A, 'w'),
        unlink(A, 'g'),
        waits(A, ANSWER_Q),
        clear(A, 'input'),
      ],
    },
    {
      case: 'a read showing every want lacks nothing',
      read: { rows: ['w'], waits: [entry('answer', 'Q')] },
      moves: [],
    },
    {
      case: 'the row missing and the unlinked row present',
      read: { rows: ['g'], waits: [entry('answer', 'Q')] },
      moves: [link(A, 'w'), unlink(A, 'g')],
    },
    {
      case: 'the wanted entry with another text',
      read: { rows: ['w'], waits: [entry('answer', 'old')] },
      moves: [waits(A, ANSWER_Q)],
    },
    {
      case: 'the cleared kind still present',
      read: { rows: ['w'], waits: [entry('answer', 'Q'), entry('input', 'U')] },
      moves: [clear(A, 'input')],
    },
    {
      case: 'a held-kind entry no source wants',
      read: {
        rows: ['w'],
        waits: [entry('answer', 'Q'), entry('review', 'R')],
      },
      moves: [clear(A, 'review')],
    },
    {
      case: 'a held-kind entry no source wants, strays not cleared',
      read: {
        rows: ['w'],
        waits: [
          entry('answer', 'Q'),
          entry('review', 'R'),
          entry('input', 'U'),
        ],
      },
      clearsStrays: false,
      moves: [clear(A, 'input')],
    },
    {
      case: 'an install or pick entry no source wants',
      read: {
        rows: ['w'],
        waits: [
          entry('answer', 'Q'),
          entry('install', 'x'),
          entry('pick', 'y'),
        ],
      },
      moves: [],
    },
  ])(
    'lacking_IsWhatTheReadDoesNotShow ($case)',
    ({ read, clearsStrays, moves }) => {
      const wants = wantsOnA();

      expect(wants.lacking(A, withNoPlan(read), clearsStrays ?? true)).toEqual(
        moves,
      );
    },
  );

  // Breaks if the answer wait a changed or disproved verdict set is cleared as a stray or by an ended want, or replaced
  // by a form's answer, which would take the card out of Needs you before the user decides it, or if the exemption
  // reaches another kind.
  it.each<{
    case: string;
    card: CardId;
    act?: (wants: WantsState) => void;
    moves: CardMove[];
  }>([
    { case: 'a stray', card: B, moves: [clear(B, 'review')] },
    { case: "a form's answer want", card: A, moves: [clear(A, 'review')] },
    {
      case: "an ended form's answer clear",
      card: A,
      act: (wants) => wants.setWaits('managerForm', A, null),
      moves: [clear(A, 'review')],
    },
  ])('lacking_LeavesTheVerdictsAnswer ($case)', ({ card, act, moves }) => {
    const wants = wantsOnA();
    act?.(wants);
    const read: ReadCard = {
      plan: null,
      rows: ['w'],
      waits: [
        entry('answer', 'verdict disproved: keep, re-scope or drop'),
        entry('review', 'R'),
      ],
    };

    expect(wants.lacking(card, read, true)).toEqual(moves);
  });

  // Breaks if an ended form's pending answer clear goes out while the read shows the answer a verdict set, or if a
  // pending clear of another kind is held back with it.
  it('endsOf_HoldsTheAnswerClearWhileAVerdictWaits', () => {
    const wants = wantsOnA();
    wants.setWaits('managerForm', A, null);
    const read: ReadCard = {
      plan: null,
      rows: ['w'],
      waits: [entry('answer', 'verdict disproved: keep, re-scope or drop')],
    };

    expect(wants.endsOf(A, read)).toEqual([unlink(A, 'g'), clear(A, 'input')]);
  });

  // Breaks if a pending unlink or clear is left out, or a link or waits want is taken for one.
  it('endsOf_IsThePendingUnlinksAndClears', () => {
    const wants = wantsOnA();

    expect(wants.endsOf(A, undefined)).toEqual([
      unlink(A, 'g'),
      clear(A, 'input'),
    ]);
  });

  it.each<{
    case: string;
    read: PlanlessRead | undefined;
    sending: CardMove['kind'] | null;
    isDropped: boolean;
    record: Partial<WantsRecord>;
  }>([
    {
      case: 'a read showing the unlink and clear done',
      read: { rows: ['w'], waits: [entry('answer', 'Q')] },
      sending: null,
      isDropped: true,
      record: {},
    },
    {
      case: 'an unlink still being sent stays',
      read: { rows: ['w'], waits: [entry('answer', 'Q')] },
      sending: 'unlink',
      isDropped: true,
      record: { unlinks: { g: [A] } },
    },
    {
      case: 'a read still showing both',
      read: {
        rows: ['w', 'g'],
        waits: [entry('answer', 'Q'), entry('input', 'U')],
      },
      sending: null,
      isDropped: false,
      record: { unlinks: { g: [A] }, clears: { [A]: ['input'] } },
    },
    {
      case: 'a read that lists no such card ends the unlink and the clear',
      read: undefined,
      sending: null,
      isDropped: true,
      record: {},
    },
    {
      case: 'a clear still being sent stays on a card no read lists',
      read: undefined,
      sending: 'clearWaits',
      isDropped: true,
      record: { clears: { [A]: ['input'] } },
    },
  ])('dropSettled_DropsWhatTheReadShowsDone ($case)', (row) => {
    const wants = wantsOnA();

    const isDropped = wants.dropSettled(
      A,
      withNoPlan(row.read),
      (move) => move.kind === row.sending,
    );

    expect({ isDropped, record: wants.record() }).toEqual({
      isDropped: row.isDropped,
      record: {
        ...NONE,
        rows: { w: [A] },
        waits: { [A]: { managerForm: ANSWER_Q } },
        ...row.record,
      },
    });
  });

  // Breaks if an answered move drops the wrong want, or a refusal leaves a want the board will not take.
  it.each<{
    case: string;
    outcome: 'settled' | 'refused';
    move: CardMove;
    isDropped: boolean;
    record: Partial<WantsRecord>;
  }>([
    {
      case: 'a written unlink settles nothing',
      outcome: 'settled',
      move: unlink(A, 'g'),
      isDropped: false,
      record: {},
    },
    {
      case: 'a written clear settles nothing',
      outcome: 'settled',
      move: clear(A, 'input'),
      isDropped: false,
      record: {},
    },
    {
      case: 'a written link or waits settles nothing',
      outcome: 'settled',
      move: link(A, 'w'),
      isDropped: false,
      record: {},
    },
    {
      case: 'a refused link drops the row’s link',
      outcome: 'refused',
      move: link(A, 'w'),
      isDropped: true,
      record: { rows: {} },
    },
    {
      case: 'a refused unlink drops the pending unlink',
      outcome: 'refused',
      move: unlink(A, 'g'),
      isDropped: true,
      record: { unlinks: {} },
    },
    {
      case: 'a refused clear drops the pending clear',
      outcome: 'refused',
      move: clear(A, 'input'),
      isDropped: true,
      record: { clears: {} },
    },
    {
      case: 'a refused waits ends every source’s want of its kind',
      outcome: 'refused',
      move: waits(A, ANSWER_Q),
      isDropped: true,
      record: { waits: {} },
    },
    {
      case: 'a refused waits of a kind nothing wants changes nothing',
      outcome: 'refused',
      move: waits(A, { kind: 'review', text: null }),
      isDropped: false,
      record: {},
    },
    {
      case: 'a refused start changes nothing',
      outcome: 'refused',
      move: { card: A, kind: 'start' },
      isDropped: false,
      record: {},
    },
  ])('moveOutcome_DropsTheWantBehindIt ($case)', (row) => {
    const wants = wantsOnA();

    const isDropped =
      row.outcome === 'settled'
        ? wants.settled(row.move)
        : wants.refused(row.move);

    expect({ isDropped, record: wants.record() }).toEqual({
      isDropped: row.isDropped,
      record: {
        ...NONE,
        rows: { w: [A] },
        unlinks: { g: [A] },
        waits: { [A]: { managerForm: ANSWER_Q } },
        clears: { [A]: ['input'] },
        ...row.record,
      },
    });
  });

  it.each<{ case: string; drop: (wants: WantsState) => boolean }>([
    { case: 'refused', drop: (wants) => wants.refused(unlink(A, 'g')) },
    {
      case: 'shown done by a read',
      drop: (wants) =>
        wants.dropSettled(A, { rows: [], waits: [], plan: null }, () => false),
    },
    {
      case: 'on a card a read no longer lists',
      drop: (wants) => wants.dropSettled(A, undefined, () => false),
    },
  ])('stoppedLine_EndsWithItsUnlink ($case)', ({ drop }) => {
    const { wants } = setUp();
    wants.link('g', [A]);
    wants.forget('g', { session: null, stoppedOf: () => 'stopped' });

    const moves = wants.endsOf(A, undefined);
    const isDropped = drop(wants);

    expect({ moves, isDropped, record: wants.record() }).toEqual({
      moves: [unlink(A, 'g', 'stopped')],
      isDropped: true,
      record: NONE,
    });
  });

  it('stoppedLine_OutlivesTheAnswerToAnOlderUnlink', () => {
    const { wants } = setUp();
    wants.link('g', [A]);
    wants.forget('g');
    wants.link('g', [A]);
    wants.forget('g', { session: null, stoppedOf: () => 'second' });

    wants.settled(unlink(A, 'g'));

    expect(wants.endsOf(A, undefined)).toEqual([unlink(A, 'g', 'second')]);
  });

  it('forget_CutsALongStoppedLine', () => {
    const { wants } = setUp();
    wants.link('g', [A]);

    wants.forget('g', {
      session: null,
      stoppedOf: () => '\u{1F642}'.repeat(501),
    });

    expect(Array.from(wants.record().stops.g[A])).toHaveLength(500);
  });

  it.each<{
    case: string;
    folder: string | null;
    read: string | null;
    moves: CardMove[];
    isDropped: boolean;
  }>([
    {
      case: 'another folder shown',
      folder: '/b',
      read: '/a',
      moves: [plan(A, '/b')],
      isDropped: false,
    },
    {
      case: 'the folder shown',
      folder: '/b',
      read: '/b',
      moves: [],
      isDropped: true,
    },
    {
      case: 'a clear while a folder is shown',
      folder: null,
      read: '/a',
      moves: [plan(A, null)],
      isDropped: false,
    },
    {
      case: 'a clear while none is shown',
      folder: null,
      read: null,
      moves: [],
      isDropped: true,
    },
  ])('plan_IsWantedUntilAReadShowsIt ($case)', (row) => {
    const { wants } = setUp();
    wants.setPlan(A, row.folder);
    const read: ReadCard = { rows: [], waits: [], plan: row.read };

    const moves = wants.lacking(A, read, true);
    const isDropped = wants.dropSettled(A, read, () => false);

    expect({ moves, isDropped, left: wants.movesOf(A) }).toEqual({
      moves: row.moves,
      isDropped: row.isDropped,
      left: row.isDropped ? [] : [plan(A, row.folder)],
    });
  });

  it('planOutcome_DropsOnlyItsOwnFolder', () => {
    const { wants } = setUp();
    wants.setPlan(A, '/b');

    const older = [wants.settled(plan(A, '/a')), wants.refused(plan(A, '/a'))];
    const own = wants.settled(plan(A, '/b'));

    expect({ older, own, record: wants.record() }).toEqual({
      older: [false, false],
      own: true,
      record: NONE,
    });
  });

  it('takeKept_HoldsTheNewestSessionsAndAnswersOnce', () => {
    const { wants } = setUp();
    for (let at = 0; at <= 200; at += 1) {
      wants.link('w', [A]);
      wants.forget('w', { session: `s${at}`, stoppedOf: () => null });
    }

    expect({
      oldest: wants.takeKept('s0'),
      second: wants.takeKept('s1'),
      newest: wants.takeKept('s200'),
      again: wants.takeKept('s200'),
    }).toEqual({ oldest: [], second: [A], newest: [A], again: [] });
  });
});
