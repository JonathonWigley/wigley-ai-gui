import { describe, expect, it, vi } from 'vitest';
import type { ChatEntry, UserMessage } from '../../../contracts/agent';
import { harnessRegistryOf } from '../../../shared/agent-harness-registry.test-support';
import { appNoteBlock } from '../../../shared/app-note';
import {
  createFakeAgentHarness,
  FAKE_HARNESS_ID,
  FAKE_HISTORY_IMAGES,
  FAKE_MICROTASK_TIMERS,
  type FakeAgentHarness,
  type FakeAgentProcessRecord,
  fakeUsageEvent,
  sendTexts,
} from '../../../shared/fake-agent-harness';
import { createFakeSessionHost } from '../../../shared/fake-session-host';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { envelopeLine } from '../../../shared/mail-envelope';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { createSlotStore } from '../../../shared/state/slot-store';
import type { AgentSession, SessionTitles } from '../../sessions/contract';
import {
  type CarriedStart,
  chatCommandsSlot,
  chatControlsSlot,
  chatEntriesSlot,
  type ChatMainEvents,
  chatQueuedSlot,
  chatReturnedSlot,
  type ChatSessionInfo,
  chatSessionSlot,
  type OutgoingMessage,
  type PostedApproval,
  type SwapOutcome,
} from '../contract';
import { createArchivedSessions } from './archived-sessions';
import {
  type CarriedSwap,
  createCarriedConversations,
} from './carried-conversations';
import { type ChatSessionsDeps, createChatSessions } from './chat-sessions';
import { createChatSlots } from './chat-slots';
import { SWAP_START_LIMIT_MS, type SwapRequest } from './conversation-swap';
import { chatHarnessesOfRegistry } from './lookups.test-support';
import type { SavedSession, SavedSessions } from './open-sessions';
import { createRecentFolders } from './recent-folders';
import { pinsChangedNote } from './row-pins';

const ROW_ID = 'row-1';
const OLD_ID = 'fake-session-1';
const NEW_ID = 'fake-session-2';
const PROJECT_DIR = '/work/app';
const RULE_BEFORE = 'the rule before';
const RULE_NOW = 'the rule now';

const NO_TITLES: SessionTitles = {
  user: null,
  agent: null,
  firstMessage: null,
};
const EARLIER: OutgoingMessage = { text: 'earlier', images: [] };
const WORK: OutgoingMessage = { text: 'work', images: [] };
const LATER: OutgoingMessage = { text: 'later', images: [] };
const MAIL: OutgoingMessage = {
  text: `${envelopeLine({
    id: 3,
    kind: 'note',
    copy: false,
    app: false,
    from: 'Planner',
    to: [],
    time: '14:02',
    forwarding: false,
  })}\nrun the tests`,
  images: [],
  mail: [
    {
      id: 3,
      from: 'Planner',
      kind: 'note',
      subject: 'run the tests',
      copy: false,
      event: false,
    },
  ],
};
const PUSH_APPROVAL: PostedApproval = {
  roundId: 'round-1',
  action: 'push main to origin',
  text: 'Approved in form: push main to origin',
};

const CARRIED_TEXT =
  '[carry-over v1 row row-1]\n**Note**\nhalfway there\n[end of the carried text]';
const START: CarriedStart = {
  text: CARRIED_TEXT,
  path: '/carry/row-1.md',
  approvals: [],
};
const REQUEST: SwapRequest = {
  build: () => Promise.resolve(START),
  reason: 'the context is large',
  beforeTokens: 180_000,
  goOnText: 'go on',
};

const ledByTheCarry = (text: string) => `${CARRIED_TEXT}\n\n${text}`;

type Emitted = {
  [K in keyof ChatMainEvents]: { event: K; data: ChatMainEvents[K] };
}[keyof ChatMainEvents];

type RowPredicate = (row: SavedSession) => boolean;

const carriesARecord: RowPredicate = (row) => row.swap !== null;
const namesTheNewId: RowPredicate = (row) =>
  row.swap !== null && row.swap.to !== null;

async function flush() {
  for (let turn = 0; turn < 200; turn++) {
    await Promise.resolve();
  }
}

function eventName(each: Emitted): string {
  return each.event === 'agentEvent'
    ? `${each.data.event.type} of ${each.data.hostSessionId}`
    : each.event;
}

function saveStep({ hostSessionId, swap }: SavedSession): string {
  return swap === null
    ? `saved ${hostSessionId}`
    : `saved ${hostSessionId}, ${swap.from} to ${swap.to ?? 'no id'}`;
}

function markedEntry(text: string): ChatEntry {
  return {
    kind: 'user',
    id: 'history:first',
    at: 1000,
    text,
    images: [],
    delivery: null,
    raw: [],
  };
}

function fakeSavedFile(steps: string[]) {
  const landed: SavedSessions[] = [];
  let lastWrite: Promise<void> = Promise.resolve();
  let lastStep = '';
  let isRefused: RowPredicate = () => false;
  let isHeld: RowPredicate = () => false;
  let hold = Promise.withResolvers<void>();

  async function write(snapshot: SavedSessions) {
    const row = snapshot.sessions.at(0);
    if (row !== undefined && isHeld(row)) {
      await hold.promise;
    }
    if (row !== undefined && isRefused(row)) {
      throw new Error('disk full');
    }
    landed.push(snapshot);
    const step = row === undefined ? 'saved no row' : saveStep(row);
    if (step !== lastStep) {
      lastStep = step;
      steps.push(step);
    }
  }

  return {
    landed,
    store: {
      load: () =>
        Promise.resolve({ sessions: [], selectedHostSessionId: null }),
      save(snapshot: SavedSessions) {
        const copy = structuredClone(snapshot);
        const written = lastWrite.then(() => write(copy));
        lastWrite = written.catch(() => undefined);
        return written;
      },
    },
    refuseWhen(predicate: RowPredicate) {
      isRefused = predicate;
    },
    holdWhen(predicate: RowPredicate) {
      isHeld = predicate;
      hold = Promise.withResolvers<void>();
      return () => {
        isHeld = () => false;
        hold.resolve();
      };
    },
  };
}

function setUp() {
  let clockNow = 1000;
  const clock = { now: () => clockNow };
  const steps: string[] = [];
  const logged: string[] = [];
  const log = (message: string) => logged.push(message);
  const data = createMemoryFiles();
  const timers = fakeTimers();
  const saved = fakeSavedFile(steps);

  const fake = createFakeAgentHarness(
    clock,
    createMemoryFiles(),
    FAKE_MICROTASK_TIMERS,
  );
  let startsToFail = 0;
  const silentIds = new Set<string>();
  const sendRefusingIds = new Set<string>();
  const harness: FakeAgentHarness = {
    ...fake,
    start(request, events) {
      if (startsToFail > 0) {
        startsToFail -= 1;
        throw new Error('no binary');
      }
      steps.push('start');
      const process = fake.start(request, events);
      const record = fake.processes[fake.processes.length - 1];
      let silentSends = 0;
      return {
        ...process,
        send(message, options) {
          if (sendRefusingIds.has(record.sessionId)) {
            throw new Error('write refused');
          }
          steps.push('write');
          if (!silentIds.has(record.sessionId)) {
            return process.send(message, options);
          }
          silentSends += 1;
          record.calls.push({
            method: 'send',
            text: message.text,
            imageCount: message.images.length,
          });
          return `user-${silentSends}`;
        },
        end(options) {
          steps.push('end');
          const ended = process.end(options);
          void ended.then(() => steps.push('ended'));
          return ended;
        },
      };
    },
  };

  const titles = new Map<string, SessionTitles>();
  const titleCalls: [string, string | null][] = [];
  const refusedHostIds = new Set<string>();
  let openedCount = 0;
  const sessions: ChatSessionsDeps['sessions'] = {
    open(info, requested) {
      openedCount += 1;
      const id = requested?.rowId ?? `row-${openedCount}`;
      titles.set(id, { ...NO_TITLES });
      const session: AgentSession = { id, info: { ...info } };
      return {
        session,
        end: () => undefined,
        setHostSessionId(hostSessionId, changes) {
          if (refusedHostIds.has(hostSessionId)) {
            throw new Error(`host ${hostSessionId} is held by another row`);
          }
          const { sessionId: replaced, pastSessionIds = [] } = session.info;
          session.info.sessionId = hostSessionId;
          session.info.pastSessionIds =
            changes?.carried === true && replaced !== null
              ? [...pastSessionIds, replaced]
              : [];
        },
        keep: () => undefined,
      };
    },
    mark: () => undefined,
    label: () => null,
    activate: () => undefined,
    setTitle(sessionId, source, title) {
      titleCalls.push([source, title]);
      const held = titles.get(sessionId);
      if (held !== undefined) {
        held[source] = title;
      }
    },
    titles(sessionId) {
      const held = titles.get(sessionId);
      return held === undefined ? null : { ...held };
    },
  };

  const store = createSlotStore(() => undefined);
  const running: boolean[] = [];
  store.onWrite((change) => {
    const isRowInfo =
      change.kind === 'keyed' &&
      change.id === chatSessionSlot.id &&
      change.key === ROW_ID &&
      change.value !== undefined;
    if (isRowInfo) {
      running.push((change.value as ChatSessionInfo).running);
    }
  });

  const carried = createCarriedConversations(data, log);
  const swapsDone: CarriedSwap[] = [];
  let refreshing: Promise<void> = Promise.resolve();
  const emitted: Emitted[] = [];
  const rested: unknown[] = [];
  const sessionHost = createFakeSessionHost(clock);
  const chat = createChatSessions({
    randomUuid: () => 'uuid-1',
    harnesses: chatHarnessesOfRegistry(harnessRegistryOf([harness])),
    harnessLabelOf: (harnessId) => harnessId,
    sessions,
    selectedSessionId: () => ROW_ID,
    recent: createRecentFolders({ data, clock, paths: posixPaths, log }),
    archived: createArchivedSessions(data),
    saved: saved.store,
    carried: {
      ...carried,
      async swapDone(swap) {
        swapsDone.push(swap);
        await carried.swapDone(swap);
        steps.push('swapDone');
      },
    },
    slots: createChatSlots({
      session: store.publish(chatSessionSlot),
      entries: store.publish(chatEntriesSlot),
      controls: store.publish(chatControlsSlot),
      commands: store.publish(chatCommandsSlot),
      queued: store.publish(chatQueuedSlot),
      returned: store.publish(chatReturnedSlot),
    }),
    send(message, sentData) {
      if (message === 'sessionRested') {
        rested.push(sentData);
      }
    },
    emit(event, emittedData) {
      emitted.push({ event, data: emittedData } as Emitted);
    },
    window: { isFocused: () => true },
    git: {
      topLevel: () => Promise.resolve(null),
      currentBranch: () => Promise.resolve(null),
      worktrees: () => Promise.resolve([]),
    },
    files: { realPath: (file) => Promise.resolve(file) },
    toolCallers: { noteToolStarted: () => undefined },
    log,
    clock,
    timers: timers.timers,
    sessionHost,
    projects: () => [],
    poolProvider: () => null,
    homeDir: '/home/me',
    paths: posixPaths,
    roles: {
      refresh: () => refreshing,
      resolve: () => null,
      defaultRole: () => 'worker',
      folder: () => '',
    },
  });
  chat.restore({ sessions: [], selectedHostSessionId: null }, []);

  return {
    chat,
    harness,
    processes: fake.processes,
    steps,
    logged,
    timers,
    saved,
    running,
    emitted,
    rested,
    titleCalls,
    swapsDone,
    setNow(now: number) {
      clockNow = now;
    },
    row: () => chat.sessions()[0],
    emittedOf: <K extends Emitted['event']>(event: K) =>
      emitted.flatMap((each) =>
        each.event === event ? [each.data as ChatMainEvents[K]] : [],
      ),
    failStarts(count: number) {
      startsToFail = count;
    },
    refuseSendsTo: (hostId: string) => sendRefusingIds.add(hostId),
    refuseHostId: (hostId: string) => refusedHostIds.add(hostId),
    silence: (hostId: string) => silentIds.add(hostId),
    holdRefreshes() {
      const hold = Promise.withResolvers<void>();
      refreshing = hold.promise;
      return () => {
        refreshing = Promise.resolve();
        hold.resolve();
      };
    },
  };
}

type Test = ReturnType<typeof setUp>;

async function startRow(test: Test) {
  await test.chat.start({
    harness: FAKE_HARNESS_ID,
    projectDir: PROJECT_DIR,
    profile: 'personal',
    role: null,
  });
  await flush();
}

async function startedAndSent(earlier: OutgoingMessage = EARLIER) {
  const test = setUp();
  const ruleBefore = test.chat.addInstructions(RULE_BEFORE);
  await startRow(test);
  await test.chat.send(ROW_ID, earlier);
  await flush();
  test.steps.length = 0;
  test.emitted.length = 0;
  test.running.length = 0;
  return {
    ...test,
    old: test.processes[0],
    changeTheRules() {
      ruleBefore.dispose();
      test.chat.addInstructions(RULE_NOW);
    },
  };
}

type Started = Awaited<ReturnType<typeof startedAndSent>>;

function addSwappingGate(test: Test, request: Partial<SwapRequest> = {}) {
  const outcomes: SwapOutcome[] = [];
  let isAsked = false;
  test.chat.addSendGate(() => {
    if (isAsked) {
      return null;
    }
    isAsked = true;
    return {
      action: 'wait',
      run: async () => {
        const outcome = await test.chat.swapConversation(ROW_ID, {
          ...REQUEST,
          ...request,
        });
        outcomes.push(outcome);
        const isWritten = outcome === 'swapped' || outcome === 'undone';
        return { action: isWritten ? 'taken' : 'next' };
      },
    };
  });
  return outcomes;
}

async function sendIntoASwap(test: Test, request?: Partial<SwapRequest>) {
  const outcomes = addSwappingGate(test, request);
  await test.chat.send(ROW_ID, WORK);
  await flush();
  return outcomes;
}

const textsByProcess = (test: Test): string[][] =>
  test.processes.map(sendTexts);

const textsTo = (test: Test, hostId: string): string[] =>
  test.processes
    .filter(({ sessionId }) => sessionId === hostId)
    .flatMap(sendTexts);

const callsOf = (
  { calls }: FakeAgentProcessRecord,
  method: FakeAgentProcessRecord['calls'][number]['method'],
) => calls.filter((call) => call.method === method);

const textsOf = (messages: readonly UserMessage[]) =>
  messages.map(({ text }) => text);

function savedRow(test: Test) {
  const row = test.saved.landed.at(-1)?.sessions.at(0);
  if (row === undefined) {
    return null;
  }
  return {
    host: row.hostSessionId,
    queued: textsOf(row.queued),
    returned: textsOf(row.returned),
    carries: row.swap === null ? null : (row.swap.message?.text ?? 'no text'),
  };
}

const restingOn = (host: string, returned: string[] = []) => ({
  host,
  queued: [],
  returned,
  carries: null,
});

function startTurn(process: FakeAgentProcessRecord) {
  process.events.agentEvent({ type: 'turnStarted', at: 1000 });
  process.events.activity('working');
}

function endByItself(process: FakeAgentProcessRecord) {
  process.events.agentEvent({ type: 'sessionEnded', at: 1000 });
  process.events.ended({ code: 1, error: null });
}

describe('swapConversation', () => {
  it('swap_WholeRun_WritesOneFirstMessage', async () => {
    const test = await startedAndSent({
      ...EARLIER,
      approvals: [PUSH_APPROVAL],
    });
    const delivered = vi.fn();
    test.chat.addSendPrefix(() => ({ text: 'owed text', delivered }));
    test.harness.holdEnd();
    const outcomes = await sendIntoASwap(test, {
      build: () =>
        Promise.resolve({
          ...START,
          approvals: [{ roundId: 'round-1', action: 'push main to origin' }],
        }),
    });
    const startsWhileTheOldEnds = test.processes.length;

    test.harness.releaseEnd();
    await flush();

    expect(outcomes).toEqual(['swapped']);
    expect(startsWhileTheOldEnds).toBe(1);
    expect(callsOf(test.old, 'end')).toEqual([
      { method: 'end', termAfterMs: 15_000 },
    ]);
    expect(textsByProcess(test)).toEqual([
      ['earlier'],
      [ledByTheCarry(`${PUSH_APPROVAL.text}\n\nowed text\n\nwork`)],
    ]);
    expect(delivered.mock.calls).toEqual([[2]]);
    expect(test.emitted.map(eventName)).toEqual([
      'processStarted',
      'contextReset',
      `sessionStarted of ${NEW_ID}`,
      'messageSent',
      `userMessage of ${NEW_ID}`,
      `turnStarted of ${NEW_ID}`,
      'conversationCarried',
      'turnStarted',
      `replyEnded of ${NEW_ID}`,
      `usage of ${NEW_ID}`,
      'planUsage',
      `turnEnded of ${NEW_ID}`,
      'turnFinished',
    ]);
    expect(test.emittedOf('contextReset')).toEqual([
      { sessionId: ROW_ID, isNewConversation: false },
    ]);
    expect(test.emittedOf('conversationCarried')).toEqual([
      {
        sessionId: ROW_ID,
        fromHostSessionId: OLD_ID,
        toHostSessionId: NEW_ID,
        projectDir: PROJECT_DIR,
        profile: 'personal',
        titles: { ...NO_TITLES, firstMessage: 'earlier' },
        sent: true,
        at: 1000,
      },
    ]);
    expect(new Set(test.running)).toEqual(new Set([true]));
    expect(test.row().compaction).toBeNull();
    expect(test.row().entries.map(({ kind }) => kind)).toEqual([
      'user',
      'assistant',
      'result',
      'restart',
      'user',
      'assistant',
      'result',
    ]);
    expect(test.row().entries[4]).toMatchObject({
      text: `${PUSH_APPROVAL.text}\n\nowed text\n\nwork`,
    });
  });

  it('swap_Saves_OrderedWithTheSteps', async () => {
    const test = await startedAndSent();
    test.silence(NEW_ID);

    await sendIntoASwap(test);
    startTurn(test.processes[1]);
    await flush();

    expect(test.steps).toEqual([
      `saved ${OLD_ID}, ${OLD_ID} to no id`,
      'end',
      'ended',
      'start',
      `saved ${NEW_ID}, ${OLD_ID} to ${NEW_ID}`,
      'write',
      'swapDone',
      `saved ${NEW_ID}`,
    ]);
    const recorded = test.saved.landed.flatMap(({ sessions }) =>
      sessions.filter(carriesARecord),
    );
    const oldProcessId = test.old.request.processId;
    const newProcessId = test.processes[1].request.processId;
    expect(recorded.at(0)).toMatchObject({
      queued: [],
      processId: oldProcessId,
      swap: {
        message: { text: 'work' },
        mailIds: [],
        path: START.path,
        fromProcessId: oldProcessId,
        toProcessId: null,
      },
    });
    expect(recorded.find(namesTheNewId)).toMatchObject({
      queued: [],
      processId: newProcessId,
      pastHostSessionIds: [OLD_ID],
      swap: { fromProcessId: oldProcessId, toProcessId: newProcessId },
    });
  });

  describe('swap_StepFails_Outcome', () => {
    interface RefusedRow {
      given: string;
      build?: (test: Started) => Promise<CarriedStart | null>;
      arrange?: (test: Started) => void;
      activity: 'idle' | 'working';
    }

    it.each<RefusedRow>([
      {
        given: 'a null build',
        build: () => Promise.resolve(null),
        activity: 'idle',
      },
      {
        given: 'a throwing build',
        build: () => Promise.reject(new Error('no journal')),
        activity: 'idle',
      },
      {
        given: 'a failed write before the old process ends',
        arrange: (test) => test.saved.refuseWhen(carriesARecord),
        activity: 'idle',
      },
      {
        given: 'a turn the old agent starts during the build',
        build: (test) => {
          startTurn(test.old);
          return Promise.resolve(START);
        },
        activity: 'working',
      },
      {
        given: 'a turn the old agent starts during the write',
        arrange: (test) => {
          const release = test.saved.holdWhen(carriesARecord);
          void flush().then(() => {
            startTurn(test.old);
            release();
          });
        },
        activity: 'working',
      },
    ])(
      '$given refuses and leaves the old process running',
      async ({ build, arrange, activity }) => {
        const test = await startedAndSent();
        arrange?.(test);

        const outcomes = await sendIntoASwap(
          test,
          build === undefined ? {} : { build: () => build(test) },
        );
        await flush();
        const activityAfterTheRefusal = test.row().activity;
        test.old.events.activity('idle');
        await flush();

        expect(outcomes).toEqual(['refused']);
        expect(activityAfterTheRefusal).toBe(activity);
        expect(callsOf(test.old, 'end')).toEqual([]);
        expect(textsByProcess(test)).toEqual([['earlier', 'work']]);
        expect(savedRow(test)).toEqual(restingOn(OLD_ID));
        expect(test.row().compaction).toBeNull();
        expect(test.emittedOf('conversationCarried')).toEqual([]);
      },
    );

    interface UndoneRow {
      given: string;
      arrange?: (test: Started) => void;
      act?: (test: Started) => void;
      isNewIdKept: boolean;
    }

    it.each<UndoneRow>([
      {
        given: 'a throwing start',
        arrange: (test) => test.failStarts(1),
        isNewIdKept: false,
      },
      {
        given: 'a start that reports its id and then ends',
        arrange: (test) => test.harness.failNextStartLate('bad option'),
        isNewIdKept: true,
      },
      {
        given: 'a new id another row holds',
        arrange: (test) => test.refuseHostId(NEW_ID),
        isNewIdKept: false,
      },
      {
        given: 'a failed write of the new id',
        arrange: (test) => test.saved.refuseWhen(namesTheNewId),
        isNewIdKept: true,
      },
      {
        given: 'a throwing send',
        arrange: (test) => test.refuseSendsTo(NEW_ID),
        isNewIdKept: true,
      },
      {
        given: 'a dropped first message',
        act: (test) =>
          test.processes[1].events.messageDropped('user-1', {
            text: ledByTheCarry('work'),
            images: [],
          }),
        isNewIdKept: true,
      },
      {
        given: 'a refused turn',
        act: (test) =>
          test.processes[1].events.agentEvent({
            type: 'turnBlocked',
            at: 1000,
            block: {
              reason: 'limit',
              message: 'the limit is hit',
              resetsAt: null,
            },
          }),
        isNewIdKept: true,
      },
      {
        given: 'no turn start inside the time limit',
        act: (test) => test.timers.runAfter(SWAP_START_LIMIT_MS),
        isNewIdKept: true,
      },
    ])(
      '$given goes back to the old conversation',
      async ({ arrange, act, isNewIdKept }) => {
        const test = await startedAndSent();
        test.silence(NEW_ID);
        test.changeTheRules();
        arrange?.(test);

        const outcomes = await sendIntoASwap(test);
        act?.(test);
        await flush();

        const rulesNote = appNoteBlock(
          'chat',
          pinsChangedNote([RULE_BEFORE], [RULE_NOW]) ?? '',
        );
        expect(outcomes).toEqual(['undone']);
        expect(textsTo(test, OLD_ID)).toEqual([
          'earlier',
          `${rulesNote}\n\nwork`,
        ]);
        expect(test.processes.at(-1)?.request).toMatchObject({
          sessionId: OLD_ID,
          resume: true,
        });
        expect(savedRow(test)).toEqual(restingOn(OLD_ID));
        const pastIds =
          test.saved.landed.at(-1)?.sessions[0].pastHostSessionIds ?? [];
        expect(pastIds.includes(NEW_ID)).toBe(isNewIdKept);
        expect(test.row()).toMatchObject({
          running: true,
          activity: 'idle',
          compaction: null,
          blocked: null,
        });
        expect(new Set(test.running)).toEqual(new Set([true]));
        expect(test.emittedOf('processEnded')).toEqual([]);
        expect(test.emittedOf('conversationCarried')).toEqual([]);
        expect(test.rested).toEqual([]);
      },
    );
  });

  it.each([
    {
      given: 'the marker in the new conversation',
      history: [markedEntry(ledByTheCarry('work'))],
      expected: {
        outcome: 'swapped',
        host: NEW_ID,
        oldTexts: ['earlier'],
        running: false,
        endedHosts: [NEW_ID],
        carriedCount: 1,
      },
    },
    {
      given: 'a new conversation without the marker',
      history: [markedEntry('work')],
      expected: {
        outcome: 'undone',
        host: OLD_ID,
        oldTexts: ['earlier', 'work'],
        running: true,
        endedHosts: [],
        carriedCount: 0,
      },
    },
    {
      given: 'a new conversation that cannot be read',
      history: null,
      expected: {
        outcome: 'undone',
        host: OLD_ID,
        oldTexts: ['earlier', 'work'],
        running: true,
        endedHosts: [],
        carriedCount: 0,
      },
    },
  ])(
    'swap_EndsAfterTheWrite_ReadsTheTranscript: $given',
    async ({ history, expected }) => {
      const test = await startedAndSent();
      test.silence(NEW_ID);
      if (history !== null) {
        test.harness.setHistory(NEW_ID, history);
      }
      const outcomes = await sendIntoASwap(test);

      endByItself(test.processes[1]);
      await flush();

      expect(outcomes).toEqual([expected.outcome]);
      expect(textsTo(test, OLD_ID)).toEqual(expected.oldTexts);
      expect(textsTo(test, NEW_ID)).toEqual([ledByTheCarry('work')]);
      expect(savedRow(test)).toEqual(restingOn(expected.host));
      expect(test.row().running).toBe(expected.running);
      expect(
        test
          .emittedOf('processEnded')
          .map(({ hostSessionId }) => hostSessionId),
      ).toEqual(expected.endedHosts);
      expect(test.emittedOf('conversationCarried')).toHaveLength(
        expected.carriedCount,
      );
    },
  );

  it('swap_OldConversationDoesNotStart_MessageInTheBox', async () => {
    const test = await startedAndSent();
    test.failStarts(2);

    const outcomes = await sendIntoASwap(test);

    expect(outcomes).toEqual(['undone']);
    expect(textsByProcess(test)).toEqual([['earlier']]);
    expect(savedRow(test)).toEqual(restingOn(OLD_ID, ['work']));
    expect(textsOf(test.row().returned)).toEqual(['work']);
    expect(test.row()).toMatchObject({ running: false, compaction: null });
    expect(
      test.emittedOf('processEnded').map(({ hostSessionId }) => hostSessionId),
    ).toEqual([OLD_ID]);
  });

  it('swap_SecondSend_GoesAfterTheFirstMessage', async () => {
    const test = await startedAndSent();
    const release = test.saved.holdWhen(namesTheNewId);
    await sendIntoASwap(test);

    await test.chat.send(ROW_ID, LATER);
    await flush();
    release();
    await flush();

    expect(textsByProcess(test)).toEqual([
      ['earlier'],
      [ledByTheCarry('work'), 'later'],
    ]);
    expect(savedRow(test)).toEqual(restingOn(NEW_ID));
  });

  describe('swap_Refused_ChangesNothing', () => {
    async function waiting(message = WORK) {
      const test = await startedAndSent();
      test.chat.addSendGate(() => ({
        action: 'wait',
        run: () => new Promise(() => undefined),
      }));
      await test.chat.send(ROW_ID, message);
      await flush();
      return test;
    }

    interface RefusalRow {
      given: string;
      refusal: string;
      arrange: () => Promise<{ test: Test; rowId?: string }>;
    }

    it.each<RefusalRow>([
      {
        given: 'a row chat does not hold',
        refusal: 'not held',
        arrange: async () => ({ test: await waiting(), rowId: 'row-9' }),
      },
      {
        given: 'a chat that has detached',
        refusal: 'not held',
        arrange: async () => {
          const test = await waiting();
          void test.chat.detachAll();
          return { test };
        },
      },
      {
        given: 'an ephemeral row',
        refusal: 'an ephemeral row',
        arrange: async () => {
          const test = await waiting();
          const rowId = await test.chat.launch({
            projectDir: PROJECT_DIR,
            profile: 'personal',
            message: EARLIER,
            ephemeral: true,
          });
          await flush();
          return { test, rowId };
        },
      },
      {
        given: 'a row that attaches',
        refusal: 'its process attaches or stops',
        arrange: async () => {
          const earlierRun = await startedAndSent();
          const record = earlierRun.saved.landed.at(-1)?.sessions[0];
          if (record === undefined || record.processId === null) {
            throw new Error('the earlier run saved no process');
          }
          const test = setUp();
          test.chat.restore(
            { sessions: [record], selectedHostSessionId: null },
            [
              {
                id: record.processId,
                startedAt: 900,
                running: true,
                current: true,
              },
            ],
          );
          return { test };
        },
      },
      {
        given: 'a row that stops',
        refusal: 'its process attaches or stops',
        arrange: async () => {
          const test = await waiting();
          test.chat.stopAll();
          return { test };
        },
      },
      {
        given: 'a row that clears',
        refusal: 'no conversation',
        arrange: async () => {
          const test = await waiting();
          void test.chat.clear(ROW_ID);
          return { test };
        },
      },
      {
        given: 'a row nothing was sent to',
        refusal: 'no conversation',
        arrange: async () => {
          const test = setUp();
          await startRow(test);
          return { test };
        },
      },
      {
        given: 'a row whose process ended',
        refusal: 'no running process',
        arrange: async () => {
          const test = await waiting();
          endByItself(test.old);
          return { test };
        },
      },
      {
        given: 'a row that waits on its harness',
        refusal: 'no running process',
        arrange: async () => {
          const test = await waiting();
          test.chat.harnessLeft(FAKE_HARNESS_ID);
          return { test };
        },
      },
      {
        given: 'a hold',
        refusal: 'a hold is up',
        arrange: async () => {
          const test = await startedAndSent();
          test.harness.holdCompactions();
          test.chat.addSendGate(() => ({ action: 'compact', reason: 'large' }));
          await test.chat.send(ROW_ID, WORK);
          await flush();
          return { test };
        },
      },
      {
        given: 'a restart that starts',
        refusal: 'a restart runs',
        arrange: async () => {
          const test = await startedAndSent();
          test.harness.holdEnd();
          void test.chat.restart(ROW_ID);
          return { test };
        },
      },
      {
        given: 'a restart that compacts',
        refusal: 'a restart runs',
        arrange: async () => {
          const test = await startedAndSent();
          test.harness.holdCompactions();
          test.chat.addRestartCompactGate(() => true);
          void test.chat.restart(ROW_ID);
          await flush();
          return { test };
        },
      },
      {
        given: 'a turn',
        refusal: 'its process works',
        arrange: async () => {
          const test = await waiting();
          startTurn(test.old);
          return { test };
        },
      },
      {
        given: 'a note turn',
        refusal: 'its process works',
        arrange: async () => {
          const test = await waiting();
          void test.chat.writeNote(ROW_ID, {
            prompt: 'write the note',
            save: () => Promise.resolve(true),
          });
          return { test };
        },
      },
      {
        given: 'another swap',
        refusal: 'its process works',
        arrange: async () => {
          const test = await waiting();
          void test.chat.swapConversation(ROW_ID, {
            ...REQUEST,
            build: () => new Promise(() => undefined),
          });
          return { test };
        },
      },
      {
        given: 'background work',
        refusal: 'background work or a permission card',
        arrange: async () => {
          const test = await waiting();
          test.old.events.agentEvent({
            type: 'taskStarted',
            at: 1000,
            taskId: 'task-1',
            agentId: 'main',
            description: 'Watch the build',
            command: 'npm run build',
            background: true,
          });
          return { test };
        },
      },
      {
        given: 'a permission card',
        refusal: 'background work or a permission card',
        arrange: async () => {
          const test = await waiting();
          void test.harness.askPermission(ROW_ID, {
            toolName: 'Bash',
            input: { command: 'ls' },
            toolUseId: 'tu-1',
          });
          await flush();
          return { test };
        },
      },
      {
        given: 'no open wait',
        refusal: 'no gate waits',
        arrange: async () => ({ test: await startedAndSent() }),
      },
      {
        given: 'a waiting message pulled back',
        refusal: 'no gate waits',
        arrange: async () => {
          const test = await waiting();
          test.chat.pullBack(ROW_ID, test.row().queued[0].id);
          return { test };
        },
      },
      {
        given: 'a waiting command',
        refusal: 'its message is a command',
        arrange: async () => ({
          test: await waiting({ text: '/status', images: [] }),
        }),
      },
    ])('$given', async ({ refusal, arrange }) => {
      const { test, rowId = ROW_ID } = await arrange();
      const build = vi.fn(REQUEST.build);
      const stateNow = () =>
        structuredClone({ rows: test.chat.sessions(), steps: test.steps });
      const before = stateNow();

      const outcome = test.chat.swapConversation(rowId, { ...REQUEST, build });

      expect(stateNow()).toEqual(before);
      expect(await outcome).toBe('refused');
      expect(build).not.toHaveBeenCalled();
      expect(test.logged).toContain(`swap of ${rowId} not started: ${refusal}`);
    });
  });

  describe('swap_UserStops_ByStage', () => {
    interface StopRow {
      given: string;
      hold: (test: Started) => () => void;
      expected: {
        outcome: SwapOutcome;
        texts: string[][];
        interrupts: number[];
      };
    }

    const inTheNewConversation = {
      outcome: 'swapped' as const,
      texts: [['earlier'], [ledByTheCarry('work')]],
      interrupts: [0, 1],
    };

    it.each<StopRow>([
      {
        given: 'while the old process ends',
        hold: (test) => {
          test.harness.holdEnd();
          return () => test.harness.releaseEnd();
        },
        expected: inTheNewConversation,
      },
      {
        given: 'while the new process starts',
        hold: (test) => test.saved.holdWhen(namesTheNewId),
        expected: inTheNewConversation,
      },
      {
        given: 'before an undo',
        hold: (test) => {
          test.harness.holdEnd();
          test.failStarts(1);
          return () => test.harness.releaseEnd();
        },
        expected: {
          outcome: 'undone',
          texts: [['earlier'], ['work']],
          interrupts: [0, 1],
        },
      },
    ])('a stop $given', async ({ hold, expected }) => {
      const test = await startedAndSent();
      const release = hold(test);
      const outcomes = await sendIntoASwap(test);

      test.chat.interrupt(ROW_ID);
      await flush();
      const outcomesBeforeTheRelease = [...outcomes];
      release();
      await flush();

      expect(outcomesBeforeTheRelease).toEqual([]);
      expect(outcomes).toEqual([expected.outcome]);
      expect(textsByProcess(test)).toEqual(expected.texts);
      expect(
        test.processes.map((process) => callsOf(process, 'interrupt').length),
      ).toEqual(expected.interrupts);
    });

    it('a stop during the build sends to the old conversation', async () => {
      const test = await startedAndSent();
      const built = Promise.withResolvers<CarriedStart>();
      const outcomes = await sendIntoASwap(test, {
        build: () => built.promise,
      });

      test.chat.interrupt(ROW_ID);
      await flush();
      const outcomesBeforeTheBuild = [...outcomes];
      built.resolve(START);
      await flush();

      expect(outcomesBeforeTheBuild).toEqual(['stopped']);
      expect(textsByProcess(test)).toEqual([['earlier', 'work']]);
      expect(callsOf(test.old, 'interrupt')).toEqual([]);
      expect(callsOf(test.old, 'end')).toEqual([]);
      expect(test.row().compaction).toBeNull();
      expect(savedRow(test)).toEqual(restingOn(OLD_ID));
    });
  });

  describe('swap_RowLeaves_StartsNothing', () => {
    const holdOldEnd = (test: Started) => {
      test.harness.holdEnd();
      return () => test.harness.releaseEnd();
    };
    const holdOldProcess = (test: Started) => test.holdRefreshes();
    const holdNewStart = (test: Started) => test.saved.holdWhen(namesTheNewId);
    const close = (test: Started) => test.chat.closed(ROW_ID, 'user');
    const detach = (test: Started) => void test.chat.detachAll();
    const stop = (test: Started) => test.chat.stopAll();
    const recordOn = (host: string) => ({
      ...restingOn(host),
      carries: 'work',
    });
    const oldAlone = [['earlier']];
    const oldAndUnusedNew = [['earlier'], []];

    it.each([
      {
        given: 'a close while the old process ends',
        hold: holdOldEnd,
        leave: close,
        texts: oldAlone,
        saved: null,
      },
      {
        given: 'a close while the new process starts',
        hold: holdNewStart,
        leave: close,
        texts: oldAndUnusedNew,
        saved: null,
      },
      {
        given: 'a detach while the old process ends',
        hold: holdOldEnd,
        leave: detach,
        texts: oldAlone,
        saved: recordOn(OLD_ID),
      },
      {
        given: 'a detach while the new process starts',
        hold: holdNewStart,
        leave: detach,
        texts: oldAndUnusedNew,
        saved: recordOn(NEW_ID),
      },
      {
        given: 'a stop of all rows before the old process ends',
        hold: holdOldProcess,
        leave: stop,
        texts: oldAlone,
        saved: restingOn(OLD_ID, ['work']),
      },
      {
        given: 'a stop of all rows while the old process ends',
        hold: holdOldEnd,
        leave: stop,
        texts: oldAlone,
        saved: restingOn(OLD_ID, ['work']),
      },
      {
        given: 'a stop of all rows while the new process starts',
        hold: holdNewStart,
        leave: stop,
        texts: oldAndUnusedNew,
        saved: restingOn(OLD_ID, ['work']),
      },
    ])('$given', async ({ hold, leave, texts, saved }) => {
      const test = await startedAndSent();
      const release = hold(test);
      const outcomes = await sendIntoASwap(test);

      leave(test);
      release();
      await flush();

      expect(outcomes).toEqual(['stopped']);
      expect(textsByProcess(test)).toEqual(texts);
      expect(savedRow(test)).toEqual(saved);
      expect(test.emittedOf('conversationCarried')).toEqual([]);
    });

    it.each([
      {
        given: 'the marker in the new conversation',
        history: [markedEntry(ledByTheCarry('work'))],
        outcome: 'swapped',
        saved: restingOn(NEW_ID),
      },
      {
        given: 'a new conversation that cannot be read',
        history: null,
        outcome: 'stopped',
        saved: restingOn(OLD_ID, ['work']),
      },
    ])(
      'a stop of all rows after the write, with $given',
      async ({ history, outcome, saved }) => {
        const test = await startedAndSent();
        test.silence(NEW_ID);
        if (history !== null) {
          test.harness.setHistory(NEW_ID, history);
        }
        const outcomes = await sendIntoASwap(test);

        test.chat.stopAll();
        await flush();

        expect(outcomes).toEqual([outcome]);
        expect(textsByProcess(test)).toEqual([
          ['earlier'],
          [ledByTheCarry('work')],
        ]);
        expect(savedRow(test)).toEqual(saved);
        expect(test.row()).toMatchObject({ running: false, userStopped: true });
      },
    );
  });

  it.each([
    {
      given: 'the build',
      hold: () => {
        const built = Promise.withResolvers<CarriedStart>();
        return {
          request: { build: () => built.promise },
          release: () => built.resolve(START),
        };
      },
    },
    {
      given: 'the write before its end',
      hold: (test: Started) => ({
        request: {},
        release: test.saved.holdWhen(carriesARecord),
      }),
    },
  ])('swap_OldProcessDies_StartsNothing: during $given', async ({ hold }) => {
    const test = await startedAndSent();
    const { request, release } = hold(test);
    const outcomes = await sendIntoASwap(test, request);

    endByItself(test.old);
    release();
    await flush();

    expect(outcomes).toEqual(['stopped']);
    expect(textsByProcess(test)).toEqual([['earlier']]);
    expect(savedRow(test)).toEqual(restingOn(OLD_ID, ['work']));
    expect(textsOf(test.row().returned)).toEqual(['work']);
    expect(test.row()).toMatchObject({ running: false, compaction: null });
  });

  it.each([
    {
      given: 'the new conversation',
      arrange: () => undefined,
      act: () => undefined,
      texts: [['earlier'], [ledByTheCarry(MAIL.text)]],
    },
    {
      given: 'the old conversation after an undo',
      arrange: (test: Started) => void test.silence(NEW_ID),
      act: (test: Started) =>
        test.processes[1].events.messageDropped('user-1', MAIL),
      texts: [['earlier'], [ledByTheCarry(MAIL.text)], [MAIL.text]],
    },
  ])(
    'swap_ReviewedMail_SettlesOnTheNewTurn: in $given',
    async ({ arrange, act, texts }) => {
      const test = await startedAndSent();
      arrange(test);
      addSwappingGate(test);

      const turn = test.chat.sendForReview(ROW_ID, MAIL);
      await flush();
      act(test);
      await flush();

      expect(textsByProcess(test)).toEqual(texts);
      expect(await turn).toBe(2);
      const recorded = test.saved.landed
        .flatMap(({ sessions }) => sessions)
        .find(carriesARecord);
      expect(recorded?.swap).toMatchObject({ message: null, mailIds: [3] });
      expect(savedRow(test)?.returned).toEqual([]);
    },
  );

  it.each([
    {
      given: 'no message',
      sent: null,
      text: ledByTheCarry(REQUEST.goOnText),
      titleCalls: [],
    },
    {
      given: 'a message sent during the wait',
      sent: WORK,
      text: ledByTheCarry('work'),
      titleCalls: [['firstMessage', 'work']],
    },
  ])(
    'swap_NoMessage_WritesTheGoOnText: a restart with $given',
    async ({ sent, text, titleCalls }) => {
      const test = await startedAndSent({
        text: '',
        images: [FAKE_HISTORY_IMAGES[0]],
      });
      const asked = Promise.withResolvers<void>();
      const outcomes: SwapOutcome[] = [];
      test.chat.addRestartGate(() => ({
        action: 'wait',
        run: async () => {
          await asked.promise;
          outcomes.push(await test.chat.swapConversation(ROW_ID, REQUEST));
          return { action: 'taken' };
        },
      }));

      const restarted = test.chat.restart(ROW_ID);
      await flush();
      if (sent !== null) {
        await test.chat.send(ROW_ID, sent);
      }
      asked.resolve();
      await restarted;
      await flush();

      expect(outcomes).toEqual(['swapped']);
      expect(textsByProcess(test)).toEqual([[''], [text]]);
      expect(test.titleCalls).toEqual(titleCalls);
      expect(test.emittedOf('sessionRestarted')).toEqual([]);
      expect(savedRow(test)).toEqual(restingOn(NEW_ID));
    },
  );

  it('swap_OldUsage_NeverUnderTheNewId', async () => {
    const test = await startedAndSent();
    test.silence(NEW_ID);
    test.harness.holdEnd();
    const usageInTheBuild = fakeUsageEvent(2, 1000);
    await sendIntoASwap(test, {
      build: () => {
        test.old.events.agentEvent(usageInTheBuild);
        return Promise.resolve(START);
      },
    });

    test.old.events.agentEvent(fakeUsageEvent(3, 1000));
    test.harness.releaseEnd();
    await flush();
    startTurn(test.processes[1]);
    await flush();

    const usages = test
      .emittedOf('agentEvent')
      .filter(({ event }) => event.type === 'usage');
    expect(usages).toMatchObject([
      { hostSessionId: OLD_ID, event: usageInTheBuild },
    ]);
    expect(savedRow(test)).toEqual(restingOn(NEW_ID));
  });

  it('swap_AfterTokens_CompletedByTheFirstUsage', async () => {
    const test = await startedAndSent();
    test.silence(NEW_ID);
    await sendIntoASwap(test);
    const { events } = test.processes[1];
    const lines = () =>
      test.row().entries.filter((entry) => entry.kind === 'restart');
    const afterTokensAt = (contextTokens: number, agentId = 'main') => {
      events.agentEvent({
        ...fakeUsageEvent(1, 4000),
        agentId,
        contextTokens,
      });
      return lines().map(({ afterTokens }) => afterTokens);
    };

    test.setNow(4000);
    startTurn(test.processes[1]);
    const seen = [
      afterTokensAt(0),
      afterTokensAt(9000, 'subagent-1'),
      afterTokensAt(50_000),
      afterTokensAt(60_000),
    ];
    await flush();

    expect(seen).toEqual([[null], [null], [50_000], [50_000]]);
    expect(lines()).toEqual([
      {
        kind: 'restart',
        id: `restart:${NEW_ID}`,
        at: 4000,
        beforeTokens: REQUEST.beforeTokens,
        afterTokens: 50_000,
        reason: REQUEST.reason,
        durationMs: 3000,
        path: START.path,
        raw: [],
      },
    ]);
    expect(
      test.swapsDone.map(({ from, to, line }) => [from, to, line.afterTokens]),
    ).toEqual([
      [OLD_ID, NEW_ID, null],
      [OLD_ID, NEW_ID, 50_000],
    ]);
  });

  it('swap_ApprovalWithoutText_LeftOut', async () => {
    const test = await startedAndSent({
      ...EARLIER,
      approvals: [PUSH_APPROVAL],
    });
    const { roundId, action } = PUSH_APPROVAL;

    const outcomes = await sendIntoASwap(test, {
      build: () =>
        Promise.resolve({
          ...START,
          approvals: [
            { roundId: 'round-2', action },
            { roundId, action },
            { roundId, action: 'merge the branch' },
          ],
        }),
    });

    expect(outcomes).toEqual(['swapped']);
    expect(textsTo(test, NEW_ID)).toEqual([
      ledByTheCarry(`${PUSH_APPROVAL.text}\n\nwork`),
    ]);
    const leftOut = test.logged.filter((line) => line.includes('not carried'));
    expect(leftOut).toEqual([
      expect.stringContaining('round-2'),
      expect.stringContaining('merge the branch'),
    ]);
  });
});
