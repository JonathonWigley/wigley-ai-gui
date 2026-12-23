import { describe, expect, it } from 'vitest';
import {
  type Initiative,
  type InitiativeWaitsKind,
  needYouCount,
  needsYou,
  UNROUTED_WAITS,
} from '../contract';
import { intakeOpen } from '../contract.test-support';
import {
  initiativesModel,
  localMidnightOf,
  type NeedsYouReason,
  nextLocalMidnightOf,
} from './initiatives-model';

function initiative(
  id: string,
  state: Initiative['state'],
  owner: string | null = null,
  waits: readonly InitiativeWaitsKind[] = ['answer'],
): Initiative {
  return {
    id,
    text: `ask ${id}`,
    title: null,
    state,
    open: intakeOpen(state),
    owner,
    waits: waiting(...waits),
    updated: '2026-12-02T10:00:00Z',
    rows: [],
    decisions: [],
    until: null,
    origin: null,
    closed: null,
    unrouted: false,
    route: null,
    rank: null,
    when: null,
    due: null,
    verdict: null,
    note: null,
    ask: null,
    for: [],
  };
}

// Card `managers/<name>` waiting on nothing, with `fields` over it.
function card(
  name: string,
  state: Initiative['state'],
  fields: Partial<Initiative> = {},
): Initiative {
  return { ...initiative(`managers/${name}`, state, null, []), ...fields };
}

function waiting(...kinds: InitiativeWaitsKind[]): Initiative['waits'] {
  return kinds.map((kind) => ({ kind, text: null }));
}

const SINCE = new Date(2026, 11, 14).getTime();
const NOW = SINCE + 3_600_000;

describe('needsYou', () => {
  // Breaks if an initiative the tool calls not open needs the user with waits, an open one without waits does,
  // openness is read from the state word rather than the tool's `open`, or a captured card needs the user without
  // being unrouted.
  it.each<{
    state: Initiative['state'];
    open: boolean;
    unrouted?: boolean;
    waits: InitiativeWaitsKind[];
    expected: boolean;
  }>([
    { state: 'routed', open: true, waits: ['review'], expected: true },
    {
      state: 'routed',
      open: true,
      waits: ['answer', 'review'],
      expected: true,
    },
    { state: 'routed', open: true, waits: [], expected: false },
    { state: 'parked', open: false, waits: ['answer'], expected: false },
    { state: 'in progress', open: false, waits: ['input'], expected: false },
    {
      state: 'captured',
      open: false,
      unrouted: true,
      waits: ['answer', 'input'],
      expected: true,
    },
    { state: 'captured', open: false, waits: ['input'], expected: false },
    { state: 'moved', open: false, waits: ['answer'], expected: false },
  ])(
    'needsYou ($state, open $open, unrouted $unrouted, waits $waits)',
    ({ state, open, unrouted = false, waits, expected }) => {
      const routed = initiative('managers/I1', state, null, waits);
      expect(needsYou({ ...routed, open, unrouted })).toBe(expected);
    },
  );

  // Breaks if the count takes initiatives `needsYou` leaves out, or leaves out an unrouted captured card.
  it('needYouCount counts the initiatives that need the user', () => {
    expect(
      needYouCount([
        initiative('managers/I1', 'new'),
        initiative('managers/I2', 'routed', null, []),
        initiative('managers/I3', 'in progress', null, ['review']),
        initiative('managers/I4', 'parked'),
        initiative('managers/I5', 'done'),
        {
          ...initiative('managers/I6', 'captured', null, ['input']),
          unrouted: true,
        },
      ]),
    ).toBe(3);
  });
});

describe('initiativesModel', () => {
  // Breaks if a card lands in two buckets or a wrong one, a card shows one reason for several waits or leaves their
  // order, the unrouted mark is read as `input` on an unrouted capture or as `unrouted` on a routed card, a
  // hidden capture shows, an absent worker row or any but the newest present one is taken, a parked card shows, Next
  // takes a card with a session, an unlisted route, an ask, an offered relay or a duty before it is due, or loses its
  // order, Done today reads `updated` or misses its edge at `since`, or another bucket leaves ledger order.
  it.each<{
    case: string;
    cards: Initiative[];
    expected: {
      needsYou?: [string, [NeedsYouReason, InitiativeWaitsKind][]][];
      inProgress?: [string, string][];
      next?: string[];
      doneToday?: string[];
    };
  }>([
    {
      case: 'each reason',
      cards: [
        card('I1', 'routed', { waits: waiting('review') }),
        card('I2', 'offered', { waits: waiting('pick') }),
        card('I3', 'captured', {
          waits: [UNROUTED_WAITS],
          unrouted: true,
        }),
        card('I4', 'in progress', { waits: waiting('install') }),
        card('I5', 'routed', {
          waits: waiting('owed'),
          ask: { kind: 'do', target: 'Send the brief' },
        }),
      ],
      expected: {
        needsYou: [
          ['managers/I1', [['review', 'review']]],
          ['managers/I2', [['pick', 'pick']]],
          ['managers/I3', [['unrouted', 'input']]],
          ['managers/I4', [['install', 'install']]],
          ['managers/I5', [['owed', 'owed']]],
        ],
      },
    },
    {
      case: 'reasons',
      cards: [
        card('I1', 'routed', { waits: waiting('answer', 'review') }),
        card('I2', 'captured', {
          waits: [{ kind: 'answer', text: null }, UNROUTED_WAITS],
          unrouted: true,
        }),
        card('I3', 'routed', { waits: [UNROUTED_WAITS] }),
      ],
      expected: {
        needsYou: [
          [
            'managers/I1',
            [
              ['answer', 'answer'],
              ['review', 'review'],
            ],
          ],
          [
            'managers/I2',
            [
              ['answer', 'answer'],
              ['unrouted', 'input'],
            ],
          ],
          ['managers/I3', [['input', 'input']]],
        ],
      },
    },
    {
      case: 'hidden capture',
      cards: [card('I1', 'captured', { waits: waiting('input') })],
      expected: {},
    },
    {
      case: 'newest present worker of rows',
      cards: [
        card('I1', 'in progress', {
          route: 'worker',
          rows: ['w2', 'w1', 'w9'],
        }),
      ],
      expected: { inProgress: [['managers/I1', 'w1']] },
    },
    {
      case: 'next by route',
      cards: [
        card('I1', 'routed', { route: 'worker' }),
        card('I2', 'routed', { route: 'follow-up' }),
        card('I3', 'routed', { route: 'research' }),
        card('I4', 'routed', { route: 'amend' }),
        card('I5', 'routed', { route: 'correction' }),
        card('I6', 'routed', { route: 'question' }),
        card('I7', 'new'),
        card('I8', 'routed', {
          route: 'follow-up',
          ask: { kind: 'push', target: 'main' },
        }),
      ],
      expected: {
        next: [
          'managers/I1',
          'managers/I2',
          'managers/I3',
          'managers/I4',
          'managers/I5',
        ],
      },
    },
    {
      case: 'next: picked relays, and work whose session is gone',
      cards: [
        card('I1', 'routed', { route: 'relay' }),
        card('I2', 'offered', { route: 'relay' }),
        card('I3', 'moved', { route: 'relay' }),
        card('I4', 'in progress', { route: 'worker', rows: ['w9'] }),
      ],
      expected: { next: ['managers/I1', 'managers/I4'] },
    },
    {
      case: 'next order: due duties, then rank, then id number',
      cards: [
        card('I10', 'routed', { route: 'worker' }),
        card('I9', 'routed', { route: 'worker' }),
        card('I8', 'routed', { route: 'worker', rank: 2 }),
        card('I7', 'routed', { route: 'follow-up', rank: 3 }),
        card('I11', 'routed', { route: 'follow-up', rank: 1 }),
        card('I12', 'routed', {
          route: 'duty',
          due: new Date(NOW).toISOString(),
        }),
        card('I13', 'routed', {
          route: 'duty',
          due: new Date(NOW + 1).toISOString(),
        }),
        card('I14', 'routed', { route: 'duty', when: 'every Monday' }),
      ],
      expected: {
        next: [
          'managers/I12',
          'managers/I11',
          'managers/I8',
          'managers/I7',
          'managers/I9',
          'managers/I10',
        ],
      },
    },
    {
      case: 'parked',
      cards: [
        card('I1', 'parked', { route: 'worker', until: 'reset' }),
        card('I2', 'parked', { route: 'worker' }),
      ],
      expected: {},
    },
    {
      case: 'done today edge',
      cards: [
        card('I1', 'done', { closed: SINCE }),
        card('I2', 'done', { closed: SINCE - 1 }),
        card('I3', 'dropped'),
      ],
      expected: { doneToday: ['managers/I1'] },
    },
    {
      case: 'done yesterday, unlinked today',
      cards: [
        card('I1', 'done', {
          closed: SINCE - 1,
          updated: new Date(SINCE + 3_600_000).toISOString(),
        }),
      ],
      expected: {},
    },
    {
      case: 'ledger order',
      cards: [
        card('I9', 'done', { closed: SINCE + 2 }),
        card('I5', 'routed', { waits: waiting('answer') }),
        card('I8', 'parked'),
        card('I2', 'in progress', { rows: ['w1'] }),
        card('I1', 'offered', { waits: waiting('pick') }),
        card('I3', 'routed', { rows: ['w2'] }),
        card('I10', 'done', { closed: SINCE + 1 }),
      ],
      expected: {
        needsYou: [
          ['managers/I5', [['answer', 'answer']]],
          ['managers/I1', [['pick', 'pick']]],
        ],
        inProgress: [
          ['managers/I2', 'w1'],
          ['managers/I3', 'w2'],
        ],
        doneToday: ['managers/I9', 'managers/I10'],
      },
    },
  ])('initiativesModel ($case)', ({ cards, expected }) => {
    const model = initiativesModel(cards, ['w1', 'w2'], SINCE, NOW);

    expect({
      needsYou: model.needsYou.map(({ initiative: { id }, reasons }) => [
        id,
        reasons.map(({ reason, waits }) => [reason, waits.kind]),
      ]),
      inProgress: model.inProgress.map(
        ({ initiative: { id }, workerRowId }) => [id, workerRowId],
      ),
      next: model.next.map(({ id }) => id),
      doneToday: model.doneToday.map(({ id }) => id),
    }).toEqual({
      needsYou: [],
      inProgress: [],
      next: [],
      doneToday: [],
      ...expected,
    });
  });
});

// Breaks if the day's start is taken in UTC rather than local time, or `now` at midnight moves to another day.
it.each<{ case: string; now: number; midnight: number; next: number }>([
  {
    case: 'mid-afternoon',
    now: new Date(2026, 11, 14, 15, 30).getTime(),
    midnight: new Date(2026, 11, 14).getTime(),
    next: new Date(2026, 11, 15).getTime(),
  },
  {
    case: 'exactly midnight',
    now: new Date(2026, 11, 14).getTime(),
    midnight: new Date(2026, 11, 14).getTime(),
    next: new Date(2026, 11, 15).getTime(),
  },
])('localMidnightOf_And_Next ($case)', ({ now, midnight, next }) => {
  expect([localMidnightOf(now), nextLocalMidnightOf(now)]).toEqual([
    midnight,
    next,
  ]);
});
