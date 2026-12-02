import { describe, expect, it } from 'vitest';
import type { ManagerNotification } from '../contract';
import type { WorkerChatInput } from '../layouts/layout';
import { clockText, workerChatModel } from './worker-chat-model';

// Local times, so the clock and day text read the same in any time zone.
function localAt(month: number, day: number, hour: number, minute = 0) {
  return new Date(2026, month - 1, day, hour, minute).getTime();
}

const NOW = localAt(12, 2, 15);

// A notification `id` at `at`, a `result` taken in from `Fix login` unless `overrides` says otherwise.
function note(
  id: string,
  at: number,
  overrides: Partial<ManagerNotification> = {},
): ManagerNotification {
  return {
    id,
    at,
    from: 'Fix login',
    kind: 'result',
    summary: `summary ${id}`,
    takenIn: true,
    ...overrides,
  };
}

// `count` notifications `n1`… a minute apart, newest first as the slot holds them, each taken in but those named.
function notes(
  count: number,
  notTakenIn: readonly string[] = [],
): ManagerNotification[] {
  return Array.from({ length: count }, (_, index) => {
    const id = `n${index + 1}`;
    return note(id, localAt(12, 2, 10, index), {
      takenIn: !notTakenIn.includes(id),
    });
  }).reverse();
}

const WORKERS = [
  { rowId: 'w1', title: 'Fix login' },
  { rowId: 'w2', title: 'Fix login' },
  { rowId: 'w3', title: 'Docs' },
];

// The shown ids, oldest first, and the markers.
function shape(input: WorkerChatInput) {
  return {
    ids: input.messages.map(({ id }) => id),
    earlier: input.earlier,
    firstNotTakenIn: input.firstNotTakenIn,
    lastTakenIn: input.lastTakenIn,
  };
}

describe('workerChatModel', () => {
  // Breaks if the newest shows first, the cut keeps the oldest, the earlier count is off, a marker lands on the wrong
  // message, a warning kind loses its warn, a day line reads the wrong day, or a sender links a row the manager's
  // workers do not hold, or not the first with its title.
  it.each<{
    case: string;
    list: ManagerNotification[];
    showAll?: boolean;
    select: (input: WorkerChatInput) => unknown;
    expected: unknown;
  }>([
    {
      case: 'five of twelve with earlier 7',
      list: notes(12, ['n12']),
      select: shape,
      expected: {
        ids: ['n8', 'n9', 'n10', 'n11', 'n12'],
        earlier: 7,
        firstNotTakenIn: 'n12',
        lastTakenIn: 'n11',
      },
    },
    {
      case: 'show all',
      list: notes(12, ['n12']),
      showAll: true,
      select: shape,
      expected: {
        ids: [
          'n1',
          'n2',
          'n3',
          'n4',
          'n5',
          'n6',
          'n7',
          'n8',
          'n9',
          'n10',
          'n11',
          'n12',
        ],
        earlier: 0,
        firstNotTakenIn: 'n12',
        lastTakenIn: 'n11',
      },
    },
    {
      case: 'question and blocker warn',
      list: (['question', 'blocker', 'handoff', 'result', 'stopped', 'note'] as const)
        .map((kind, index) =>
          note(`k${index}`, localAt(12, 2, 9, index), { kind }),
        )
        .reverse(),
      showAll: true,
      select: (input) =>
        input.messages.map(({ kind, warn }) => `${kind} ${warn}`),
      expected: [
        'question true',
        'blocker true',
        'handoff false',
        'result false',
        'stopped false',
        'note false',
      ],
    },
    {
      case: 'markers: divider and seen',
      list: notes(4, ['n3', 'n4']),
      select: shape,
      expected: {
        ids: ['n1', 'n2', 'n3', 'n4'],
        earlier: 0,
        firstNotTakenIn: 'n3',
        lastTakenIn: 'n2',
      },
    },
    {
      case: 'markers: taken in below the divider has no seen mark',
      list: notes(4, ['n2']),
      select: shape,
      expected: {
        ids: ['n1', 'n2', 'n3', 'n4'],
        earlier: 0,
        firstNotTakenIn: 'n2',
        lastTakenIn: null,
      },
    },
    {
      case: 'all taken in: no divider',
      list: notes(3),
      select: shape,
      expected: {
        ids: ['n1', 'n2', 'n3'],
        earlier: 0,
        firstNotTakenIn: null,
        lastTakenIn: 'n3',
      },
    },
    {
      case: 'day lines',
      list: [
        note('d1', localAt(11, 30, 10)),
        note('d2', localAt(12, 1, 23, 59)),
        note('d3', localAt(12, 2, 0, 1)),
        note('d4', localAt(12, 2, 16)),
      ].reverse(),
      select: (input) => input.messages.map(({ id, day }) => `${id} ${day}`),
      expected: ['d1 Nov 30', 'd2 Yesterday', 'd3 Today', 'd4 Today'],
    },
    {
      case: 'from matches a worker',
      list: [
        note('a', localAt(12, 2, 9), { from: 'Fix login' }),
        note('b', localAt(12, 2, 10), { from: 'Docs' }),
      ].reverse(),
      select: (input) =>
        input.messages.map(({ from, workerRowId }) => `${from} ${workerRowId}`),
      expected: ['Fix login w1', 'Docs w3'],
    },
    {
      case: 'from matches no worker',
      list: [
        note('a', localAt(12, 2, 9), { from: 'Other manager worker' }),
      ],
      select: (input) => input.messages.map(({ workerRowId }) => workerRowId),
      expected: [null],
    },
  ])('workerChatModel ($case)', ({ list, showAll = false, select, expected }) => {
    const input = workerChatModel(list, WORKERS, showAll, NOW);

    expect(select(input)).toEqual(expected);
  });
});

describe('clockText', () => {
  // Breaks on 12-hour text, an unpadded hour or minute, or UTC in place of local time.
  it.each([
    { case: 'a morning time', at: localAt(12, 2, 9, 5), expected: '09:05' },
    {
      case: 'an afternoon time',
      at: localAt(12, 2, 14, 30),
      expected: '14:30',
    },
    {
      case: 'just after midnight',
      at: localAt(12, 2, 0, 7),
      expected: '00:07',
    },
  ])('clockText ($case)', ({ at, expected }) => {
    expect(clockText(at)).toBe(expected);
  });
});
