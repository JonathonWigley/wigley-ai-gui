import { describe, expect, it } from 'vitest';
import {
  type Initiative,
  type InitiativeWaitsKind,
  needYouCount,
  needsYou,
} from '../contract';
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
    owner,
    waits: waits === null ? null : { kind: waits, text: null },
    updated: '2026-12-02T10:00:00Z',
  };
}

const LOGIN = { rowId: 'w1', title: 'Fix login' };
const LOGIN_TOO = { rowId: 'w2', title: 'Fix login' };
const DOCS = { rowId: 'w3', title: 'Docs pass' };

describe('needsYou', () => {
  // Breaks if a parked or closed initiative with waits needs the user, or an open one without waits does.
  it.each<{
    state: Initiative['state'];
    waits: InitiativeWaitsKind | null;
    expected: boolean;
  }>([
    { state: 'new', waits: 'answer', expected: true },
    { state: 'new', waits: null, expected: false },
    { state: 'routed', waits: 'review', expected: true },
    { state: 'routed', waits: null, expected: false },
    { state: 'in progress', waits: 'input', expected: true },
    { state: 'in progress', waits: null, expected: false },
    { state: 'parked', waits: 'answer', expected: false },
    { state: 'parked', waits: null, expected: false },
    { state: 'done', waits: 'review', expected: false },
    { state: 'done', waits: null, expected: false },
    { state: 'dropped', waits: 'input', expected: false },
    { state: 'dropped', waits: null, expected: false },
  ])('needsYou ($state, waits $waits)', ({ state, waits, expected }) => {
    expect(needsYou(initiative('a', state, null, waits))).toBe(expected);
  });

  // Breaks if the count takes initiatives `needsYou` leaves out.
  it('needYouCount counts the initiatives that need the user', () => {
    expect(
      needYouCount([
        initiative('a', 'new'),
        initiative('b', 'routed', null, null),
        initiative('c', 'in progress', null, 'review'),
        initiative('d', 'parked'),
        initiative('e', 'done'),
      ]),
    ).toBe(2);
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
      done: string[];
    };
  }>([
    {
      case: 'a worker owns one',
      initiatives: [initiative('a', 'in progress', 'Fix login')],
      workers: [DOCS, LOGIN],
      expected: { groups: [['answer', [['a', ['w1']]]]], parked: [], done: [] },
    },
    {
      case: 'two workers share an owner title',
      initiatives: [initiative('a', 'routed', 'Fix login')],
      workers: [LOGIN_TOO, DOCS, LOGIN],
      expected: {
        groups: [['answer', [['a', ['w2', 'w1']]]]],
        parked: [],
        done: [],
      },
    },
    {
      case: 'no owner: no workers',
      initiatives: [initiative('a', 'new')],
      workers: [LOGIN, DOCS],
      expected: { groups: [['answer', [['a', []]]]], parked: [], done: [] },
    },
    {
      case: 'owner names no present worker',
      initiatives: [initiative('a', 'in progress', 'Gone worker')],
      workers: [LOGIN, DOCS],
      expected: { groups: [['answer', [['a', []]]]], parked: [], done: [] },
    },
    {
      case: 'open without waits, parked, done and dropped are in no group',
      initiatives: [
        initiative('a', 'routed', 'Fix login', 'answer'),
        initiative('b', 'in progress', 'Docs pass', null),
        initiative('c', 'new', null, 'review'),
        initiative('d', 'parked', null, 'input'),
        initiative('e', 'done', 'Fix login', 'answer'),
        initiative('f', 'dropped', null, 'review'),
      ],
      workers: [LOGIN, DOCS],
      expected: {
        groups: [
          ['answer', [['a', ['w1']]]],
          ['review', [['c', []]]],
        ],
        parked: ['d'],
        done: ['e'],
      },
    },
    {
      case: 'groups in kind order, ledger order within',
      initiatives: [
        initiative('c', 'in progress', 'Docs pass', 'input'),
        initiative('d', 'new', null, 'review'),
        initiative('a', 'new', null, 'answer'),
        initiative('b', 'routed', 'Fix login', 'answer'),
      ],
      workers: [LOGIN, DOCS],
      expected: {
        groups: [
          [
            'answer',
            [
              ['a', []],
              ['b', ['w1']],
            ],
          ],
          ['review', [['d', []]]],
          ['input', [['c', ['w3']]]],
        ],
        parked: [],
        done: [],
      },
    },
    {
      case: 'none needs the user',
      initiatives: [
        initiative('a', 'in progress', 'Fix login', null),
        initiative('b', 'parked'),
      ],
      workers: [LOGIN],
      expected: { groups: [], parked: ['b'], done: [] },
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
      done: model.done.map(({ id }) => id),
    }).toEqual(expected);
  });
});
