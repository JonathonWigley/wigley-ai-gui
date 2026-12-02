import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserMessage } from '../../../contracts/agent';
import type { Disposable } from '../../../contracts/disposable';
import { createListeners, type Listeners } from '../../../shared/listeners';
import { createMemoryFiles } from '../../../shared/memory-files';
import type { ChatSessionInfo } from '../../chat/contract';
import type { AgentSession } from '../../sessions/contract';
import type { Participant, RoomMessage } from '../contract';
import { deliveredText, startDelivery } from './delivery';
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
let logged: string[];
type ChatState = Pick<ChatSessionInfo, 'activity' | 'running'>;

let chatStates: Map<string, ChatState>;
let turnsStarted: Listeners<string>;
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

const USER_WAKE = (thread: string) =>
  `Chatroom: the user wrote to you in thread ${thread}. Call chatroom_read to read it.`;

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
  logged = [];
  bodyCount = 0;
  chatStates = new Map(
    ROWS.map((id): [string, ChatState] => [
      id,
      { activity: 'idle', running: true },
    ]),
  );
  turnsStarted = createListeners();
  turnsFinished = createListeners();
  sessionsEnded = createListeners();
  delivery = startDelivery({
    room,
    roster,
    chat: {
      profileOf: (rowId) => PROFILES[rowId] ?? null,
      send: vi.fn(async (rowId: string, message: UserMessage) => {
        sends.push([rowId, message]);
      }),
      sendIntoTurn: vi.fn(async (rowId: string, message: UserMessage) => {
        intoTurn.push([rowId, message]);
        return intoTurnFake === null ? takesIntoTurn : intoTurnFake();
      }),
    },
    reportingLines: () => ({
      reportsTo: (rowId) => REPORTS_TO[rowId] ?? null,
      isReportedTo: (rowId) => REPORTED_TO.has(rowId),
    }),
    chatState: (rowId) => chatStates.get(rowId),
    onTurnStarted: (listener) => turnsStarted.add(listener),
    onTurnFinished: (listener) =>
      turnsFinished.add(({ sessionId, how }) => listener(sessionId, how)),
    onSessionEnded: (listener) => sessionsEnded.add(listener),
    log: (line) => logged.push(line),
  });
});

describe('startDelivery', () => {
  it.each<{
    case: string;
    act: () => Promise<unknown>;
    expected: [string, string][];
  }>([
    {
      case: 'addressed question to an idle app-run row',
      act: () => post('rB', { kind: 'question', to: ['Lead'] }),
      expected: [
        [
          'rA',
          'Chatroom: Peer sent you a question in thread plan-x. Call chatroom_read to read it.',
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
      expected: [['rA', USER_WAKE('plan-y')]],
    },
    {
      case: 'user word in the row thread',
      act: () => postAsUser({ thread: 'session:rB' }),
      expected: [['rB', USER_WAKE('session:rB')]],
    },
    {
      case: 'user-word question addressed to the row',
      act: () => postAsUser({ kind: 'question', to: ['Lead'] }),
      expected: [['rA', USER_WAKE('plan-x')]],
    },
  ])('wake_Rules: $case', async ({ act, expected }) => {
    await act();
    await settle();

    expect(sends).toEqual(
      expected.map(([rowId, text]) => [rowId, { text, images: [] }]),
    );
  });

  describe('wake_BusyThenIdle', () => {
    beforeEach(() => {
      chatStates.set('rA', { activity: 'working', running: true });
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
        ['rA', { text: USER_WAKE('session:rA'), images: [] }],
      ]);
    });

    it('keeps a resting row its wake until an idle turn end after it runs again', async () => {
      chatStates.set('rA', { activity: 'idle', running: false });
      await post('rB', { kind: 'question', to: ['Lead'] });
      await settle();
      finishTurn('rA', 'rested');
      await settle();
      expect(sends).toEqual([]);

      chatStates.set('rA', { activity: 'idle', running: true });
      finishTurn('rA');
      await settle();

      expect(sends.map(([rowId]) => rowId)).toEqual(['rA']);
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
    expect(sends).toEqual(
      expected.map(([rowId, text]) => [rowId, { text, images: [] }]),
    );
  });

  it.each<{
    case: string;
    isAskFromReporter: boolean;
    state: ChatState;
    takes: boolean;
    thread: string | null;
    then: (() => void) | null;
    fake?: () => Promise<boolean>;
    expectedNow: [string, string][];
    expectedAfter: [string, string][];
    expectedLogged?: unknown[];
  }>([
    {
      case: 'idle',
      isAskFromReporter: false,
      state: { activity: 'idle', running: true },
      takes: true,
      thread: null,
      then: null,
      expectedNow: [['send', 'rW']],
      expectedAfter: [['send', 'rW']],
    },
    {
      case: 'working',
      isAskFromReporter: false,
      state: { activity: 'working', running: true },
      takes: true,
      thread: null,
      then: null,
      expectedNow: [['intoTurn', 'rW']],
      expectedAfter: [['intoTurn', 'rW']],
    },
    {
      case: 'working, the turn does not take it',
      isAskFromReporter: false,
      state: { activity: 'working', running: true },
      takes: false,
      thread: null,
      then: () => finishTurn('rW'),
      expectedNow: [['intoTurn', 'rW']],
      expectedAfter: [
        ['intoTurn', 'rW'],
        ['send', 'rW'],
      ],
    },
    {
      case: 'working, the turn does not take it and the row went idle by then',
      isAskFromReporter: false,
      state: { activity: 'working', running: true },
      takes: false,
      thread: null,
      then: null,
      fake: async () => {
        chatStates.set('rW', { activity: 'idle', running: true });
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
    },
    {
      case: 'working, writing into the turn fails',
      isAskFromReporter: false,
      state: { activity: 'working', running: true },
      takes: false,
      thread: null,
      then: () => finishTurn('rW'),
      fake: () => Promise.reject(new Error('turn closed')),
      expectedNow: [['intoTurn', 'rW']],
      expectedAfter: [
        ['intoTurn', 'rW'],
        ['send', 'rW'],
      ],
      expectedLogged: [expect.stringContaining('turn closed')],
    },
    {
      case: 'resting, then its turn starts',
      isAskFromReporter: false,
      state: { activity: 'idle', running: false },
      takes: true,
      thread: null,
      then: () => {
        chatStates.set('rW', { activity: 'working', running: true });
        turnsStarted.tell('rW');
      },
      expectedNow: [],
      expectedAfter: [['intoTurn', 'rW']],
    },
    {
      case: "working manager, the worker's question",
      isAskFromReporter: true,
      state: { activity: 'working', running: true },
      takes: true,
      thread: null,
      then: null,
      expectedNow: [['intoTurn', 'rM']],
      expectedAfter: [['intoTurn', 'rM']],
    },
    {
      case: 'resting, empty to in its thread, then its turn starts',
      isAskFromReporter: false,
      state: { activity: 'idle', running: false },
      takes: true,
      thread: 'session:rW',
      then: () => {
        chatStates.set('rW', { activity: 'working', running: true });
        turnsStarted.tell('rW');
      },
      expectedNow: [],
      expectedAfter: [['intoTurn', 'rW']],
    },
  ])(
    'linePost_ByState: $case',
    async ({
      isAskFromReporter,
      state,
      takes,
      thread,
      then,
      fake,
      expectedNow,
      expectedAfter,
      expectedLogged = [],
    }) => {
      chatStates.set(isAskFromReporter ? 'rM' : 'rW', state);
      takesIntoTurn = takes;
      intoTurnFake = fake ?? null;
      const delivered = (): [string, string][] => [
        ...intoTurn.map(([rowId]): [string, string] => ['intoTurn', rowId]),
        ...sends.map(([rowId]): [string, string] => ['send', rowId]),
      ];

      if (isAskFromReporter) {
        await post('rW', {
          kind: 'question',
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
      expect(logged).toEqual(expectedLogged);
      expect(
        [...intoTurn, ...sends].every(([, message]) =>
          message.text.includes('\n\nRebase first.\n\n'),
        ),
      ).toBe(true);
    },
  );

  it('linePost_ReadWhilePending: sends nothing at the turn start or the idle end', async () => {
    chatStates.set('rW', { activity: 'idle', running: false });
    await post('rM', { to: ['Worker'] });
    await settle();
    await room.read(ROOM, mainAgent('rW'), { kind: 'unread' });

    chatStates.set('rW', { activity: 'working', running: true });
    turnsStarted.tell('rW');
    await settle();
    finishTurn('rW');
    await settle();

    expect(intoTurn).toEqual([]);
    expect(sends).toEqual([]);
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
