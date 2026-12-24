import { describe, expect, it } from 'vitest';
import type { ActiveTime } from '../../../contracts/active-time';
import type { AgentEvent, UsageAgentEvent } from '../../../contracts/agent';
import type { WorkflowDecl } from '../../../contracts/contributions';
import { coreAgentHarnessesSlot } from '../../../contracts/core-state';
import {
  DEMO_HARNESS_ID,
  DEMO_PROFILE,
  type DemoMainStep,
} from '../../../contracts/demo';
import { readIfPresent } from '../../../contracts/files';
import type { QualifiedEvents } from '../../../contracts/plugin';
import type { KeyedSlotKey } from '../../../contracts/state';
import {
  createMemoryFiles,
  type MemoryFiles,
} from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { harnessInfo } from '../../../shared/agent-harness-registry.test-support';
import { createDemoStepRegistry } from '../../../shared/demo-step-registry';
import { FakeProcesses } from '../../../shared/fake-processes';
import {
  fakeDependency,
  noCounts,
  type MainPartHarness,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { createRegistrations } from '../../../shared/registrations';
import { createSlotStore } from '../../../shared/state/slot-store';
import {
  type ChatMainEvents,
  type ChatMainExports,
  type ChatSessionInfo,
  chatSessionSlot,
  HEADLESS_NOTE,
  HEADLESS_OFF_NOTE,
} from '../../chat/contract';
import { demoRunSlot } from '../../demo/contract';
import { type FormsMainExports, formsMainKey } from '../../forms/contract';
import type { MailboxMainEvents, Receipt } from '../../mailbox/contract';
import {
  type AgentSession,
  type ContributeToolsOptions,
  type HookHandler,
  type HostSessionChangedEvent,
  type PresenterChange,
  type SessionsMainEvents,
  type SessionsMainExports,
  type ToolCallContext,
  type ToolDefinition,
  type SessionRow,
  sessionsRowsSlot,
  type ToolSession,
  type TurnRole,
} from '../../sessions/contract';
import { sessionRow } from '../../sessions/contract.test-support';
import {
  CHECKLIST_HOOK,
  CHECKLIST_STAGE,
  CHECKLIST_WORKFLOW_ID,
  type ChecklistItem,
  type DeclaredWorkflow,
  type FlowBase,
  type FoldEvent,
  type MainStage,
  type MainWorkflow,
  type SessionFlow,
  type StageReview,
  startsSkill,
  workflowDeclaredSlot,
  workflowFlowsSlot,
  type WorkflowMainExports,
  type WorkflowSignal,
  WORKFLOW_OFFLINE_ANSWER,
} from '../contract';
import {
  SAMPLE_BUILD,
  SAMPLE_SPIKE,
  samplePlan,
  strategyOf,
  taskLine,
} from '../declared/sample-fixtures.test-support';
import {
  SAMPLE_PLUGIN_NAME,
  sampleDeclared,
} from '../declared/sample-workflows';
import { newFlow } from '../flow';
import type { workflowManifest } from '../manifest';
import { SET_WORKFLOW_PLAN_TOOL } from '../plan/plan-tool';
import { APPROVAL_STOP_HOOK, approvalReminderText } from './approval-stop';
import {
  FAKE_CHAT,
  FAKE_CONTRIBUTIONS,
  FAKE_MAILBOX,
  FAKE_SESSIONS,
  fakeContributions,
  fakeMailbox,
  rowMail,
  startEngineMainPart,
} from './engine-fakes.test-support';
import { FLOWS_FILE } from './flow-store';
import { RUNS_FILE, type RunLogLine } from './run-log';
import { SESSION_NOTE } from './session-note';
import { PLAN_READ_WAIT_MS, workflowMainPart } from './start';
import { STALE_LIST_GATE_HOOK } from './stale-list-gate';
import { SET_WORKFLOW_STEP_TOOL } from './step-tool';
import { TASK_LEDGER_DEBOUNCE_MS } from './task-ledger-watch';

const START = 1_000_000;

// The events workflow's main part hears.
type WorkflowHeard = QualifiedEvents<'chat', ChatMainEvents> &
  QualifiedEvents<'sessions', SessionsMainEvents> &
  QualifiedEvents<'mailbox', MailboxMainEvents>;

const FLOWS_PATH = `/data/workflow/${FLOWS_FILE}`;

const settled = () => new Promise((settle) => setImmediate(settle));

const LEDGER_PATH = '/state/sessions/s1.jsonl';

// One item of a session ledger as `intake task show --json` prints it.
interface LedgerTask {
  id: string;
  text: string;
  state: 'pending' | 'in progress' | 'done' | 'dropped';
  note?: string;
  updated?: string;
  added?: string;
}

const T1_PENDING: LedgerTask = { id: 'T1', text: 'a', state: 'pending' };
const T1_DONE: LedgerTask = { id: 'T1', text: 'a', state: 'done' };
const T2_PENDING: LedgerTask = { id: 'T2', text: 'b', state: 'pending' };

function exitedZero(stdout: string) {
  return { code: 0, stdout, stderr: '', timedOut: false };
}

// The `--carry-since` of a run written for a claim by the `skill` helper, at 1.
const CLAIM_CARRY_SINCE = '1970-01-01T00:00:00Z';

// s1's `intake task run` labelled `label`.
function runArgs(label: string, carrySince = CLAIM_CARRY_SINCE): string[] {
  return [
    'task',
    'run',
    '--session',
    's1',
    '--label',
    label,
    '--carry-since',
    carrySince,
  ];
}

const RUN_STARTED = exitedZero('R1 run\n');
const RUN_FAILED = {
  code: 2,
  stdout: '',
  stderr: 'intake: bad\n',
  timedOut: false,
};

// A run result the test holds open until `release`.
function heldRun() {
  let release: () => void = () => undefined;
  const result = new Promise<typeof RUN_STARTED>((resolve) => {
    release = () => resolve(RUN_STARTED);
  });
  return { result, release: () => release() };
}

function shownTasks(tasks: readonly LedgerTask[]): string {
  return JSON.stringify({
    version: 1,
    ledger: 's1',
    kind: 'session',
    // Added and last changed before any turn or carry time a test sets.
    items: tasks.map((task) => ({
      note: null,
      updated: '1970-01-01T00:00:00Z',
      added: '1970-01-01T00:00:00Z',
      run: 'R1',
      ...task,
    })),
  });
}

// Git that finds every folder outside a clone, so each plan has one copy.
const NO_CLONE_GIT = {
  topLevel: async () => null,
  worktrees: async () => [],
  commonDir: async () => '/r/.git',
};

// Timers and a clock the test moves by hand: `advance` moves the clock and
// runs each timer that came due, in due order.
function handTime() {
  let now = START;
  let nextHandle = 1;
  const pending = new Map<number, { run: () => void; dueAt: number }>();
  return {
    clock: { now: () => now },
    timers: {
      set: (run: () => void, ms: number) => {
        const handle = nextHandle++;
        pending.set(handle, { run, dueAt: now + ms });
        return handle;
      },
      clear: (handle: number) => {
        pending.delete(handle);
      },
    },
    liveTimers: () => pending.size,
    advance(ms: number) {
      now += ms;
      const due = [...pending]
        .filter(([, timer]) => timer.dueAt <= now)
        .toSorted(([, a], [, b]) => a.dueAt - b.dueAt);
      for (const [handle, { run }] of due) {
        pending.delete(handle);
        run();
      }
    },
  };
}

// Memory files whose stats of `path` wait while `holdAs` names a batch, each
// kept in that batch until the test runs it.
function heldStatFiles(path: string) {
  const files = createMemoryFiles();
  const batches = new Map<string, (() => void)[]>();
  const held = {
    holdAs: null as string | null,
    files: {
      ...files,
      stat: async (at: string) => {
        const batch = held.holdAs;
        if (batch !== null && at === path) {
          await new Promise<void>((release) => {
            batches.set(batch, [...(batches.get(batch) ?? []), release]);
          });
        }
        return files.stat(at);
      },
    } satisfies MemoryFiles,
    waiting: (batch: string) => batches.get(batch)?.length ?? 0,
    // Lets `batch` run to its end, each stat it starts next held in it too.
    async run(batch: string) {
      held.holdAs = batch;
      let next = batches.get(batch)?.shift();
      while (next !== undefined) {
        next();
        await settled();
        next = batches.get(batch)?.shift();
      }
    },
  };
  return held;
}

function session(id: string, hostSessionId: string): AgentSession {
  return {
    id,
    info: {
      sessionId: hostSessionId,
      projectDir: '/r',
      harness: null,
      rowId: null,
    },
  };
}

function carriedTo(hostSessionId: string): HostSessionChangedEvent {
  return { ...session('s1', hostSessionId), carried: true };
}

// Starts workflow's main part over fakes, returning each fake and the hooks it
// took. `presenters` maps an owner row to the row that presents and reviews
// it; `changePresenter` changes one and tells the part.
function startWorkflowPart(
  options: {
    data?: MemoryFiles;
    selfTest?: boolean;
    contributions?: ReturnType<typeof fakeContributions>;
    project?: MemoryFiles;
    autoStart?: (typeof workflowManifest.settings)['autoStart'];
    sessionLabel?: string;
    turnRoles?: Readonly<Record<string, TurnRole>>;
  } = {},
) {
  const contributionsFake = options.contributions ?? fakeContributions();
  if (options.contributions === undefined) {
    contributionsFake.resolveReady();
  }
  const hooks = new Map<string, HookHandler>();
  const invokeHandlers = new Map<string, (arg: never) => unknown>();
  let settings: typeof workflowManifest.settings = {
    off: [],
    autoStart: options.autoStart ?? [],
    layout: 'default',
  };
  const settingsListeners: ((next: typeof settings) => void)[] = [];
  const listeners = new Map<string, ((data: unknown) => void)[]>();
  const sent: SessionFlow[] = [];
  const store = createSlotStore(() => undefined);
  const demoRun = store.publish(demoRunSlot);
  const slot = store.read(workflowFlowsSlot, 'test');
  slot.on((_sessionId, flow) => {
    if (flow !== undefined) {
      sent.push(flow);
    }
  });
  const data = options.data ?? createMemoryFiles();
  const time = handTime();
  const logged: string[] = [];
  const instructions: string[] = [];
  let activeTime: ActiveTime | null = null;
  let headless = false;
  let launchedHeadless = false;
  const project = options.project ?? createMemoryFiles();
  const processes = new FakeProcesses();
  const chatCalls: unknown[][] = [];
  const chat: Pick<
    ChatMainExports,
    | 'activeTime'
    | 'addInstructions'
    | 'isHeadless'
    | 'launchedHeadless'
    | 'workFolders'
    | 'send'
    | 'clear'
    | 'launch'
    | 'profileOf'
  > = {
    activeTime: () => activeTime,
    send: async (sessionId, message) => {
      chatCalls.push(['send', sessionId, message.text]);
    },
    clear: async (sessionId) => {
      chatCalls.push(['clear', sessionId]);
    },
    launch: async () => 's2',
    profileOf: () => 'personal',
    isHeadless: () => headless,
    launchedHeadless: () => launchedHeadless,
    workFolders: () => [],
    addInstructions: (text) => {
      instructions.push(text);
      return { dispose: () => undefined };
    },
  };
  const contributions: {
    tools: ToolDefinition[];
    start: (session: AgentSession) => ToolSession;
    options: ContributeToolsOptions | undefined;
  }[] = [];
  const presenters = new Map<string, string>();
  const presenterListeners: ((change: PresenterChange) => void)[] = [];
  const sessions: Pick<
    SessionsMainExports,
    | 'contributeTools'
    | 'addHookHandler'
    | 'label'
    | 'turnRoleOf'
    | 'presenterOf'
    | 'onPresenterChanged'
  > = {
    presenterOf: (ownerSessionId) => {
      const presentIn = presenters.get(ownerSessionId);
      return presentIn === undefined
        ? null
        : { presentIn, reviews: true, hooks: [] };
    },
    onPresenterChanged: (listener) => {
      presenterListeners.push(listener);
      return { dispose: () => undefined };
    },
    turnRoleOf: (appTool) => options.turnRoles?.[appTool] ?? 'work',
    label: (sessionId) =>
      sessionId === 's1' ? (options.sessionLabel ?? null) : null,
    addHookHandler: (name, handler) => {
      hooks.set(name, handler);
      return { dispose: () => hooks.delete(name) };
    },
    contributeTools: (tools, start, toolOptions) => {
      const contribution = { tools, start, options: toolOptions };
      contributions.push(contribution);
      return {
        dispose: () => {
          contributions.splice(contributions.indexOf(contribution), 1);
        },
      };
    },
  };
  // The sessions with a form open, which a test sets.
  const openForms = new Set<string>();
  const forms: Pick<FormsMainExports, 'hasOpenForm'> = {
    hasOpenForm: (sessionId) => openForms.has(sessionId),
  };
  const mail = fakeMailbox();
  const dependencies: Record<string, unknown> = {
    chat,
    sessions,
    contributions: contributionsFake.exports,
    forms,
    mailbox: mail.exports,
  };
  const api = {
    state: {
      publish: (key: KeyedSlotKey<unknown>) => store.publish(key),
      read: (key: KeyedSlotKey<unknown>) => store.read(key, 'workflow'),
    },
    channel: {
      handle: (method: string, handler: (arg: never) => unknown) => {
        invokeHandlers.set(method, handler);
        return { dispose: () => invokeHandlers.delete(method) };
      },
    },
    layouts: { register: () => ({ dispose: () => undefined }) },
    events: {
      emit: () => undefined,
      on: (event: string, listener: (data: unknown) => void) => {
        listeners.set(event, [...(listeners.get(event) ?? []), listener]);
      },
    },
    settings: () => settings,
    onSettingsChanged: (listener: (next: typeof settings) => void) => {
      settingsListeners.push(listener);
      return { dispose: () => undefined };
    },
    services: {
      files: project,
      processes,
      git: NO_CLONE_GIT,
      log: (line: string) => logged.push(line),
      clock: time.clock,
      timers: time.timers,
      paths: posixPaths,
      // The self-test's sample Large script names its plan-run folder from
      // these.
      homeDir: '/home',
      appInstance: { id: 'app', isDev: false },
      selfTest: options.selfTest === true ? { run: () => undefined } : null,
      demoSteps: createDemoStepRegistry<DemoMainStep>(),
    },
    dependency: (key: { id: string }) => dependencies[key.id] ?? {},
    data,
    drive: null,
  } as unknown as Parameters<typeof workflowMainPart.start>[0];
  const part = workflowMainPart.start(api);

  const emit = async <Name extends keyof WorkflowHeard & string>(
    event: Name,
    payload: WorkflowHeard[Name],
  ) => {
    for (const listener of listeners.get(event) ?? []) {
      listener(payload);
    }
    await settled();
  };
  const agentEvent = (
    event: AgentEvent,
    hostSessionId = 'h1',
    replayed = false,
  ) =>
    emit('chat.agentEvent', {
      sessionId: 's1',
      profileDir: '~/.claude',
      hostSessionId,
      event,
      replayed,
    });
  // Every event in one synchronous run, as the harness fires them, with no
  // settling between events.
  const burst = async (burstEvents: AgentEvent[], replayed: boolean) => {
    for (const event of burstEvents) {
      for (const listener of listeners.get('chat.agentEvent') ?? []) {
        listener({
          sessionId: 's1',
          profileDir: '~/.claude',
          hostSessionId: 'h1',
          event,
          replayed,
        });
      }
    }
    await settled();
  };
  // A re-attach's replay.
  const replayBurst = (replayedEvents: AgentEvent[]) =>
    burst(replayedEvents, true);
  const liveBurst = (liveEvents: AgentEvent[]) => burst(liveEvents, false);
  // Chat's open alone, as for a session chat adopts across its restart.
  const openS1 = async () => {
    await emit('chat.sessionOpened', {
      sessionId: 's1',
      profileDir: '~/.c',
      hostSessionId: 'h1',
      projectDir: '/r',
      profile: 'personal',
      origin: 'new',
    });
  };
  const lastFlow = () => slot.get('s1');
  const exported = () =>
    part.exports?.(createRegistrations()) as WorkflowMainExports;
  const savedAt = async () => {
    await settled();
    const saved = JSON.parse(await data.read(FLOWS_FILE)) as {
      flows: { savedAt: number }[];
    };
    return saved.flows[0].savedAt;
  };
  // A call of the live contribution of tool `name` from session `id`.
  const callTool = async (name: string, id: string, args: unknown) => {
    const contribution = contributions.find(({ tools }) =>
      tools.some((tool) => tool.name === name),
    );
    if (contribution === undefined) {
      throw new Error(`no contribution of ${name}`);
    }
    const pending = contribution
      .start(session(id, 'h1'))
      .call(name, args, NO_CALL_CONTEXT);
    await settled();
    return pending;
  };
  const scriptTasks = (tasks: readonly LedgerTask[]) => {
    processes.script(
      'intake',
      ['task', 'path', '--session', 's1'],
      exitedZero(`${LEDGER_PATH}\n`),
    );
    processes.script(
      'intake',
      ['task', 'show', '--session', 's1', '--json'],
      exitedZero(shownTasks(tasks)),
    );
  };
  return {
    data,
    project,
    processes,
    scriptTasks,
    // An unscripted run rejects, and the part logs it.
    scriptRun: (
      label: string,
      result: Parameters<FakeProcesses['script']>[2],
      carrySince = CLAIM_CARRY_SINCE,
    ) => processes.script('intake', runArgs(label, carrySince), result),
    taskRuns: () =>
      processes.runs
        .filter(({ args }) => args[1] === 'run')
        .map(({ args }) => args),
    // A `/clear` of s1, as chat reports it.
    clearConversation: () =>
      emit('chat.sessionCleared', {
        sessionId: 's1',
        oldHostSessionId: 'h1',
        newHostSessionId: 'h2',
        projectDir: '/r',
        profile: 'personal',
        titles: { user: null, agent: null, firstMessage: 'hi' },
        sent: true,
      }),
    changeTasks: async (tasks: readonly LedgerTask[]) => {
      scriptTasks(tasks);
      await project.write(LEDGER_PATH, JSON.stringify(tasks));
      time.advance(TASK_LEDGER_DEBOUNCE_MS);
      await settled();
    },
    showRuns: () =>
      processes.runs.filter(({ args }) => args[1] === 'show').length,
    remind: async () => {
      const reply = await hooks.get(CHECKLIST_HOOK)?.(session('s1', 'h1'), {
        mode: 'compact',
      });
      return (reply as { remind: boolean } | undefined)?.remind;
    },
    foldTasks: async (items: ChecklistItem[]) => {
      const selfTestHooks = exported().selfTestHooks;
      if (selfTestHooks === null) {
        throw new Error('the part was started without selfTest');
      }
      selfTestHooks.foldTasks('s1', items);
      await settled();
    },
    chatCalls,
    time,
    store,
    logged,
    hooks,
    openForms,
    invokeHandlers,
    commands: part.commands,
    mail,
    presenters,
    changePresenter: async (ownerSessionId: string, presentIn: string) => {
      presenters.set(ownerSessionId, presentIn);
      for (const listener of presenterListeners) {
        listener({ removed: false });
      }
      await settled();
    },
    // The presenting plugin stopping: its route is disposed, so no owner has a presenter.
    removePresenterRoute: async () => {
      presenters.clear();
      for (const listener of presenterListeners) {
        listener({ removed: true });
      }
      await settled();
    },
    setDemoRunning: async (running: boolean) => {
      demoRun.set({
        running,
        stepId: null,
        beat: 0,
        autoplay: false,
        realShown: false,
      });
      await settled();
    },
    contributionsFake,
    pushSettings: async (next: typeof settings) => {
      settings = next;
      for (const listener of settingsListeners) {
        listener(next);
      }
      await settled();
    },
    dispose: async () => part.dispose?.('end'),
    setActiveTime: (next: ActiveTime) => {
      activeTime = next;
    },
    setHeadless: (next: boolean) => {
      headless = next;
    },
    setLaunchedHeadless: (next: boolean) => {
      launchedHeadless = next;
    },
    sent,
    emit,
    agentEvent,
    replayBurst,
    liveBurst,
    openS1,
    lastFlow,
    exported,
    savedAt,
    instructions,
    contributions,
    state: store,
    ready: () => part.ready?.(),
    callStepTool: (id: string, step: string) =>
      callTool(SET_WORKFLOW_STEP_TOOL, id, { step }),
    callPlanTool: (id: string, folder: string) =>
      callTool(SET_WORKFLOW_PLAN_TOOL, id, { folder }),
  };
}

// Chat's state for session `sessionId`, held under `profile`.
function chatHeld(sessionId: string, profile: string): ChatSessionInfo {
  return {
    sessionId,
    projectDir: '/p',
    harness: 'fake',
    profile,
    activity: 'idle',
    background: 0,
    activeTime: { totalMs: 0, since: null },
    running: true,
    pid: null,
    compaction: null,
    repo: 'p',
    branch: null,
    worktrees: [],
    headless: false,
    userStopped: false,
    endedTurn: false,
    blocked: null,
    chatOnly: false,
    replaying: false,
  };
}

// The events that open s1 under h1, as sessions and chat emit them.
function emitOpenS1(harness: MainPartHarness<typeof workflowManifest>) {
  harness.emit('sessions.connected', {
    ...session('s1', 'h1'),
    owned: true,
  });
  harness.emit('chat.sessionOpened', {
    sessionId: 's1',
    profileDir: '~/.c',
    hostSessionId: 'h1',
    projectDir: '/p',
    profile: 'personal',
    origin: 'new',
  });
}

const NO_CALL_CONTEXT: ToolCallContext = {
  toolUseId: null,
  signal: new AbortController().signal,
};

function skill(name: string, args: string): AgentEvent {
  return { type: 'skillStarted', at: 1, agentId: 'main', skill: name, args };
}

// The main agent starting an Edit.
const EDIT_STARTED: Extract<AgentEvent, { type: 'toolStarted' }> = {
  type: 'toolStarted',
  at: 1,
  agentId: 'main',
  toolUseId: 'e1',
  tool: 'Edit',
  summary: '/r/a.ts',
};

const SAVED_AT = START - 1_000;
const AFTER_SAVE = START - 500;

// Workflow's data folder holding a flow of `fields` as s1's saved flow under h1.
async function savedFlowData(
  fields: Partial<SessionFlow>,
): Promise<MemoryFiles> {
  const data = createMemoryFiles();
  await data.write(
    FLOWS_FILE,
    JSON.stringify({
      flows: [
        {
          hostSessionId: 'h1',
          savedAt: SAVED_AT,
          flow: {
            ...newFlow('s-old', '/r'),
            workflow: 'stub',
            ...fields,
          },
        },
      ],
    }),
  );
  return data;
}

async function savedHosts(
  workflow: ReturnType<typeof startWorkflowPart>,
): Promise<string[]> {
  await settled();
  const saved = JSON.parse(await workflow.data.read(FLOWS_FILE)) as {
    flows: { hostSessionId: string }[];
  };
  return saved.flows.map(({ hostSessionId }) => hostSessionId);
}

async function startMidRun() {
  const workflow = startWorkflowPart({
    data: await savedFlowData({
      stage: 'second',
      plan: samplePlan({ checked: 1, total: 3 }),
      checklistReported: true,
      counters: { fix: 2 },
      claimedSkills: ['x:stub'],
      runStart: {
        seq: 1,
        label: 'Stub',
        kind: 'workflow',
        carrySince: 1,
        written: true,
      },
    }),
  });
  workflow.exported().addWorkflow(stubWorkflow());
  workflow.scriptTasks([T1_PENDING]);
  await workflow.openS1();
  return workflow;
}

// A workflow that claims the skill `x:stub`.
function stubWorkflow(fields: Partial<MainWorkflow> = {}): MainWorkflow {
  return {
    id: 'stub',
    label: 'Stub',
    order: 10,
    claims: (signal) => startsSkill(signal, 'x:stub'),
    firstStage: 'scope',
    stages: [],
    ...fields,
  };
}

// The part with stub workflows that both take `build` under one stage id and
// `ship` under their own, only Medium `review`.
function startSmallAndMedium(
  options: {
    data?: MemoryFiles;
    turnRoles?: Readonly<Record<string, TurnRole>>;
  } = {},
) {
  const reported = (id: string, reportedAs = id): MainStage => ({
    id,
    order: 0,
    reportedAs,
    enter: (_flow, signal) =>
      signal.type === 'stepReported' && signal.step === id ? id : null,
  });
  const workflow = startWorkflowPart(options);
  workflow.exported().addWorkflow(
    stubWorkflow({
      id: 'small',
      label: 'Small',
      claims: (signal) => startsSkill(signal, 'x:small'),
      firstStage: 'build',
      stages: [reported('build'), reported('ship-small', 'ship')],
    }),
  );
  workflow.exported().addWorkflow(
    stubWorkflow({
      id: 'medium',
      label: 'Medium',
      order: 20,
      claims: (signal) => startsSkill(signal, 'x:medium'),
      firstStage: 'build',
      stages: [
        reported('build'),
        reported('ship-medium', 'ship'),
        reported('review'),
      ],
    }),
  );
  return workflow;
}

// The main agent's `usage`: it went out for a reply.
const USAGE: UsageAgentEvent = {
  type: 'usage',
  at: 1,
  agentId: 'main',
  contextTokens: 10,
  contextWindow: null,
  autocompact: { configured: null, reported: null },
  cacheExpiresAt: null,
  spendUsd: null,
};

// The main agent's `usage` reporting the process's spend so far.
const spent = (spendUsd: number): UsageAgentEvent => ({ ...USAGE, spendUsd });

// A clear in a list of agent events: the host session changes.
const CLEARED = 'cleared';

const activeFor = (totalMs: number): ActiveTime => ({ totalMs, since: null });

const FINISH: WorkflowSignal = { type: 'stepReported', step: 'done' };

// A live turn's start, five seconds in.
const TURN_START = 5_000;

// A workflow that claims `x:stub` and finishes on `FINISH`, or on a turn's end.
function finishingWorkflow(fields: Partial<MainWorkflow> = {}): MainWorkflow {
  return stubWorkflow({
    stages: [
      {
        id: 'done',
        order: 0,
        finishes: true,
        enter: (_flow, signal) =>
          signal.type === 'turnEnded' ||
          (signal.type === 'stepReported' && signal.step === 'done')
            ? 'done'
            : null,
      },
    ],
    ...fields,
  });
}

// The lines `runs.jsonl` holds once its appends settle.
async function runLines(
  workflow: ReturnType<typeof startWorkflowPart>,
): Promise<string[]> {
  await settled();
  const text = await readIfPresent(workflow.data, RUNS_FILE);
  return text === null ? [] : text.trimEnd().split('\n');
}

async function runLogLines(
  workflow: ReturnType<typeof startWorkflowPart>,
): Promise<RunLogLine[]> {
  const lines = await runLines(workflow);
  return lines.map((line) => JSON.parse(line) as RunLogLine);
}

const MANAGING: FlowBase = {
  workflow: 'manager',
  stage: 'managing',
  needYou: 2,
};

// The two ways a session's flow goes.
const FLOW_ENDS: {
  name: string;
  end: (workflow: ReturnType<typeof startWorkflowPart>) => Promise<void>;
}[] = [
  {
    name: 'sessions.ended',
    end: (workflow) => workflow.emit('sessions.ended', { sessionId: 's1' }),
  },
  {
    name: 'forgetFlows',
    end: async (workflow) => {
      workflow.exported().selfTestHooks?.forgetFlows('/r');
    },
  },
];

describe('workflowMainPart', () => {
  it('oneFlowChange_NotifiesOneKey', async () => {
    const workflow = startWorkflowPart();
    await workflow.openS1();
    for (const id of ['s2', 's3']) {
      await workflow.emit('chat.sessionOpened', {
        sessionId: id,
        profileDir: '~/.c',
        hostSessionId: `h-${id}`,
        projectDir: '/r',
        profile: 'personal',
        origin: 'new',
      });
    }
    workflow.sent.length = 0;

    await workflow.agentEvent({ type: 'turnStarted', at: 1 });

    expect(workflow.sent.map(({ sessionId }) => sessionId)).toEqual(['s1']);
  });

  it('sessionEnded_EndsTheTurnOnlyFromTheCurrentHost', async () => {
    const workflow = startWorkflowPart();
    await workflow.openS1();
    await workflow.agentEvent({ type: 'turnStarted', at: 1 });
    await workflow.agentEvent({
      type: 'agentSpawned',
      at: 1,
      agentId: 'a1',
      parentAgentId: 'main',
      agentType: 'worker',
      description: 'd',
      name: 'worker',
      model: null,
      effort: null,
    });

    await workflow.agentEvent({ type: 'sessionEnded', at: 1 });
    expect(workflow.lastFlow()).toMatchObject({
      turnRunning: false,
      runningSubagents: [],
    });

    await workflow.emit('sessions.hostSessionChanged', session('s1', 'h2'));
    await workflow.agentEvent({ type: 'turnStarted', at: 1 }, 'h2');
    const sentBefore = workflow.sent.length;
    await workflow.agentEvent({ type: 'sessionEnded', at: 1 }, 'h1');
    expect(workflow.sent).toHaveLength(sentBefore);
    expect(workflow.lastFlow()?.turnRunning).toBe(true);
  });

  it.each<{
    name: string;
    skill: string | null;
    opens: boolean;
    step: string;
    text: string;
    stage: string | undefined;
  }>([
    {
      name: 'small at build',
      skill: 'x:small',
      opens: true,
      step: 'review',
      text: 'Ignored review: this session is not at a place in the workflow that takes it.',
      stage: 'build',
    },
    {
      name: 'medium at build',
      skill: 'x:medium',
      opens: true,
      step: 'review',
      text: 'Step set to review.',
      stage: 'review',
    },
    {
      name: "the later workflow's own stage of a shared report",
      skill: 'x:medium',
      opens: true,
      step: 'ship',
      text: 'Step set to ship.',
      stage: 'ship-medium',
    },
    {
      name: 'a new flow',
      skill: null,
      opens: true,
      step: 'build',
      text: 'Ignored build: this session is not at a place in the workflow that takes it.',
      stage: CHECKLIST_STAGE,
    },
    {
      name: 'no flow',
      skill: null,
      opens: false,
      step: 'build',
      text: 'Ignored build: this session is not at a place in the workflow that takes it.',
      stage: undefined,
    },
  ])(
    'StepTool_ScopedToTheFlowsWorkflow ($name)',
    async ({ skill: skillName, opens, step, text, stage }) => {
      const workflow = startSmallAndMedium();
      if (opens) {
        await workflow.openS1();
      }
      if (skillName !== null) {
        await workflow.agentEvent(skill(skillName, ''));
      }

      const result = await workflow.callStepTool('s1', step);

      expect(result.isError).toBeUndefined();
      expect(result.content[0].text).toBe(text);
      expect(workflow.exported().flowOf('s1')?.stage).toBe(stage);
    },
  );

  it('StepTool_NotInTheUnion_ListsIt', async () => {
    const workflow = startSmallAndMedium();
    await workflow.openS1();
    await workflow.agentEvent(skill('x:medium', ''));

    const result = await workflow.callStepTool('s1', 'nope');

    expect(result.isError).toBe(true);
    expect(result.content[0].text).toBe(
      'Unknown step. Use one of: build, ship, review.',
    );
    expect(workflow.lastFlow()?.stage).toBe('build');
  });

  const T1_SHOWN: ChecklistItem = {
    id: 'T1',
    text: 'a',
    done: false,
    running: false,
  };

  it.each<{
    name: string;
    data?: () => Promise<MemoryFiles>;
    opens: boolean;
    skill: string | null;
    flow: Partial<SessionFlow> | undefined;
  }>([
    {
      name: 'a Small flow',
      opens: true,
      skill: 'x:small',
      flow: { checklist: [T1_SHOWN], checklistReported: true },
    },
    {
      name: 'a new flow, on the Checklist flow',
      opens: true,
      skill: null,
      flow: { checklist: [T1_SHOWN], checklistReported: true },
    },
    {
      name: 'no flow',
      opens: false,
      skill: null,
      flow: undefined,
    },
    {
      name: 'a saved workflow nothing registers',
      data: () => savedFlowData({ workflow: 'gone', stage: 'somewhere' }),
      opens: true,
      skill: null,
      flow: { checklist: [T1_SHOWN], checklistReported: true },
    },
  ])(
    'LedgerChange_Flow ($name)',
    async ({ data, opens, skill: skillName, flow }) => {
      const workflow = startSmallAndMedium({ data: await data?.() });
      workflow.scriptTasks([]);
      if (opens) {
        await workflow.openS1();
      }
      if (skillName !== null) {
        await workflow.agentEvent(skill(skillName, ''));
      }
      await settled();

      await workflow.changeTasks([T1_PENDING]);

      expect(workflow.lastFlow()).toEqual(
        flow === undefined ? undefined : expect.objectContaining(flow),
      );
    },
  );

  it('LedgerOpeningRead_FoldsNotLive', async () => {
    const workflow = startSmallAndMedium();
    workflow.scriptTasks([T1_PENDING]);

    await workflow.openS1();

    expect(workflow.lastFlow()).toMatchObject({
      checklist: [T1_SHOWN],
      checklistReported: false,
    });
  });

  it.each<{
    name: string;
    reopen: (workflow: ReturnType<typeof startWorkflowPart>) => Promise<void>;
    showRuns: number;
  }>([
    {
      name: 'a flow opened again under a new host id',
      reopen: (workflow) =>
        workflow.emit('chat.sessionOpened', {
          sessionId: 's1',
          profileDir: '~/.c',
          hostSessionId: 'h2',
          projectDir: '/r',
          profile: 'personal',
          origin: 'new',
        }),
      showRuns: 1,
    },
    {
      name: 'an ended session',
      reopen: (workflow) =>
        workflow.emit('sessions.ended', { sessionId: 's1' }),
      showRuns: 0,
    },
  ])('LedgerWatch_ReadsOncePerChange ($name)', async ({ reopen, showRuns }) => {
    const workflow = startSmallAndMedium();
    workflow.scriptTasks([]);
    await workflow.openS1();
    await reopen(workflow);
    const showRunsBefore = workflow.showRuns();

    await workflow.changeTasks([T1_PENDING]);

    expect(workflow.showRuns() - showRunsBefore).toBe(showRuns);
  });

  it.each<{ name: string; tool: AgentEvent; remind: boolean }>([
    { name: 'an edit', tool: EDIT_STARTED, remind: true },
    {
      name: 'an app tool sessions gives the reports role',
      tool: { ...EDIT_STARTED, tool: 'mcp__app__read', appTool: 'read' },
      remind: false,
    },
  ])(
    'ChecklistHook_RemindsAfterWorkOnAReportedList ($name)',
    async ({ tool, remind }) => {
      const workflow = startSmallAndMedium({ turnRoles: { read: 'reports' } });
      workflow.scriptTasks([]);
      await workflow.openS1();
      await workflow.agentEvent(skill('x:small', ''));
      await workflow.changeTasks([T1_PENDING]);
      await workflow.agentEvent({ type: 'turnStarted', at: 1 });

      await workflow.agentEvent(tool);

      expect(await workflow.remind()).toBe(remind);
    },
  );

  // Breaks if the hook stops reading the forms export, or reads another
  // session's open form.
  it('ChecklistHook_NoReminderWhileAFormIsOpen', async () => {
    const workflow = startSmallAndMedium();
    workflow.scriptTasks([]);
    await workflow.openS1();
    await workflow.agentEvent(skill('x:small', ''));
    await workflow.changeTasks([T1_PENDING]);
    await workflow.agentEvent({ type: 'turnStarted', at: 1 });
    await workflow.agentEvent(EDIT_STARTED);

    workflow.openForms.add('s1');
    const whileOpen = await workflow.remind();
    workflow.openForms.delete('s1');

    expect([whileOpen, await workflow.remind()]).toEqual([false, true]);
  });

  it('LedgerChange_TouchesTheTurnsList', async () => {
    const workflow = startSmallAndMedium();
    workflow.scriptTasks([]);
    await workflow.openS1();
    await workflow.agentEvent(skill('x:small', ''));
    await workflow.changeTasks([T1_PENDING]);
    await workflow.agentEvent({ type: 'turnStarted', at: 1 });
    await workflow.agentEvent(EDIT_STARTED);
    expect(await workflow.remind()).toBe(true);

    await workflow.changeTasks([T1_PENDING, T2_PENDING]);

    expect(await workflow.remind()).toBe(false);
  });

  it('SessionCleared_AfterTheHostIdMoved_StartsAClearRun', async () => {
    const workflow = startSmallAndMedium();
    workflow.scriptTasks([]);
    await workflow.openS1();
    await workflow.agentEvent(skill('x:small', ''));
    await workflow.changeTasks([T1_DONE, T2_PENDING]);
    workflow.scriptRun('clear', RUN_STARTED, '1970-01-01T00:16:40Z');
    workflow.scriptTasks([]);

    await workflow.emit('sessions.hostSessionChanged', session('s1', 'h2'));
    await workflow.clearConversation();

    expect(workflow.taskRuns().at(-1)).toEqual(
      runArgs('clear', '1970-01-01T00:16:40Z'),
    );
    expect(workflow.lastFlow()).toMatchObject({
      workflow: 'small',
      checklist: null,
      checklistReported: false,
      runStart: { label: 'clear', written: true },
    });
  });

  // Breaks: a switch never written, the re-read skipped or read before the
  // write, or a carry time other than the claim's.
  it('RunSwitch_AnotherWorkflowClaims_WritesTheRunThenShowsItsReRead', async () => {
    const workflow = startSmallAndMedium();
    workflow.scriptTasks([]);
    await workflow.openS1();
    workflow.scriptRun('Small', RUN_STARTED);
    await workflow.agentEvent(skill('x:small', ''));
    workflow.scriptRun('Medium', RUN_STARTED, '1970-01-01T00:16:41Z');
    workflow.scriptTasks([T1_PENDING]);
    const runsBefore = workflow.processes.runs.length;

    await workflow.agentEvent({ ...skill('x:medium', ''), at: 1_001_500 });

    const runsAfter = workflow.processes.runs.slice(runsBefore);
    expect(runsAfter.map(({ args }) => args)).toEqual([
      runArgs('Medium', '1970-01-01T00:16:41Z'),
      ['task', 'show', '--session', 's1', '--json'],
    ]);
    expect(workflow.lastFlow()).toMatchObject({
      checklist: [T1_SHOWN],
      runStart: {
        seq: 2,
        label: 'Medium',
        carrySince: 1_001_500,
        written: true,
      },
    });
  });

  // Breaks: a claim after a `/clear` that carries nothing from its turn.
  it('RunSwitch_AfterAClear_CarriesSinceTheTurnStart', async () => {
    const workflow = startSmallAndMedium();
    workflow.scriptTasks([]);
    await workflow.openS1();
    workflow.scriptRun('Small', RUN_STARTED);
    await workflow.agentEvent(skill('x:small', ''));
    workflow.scriptRun('clear', RUN_STARTED, '1970-01-01T00:16:40Z');
    await workflow.clearConversation();
    await workflow.agentEvent({ type: 'turnStarted', at: 1_001_500 });
    workflow.scriptRun('Medium', RUN_STARTED, '1970-01-01T00:16:41Z');

    await workflow.agentEvent(skill('x:medium', ''));

    expect(workflow.taskRuns().at(-1)).toEqual(
      runArgs('Medium', '1970-01-01T00:16:41Z'),
    );
    expect(workflow.lastFlow()?.runStart).toMatchObject({
      label: 'Medium',
      written: true,
    });
  });

  // Breaks: an edit gate that reads inside the write, folds nothing and denies
  // a list the agent just wrote.
  it('RunSwitch_GateRefreshDuringAWrite_ReadsTheNewRun', async () => {
    const workflow = startSmallAndMedium();
    workflow.scriptTasks([]);
    await workflow.openS1();
    const held = heldRun();
    workflow.scriptRun('Small', held.result);
    await workflow.agentEvent(skill('x:small', ''));
    workflow.scriptTasks([T1_PENDING]);
    const showRunsBefore = workflow.showRuns();

    const gate = workflow.hooks.get(CHECKLIST_HOOK)?.(session('s1', 'h1'), {
      mode: 'edit',
    });
    await settled();
    const showRunsInTheWrite = workflow.showRuns();
    held.release();

    expect(showRunsInTheWrite).toBe(showRunsBefore);
    expect(await gate).toMatchObject({ reported: true, items: [T1_SHOWN] });
  });

  // Breaks: a write that folds into a flow the session closed.
  it('RunSwitch_FlowClosedDuringAWrite_FoldsNothing', async () => {
    const workflow = startSmallAndMedium();
    workflow.scriptTasks([]);
    await workflow.openS1();
    const held = heldRun();
    workflow.scriptRun('Small', held.result);
    await workflow.agentEvent(skill('x:small', ''));
    await workflow.emit('sessions.ended', { sessionId: 's1' });

    held.release();
    await settled();

    expect(workflow.lastFlow()).toBeUndefined();
  });

  // Breaks: the turn's own tasks closed by the session's first claim.
  it('RunSwitch_FirstClaimOnTheChecklistFlow_CarriesSinceTheTurnStart', async () => {
    const workflow = startSmallAndMedium();
    workflow.scriptTasks([]);
    await workflow.openS1();
    await workflow.agentEvent({ type: 'turnStarted', at: 1_001_500 });
    workflow.scriptRun('Small', RUN_STARTED, '1970-01-01T00:16:41Z');

    await workflow.agentEvent(skill('x:small', ''));

    expect(workflow.taskRuns()).toEqual([
      runArgs('Small', '1970-01-01T00:16:41Z'),
    ]);
    expect(workflow.lastFlow()?.runStart?.written).toBe(true);
  });

  // Breaks: the edit gate let through on a new run with no task, or asking
  // again for a list the run already holds.
  it.each([
    { name: 'a task', reRead: [T1_PENDING], reported: true },
    { name: 'no task', reRead: [], reported: false },
  ])(
    'RunSwitch_ReRead_ReportsTheListOnlyWhenTheRunHoldsATask ($name)',
    async ({ reRead, reported }) => {
      const workflow = startSmallAndMedium();
      workflow.scriptTasks([]);
      await workflow.openS1();
      workflow.scriptRun('Small', RUN_STARTED);
      workflow.scriptTasks(reRead);

      await workflow.agentEvent(skill('x:small', ''));

      expect(workflow.lastFlow()?.checklistReported).toBe(reported);
    },
  );

  // Breaks: the app's own run write counted as the agent keeping its list, or
  // an agent change the write's window kept from folding never counted.
  it.each([
    {
      name: 'a task last changed before the turn',
      reRead: [T1_PENDING],
      remind: true,
    },
    {
      name: 'a task the agent added in the window',
      reRead: [
        T1_PENDING,
        {
          ...T2_PENDING,
          added: '1970-01-01T00:00:06Z',
          updated: '1970-01-01T00:00:06Z',
        },
      ],
      remind: false,
    },
  ])(
    'RunSwitch_ReRead_TouchesTheListOnlyForTheAgentsChange ($name)',
    async ({ reRead, remind }) => {
      const workflow = startSmallAndMedium();
      workflow.scriptTasks([]);
      await workflow.openS1();
      await workflow.agentEvent({ type: 'turnStarted', at: 5_000 });
      await workflow.agentEvent({
        ...EDIT_STARTED,
        toolUseId: 'b1',
        tool: 'Bash',
        summary: 'ls',
      });
      const held = heldRun();
      workflow.scriptRun('Small', held.result, '1970-01-01T00:00:05Z');
      await workflow.agentEvent(skill('x:small', ''));

      await workflow.changeTasks(reRead);
      const checklistInTheWindow = workflow.lastFlow()?.checklist;
      held.release();
      await settled();

      expect(checklistInTheWindow).toBeNull();
      expect(workflow.lastFlow()?.runStart?.written).toBe(true);
      expect(await workflow.remind()).toBe(remind);
    },
  );

  // Breaks: a failed run write that lets intake's earlier run, done items
  // included, fold back as the new run's list and pass the edit gate.
  it('RunSwitch_WriteFailed_ALedgerReadShowsOnlyTheCarriedTasks', async () => {
    const workflow = startSmallAndMedium();
    workflow.scriptTasks([]);
    await workflow.openS1();
    workflow.scriptRun('Small', RUN_STARTED);
    await workflow.agentEvent(skill('x:small', ''));
    workflow.scriptRun('Medium', RUN_FAILED, '1970-01-01T00:00:10Z');
    await workflow.agentEvent({ ...skill('x:medium', ''), at: 10_500 });

    await workflow.changeTasks([
      T1_DONE,
      { ...T2_PENDING, added: '1970-01-01T00:00:10Z' },
    ]);

    expect(workflow.lastFlow()).toMatchObject({
      runStart: { label: 'Medium', written: false },
      checklist: [{ id: 'T2', text: 'b', done: false, running: false }],
    });
  });

  // Breaks: a replayed claim folded before the manager part set the row's
  // base.
  it('HoldFoldsUntil_AReplayedClaimBeforeTheBase_FoldsUnderTheBase', async () => {
    const workflow = startSmallAndMedium();
    let releaseHold: () => void = () => undefined;
    workflow.exported().holdFoldsUntil(
      new Promise<void>((resolve) => {
        releaseHold = resolve;
      }),
    );
    workflow.scriptTasks([]);
    workflow.scriptRun('Small', RUN_STARTED);
    await workflow.openS1();
    await workflow.agentEvent(skill('x:small', ''), 'h1', true);

    workflow.exported().setBase('s1', MANAGING);
    releaseHold();
    await settled();

    expect(workflow.taskRuns()).toEqual([runArgs('Small')]);
    expect(workflow.lastFlow()).toMatchObject({
      base: MANAGING,
      workflow: 'small',
    });
  });

  // Breaks: a switch decided before a restart and never written.
  it('RunSwitch_SavedUnwrittenRun_WritesItAtOpen', async () => {
    const workflow = startSmallAndMedium({
      data: await savedFlowData({
        runStart: {
          seq: 3,
          label: 'Small',
          kind: 'workflow',
          carrySince: 1_000,
          written: false,
        },
      }),
    });
    workflow.scriptTasks([]);
    workflow.scriptRun('Small', RUN_STARTED, '1970-01-01T00:00:01Z');

    await workflow.openS1();

    expect(workflow.taskRuns()).toEqual([
      runArgs('Small', '1970-01-01T00:00:01Z'),
    ]);
    expect(workflow.lastFlow()?.runStart).toMatchObject({
      seq: 3,
      written: true,
    });
  });

  // Breaks: a manager's claim that writes no run, or a manager's ledger closed
  // by a clear.
  it('RunSwitch_FlowWithABase_WritesTheClaimsRunAndNoClearRun', async () => {
    const workflow = startSmallAndMedium();
    workflow.scriptTasks([]);
    workflow.scriptRun('Small', RUN_STARTED);
    await workflow.openS1();
    workflow.exported().setBase('s1', MANAGING);

    await workflow.agentEvent(skill('x:small', ''));
    await workflow.clearConversation();

    expect(workflow.taskRuns()).toEqual([runArgs('Small')]);
  });

  it('StepTool_LaunchedHeadlessTurnedOffBeforeTheFirstCall_OffNoteOnTheFirstResult', async () => {
    const workflow = startSmallAndMedium();
    workflow.setLaunchedHeadless(true);
    await workflow.openS1();
    await workflow.agentEvent(skill('x:small', ''));

    const results = [
      await workflow.callStepTool('s1', 'build'),
      await workflow.callStepTool('s1', 'build'),
    ];

    expect(results.map((result) => result.content[0].text)).toEqual([
      `Step set to build.\n${HEADLESS_OFF_NOTE}`,
      'Step set to build.',
    ]);
  });

  it('StepTool_HeadlessTurnsOff_OffNoteOnTheNextResultOnly', async () => {
    const workflow = startSmallAndMedium();
    await workflow.openS1();
    await workflow.agentEvent(skill('x:small', ''));
    workflow.setHeadless(true);
    const whileOn = await workflow.callStepTool('s1', 'build');
    workflow.setHeadless(false);

    const results = [
      await workflow.callStepTool('s1', 'build'),
      await workflow.callStepTool('s1', 'build'),
    ];

    expect(whileOn.content[0].text).toContain(HEADLESS_NOTE);
    expect(results.map((result) => result.content[0].text)).toEqual([
      `Step set to build.\n${HEADLESS_OFF_NOTE}`,
      'Step set to build.',
    ]);
  });

  it('Start_AddsTheSessionNote', () => {
    const workflow = startWorkflowPart();

    expect(workflow.instructions).toEqual([SESSION_NOTE]);
  });

  it('Start_ContributesTheStepTool', () => {
    const workflow = startSmallAndMedium();

    expect(
      workflow.contributions.map(({ tools, options }) => ({
        tools: tools.map((t) => t.name),
        options,
      })),
    ).toEqual(
      expect.arrayContaining([
        {
          tools: [SET_WORKFLOW_STEP_TOOL],
          options: {
            mainAgentOnly: true,
            offline: { [SET_WORKFLOW_STEP_TOOL]: WORKFLOW_OFFLINE_ANSWER },
            turnRoles: { [SET_WORKFLOW_STEP_TOOL]: 'reports' },
          },
        },
      ]),
    );
  });

  it('stepTool_StageAddedByAPlugin_JoinsTheToolUntilDisposed', async () => {
    const workflow = startSmallAndMedium();
    const stepsOfferedByWorkflow = () => {
      const definition = workflow.contributions
        .flatMap(({ tools }) => tools)
        .find((tool) => tool.name === SET_WORKFLOW_STEP_TOOL) as ToolDefinition;
      return (
        definition.inputSchema as {
          properties: { step: { enum: string[] } };
        }
      ).properties.step.enum;
    };
    const contributionsAtStart = workflow.contributions.length;
    expect(stepsOfferedByWorkflow()).not.toContain('extra');

    const added = workflow.exported().addWorkflow(
      stubWorkflow({
        stages: [
          {
            id: 'extra',
            order: 23,
            reportedAs: 'extra',
            enter: (_flow, signal) =>
              signal.type === 'stepReported' && signal.step === 'extra'
                ? 'extra'
                : null,
          },
        ],
      }),
    );

    expect(workflow.contributions).toHaveLength(contributionsAtStart);
    expect(stepsOfferedByWorkflow()).toContain('extra');
    expect(
      workflow.contributions
        .filter(({ tools }) =>
          tools.some((tool) => tool.name === SET_WORKFLOW_STEP_TOOL),
        )
        .map(({ options }) => options),
    ).toEqual([
      {
        mainAgentOnly: true,
        offline: { [SET_WORKFLOW_STEP_TOOL]: WORKFLOW_OFFLINE_ANSWER },
        turnRoles: { [SET_WORKFLOW_STEP_TOOL]: 'reports' },
      },
    ]);
    await workflow.openS1();
    await workflow.agentEvent(skill('x:stub', ''));
    await workflow.callStepTool('s1', 'extra');
    expect(workflow.lastFlow()?.stage).toBe('extra');

    added.dispose();
    expect(stepsOfferedByWorkflow()).not.toContain('extra');
  });

  it('stepTool_LastReportableWorkflowDisposed_LeavesNoTool', () => {
    const workflow = startWorkflowPart();
    const added = workflow.exported().addWorkflow(
      stubWorkflow({
        stages: [
          { id: 'extra', order: 0, reportedAs: 'extra', enter: () => null },
        ],
      }),
    );
    const toolNames = () =>
      workflow.contributions.flatMap(({ tools }) => tools.map((t) => t.name));
    expect(toolNames()).toContain(SET_WORKFLOW_STEP_TOOL);

    added.dispose();

    expect(toolNames()).toEqual([]);
  });

  it('savedFlowInAStageNoLongerRegistered_OpensAndFoldsWithoutThrowing', async () => {
    const data = await savedFlowData({ stage: 'feature' });
    const workflow = startWorkflowPart({ data });
    workflow.exported().addWorkflow(
      stubWorkflow({
        stages: [
          {
            id: 'scope',
            order: 0,
            enter: (_flow, signal) =>
              startsSkill(signal, 'x:stub') ? 'scope' : null,
          },
        ],
      }),
    );

    await workflow.openS1();
    await workflow.agentEvent({ type: 'turnEnded', at: AFTER_SAVE });
    expect(workflow.lastFlow()?.stage).toBe('feature');

    await workflow.agentEvent(skill('x:stub', ''));
    expect(workflow.lastFlow()?.stage).toBe('scope');
  });

  it.each([
    { state: 'fresh start', act: () => Promise.resolve() },
    {
      state: 'a stub flow open',
      act: async (harness: MainPartHarness<typeof workflowManifest>) => {
        harness.emit('chat.sessionOpened', {
          sessionId: 's1',
          profileDir: '~/.c',
          hostSessionId: 'h1',
          projectDir: '/r',
          profile: 'personal',
          origin: 'new',
        });
        await settled();
        harness.emit('chat.agentEvent', {
          sessionId: 's1',
          profileDir: '~/.claude',
          hostSessionId: 'h1',
          event: skill('x:stub', ''),
        });
        await settled();
      },
    },
  ])(
    'stop_LeavesNoLiveRegistration_AndWritesNothing ($state)',
    async ({ act }) => {
      const { engine: harness } = startEngineMainPart();
      const exported = harness
        .started()
        .exports?.(createRegistrations()) as WorkflowMainExports;
      exported.addWorkflow(stubWorkflow());
      await act(harness);
      expect(harness.counts().registrations).toBeGreaterThan(0);
      const savedAtStop = await readIfPresent(harness.files, FLOWS_PATH);

      await harness.stop();
      await settled();

      expect(harness.counts()).toEqual(noCounts);
      expect(await readIfPresent(harness.files, FLOWS_PATH)).toBe(savedAtStop);
    },
  );

  it('stopThenStart_StartsAgain', async () => {
    const { engine: harness } = startEngineMainPart();

    await harness.restart();
    await settled();

    expect([...harness.state.read(workflowFlowsSlot, 'test').all()]).toEqual(
      [],
    );
  });

  it.each<{
    name: string;
    row: Partial<SessionRow>;
    chatProfile: string | null;
    opens: boolean;
  }>([
    {
      name: 'a row chat holds',
      row: { hostSessionId: 'h1', projectDir: '/p' },
      chatProfile: 'personal',
      opens: true,
    },
    {
      name: 'a row chat does not hold',
      row: { hostSessionId: 'h1', projectDir: '/p' },
      chatProfile: null,
      opens: false,
    },
    {
      name: 'a row with no host id',
      row: { projectDir: '/p' },
      chatProfile: 'personal',
      opens: false,
    },
    {
      name: "a profile not in chat's settings",
      row: { hostSessionId: 'h1', projectDir: '/p' },
      chatProfile: 'gone',
      opens: false,
    },
  ])(
    'restart_RowAlreadyOpen_OpensItsSavedFlowAsTheEventsWould ($name)',
    async ({ row, chatProfile, opens }) => {
      const { engine: harness } = startEngineMainPart();
      const exportsNow = () =>
        harness
          .started()
          .exports?.(createRegistrations()) as WorkflowMainExports;
      exportsNow().addWorkflow(stubWorkflow());
      emitOpenS1(harness);
      await settled();
      harness.emit('chat.agentEvent', {
        sessionId: 's1',
        profileDir: '~/.c',
        hostSessionId: 'h1',
        event: skill('x:stub', ''),
        replayed: false,
      });
      await settled();
      harness.state.publish(sessionsRowsSlot).set('s1', sessionRow('s1', row));
      if (chatProfile !== null) {
        harness.state
          .publish(chatSessionSlot)
          .set('s1', chatHeld('s1', chatProfile));
      }

      await harness.restart();
      await settled();

      expect(exportsNow().flowOf('s1')).toEqual(
        opens
          ? expect.objectContaining({
              sessionId: 's1',
              projectDir: '/p',
              workflow: 'stub',
            })
          : null,
      );
    },
  );

  it.each<{ name: string; eventFirst: boolean }>([
    { name: "the events before the start's open", eventFirst: true },
    { name: "the events after the start's open", eventFirst: false },
  ])(
    'start_OpenEventsMeetTheStartsOpen_OpensOnce ($name)',
    async ({ eventFirst }) => {
      const { engine: harness } = startEngineMainPart();
      const opened: string[] = [];
      const exported = harness
        .started()
        .exports?.(createRegistrations()) as WorkflowMainExports;
      exported.observe({
        folded: () => undefined,
        opened: (flow) => opened.push(flow.sessionId),
        closed: () => undefined,
        replaying: () => undefined,
      });
      harness.state
        .publish(sessionsRowsSlot)
        .set('s1', sessionRow('s1', { hostSessionId: 'h1', projectDir: '/p' }));
      harness.state
        .publish(chatSessionSlot)
        .set('s1', chatHeld('s1', 'personal'));

      if (eventFirst) {
        emitOpenS1(harness);
        harness.ready();
      } else {
        harness.ready();
        emitOpenS1(harness);
      }
      await settled();

      expect(opened).toEqual(['s1']);
    },
  );

  it('dispose_WriteStillPending_ResolvesOnceItLands', async () => {
    const files = createMemoryFiles();
    let landWrites = () => undefined as void;
    const writesLand = new Promise<void>((land) => {
      landWrites = land;
    });
    const data: MemoryFiles = {
      ...files,
      write: async (path, text) => {
        await writesLand;
        await files.write(path, text);
      },
    };
    const workflow = startWorkflowPart({ data });
    await workflow.openS1();
    let isDisposed = false;

    const disposing = workflow.dispose().then(() => {
      isDisposed = true;
    });
    await settled();
    const disposedBeforeTheWrite = isDisposed;
    landWrites();
    await disposing;

    expect(disposedBeforeTheWrite).toBe(false);
    expect(await readIfPresent(files, FLOWS_FILE)).toContain('"h1"');
  });

  it('exports_ConsumerDisposed_FreesTheWorkflowId', () => {
    const { engine: harness } = startEngineMainPart();
    const exportsFor = (consumer: ReturnType<typeof createRegistrations>) =>
      harness.started().exports?.(consumer) as WorkflowMainExports;
    const consumerA = createRegistrations();
    exportsFor(consumerA).addWorkflow(stubWorkflow());

    consumerA.dispose();

    expect(() =>
      exportsFor(createRegistrations()).addWorkflow(stubWorkflow()),
    ).not.toThrow();
  });

  it('addWorkflow_StagesOutOfOrder_AsksThemByOrderWithTiesInArrayOrder', async () => {
    const answers = (id: string, order: number) => ({
      id,
      order,
      enter: () => id,
    });
    const workflow = startWorkflowPart();
    workflow.exported().addWorkflow(
      stubWorkflow({
        stages: [
          answers('late', 20),
          answers('tied', 10),
          answers('tied2', 10),
        ],
      }),
    );
    await workflow.openS1();

    await workflow.agentEvent(skill('x:stub', ''));

    expect(workflow.lastFlow()?.stage).toBe('tied');
  });

  it.each<{
    name: string;
    events: (AgentEvent | typeof CLEARED)[];
    replayed: boolean;
    unclaimedWork: boolean;
    flagged?: boolean;
  }>([
    {
      name: 'UnclaimedWork_LiveTurnWithWork_SetsAndPushes',
      events: [
        { type: 'turnStarted', at: 1 },
        USAGE,
        { type: 'turnEnded', at: 1 },
      ],
      replayed: false,
      unclaimedWork: true,
    },
    {
      name: 'UnclaimedWork_NoRegisteredWorkflowFlagsIt_StaysFalse',
      events: [
        { type: 'turnStarted', at: 1 },
        USAGE,
        { type: 'turnEnded', at: 1 },
      ],
      replayed: false,
      unclaimedWork: false,
      flagged: false,
    },
    {
      name: 'UnclaimedWork_LiveTurnWithNoWork_StaysFalse',
      events: [
        { type: 'turnStarted', at: 1 },
        { type: 'turnEnded', at: 1 },
      ],
      replayed: false,
      unclaimedWork: false,
    },
    {
      name: 'UnclaimedWork_ClearedMidTurn_ForgetsTheWork',
      events: [
        { type: 'turnStarted', at: 1 },
        USAGE,
        CLEARED,
        { type: 'turnEnded', at: 1 },
      ],
      replayed: false,
      unclaimedWork: false,
    },
    {
      name: 'UnclaimedWork_ReplayedTurn_StaysFalse',
      events: [
        { type: 'turnStarted', at: 1 },
        USAGE,
        { type: 'turnEnded', at: 1 },
      ],
      replayed: true,
      unclaimedWork: false,
    },
    {
      name: 'UnclaimedWork_SessionEnded_Sets',
      events: [
        { type: 'turnStarted', at: 1 },
        USAGE,
        { type: 'sessionEnded', at: 1 },
      ],
      replayed: false,
      unclaimedWork: true,
    },
  ])('$name', async ({ events, replayed, unclaimedWork, flagged = true }) => {
    const workflow = startWorkflowPart();
    workflow
      .exported()
      .addWorkflow(finishingWorkflow({ flagsUnclaimedWork: flagged }));
    await workflow.openS1();

    let hostSessionId = 'h1';
    for (const event of events) {
      if (event === CLEARED) {
        hostSessionId = 'h2';
        await workflow.emit(
          'sessions.hostSessionChanged',
          session('s1', hostSessionId),
        );
      } else {
        await workflow.agentEvent(event, hostSessionId, replayed);
      }
    }

    expect(workflow.lastFlow()).toMatchObject({
      unclaimedWork,
      workflow: CHECKLIST_WORKFLOW_ID,
    });
  });

  // Breaks: a finished run kept through new work, or a new run started by a
  // read, a shell call, a replay or work on a run that finished mid-turn.
  it.each<{
    name: string;
    finishedBeforeTheTurn: boolean;
    events: AgentEvent[];
    replayed?: boolean;
    expected: Partial<SessionFlow>;
  }>([
    {
      name: 'an edit on a finished run starts a new run',
      finishedBeforeTheTurn: true,
      events: [EDIT_STARTED],
      expected: {
        workflow: CHECKLIST_WORKFLOW_ID,
        stage: CHECKLIST_STAGE,
        runStart: {
          seq: 2,
          label: 'new work',
          kind: 'workflow',
          carrySince: TURN_START,
          written: true,
        },
      },
    },
    {
      name: 'a read only keeps it finished',
      finishedBeforeTheTurn: true,
      events: [{ ...EDIT_STARTED, tool: 'Read', readsOnly: true }],
      expected: { workflow: 'stub', stage: 'done' },
    },
    {
      name: 'a shell call only keeps it finished',
      finishedBeforeTheTurn: true,
      events: [{ ...EDIT_STARTED, tool: 'Bash' }],
      expected: { workflow: 'stub', stage: 'done' },
    },
    {
      name: 'work after a finish mid-turn keeps it finished',
      finishedBeforeTheTurn: false,
      events: [{ ...EDIT_STARTED, tool: 'Bash' }, EDIT_STARTED],
      expected: { workflow: 'stub', stage: 'done' },
    },
    {
      name: 'a replayed turn keeps it finished',
      finishedBeforeTheTurn: true,
      events: [EDIT_STARTED],
      replayed: true,
      expected: { workflow: 'stub', stage: 'done' },
    },
    {
      name: 'a main-agent file write alone starts a new run',
      finishedBeforeTheTurn: true,
      events: [
        { type: 'fileWritten', at: 6_000, agentId: 'main', path: '/r/a.ts' },
      ],
      expected: {
        workflow: CHECKLIST_WORKFLOW_ID,
        stage: CHECKLIST_STAGE,
        runStart: {
          seq: 2,
          label: 'new work',
          kind: 'workflow',
          carrySince: TURN_START,
          written: true,
        },
      },
    },
  ])(
    'workResumed_FoldsOnlyAtTheFirstWorkOfATurnStartedFinished ($name)',
    async ({ finishedBeforeTheTurn, events, replayed = false, expected }) => {
      const workflow = startWorkflowPart();
      workflow.exported().addWorkflow(finishingWorkflow());
      workflow.scriptTasks([]);
      workflow.scriptRun('Stub', RUN_STARTED);
      workflow.scriptRun('new work', RUN_STARTED, '1970-01-01T00:00:05Z');
      await workflow.openS1();
      await workflow.agentEvent(skill('x:stub', ''));
      if (finishedBeforeTheTurn) {
        workflow.exported().signal('s1', FINISH, 'live');
      }
      const turnStarted: AgentEvent = { type: 'turnStarted', at: TURN_START };
      await workflow.agentEvent(turnStarted, 'h1', replayed);
      if (!finishedBeforeTheTurn) {
        workflow.exported().signal('s1', FINISH, 'live');
      }

      for (const event of events) {
        await workflow.agentEvent(event, 'h1', replayed);
      }

      expect(workflow.lastFlow()).toMatchObject(expected);
    },
  );

  // Breaks: a base set before the row opens lost, as no flow held it yet.
  it('setBase_BeforeTheFlowOpens_AppliesWhenItOpens', async () => {
    const workflow = startWorkflowPart();

    workflow.exported().setBase('s1', MANAGING);
    await workflow.openS1();

    expect(workflow.lastFlow()?.base).toEqual(MANAGING);
  });

  // Breaks: a base set before flows.json loads lost, or the loaded run
  // replaced by a new flow.
  it('setBase_BeforeFlowsLoad_AppliesToTheLoadedFlow', async () => {
    const workflow = startWorkflowPart({
      data: await savedFlowData({ stage: 'scope' }),
    });

    workflow.exported().setBase('s1', MANAGING);
    await workflow.openS1();

    expect(workflow.lastFlow()).toMatchObject({
      workflow: 'stub',
      stage: 'scope',
      base: MANAGING,
    });
  });

  // Breaks: a null that leaves the base on the open flow, or kept to fold
  // into the flow when it opens.
  it.each([
    { name: 'on an open flow', opensFirst: true },
    { name: 'before the flow opens', opensFirst: false },
  ])('setBase_Null_TakesItOff ($name)', async ({ opensFirst }) => {
    const workflow = startWorkflowPart();
    if (opensFirst) {
      await workflow.openS1();
    }
    workflow.exported().setBase('s1', MANAGING);

    workflow.exported().setBase('s1', null);
    await workflow.openS1();

    expect(workflow.lastFlow()?.base).toBeNull();
  });

  // Breaks: a base kept for a session whose flow went, so the next flow under
  // that id opens on a stale base.
  it.each(FLOW_ENDS)(
    'setBase_ClosedRow_DropsTheEntry ($name)',
    async ({ end }) => {
      const workflow = startWorkflowPart({ selfTest: true });
      await workflow.openS1();
      workflow.exported().setBase('s1', MANAGING);

      await end(workflow);
      await workflow.openS1();

      expect(workflow.lastFlow()?.base).toBeNull();
    },
  );

  it.each(FLOW_ENDS)('TurnWork_ForgottenOnEnd ($name)', async ({ end }) => {
    const workflow = startWorkflowPart({ selfTest: true });
    await workflow.openS1();
    await workflow.agentEvent({ type: 'turnStarted', at: 1 });
    await workflow.agentEvent(USAGE);

    await end(workflow);
    await workflow.openS1();
    await workflow.agentEvent({ type: 'turnEnded', at: 1 });

    expect(workflow.lastFlow()?.unclaimedWork).toBe(false);
  });

  it.each<{
    name: string;
    event: AgentEvent;
    replayed: boolean;
    origin: string;
    whole: boolean;
    changes: boolean;
  }>([
    {
      name: 'a live signal that changes nothing',
      event: { type: 'turnEnded', at: AFTER_SAVE },
      replayed: false,
      origin: 'live',
      whole: true,
      changes: false,
    },
    {
      name: 'a replayed event past the save',
      event: { type: 'turnStarted', at: AFTER_SAVE },
      replayed: true,
      origin: 'replay',
      whole: true,
      changes: true,
    },
    {
      name: 'a replayed event at the save',
      event: { type: 'turnStarted', at: SAVED_AT },
      replayed: true,
      origin: 'replay',
      whole: false,
      changes: true,
    },
    {
      name: 'a replayed turn end at the save over a flow with no turn',
      event: { type: 'turnEnded', at: SAVED_AT },
      replayed: true,
      origin: 'replay',
      whole: false,
      changes: false,
    },
  ])(
    'Observer_Folded ($name)',
    async ({ event, replayed, origin, whole, changes }) => {
      const data = await savedFlowData({ stage: 'build' });
      const workflow = startWorkflowPart({ data });
      const folded: FoldEvent[] = [];
      workflow.exported().observe({
        folded: (fold) => folded.push(fold),
        opened: () => undefined,
        closed: () => undefined,
        replaying: () => undefined,
      });
      await workflow.openS1();

      await workflow.agentEvent(event, 'h1', replayed);

      expect(folded).toHaveLength(1);
      expect(folded[0]).toMatchObject({ sessionId: 's1', origin, whole });
      expect(folded[0].after === folded[0].before).toBe(!changes);
    },
  );

  it('Observer_Members', async () => {
    const workflow = startWorkflowPart({ selfTest: true });
    const calls: unknown[] = [];
    workflow.exported().observe({
      folded: ({ whole }) => calls.push(['folded', whole]),
      opened: (flow) => calls.push(['opened', flow.sessionId]),
      closed: (sessionId) => calls.push(['closed', sessionId]),
      replaying: (sessionId) => calls.push(['replaying', sessionId]),
    });

    await workflow.openS1();
    await workflow.agentEvent({ type: 'turnStarted', at: 1 }, 'h1', true);
    await workflow.emit('sessions.ended', { sessionId: 's1' });
    await workflow.openS1();
    workflow.exported().selfTestHooks?.forgetFlows('/r');

    expect(calls).toEqual([
      ['opened', 's1'],
      ['replaying', 's1'],
      ['folded', true],
      ['closed', 's1'],
      ['opened', 's1'],
      ['closed', 's1'],
    ]);
  });

  // A session chat keeps through its own restart gets no `sessions.connected`.
  it('sessionOpened_WithNoConnected_OpensUnderItsHostAndFolder', async () => {
    const workflow = startWorkflowPart();
    const opened: SessionFlow[] = [];
    workflow.exported().observe({
      folded: () => undefined,
      opened: (flow) => opened.push(flow),
      closed: () => undefined,
      replaying: () => undefined,
    });

    await workflow.emit('chat.sessionOpened', {
      sessionId: 's7',
      profileDir: '~/.c',
      hostSessionId: 'h-kept',
      projectDir: '/kept',
      profile: 'personal',
      origin: 'restored',
    });

    expect(opened).toMatchObject([{ sessionId: 's7', projectDir: '/kept' }]);
    const saved = JSON.parse(await workflow.data.read(FLOWS_FILE)) as {
      flows: { hostSessionId: string }[];
    };
    expect(saved.flows.map((entry) => entry.hostSessionId)).toEqual(['h-kept']);
  });

  // The engine over a store whose harnesses declare `personal` and the demo
  // harness's profile, so only the demo guard keeps a demo row's flow shut.
  function startWithDemoHarness() {
    const state = createSlotStore(() => undefined);
    const harnesses = state.publish(coreAgentHarnessesSlot);
    harnesses.set(
      'claude',
      harnessInfo({ profiles: [{ name: 'personal', configDir: '~/.c' }] }),
    );
    harnesses.set(
      DEMO_HARNESS_ID,
      harnessInfo({ profiles: [{ name: DEMO_PROFILE, configDir: '/demo' }] }),
    );
    return startMainPart(workflowMainPart, {
      state,
      dependencies: [
        FAKE_SESSIONS,
        FAKE_CHAT,
        FAKE_CONTRIBUTIONS,
        FAKE_MAILBOX,
        fakeDependency(formsMainKey, () => ({ hasOpenForm: () => false })),
      ],
    });
  }

  // Breaks: a demo session writing the user's flows.json, or a user's own
  // profile named `demo` losing its flows.
  it.each<{
    name: string;
    entry: 'sessionOpened' | 'openRowsAlreadyOpen';
    profile: string;
    isDemo: boolean;
    opens: boolean;
  }>([
    {
      name: 'sessionOpened_Ephemeral_OpensNoFlow',
      entry: 'sessionOpened',
      profile: DEMO_PROFILE,
      isDemo: true,
      opens: false,
    },
    {
      name: 'sessionOpened_EphemeralOnOtherProfile_OpensNoFlow',
      entry: 'sessionOpened',
      profile: 'personal',
      isDemo: true,
      opens: false,
    },
    {
      name: 'openRowsAlreadyOpen_DemoHarness_OpensNoFlow',
      entry: 'openRowsAlreadyOpen',
      profile: DEMO_PROFILE,
      isDemo: true,
      opens: false,
    },
    {
      name: 'openRowsAlreadyOpen_OtherHarnessOnDemoProfile_OpensFlow',
      entry: 'openRowsAlreadyOpen',
      profile: DEMO_PROFILE,
      isDemo: false,
      opens: true,
    },
    {
      name: 'sessionOpened_OtherProfile_OpensFlow',
      entry: 'sessionOpened',
      profile: 'personal',
      isDemo: false,
      opens: true,
    },
  ])('$name', async ({ entry, profile, isDemo, opens }) => {
    const harness = startWithDemoHarness();
    if (entry === 'sessionOpened') {
      harness.emit('chat.sessionOpened', {
        sessionId: 's1',
        profileDir: '~/.c',
        hostSessionId: 'h1',
        projectDir: '/p',
        profile,
        origin: 'new',
        ...(isDemo ? { ephemeral: true as const } : {}),
      });
    } else {
      harness.state
        .publish(sessionsRowsSlot)
        .set('s1', sessionRow('s1', { hostSessionId: 'h1', projectDir: '/p' }));
      harness.state.publish(chatSessionSlot).set('s1', {
        ...chatHeld('s1', profile),
        harness: isDemo ? DEMO_HARNESS_ID : 'claude',
      });
      harness.ready();
    }
    await settled();

    const exported = harness
      .started()
      .exports?.(createRegistrations()) as WorkflowMainExports;
    const saved = await readIfPresent(harness.files, FLOWS_PATH);
    expect({
      holdsFlow: exported.flowOf('s1') !== null,
      wroteFlows: saved !== null,
    }).toEqual({ holdsFlow: opens, wroteFlows: opens });
  });

  it('changes no flow on an event heard after the part is disposed', async () => {
    const workflow = startWorkflowPart();
    const closed: string[] = [];
    workflow.exported().observe({
      folded: () => undefined,
      opened: () => undefined,
      closed: (sessionId) => closed.push(sessionId),
      replaying: () => undefined,
    });
    await workflow.openS1();
    const before = workflow.exported().flowOf('s1');

    await workflow.dispose();
    await workflow.agentEvent({ type: 'turnStarted', at: 1 });
    await workflow.emit('sessions.ended', { sessionId: 's1' });

    expect(workflow.exported().flowOf('s1')).toBe(before);
    expect(closed).toEqual([]);
  });

  it('Observer_Disposed_HearsNothing', async () => {
    const workflow = startWorkflowPart();
    const opened: string[] = [];
    const observer = workflow.exported().observe({
      folded: () => undefined,
      opened: (flow) => opened.push(flow.sessionId),
      closed: () => undefined,
      replaying: () => undefined,
    });

    observer.dispose();
    await workflow.openS1();

    expect(opened).toEqual([]);
  });

  it.each<{ origin: 'live' | 'observed'; stamped: boolean }>([
    { origin: 'observed', stamped: false },
    { origin: 'live', stamped: true },
  ])('Exports_Signal_StampsOnlyLive ($origin)', async ({ origin, stamped }) => {
    const workflow = startWorkflowPart();
    await workflow.openS1();
    const signal: WorkflowSignal = { type: 'turnStarted', at: 1 };
    const savedBefore = await workflow.savedAt();
    workflow.time.advance(5);

    workflow.exported().signal('s1', signal, origin);

    expect(await workflow.savedAt()).toBe(stamped ? START + 5 : savedBefore);
  });

  it('RunLog_SpendAfterTheStep', async () => {
    const workflow = startWorkflowPart();
    workflow.exported().addWorkflow(finishingWorkflow());
    await workflow.openS1();
    await workflow.agentEvent(skill('x:stub', ''));
    await workflow.agentEvent(spent(1));

    workflow.exported().signal('s1', FINISH, 'live');
    await workflow.agentEvent(spent(2));

    expect(await runLogLines(workflow)).toMatchObject([{ costUsd: 1 }]);
  });

  it('RunMeter_BaselineAtClaim', async () => {
    const workflow = startSmallAndMedium();
    workflow.exported().addWorkflow(
      finishingWorkflow({
        order: 30,
        claims: (signal) => startsSkill(signal, 'x:medium-up'),
      }),
    );
    await workflow.openS1();
    workflow.setActiveTime(activeFor(3000));
    await workflow.agentEvent(spent(1));
    await workflow.agentEvent(skill('x:small', ''));
    workflow.setActiveTime(activeFor(4000));
    await workflow.agentEvent(skill('x:medium-up', ''));
    workflow.setActiveTime(activeFor(5000));
    await workflow.agentEvent(spent(2));

    workflow.exported().signal('s1', FINISH, 'live');

    expect(await runLogLines(workflow)).toMatchObject([
      { activeMs: 2000, costUsd: 1, movedUpFrom: 'small' },
    ]);
  });

  it('RunMeter_NoteKeepsTheLargest', async () => {
    const workflow = startWorkflowPart();
    workflow.exported().addWorkflow(finishingWorkflow());
    await workflow.openS1();
    await workflow.agentEvent(skill('x:stub', ''));
    workflow.setActiveTime(activeFor(4000));
    await workflow.agentEvent(spent(1));
    workflow.setActiveTime(activeFor(0));
    await workflow.agentEvent({ type: 'turnStarted', at: 1 });
    await workflow.emit('sessions.hostSessionChanged', session('s1', 'h2'));
    workflow.setActiveTime(activeFor(1500));
    await workflow.agentEvent(spent(1), 'h2');

    workflow.exported().signal('s1', FINISH, 'live');

    expect(await runLogLines(workflow)).toMatchObject([{ activeMs: 5500 }]);
  });

  it('hostSessionChanged_Carried_KeepsTheFlow', async () => {
    const workflow = await startMidRun();
    const before = workflow.lastFlow();

    await workflow.emit('sessions.hostSessionChanged', carriedTo('h2'));

    expect(before).toMatchObject({
      workflow: 'stub',
      stage: 'second',
      checklist: [{ id: 'T1' }],
    });
    expect(workflow.lastFlow()).toEqual({ ...before, reloadsDue: ['x:stub'] });
    expect(workflow.taskRuns()).toEqual([]);
    expect(await savedHosts(workflow)).toEqual(['h1', 'h2']);
  });

  it('hostSessionChanged_CarriedThenUndone_KeepsTheFlow', async () => {
    const workflow = await startMidRun();
    const before = workflow.lastFlow();

    await workflow.emit('sessions.hostSessionChanged', carriedTo('h2'));
    await workflow.emit('sessions.hostSessionChanged', carriedTo('h1'));

    expect(workflow.lastFlow()).toEqual(before);
    expect(await savedHosts(workflow)).toEqual(['h1']);
  });

  it('hostSessionChanged_Carried_KeepsApprovalStopAndStaleListGate', async () => {
    const workflow = startSmallAndMedium();
    workflow.scriptTasks([]);
    await workflow.openS1();
    await workflow.agentEvent(skill('x:small', ''));
    await workflow.changeTasks([T1_PENDING]);
    await workflow.agentEvent({ type: 'turnStarted', at: 1 });
    await workflow.agentEvent({
      type: 'fileWritten',
      at: 10_000,
      agentId: 'main',
      path: '/r/a.ts',
    });
    const ask = (hook: string, hostSessionId: string, request: unknown) =>
      workflow.hooks.get(hook)?.(session('s1', hostSessionId), request);
    await ask(APPROVAL_STOP_HOOK, 'h1', { mode: 'denied', tool: 'Bash' });
    const staleBefore = await ask(STALE_LIST_GATE_HOOK, 'h1', { mode: 'stop' });

    await workflow.emit('sessions.hostSessionChanged', carriedTo('h2'));

    expect(await ask(APPROVAL_STOP_HOOK, 'h2', { mode: 'stop' })).toEqual({
      remind: true,
      text: approvalReminderText(['Bash']),
    });
    expect([
      staleBefore,
      await ask(STALE_LIST_GATE_HOOK, 'h2', { mode: 'stop' }),
    ]).toMatchObject([
      { remind: true, text: expect.stringContaining('blocked 1 of 2') },
      { remind: true, text: expect.stringContaining('blocked 2 of 2') },
    ]);
  });

  it('RunLog_CarriedRun_SumsBothProcesses', async () => {
    const workflow = startWorkflowPart();
    workflow.exported().addWorkflow(finishingWorkflow());
    await workflow.openS1();
    await workflow.agentEvent(skill('x:stub', ''));
    workflow.setActiveTime(activeFor(4000));
    await workflow.agentEvent(spent(2));
    await workflow.emit('sessions.hostSessionChanged', carriedTo('h2'));
    workflow.setActiveTime(activeFor(5500));
    await workflow.agentEvent(spent(3), 'h2');

    workflow.exported().signal('s1', FINISH, 'live');

    expect(await runLogLines(workflow)).toMatchObject([
      { activeMs: 5500, costUsd: 5 },
    ]);
  });

  it.each([
    { name: 'a live start', host: 'h2', replayed: false, hosts: ['h2'] },
    {
      name: 'a replayed start',
      host: 'h2',
      replayed: true,
      hosts: ['h1', 'h2'],
    },
    {
      name: 'a live start of the old host',
      host: 'h1',
      replayed: false,
      hosts: ['h1', 'h2'],
    },
  ])(
    'turnStarted_AfterCarried_DropsTheOldEntry ($name)',
    async ({ host, replayed, hosts }) => {
      const workflow = startWorkflowPart();
      await workflow.openS1();
      await workflow.emit('sessions.hostSessionChanged', carriedTo('h2'));

      await workflow.agentEvent({ type: 'turnStarted', at: 1 }, host, replayed);

      expect(await savedHosts(workflow)).toEqual(hosts);
    },
  );

  it('RunLog_StubWorkflowWithNoFixCycles', async () => {
    const workflow = startWorkflowPart();
    workflow.exported().addWorkflow(finishingWorkflow());
    await workflow.openS1();
    await workflow.agentEvent(skill('x:stub', ''));

    workflow.exported().signal('s1', FINISH, 'live');

    expect(await runLogLines(workflow)).toEqual([
      {
        at: START,
        sessionId: 's1',
        projectDir: '/r',
        workflow: 'stub',
        movedUpFrom: null,
        activeMs: 0,
        costUsd: null,
        fixCycles: 0,
      },
    ]);
  });

  it('RunLog_NoFinishesStage_NoLine', async () => {
    const workflow = startWorkflowPart();
    workflow.exported().addWorkflow(stubWorkflow());
    await workflow.openS1();

    await workflow.agentEvent(skill('x:stub', ''));

    expect(workflow.lastFlow()?.stage).toBe('scope');
    expect(await runLines(workflow)).toEqual([]);
  });

  it('RunLog_OpenSpan_CountsUpToTheClock', async () => {
    const workflow = startWorkflowPart();
    workflow.exported().addWorkflow(finishingWorkflow());
    await workflow.openS1();
    await workflow.agentEvent(skill('x:stub', ''));
    workflow.setActiveTime({ totalMs: 1000, since: START });
    workflow.time.advance(500);

    workflow.exported().signal('s1', FINISH, 'live');

    expect(await runLogLines(workflow)).toMatchObject([{ activeMs: 1500 }]);
  });

  it.each([
    { name: 'past the save', at: AFTER_SAVE, lines: 1 },
    { name: 'at the save', at: SAVED_AT, lines: 0 },
  ])('RunLog_Replay_WritesOnlyPastTheSave ($name)', async ({ at, lines }) => {
    const data = await savedFlowData({ workflow: 'stub', stage: 'scope' });
    const workflow = startWorkflowPart({ data });
    workflow.exported().addWorkflow(finishingWorkflow());
    await workflow.openS1();

    await workflow.replayBurst([{ type: 'turnEnded', at }]);

    expect(await runLines(workflow)).toHaveLength(lines);
  });

  it('RunMeter_ReplayedSpend_Counts', async () => {
    const workflow = startWorkflowPart();
    workflow.exported().addWorkflow(finishingWorkflow());
    await workflow.openS1();
    await workflow.agentEvent(skill('x:stub', ''));
    await workflow.agentEvent(spent(1), 'h1', true);

    workflow.exported().signal('s1', FINISH, 'live');

    expect(await runLogLines(workflow)).toMatchObject([{ costUsd: 1 }]);
  });

  it.each(FLOW_ENDS)('RunMeter_ForgottenOnEnd ($name)', async ({ end }) => {
    const workflow = startWorkflowPart({ selfTest: true });
    workflow.exported().addWorkflow(finishingWorkflow());
    await workflow.openS1();
    workflow.setActiveTime(activeFor(4000));
    await workflow.agentEvent(spent(1));

    await end(workflow);
    workflow.setActiveTime(activeFor(0));
    await workflow.openS1();
    await workflow.agentEvent(skill('x:stub', ''));
    await workflow.emit('sessions.hostSessionChanged', session('s1', 'h2'));
    workflow.exported().signal('s1', FINISH, 'live');

    expect(await runLogLines(workflow)).toMatchObject([
      { activeMs: 0, costUsd: null },
    ]);
  });

  it.each([
    {
      name: 'a stage with finishes',
      workflow: 'stub',
      stage: 'done',
      expected: true,
    },
    {
      name: 'another stage',
      workflow: 'stub',
      stage: 'scope',
      expected: false,
    },
    {
      name: 'a workflow nothing registers',
      workflow: 'gone',
      stage: 'done',
      expected: false,
    },
  ])('stageFinishes ($name)', ({ workflow: workflowId, stage, expected }) => {
    const workflow = startWorkflowPart();
    workflow.exported().addWorkflow(finishingWorkflow());

    const flow = { ...newFlow('s1', '/r'), workflow: workflowId, stage };

    expect(workflow.exported().stageFinishes(flow)).toBe(expected);
  });

  // Breaks if the approval stop hook goes unregistered, stops reading the
  // forms export or the sessions' turn roles, misses the harness's live turn
  // start or a form call's finish, takes a replayed event as live, or misses
  // one of the events that forget a session.
  it.each<{
    given: string;
    between: (workflow: ReturnType<typeof startWorkflowPart>) => unknown;
    reply: Record<string, unknown>;
  }>([
    {
      given: 'a denied turn',
      between: () => undefined,
      reply: { remind: true, text: approvalReminderText(['Bash']) },
    },
    {
      given: 'a form open',
      between: (workflow) => workflow.openForms.add('s1'),
      reply: {},
    },
    {
      given: 'after the harness starts a turn',
      between: (workflow) =>
        workflow.agentEvent({ type: 'turnStarted', at: 1 }),
      reply: {},
    },
    {
      given: 'after a replayed turn start',
      between: (workflow) =>
        workflow.agentEvent({ type: 'turnStarted', at: 1 }, 'h1', true),
      reply: { remind: true, text: approvalReminderText(['Bash']) },
    },
    {
      given: 'after a form opened and answered',
      between: async (workflow) => {
        await workflow.agentEvent({
          type: 'toolStarted',
          at: 1,
          agentId: 'main',
          toolUseId: 't1',
          tool: 'mcp__auri__ask_round',
          summary: '',
          appTool: 'ask_round',
        });
        await workflow.agentEvent({
          type: 'toolFinished',
          at: 2,
          agentId: 'main',
          toolUseId: 't1',
          ok: true,
        });
      },
      reply: {},
    },
    {
      given: 'after sessions.ended',
      between: (workflow) =>
        workflow.emit('sessions.ended', { sessionId: 's1' }),
      reply: {},
    },
    {
      given: 'after sessions.closed',
      between: (workflow) =>
        workflow.emit('sessions.closed', { sessionId: 's1' }),
      reply: {},
    },
    {
      given: 'after chat.sessionClosed',
      between: (workflow) =>
        workflow.emit('chat.sessionClosed', {
          sessionId: 's1',
          hostSessionId: 'h1',
          projectDir: '/r',
          profile: 'personal',
          titles: { user: null, agent: null, firstMessage: 'hi' },
          sent: true,
          headless: false,
          reason: 'user',
        }),
      reply: {},
    },
    {
      given: 'after chat.sessionCleared',
      between: (workflow) => workflow.clearConversation(),
      reply: {},
    },
  ])('approvalStop_HearsTheTurnEvents ($given)', async ({ between, reply }) => {
    const workflow = startWorkflowPart({
      turnRoles: { ask_round: 'waitsOnUser' },
    });
    const ask = (request: unknown) =>
      workflow.hooks.get(APPROVAL_STOP_HOOK)?.(session('s1', 'h1'), request);
    await ask({ mode: 'denied', tool: 'Bash' });

    await between(workflow);

    expect(await ask({ mode: 'stop' })).toEqual(reply);
  });

  // Breaks: the stale-list gate unregistered, fed a replayed write, judging a
  // list read outside stop mode, or deaf to a turn end or a row's close.
  it.each<{
    given: string;
    replayed?: boolean;
    between: (workflow: ReturnType<typeof startWorkflowPart>) => unknown;
    blocks: (number | null)[];
  }>([
    { given: 'a live write', between: () => undefined, blocks: [1, 2] },
    {
      given: 'a replayed write',
      replayed: true,
      between: () => undefined,
      blocks: [null, null],
    },
    {
      given: 'a turn end between the stops',
      between: (workflow) =>
        workflow.emit('chat.turnFinished', {
          sessionId: 's1',
          how: 'idle',
          turn: 1,
          stopped: false,
          compactionOnly: false,
          mailOnly: false,
          mailTurnReply: null,
          mailIds: [],
        }),
      blocks: [1, 1],
    },
    {
      given: 'sessions.closed between the stops',
      between: (workflow) =>
        workflow.emit('sessions.closed', { sessionId: 's1' }),
      blocks: [1, null],
    },
    {
      given: 'chat.sessionClosed between the stops',
      between: (workflow) =>
        workflow.emit('chat.sessionClosed', {
          sessionId: 's1',
          hostSessionId: 'h1',
          projectDir: '/r',
          profile: 'personal',
          titles: { user: null, agent: null, firstMessage: 'hi' },
          sent: true,
          headless: false,
          reason: 'user',
        }),
      blocks: [1, null],
    },
    {
      given: 'chat.sessionCleared between the stops',
      between: (workflow) => workflow.clearConversation(),
      blocks: [1, null],
    },
  ])(
    'staleListGate_HearsTheSessionsWrites ($given)',
    async ({ replayed = false, between, blocks }) => {
      const workflow = startSmallAndMedium();
      workflow.scriptTasks([]);
      await workflow.openS1();
      await workflow.agentEvent(skill('x:small', ''));
      await workflow.changeTasks([T1_PENDING]);
      await workflow.agentEvent({ type: 'turnStarted', at: 1 });
      await workflow.agentEvent(
        { type: 'fileWritten', at: 10_000, agentId: 'main', path: '/r/a.ts' },
        'h1',
        replayed,
      );
      const stop = async () => {
        const reply = (await workflow.hooks.get(STALE_LIST_GATE_HOOK)?.(
          session('s1', 'h1'),
          { mode: 'stop' },
        )) as { remind: boolean; text?: string } | undefined;
        const blocked = reply?.text?.match(/Stop blocked (\d) of 2/);
        return blocked === null || blocked === undefined
          ? null
          : Number(blocked[1]);
      };

      const first = await stop();
      await between(workflow);
      const second = await stop();

      expect([first, second]).toEqual(blocks);
    },
  );
});

// The steps `set_workflow_step` offers now, none when the tool is gone.
function stepsOffered(
  workflow: ReturnType<typeof startWorkflowPart>,
): string[] {
  const definition = workflow.contributions
    .flatMap(({ tools }) => tools)
    .find((tool) => tool.name === SET_WORKFLOW_STEP_TOOL);
  return definition === undefined
    ? []
    : (definition.inputSchema as { properties: { step: { enum: string[] } } })
        .properties.step.enum;
}

// The ids `workflow.declared` holds, in its order.
function declaredIds(workflow: ReturnType<typeof startWorkflowPart>): string[] {
  return [...workflow.store.read(workflowDeclaredSlot, 'test').all().keys()];
}

// `declared` added through the self-test hooks of a part started with them.
function addDeclared(
  workflow: ReturnType<typeof startWorkflowPart>,
  declared: DeclaredWorkflow,
) {
  const hooks = workflow.exported().selfTestHooks;
  if (hooks === null) {
    throw new Error('the part was started without selfTest');
  }
  return hooks.addDeclared(declared);
}

// The part over a contributions fake holding `decls` from the design plugin,
// its `ready` still pending.
function startWithContributed(decls: readonly WorkflowDecl[]) {
  const contributions = fakeContributions();
  contributions.set('workflows', [strategyOf(SAMPLE_PLUGIN_NAME, decls)]);
  return startWorkflowPart({ contributions });
}

describe('workflowMainPart › declared workflows', () => {
  it('Contributed_ADeclaredWorkflow_OffersItsStepsInTheStepTool', async () => {
    const workflow = startWithContributed([SAMPLE_SPIKE]);

    workflow.contributionsFake.resolveReady();
    await settled();

    expect(declaredIds(workflow)).toEqual(['wigley:spike']);
    expect(stepsOffered(workflow)).toEqual([
      'interview',
      'make',
      'review',
      'close',
      'done',
    ]);
  });

  it('Off_ADeclaredWorkflow_LeavesTheSlotAndTheStepsOnlyItDeclares', async () => {
    const workflow = startWithContributed([SAMPLE_BUILD, SAMPLE_SPIKE]);
    workflow.contributionsFake.resolveReady();
    await settled();
    const stepsBefore = stepsOffered(workflow);

    await workflow.pushSettings({
      off: ['wigley:build'],
      autoStart: [],
      layout: 'default',
    });

    expect(stepsBefore).toContain('answered');
    expect(declaredIds(workflow)).toEqual(['wigley:spike']);
    expect(stepsOffered(workflow)).toEqual(
      expect.arrayContaining(['interview', 'make', 'review', 'close', 'done']),
    );
    expect(stepsOffered(workflow)).not.toContain('answered');
  });

  it('addDeclared_AnIdThatIsOff_PublishesIt_AndDisposeRemovesIt', async () => {
    const workflow = startWorkflowPart({ selfTest: true });
    await workflow.pushSettings({
      off: ['wigley:build'],
      autoStart: [],
      layout: 'default',
    });

    const added = addDeclared(workflow, sampleDeclared('build'));
    const whileAdded = declaredIds(workflow);
    const stepsWhileAdded = stepsOffered(workflow);
    added.dispose();

    expect(whileAdded).toEqual(['wigley:build']);
    expect(stepsWhileAdded).toContain('answered');
    expect(declaredIds(workflow)).toEqual([]);
    expect(stepsOffered(workflow)).not.toContain('answered');
  });

  it('addDeclared_AWorkerIdleAtItsReviewedStage_IsHeld', async () => {
    const data = await savedFlowData({
      workflow: BUILD_ID,
      stage: 'planReady',
    });
    const workflow = startWorkflowPart({ data, selfTest: true });
    workflow.presenters.set('s1', 'm1');
    await workflow.openS1();
    const before = workflow.lastFlow()?.review;

    addDeclared(workflow, sampleDeclared('build'));
    await settled();

    expect(before).toBeNull();
    expect(workflow.lastFlow()?.review).toMatchObject({
      state: 'held',
      reviewer: 'm1',
    });
  });

  it('opened_ARevisingRecord_IsHeldAtItsTurnEndNotAtTheOpen', async () => {
    const data = await savedFlowData({
      workflow: BUILD_ID,
      stage: 'planReady',
      review: {
        stage: 'planReady',
        state: 'revising',
        reviewer: 'm1',
        subject: '',
        heldAt: SAVED_AT,
        handOff: null,
      },
    });
    const workflow = startWorkflowPart({ data, selfTest: true });
    workflow.presenters.set('s1', 'm1');
    addDeclared(workflow, sampleDeclared('build'));

    await workflow.openS1();
    const mailAtTheOpen = mailOf(workflow);
    await workflow.agentEvent({ type: 'turnStarted', at: AFTER_SAVE });
    await workflow.agentEvent({ type: 'turnEnded', at: AFTER_SAVE });

    expect(mailAtTheOpen).toEqual([]);
    expect(mailOf(workflow)).toEqual([['stage-held', ['m1']]]);
  });

  it('addDeclared_AnIdAlreadyEnabled_LeavesTheContributedEntry', async () => {
    const contributions = fakeContributions();
    contributions.set('workflows', [
      strategyOf(SAMPLE_PLUGIN_NAME, [SAMPLE_BUILD]),
    ]);
    const workflow = startWorkflowPart({ contributions, selfTest: true });
    workflow.contributionsFake.resolveReady();
    await settled();
    const changed = sampleDeclared('build');
    changed.decl.label = 'Changed label';

    addDeclared(workflow, changed);

    const held = workflow.store
      .read(workflowDeclaredSlot, 'test')
      .get('wigley:build');
    expect(held?.decl.label).toBe(SAMPLE_BUILD.label);
  });

  it('SkillStartedBeforeContributionsReady_FoldsAfter_AndClaims', async () => {
    const workflow = startWithContributed([SAMPLE_BUILD]);
    await workflow.openS1();
    await workflow.agentEvent(skill('wigley:build', ''));
    const flowBeforeReady = workflow.lastFlow();

    workflow.contributionsFake.resolveReady();
    await settled();

    expect(flowBeforeReady).toBeUndefined();
    expect(workflow.lastFlow()).toMatchObject({
      workflow: 'wigley:build',
      stage: 'explore',
    });
  });

  it('ClaimFromTheChecklistFlow_MetersTheRunFromTheClaim', async () => {
    const workflow = startWorkflowPart({ selfTest: true });
    addDeclared(workflow, sampleDeclared('spike'));
    await workflow.openS1();
    await workflow.foldTasks([{ id: 'T1', text: 'a', done: false }]);
    workflow.setActiveTime(activeFor(3000));
    await workflow.agentEvent(skill('wigley:spike', ''));
    workflow.setActiveTime(activeFor(5000));

    await workflow.callStepTool('s1', 'done');

    expect(await runLogLines(workflow)).toMatchObject([
      { workflow: 'wigley:spike', activeMs: 2000, movedUpFrom: null },
    ]);
  });

  // Breaks if the hook's `workflowOf` stops reaching the declared workflow
  // holding the flow, so a declared stage's step reads as null.
  it.each<{ name: string; claim: string | null; step: string | null }>([
    { name: 'on the Checklist flow', claim: null, step: null },
    {
      name: 'on a Build stage with a step',
      claim: 'wigley:build',
      step: 'explore',
    },
  ])(
    'ChecklistHook_AfterAChecklist_RepliesReportedWithItsOpenItems ($name)',
    async ({ claim, step }) => {
      const workflow = startWorkflowPart({ selfTest: true });
      addDeclared(workflow, sampleDeclared('build'));
      workflow.scriptTasks([]);
      await workflow.openS1();
      if (claim !== null) {
        await workflow.agentEvent(skill(claim, ''));
      }
      const items = [
        { id: 'T1', text: 'a', done: true },
        { id: 'T2', text: 'b', done: false },
      ];
      await workflow.foldTasks(items);

      const reply = await workflow.hooks.get(CHECKLIST_HOOK)?.(
        session('s1', 'h1'),
        {},
      );

      expect(reply).toEqual({
        reported: true,
        open: 1,
        items,
        step,
        tracked: true,
        remind: false,
        plan: false,
        running: [{ id: 'T2', number: 2, text: 'b' }],
      });
    },
  );

  // Breaks if the hook stops reaching the Manager flow through the base, or
  // the Manager flow stops turning tracking off: a manager gets the edit gate
  // and the reminder again.
  it.each<{
    name: string;
    managing: boolean;
    claim: string | null;
    tracked: boolean;
    remind: boolean;
  }>([
    {
      name: 'a manager with no claimed run',
      managing: true,
      claim: null,
      tracked: false,
      remind: false,
    },
    {
      name: 'a manager under a claimed run',
      managing: true,
      claim: 'x:small',
      tracked: true,
      remind: false,
    },
    {
      name: 'a claimed run with no base',
      managing: false,
      claim: 'x:small',
      tracked: true,
      remind: true,
    },
  ])(
    'ChecklistHook_ManagerBase_Tracks ($name)',
    async ({ managing, claim, tracked, remind }) => {
      const workflow = startSmallAndMedium();
      workflow.scriptTasks([]);
      if (managing) {
        workflow.exported().setBase('s1', MANAGING);
      }
      await workflow.openS1();
      if (claim !== null) {
        await workflow.agentEvent(skill(claim, ''));
      }
      await workflow.changeTasks([T1_PENDING]);
      await workflow.agentEvent({ type: 'turnStarted', at: 1 });
      await workflow.agentEvent(EDIT_STARTED);

      const reply = await workflow.hooks.get(CHECKLIST_HOOK)?.(
        session('s1', 'h1'),
        { mode: 'stop' },
      );

      expect(reply).toMatchObject({ tracked, remind });
    },
  );
});

const PLAN_DIR = '/r/docs/features/x/plan-a';
const PLAN_FILE = `${PLAN_DIR}/plan.md`;
const PLAN =
  '# Plan A — plan\n\n## Tasks\n\n- [ ] one\n- [ ] two\n- [ ] three\n';
const STARTED_PLAN = PLAN.replace('- [ ] one', '- [x] one');
const PLAN_WITH_TWO_ROUNDS = `${PLAN}\n## Run log\n\n### Review rounds\n- Round 1 · 5d6e7f8 · findings\n- Fixed both in one commit\n- Round 2 · 9a0b1c2 · clean\n`;
const BUILD_ID = 'wigley:build';
const AUTO_START = [{ workflow: BUILD_ID, seconds: 10 }];

// The part with the sample Build added through the self-test hooks.
function startWithBuild(
  options: Omit<
    NonNullable<Parameters<typeof startWorkflowPart>[0]>,
    'selfTest'
  > = {},
) {
  const workflow = startWorkflowPart({ ...options, selfTest: true });
  addDeclared(workflow, sampleDeclared('build'));
  return workflow;
}

// A wigley:build turn's events, in log order, each stamped `at`.
function buildTurnEvents(at: number): AgentEvent[] {
  return [
    { ...skill('wigley:build', ''), at },
    { type: 'turnStarted', at },
    { type: 'fileWritten', at, agentId: 'main', path: PLAN_FILE },
    { type: 'turnEnded', at },
  ];
}

// Opens s1 and runs a wigley:build turn that reports its plan step, writes the
// plan and ends, its events flagged `replayed` as given.
async function runBuildTurn(
  workflow: ReturnType<typeof startWorkflowPart>,
  replayed = false,
  plan = PLAN,
): Promise<void> {
  const afterTheStep = replayed ? START + 1 : 1;
  await workflow.openS1();
  await workflow.agentEvent(skill('wigley:build', ''), 'h1', replayed);
  await workflow.agentEvent({ type: 'turnStarted', at: 1 }, 'h1', replayed);
  await workflow.callStepTool('s1', 'plan');
  await workflow.project.write(PLAN_FILE, plan);
  await workflow.agentEvent(
    { type: 'fileWritten', at: afterTheStep, agentId: 'main', path: PLAN_FILE },
    'h1',
    replayed,
  );
  await workflow.agentEvent(
    { type: 'turnEnded', at: afterTheStep },
    'h1',
    replayed,
  );
}

// The fields of s1's flow the Build rows read.
function buildFieldsOf(flow: SessionFlow | undefined) {
  return {
    stage: flow?.stage,
    planDir: flow?.plan?.dir ?? null,
    total: flow?.plan?.progress?.total ?? null,
    countdownEndsAt: flow?.countdownEndsAt ?? null,
  };
}

describe('workflowMainPart › the sample Build', () => {
  it.each([
    { name: 'its side-bar label', sessionLabel: 'r 2', ranIn: 'r 2' },
    { name: 'its folder with no label', sessionLabel: undefined, ranIn: 'r' },
  ])(
    'buildTurnWritingAPlan_ReachesPlanReady_AndAutoStartsClearAndMake_LoggingTheSessionBy_$name',
    async ({ sessionLabel, ranIn }) => {
      const workflow = startWithBuild({ autoStart: AUTO_START, sessionLabel });

      await runBuildTurn(workflow);

      const ready = workflow.lastFlow();
      expect(buildFieldsOf(ready)).toEqual({
        stage: 'planReady',
        planDir: PLAN_DIR,
        total: 3,
        countdownEndsAt: START + 10_000,
      });
      await settled();
      const saved = JSON.parse(await workflow.data.read(FLOWS_FILE)) as {
        flows: { hostSessionId: string; flow: SessionFlow; savedAt: number }[];
      };
      // flows.json holds no base and none of the turn's step facts.
      expect(saved.flows).toEqual([
        {
          hostSessionId: 'h1',
          flow: {
            ...ready,
            base: undefined,
            stepReportedInTurn: undefined,
            turnFacts: undefined,
          },
          savedAt: START,
        },
      ]);

      workflow.time.advance(9_999);
      expect(workflow.chatCalls).toEqual([]);
      workflow.time.advance(1);
      await settled();
      expect(workflow.chatCalls).toEqual([
        ['clear', 's1'],
        [
          'send',
          's1',
          `/wigley:build ${PLAN_DIR}\n\n[written by app:workflow]`,
        ],
      ]);
      expect(workflow.logged).toContainEqual(
        `ran wigley-build-clearAndMake in ${ranIn}`,
      );
    },
  );

  // Breaks if a build turn whose plan already has a ticked box waits in
  // planReady, whose countdown clears the session that is making the plan.
  it('buildTurnWithAStartedPlan_EntersMake_StartsNoCountdown', async () => {
    const workflow = startWithBuild({ autoStart: AUTO_START });

    await runBuildTurn(workflow, false, STARTED_PLAN);

    expect(buildFieldsOf(workflow.lastFlow())).toEqual({
      stage: 'make',
      planDir: PLAN_DIR,
      total: 3,
      countdownEndsAt: null,
    });
    workflow.time.advance(10_000);
    await settled();
    expect(workflow.chatCalls).toEqual([]);
  });

  it('replayedBuildTurn_ReachesPlanReady_StartsNoCountdown', async () => {
    const workflow = startWithBuild({ autoStart: AUTO_START });

    await runBuildTurn(workflow, true);

    expect(buildFieldsOf(workflow.lastFlow())).toMatchObject({
      stage: 'planReady',
      planDir: PLAN_DIR,
      countdownEndsAt: null,
    });
    workflow.time.advance(10_000);
    await settled();
    expect(workflow.chatCalls).toEqual([]);
  });

  it('replayBurstOfABuildTurn_ItsPlanReadStartsNoCountdown', async () => {
    const data = await savedFlowData({ workflow: BUILD_ID, stage: 'plan' });
    const workflow = startWithBuild({ data, autoStart: AUTO_START });
    await workflow.project.write(PLAN_FILE, PLAN);
    await workflow.openS1();

    await workflow.replayBurst(buildTurnEvents(AFTER_SAVE).slice(1));
    await settled();

    expect(buildFieldsOf(workflow.lastFlow())).toEqual({
      stage: 'planReady',
      planDir: PLAN_DIR,
      total: 3,
      countdownEndsAt: null,
    });
    workflow.time.advance(10_000);
    await settled();
    expect(workflow.chatCalls).toEqual([]);
  });

  it('PlanTool_AFlowReopenedOnTheBuildWorkflow_FoldsPlanReported', async () => {
    const workflow = startWorkflowPart({
      selfTest: true,
      data: await savedFlowData({ workflow: BUILD_ID, stage: 'explore' }),
    });
    addDeclared(workflow, sampleDeclared('build'));
    await workflow.project.write(PLAN_FILE, PLAN);
    await workflow.openS1();

    const result = await workflow.callPlanTool('s1', PLAN_DIR);

    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toBe(`Plan folder set to ${PLAN_DIR}.`);
    expect(buildFieldsOf(workflow.lastFlow())).toMatchObject({
      planDir: PLAN_DIR,
      total: 3,
    });
  });

  it('PlanTool_ASessionWithNoFlow_AnswersIgnored', async () => {
    const workflow = startWithBuild();
    await workflow.project.write(PLAN_FILE, PLAN);
    await workflow.openS1();

    const result = await workflow.callPlanTool('unknown', PLAN_DIR);

    expect(result.isError).toBeUndefined();
    expect(result.content[0].text).toBe(
      'Ignored: the app holds no flow for this session.',
    );
  });

  // Breaks if a flow saved on a retired workflow id reopens on it: no stage, no
  // plan watch, and the next claim logs it as moved up from.
  it('Open_FlowSavedOnARetiredWorkflow_OpensOnTheChecklistFlow', async () => {
    const workflow = startWithBuild({
      data: await savedFlowData({ workflow: 'workflow-large', stage: 'make' }),
    });
    await workflow.openS1();

    expect(workflow.lastFlow()).toMatchObject({
      workflow: CHECKLIST_WORKFLOW_ID,
      stage: CHECKLIST_STAGE,
    });
    await workflow.agentEvent(skill('wigley:build', ''));
    expect(workflow.lastFlow()).toMatchObject({
      workflow: BUILD_ID,
      movedUpFrom: null,
    });
  });

  it.each<{
    name: string;
    declared: readonly WorkflowDecl[] | null;
    added?: DeclaredWorkflow;
    workflow: string;
  }>([
    {
      name: 'its plugin no longer declares it',
      declared: [SAMPLE_SPIKE],
      workflow: CHECKLIST_WORKFLOW_ID,
    },
    {
      name: 'its plugin declares it',
      declared: [{ ...SAMPLE_BUILD, id: 'old' }],
      workflow: 'wigley:old',
    },
    {
      name: 'no plugin contributes',
      declared: null,
      workflow: 'wigley:old',
    },
    {
      name: 'an added declaration holds it',
      declared: [SAMPLE_SPIKE],
      added: { ...sampleDeclared('build'), id: 'wigley:old' },
      workflow: 'wigley:old',
    },
  ])(
    'Ready_FlowSavedOnAContributedId: $name',
    async ({ declared, added, workflow: expected }) => {
      const checklist = [{ id: 'T1', text: 'a', done: false }];
      const data = await savedFlowData({ workflow: 'wigley:old', checklist });
      const contributions = fakeContributions();
      if (declared !== null) {
        contributions.set('workflows', [
          strategyOf(SAMPLE_PLUGIN_NAME, declared),
        ]);
      }
      const workflow = startWorkflowPart({
        data,
        contributions,
        selfTest: true,
      });
      if (added !== undefined) {
        addDeclared(workflow, added);
      }
      contributions.resolveReady();
      await settled();

      await workflow.openS1();

      expect(workflow.lastFlow()).toMatchObject({
        workflow: expected,
        checklist,
      });
    },
  );

  it('StepTool_Build', async () => {
    const workflow = startWithBuild();
    await workflow.openS1();
    await workflow.agentEvent(skill('wigley:build', ''));
    workflow.time.advance(5);

    const result = await workflow.callStepTool('s1', 'cold_read');

    expect(workflow.lastFlow()?.stage).toBe('coldRead');
    expect(result.content[0].text).toBe('Step set to cold_read.');
    await settled();
    const saved = JSON.parse(await workflow.data.read(FLOWS_FILE)) as {
      flows: { flow: SessionFlow; savedAt: number }[];
    };
    expect(saved.flows[0]).toMatchObject({
      flow: { stage: 'coldRead' },
      savedAt: START + 5,
    });
  });

  it('Open_SavedCountdown_RunsNone', async () => {
    const data = await savedFlowData({
      workflow: BUILD_ID,
      stage: 'planReady',
      countdownEndsAt: 9000,
    });
    const workflow = startWithBuild({ data, autoStart: AUTO_START });

    await workflow.openS1();

    expect(workflow.lastFlow()?.countdownEndsAt).toBeNull();
    expect(await workflow.savedAt()).toBe(SAVED_AT);
    expect(workflow.time.liveTimers()).toBe(0);
  });

  it('Countdown_CancelStopsTheTimer', async () => {
    const workflow = startWithBuild({ autoStart: AUTO_START });
    await runBuildTurn(workflow);
    const timersWhileCounting = workflow.time.liveTimers();

    await workflow.invokeHandlers.get('runAction')?.({
      sessionId: 's1',
      action: 'cancelCountdown',
      callerSessionId: null,
    } as never);
    await settled();

    expect(workflow.time.liveTimers()).toBe(timersWhileCounting - 1);
    expect(workflow.lastFlow()?.countdownEndsAt).toBeNull();
    workflow.time.advance(10_000);
    await settled();
    expect(workflow.chatCalls).toEqual([]);
  });

  it("Countdown_CancelOnAnotherWorkflow'sFlow_LeavesIt", async () => {
    const workflow = startWithBuild({ autoStart: AUTO_START });
    workflow.exported().addWorkflow(stubWorkflow());
    await workflow.openS1();
    await workflow.agentEvent(skill('x:stub', ''));
    const before = workflow.exported().flowOf('s1');

    await workflow.invokeHandlers.get('runAction')?.({
      sessionId: 's1',
      action: 'cancelCountdown',
      callerSessionId: null,
    } as never);
    await settled();

    expect(workflow.exported().flowOf('s1')).toBe(before);
  });

  it('RunLog_BuildClosed', async () => {
    const workflow = startWithBuild();
    await workflow.project.write(PLAN_FILE, PLAN_WITH_TWO_ROUNDS);
    await workflow.openS1();
    await workflow.agentEvent(skill('wigley:build', PLAN_DIR));
    await workflow.callStepTool('s1', 'make');
    workflow.setActiveTime(activeFor(4000));
    await workflow.agentEvent(spent(1.25));
    workflow.setActiveTime(activeFor(0));
    await workflow.emit('sessions.hostSessionChanged', session('s1', 'h2'));
    workflow.setActiveTime(activeFor(1500));
    await workflow.agentEvent(spent(2.5), 'h2');
    workflow.time.advance(90_000);

    workflow.project.remove(PLAN_DIR);
    await settled();

    expect(workflow.lastFlow()?.stage).toBe('closed');
    expect(await runLogLines(workflow)).toEqual([
      {
        at: START + 90_000,
        sessionId: 's1',
        projectDir: '/r',
        workflow: BUILD_ID,
        movedUpFrom: null,
        activeMs: 5500,
        costUsd: 3.75,
        fixCycles: 2,
      },
    ]);
  });

  it('RunLog_MovedUp', async () => {
    const workflow = startWithBuild();
    workflow.exported().addWorkflow(
      stubWorkflow({
        id: 'small',
        claims: (signal) => startsSkill(signal, 'x:small'),
        firstStage: 'build',
      }),
    );
    await workflow.project.write(PLAN_FILE, PLAN);
    await workflow.openS1();
    await workflow.agentEvent(skill('x:small', ''));
    await workflow.agentEvent(skill('wigley:build', PLAN_DIR));
    await workflow.callStepTool('s1', 'make');

    workflow.project.remove(PLAN_DIR);
    await settled();

    expect(await runLogLines(workflow)).toMatchObject([
      { workflow: BUILD_ID, movedUpFrom: 'small' },
    ]);
  });

  it('RunLog_OnlyOnEntry', async () => {
    const workflow = startWithBuild();
    await workflow.project.write(PLAN_FILE, PLAN);
    await workflow.openS1();
    await workflow.agentEvent(skill('wigley:build', PLAN_DIR));
    await workflow.callStepTool('s1', 'make');
    workflow.project.remove(PLAN_DIR);
    await settled();
    expect(workflow.lastFlow()?.stage).toBe('closed');

    workflow.exported().signal('s1', { type: 'planGone' }, 'live');

    expect(await runLines(workflow)).toHaveLength(1);
  });

  // Breaks: work on a closed run that restores its plan folder taken as new
  // work before the plan watch reads it, a plan read begun before the write
  // letting the work fold, or a closed run kept through new work.
  it.each<{
    name: string;
    restoresThePlan: boolean;
    readBeforeWriteSettlesLate?: boolean;
    expected: object;
  }>([
    {
      name: 'a write restoring the plan reopens the run',
      restoresThePlan: true,
      expected: { workflow: BUILD_ID, stage: 'make' },
    },
    {
      name: 'a code write starts new work',
      restoresThePlan: false,
      expected: { workflow: CHECKLIST_WORKFLOW_ID, stage: CHECKLIST_STAGE },
    },
    {
      name: 'a code write waits past a read begun before it',
      restoresThePlan: false,
      readBeforeWriteSettlesLate: true,
      expected: { workflow: CHECKLIST_WORKFLOW_ID, stage: CHECKLIST_STAGE },
    },
  ])(
    'workResumed_OnAReopeningStage_WaitsForThePlanRead ($name)',
    async ({ restoresThePlan, readBeforeWriteSettlesLate, expected }) => {
      const planStats = heldStatFiles(PLAN_DIR);
      const workflow = startWithBuild({ project: planStats.files });
      await workflow.project.write(PLAN_FILE, PLAN);
      await workflow.openS1();
      await workflow.agentEvent(skill('wigley:build', PLAN_DIR));
      await workflow.callStepTool('s1', 'make');
      workflow.project.remove(PLAN_DIR);
      await settled();
      expect(workflow.lastFlow()?.stage).toBe('closed');
      const path = restoresThePlan ? PLAN_FILE : '/r/a.ts';
      const late = readBeforeWriteSettlesLate === true;
      planStats.holdAs = late ? 'earlier' : null;

      await workflow.agentEvent({ type: 'turnStarted', at: TURN_START });
      await workflow.agentEvent({
        ...EDIT_STARTED,
        tool: 'Write',
        summary: path,
      });
      if (restoresThePlan) {
        await workflow.project.write(PLAN_FILE, PLAN);
      }
      planStats.holdAs = late ? 'write' : null;
      await workflow.agentEvent({
        type: 'fileWritten',
        at: TURN_START,
        agentId: 'main',
        path,
      });
      await settled();
      if (late) {
        expect([
          planStats.waiting('earlier'),
          planStats.waiting('write'),
        ]).toEqual([1, 1]);
        await planStats.run('earlier');
        expect(workflow.lastFlow()?.stage).toBe('closed');
        await planStats.run('write');
      }

      expect(workflow.lastFlow()).toMatchObject(expected);
    },
  );

  it('UnclaimedWork_ClaimedInTurn_StaysFalse', async () => {
    const workflow = startWithBuild();
    await workflow.openS1();

    for (const event of [
      { type: 'turnStarted', at: 1 },
      skill('wigley:build', ''),
      USAGE,
      { type: 'turnEnded', at: 1 },
    ] satisfies AgentEvent[]) {
      await workflow.agentEvent(event);
    }

    expect(workflow.lastFlow()).toMatchObject({
      unclaimedWork: false,
      workflow: BUILD_ID,
    });
  });

  it('PlanRun_AfterAnEdit_APlanTickTouchesTheTurnsList', async () => {
    const workflow = startWithBuild();
    await workflow.project.write(PLAN_FILE, PLAN);
    await workflow.openS1();
    await workflow.agentEvent(skill('wigley:build', PLAN_DIR));
    await workflow.callStepTool('s1', 'make');
    await workflow.agentEvent({ type: 'turnStarted', at: 1 });
    await workflow.agentEvent(EDIT_STARTED);
    expect(await workflow.remind()).toBe(true);

    await workflow.project.write(
      PLAN_FILE,
      PLAN.replace('- [ ] two', '- [x] two'),
    );
    await settled();

    expect(workflow.lastFlow()?.plan?.progress?.checked).toBe(1);
    expect(await workflow.remind()).toBe(false);
    expect(workflow.lastFlow()).toMatchObject({
      checklist: null,
      checklistReported: false,
    });
  });

  it('PlanRun_AfterAnEdit_ALedgerChangeLeavesTheReminderDue', async () => {
    const workflow = startWithBuild();
    workflow.scriptTasks([]);
    await workflow.project.write(PLAN_FILE, PLAN);
    await workflow.openS1();
    await workflow.agentEvent(skill('wigley:build', PLAN_DIR));
    await workflow.callStepTool('s1', 'make');
    await workflow.agentEvent({ type: 'turnStarted', at: 1 });
    await workflow.agentEvent(EDIT_STARTED);

    await workflow.changeTasks([T1_PENDING]);

    expect(workflow.lastFlow()?.taskLedger).toHaveLength(1);
    expect(await workflow.remind()).toBe(true);
  });
});

// The record of a hold for m1 on s1's plan, saved before the restart.
const SAVED_HOLD: StageReview = {
  stage: 'planReady',
  state: 'held',
  reviewer: 'm1',
  subject: PLAN_FILE,
  heldAt: SAVED_AT,
  handOff: { messageId: 4, takenInTurn: 2 },
};
// A plan state following PLAN_DIR, as a saved flow holds it.
const SAVED_PLAN = samplePlan(
  { tasks: [taskLine('two', false)] },
  { dir: PLAN_DIR },
);
const CLEAR_AND_MAKE = 'wigley-build-clearAndMake';
const MADE = [
  ['clear', 's1'],
  ['send', 's1', `/wigley:build ${PLAN_DIR}\n\n[written by app:workflow]`],
];

// Each mail the part sent, as its kind and recipients.
const mailOf = (workflow: ReturnType<typeof startWorkflowPart>) =>
  workflow.mail.sent.map((request) => [request.kind, request.to]);

// A turn end folded into planReady, held for m1 over the plan file.
const HELD_TURN_END = {
  stage: 'planReady',
  turnRunning: false,
  review: { state: 'held', reviewer: 'm1', subject: PLAN_FILE },
};

// The starts of the lines the part logs about a turn end's plan read.
const PLAN_READ_LOGS = ['plan file not read', 'plan read for s1'];

// The sample Build with s1 reviewed by `reviewer` (none for null), its
// countdown at AUTO_START, run through a build turn into planReady.
async function startAtPlanReady(
  reviewer: string | null,
  options: { demo?: boolean } = {},
) {
  const workflow = startWithBuild({ autoStart: AUTO_START });
  if (reviewer !== null) {
    workflow.presenters.set('s1', reviewer);
  }
  if (options.demo === true) {
    await workflow.setDemoRunning(true);
  }
  await runBuildTurn(workflow);
  return workflow;
}

const NOTE_TAKEN_IN: Receipt = {
  messageId: 2,
  rowId: 's1',
  state: 'delivered',
  at: 1,
  turn: 2,
  copy: false,
  reason: null,
};

describe('workflowMainPart › stage review', () => {
  // Breaks when the stop gate, which asks before the turn ends, cannot see
  // the plan hold that turn end makes, and blocks a plan-ready worker.
  it.each([
    { name: 'a reviewer', reviewer: 'm1', expected: 'm1' },
    { name: 'no reviewer', reviewer: null, expected: null },
  ])(
    'ReviewerAtTurnEnd_BuildTurnWithAPlanBeforeItsEnd_NamesTheHold_$name',
    async ({ reviewer, expected }) => {
      const workflow = startWithBuild({ autoStart: AUTO_START });
      if (reviewer !== null) {
        workflow.presenters.set('s1', reviewer);
      }
      await workflow.openS1();
      await workflow.agentEvent(skill('wigley:build', ''), 'h1');
      await workflow.agentEvent({ type: 'turnStarted', at: 1 }, 'h1');
      await workflow.callStepTool('s1', 'plan');
      await workflow.project.write(PLAN_FILE, PLAN);
      await workflow.agentEvent(
        { type: 'fileWritten', at: 1, agentId: 'main', path: PLAN_FILE },
        'h1',
      );
      await settled();
      const before = workflow.lastFlow();

      const held = workflow.exported().reviewerAtTurnEnd('s1');

      expect(held).toBe(expected);
      expect(workflow.lastFlow()).toBe(before);
      expect(before?.review ?? null).toBeNull();
    },
  );

  it.each([
    { name: 'no reviewer', reviewer: null, expected: true },
    { name: 'held for a reviewer', reviewer: 'm1', expected: false },
  ])(
    'HasOpenWork_PlanReadyWithOpenTasks_$name',
    async ({ reviewer, expected }) => {
      const workflow = await startAtPlanReady(reviewer);
      await settled();

      expect(await workflow.exported().hasOpenWork('s1')).toBe(expected);
    },
  );

  // Breaks when a hold from an earlier turn, which sends the manager nothing
  // new, excuses a later turn's unreported work at the stop gate.
  it('ReviewerAtTurnEnd_AlreadyHeldOrUnknown_Null', async () => {
    const workflow = await startAtPlanReady('m1');
    await settled();

    expect(workflow.lastFlow()?.review?.state).toBe('held');
    expect(workflow.exported().reviewerAtTurnEnd('s1')).toBeNull();
    expect(workflow.exported().reviewerAtTurnEnd('nobody')).toBeNull();
  });

  // Breaks when a send-back's revision, which the turn end holds again, is
  // not counted as reported.
  it('ReviewerAtTurnEnd_RevisingAfterASendBack_NamesTheHold', async () => {
    const workflow = await startAtPlanReady('m1');
    await workflow.commands.sendBackReview({
      arg: 'split task 3',
      targetSessionId: 's1',
      callerSessionId: 'm1',
    });
    await settled();

    await workflow.emit('mailbox.receipt', NOTE_TAKEN_IN);

    expect(workflow.lastFlow()?.review?.state).toBe('revising');
    expect(workflow.exported().reviewerAtTurnEnd('s1')).toBe('m1');
  });

  it('SendBack_TurnEndBeforeTheWorkerTakesTheNote_HoldsOnlyAfterIt', async () => {
    const workflow = await startAtPlanReady('m1');
    await settled();
    await workflow.commands.sendBackReview({
      arg: 'split task 3',
      targetSessionId: 's1',
      callerSessionId: 'm1',
    });
    await settled();

    await workflow.agentEvent({ type: 'turnEnded', at: 2 });

    expect(workflow.lastFlow()?.review?.state).toBe('revising');
    expect(mailOf(workflow)).toEqual([
      ['stage-held', ['m1']],
      ['stage-sent-back', ['s1']],
    ]);
    await workflow.emit('mailbox.receipt', NOTE_TAKEN_IN);
    await workflow.agentEvent({ type: 'turnStarted', at: 3 });
    await workflow.agentEvent({ type: 'turnEnded', at: 3 });
    expect(workflow.lastFlow()?.review?.state).toBe('held');
    expect(mailOf(workflow)).toEqual([
      ['stage-held', ['m1']],
      ['stage-sent-back', ['s1']],
      ['stage-held', ['m1']],
    ]);
  });

  // Breaks when the preview names a reviewer while the demo runs, where a
  // real turn end holds nothing.
  it('ReviewerAtTurnEnd_WhileTheDemoRuns_Null', async () => {
    const workflow = await startAtPlanReady('m1', { demo: true });
    await settled();

    expect(workflow.lastFlow()?.review).toBeNull();
    expect(workflow.exported().reviewerAtTurnEnd('s1')).toBeNull();
  });

  it.each([
    {
      name: 'ReviewStage_FoldIn_HoldsSendsStageHeldAndStartsNoCountdown',
      reviewer: 'm1',
      review: {
        stage: 'planReady',
        state: 'held',
        reviewer: 'm1',
        subject: PLAN_FILE,
        heldAt: START,
        handOff: { messageId: 1, takenInTurn: null },
      },
      countdownEndsAt: null,
      mail: [['stage-held', ['m1']]],
      chatCalls: [],
    },
    {
      name: 'ReviewStage_NoReviewer_CountsDownAsBefore',
      reviewer: null,
      review: null,
      countdownEndsAt: START + 10_000,
      mail: [],
      chatCalls: MADE,
    },
  ])(
    '$name',
    async ({ reviewer, review, countdownEndsAt, mail, chatCalls }) => {
      const workflow = await startAtPlanReady(reviewer);
      await settled();

      expect(workflow.lastFlow()?.review).toEqual(review);
      expect(workflow.lastFlow()?.countdownEndsAt).toBe(countdownEndsAt);
      expect(mailOf(workflow)).toEqual(mail);
      workflow.time.advance(10_000);
      await settled();
      expect(workflow.chatCalls).toEqual(chatCalls);
    },
  );

  // Breaks if a live turn end folds before the plan written in its turn is
  // read, a failed or hung read drops the turn end, or a later event or clear
  // of the session folds ahead of the waiting turn end.
  it.each<{
    name: string;
    read: 'lands' | 'fails' | 'hangs' | 'heldUntilReleased';
    after: AgentEvent[];
    clearsInTheWait: boolean;
    waitMs: number;
    ended: object;
    lastRunning: boolean;
    logged: string[];
  }>([
    {
      name: 'a plan written in the turn, not yet read: held in the same write',
      read: 'lands',
      after: [],
      clearsInTheWait: false,
      waitMs: 0,
      ended: HELD_TURN_END,
      lastRunning: false,
      logged: [],
    },
    {
      name: 'the plan read fails: the turn still ends',
      read: 'fails',
      after: [],
      clearsInTheWait: false,
      waitMs: 0,
      ended: { stage: 'plan', turnRunning: false, review: null },
      lastRunning: false,
      logged: ['plan file not read'],
    },
    {
      name: 'the plan read never settles: the turn ends at the wait limit',
      read: 'hangs',
      after: [],
      clearsInTheWait: false,
      waitMs: PLAN_READ_WAIT_MS,
      ended: { stage: 'plan', turnRunning: false, review: null },
      lastRunning: false,
      logged: ['plan read for s1'],
    },
    {
      name: 'a turn start in the same burst folds after the held turn end',
      read: 'lands',
      after: [{ type: 'turnStarted', at: 2 }],
      clearsInTheWait: false,
      waitMs: 0,
      ended: HELD_TURN_END,
      lastRunning: true,
      logged: [],
    },
    {
      name: 'a /clear during the read folds after the held turn end',
      read: 'heldUntilReleased',
      after: [],
      clearsInTheWait: true,
      waitMs: 0,
      ended: HELD_TURN_END,
      lastRunning: false,
      logged: [],
    },
  ])(
    'TurnEnded_FoldsAfterThePlanRead: $name',
    async ({
      read,
      after,
      clearsInTheWait,
      waitMs,
      ended,
      lastRunning,
      logged,
    }) => {
      const files = createMemoryFiles();
      let releaseRead: () => void = () => undefined;
      const released = new Promise<void>((release) => {
        releaseRead = () => release();
      });
      const planReads: Record<typeof read, () => Promise<string>> = {
        lands: () => files.read(PLAN_FILE),
        fails: () => Promise.reject(new Error('EACCES')),
        hangs: () => new Promise<string>(() => undefined),
        heldUntilReleased: () => released.then(() => files.read(PLAN_FILE)),
      };
      const project: MemoryFiles = {
        ...files,
        read: (path) =>
          path === PLAN_FILE ? planReads[read]() : files.read(path),
      };
      const workflow = startWithBuild({ project });
      workflow.presenters.set('s1', 'm1');
      await files.write(PLAN_FILE, PLAN);
      await workflow.openS1();
      await workflow.agentEvent(skill('wigley:build', ''));
      await workflow.agentEvent({ type: 'turnStarted', at: 1 });
      await workflow.callStepTool('s1', 'plan');
      const writesBefore = workflow.sent.length;

      await workflow.liveBurst([
        { type: 'fileWritten', at: 1, agentId: 'main', path: PLAN_FILE },
        { type: 'turnEnded', at: 1 },
        ...after,
      ]);
      if (clearsInTheWait) {
        await workflow.emit('sessions.hostSessionChanged', session('s1', 'h2'));
        await workflow.clearConversation();
      }
      releaseRead();
      await settled();
      workflow.time.advance(waitMs);
      await settled();

      const firstIdle = workflow.sent
        .slice(writesBefore)
        .find((flow) => !flow.turnRunning);
      expect(firstIdle).toMatchObject(ended);
      expect(workflow.lastFlow()?.turnRunning).toBe(lastRunning);
      expect(
        PLAN_READ_LOGS.filter((prefix) =>
          workflow.logged.some((line) => line.startsWith(prefix)),
        ),
      ).toEqual(logged);
    },
  );

  it('Restart_SavedHeldRecordWhoseReviewerWent_IsReleasedAtOpen', async () => {
    const data = await savedFlowData({
      workflow: BUILD_ID,
      stage: 'planReady',
      plan: SAVED_PLAN,
      review: SAVED_HOLD,
    });
    const workflow = startWithBuild({ data });
    await workflow.project.write(PLAN_FILE, PLAN);

    await workflow.openS1();

    expect(workflow.lastFlow()?.review).toEqual({
      ...SAVED_HOLD,
      state: 'released',
      reviewer: null,
      handOff: null,
    });
    expect(workflow.logged).toContain(
      'review of s1 released: it has no reviewer',
    );
    expect(workflow.mail.sent).toEqual([]);
  });

  it.each([
    {
      name: 'a replayed turn end past the save enters planReady',
      saved: { stage: 'plan' },
      at: AFTER_SAVE,
    },
    {
      name: 'a flow saved idle on planReady is held by the open',
      saved: { stage: 'planReady' },
      at: SAVED_AT,
    },
  ])('Restart_TurnEndedWhileClosed_Holds: $name', async ({ saved, at }) => {
    const data = await savedFlowData({
      workflow: BUILD_ID,
      plan: SAVED_PLAN,
      ...saved,
    });
    const workflow = startWithBuild({ data, autoStart: AUTO_START });
    workflow.presenters.set('s1', 'm1');
    await workflow.project.write(PLAN_FILE, PLAN);
    await workflow.openS1();

    await workflow.replayBurst([{ type: 'turnEnded', at }]);
    await settled();

    expect(workflow.lastFlow()).toMatchObject({
      stage: 'planReady',
      countdownEndsAt: null,
      review: {
        stage: 'planReady',
        state: 'held',
        reviewer: 'm1',
        subject: PLAN_FILE,
      },
    });
    expect(mailOf(workflow)).toEqual([['stage-held', ['m1']]]);
  });

  it.each([
    { name: 'the note taken in before the app closed', takenBefore: true },
    { name: 'the note taken in after the restart', takenBefore: false },
  ])(
    'Restart_AfterASendBackOfAReplayedHold_StaysRevisingUntilALaterTurnEnd: $name',
    async ({ takenBefore }) => {
      const data = await savedFlowData({
        workflow: BUILD_ID,
        stage: 'plan',
        plan: SAVED_PLAN,
      });
      const workflow = startWithBuild({ data });
      workflow.presenters.set('s1', 'm1');
      await workflow.project.write(PLAN_FILE, PLAN);
      await workflow.openS1();
      await workflow.replayBurst([{ type: 'turnEnded', at: AFTER_SAVE }]);
      await settled();
      await workflow.commands.sendBackReview({
        arg: 'split task 3',
        targetSessionId: 's1',
        callerSessionId: 'm1',
      });
      await settled();
      if (takenBefore) {
        await workflow.emit('mailbox.receipt', NOTE_TAKEN_IN);
      }
      await workflow.dispose();
      const restarted = startWithBuild({ data, project: workflow.project });
      restarted.presenters.set('s1', 'm1');
      restarted.mail.storeMail(async () => [rowMail(2)]);
      await restarted.openS1();

      await restarted.replayBurst([{ type: 'turnEnded', at: AFTER_SAVE }]);

      expect(restarted.lastFlow()?.review?.state).toBe('revising');
      expect(mailOf(restarted)).toEqual([]);
      if (!takenBefore) {
        await restarted.emit('mailbox.receipt', NOTE_TAKEN_IN);
      }
      await restarted.agentEvent({ type: 'turnStarted', at: START });
      await restarted.agentEvent({ type: 'turnEnded', at: START });
      expect(restarted.lastFlow()?.review?.state).toBe('held');
      expect(mailOf(restarted)).toEqual([['stage-held', ['m1']]]);
    },
  );

  const SAVED_REVISING: StageReview = {
    ...SAVED_HOLD,
    state: 'revising',
    handOff: null,
  };

  it.each<{
    name: string;
    saved: Partial<SessionFlow>;
    before?: AgentEvent[];
    hostSessionId?: string;
    finished?: boolean;
    stage: string;
    state: StageReview['state'] | null;
    mail: unknown[];
  }>([
    {
      name: 'a cut planning turn stays in plan',
      saved: { stage: 'plan', turnRunning: true },
      stage: 'plan',
      state: null,
      mail: [],
    },
    {
      name: 'a planning turn that finished unseen is held at plan ready',
      saved: { stage: 'plan', turnRunning: true },
      finished: true,
      stage: 'planReady',
      state: 'held',
      mail: [['stage-held', ['m1']]],
    },
    {
      name: 'a finished turn ends its replayed subagent',
      saved: { stage: 'plan', turnRunning: true },
      before: [
        {
          type: 'agentSpawned',
          at: SAVED_AT,
          agentId: 'a1',
          parentAgentId: 'main',
          agentType: 'x',
          description: 'x',
          name: 'x',
          model: null,
          effort: null,
        },
      ],
      finished: true,
      stage: 'planReady',
      state: 'held',
      mail: [['stage-held', ['m1']]],
    },
    {
      name: 'a finished turn of another host id',
      saved: { stage: 'plan', turnRunning: true },
      hostSessionId: 'h9',
      finished: true,
      stage: 'plan',
      state: null,
      mail: [],
    },
    {
      name: 'a revising record holds',
      saved: { stage: 'planReady', review: SAVED_REVISING },
      stage: 'planReady',
      state: 'held',
      mail: [['stage-held', ['m1']]],
    },
    {
      name: 'a revising record with a replayed subagent holds',
      saved: { stage: 'planReady', review: SAVED_REVISING },
      before: [
        {
          type: 'agentSpawned',
          at: SAVED_AT,
          agentId: 'a1',
          parentAgentId: 'main',
          agentType: 'x',
          description: 'x',
          name: 'x',
          model: null,
          effort: null,
        },
      ],
      stage: 'planReady',
      state: 'held',
      mail: [['stage-held', ['m1']]],
    },
    {
      name: 'a revising record with its note still waiting stays revising',
      saved: {
        stage: 'planReady',
        review: {
          ...SAVED_REVISING,
          handOff: { messageId: 2, takenInTurn: null },
        },
      },
      stage: 'planReady',
      state: 'revising',
      mail: [],
    },
    {
      name: 'another host id',
      saved: { stage: 'planReady', review: SAVED_REVISING },
      hostSessionId: 'h9',
      stage: 'planReady',
      state: 'revising',
      mail: [],
    },
    {
      name: 'a released record',
      saved: {
        stage: 'planReady',
        review: { ...SAVED_REVISING, state: 'released', reviewer: null },
      },
      stage: 'planReady',
      state: 'released',
      mail: [],
    },
  ])(
    'TurnLost_AfterARestart: $name',
    async ({
      saved,
      before = [],
      hostSessionId = 'h1',
      finished = false,
      stage,
      state,
      mail,
    }) => {
      const data = await savedFlowData({
        workflow: BUILD_ID,
        plan: SAVED_PLAN,
        ...saved,
      });
      const workflow = startWithBuild({ data, autoStart: AUTO_START });
      workflow.presenters.set('s1', 'm1');
      workflow.mail.storeMail(async () => [rowMail(2)]);
      await workflow.project.write(PLAN_FILE, PLAN);
      await workflow.openS1();
      await workflow.replayBurst(before);

      await workflow.emit('chat.turnLost', {
        sessionId: 's1',
        hostSessionId,
        finished,
      });
      await settled();

      expect(workflow.lastFlow()?.stage).toBe(stage);
      expect(workflow.lastFlow()?.review?.state ?? null).toBe(state);
      expect(workflow.lastFlow()?.countdownEndsAt).toBeNull();
      expect(mailOf(workflow)).toEqual(mail);
      workflow.time.advance(10_000);
      await settled();
      expect(workflow.chatCalls).toEqual([]);
    },
  );

  it('Restart_NoteTakenInWhileThePluginWasStopped_ReplayedTurnEndHolds', async () => {
    const data = await savedFlowData({
      workflow: BUILD_ID,
      plan: SAVED_PLAN,
      stage: 'planReady',
      review: {
        ...SAVED_REVISING,
        handOff: { messageId: 2, takenInTurn: null },
      },
    });
    const workflow = startWithBuild({ data });
    workflow.presenters.set('s1', 'm1');
    workflow.mail.storeMail(async () => [rowMail(2, [NOTE_TAKEN_IN])]);
    await workflow.project.write(PLAN_FILE, PLAN);
    await workflow.openS1();

    await workflow.replayBurst([{ type: 'turnEnded', at: AFTER_SAVE }]);
    await settled();

    expect(workflow.lastFlow()?.review?.state).toBe('held');
    expect(mailOf(workflow)).toEqual([['stage-held', ['m1']]]);
  });

  it('NoteTakenIn_WhileAnEarlierTurnEndWaitsOnThePlanRead_HoldsAfterTheNotesTurn', async () => {
    const files = createMemoryFiles();
    let planRead: Promise<void> = Promise.resolve();
    const workflow = startWithBuild({
      project: {
        ...files,
        read: (path) =>
          path === PLAN_FILE
            ? planRead.then(() => files.read(path))
            : files.read(path),
      },
    });
    workflow.presenters.set('s1', 'm1');
    await files.write(PLAN_FILE, PLAN);
    await workflow.openS1();
    await workflow.agentEvent(skill('wigley:build', ''));
    await workflow.agentEvent({ type: 'turnStarted', at: 1 });
    await workflow.callStepTool('s1', 'plan');
    await workflow.liveBurst([
      { type: 'fileWritten', at: 1, agentId: 'main', path: PLAN_FILE },
      { type: 'turnEnded', at: 1 },
    ]);
    await settled();
    await workflow.commands.sendBackReview({
      arg: 'split task 3',
      targetSessionId: 's1',
      callerSessionId: 'm1',
    });
    await settled();
    let releaseRead: () => void = () => undefined;
    planRead = new Promise((release) => {
      releaseRead = () => release();
    });

    await workflow.liveBurst([
      { type: 'fileWritten', at: 2, agentId: 'main', path: PLAN_FILE },
      { type: 'turnEnded', at: 2 },
    ]);
    await workflow.emit('mailbox.receipt', NOTE_TAKEN_IN);
    releaseRead();
    await settled();

    expect(workflow.lastFlow()?.review?.state).toBe('revising');
    await workflow.agentEvent({ type: 'turnStarted', at: 3 });
    await workflow.agentEvent({ type: 'turnEnded', at: 3 });
    await settled();
    expect(workflow.lastFlow()?.review?.state).toBe('held');
    expect(mailOf(workflow)).toEqual([
      ['stage-held', ['m1']],
      ['stage-sent-back', ['s1']],
      ['stage-held', ['m1']],
    ]);
  });

  it('TurnLost_WithNoRevision_ChangesNothing', async () => {
    const data = await savedFlowData({
      workflow: BUILD_ID,
      plan: SAVED_PLAN,
      stage: 'plan',
    });
    const workflow = startWithBuild({ data, autoStart: AUTO_START });
    workflow.presenters.set('s1', 'm1');
    await workflow.project.write(PLAN_FILE, PLAN);
    await workflow.openS1();
    await workflow.replayBurst([]);
    const flow = workflow.lastFlow();
    const mail = mailOf(workflow);

    await workflow.emit('chat.turnLost', {
      sessionId: 's1',
      hostSessionId: 'h1',
      finished: false,
    });
    await settled();

    expect(workflow.lastFlow()).toEqual(flow);
    expect(mailOf(workflow)).toEqual(mail);
  });

  it('Restart_CutPlanningTurn_WaitsForALaterTurnToMove', async () => {
    const data = await savedFlowData({
      workflow: BUILD_ID,
      plan: SAVED_PLAN,
      stage: 'plan',
      turnRunning: true,
    });
    const workflow = startWithBuild({ data, autoStart: AUTO_START });
    await workflow.project.write(PLAN_FILE, PLAN);
    await workflow.openS1();
    await workflow.replayBurst([]);
    await settled();

    expect(workflow.lastFlow()).toMatchObject({
      stage: 'plan',
      countdownEndsAt: null,
    });
    await workflow.agentEvent({ type: 'turnStarted', at: AFTER_SAVE });
    await workflow.agentEvent({ type: 'turnEnded', at: AFTER_SAVE });
    await settled();

    expect(workflow.lastFlow()).toMatchObject({
      stage: 'planReady',
      countdownEndsAt: START + 10_000,
    });
  });

  // Breaks if a flow whose turn ended while the plugin was off stays cut on a
  // row chat holds at rest, or one still at work or attaching counts as ended.
  it.each<{
    given: string;
    row: Partial<ChatSessionInfo>;
    stage: string;
    turnCut: boolean;
  }>([
    { given: 'held at rest', row: {}, stage: 'planReady', turnCut: false },
    {
      given: 'still attaching',
      row: { pid: null },
      stage: 'plan',
      turnCut: true,
    },
    {
      given: 'working',
      row: { activity: 'working' },
      stage: 'plan',
      turnCut: true,
    },
    {
      given: 'with background work',
      row: { background: 1 },
      stage: 'plan',
      turnCut: true,
    },
    {
      given: 'with no process',
      row: { running: false },
      stage: 'plan',
      turnCut: true,
    },
    {
      given: 'restarted since the cut, with no turn yet',
      row: { endedTurn: false },
      stage: 'plan',
      turnCut: true,
    },
  ])(
    'openRowsAlreadyOpen_CutPlanningTurn: a row $given',
    async ({ row, stage, turnCut }) => {
      const data = await savedFlowData({
        workflow: BUILD_ID,
        plan: SAVED_PLAN,
        stage: 'plan',
        turnRunning: true,
      });
      const workflow = startWithBuild({ data, autoStart: AUTO_START });
      await workflow.project.write(PLAN_FILE, PLAN);
      workflow.state.publish(coreAgentHarnessesSlot).set(
        'claude',
        harnessInfo({
          profiles: [{ name: 'personal', configDir: '~/.c' }],
        }),
      );
      workflow.state
        .publish(sessionsRowsSlot)
        .set('s1', sessionRow('s1', { hostSessionId: 'h1', projectDir: '/r' }));
      workflow.state.publish(chatSessionSlot).set('s1', {
        ...chatHeld('s1', 'personal'),
        pid: 12,
        endedTurn: true,
        ...row,
      });

      workflow.ready();
      await settled();

      expect(workflow.lastFlow()).toMatchObject({ stage, turnCut });
    },
  );

  it('TurnLost_OfALiveTurn_LeavesTheFlowCut', async () => {
    const data = await savedFlowData({
      workflow: BUILD_ID,
      plan: SAVED_PLAN,
      stage: 'make',
    });
    const workflow = startWithBuild({ data });
    await workflow.project.write(PLAN_FILE, PLAN);
    await workflow.openS1();
    await workflow.agentEvent({ type: 'turnStarted', at: AFTER_SAVE });

    await workflow.emit('chat.turnLost', {
      sessionId: 's1',
      hostSessionId: 'h1',
      finished: false,
    });
    await settled();

    expect(workflow.lastFlow()).toMatchObject({
      stage: 'make',
      turnRunning: false,
      turnCut: true,
    });
  });

  it('PresenterAppears_IdleOnTheReviewedStage_Holds', async () => {
    const workflow = await startAtPlanReady(null);
    expect(workflow.lastFlow()?.countdownEndsAt).toBe(START + 10_000);

    await workflow.changePresenter('s1', 'm1');

    expect(workflow.lastFlow()).toMatchObject({
      countdownEndsAt: null,
      review: { state: 'held', reviewer: 'm1', subject: PLAN_FILE },
    });
    expect(mailOf(workflow)).toEqual([['stage-held', ['m1']]]);
    workflow.time.advance(10_000);
    await settled();
    expect(workflow.chatCalls).toEqual([]);
  });

  // Breaks if the managers route's disposal at quit (managers stops before
  // workflow) is read as an unlink and releases the hold for good.
  it('PresenterRouteRemoved_HeldWorker_KeepsTheHold', async () => {
    const workflow = await startAtPlanReady('m1');
    const held = workflow.lastFlow()?.review;

    await workflow.removePresenterRoute();
    await workflow.dispose();

    expect(workflow.lastFlow()?.review).toEqual(held);
    expect(held).toMatchObject({ state: 'held', reviewer: 'm1' });
    const restarted = startWithBuild({
      data: workflow.data,
      project: workflow.project,
      autoStart: AUTO_START,
    });
    restarted.presenters.set('s1', 'm1');
    await restarted.openS1();
    expect(restarted.lastFlow()?.review).toEqual(held);
    expect([...mailOf(workflow), ...mailOf(restarted)]).toEqual([
      ['stage-held', ['m1']],
    ]);
  });

  it('PresenterChanged_WhileTheDemoRuns_LeavesTheRecord_ThenRechecksWhenItEnds', async () => {
    const workflow = await startAtPlanReady('m1');
    await workflow.setDemoRunning(true);

    await workflow.changePresenter('s1', 'm2');

    expect(workflow.lastFlow()?.review?.reviewer).toBe('m1');
    await workflow.setDemoRunning(false);
    expect(workflow.lastFlow()?.review).toMatchObject({
      state: 'held',
      reviewer: 'm2',
    });
    expect(mailOf(workflow)).toEqual([
      ['stage-held', ['m1']],
      ['stage-held', ['m2']],
    ]);
  });

  it.each([
    {
      name: 'a reviewing route holds',
      reviewer: 'm1',
      review: { state: 'held', reviewer: 'm1' },
      chatCalls: [],
    },
    {
      name: 'no route runs clearAndMake',
      reviewer: null,
      review: null,
      chatCalls: MADE,
    },
  ])(
    'EntryWhileTheDemoRuns_CountdownWaits_ThenHoldsOrRunsWhenItEnds: $name',
    async ({ reviewer, review, chatCalls }) => {
      const workflow = await startAtPlanReady(reviewer, { demo: true });
      expect(workflow.lastFlow()?.review).toBeNull();
      workflow.time.advance(10_000);
      await settled();
      expect(workflow.chatCalls).toEqual([]);
      expect(workflow.lastFlow()?.countdownEndsAt).toBe(START + 10_000);

      await workflow.setDemoRunning(false);
      workflow.time.advance(0);
      await settled();

      expect(workflow.lastFlow()?.countdownEndsAt).toBeNull();
      if (review === null) {
        expect(workflow.lastFlow()?.review).toBeNull();
      } else {
        expect(workflow.lastFlow()?.review).toMatchObject(review);
      }
      expect(workflow.chatCalls).toEqual(chatCalls);
    },
  );

  it('ApproveReviewCommand_HeldForTheCaller_EndsTheHoldAndRunsClearAndMake', async () => {
    const workflow = await startAtPlanReady('m1');

    await workflow.commands.approveReview({
      arg: '',
      targetSessionId: 's1',
      callerSessionId: 'm1',
    });
    await settled();

    expect(workflow.lastFlow()?.review).toBeNull();
    expect(workflow.chatCalls).toEqual(MADE);
    expect(workflow.logged).toContain('Approved "s1": Clear & build runs.');
  });

  it.each<{
    name: string;
    stopped: boolean;
    targetSessionId?: string;
    error: string;
  }>([
    {
      name: 'no target',
      stopped: false,
      error:
        "Name the worker: run workflow.approveReview with session set to the worker's row id.",
    },
    {
      name: 'the part stopped',
      stopped: true,
      targetSessionId: 's1',
      error: 'The workflow plugin stopped: nothing was decided.',
    },
  ])(
    'ApproveReviewCommand_Refused_ThrowsAndKeepsTheHold: $name',
    async ({ stopped, targetSessionId, error }) => {
      const workflow = await startAtPlanReady('m1');
      if (stopped) {
        await workflow.dispose();
      }

      await expect(
        workflow.commands.approveReview({
          arg: '',
          targetSessionId,
          callerSessionId: 'm1',
        }),
      ).rejects.toThrow(error);
      expect(workflow.lastFlow()?.review?.state).toBe('held');
    },
  );

  it('RunAction_UsersClearAndMakeOnAHeldWorker_SendsStageReleased', async () => {
    const workflow = await startAtPlanReady('m1');

    await workflow.invokeHandlers.get('runAction')?.({
      sessionId: 's1',
      action: CLEAR_AND_MAKE,
      callerSessionId: null,
    } as never);
    await settled();

    expect(workflow.lastFlow()?.review).toBeNull();
    expect(workflow.chatCalls).toEqual(MADE);
    expect(mailOf(workflow)).toEqual([
      ['stage-held', ['m1']],
      ['stage-released', ['m1']],
    ]);
    expect(workflow.logged).toContain(
      'review of s1 ended by the user: stage-released to m1',
    );
  });
});
