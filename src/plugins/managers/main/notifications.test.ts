import { describe, expect, it } from 'vitest';
import type { MessageNotice } from '../../../contracts/agent';
import type { ManagerNotification } from '../contract';
import {
  MANAGER_NOTIFICATIONS_KEPT,
  withNotice,
  withTakenIn,
} from './notifications';

function notice(id: string): MessageNotice {
  return { id, from: 'Fix login', kind: 'question', summary: `asks ${id}` };
}

function item(id: string, at: number, takenIn = false): ManagerNotification {
  return {
    id,
    at,
    from: 'Fix login',
    kind: 'question',
    summary: `asks ${id}`,
    takenIn,
  };
}

// `count` items, newest first: `n-<count>` at `count` down to `n-1` at 1.
function itemsNewestFirst(count: number): ManagerNotification[] {
  return Array.from({ length: count }, (_, i) =>
    item(`n-${count - i}`, count - i),
  );
}

const FULL = itemsNewestFirst(MANAGER_NOTIFICATIONS_KEPT);

describe('notifications', () => {
  // Breaks if the cut keeps the oldest, a new notice lands last or taken in, or a take-in marks the wrong item or
  // copies a list it leaves alone.
  it.each<{
    given: string;
    list: readonly ManagerNotification[];
    change: (
      list: readonly ManagerNotification[],
    ) => readonly ManagerNotification[];
    expected: readonly ManagerNotification[] | 'same';
  }>([
    {
      given: 'a first notice',
      list: [],
      change: (list) => withNotice(list, notice('a'), 7),
      expected: [item('a', 7)],
    },
    {
      given: 'a notice past the kept count',
      list: FULL,
      change: (list) => withNotice(list, notice('new'), 99),
      expected: [item('new', 99), ...FULL.slice(0, -1)],
    },
    {
      given: 'a take-in by id',
      list: [item('b', 2), item('a', 1)],
      change: (list) => withTakenIn(list, 'a'),
      expected: [item('b', 2), item('a', 1, true)],
    },
    {
      given: 'an id with no open item',
      list: [item('b', 2), item('a', 1, true)],
      change: (list) => withTakenIn(list, 'a'),
      expected: 'same',
    },
    {
      given: 'two items with one id',
      list: [item('a', 3, true), item('a', 2), item('a', 1)],
      change: (list) => withTakenIn(list, 'a'),
      expected: [item('a', 3, true), item('a', 2, true), item('a', 1)],
    },
  ])('withNotice_AndWithTakenIn: $given', ({ list, change, expected }) => {
    const changed = change(list);

    if (expected === 'same') {
      expect(changed).toBe(list);
    } else {
      expect(changed).toEqual(expected);
    }
  });
});
