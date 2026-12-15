import { describe, expect, it } from 'vitest';
import {
  type Initiative,
  type InitiativeWaitsKind,
  needYouCount,
  needsYou,
} from '../contract';
import { intakeOpen } from '../contract.test-support';
import { initiativesModel } from './initiatives-model';

function initiative(
  id: string,
  state: Initiative['state'],
  owner: string | null = null,
  waits: InitiativeWaitsKind | null = 'answer',
): Initiative {
  return {
    id,
    text: `ask ${id}`,
    title: null,
    state,
    open: intakeOpen(state),
    owner,
    waits: waits === null ? null : { kind: waits, text: null },
    updated: '2026-12-02T10:00:00Z',
    rows: [],
    until: null,
    origin: null,
    closed: null,
    unrouted: false,
  };
}

const LOGIN = { rowId: 'w1', title: 'Fix login' };
const LOGIN_TOO = { rowId: 'w2', title: 'Fix login' };
const DOCS = { rowId: 'w3', title: 'Docs pass' };

describe('needsYou', () => {
  // Breaks if an initiative the tool calls not open needs the user with waits, an open one without waits does,
  // openness is read from the state word rather than the tool's `open`, or a captured card needs the user without
  // being unrouted.
  it.each<{
    state: Initiative['state'];
    open: boolean;
    unrouted?: boolean;
    waits: InitiativeWaitsKind | null;
    expected: boolean;
  }>([
    { state: 'routed', open: true, waits: 'review', expected: true },
    { state: 'routed', open: true, waits: null, expected: false },
    { state: 'parked', open: false, waits: 'answer', expected: false },
    { state: 'in progress', open: false, waits: 'input', expected: false },
    {
      state: 'captured',
      open: false,
      unrouted: true,
      waits: 'input',
      expected: true,
    },
    { state: 'captured', open: false, waits: 'input', expected: false },
    { state: 'moved', open: false, waits: 'answer', expected: false },
  ])(
    'needsYou ($state, open $open, unrouted $unrouted, waits $waits)',
    ({ state, open, unrouted = false, waits, expected }) => {
      const card = initiative('managers/I1', state, null, waits);
      expect(needsYou({ ...card, open, unrouted })).toBe(expected);
    },
  );

  // Breaks if the count takes initiatives `needsYou` leaves out, or leaves out an unrouted captured card.
  it('needYouCount counts the initiatives that need the user', () => {
    expect(
      needYouCount([
        initiative('managers/I1', 'new'),
        initiative('managers/I2', 'routed', null, null),
        initiative('managers/I3', 'in progress', null, 'review'),
        initiative('managers/I4', 'parked'),
        initiative('managers/I5', 'done'),
        {
          ...initiative('managers/I6', 'captured', null, 'input'),
          unrouted: true,
        },
      ]),
    ).toBe(3);
  });
});

describe('initiativesModel', () => {
  // Breaks if an initiative that does not need the user is grouped, the groups leave their answer, review, input
  // order, an empty group shows, a worker is matched by anything but its title, or the ledger's order is lost.
  it.each<{
    case: string;
    initiatives: Initiative[];
    workers: { rowId: string; title: string }[];
    expected: {
      groups: [InitiativeWaitsKind, [string, string[]][]][];
      parked: string[];
    };
  }>([
    {
      case: 'a worker owns one',
      initiatives: [initiative('managers/I1', 'in progress', 'Fix login')],
      workers: [DOCS, LOGIN],
      expected: { groups: [['answer', [['managers/I1', ['w1']]]]], parked: [] },
    },
    {
      case: 'two workers share an owner title',
      initiatives: [initiative('managers/I1', 'routed', 'Fix login')],
      workers: [LOGIN_TOO, DOCS, LOGIN],
      expected: {
        groups: [['answer', [['managers/I1', ['w2', 'w1']]]]],
        parked: [],
      },
    },
    {
      case: 'no owner: no workers',
      initiatives: [initiative('managers/I1', 'new')],
      workers: [LOGIN, DOCS],
      expected: { groups: [['answer', [['managers/I1', []]]]], parked: [] },
    },
    {
      case: 'owner names no present worker',
      initiatives: [initiative('managers/I1', 'in progress', 'Gone worker')],
      workers: [LOGIN, DOCS],
      expected: { groups: [['answer', [['managers/I1', []]]]], parked: [] },
    },
    {
      case: 'open without waits, parked, done and dropped are in no group',
      initiatives: [
        initiative('managers/I1', 'routed', 'Fix login', 'answer'),
        initiative('managers/I2', 'in progress', 'Docs pass', null),
        initiative('managers/I3', 'new', null, 'review'),
        initiative('managers/I4', 'parked', null, 'input'),
        initiative('managers/I5', 'done', 'Fix login', 'answer'),
        initiative('managers/I6', 'dropped', null, 'review'),
      ],
      workers: [LOGIN, DOCS],
      expected: {
        groups: [
          ['answer', [['managers/I1', ['w1']]]],
          ['review', [['managers/I3', []]]],
        ],
        parked: ['managers/I4'],
      },
    },
    {
      case: 'groups in kind order, ledger order within',
      initiatives: [
        initiative('managers/I3', 'in progress', 'Docs pass', 'input'),
        initiative('managers/I4', 'new', null, 'review'),
        initiative('managers/I1', 'new', null, 'answer'),
        initiative('managers/I2', 'routed', 'Fix login', 'answer'),
      ],
      workers: [LOGIN, DOCS],
      expected: {
        groups: [
          [
            'answer',
            [
              ['managers/I1', []],
              ['managers/I2', ['w1']],
            ],
          ],
          ['review', [['managers/I4', []]]],
          ['input', [['managers/I3', ['w3']]]],
        ],
        parked: [],
      },
    },
    {
      case: 'none needs the user',
      initiatives: [
        initiative('managers/I1', 'in progress', 'Fix login', null),
        initiative('managers/I2', 'parked'),
      ],
      workers: [LOGIN],
      expected: { groups: [], parked: ['managers/I2'] },
    },
  ])('initiativesModel ($case)', ({ initiatives, workers, expected }) => {
    const model = initiativesModel(initiatives, workers);

    expect({
      groups: model.groups.map(({ kind, entries }) => [
        kind,
        entries.map(({ initiative: { id }, workerRowIds }) => [
          id,
          workerRowIds,
        ]),
      ]),
      parked: model.parked.map(({ id }) => id),
    }).toEqual(expected);
  });
});
