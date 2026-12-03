import { describe, expect, it } from 'vitest';
import {
  type ChatEntry,
  MAIN_AGENT_ID,
  type MessageNotice,
} from '../../../contracts/agent';
import type { ManagerNotification } from '../contract';
import {
  lastTurnReply,
  MANAGER_NOTIFICATIONS_KEPT,
  withNotice,
  withTakenIn,
} from './notifications';

const SENT: ChatEntry = {
  kind: 'user',
  id: 'u',
  at: 0,
  text: 'notice',
  images: [],
  delivery: null,
  raw: [],
};

function replied(text: string, agentId = MAIN_AGENT_ID): ChatEntry {
  return {
    kind: 'assistant',
    id: `a-${text}`,
    at: 0,
    agentId,
    text,
    streaming: false,
    raw: [],
  };
}

describe('lastTurnReply', () => {
  // Breaks if the Worker chat shows a reply from before the turn's message, a subagent's text, or a blank one.
  it.each([
    {
      given: 'a reply after the message',
      entries: [SENT, replied(' Merged. ')],
      reply: 'Merged.',
    },
    {
      given: 'two replies',
      entries: [SENT, replied('Looking.'), replied('Merged.')],
      reply: 'Merged.',
    },
    {
      given: 'only a reply before the message',
      entries: [replied('Old.'), SENT],
      reply: null,
    },
    {
      given: "a subagent's text",
      entries: [SENT, replied('sub', 'agent-1')],
      reply: null,
    },
    { given: 'a blank reply', entries: [SENT, replied('  ')], reply: null },
  ])('lastTurnReply_ReadsTheTurnsLastReply ($given)', ({ entries, reply }) => {
    expect(lastTurnReply(entries)).toBe(reply);
  });
});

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
