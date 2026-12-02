import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  MessageNotice,
  NoticeKind,
  UserMessage,
} from '../../../contracts/agent';
import type { Disposable } from '../../../contracts/disposable';
import { createListeners, type Listeners } from '../../../shared/listeners';
import { createMemoryFiles } from '../../../shared/memory-files';
import type {
  ChatSessionInfo,
  NoticedText,
  SendPrefix,
} from '../../chat/contract';
import type { AgentSession } from '../../sessions/contract';
import {
  type Participant,
  type PostKind,
  type RoomMessage,
  USER_PARTICIPANT,
} from '../contract';
import { deliveredText, noticeOf, startDelivery } from './delivery';
import { createMemoryRoomStore } from './memory-room-store';
import {
  createRoomService,
  type HumanPostRequest,
  type PostRequest,
  type RoomService,
} from './room-service';
import { createRoster, type Roster } from './roster';

const ROOM = 'game';
const TITLES: Record<string, string> = {
  rA: 'Lead',
  rB: 'Peer',
  rC: 'Term',
  rM: 'Boss',
  rW: 'Worker',
  rN: 'Chief',
};
const PROFILES: Record<string, string> = {
  rA: 'work',
  rB: 'work',
  rM: 'work',
  rW: 'work',
  rN: 'work',
};
// rW reports to rM; rM and rN are reported to.
const REPORTS_TO: Record<string, string> = { rW: 'rM' };
const REPORTED_TO = new Set(['rM', 'rN']);
const ROWS = Object.keys(TITLES);

let roster: Roster;
let room: RoomService;
let sends: [string, UserMessage][];
let intoTurn: [string, UserMessage][];
let takesIntoTurn: boolean;
// When set, replaces `takesIntoTurn` as what `sendIntoTurn` does after
// recording the call.
let intoTurnFake: (() => Promise<boolean>) | null;
// When set, `send` records the call and rejects with this error.
let sendError: Error | null;
// When set, `send` runs it with the row id before it settles.
let duringSend: ((rowId: string) => void) | null;
// Each `oweNotice` call, and each `takeInNotice` call as [row id, notice id].
let owedNotices: [string, MessageNotice][];
let takenIn: [string, string][];
// False keeps the room's reads from reaching delivery's `onRead`.
let hearsReads: boolean;
let logged: string[];
type ChatState = Pick<ChatSessionInfo, 'activity' | 'running' | 'userStopped'>;
type PrefixReader = (row: { rowId: string }) => SendPrefix | null;

const IDLE: ChatState = { activity: 'idle', running: true, userStopped: false };
const WORKING: ChatState = {
  activity: 'working',
  running: true,
  userStopped: false,
};
const RESTING: ChatState = {
  activity: 'idle',
  running: false,
  userStopped: false,
};
const USER_STOPPED: ChatState = {
  activity: 'idle',
  running: false,
  userStopped: true,
};

let chatStates: Map<string, ChatState>;
let prefixReaders: Set<PrefixReader>;
let turnsFinished: Listeners<{ sessionId: string; how: 'idle' | 'rested' }>;
let sessionsEnded: Listeners<string>;
let bodyCount: number;
let delivery: Disposable;

function agentSession(id: string): AgentSession {
  return {
    id,
    info: {
      sessionId: null,
      projectDir: `/r/${id}`,
      harness: 'claude',
      rowId: null,
    },
  };
}

function mainAgent(rowId: string): Participant {
  return roster.participant(rowId, null);
}

function post(from: string, fields: Partial<PostRequest>) {
  return room.post({
    room: ROOM,
    followTargets: false,
    from: mainAgent(from),
    kind: 'note',
    body: `${from} ${bodyCount++}`,
    to: [],
    thread: 'plan-x',
    refs: [],
    replyTo: null,
    answerBy: null,
    onNoAnswer: null,
    key: null,
    ...fields,
  });
}

function postAsUser(fields: Partial<HumanPostRequest>) {
  return room.postHuman({
    room: ROOM,
    kind: 'note',
    body: `you ${bodyCount++}`,
    to: [],
    thread: 'plan-x',
    refs: [],
    replyTo: null,
    answerBy: null,
    onNoAnswer: null,
    key: null,
    ...fields,
  });
}

async function settle(): Promise<void> {
  await room.settled();
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function finishTurn(sessionId: string, how: 'idle' | 'rested' = 'idle'): void {
  turnsFinished.tell({ sessionId, how });
}

// What the registered readers owe the row's next turn-starting write.
function prefixOf(rowId: string): SendPrefix | null {
  for (const read of prefixReaders) {
    const prefix = read({ rowId });
    if (prefix !== null) {
      return prefix;
    }
  }
  return null;
}

function owedText(rowId: string): string | null {
  const noticed = prefixOf(rowId)?.noticed;
  return noticed === undefined
    ? null
    : noticed.map(({ text }) => text).join('\n\n');
}

// The notice of message `#id` in `roomName`.
function notice(
  roomName: string,
  id: number,
  from: string,
  kind: NoticeKind,
  summary: string,
): MessageNotice {
  return { id: `chatroom:${roomName}#${id}`, from, kind, summary };
}

// Each send as [row id, text].
function sentTexts(): [string, string][] {
  return sends.map(([rowId, message]) => [rowId, message.text]);
}

const USER_WAKE = (thread: string) =>
  `Chatroom: the user wrote to you in thread ${thread}. Call chatroom_read to read it.`;
const PEER_QUESTION_WAKE =
  'Chatroom: Peer sent you a question in thread plan-x. Call chatroom_read to read it.';
const BOSS_NOTE =
  'Chatroom: Boss sent you a note (#1, thread plan-x):\n\nRebase first.\n\nReply with chatroom_post to "Boss".';
const BOSS_NOTE_IN_WORKER_THREAD =
  'Chatroom: Boss sent you a note (#1, thread session:rW):\n\nRebase first.\n\nReply with chatroom_post to "Boss".';
const WORKER_QUESTION =
  'Chatroom: Worker sent you a question (#1, thread plan-x):\n\nRebase first.\n\nReply with chatroom_post to "Worker".';

beforeEach(() => {
  roster = createRoster({
    sessions: {
      project: (rowId) => (rowId in TITLES ? ROOM : null),
      titles: (rowId) => ({
        user: null,
        agent: TITLES[rowId] ?? null,
        firstMessage: null,
      }),
      label: () => null,
    },
  });
  for (const id of ROWS) {
    roster.connected(agentSession(id));
  }
  room = createRoomService({
    store: createMemoryRoomStore(),
    files: createMemoryFiles(),
    clock: { now: () => 1_700_000_000_000 },
    randomHex: () => '00000001',
    limits: () => ({ bodyCap: 1500, postsPerMinute: 100, claimMinutes: 30 }),
    directory: () => roster.directory(),
    log: () => undefined,
  });
  sends = [];
  intoTurn = [];
  takesIntoTurn = true;
  intoTurnFake = null;
  sendError = null;
  duringSend = null;
  owedNotices = [];
  takenIn = [];
  hearsReads = true;
  logged = [];
  bodyCount = 0;
  chatStates = new Map(ROWS.map((id): [string, ChatState] => [id, IDLE]));
  prefixReaders = new Set();
  turnsFinished = createListeners();
  sessionsEnded = createListeners();
  delivery = startDelivery({
    room: {
      onMessage: (listener) => room.onMessage(listener),
      unreadAddressed: (reader, roomName) =>
        room.unreadAddressed(reader, roomName),
      isUnread: (reader, roomName, id) => room.isUnread(reader, roomName, id),
      onRead: (listener) =>
        room.onRead((reader, rooms) => {
          if (hearsReads) {
            listener(reader, rooms);
          }
        }),
    },
    roster,
    chat: {
      oweNotice: (rowId, owedNotice) => {
        owedNotices.push([rowId, owedNotice]);
      },
      takeInNotice: (rowId, noticeId) => {
        takenIn.push([rowId, noticeId]);
      },
      profileOf: (rowId) => PROFILES[rowId] ?? null,
      send: vi.fn(async (rowId: string, message: UserMessage) => {
        sends.push([rowId, message]);
        duringSend?.(rowId);
        if (sendError !== null) {
          throw sendError;
        }
      }),
      sendIntoTurn: vi.fn(async (rowId: string, message: UserMessage) => {
        intoTurn.push([rowId, message]);
        return intoTurnFake === null ? takesIntoTurn : intoTurnFake();
      }),
      addSendPrefix: (read) => {
        prefixReaders.add(read);
        return { dispose: () => prefixReaders.delete(read) };
      },
    },
    reportingLines: () => ({
      reportsTo: (rowId) => REPORTS_TO[rowId] ?? null,
      isReportedTo: (rowId) => REPORTED_TO.has(rowId),
    }),
    chatState: (rowId) => chatStates.get(rowId),
    onTurnFinished: (listener) =>
      turnsFinished.add(({ sessionId, how }) => listener(sessionId, how)),
    onSessionEnded: (listener) => sessionsEnded.add(listener),
    log: (line) => logged.push(line),
  });
});

describe('startDelivery', () => {
  // `expected` holds each send as [row id, text, its notice].
  it.each<{
    case: string;
    act: () => Promise<unknown>;
    expected: [string, string, MessageNotice][];
  }>([
    {
      case: 'addressed question to an idle app-run row',
      act: () => post('rB', { kind: 'question', to: ['Lead'] }),
      expected: [
        [
          'rA',
          'Chatroom: Peer sent you a question in thread plan-x. Call chatroom_read to read it.',
          notice(ROOM, 1, 'Peer', 'question', 'rB 0'),
        ],
      ],
    },
    {
      case: "question in another project's room the row posted in",
      act: async () => {
        await post('rA', { room: 'ai' });
        await post('rB', { room: 'ai', kind: 'question', to: ['Lead'] });
      },
      expected: [
        [
          'rA',
          'Chatroom: Peer sent you a question in thread plan-x of room ai. Call chatroom_read to read it.',
          notice('ai', 2, 'Peer', 'question', 'rB 1'),
        ],
      ],
    },
    {
      case: 'addressed note',
      act: () => post('rB', { to: ['Lead'] }),
      expected: [],
    },
    {
      case: 'progress',
      act: () => post('rB', { kind: 'progress', to: ['Lead'] }),
      expected: [],
    },
    {
      case: 'terminal row with no profile',
      act: () => post('rB', { kind: 'blocker', to: ['Term'] }),
      expected: [],
    },
    {
      case: 'user word with empty to in a thread the row posted in',
      act: async () => {
        await post('rA', { thread: 'plan-y' });
        await postAsUser({ thread: 'plan-y' });
      },
      expected: [
        [
          'rA',
          USER_WAKE('plan-y'),
          notice(ROOM, 2, 'you', 'note', 'you 1'),
        ],
      ],
    },
    {
      case: 'user word in the row thread',
      act: () => postAsUser({ thread: 'session:rB' }),
      expected: [
        [
          'rB',
          USER_WAKE('session:rB'),
          notice(ROOM, 1, 'you', 'note', 'you 0'),
        ],
      ],
    },
    {
      case: 'user-word question addressed to the row',
      act: () => postAsUser({ kind: 'question', to: ['Lead'] }),
      expected: [
        ['rA', USER_WAKE('plan-x'), notice(ROOM, 1, 'you', 'note', 'you 0')],
      ],
    },
  ])('wake_Rules: $case', async ({ act, expected }) => {
    await act();
    await settle();

    expect(sends).toEqual(
      expected.map(([rowId, text, sentNotice]) => [
        rowId,
        { text, images: [], notice: sentNotice },
      ]),
    );
  });

  describe('wake_BusyThenIdle', () => {
    beforeEach(() => {
      chatStates.set('rA', WORKING);
    });

    it('sends a busy row its wake once, at its idle turn end', async () => {
      await post('rB', { kind: 'handoff', to: ['Lead'] });
      await settle();
      expect(sends).toEqual([]);

      finishTurn('rA', 'rested');
      await settle();
      expect(sends).toEqual([]);

      finishTurn('rA');
      await settle();
      finishTurn('rA');
      await settle();
      expect(sends.map(([rowId]) => rowId)).toEqual(['rA']);
    });

    it('keeps wakes for two rooms messages with the same id', async () => {
      await post('rA', { room: 'ai' });
      await post('rB', { room: 'ai', kind: 'question', to: ['Lead'] });
      await post('rB', {});
      await post('rB', { kind: 'question', to: ['Lead'] });
      await settle();

      finishTurn('rA');
      await settle();

      expect(sends.map(([, message]) => message.text)).toEqual([
        'Chatroom: Peer sent you a question in thread plan-x of room ai. Call chatroom_read to read it.',
        'Chatroom: Peer sent you a question in thread plan-x. Call chatroom_read to read it.',
      ]);
    });

    it('sends nothing for a message read before the turn ends', async () => {
      await post('rB', { kind: 'question', to: ['Lead'] });
      await settle();
      await room.read(ROOM, mainAgent('rA'), { kind: 'unread' });

      finishTurn('rA');
      await settle();

      expect(sends).toEqual([]);
    });

    it('drops a pending wake when the session ends', async () => {
      await post('rB', { kind: 'question', to: ['Lead'] });
      await settle();

      sessionsEnded.tell('rA');
      finishTurn('rA');
      await settle();

      expect(sends).toEqual([]);
    });

    it('sends the user word in the row thread at the turn end', async () => {
      await postAsUser({ thread: 'session:rA' });
      await settle();
      expect(sends).toEqual([]);

      finishTurn('rA');
      await settle();

      expect(sends).toEqual([
        [
          'rA',
          {
            text: USER_WAKE('session:rA'),
            images: [],
            notice: notice(ROOM, 1, 'you', 'note', 'you 0'),
          },
        ],
      ]);
    });

    it('owes a resting row its wake, which leads its next message', async () => {
      chatStates.set('rA', RESTING);
      const owedNotice = notice(ROOM, 1, 'Peer', 'question', 'rB 0');
      await post('rB', { kind: 'question', to: ['Lead'] });
      await settle();
      finishTurn('rA', 'rested');
      await settle();
      expect(sends).toEqual([]);
      const prefix = prefixOf('rA');
      expect({ owedNotices, prefix }).toEqual({
        owedNotices: [['rA', owedNotice]],
        prefix: expect.objectContaining({
          text: '',
          noticed: [{ notice: owedNotice, text: PEER_QUESTION_WAKE }],
        }),
      });

      prefix?.delivered();
      chatStates.set('rA', IDLE);
      finishTurn('rA');
      await settle();

      expect({ sends, takenIn }).toEqual({ sends: [], takenIn: [] });
    });

    it('drops a pending wake on dispose', async () => {
      await post('rB', { kind: 'question', to: ['Lead'] });
      await settle();

      delivery.dispose();
      finishTurn('rA');
      await settle();

      expect(sends).toEqual([]);
    });
  });

  // Each row's line post is the room's first message, #1.
  it.each<{
    case: string;
    act: () => Promise<unknown>;
    expected: [string, string][];
  }>([
    {
      case: "manager's note to its worker by to",
      act: () => post('rM', { to: ['Worker'], body: 'Rebase first.' }),
      expected: [
        [
          'rW',
          'Chatroom: Boss sent you a note (#1, thread plan-x):\n\nRebase first.\n\nReply with chatroom_post to "Boss".',
        ],
      ],
    },
    {
      case: "manager's note with empty to in the worker's thread",
      act: () => post('rM', { thread: 'session:rW', body: 'Rebase first.' }),
      expected: [
        [
          'rW',
          'Chatroom: Boss sent you a note (#1, thread session:rW):\n\nRebase first.\n\nReply with chatroom_post to "Boss".',
        ],
      ],
    },
    {
      case: "manager's note with empty to in another thread",
      act: () => post('rM', { thread: 'plan-y' }),
      expected: [],
    },
    {
      case: 'manager to another manager by to',
      act: () =>
        post('rM', {
          kind: 'decision',
          to: ['Chief'],
          body: 'Main is frozen.',
        }),
      expected: [
        [
          'rN',
          'Chatroom: Boss sent you a decision (#1, thread plan-x):\n\nMain is frozen.\n\nReply with chatroom_post to "Boss".',
        ],
      ],
    },
    {
      case: "peer's note to a worker",
      act: () => post('rB', { to: ['Worker'] }),
      expected: [],
    },
    {
      case: "manager's subagent's note to the worker",
      act: () =>
        post('rM', {
          from: {
            kind: 'agent',
            rowId: 'rM',
            agentId: 'agent-1',
            mirrorId: null,
            name: 'Boss ▸ planner',
          },
          to: ['Worker'],
        }),
      expected: [],
    },
    {
      case: "worker's note to its manager",
      act: () => post('rW', { to: ['Boss'] }),
      expected: [],
    },
    {
      case: "worker's question to its manager by to",
      act: () =>
        post('rW', { kind: 'question', to: ['Boss'], body: 'Which branch?' }),
      expected: [
        [
          'rM',
          'Chatroom: Worker sent you a question (#1, thread plan-x):\n\nWhich branch?\n\nReply with chatroom_post to "Worker".',
        ],
      ],
    },
    {
      case: "worker's blocker to its manager by to",
      act: () =>
        post('rW', { kind: 'blocker', to: ['Boss'], body: 'Build is red.' }),
      expected: [
        [
          'rM',
          'Chatroom: Worker sent you a blocker (#1, thread plan-x):\n\nBuild is red.\n\nReply with chatroom_post to "Worker".',
        ],
      ],
    },
    {
      case: "worker's progress to its manager",
      act: () => post('rW', { kind: 'progress', to: ['Boss'] }),
      expected: [],
    },
    {
      case: "worker's question with empty to in its own thread",
      act: () => post('rW', { kind: 'question', thread: 'session:rW' }),
      expected: [],
    },
    {
      case: "peer's question to a worker keeps the pointer",
      act: () => post('rB', { kind: 'question', to: ['Worker'] }),
      expected: [
        [
          'rW',
          'Chatroom: Peer sent you a question in thread plan-x. Call chatroom_read to read it.',
        ],
      ],
    },
  ])('linePost_Scope: $case', async ({ act, expected }) => {
    await act();
    await settle();

    expect(intoTurn).toEqual([]);
    expect(sentTexts()).toEqual(expected);
  });

  // `fromWorker` null posts the manager's note to its worker rW; a kind posts
  // the worker's post of that kind to its manager rM. `owed` is what the
  // receiving row's reader returns after `then`. `noticeKind` is the kind of
  // the notice every call carries, and `owesNotice` whether chat was told it
  // is owed.
  it.each<{
    case: string;
    fromWorker: PostKind | null;
    state: ChatState;
    takes: boolean;
    thread: string | null;
    then: (() => void) | null;
    fake?: () => Promise<boolean>;
    expectedNow: [string, string][];
    expectedAfter: [string, string][];
    owed: string | null;
    noticeKind: NoticeKind;
    owesNotice: boolean;
    expectedLogged?: unknown[];
  }>([
    {
      case: 'idle',
      fromWorker: null,
      state: IDLE,
      takes: true,
      thread: null,
      then: null,
      expectedNow: [['send', 'rW']],
      expectedAfter: [['send', 'rW']],
      owed: null,
      noticeKind: 'note',
      owesNotice: false,
    },
    {
      case: 'working',
      fromWorker: null,
      state: WORKING,
      takes: true,
      thread: null,
      then: null,
      expectedNow: [['intoTurn', 'rW']],
      expectedAfter: [['intoTurn', 'rW']],
      owed: null,
      noticeKind: 'note',
      owesNotice: false,
    },
    {
      case: 'working, the turn does not take it',
      fromWorker: null,
      state: WORKING,
      takes: false,
      thread: null,
      then: null,
      expectedNow: [['intoTurn', 'rW']],
      expectedAfter: [['intoTurn', 'rW']],
      owed: BOSS_NOTE,
      noticeKind: 'note',
      owesNotice: true,
    },
    {
      case: 'working, the turn does not take it and the row went idle by then',
      fromWorker: null,
      state: WORKING,
      takes: false,
      thread: null,
      then: null,
      fake: async () => {
        chatStates.set('rW', IDLE);
        return false;
      },
      expectedNow: [
        ['intoTurn', 'rW'],
        ['send', 'rW'],
      ],
      expectedAfter: [
        ['intoTurn', 'rW'],
        ['send', 'rW'],
      ],
      owed: null,
      noticeKind: 'note',
      owesNotice: false,
    },
    {
      case: 'working, writing into the turn fails',
      fromWorker: null,
      state: WORKING,
      takes: false,
      thread: null,
      then: () => finishTurn('rW'),
      fake: () => Promise.reject(new Error('turn closed')),
      expectedNow: [['intoTurn', 'rW']],
      expectedAfter: [
        ['intoTurn', 'rW'],
        ['send', 'rW'],
      ],
      owed: null,
      noticeKind: 'note',
      owesNotice: true,
      expectedLogged: [expect.stringContaining('turn closed')],
    },
    {
      case: 'resting worker',
      fromWorker: null,
      state: RESTING,
      takes: true,
      thread: null,
      then: null,
      expectedNow: [],
      expectedAfter: [],
      owed: BOSS_NOTE,
      noticeKind: 'note',
      owesNotice: true,
    },
    {
      case: 'resting worker, empty to in its thread',
      fromWorker: null,
      state: RESTING,
      takes: true,
      thread: 'session:rW',
      then: null,
      expectedNow: [],
      expectedAfter: [],
      owed: BOSS_NOTE_IN_WORKER_THREAD,
      noticeKind: 'note',
      owesNotice: true,
    },
    {
      case: "working manager, the worker's question",
      fromWorker: 'question',
      state: WORKING,
      takes: true,
      thread: null,
      then: null,
      expectedNow: [['intoTurn', 'rM']],
      expectedAfter: [['intoTurn', 'rM']],
      owed: null,
      noticeKind: 'question',
      owesNotice: false,
    },
    {
      case: "resting manager, the worker's question",
      fromWorker: 'question',
      state: RESTING,
      takes: true,
      thread: null,
      then: null,
      expectedNow: [['send', 'rM']],
      expectedAfter: [['send', 'rM']],
      owed: null,
      noticeKind: 'question',
      owesNotice: false,
    },
    {
      case: "resting manager the user stopped, the worker's question",
      fromWorker: 'question',
      state: USER_STOPPED,
      takes: true,
      thread: null,
      then: null,
      expectedNow: [],
      expectedAfter: [],
      owed: WORKER_QUESTION,
      noticeKind: 'question',
      owesNotice: true,
    },
    {
      case: "resting manager, the worker's result",
      fromWorker: 'result',
      state: RESTING,
      takes: true,
      thread: null,
      then: null,
      expectedNow: [['send', 'rM']],
      expectedAfter: [['send', 'rM']],
      owed: null,
      noticeKind: 'result',
      owesNotice: false,
    },
    {
      case: "idle manager, the worker's result",
      fromWorker: 'result',
      state: IDLE,
      takes: true,
      thread: null,
      then: null,
      expectedNow: [],
      expectedAfter: [],
      owed: null,
      noticeKind: 'result',
      owesNotice: false,
    },
    {
      case: "working manager, the worker's result",
      fromWorker: 'result',
      state: WORKING,
      takes: true,
      thread: null,
      then: null,
      expectedNow: [],
      expectedAfter: [],
      owed: null,
      noticeKind: 'result',
      owesNotice: false,
    },
  ])(
    'linePost_ByState: $case',
    async ({
      fromWorker,
      state,
      takes,
      thread,
      then,
      fake,
      expectedNow,
      expectedAfter,
      owed,
      noticeKind,
      owesNotice,
      expectedLogged = [],
    }) => {
      const receiver = fromWorker === null ? 'rW' : 'rM';
      const sender = fromWorker === null ? 'Boss' : 'Worker';
      const lineNotice = notice(ROOM, 1, sender, noticeKind, 'Rebase first.');
      chatStates.set(receiver, state);
      takesIntoTurn = takes;
      intoTurnFake = fake ?? null;
      const delivered = (): [string, string][] => [
        ...intoTurn.map(([rowId]): [string, string] => ['intoTurn', rowId]),
        ...sends.map(([rowId]): [string, string] => ['send', rowId]),
      ];

      if (fromWorker !== null) {
        await post('rW', {
          kind: fromWorker,
          to: ['Boss'],
          body: 'Rebase first.',
        });
      } else {
        await post(
          'rM',
          thread === null
            ? { to: ['Worker'], body: 'Rebase first.' }
            : { thread, body: 'Rebase first.' },
        );
      }
      await settle();
      expect(delivered()).toEqual(expectedNow);

      then?.();
      await settle();
      expect(delivered()).toEqual(expectedAfter);
      expect(owedText(receiver)).toBe(owed);
      expect(logged).toEqual(expectedLogged);
      expect(
        [...intoTurn, ...sends].every(([, message]) =>
          message.text.includes('\n\nRebase first.\n\n'),
        ),
      ).toBe(true);
      const calls = [...intoTurn, ...sends];
      expect({
        notices: calls.map(([, message]) => message.notice),
        owedNotices,
      }).toEqual({
        notices: calls.map(() => lineNotice),
        owedNotices: owesNotice ? [[receiver, lineNotice]] : [],
      });
    },
  );

  // Breaks if a failed start is dropped, or owed to a session that ended
  // before the failure.
  it.each<{
    given: string;
    endsDuringSend: boolean;
    owed: string | null;
    owedNotices: [string, MessageNotice][];
  }>([
    {
      given: 'the manager lives',
      endsDuringSend: false,
      owed: WORKER_QUESTION,
      owedNotices: [
        ['rM', notice(ROOM, 1, 'Worker', 'question', 'Rebase first.')],
      ],
    },
    {
      given: "the manager's session ended before the rejection",
      endsDuringSend: true,
      owed: null,
      owedNotices: [],
    },
  ])(
    'linePost_RestingManagerSendRejects_Owed: $given',
    async ({ endsDuringSend, owed, owedNotices: expectedNotices }) => {
      chatStates.set('rM', RESTING);
      sendError = new Error('profile missing');
      if (endsDuringSend) {
        duringSend = (rowId) => {
          roster.ended(rowId);
          sessionsEnded.tell(rowId);
        };
      }

      await post('rW', {
        kind: 'question',
        to: ['Boss'],
        body: 'Rebase first.',
      });
      await settle();

      expect(sends.map(([rowId]) => rowId)).toEqual(['rM']);
      expect(logged).toEqual([expect.stringContaining('profile missing')]);
      expect(owedText('rM')).toBe(owed);
      expect(owedNotices).toEqual(expectedNotices);
    },
  );

  // Each row owes rW the manager's post #1, which its main agent then reads.
  // `isReadHeard` false keeps the read from delivery's `onRead`, so only the
  // idle turn end finds it read; `endsFirst` ends the row before the read.
  it.each<{
    given: string;
    fields: Partial<PostRequest>;
    isReadHeard?: false;
    endsFirst?: true;
    takenIn: [string, string][];
  }>([
    {
      given: 'an addressed post',
      fields: { to: ['Worker'] },
      takenIn: [['rW', `chatroom:${ROOM}#1`]],
    },
    {
      given: "an empty-to post in the row's thread",
      fields: { thread: 'session:rW' },
      takenIn: [['rW', `chatroom:${ROOM}#1`]],
    },
    {
      given: 'a read found only at the idle turn end',
      fields: { to: ['Worker'] },
      isReadHeard: false,
      takenIn: [['rW', `chatroom:${ROOM}#1`]],
    },
    {
      given: "the row's end before the read",
      fields: { to: ['Worker'] },
      endsFirst: true,
      takenIn: [],
    },
  ])('owed_ReadBeforeDelivery_Dropped: $given', async (row) => {
    hearsReads = row.isReadHeard ?? true;
    chatStates.set('rW', RESTING);
    await post('rM', row.fields);
    await settle();
    expect(owedText('rW')).not.toBeNull();
    if (row.endsFirst === true) {
      sessionsEnded.tell('rW');
    }

    await room.read(ROOM, mainAgent('rW'), { kind: 'unread' });
    await settle();
    chatStates.set('rW', IDLE);
    finishTurn('rW');
    await settle();

    expect({ owed: owedText('rW'), sends, takenIn }).toEqual({
      owed: null,
      sends: [],
      takenIn: row.takenIn,
    });
  });

  it('owed_DeliveredReadReturned_Dropped', async () => {
    chatStates.set('rW', RESTING);
    await post('rM', { to: ['Worker'] });
    await settle();
    const prefix = prefixOf('rW');

    prefix?.delivered();
    await room.read(ROOM, mainAgent('rW'), { kind: 'unread' });
    await settle();
    prefix?.returned?.();
    await settle();

    expect(owedText('rW')).toBeNull();
  });

  const BOTH_NOTES: NoticedText[] = [
    {
      notice: notice(ROOM, 1, 'Boss', 'note', 'First.'),
      text: 'Chatroom: Boss sent you a note (#1, thread plan-x):\n\nFirst.\n\nReply with chatroom_post to "Boss".',
    },
    {
      notice: notice(ROOM, 2, 'Boss', 'note', 'Second.'),
      text: 'Chatroom: Boss sent you a note (#2, thread plan-x):\n\nSecond.\n\nReply with chatroom_post to "Boss".',
    },
  ];

  // `expected` is the prefix's noticed texts, oldest first, null for no
  // prefix.
  it.each<{
    given: string;
    act: (prefix: SendPrefix | null) => void;
    expected: NoticedText[] | null;
    isRegistered: boolean;
  }>([
    {
      given: 'asked',
      act: () => undefined,
      expected: BOTH_NOTES,
      isRegistered: true,
    },
    {
      given: 'delivered, then asked',
      act: (prefix) => prefix?.delivered(),
      expected: null,
      isRegistered: true,
    },
    {
      given: 'delivered and returned, then asked',
      act: (prefix) => {
        prefix?.delivered();
        prefix?.returned?.();
      },
      expected: BOTH_NOTES,
      isRegistered: true,
    },
    {
      given: 'the session ended',
      act: () => sessionsEnded.tell('rW'),
      expected: null,
      isRegistered: true,
    },
    {
      given: 'disposed',
      act: () => delivery.dispose(),
      expected: null,
      isRegistered: false,
    },
  ])(
    'owed_PrefixLifecycle: $given',
    async ({ act, expected, isRegistered }) => {
      chatStates.set('rW', RESTING);
      await post('rM', { to: ['Worker'], body: 'First.' });
      await post('rM', { to: ['Worker'], body: 'Second.' });
      await settle();

      act(prefixOf('rW'));
      await settle();

      const prefix = prefixOf('rW');
      expect(
        prefix === null ? null : { text: prefix.text, noticed: prefix.noticed },
      ).toEqual(expected === null ? null : { text: '', noticed: expected });
      expect(prefixReaders.size > 0).toBe(isRegistered);
      expect(takenIn).toEqual([]);
    },
  );
});

describe('noticeOf', () => {
  const WORKER: Participant = {
    kind: 'agent',
    rowId: 'rW',
    agentId: null,
    mirrorId: null,
    name: 'Worker',
  };

  // Breaks if a kind outside the four is named, the user's word keeps its
  // post kind, the summary takes a blank first line or skips the cut.
  it.each<{
    given: string;
    from?: Participant;
    kind: RoomMessage['kind'];
    userWord?: true;
    body: string;
    expected: Pick<MessageNotice, 'from' | 'kind' | 'summary'>;
  }>([
    {
      given: 'a question',
      kind: 'question',
      body: 'Which branch?\nThe build is red.',
      expected: { from: 'Worker', kind: 'question', summary: 'Which branch?' },
    },
    {
      given: 'a progress post',
      kind: 'progress',
      body: 'Half done.',
      expected: { from: 'Worker', kind: 'note', summary: 'Half done.' },
    },
    {
      given: "the user's word",
      from: USER_PARTICIPANT,
      kind: 'question',
      userWord: true,
      body: 'Ship it?',
      expected: { from: 'you', kind: 'note', summary: 'Ship it?' },
    },
    {
      given: 'a body that opens on blank lines',
      kind: 'result',
      body: '\n   \n  Tests pass.  \nMore.',
      expected: { from: 'Worker', kind: 'result', summary: 'Tests pass.' },
    },
    {
      given: 'a line of 300 code points',
      kind: 'blocker',
      body: 'x'.repeat(300),
      expected: {
        from: 'Worker',
        kind: 'blocker',
        summary: `${'x'.repeat(199)}…`,
      },
    },
  ])('notice_Fields: $given', ({ from, kind, userWord, body, expected }) => {
    const message: RoomMessage = {
      id: 7,
      room: ROOM,
      thread: 'plan-x',
      from: from ?? WORKER,
      to: [],
      kind,
      body,
      refs: [],
      replyTo: null,
      answerBy: null,
      onNoAnswer: null,
      key: null,
      at: 0,
      userWord: userWord ?? false,
    };

    expect(noticeOf(message)).toEqual({ id: `chatroom:${ROOM}#7`, ...expected });
  });
});

describe('deliveredText', () => {
  const messageIn = (roomName: string): RoomMessage => ({
    id: 7,
    room: roomName,
    thread: 'plan-x',
    from: {
      kind: 'agent',
      rowId: 'rM',
      agentId: null,
      mirrorId: null,
      name: 'Boss',
    },
    to: [],
    kind: 'heads-up',
    body: 'Main is frozen.',
    refs: [],
    replyTo: null,
    answerBy: null,
    onNoAnswer: null,
    key: null,
    at: 0,
    userWord: false,
  });

  it.each([
    { case: 'own room', roomName: ROOM, where: 'thread plan-x' },
    { case: 'other room', roomName: 'ai', where: 'thread plan-x of room ai' },
  ])('names the room only outside its own: $case', ({ roomName, where }) => {
    expect(deliveredText(messageIn(roomName), ROOM)).toBe(
      `Chatroom: Boss sent you a heads-up (#7, ${where}):\n\nMain is frozen.\n\nReply with chatroom_post to "Boss".`,
    );
  });
});
