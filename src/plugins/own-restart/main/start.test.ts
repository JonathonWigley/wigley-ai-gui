import { describe, expect, it, vi } from 'vitest';
import {
  type AgentEvent,
  type AgentHarness,
  MAIN_AGENT_ID,
  type RestartPlan,
} from '../../../contracts/agent';
import type { MainServices } from '../../../contracts/plugin';
import type { ProcessResult } from '../../../contracts/processes';
import { harnessRegistryOf } from '../../../shared/agent-harness-registry.test-support';
import {
  createFakeAgentHarness,
  FAKE_HARNESS_ID,
  FAKE_MICROTASK_TIMERS,
  type FakeAgentHarness,
} from '../../../shared/fake-agent-harness';
import { createMemoryFiles } from '../../../shared/memory-files';
import {
  deferred,
  fakeDependency,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { autoCompactMinTokensSlot } from '../../auto-compact/contract';
import { boardMainKey, type BoardRow } from '../../board/contract';
import {
  type ChatMainEvents,
  type ChatMainExports,
  chatMainKey,
  chatQueuedSlot,
  type ChatSessionInfo,
  chatSessionSlot,
  type RestartFacts,
  type RestartGate,
  type SendGate,
  type SendGateInput,
  type SwapOutcome,
} from '../../chat/contract';
import { formsMainKey, type RowForm } from '../../forms/contract';
import {
  managersDomainsSlot,
  managersEveryRowSlot,
  managersInitiativesSlot,
  type ManagersState,
} from '../../managers/contract';
import { initiativeOf } from '../../managers/contract.test-support';
import { sessionsMainKey } from '../../sessions/contract';
import {
  type DeclaredWorkflow,
  type SessionFlow,
  workflowDeclaredSlot,
  workflowFlowsSlot,
} from '../../workflow/contract';
import type { DecideFacts, LiveFacts, Verdict } from './carry-over';
import type { NoteState } from './note-state';
import { ownRestartMainPart } from './start';

type Swap = Parameters<ChatMainExports['swapConversation']>[1];
type SendGateOptions = Parameters<ChatMainExports['addSendGate']>[1];
type ChatEmit = {
  [Name in keyof ChatMainEvents & string]: {
    event: Name;
    data: ChatMainEvents[Name];
  };
}[keyof ChatMainEvents & string];

const ROW = 'row-1';
const NOTE_FILE = '/data/own-restart/note-state.json';
const START_TOKENS_FILE = '/data/own-restart/start-tokens.json';

const FACTS: RestartFacts = {
  hostSessionId: 'h1',
  harness: FAKE_HARNESS_ID,
  profileDir: '/profile',
  projectDir: '/repo',
  role: null,
  model: 'fake-model',
  isUnattended: true,
  hosts: ['h0', 'h1'],
  approvals: [
    { roundId: 'f0', action: 'push main', text: 'Approved: push main' },
  ],
  busy: { turn: false, subagents: 2, background: 3, pendingPrompt: true },
};

const PLAN: RestartPlan = {
  tier: 'strong',
  sizes: {
    weakest: 100_000,
    weak: 150_000,
    strong: 200_000,
    strongest: 210_000,
    unplaced: 160_000,
  },
};

const FORMS: readonly RowForm[] = [
  { roundId: 'f1', heading: 'Scope', state: 'open', questions: ['Which?'] },
  { roundId: 'f2', heading: 'Look', state: 'held', questions: ['A', 'B'] },
  { roundId: 'f3', heading: 'Name', state: 'finished', questions: [] },
];

const MANAGERS: ManagersState = {
  managers: { [ROW]: { answersForms: true } },
  workers: { 'row-2': ROW },
  ended: {},
};

const AS_WORKER: ManagersState = {
  managers: { 'row-9': { answersForms: false } },
  workers: { [ROW]: 'row-9' },
  ended: {},
};

const AS_NEITHER: ManagersState = {
  managers: { 'row-9': { answersForms: false } },
  workers: {},
  ended: {},
};

const INITIATIVE = initiativeOf({
  id: 'factory/I1',
  text: 'Restart long sessions',
  state: 'in progress',
  rows: [ROW],
});

const BOARD: readonly BoardRow[] = [
  boardRowOf(ROW, {
    claims: [
      {
        id: 'c1',
        project: 'repo',
        holder: { rowId: ROW, agentId: null },
        target: { path: 'src/**' },
        reason: 'the client',
        expiresAt: 99_000,
      },
    ],
  }),
  boardRowOf('row-2'),
];

const READY_NOTE: NoteState = {
  hostSessionId: 'h1',
  isReady: true,
  reason: 'large',
  failures: 0,
};

const TITLES = { user: null, agent: null, firstMessage: null };

const IDLE_INFO: ChatSessionInfo = {
  sessionId: ROW,
  projectDir: '/repo',
  harness: FAKE_HARNESS_ID,
  profile: 'work',
  activity: 'idle',
  background: 0,
  activeTime: { totalMs: 0, since: null },
  running: true,
  pid: null,
  compaction: null,
  repo: 'repo',
  branch: 'main',
  worktrees: [],
  headless: false,
  userStopped: false,
  endedTurn: false,
  blocked: null,
  chatOnly: false,
  replaying: false,
};

const PROCESS_STARTED: ChatEmit = {
  event: 'processStarted',
  data: { sessionId: ROW },
};

const PROCESS_ATTACHED: ChatEmit = {
  event: 'processAttached',
  data: { sessionId: ROW },
};

const CARRIED: ChatEmit = {
  event: 'conversationCarried',
  data: {
    sessionId: ROW,
    fromHostSessionId: 'h1',
    toHostSessionId: 'h2',
    projectDir: '/repo',
    profile: 'work',
    titles: TITLES,
    sent: true,
    at: 6_000,
  },
};

const CLEARED: ChatEmit = {
  event: 'sessionCleared',
  data: {
    sessionId: ROW,
    oldHostSessionId: 'h1',
    newHostSessionId: 'h2',
    projectDir: '/repo',
    profile: 'work',
    titles: TITLES,
    sent: true,
  },
};

const CLOSED: ChatEmit = {
  event: 'sessionClosed',
  data: {
    sessionId: ROW,
    hostSessionId: 'h1',
    projectDir: '/repo',
    profile: 'work',
    titles: TITLES,
    sent: true,
    headless: false,
    reason: 'user',
  },
};

function boardRowOf(rowId: string, changes: Partial<BoardRow> = {}): BoardRow {
  return {
    rowId,
    title: `Title of ${rowId}`,
    project: 'repo',
    harness: FAKE_HARNESS_ID,
    state: 'working',
    step: null,
    folder: '/repo',
    branch: 'main',
    clone: null,
    uncommitted: [],
    uncommittedMore: 0,
    unpushedPaths: null,
    unpushedMore: 0,
    claims: [],
    manager: null,
    ...changes,
  };
}

function flowOf(
  sessionId: string,
  changes: Partial<SessionFlow> = {},
): SessionFlow {
  return {
    sessionId,
    projectDir: '/repo',
    workflow: 'sample',
    movedUpFrom: null,
    stage: 'plan',
    checklist: null,
    taskLedger: null,
    runStart: null,
    checklistReported: false,
    claimedSkills: [],
    reloadsDue: [],
    plan: null,
    counters: {},
    enteredFrom: null,
    countdownEndsAt: null,
    unclaimedWork: false,
    turnRunning: false,
    turnStartedAt: null,
    runningSubagents: [],
    turnCut: false,
    base: null,
    review: null,
    reviewSendBacks: {},
    stepReportedInTurn: false,
    turnFacts: [],
    ...changes,
  };
}

function noneVerdict(checkAt: number | null): ProcessResult {
  const verdict: Verdict = { action: 'none', reason: 'small', checkAt };
  return {
    code: 0,
    stdout: JSON.stringify({ version: 1, ...verdict }),
    stderr: '',
    timedOut: false,
  };
}

function agentEvent(
  hostSessionId: string,
  event: AgentEvent,
  replayed = false,
): ChatEmit {
  return {
    event: 'agentEvent',
    data: {
      sessionId: ROW,
      profileDir: '/profile',
      hostSessionId,
      replayed,
      event,
    },
  };
}

function usage(
  hostSessionId: string,
  contextTokens: number,
  agentId = MAIN_AGENT_ID,
): ChatEmit {
  return agentEvent(hostSessionId, {
    type: 'usage',
    agentId,
    at: 4_000,
    contextTokens,
    contextWindow: 1_000_000,
    autocompact: { configured: null, reported: null },
    cacheExpiresAt: 9_000,
    cacheLifetimeSeconds: 3_600,
    spendUsd: null,
  });
}

const COMPACTION_STARTED = agentEvent('h1', {
  type: 'compactionStarted',
  at: 4_500,
  trigger: 'app',
});

function compactionEnded(
  outcome: 'done' | 'failed',
  replayed = false,
): ChatEmit {
  return agentEvent(
    'h1',
    {
      type: 'compactionEnded',
      at: 5_000,
      trigger: 'app',
      outcome,
      beforeTokens: null,
      durationMs: null,
    },
    replayed,
  );
}

function contextReset(isNewConversation: boolean): ChatEmit {
  return { event: 'contextReset', data: { sessionId: ROW, isNewConversation } };
}

function turnFinished(how: 'idle' | 'rested'): ChatEmit {
  return {
    event: 'turnFinished',
    data: {
      sessionId: ROW,
      how,
      turn: 1,
      stopped: false,
      compactionOnly: false,
      mailOnly: false,
      mailTurnReply: null,
      mailIds: [],
    },
  };
}

function plannedHarness(): FakeAgentHarness {
  const fake = createFakeAgentHarness(
    { now: () => 1_000 },
    createMemoryFiles(),
    FAKE_MICROTASK_TIMERS,
  );
  fake.setRestartPlan(PLAN);
  return fake;
}

function startPart({
  workers = true,
  managers = true,
  links = AS_WORKER,
  agentHarness = plannedHarness(),
  selfTest = null,
  drive = false,
}: {
  workers?: boolean;
  managers?: boolean;
  links?: ManagersState;
  agentHarness?: AgentHarness;
  selfTest?: MainServices['selfTest'];
  drive?: boolean;
} = {}) {
  const sendGates: { gate: SendGate; options: SendGateOptions }[] = [];
  const restartGates: RestartGate[] = [];
  const compacted: string[] = [];
  const swaps: { rowId: string; swap: Swap }[] = [];
  const chat: {
    facts: RestartFacts | null;
    swapOutcome: SwapOutcome | Promise<SwapOutcome>;
  } = { facts: FACTS, swapOutcome: 'swapped' };
  const harness = startMainPart(ownRestartMainPart, {
    settings: { workers, managers },
    drive,
    services: {
      agentHarnesses: harnessRegistryOf([agentHarness]),
      selfTest,
    },
    dependencies: [
      fakeDependency(chatMainKey, (consumer) => ({
        addSendGate(gate: SendGate, options?: SendGateOptions) {
          const added = { gate, options };
          sendGates.push(added);
          return consumer.track({
            dispose() {
              sendGates.splice(sendGates.indexOf(added), 1);
            },
          });
        },
        addRestartGate(gate: RestartGate) {
          restartGates.push(gate);
          return consumer.track({
            dispose() {
              restartGates.splice(restartGates.indexOf(gate), 1);
            },
          });
        },
        restartFacts: (rowId: string) => (rowId === ROW ? chat.facts : null),
        writeNote: async () => 'busy' as const,
        async swapConversation(rowId: string, swap: Swap) {
          swaps.push({ rowId, swap });
          await swap.build();
          return chat.swapOutcome;
        },
        compact(rowId: string) {
          compacted.push(rowId);
          return true;
        },
      })),
      fakeDependency(formsMainKey, () => ({
        formsOf: async (rowId: string) => (rowId === ROW ? FORMS : []),
      })),
      fakeDependency(boardMainKey, () => ({ rows: () => BOARD })),
      fakeDependency(sessionsMainKey, () => ({})),
    ],
  });
  harness.processes.script('carry-over', ['decide'], noneVerdict(null));
  const linkSlot = harness.state.publish(managersEveryRowSlot);
  linkSlot.set(links);
  harness.advance(0);
  return { harness, chat, sendGates, restartGates, swaps, compacted, linkSlot };
}

type Part = ReturnType<typeof startPart>;

function emit({ harness }: Part, { event, data }: ChatEmit) {
  harness.emit(`chat.${event}`, data);
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function restOnce(part: Part): Promise<void> {
  emit(part, turnFinished('idle'));
  part.harness.advance(0);
  await flush();
}

const NOTE_VERDICT = {
  code: 0,
  stdout: JSON.stringify({
    version: 1,
    action: 'note',
    reason: 'large',
    checkAt: null,
  }),
  stderr: '',
  timedOut: false,
};

function sendOf({ chat }: Part): SendGateInput {
  return {
    sessionId: ROW,
    hostSessionId: chat.facts?.hostSessionId ?? FACTS.hostSessionId,
    text: 'hello',
    now: 1_000,
  };
}

function gateActions(part: Part) {
  const send = sendOf(part);
  const restart = { rowId: ROW, hostSessionId: send.hostSessionId };
  return {
    send: part.sendGates[0].gate(send)?.action ?? null,
    restart: part.restartGates[0](restart)?.action ?? null,
  };
}

function runSendGate(part: Part) {
  const verdict = part.sendGates[0].gate(sendOf(part));
  if (verdict === null || verdict.action !== 'wait') {
    throw new Error('the send gate did not wait');
  }
  return verdict.run();
}

function decideAsks({ harness }: Part): DecideFacts[] {
  return harness.processes.runs
    .filter(({ args }) => args[0] === 'decide')
    .map(({ input }) => JSON.parse(input ?? '') as DecideFacts);
}

async function factsOfASend(part: Part): Promise<DecideFacts> {
  await runSendGate(part);
  const facts = decideAsks(part).at(-1);
  if (facts === undefined) {
    throw new Error('no decide was asked');
  }
  return facts;
}

async function restartWithNote({ harness }: Part, note: NoteState) {
  await harness.files.write(NOTE_FILE, JSON.stringify({ [ROW]: note }));
  await harness.restart();
}

async function savedNotes({ harness }: Part): Promise<unknown> {
  return JSON.parse(await harness.files.read(NOTE_FILE));
}

describe('ownRestartMainPart', () => {
  it('start_GatesAndListeners_AddedBeforeAnyAwait', async () => {
    const part = startPart();
    const { registrations } = part.harness.counts();
    const gateOptions = part.sendGates.map(({ options }) => options);
    const restartGateCount = part.restartGates.length;
    emit(part, usage('h2', 24_000));
    emit(part, CARRIED);

    await flush();

    expect(gateOptions).toEqual([{ first: true }]);
    expect(restartGateCount).toBe(1);
    expect(part.harness.counts().registrations).toBe(registrations);
    part.chat.facts = { ...FACTS, hostSessionId: 'h2' };
    expect(await factsOfASend(part)).toMatchObject({
      contextTokens: 24_000,
      startTokens: 24_000,
    });
  });

  it.each<{
    mode: string;
    options: Parameters<typeof startPart>[0];
    command: string;
    isWritten: boolean;
  }>([
    { mode: 'live', options: {}, command: 'carry-over', isWritten: false },
    {
      mode: 'self-test',
      options: { selfTest: { run: () => undefined } },
      command: 'python3',
      isWritten: true,
    },
    {
      mode: 'drive',
      options: { drive: true },
      command: 'python3',
      isWritten: true,
    },
  ])(
    'start_RunMode_WrapsTheStandIn: $mode',
    async ({ options, command, isWritten }) => {
      const part = startPart(options);
      const { files, processes } = part.harness;
      const script = '/home/dev/own-restart-fixture/carry-over';
      processes.script('python3', [script, 'decide'], noneVerdict(null));

      await runSendGate(part);

      expect(processes.runs.map((run) => run.command)).toEqual([command]);
      expect((await files.stat(script)) !== null).toBe(isWritten);
    },
  );

  it('start_SavedNote_FirstMessageWaitsForTheFile', async () => {
    const part = startPart();
    const { files } = part.harness;
    await files.write(NOTE_FILE, JSON.stringify({ [ROW]: READY_NOTE }));
    const release = deferred<void>();
    const read = files.read.bind(files);
    vi.spyOn(files, 'read').mockImplementation(async (path) => {
      if (path === NOTE_FILE) {
        await release.promise;
      }
      return read(path);
    });
    await part.harness.restart();

    const answer = runSendGate(part);
    await flush();
    const swapsBeforeTheFile = part.swaps.length;
    release.resolve();

    expect(await answer).toEqual({ action: 'taken' });
    expect(swapsBeforeTheFile).toBe(0);
    expect(part.swaps).toHaveLength(1);
    expect(part.swaps[0]).toMatchObject({
      rowId: ROW,
      swap: { reason: READY_NOTE.reason },
    });
    expect(decideAsks(part)).toEqual([]);
  });

  it('gather_DecideFacts_FromItsSources', async () => {
    const part = startPart({ links: MANAGERS });
    const { state, files } = part.harness;
    await files.write(
      START_TOKENS_FILE,
      JSON.stringify({ [ROW]: { hostSessionId: 'h1', tokens: 24_000 } }),
    );
    await restartWithNote(part, {
      ...READY_NOTE,
      isReady: false,
      failures: 2,
    });
    state.publish(autoCompactMinTokensSlot).set(140_000);
    const flows = state.publish(workflowFlowsSlot);
    flows.set(ROW, flowOf(ROW));
    part.harness.advance(5_000);
    emit(part, usage('h1', 202_000));

    emit(part, turnFinished('idle'));
    flows.set(ROW, flowOf(ROW, { stage: 'build' }));
    part.harness.advance(0);
    await flush();

    expect(decideAsks(part)).toEqual([
      {
        version: 1,
        event: 'rest',
        now: 5_000,
        row: ROW,
        role: 'manager',
        tier: 'strong',
        contextTokens: 202_000,
        startTokens: 24_000,
        cacheExpiresAt: 9_000,
        cacheLifetimeSeconds: 3_600,
        sizes: PLAN.sizes,
        coldSendTokens: 140_000,
        busy: FACTS.busy,
        workflow: { flow: 'sample', step: 'build' },
        openForms: 2,
        scheduledRun: true,
        noteReady: false,
        noteFailures: 2,
        text: null,
      },
    ]);
  });

  it('gather_LiveFacts_FromItsSources', async () => {
    const agentHarness = plannedHarness();
    agentHarness.setTranscriptPath('h0', '/logs/h0.jsonl');
    agentHarness.setTranscriptPath('h1', '/logs/h1.jsonl');
    const part = startPart({ agentHarness, links: MANAGERS });
    const { state, files } = part.harness;
    await restartWithNote(part, READY_NOTE);
    state.publish(managersInitiativesSlot).set(ROW, [INITIATIVE]);
    state.publish(managersDomainsSlot).set(ROW, ['factory']);
    const flows = state.publish(workflowFlowsSlot);
    flows.set(ROW, flowOf(ROW));
    flows.set(
      'row-2',
      flowOf('row-2', {
        stage: 'review',
        checklist: [
          { text: 'one', done: true },
          { text: 'two', done: false },
          { text: 'three', done: true },
        ],
      }),
    );
    const writePrivate = vi.spyOn(files, 'writePrivate');

    await runSendGate(part);

    const written = writePrivate.mock.calls.map(
      ([, text]) => JSON.parse(text) as LiveFacts,
    );
    expect(written).toEqual([
      {
        version: 1,
        row: ROW,
        role: 'manager',
        ledgers: ['factory'],
        workflow: {
          flow: 'sample',
          step: 'plan',
          planFolder: null,
          heldFor: null,
        },
        forms: FORMS,
        approvals: [{ roundId: 'f0', action: 'push main' }],
        claims: ['src/** — the client'],
        workers: [
          {
            title: 'Title of row-2',
            step: 'review',
            tasksDone: 2,
            tasksTotal: 3,
            state: 'working',
          },
        ],
        needsUser: [],
        hosts: [
          { id: 'h0', transcript: '/logs/h0.jsonl' },
          { id: 'h1', transcript: '/logs/h1.jsonl' },
        ],
        configDir: '/profile',
        cwd: '/repo',
      },
    ]);
  });

  it.each<{
    given: string;
    start?: () => Part;
    arrange?: (part: Part) => Promise<void> | void;
    expected: 'wait' | null;
  }>([
    {
      given: 'a worker, workers on',
      start: () => startPart({ managers: false }),
      expected: 'wait',
    },
    {
      given: 'a manager, workers on',
      start: () => startPart({ managers: false, links: MANAGERS }),
      expected: null,
    },
    {
      given: 'a worker, managers on',
      start: () => startPart({ workers: false }),
      expected: null,
    },
    {
      given: 'a manager, managers on',
      start: () => startPart({ workers: false, links: MANAGERS }),
      expected: 'wait',
    },
    {
      given: 'neither, both on',
      start: () => startPart({ links: AS_NEITHER }),
      expected: null,
    },
    {
      given: 'a missing program',
      async arrange(part) {
        part.harness.processes.scriptProgram('carry-over', null);
        expect(await runSendGate(part)).toEqual({ action: 'next' });
      },
      expected: null,
    },
    {
      given: 'no facts',
      arrange(part) {
        part.chat.facts = null;
      },
      expected: null,
    },
    {
      given: 'no restartPlan member',
      start: () =>
        startPart({
          agentHarness: { ...plannedHarness(), restartPlan: undefined },
        }),
      expected: null,
    },
    {
      given: 'a null plan',
      start() {
        const agentHarness = plannedHarness();
        agentHarness.setRestartPlan(null);
        return startPart({ agentHarness });
      },
      expected: null,
    },
  ])(
    'covered_Row: $given → $expected',
    async ({ start = startPart, arrange, expected }) => {
      const part = start();
      await arrange?.(part);

      expect(gateActions(part)).toEqual({ send: expected, restart: expected });
    },
  );

  it.each<{ slot: number | null; expected: number }>([
    { slot: 150_000, expected: 150_000 },
    { slot: 0, expected: Number.MAX_SAFE_INTEGER },
    { slot: null, expected: Number.MAX_SAFE_INTEGER },
  ])(
    'coldSendTokens_Slot_Reads: $slot → $expected',
    async ({ slot, expected }) => {
      const part = startPart();
      if (slot !== null) {
        part.harness.state.publish(autoCompactMinTokensSlot).set(slot);
      }

      const { coldSendTokens } = await factsOfASend(part);

      expect(coldSendTokens).toBe(expected);
    },
  );

  it.each<{ given: string; events: ChatEmit[]; expected: number | null }>([
    {
      given: 'a new conversation',
      events: [
        usage('h1', 90_000),
        contextReset(true),
        usage('h2', 24_000),
        usage('h2', 60_000),
      ],
      expected: 24_000,
    },
    {
      given: 'a zero first',
      events: [contextReset(true), usage('h2', 0), usage('h2', 24_000)],
      expected: 24_000,
    },
    {
      given: 'a subagent first',
      events: [
        contextReset(true),
        usage('h2', 7_000, 'agent-1'),
        usage('h2', 24_000),
      ],
      expected: 24_000,
    },
    {
      given: 'a resumed row',
      events: [usage('h2', 90_000)],
      expected: null,
    },
    {
      given: 'a reset inside the conversation',
      events: [contextReset(false), usage('h2', 90_000)],
      expected: null,
    },
    {
      given: 'a swap',
      events: [
        usage('h1', 90_000),
        CARRIED,
        usage('h2', 24_000),
        usage('h2', 60_000),
      ],
      expected: 24_000,
    },
    {
      given: 'a usage before its conversationCarried',
      events: [usage('h2', 24_000), usage('h2', 60_000), CARRIED],
      expected: 24_000,
    },
    {
      given: 'a late usage of the old conversation after a reset',
      events: [
        usage('h1', 90_000),
        contextReset(true),
        usage('h1', 95_000),
        usage('h2', 24_000),
      ],
      expected: 24_000,
    },
    {
      given: 'a late usage of the old conversation after a clear',
      events: [
        usage('h1', 90_000),
        CLEARED,
        usage('h1', 95_000),
        usage('h2', 24_000),
      ],
      expected: 24_000,
    },
  ])(
    'startTokens_FirstUsage_Kept: $given → $expected',
    async ({ events, expected }) => {
      const part = startPart();
      for (const event of events) {
        emit(part, event);
      }
      part.chat.facts = { ...FACTS, hostSessionId: 'h2' };
      await flush();

      const live = await factsOfASend(part);
      await part.harness.restart();
      const afterARestart = await factsOfASend(part);

      expect([live.startTokens, afterARestart.startTokens]).toEqual([
        expected,
        expected,
      ]);
    },
  );

  it('switch_ReadLive', async () => {
    const part = startPart({ workers: false, managers: false });
    emit(part, usage('h1', 202_000));
    const actionsWhileOff = gateActions(part);

    part.harness.pushSettings({ workers: true, managers: false });
    const { contextTokens } = await factsOfASend(part);

    expect(actionsWhileOff).toEqual({ send: null, restart: null });
    expect(contextTokens).toBe(202_000);
  });

  it('links_ChangeWhileRunning_ScopeFollows', async () => {
    const part = startPart({ managers: false, links: AS_NEITHER });
    part.harness.state.publish(chatSessionSlot).set(ROW, IDLE_INFO);
    const steps: { asks: number; send: string | null }[] = [];
    const steppedTo = async (links: ManagersState) => {
      part.linkSlot.set(links);
      part.harness.advance(0);
      await flush();
      steps.push({
        asks: decideAsks(part).length,
        send: gateActions(part).send,
      });
    };

    await steppedTo(AS_WORKER);
    await steppedTo({
      ...AS_WORKER,
      workers: { ...AS_WORKER.workers, 'row-2': 'row-9' },
    });
    await steppedTo(MANAGERS);
    await steppedTo(AS_WORKER);

    expect(steps).toEqual([
      { asks: 1, send: 'wait' },
      { asks: 1, send: 'wait' },
      { asks: 1, send: null },
      { asks: 2, send: 'wait' },
    ]);
  });

  it.each<{ given: string; event: ChatEmit; isKept: boolean }>([
    {
      given: 'a turn start',
      event: { event: 'turnStarted', data: { sessionId: ROW, turn: 2 } },
      isKept: false,
    },
    {
      given: 'a lost turn',
      event: {
        event: 'turnLost',
        data: { sessionId: ROW, hostSessionId: 'h1', finished: true },
      },
      isKept: false,
    },
    {
      given: 'a finished compaction',
      event: compactionEnded('done'),
      isKept: false,
    },
    {
      given: 'a failed compaction',
      event: compactionEnded('failed'),
      isKept: true,
    },
    {
      given: 'a replayed compaction',
      event: compactionEnded('done', true),
      isKept: true,
    },
    { given: 'a clear', event: CLEARED, isKept: false },
    { given: 'a close', event: CLOSED, isKept: false },
    { given: 'a carried conversation', event: CARRIED, isKept: false },
  ])(
    'readyNote_ChatEvent_KeptOrDropped: $given → $isKept',
    async ({ event, isKept }) => {
      const part = startPart();
      await restartWithNote(part, READY_NOTE);

      emit(part, event);
      await flush();

      expect(await savedNotes(part)).toEqual(
        isKept ? { [ROW]: READY_NOTE } : {},
      );
    },
  );

  it.each<{
    given: string;
    events: ChatEmit[];
    compactions: number;
  }>([
    { given: 'nothing', events: [], compactions: 2 },
    {
      given: 'a failed compaction',
      events: [compactionEnded('failed')],
      compactions: 1,
    },
    {
      given: 'a failed compaction, then a queued message sent',
      events: [
        compactionEnded('failed'),
        { event: 'messageSent', data: { sessionId: ROW, entryId: 'e1' } },
      ],
      compactions: 2,
    },
    {
      given: 'a message sent into a compaction that then fails',
      events: [
        COMPACTION_STARTED,
        { event: 'messageSent', data: { sessionId: ROW, entryId: 'e1' } },
        compactionEnded('failed'),
      ],
      compactions: 2,
    },
    {
      given:
        'a message sent before the agent tells the start of the compaction',
      events: [
        { event: 'messageSent', data: { sessionId: ROW, entryId: 'e1' } },
        COMPACTION_STARTED,
        compactionEnded('failed'),
      ],
      compactions: 2,
    },
    {
      given: 'a failed compaction replayed',
      events: [compactionEnded('failed', true)],
      compactions: 2,
    },
    {
      given: 'a compaction finished while the app was closed',
      events: [compactionEnded('done', true)],
      compactions: 1,
    },
  ])(
    'failedRestart_RestAfterAnEnd_CompactsAgain: $given → $compactions',
    async ({ events, compactions }) => {
      const part = startPart();
      await restartWithNote(part, {
        ...READY_NOTE,
        isReady: false,
        restartFailed: true,
        lastFailure: { at: 0, why: 'swap: timed out' },
      });
      part.harness.processes.script('carry-over', ['decide'], NOTE_VERDICT);

      await restOnce(part);
      for (const event of events) {
        emit(part, event);
      }
      await restOnce(part);

      expect(part.compacted).toHaveLength(compactions);
    },
  );

  it('processEnded_ClearsTheRowsTimer', async () => {
    const part = startPart();
    const { harness } = part;
    harness.processes.script('carry-over', ['decide'], noneVerdict(60_000));
    emit(part, turnFinished('idle'));
    harness.advance(0);
    await flush();
    harness.advance(60_000);
    await flush();
    const asksBeforeTheEnd = decideAsks(part).length;

    emit(part, {
      event: 'processEnded',
      data: {
        sessionId: ROW,
        hostSessionId: 'h1',
        reason: 'clean',
        code: 0,
        error: null,
      },
    });
    harness.advance(60_000);
    await flush();

    expect(asksBeforeTheEnd).toBe(2);
    expect(decideAsks(part)).toHaveLength(2);
  });

  it.each<{
    given: string;
    event?: ChatEmit;
    info?: Partial<ChatSessionInfo>;
    isQueued?: boolean;
    asks: number;
  }>([
    { given: 'a started process', asks: 1 },
    { given: 'an attached process', event: PROCESS_ATTACHED, asks: 1 },
    {
      given: 'a finished restart',
      event: {
        event: 'sessionRestarted',
        data: { sessionId: ROW, compacted: false },
      },
      asks: 1,
    },
    { given: 'a process gone again', info: { running: false }, asks: 0 },
    { given: 'a working row', info: { activity: 'working' }, asks: 0 },
    {
      given: 'a row in a restart',
      info: {
        compaction: { trigger: 'restart', reason: null, startedAt: 1_000 },
      },
      asks: 0,
    },
    { given: 'a waiting message', isQueued: true, asks: 0 },
  ])(
    'idleProcess_Start_AsksAsAtRest: $given → $asks',
    async ({ event = PROCESS_STARTED, info, isQueued = false, asks }) => {
      const part = startPart();
      const { state } = part.harness;
      state.publish(chatSessionSlot).set(ROW, { ...IDLE_INFO, ...info });
      if (isQueued) {
        state.publish(chatQueuedSlot).set(ROW, [
          {
            id: 'q1',
            text: 'hello',
            images: [],
            sentEntryId: null,
            holdReason: null,
          },
        ]);
      }

      emit(part, event);
      part.harness.advance(0);
      await flush();

      expect(decideAsks(part).map((facts) => facts.event)).toEqual(
        Array<string>(asks).fill('rest'),
      );
    },
  );

  it.each<{ kind: 'clearAndSend' | 'send'; calls: string[] }>([
    { kind: 'clearAndSend', calls: ['decide'] },
    { kind: 'send', calls: ['decide', 'note-prompt'] },
  ])(
    'rest_StageGoesOnBy_NoteUnlessItClears: $kind',
    async ({ kind, calls }) => {
      const part = startPart();
      const { state, processes } = part.harness;
      const workflow: DeclaredWorkflow = {
        id: 'sample',
        pluginName: 'wigley',
        planFormat: null,
        decl: {
          id: 'sample',
          label: 'Sample',
          badge: 'S',
          order: 1,
          claims: [],
          sidePane: { kind: 'plan', title: 'Plan' },
          actions: { make: { kind, label: 'Make' } },
          stages: [
            {
              id: 'plan',
              label: 'Plan',
              status: 'ready',
              enter: [],
              actions: ['make'],
              auto: 'make',
            },
          ],
        },
      };
      state.publish(workflowDeclaredSlot).set('sample', workflow);
      state.publish(workflowFlowsSlot).set(ROW, flowOf(ROW));
      processes.script('carry-over', ['decide'], NOTE_VERDICT);

      emit(part, turnFinished('idle'));
      part.harness.advance(0);
      await flush();

      expect(processes.runs.map(({ args }) => args[0])).toEqual(calls);
    },
  );

  it('turnFinished_Rested_AsksNothing', async () => {
    const part = startPart();

    emit(part, turnFinished('rested'));
    part.harness.advance(0);
    await flush();

    expect(decideAsks(part)).toEqual([]);
  });

  it('stop_OpenSwap_ReadyNoteStaysSaved', async () => {
    const part = startPart();
    await restartWithNote(part, READY_NOTE);
    const swapped = deferred<SwapOutcome>();
    part.chat.swapOutcome = swapped.promise;
    const answer = runSendGate(part);
    await flush();

    await part.harness.stop();
    swapped.resolve('stopped');

    expect(await answer).toEqual({ action: 'next' });
    expect(part.swaps).toHaveLength(1);
    expect(await savedNotes(part)).toEqual({ [ROW]: READY_NOTE });
  });
});
