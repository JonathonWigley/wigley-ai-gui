import { describe, expect, it } from 'vitest';
import type { Initiative } from '../contract';
import { initiativesModel } from './initiatives-model';

function initiative(
  id: string,
  state: Initiative['state'],
  owner: string | null = null,
): Initiative {
  return {
    id,
    text: `ask ${id}`,
    state,
    owner,
    updated: '2026-12-02T10:00:00Z',
  };
}

const LOGIN = { rowId: 'w1', title: 'Fix login' };
const LOGIN_TOO = { rowId: 'w2', title: 'Fix login' };
const DOCS = { rowId: 'w3', title: 'Docs pass' };

describe('initiativesModel', () => {
  // Breaks if a closed initiative lands in `open`, a dropped one shows, a worker is matched by anything but its
  // title, or the ledger's order is lost.
  it.each<{
    case: string;
    initiatives: Initiative[];
    workers: { rowId: string; title: string }[];
    expected: { open: [string, string[]][]; parked: string[]; done: string[] };
  }>([
    {
      case: 'a worker owns one',
      initiatives: [initiative('a', 'in progress', 'Fix login')],
      workers: [DOCS, LOGIN],
      expected: { open: [['a', ['w1']]], parked: [], done: [] },
    },
    {
      case: 'two workers share an owner title',
      initiatives: [initiative('a', 'routed', 'Fix login')],
      workers: [LOGIN_TOO, DOCS, LOGIN],
      expected: { open: [['a', ['w2', 'w1']]], parked: [], done: [] },
    },
    {
      case: 'no owner: no workers',
      initiatives: [initiative('a', 'new')],
      workers: [LOGIN, DOCS],
      expected: { open: [['a', []]], parked: [], done: [] },
    },
    {
      case: 'owner names no present worker',
      initiatives: [initiative('a', 'in progress', 'Gone worker')],
      workers: [LOGIN, DOCS],
      expected: { open: [['a', []]], parked: [], done: [] },
    },
    {
      case: 'parked and done split out, dropped left out',
      initiatives: [
        initiative('a', 'done', 'Fix login'),
        initiative('b', 'parked'),
        initiative('c', 'dropped', 'Docs pass'),
        initiative('d', 'new'),
        initiative('e', 'done'),
      ],
      workers: [LOGIN, DOCS],
      expected: { open: [['d', []]], parked: ['b'], done: ['a', 'e'] },
    },
    {
      case: 'ledger order kept',
      initiatives: [
        initiative('c', 'in progress', 'Docs pass'),
        initiative('a', 'new'),
        initiative('b', 'routed', 'Fix login'),
      ],
      workers: [LOGIN, DOCS],
      expected: {
        open: [
          ['c', ['w3']],
          ['a', []],
          ['b', ['w1']],
        ],
        parked: [],
        done: [],
      },
    },
  ])('initiativesModel ($case)', ({ initiatives, workers, expected }) => {
    const model = initiativesModel(initiatives, workers);

    expect({
      open: model.open.map(({ initiative: { id }, workerRowIds }) => [
        id,
        workerRowIds,
      ]),
      parked: model.parked.map(({ id }) => id),
      done: model.done.map(({ id }) => id),
    }).toEqual(expected);
  });
});
