import { describe, expect, it } from 'vitest';
import {
  type Participant,
  type RoomMessage,
  SYSTEM_PARTICIPANT,
  sessionThread,
  USER_PARTICIPANT,
} from '../contract';
import { rowMessages } from './row-messages';

function agent(rowId: string, agentId: string | null): Participant {
  return { kind: 'agent', rowId, agentId, mirrorId: null, name: rowId };
}

const lead = agent('rA', null);
const leadWorker = agent('rA', 'w1');
const peer = agent('rB', null);
const quiet = agent('rC', null);

function message(
  room: string,
  id: number,
  fields: Partial<RoomMessage> & Pick<RoomMessage, 'from' | 'at'>,
): RoomMessage {
  return {
    id,
    room,
    thread: 'plan-x',
    to: [],
    kind: 'note',
    body: `${room} ${id}`,
    refs: [],
    replyTo: null,
    answerBy: null,
    onNoAnswer: null,
    key: null,
    userWord: false,
    ...fields,
  };
}

// `rooms` lists the record's keys in their written order.
function fakeSource(byRoom: Record<string, RoomMessage[]>) {
  return {
    rooms: async () => Object.keys(byRoom),
    messages: async (room: string, afterId: number) =>
      (byRoom[room] ?? []).filter(({ id }) => id > afterId),
  };
}

describe('rowMessages', () => {
  it.each<{
    case: string;
    byRoom: Record<string, RoomMessage[]>;
    rowId: string;
    untilMs: number;
    expected: string[];
  }>([
    {
      case: 'a post from the row',
      byRoom: {
        game: [
          message('game', 1, { from: lead, at: 100 }),
          message('game', 2, { from: peer, at: 150 }),
        ],
      },
      rowId: 'rA',
      untilMs: 200,
      expected: ['game 1'],
    },
    {
      case: 'a post addressed to the row',
      byRoom: {
        game: [
          message('game', 1, { from: peer, to: [quiet, lead], at: 120 }),
          message('game', 2, { from: peer, to: [quiet], at: 130 }),
        ],
      },
      rowId: 'rA',
      untilMs: 200,
      expected: ['game 1'],
    },
    {
      case: "a subagent's post from the row",
      byRoom: {
        game: [message('game', 3, { from: leadWorker, to: [peer], at: 140 })],
      },
      rowId: 'rA',
      untilMs: 200,
      expected: ['game 3'],
    },
    {
      case: "another row's untargeted post in the row's session thread",
      byRoom: {
        game: [
          message('game', 1, {
            from: peer,
            thread: sessionThread('rA'),
            at: 110,
          }),
        ],
      },
      rowId: 'rA',
      untilMs: 200,
      expected: ['game 1'],
    },
    {
      case: "the user's untargeted word in the row's session thread",
      byRoom: {
        game: [
          message('game', 1, {
            from: USER_PARTICIPANT,
            thread: sessionThread('rA'),
            userWord: true,
            at: 110,
          }),
        ],
      },
      rowId: 'rA',
      untilMs: 200,
      expected: ['game 1'],
    },
    {
      case: "an untargeted post in another row's session thread",
      byRoom: {
        game: [
          message('game', 1, {
            from: USER_PARTICIPANT,
            thread: sessionThread('rB'),
            userWord: true,
            at: 110,
          }),
          message('game', 2, {
            from: quiet,
            thread: sessionThread('rB'),
            at: 120,
          }),
        ],
      },
      rowId: 'rA',
      untilMs: 200,
      expected: [],
    },
    {
      case: 'an untargeted post in a shared thread',
      byRoom: { game: [message('game', 1, { from: peer, at: 110 })] },
      rowId: 'rA',
      untilMs: 200,
      expected: [],
    },
    {
      case: "a system entry in the row's session thread",
      byRoom: {
        game: [
          message('game', 1, {
            from: SYSTEM_PARTICIPANT,
            thread: sessionThread('rA'),
            kind: 'joined',
            at: 90,
          }),
        ],
      },
      rowId: 'rA',
      untilMs: 200,
      expected: [],
    },
    {
      case: 'a message after untilMs',
      byRoom: {
        game: [
          message('game', 1, { from: lead, at: 199 }),
          message('game', 2, { from: lead, at: 201 }),
        ],
      },
      rowId: 'rA',
      untilMs: 200,
      expected: ['game 1'],
    },
    {
      case: 'a message at untilMs',
      byRoom: { game: [message('game', 1, { from: lead, at: 200 })] },
      rowId: 'rA',
      untilMs: 200,
      expected: ['game 1'],
    },
    {
      case: 'two rooms, interleaved times',
      byRoom: {
        game: [
          message('game', 1, { from: lead, at: 100 }),
          message('game', 2, { from: peer, to: [lead], at: 300 }),
        ],
        side: [message('side', 1, { from: peer, to: [lead], at: 50 })],
      },
      rowId: 'rA',
      untilMs: 400,
      expected: ['side 1', 'game 1', 'game 2'],
    },
    {
      case: 'two messages with one at in two rooms',
      byRoom: {
        side: [message('side', 4, { from: lead, at: 100 })],
        game: [message('game', 7, { from: peer, to: [lead], at: 100 })],
      },
      rowId: 'rA',
      untilMs: 200,
      expected: ['game 7', 'side 4'],
    },
  ])(
    'rowMessages_KeepsTheRowsMessagesOldestFirst: $case',
    async ({ byRoom, rowId, untilMs, expected }) => {
      const kept = await rowMessages(fakeSource(byRoom), rowId, untilMs);

      expect(kept.map(({ body }) => body)).toEqual(expected);
    },
  );

  it('rowMessages_RoomReadRejects_Rejects', async () => {
    const failure = new Error('side.jsonl unreadable');
    const source = {
      rooms: async () => ['game', 'side'],
      messages: async (room: string) => {
        if (room === 'side') {
          throw failure;
        }
        return [message('game', 1, { from: lead, at: 100 })];
      },
    };

    await expect(rowMessages(source, 'rA', 200)).rejects.toBe(failure);
  });
});
