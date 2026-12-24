import { describe, expect, it, vi } from 'vitest';
import {
  type AgentProcess,
  type AgentProcessEvents,
  type ChatEntry,
  MAIN_AGENT_ID,
  type UserMessage,
} from '../../../contracts/agent';
import type { HostedProcessInfo } from '../../../contracts/session-host';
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
import {
  type ChatSessionsDeps,
  createChatSessions,
  HOST_LIST_RETRY_MS,
  UNHELD_ATTACH_LIMIT,
  UNHELD_CHECK_MS,
} from './chat-sessions';
import { createChatSlots } from './chat-slots';
import {
  type Recovery,
  recoveryOf,
  SWAP_START_LIMIT_MS,
  type SwapRecord,
  type SwapRequest,
} from './conversation-swap';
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
const RULES_NOTE = appNoteBlock(
  'chat',
  pinsChangedNote([RULE_BEFORE], [RULE_NOW]) ?? '',
);

const NO_TITLES: SessionTitles = {
  user: null,
  agent: null,
  firstMessage: null,
};
const EARLIER: OutgoingMessage = { text: 'earlier', images: [] };
const WORK: OutgoingMessage = { text: 'work', images: [] };
const LATER: OutgoingMessage = { text: 'later', images: [] };
const mailOf = (id: number, body: string): OutgoingMessage => ({
  text: `${envelopeLine({
    id,
    kind: 'note',
    copy: false,
    app: false,
    from: 'Planner',
    to: [],
    time: '14:02',
    forwarding: false,
  })}\n${body}`,
  images: [],
  mail: [
    {
      id,
      from: 'Planner',
      kind: 'note',
      subject: body,
      copy: false,
      event: false,
    },
  ],
});
const MAIL = mailOf(3, 'run the tests');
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
  beforeTokens: () => 180_000,
  goOnText: appNoteBlock('own-restart', 'go on'),
};

const REPORTED: Record<string, string> = {
  mode: 'plan',
  effort: 'high',
  model: 'fake-large',
  verbosity: 'full',
};
// The user typed the effort and the model; the process only reported the rest.
const TYPED = { effort: 'high', model: 'fake-large' };
const PASSED = { mode: 'plan', ...TYPED };

const ledByTheCarry = (text: string) => `${CARRIED_TEXT}\n\n${text}`;

type Emitted = {
  [K in keyof ChatMainEvents]: { event: K; data: ChatMainEvents[K] };
}[keyof ChatMainEvents];

type LostEnd = 'rejected' | 'host lost';

type RowPredicate = (row: SavedSession) => boolean;

const carriesARecord: RowPredicate = (row) => row.swap !== null;
const namesTheNewId: RowPredicate = (row) =>
  row.swap !== null && row.swap.to !== null;

async function flush(turns = 200) {
  for (let turn = 0; turn < turns; turn++) {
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

function markedEntry(text: string, at = 1000): ChatEntry {
  return {
    kind: 'user',
    id: 'history:first',
    at,
    text,
    images: [],
    delivery: null,
    raw: [],
  };
}

const emptyDisk = () => ({
  data: createMemoryFiles(),
  landed: [] as SavedSessions[],
});

function fakeSavedFile(steps: string[], landed: SavedSessions[]) {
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

function openApp(disk: ReturnType<typeof emptyDisk>) {
  let clockNow = 1000;
  const clock = { now: () => clockNow };
  const steps: string[] = [];
  const logged: string[] = [];
  const log = (message: string) => logged.push(message);
  const { data } = disk;
  const timers = fakeTimers();
  const saved = fakeSavedFile(steps, disk.landed);

  const fake = createFakeAgentHarness(
    clock,
    createMemoryFiles(),
    FAKE_MICROTASK_TIMERS,
  );
  let startsToFail = 0;
  const silentIds = new Set<string>();
  const sendRefusingIds = new Set<string>();
  const lostEnds = new Map<string, LostEnd>();
  let areNewIdsHeld = false;

  function traced(process: AgentProcess): AgentProcess {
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
        const lostEnd = lostEnds.get(record.sessionId);
        if (lostEnd === 'rejected') {
          return Promise.reject(new Error('end refused'));
        }
        if (lostEnd === 'host lost') {
          record.events.ended({ code: null, error: 'the session host exited' });
          return Promise.resolve();
        }
        const ended = process.end(options);
        void ended.then(() => steps.push('ended'));
        return ended;
      },
    };
  }

  const harness: FakeAgentHarness = {
    ...fake,
    start(request, events) {
      if (startsToFail > 0) {
        startsToFail -= 1;
        throw new Error('no binary');
      }
      steps.push('start');
      const heard = areNewIdsHeld
        ? { ...events, sessionId: () => undefined }
        : events;
      return traced(fake.start(request, heard));
    },
    async attach(request, events) {
      steps.push('attach');
      const process = await fake.attach(request, events);
      return process === null ? null : traced(process);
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
  const endedHosted: string[] = [];
  let hostedEnds: () => void = () => undefined;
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
    async endHosted(processId) {
      steps.push('end hosted');
      endedHosted.push(processId);
      await flush();
      hostedEnds();
      const isHosted = sessionHost.processes.some(({ id }) => id === processId);
      if (isHosted) {
        sessionHost.close(processId, { code: 0, signal: null, error: null });
      }
      steps.push('hosted ended');
    },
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

  return {
    disk,
    chat,
    harness,
    sessionHost,
    endedHosted,
    loadCarried: () => carried.load(),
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
    loseEndOf: (hostId: string, lostEnd: LostEnd) =>
      lostEnds.set(hostId, lostEnd),
    refuseHostId: (hostId: string) => refusedHostIds.add(hostId),
    silence: (hostId: string) => silentIds.add(hostId),
    holdNewIds() {
      areNewIdsHeld = true;
    },
    atHostedEnd(run: () => void) {
      hostedEnds = run;
    },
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

type Test = ReturnType<typeof openApp>;

function setUp(): Test {
  const test = openApp(emptyDisk());
  test.chat.restore({ sessions: [], selectedHostSessionId: null }, []);
  return test;
}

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

type HoldAt = (test: Started) => () => void;

const holdOldEnd: HoldAt = (test) => {
  test.harness.holdEnd();
  return () => test.harness.releaseEnd();
};
const holdOldProcess: HoldAt = (test) => test.holdRefreshes();
const holdNewStart: HoldAt = (test) => test.saved.holdWhen(namesTheNewId);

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

function reportTypedValues(test: Test) {
  test.processes[0].events.controls(
    test
      .row()
      .controls.map((control) => ({ ...control, value: REPORTED[control.id] })),
    TYPED,
  );
}

function endByItself(process: FakeAgentProcessRecord) {
  process.events.agentEvent({ type: 'sessionEnded', at: 1000 });
  process.events.ended({ code: 1, error: null });
}

describe('swapConversation', () => {
  it('swap_AfterANoteInItsWait_MovesTheSlotToRestart', async () => {
    const test = await startedAndSent();
    test.chat.addSendGate(() => ({
      action: 'wait',
      run: async () => {
        await test.chat.writeNote(ROW_ID, {
          prompt: 'write the note',
          save: () => {
            test.setNow(9000);
            return Promise.resolve(true);
          },
        });
        await test.chat.swapConversation(ROW_ID, {
          ...REQUEST,
          build: () => new Promise(() => undefined),
        });
        return { action: 'taken' };
      },
    }));
    test.setNow(4000);

    await test.chat.send(ROW_ID, WORK);
    await flush();

    expect(test.row().compaction).toEqual({
      trigger: 'restart',
      reason: REQUEST.reason,
      startedAt: 4000,
    });
  });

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
      activity: 'idle' | 'working' | 'waiting';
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
        given: 'a turn the old agent starts and finishes during the build',
        build: (test) => {
          startTurn(test.old);
          test.old.events.activity('idle');
          return Promise.resolve(START);
        },
        activity: 'idle',
      },
      {
        given: 'a background task the old agent starts during the build',
        build: (test) => {
          test.old.events.agentEvent({
            type: 'taskStarted',
            at: 1000,
            taskId: 'task-1',
            agentId: MAIN_AGENT_ID,
            description: 'watch the build',
            command: null,
            background: true,
          });
          return Promise.resolve(START);
        },
        activity: 'idle',
      },
      {
        given: 'a permission card the old agent raises during the build',
        build: async (test) => {
          void test.harness.askPermission(ROW_ID, {
            toolName: 'Bash',
            input: { command: 'ls' },
            toolUseId: 'tu-1',
          });
          await flush();
          return START;
        },
        activity: 'waiting',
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

        const whys: string[] = [];
        const outcomes = await sendIntoASwap(test, {
          onFailed: (why) => whys.push(why),
        });
        act?.(test);
        await flush(600);

        expect(outcomes).toEqual(['undone']);
        expect(whys).toHaveLength(1);
        expect(test.logged).toContain(`swap of ${ROW_ID} undone: ${whys[0]}`);
        expect(textsTo(test, OLD_ID)).toEqual([
          'earlier',
          `${RULES_NOTE}\n\nwork`,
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
        expect(test.emittedOf('sessionClosed')).toEqual([]);
        expect(test.emittedOf('sessionCleared')).toEqual([]);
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

  const passTheLimit = (test: Started) =>
    test.timers.runAfter(SWAP_START_LIMIT_MS);

  it.each<{
    given: string;
    host: string;
    lostEnd: LostEnd;
    act?: (test: Started) => void;
    lostIndex: number;
    hosts: string[];
  }>([
    {
      given: "the old process's end rejected",
      host: OLD_ID,
      lostEnd: 'rejected',
      lostIndex: 0,
      hosts: [OLD_ID, OLD_ID],
    },
    {
      given: "the host lost at the old process's end",
      host: OLD_ID,
      lostEnd: 'host lost',
      lostIndex: 0,
      hosts: [OLD_ID, OLD_ID],
    },
    {
      given: "the host lost at the new process's end",
      host: NEW_ID,
      lostEnd: 'host lost',
      act: passTheLimit,
      lostIndex: 1,
      hosts: [OLD_ID, NEW_ID, OLD_ID],
    },
  ])(
    'swap_EndNotKnown_UndoneOnceTheHostEndsIt: $given',
    async ({ host, lostEnd, act, lostIndex, hosts }) => {
      const test = await startedAndSent();
      test.silence(NEW_ID);
      test.loseEndOf(host, lostEnd);
      const startsAtTheHostedEnd: number[] = [];
      test.atHostedEnd(() => startsAtTheHostedEnd.push(test.processes.length));

      const outcomes = await sendIntoASwap(test);
      act?.(test);
      await flush(600);

      expect(outcomes).toEqual(['undone']);
      expect(test.endedHosted).toEqual([
        test.processes[lostIndex].request.processId,
      ]);
      expect(startsAtTheHostedEnd).toEqual([hosts.length - 1]);
      expect(test.processes.map(({ sessionId }) => sessionId)).toEqual(hosts);
      expect(textsTo(test, OLD_ID)).toEqual(['earlier', 'work']);
      expect(savedRow(test)).toEqual(restingOn(OLD_ID));
    },
  );

  it.each<{
    given: string;
    host: string;
    act?: (test: Started) => void;
    lostIndex: number;
    hosts: string[];
  }>([
    {
      given: 'the old process',
      host: OLD_ID,
      lostIndex: 0,
      hosts: [OLD_ID],
    },
    {
      given: 'the new process',
      host: NEW_ID,
      act: passTheLimit,
      lostIndex: 1,
      hosts: [OLD_ID, NEW_ID],
    },
  ])(
    'swap_HostCannotEnd_RestsAndTheNextSendAsksFirst: $given',
    async ({ host, act, lostIndex, hosts }) => {
      const test = await startedAndSent();
      test.silence(NEW_ID);
      test.loseEndOf(host, 'host lost');
      test.atHostedEnd(() => {
        throw new Error('no session host');
      });
      const hostIds = () => test.processes.map(({ sessionId }) => sessionId);

      const outcomes = await sendIntoASwap(test);
      act?.(test);
      await flush(600);

      expect(outcomes).toEqual(['undone']);
      expect(hostIds()).toEqual(hosts);
      expect(test.row().running).toBe(false);
      expect(savedRow(test)).toEqual(restingOn(OLD_ID, ['work']));

      await expect(test.chat.send(ROW_ID, LATER)).rejects.toThrow();
      expect(hostIds()).toEqual(hosts);

      test.atHostedEnd(() => undefined);
      await test.chat.send(ROW_ID, LATER);
      await flush();

      const { processId } = test.processes[lostIndex].request;
      expect(test.endedHosted).toEqual([processId, processId, processId]);
      expect(hostIds()).toEqual([...hosts, OLD_ID]);
      expect(textsTo(test, OLD_ID)).toEqual(['earlier', 'later']);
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

  it('swap_OldConversationResumed_ActivatesTheRow', async () => {
    const test = await startedAndSent();
    test.silence(NEW_ID);
    await sendIntoASwap(test);

    const rowId = await test.chat.resume({
      projectDir: PROJECT_DIR,
      profile: 'personal',
      hostSessionId: OLD_ID,
      title: 'the old conversation',
    });
    await flush();

    expect(rowId).toBe(ROW_ID);
    expect(test.chat.sessions()).toHaveLength(1);
    expect(test.processes).toHaveLength(2);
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
      hold: HoldAt;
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
        hold: holdOldEnd,
        expected: inTheNewConversation,
      },
      {
        given: 'while the new process starts',
        hold: holdNewStart,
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

    it.each<{
      given: string;
      act(test: Started, resumed: Test['processes'][number]): void;
      interrupts: number;
    }>([
      {
        given: 'the message sent again is dropped',
        act: (_test, resumed) => resumed.events.messageDropped('user-1', WORK),
        interrupts: 0,
      },
      {
        given: 'a second stop lands before its turn',
        act: (test) => test.chat.interrupt(ROW_ID),
        interrupts: 1,
      },
    ])(
      'a stop before an undo stops no later turn: $given',
      async ({ act, interrupts }) => {
        const test = await startedAndSent();
        test.silence(OLD_ID);
        test.harness.holdEnd();
        test.failStarts(1);
        await sendIntoASwap(test);
        test.chat.interrupt(ROW_ID);
        await flush();
        test.harness.releaseEnd();
        await flush();
        const resumed = test.processes[1];

        act(test, resumed);
        await flush();
        resumed.events.agentEvent({ type: 'turnStarted', at: 2000 });
        await flush();

        expect(callsOf(resumed, 'interrupt')).toHaveLength(interrupts);
      },
    );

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
    const close = (test: Started) => test.chat.closed(ROW_ID, 'user');
    const detach = (test: Started) => void test.chat.detachAll();
    const stop = (test: Started) => test.chat.stopAll();
    const recordOn = (host: string) => ({
      ...restingOn(host),
      carries: 'work',
    });
    const oldAlone = [['earlier']];
    const oldAndUnusedNew = [['earlier'], []];
    const oldAndWrittenNew = [['earlier'], [ledByTheCarry('work')]];
    const holdNewTurn: HoldAt = (test) => {
      test.silence(NEW_ID);
      return () => undefined;
    };

    it.each([
      {
        given: 'a close while the old process ends',
        hold: holdOldEnd,
        leave: close,
        texts: oldAlone,
        saved: null,
        closed: [OLD_ID],
      },
      {
        given: 'a close while the new process starts',
        hold: holdNewStart,
        leave: close,
        texts: oldAndUnusedNew,
        saved: null,
        closed: [OLD_ID],
      },
      {
        given: 'a close before the new turn starts',
        hold: holdNewTurn,
        leave: close,
        texts: oldAndWrittenNew,
        saved: null,
        closed: [OLD_ID],
      },
      {
        given: 'a detach while the old process ends',
        hold: holdOldEnd,
        leave: detach,
        texts: oldAlone,
        saved: recordOn(OLD_ID),
        closed: [],
      },
      {
        given: 'a detach while the new process starts',
        hold: holdNewStart,
        leave: detach,
        texts: oldAndUnusedNew,
        saved: recordOn(NEW_ID),
        closed: [],
      },
      {
        given: 'a stop of all rows before the old process ends',
        hold: holdOldProcess,
        leave: stop,
        texts: oldAlone,
        saved: restingOn(OLD_ID, ['work']),
        closed: [],
      },
      {
        given: 'a stop of all rows while the old process ends',
        hold: holdOldEnd,
        leave: stop,
        texts: oldAlone,
        saved: restingOn(OLD_ID, ['work']),
        closed: [],
      },
      {
        given: 'a stop of all rows while the new process starts',
        hold: holdNewStart,
        leave: stop,
        texts: oldAndUnusedNew,
        saved: restingOn(OLD_ID, ['work']),
        closed: [],
      },
    ])('$given', async ({ hold, leave, texts, saved, closed }) => {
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
      expect(
        test.emittedOf('sessionClosed').map((event) => event.hostSessionId),
      ).toEqual(closed);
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

  it.each<{
    given: string;
    arrange?: (test: Started) => void;
    act?: (test: Started) => void | Promise<void>;
    host: string;
    resume: boolean;
    controls: Record<string, string>;
  }>([
    {
      given: 'the carried start',
      host: NEW_ID,
      resume: false,
      controls: PASSED,
    },
    {
      given: 'the carried start, a pick made while the old process ends',
      arrange: (test) => test.harness.holdEnd(),
      act: (test) => {
        test.chat.setControl(ROW_ID, 'model', 'fake-small');
        test.harness.releaseEnd();
      },
      host: NEW_ID,
      resume: false,
      controls: { ...PASSED, model: 'fake-small' },
    },
    {
      given: 'the resume of an undo',
      arrange: (test) => test.failStarts(1),
      host: OLD_ID,
      resume: true,
      controls: PASSED,
    },
    {
      given: 'the next resume when the one of an undo failed',
      arrange: (test) => test.failStarts(2),
      act: (test) => test.chat.send(ROW_ID, LATER),
      host: OLD_ID,
      resume: true,
      controls: PASSED,
    },
    {
      given: 'a start after one that succeeded',
      act: async (test) => {
        endByItself(test.processes[1]);
        await test.chat.send(ROW_ID, LATER);
      },
      host: NEW_ID,
      resume: true,
      controls: PASSED,
    },
    {
      given: 'a clear after a failed undo',
      arrange: (test) => test.failStarts(2),
      act: (test) => test.chat.clear(ROW_ID),
      host: NEW_ID,
      resume: false,
      controls: PASSED,
    },
  ])(
    'swap_TypedValues_PassedWithoutTheReportedOnes: $given',
    async ({ arrange, act, host, resume, controls }) => {
      const test = await startedAndSent();
      reportTypedValues(test);
      arrange?.(test);

      await sendIntoASwap(test);
      await act?.(test);
      await flush();

      const last = test.processes.at(-1);
      expect(last?.sessionId).toBe(host);
      expect(last?.request).toMatchObject({ resume });
      expect(last?.request.controls).toEqual(controls);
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
    let beforeTokens: number | null = null;
    await sendIntoASwap(test, {
      build: () => {
        beforeTokens = 202_000;
        return Promise.resolve(START);
      },
      beforeTokens: () => beforeTokens,
    });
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
        beforeTokens: 202_000,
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

describe('recoveryOf', () => {
  const OLD_PROCESS = `${OLD_ID}-3-900`;
  const NEW_PROCESS = `${ROW_ID}-4-1000`;
  const UNRECORDED = `${ROW_ID}-5-1100`;
  const beforeTheNewId: SwapRecord = {
    from: OLD_ID,
    to: null,
    fromProcessId: OLD_PROCESS,
    toProcessId: null,
    message: WORK,
    mailIds: [],
    pins: { held: null, launch: null, due: false },
    path: START.path,
    line: { beforeTokens: 180_000, reason: 'large', startedAt: 1000 },
  };
  const withTheNewId: SwapRecord = {
    ...beforeTheNewId,
    to: NEW_ID,
    toProcessId: NEW_PROCESS,
  };

  const here = (id: string): HostedProcessInfo => ({
    id,
    startedAt: 900,
    running: true,
    current: true,
  });
  const elsewhere = (id: string): HostedProcessInfo => ({
    ...here(id),
    current: false,
  });
  const ended = (id: string): HostedProcessInfo => ({
    ...here(id),
    running: false,
  });

  interface AnswerRow {
    given: string;
    record: SwapRecord;
    hosted: HostedProcessInfo[] | null;
    kind: Recovery['kind'];
    end?: string[];
  }

  it.each<AnswerRow>([
    {
      given: 'no new id, no list',
      record: beforeTheNewId,
      hosted: null,
      kind: 'wait',
    },
    {
      given: 'no new id, the old process in an older host',
      record: beforeTheNewId,
      hosted: [elsewhere(OLD_PROCESS)],
      kind: 'wait',
    },
    {
      given: 'no new id, an unrecorded process in an older host',
      record: beforeTheNewId,
      hosted: [here(OLD_PROCESS), elsewhere(UNRECORDED)],
      kind: 'wait',
    },
    {
      given: 'no new id, the old process running',
      record: beforeTheNewId,
      hosted: [here(OLD_PROCESS)],
      kind: 'keepOld',
    },
    {
      given: 'no new id, the old and an unrecorded process running',
      record: beforeTheNewId,
      hosted: [here(OLD_PROCESS), here(UNRECORDED)],
      kind: 'keepOld',
      end: [UNRECORDED],
    },
    {
      given: 'no new id, every process ended',
      record: beforeTheNewId,
      hosted: [ended(OLD_PROCESS), { ...ended(UNRECORDED), current: false }],
      kind: 'backToOld',
    },
    {
      given: 'no new id, an unrecorded process running',
      record: beforeTheNewId,
      hosted: [here(UNRECORDED)],
      kind: 'backToOld',
      end: [UNRECORDED],
    },
    {
      given: 'no new id, a process of another row in each host',
      record: beforeTheNewId,
      hosted: [here('row-2-1-900'), elsewhere('row-3-1-900')],
      kind: 'backToOld',
    },
    {
      given: "no new id, processes that share only the start of the row's id",
      record: beforeTheNewId,
      hosted: [here(`${ROW_ID}2-1-900`), elsewhere(`${ROW_ID}3-1-900`)],
      kind: 'backToOld',
    },
    {
      given: 'a new id, no list',
      record: withTheNewId,
      hosted: null,
      kind: 'wait',
    },
    {
      given: 'a new id, the new process in an older host',
      record: withTheNewId,
      hosted: [elsewhere(NEW_PROCESS)],
      kind: 'wait',
    },
    {
      given: 'a new id, the old process in an older host',
      record: withTheNewId,
      hosted: [here(NEW_PROCESS), elsewhere(OLD_PROCESS)],
      kind: 'wait',
    },
    {
      given: 'a new id, the new process running',
      record: withTheNewId,
      hosted: [ended(OLD_PROCESS), here(NEW_PROCESS)],
      kind: 'attachNew',
    },
    {
      given: 'a new id, every process running',
      record: withTheNewId,
      hosted: [here(OLD_PROCESS), here(NEW_PROCESS), here(UNRECORDED)],
      kind: 'attachNew',
      end: [OLD_PROCESS, UNRECORDED],
    },
    {
      given: 'a new id, the new process ended',
      record: withTheNewId,
      hosted: [ended(NEW_PROCESS)],
      kind: 'readNew',
    },
    {
      given: 'a new id, only the old and an unrecorded process running',
      record: withTheNewId,
      hosted: [here(OLD_PROCESS), here(UNRECORDED)],
      kind: 'readNew',
      end: [OLD_PROCESS, UNRECORDED],
    },
  ])(
    'recoveryOf_RecordAndHost_Answer: $given',
    ({ record, hosted, kind, end = [] }) => {
      const recovery = recoveryOf(record, ROW_ID, hosted);

      const endedIds = recovery.kind === 'wait' ? [] : recovery.end;
      expect(recovery.kind).toBe(kind);
      expect(endedIds.toSorted()).toEqual(end.toSorted());
    },
  );
});

describe('recover', () => {
  type SwapProcess = 'old' | 'new';

  interface NextStart {
    running?: readonly SwapProcess[];
    isHostKnown?: boolean;
    replay?: (events: AgentProcessEvents) => void;
    transcript?: readonly ChatEntry[];
    arrange?: (app: Test) => void;
  }

  const TAKEN_AT = 4000;
  const NEXT_START_AT = 9000;
  const ACTS: ReadonlySet<string> = new Set([
    'attach',
    'end hosted',
    'hosted ended',
    'start',
    'gate',
    'write',
  ]);
  const WORK_AFTER_THE_RULES = `${RULES_NOTE}\n\nwork`;
  const TAKEN_WORK = markedEntry(ledByTheCarry('work'), TAKEN_AT);

  const nothingToRelease = () => undefined;
  const holdNewId: HoldAt = (test) => {
    test.holdNewIds();
    return nothingToRelease;
  };
  const holdNewTurn: HoldAt = (test) => {
    test.silence(NEW_ID);
    return nothingToRelease;
  };

  function sendWork(test: Test) {
    void test.chat.send(ROW_ID, WORK);
  }

  function sendMail(test: Test) {
    void test.chat.sendForReview(ROW_ID, MAIL);
  }

  function restartWithNoMessage(test: Test) {
    test.chat.addRestartGate(() => ({
      action: 'wait',
      run: async () => {
        await flush();
        await test.chat.swapConversation(ROW_ID, REQUEST);
        return { action: 'taken' };
      },
    }));
    void test.chat.restart(ROW_ID);
  }

  async function quit(test: Test, release: () => void = nothingToRelease) {
    void test.chat.detachAll();
    release();
    await flush();
  }

  async function quitInASwap(
    holdAt: HoldAt,
    begin: (test: Test) => void = sendWork,
  ) {
    const test = await startedAndSent();
    test.changeTheRules();
    const release = holdAt(test);
    addSwappingGate(test);
    begin(test);
    await flush(400);
    await quit(test, release);
    return test;
  }

  const settled = () => flush(1000);

  const processIdOf = (first: Test, which: SwapProcess) =>
    first.processes[which === 'old' ? 0 : 1].request.processId;

  async function startAgain(
    first: Test,
    {
      running = [],
      isHostKnown = true,
      replay = () => undefined,
      transcript,
      arrange,
    }: NextStart,
  ) {
    const app = openApp(first.disk);
    app.setNow(NEXT_START_AT);
    app.chat.addInstructions(RULE_NOW);
    app.chat.addSendGate(() => {
      app.steps.push('gate');
      return null;
    });
    app.harness.setHistory(OLD_ID, [markedEntry('earlier', 500)]);
    if (transcript !== undefined) {
      app.harness.setHistory(NEW_ID, transcript);
    }
    for (const which of running) {
      const id = processIdOf(first, which);
      app.sessionHost.addRunning({
        id,
        startedAt: 1000,
        current: true,
        log: [],
      });
      app.harness.scriptAttach(id, { outcome: 'process', turns: 1, replay });
    }
    arrange?.(app);
    await app.loadCarried();
    const saved = app.saved.landed.at(-1);
    if (saved === undefined) {
      throw new Error('the earlier run saved nothing');
    }
    const hosted = isHostKnown ? await app.sessionHost.list() : null;
    app.chat.restore(saved, hosted);
    await settled();
    return app;
  }

  const textsAcross = (apps: readonly Test[], hostId: string) =>
    apps.flatMap((app) => textsTo(app, hostId));

  const actsOf = (app: Test) => app.steps.filter((step) => ACTS.has(step));

  const runningHosts = (app: Test) =>
    app.processes
      .filter((process) => !process.ended && !process.detached)
      .map(({ sessionId }) => sessionId);

  const linesOf = (app: Test) =>
    app.row().entries.filter((entry) => entry.kind === 'restart');

  interface Standing {
    oldTexts: string[];
    newTexts: string[];
    running: string[];
    host: string;
    heldPins: string[];
    carriedAt: number[];
    lines: { durationMs: number; afterTokens: number | null }[];
  }

  interface QuitRow {
    given: string;
    holdAt: HoldAt;
    next: NextStart;
    acts: string[];
    ended: SwapProcess[];
    standing: Standing;
  }

  const onTheOld: Standing = {
    oldTexts: ['earlier', WORK_AFTER_THE_RULES],
    newTexts: [],
    running: [OLD_ID],
    host: OLD_ID,
    heldPins: [RULE_NOW],
    carriedAt: [],
    lines: [],
  };
  const onTheNew: Standing = {
    oldTexts: ['earlier'],
    newTexts: [ledByTheCarry('work')],
    running: [],
    host: NEW_ID,
    heldPins: [RULE_NOW],
    carriedAt: [TAKEN_AT],
    lines: [{ durationMs: 3000, afterTokens: null }],
  };

  it.each<QuitRow>([
    {
      given: 'after 3, the old process running',
      holdAt: holdOldProcess,
      next: { running: ['old'] },
      acts: ['attach', 'gate', 'write'],
      ended: [],
      standing: {
        ...onTheOld,
        oldTexts: ['earlier', 'work'],
        heldPins: [RULE_BEFORE],
      },
    },
    {
      given: 'after 3, the old process gone',
      holdAt: holdOldProcess,
      next: {},
      acts: ['start', 'gate', 'write'],
      ended: [],
      standing: onTheOld,
    },
    {
      given: 'after 4',
      holdAt: holdOldEnd,
      next: {},
      acts: ['start', 'gate', 'write'],
      ended: [],
      standing: onTheOld,
    },
    {
      given: 'in 5, with an unrecorded process',
      holdAt: holdNewId,
      next: { running: ['new'] },
      acts: ['end hosted', 'hosted ended', 'start', 'gate', 'write'],
      ended: ['new'],
      standing: onTheOld,
    },
    {
      given: 'after 5',
      holdAt: holdNewStart,
      next: { running: ['new'] },
      acts: ['attach', 'end hosted', 'hosted ended', 'start', 'gate', 'write'],
      ended: ['new'],
      standing: onTheOld,
    },
    {
      given: 'after 6, the new process running',
      holdAt: holdNewTurn,
      next: {
        running: ['new'],
        transcript: [TAKEN_WORK],
        replay(events) {
          events.entry(TAKEN_WORK);
          events.agentEvent({ type: 'turnStarted', at: TAKEN_AT });
          events.activity('working');
          events.agentEvent(fakeUsageEvent(2, 4500));
        },
      },
      acts: ['attach'],
      ended: [],
      standing: {
        ...onTheNew,
        running: [NEW_ID],
        lines: [{ durationMs: 3000, afterTokens: 84_000 }],
      },
    },
    {
      given: 'after 6, the new process ended with the marker',
      holdAt: holdNewTurn,
      next: { transcript: [TAKEN_WORK] },
      acts: [],
      ended: [],
      standing: onTheNew,
    },
    {
      given: 'after 6, the new process ended without the marker',
      holdAt: holdNewTurn,
      next: { transcript: [markedEntry('work', TAKEN_AT)] },
      acts: ['start', 'gate', 'write'],
      ended: [],
      standing: { ...onTheOld, newTexts: [ledByTheCarry('work')] },
    },
  ])(
    'recover_QuitAt_DeliversOnce: $given',
    async ({ holdAt, next, acts, ended, standing }) => {
      const first = await quitInASwap(holdAt);

      const app = await startAgain(first, next);

      const saved = app.saved.landed.at(-1)?.sessions[0];
      expect(actsOf(app)).toEqual(acts);
      expect(app.endedHosted).toEqual(
        ended.map((which) => processIdOf(first, which)),
      );
      expect({
        oldTexts: textsAcross([first, app], OLD_ID),
        newTexts: textsAcross([first, app], NEW_ID),
        running: runningHosts(app),
        host: saved?.hostSessionId,
        heldPins: saved?.pins.held,
        carriedAt: app.emittedOf('conversationCarried').map(({ at }) => at),
        lines: linesOf(app).map(({ durationMs, afterTokens }) => ({
          durationMs,
          afterTokens,
        })),
      }).toEqual(standing);
      expect(savedRow(app)).toEqual(restingOn(standing.host));
      expect(app.row().compaction).toBeNull();
    },
  );

  it.each<{
    given: string;
    queuesFirst: boolean;
    send(app: Test): Promise<void> | void;
  }>([
    {
      given: 'send',
      queuesFirst: false,
      send: (app) => app.chat.send(ROW_ID, LATER),
    },
    {
      given: 'sendAllNow',
      queuesFirst: false,
      send: (app) => app.chat.sendAllNow(ROW_ID, LATER),
    },
    {
      given: 'sendNow',
      queuesFirst: true,
      send: (app) => app.chat.sendNow(ROW_ID, app.row().queued[0].id),
    },
  ])('recover_SendPastTheAttachLimit_AttachesAgain: $given', async (row) => {
    const first = await quitInASwap(holdOldProcess);
    const oldProcess = processIdOf(first, 'old');
    const reject = (app: Test) =>
      app.harness.scriptAttach(oldProcess, {
        outcome: 'reject',
        message: 'no',
      });
    const app = await startAgain(first, {
      running: ['old'],
      arrange: reject,
    });
    if (row.queuesFirst) {
      await app.chat.send(ROW_ID, LATER);
    }
    for (let check = 0; check < UNHELD_ATTACH_LIMIT + 2; check++) {
      reject(app);
      app.timers.runAfter(check === 0 ? HOST_LIST_RETRY_MS : UNHELD_CHECK_MS);
      await settled();
    }
    const attaches = () => app.steps.filter((step) => step === 'attach').length;
    const attachesBeforeTheSend = attaches();

    app.harness.scriptAttach(oldProcess, {
      outcome: 'process',
      turns: 1,
      replay: () => undefined,
    });
    await row.send(app);
    await settled();

    expect(attachesBeforeTheSend).toBe(UNHELD_ATTACH_LIMIT);
    expect(attaches()).toBe(UNHELD_ATTACH_LIMIT + 1);
    expect(textsTo(app, OLD_ID)).toEqual(['work', 'later']);
  });

  it('recover_TypedValues_PassedToTheResume', async () => {
    const first = await quitInASwap(holdOldEnd, (test) => {
      reportTypedValues(test);
      sendWork(test);
    });

    const app = await startAgain(first, {});

    expect(app.processes.map(({ request }) => request)).toMatchObject([
      { sessionId: OLD_ID, resume: true },
    ]);
    expect(app.processes[0].request.controls).toEqual(PASSED);
  });

  it('recover_PinsMovedBeforeTheSetBack_NotesTheOldConversation', async () => {
    const first = await quitInASwap(holdOldProcess);
    let movePins = () => undefined as void;

    const app = await startAgain(first, {
      running: ['old'],
      arrange(next) {
        movePins = () => next.chat.pinsMoved(ROW_ID);
      },
      replay: () => movePins(),
    });

    expect(actsOf(app)).toEqual(['attach', 'gate', 'write']);
    expect(textsAcross([first, app], OLD_ID)).toEqual([
      'earlier',
      WORK_AFTER_THE_RULES,
    ]);
  });

  it.each<{ given: string; next: NextStart }>([
    {
      given: 'the new process running',
      next: {
        running: ['new'],
        transcript: [TAKEN_WORK],
        replay: (events) => events.entry(TAKEN_WORK),
      },
    },
    {
      given: 'the new process ended',
      next: { transcript: [TAKEN_WORK] },
    },
  ])('recover_QuitAfterTheEvent_OneLine: $given', async ({ next }) => {
    const first = await startedAndSent();
    first.saved.holdWhen(
      (row) => row.hostSessionId === NEW_ID && !carriesARecord(row),
    );
    await sendIntoASwap(first);
    await quit(first);
    const savedAtTheQuit = savedRow(first);
    const linesAtTheQuit = linesOf(first);

    const app = await startAgain(first, next);

    expect(savedAtTheQuit?.carries).toBe('work');
    expect(first.emittedOf('conversationCarried')).toHaveLength(1);
    expect(app.emittedOf('conversationCarried')).toMatchObject([
      { fromHostSessionId: OLD_ID, toHostSessionId: NEW_ID },
    ]);
    expect(linesAtTheQuit).toHaveLength(1);
    expect(linesOf(app)).toEqual(linesAtTheQuit);
    expect(textsAcross([first, app], OLD_ID)).toEqual(['earlier']);
    expect(textsAcross([first, app], NEW_ID)).toEqual([ledByTheCarry('work')]);
    expect(savedRow(app)).toEqual(restingOn(NEW_ID));
  });

  it('recover_FirstMessageInTheTranscriptOnly_Finishes', async () => {
    const first = await quitInASwap(holdNewTurn);

    const app = await startAgain(first, {
      running: ['new'],
      transcript: [],
      arrange: (next) =>
        next.atHostedEnd(() => next.harness.setHistory(NEW_ID, [TAKEN_WORK])),
    });

    expect(actsOf(app)).toEqual(['attach', 'end hosted', 'hosted ended']);
    expect(app.endedHosted).toEqual([processIdOf(first, 'new')]);
    expect(app.emittedOf('conversationCarried')).toMatchObject([
      { fromHostSessionId: OLD_ID, toHostSessionId: NEW_ID, at: TAKEN_AT },
    ]);
    expect(linesOf(app)).toHaveLength(1);
    expect(runningHosts(app)).toEqual([]);
    expect(app.row().running).toBe(false);
    expect(savedRow(app)).toEqual(restingOn(NEW_ID));
  });

  describe('recover_MailInTheRecord_NotDoubled', () => {
    const NEWER = mailOf(4, 'read the log');
    const MIXED: OutgoingMessage = {
      text: `${MAIL.text}\n\n${NEWER.text}`,
      images: [],
      mail: [...(MAIL.mail ?? []), ...(NEWER.mail ?? [])],
    };
    const takenIn: NextStart = {
      running: ['new'],
      transcript: [],
      replay: (events) =>
        events.entry(markedEntry(ledByTheCarry(MAIL.text), TAKEN_AT)),
    };
    const takenOnce = {
      oldTexts: ['earlier'],
      newTexts: [ledByTheCarry(MAIL.text)],
    };
    const writtenToTheOld = {
      oldTexts: ['earlier', `${RULES_NOTE}\n\n${MAIL.text}`],
      newTexts: [ledByTheCarry(MAIL.text)],
    };

    interface MailRow {
      given: string;
      next: NextStart;
      isGivenInTheWait: boolean;
      gives: OutgoingMessage[];
      turns: (number | null)[];
      toldTaken: number[][];
      texts: { oldTexts: string[]; newTexts: string[] };
    }

    it.each<MailRow>([
      {
        given: 'the mailbox before the finish',
        next: takenIn,
        isGivenInTheWait: true,
        gives: [MAIL],
        turns: [null],
        toldTaken: [[3]],
        texts: takenOnce,
      },
      {
        given: 'the mailbox after the finish',
        next: takenIn,
        isGivenInTheWait: false,
        gives: [MAIL],
        turns: [null],
        toldTaken: [[3], [3]],
        texts: takenOnce,
      },
      {
        given: 'a batch of taken and new mail, then the new mail',
        next: takenIn,
        isGivenInTheWait: false,
        gives: [MIXED, NEWER],
        turns: [null, 1],
        toldTaken: [[3], [3]],
        texts: {
          ...takenOnce,
          newTexts: [...takenOnce.newTexts, NEWER.text],
        },
      },
      {
        given: 'the mailbox before the row is set back',
        next: {},
        isGivenInTheWait: true,
        gives: [MAIL],
        turns: [1],
        toldTaken: [],
        texts: writtenToTheOld,
      },
      {
        given: 'the mailbox after the row is set back',
        next: {},
        isGivenInTheWait: false,
        gives: [MAIL],
        turns: [1],
        toldTaken: [],
        texts: writtenToTheOld,
      },
    ])(
      '$given',
      async ({ next, isGivenInTheWait, gives, turns, toldTaken, texts }) => {
        const first = await quitInASwap(holdNewTurn, sendMail);
        const app = await startAgain(first, { ...next, isHostKnown: false });
        const connect = async () => {
          app.sessionHost.connectAgain();
          await settled();
        };

        if (!isGivenInTheWait) {
          await connect();
        }
        const given: Promise<number | null>[] = [];
        for (const message of gives) {
          given.push(app.chat.sendForReview(ROW_ID, message));
          await settled();
        }
        if (isGivenInTheWait) {
          await connect();
        }

        expect(await Promise.all(given)).toEqual(turns);
        const toldIds = app.emittedOf('mailTakenInLate').map(({ ids }) => ids);
        expect(toldIds).toEqual(toldTaken);
        expect({
          oldTexts: textsAcross([first, app], OLD_ID),
          newTexts: textsAcross([first, app], NEW_ID),
        }).toEqual(texts);
        expect(app.row().queued).toEqual([]);
        expect(app.row().returned).toEqual([]);
      },
    );
  });

  it.each<{
    given: string;
    holdAt: HoldAt;
    running: SwapProcess[];
    acts: string[];
    runningAfter: string[];
  }>([
    {
      given: 'the old process running',
      holdAt: holdOldProcess,
      running: ['old'],
      acts: ['attach'],
      runningAfter: [OLD_ID],
    },
    {
      given: 'no process running',
      holdAt: holdOldEnd,
      running: [],
      acts: [],
      runningAfter: [],
    },
  ])(
    'recover_NoMessage_Rests: $given',
    async ({ holdAt, running, acts, runningAfter }) => {
      const first = await quitInASwap(holdAt, restartWithNoMessage);
      const recorded = first.saved.landed.at(-1)?.sessions[0].swap;

      const app = await startAgain(first, { running });

      expect(recorded).toMatchObject({ message: null, mailIds: [] });
      expect(actsOf(app)).toEqual(acts);
      expect(runningHosts(app)).toEqual(runningAfter);
      expect(app.row()).toMatchObject({
        running: runningAfter.length > 0,
        activity: 'idle',
        compaction: null,
      });
      expect(savedRow(app)).toEqual(restingOn(OLD_ID));
    },
  );

  it.each<{
    given: string;
    second: NextStart;
    third: NextStart;
    later: string;
  }>([
    {
      given: 'while the unused process does not end',
      second: {
        running: ['new'],
        arrange: (app) =>
          app.atHostedEnd(() => {
            throw new Error('it may still run');
          }),
      },
      third: { running: ['new'] },
      later: 'later',
    },
    {
      given: 'before the row set back is saved',
      second: {
        running: ['new'],
        arrange: (app) => app.saved.refuseWhen((row) => !carriesARecord(row)),
      },
      third: {},
      later: 'later',
    },
    {
      given: 'after the row set back is saved, before its message is written',
      second: {
        running: ['new'],
        arrange: (app) => void app.holdRefreshes(),
      },
      third: {},
      later: `${RULES_NOTE}\n\nlater`,
    },
  ])('recover_QuitAgain_SameEnd: $given', async ({ second, third, later }) => {
    const first = await quitInASwap(holdNewStart);
    const stopped = await startAgain(first, second);
    const textsBeforeTheQuit = stopped.processes.flatMap(sendTexts);
    await quit(stopped);

    const app = await startAgain(first, third);
    await app.chat.send(ROW_ID, LATER);
    await settled();

    const apps = [first, stopped, app];
    expect(textsBeforeTheQuit).toEqual([]);
    expect(textsAcross(apps, OLD_ID)).toEqual([
      'earlier',
      WORK_AFTER_THE_RULES,
      later,
    ]);
    expect(textsAcross(apps, NEW_ID)).toEqual([]);
    expect(runningHosts(app)).toEqual([OLD_ID]);
    expect(app.row().returned).toEqual([]);
    expect(savedRow(app)).toEqual(restingOn(OLD_ID));
    const carriedEvents = apps.flatMap((each) =>
      each.emittedOf('conversationCarried'),
    );
    expect(carriedEvents).toEqual([]);
  });

  it.each<{
    given: string;
    holdAt: HoldAt;
    running: SwapProcess[];
    actsWhileRefused: string[];
    actsAtTheEnd: string[];
    text: string;
  }>([
    {
      given: 'the old process running',
      holdAt: holdOldProcess,
      running: ['old'],
      actsWhileRefused: ['attach'],
      actsAtTheEnd: ['attach', 'gate', 'write'],
      text: 'work',
    },
    {
      given: 'no process running',
      holdAt: holdNewTurn,
      running: [],
      actsWhileRefused: [],
      actsAtTheEnd: ['start', 'gate', 'write'],
      text: WORK_AFTER_THE_RULES,
    },
  ])(
    'recover_SaveFails_WritesNothing: $given',
    async ({ holdAt, running, actsWhileRefused, actsAtTheEnd, text }) => {
      const first = await quitInASwap(holdAt);
      const app = await startAgain(first, {
        running,
        arrange: (next) => next.saved.refuseWhen((row) => !carriesARecord(row)),
      });
      const actsBeforeTheSave = actsOf(app);
      const savedBeforeTheSave = savedRow(app);

      app.saved.refuseWhen(() => false);
      app.sessionHost.connectAgain();
      await settled();

      expect(actsBeforeTheSave).toEqual(actsWhileRefused);
      expect(savedBeforeTheSave?.carries).toBe('work');
      expect(actsOf(app)).toEqual(actsAtTheEnd);
      expect(textsAcross([first, app], OLD_ID)).toEqual(['earlier', text]);
      expect(savedRow(app)).toEqual(restingOn(OLD_ID));
    },
  );
});
