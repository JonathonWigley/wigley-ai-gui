import { describe, expect, it } from 'vitest';
import type { Participant, RoomMessage } from '../../chatroom/contract';
import {
  type RetroRequest,
  requestFilePath,
  retroRequest,
} from './request-file';
import type { RetroItem } from './retro-queue';

const T1 = Date.UTC(2026, 11, 2, 9, 30, 0);
const T2 = Date.UTC(2026, 11, 2, 9, 45, 0);

function participant(
  kind: Participant['kind'],
  name: string,
  rowId: string | null = null,
): Participant {
  return { kind, rowId, agentId: null, mirrorId: null, name };
}

const MANAGER = participant('agent', 'Docs', 'm');
const WORKER = participant('agent', 'Fix login', 'w');
const USER = participant('human', 'you');
const SLACK = participant('mirror', 'slack');

function message(
  id: number,
  fields: Pick<RoomMessage, 'from' | 'to' | 'at' | 'userWord'>,
): RoomMessage {
  return {
    id,
    room: 'project',
    thread: 'plan-x',
    kind: 'note',
    body: `body ${id}`,
    refs: [],
    replyTo: null,
    answerBy: null,
    onNoAnswer: null,
    key: null,
    ...fields,
  };
}

const FROM_MANAGER = message(1, {
  from: MANAGER,
  to: [WORKER],
  at: T1,
  userWord: false,
});
const FROM_USER = message(2, {
  from: USER,
  to: [MANAGER, WORKER],
  at: T2,
  userWord: true,
});
const FROM_VERIFIED_MIRROR = message(3, {
  from: SLACK,
  to: [],
  at: T2,
  userWord: true,
});

const ITEM: RetroItem = {
  hostIds: ['hw'],
  profile: 'work',
  title: 'Fix login',
};

describe('request-file', () => {
  it.each<{
    case: string;
    item: RetroItem;
    messages: RoomMessage[];
    expected: RetroRequest;
  }>([
    {
      case: 'a close item writes until null and its messages',
      item: {
        ...ITEM,
        rowId: 'w',
        trigger: 'close',
        until: new Date(T2).toISOString(),
      },
      messages: [FROM_MANAGER, FROM_USER],
      expected: {
        version: 1,
        sessions: [
          {
            hostId: 'hw',
            until: null,
            trigger: 'close',
            note: null,
            manager: null,
            messages: [
              {
                at: '2026-12-02T09:30:00.000Z',
                from: 'Docs',
                fromUser: false,
                to: ['Fix login'],
                kind: 'note',
                body: 'body 1',
              },
              {
                at: '2026-12-02T09:45:00.000Z',
                from: 'you',
                fromUser: true,
                to: ['Docs', 'Fix login'],
                kind: 'note',
                body: 'body 2',
              },
            ],
          },
        ],
      },
    },
    {
      case: 'a stretch writes its until and trigger',
      item: {
        ...ITEM,
        hostIds: ['hm'],
        rowId: 'm',
        trigger: 'managerCompaction',
        until: '2026-12-02T09:45:00.000Z',
      },
      messages: [],
      expected: {
        version: 1,
        sessions: [
          {
            hostId: 'hm',
            until: '2026-12-02T09:45:00.000Z',
            trigger: 'managerCompaction',
            note: null,
            manager: null,
            messages: [],
          },
        ],
      },
    },
    {
      case: 'an asked item writes its note',
      item: {
        ...ITEM,
        hostIds: ['hm'],
        rowId: 'm',
        trigger: 'asked',
        until: '2026-12-02T09:30:00.000Z',
        note: 'user said: always run the tests',
      },
      messages: [],
      expected: {
        version: 1,
        sessions: [
          {
            hostId: 'hm',
            until: '2026-12-02T09:30:00.000Z',
            trigger: 'asked',
            note: 'user said: always run the tests',
            manager: null,
            messages: [],
          },
        ],
      },
    },
    {
      case: "a worker's close writes its manager",
      item: {
        ...ITEM,
        rowId: 'w',
        trigger: 'close',
        until: '2026-12-02T09:30:00.000Z',
        manager: { hostId: 'hm', title: 'Docs' },
      },
      messages: [],
      expected: {
        version: 1,
        sessions: [
          {
            hostId: 'hw',
            until: null,
            trigger: 'close',
            note: null,
            manager: { hostId: 'hm', title: 'Docs' },
            messages: [],
          },
        ],
      },
    },
    {
      case: 'an old item with no new fields writes trigger close, null fields and no messages',
      item: ITEM,
      messages: [],
      expected: {
        version: 1,
        sessions: [
          {
            hostId: 'hw',
            until: null,
            trigger: 'close',
            note: null,
            manager: null,
            messages: [],
          },
        ],
      },
    },
    {
      case: "a verified mirror's post is fromUser",
      item: {
        ...ITEM,
        rowId: 'w',
        trigger: 'clear',
        until: '2026-12-02T09:45:00.000Z',
      },
      messages: [FROM_VERIFIED_MIRROR],
      expected: {
        version: 1,
        sessions: [
          {
            hostId: 'hw',
            until: null,
            trigger: 'clear',
            note: null,
            manager: null,
            messages: [
              {
                at: '2026-12-02T09:45:00.000Z',
                from: 'slack',
                fromUser: true,
                to: [],
                kind: 'note',
                body: 'body 3',
              },
            ],
          },
        ],
      },
    },
  ])(
    'retroRequest_BuildsEachSession: $case',
    ({ item, messages, expected }) => {
      expect(retroRequest(item, messages)).toEqual(expected);
    },
  );

  it('requestFilePath_IsTheFirstHostIdInRequests', () => {
    expect(requestFilePath({ ...ITEM, hostIds: ['h1', 'h2'] })).toBe(
      'requests/h1.json',
    );
  });
});
