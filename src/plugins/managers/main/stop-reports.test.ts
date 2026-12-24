import { describe, expect, it } from 'vitest';
import {
  type ChatEntry,
  MAIN_AGENT_ID,
  type ProcessActivity,
  type TurnBlock,
} from '../../../contracts/agent';
import { createSlotStore } from '../../../shared/state/slot-store';
import type { ChatSessionInfo } from '../../chat/contract';
import type {
  CheckState,
  RootFacts,
  SessionFacts,
} from '../../checks/contract';
import type { HeldRound } from '../../forms/contract';
import type {
  GateOutcome,
  MailKind,
  MailMessage,
  RowMail,
  SendRequest,
  SendResult,
  TerminalAction,
} from '../../mailbox/contract';
import {
  type SessionFlow,
  type StageReview,
  sampleFlow,
  workflowFlowsSlot,
} from '../../workflow/contract';
import { createManagerHooks } from './hooks';
import { createRunStarts } from './run-starts';
import {
  createStopReports,
  lastReplyLines,
  type StopWait,
  stopReportText,
} from './stop-reports';
import type { WaitedItem } from './waited-work';

const flush = () => new Promise<void>((settle) => setImmediate(settle));

function assistant(agentId: string, text: string): ChatEntry {
  return {
    kind: 'assistant',
    id: `${agentId}-${text.length}`,
    at: 0,
    agentId,
    text,
    streaming: false,
    raw: [],
  };
}

function user(text: string): ChatEntry {
  return {
    kind: 'user',
    id: `user-${text.length}`,
    at: 0,
    text,
    images: [],
    delivery: null,
    raw: [],
  };
}

const NOTE_LINE =
  'Follow your pinned manager rules. Then nudge the worker with send_message, kind answer, replyTo this event\'s id, to: ["row-w"], or ask the user with your own form.';

const OPEN_FORM = { on: 'open-form' } as const;

const PLAN_HOLD = { on: 'plan-hold' } as const;

const RESULT_41: TerminalAction = { on: 'result', message: 41 };

const BLOCKER_41: TerminalAction = { on: 'blocker', message: 41 };

const ANSWER_41: TerminalAction = { on: 'answer', message: 41 };

describe('lastReplyLines', () => {
  it.each([
    {
      given: 'no assistant entry',
      entries: [user('hello')],
      lines: [],
    },
    {
      given: 'blank and trailing white space',
      entries: [assistant(MAIN_AGENT_ID, 'a\n\nb  \n')],
      lines: ['a', 'b'],
    },
    {
      given: "a subagent's text after the main reply",
      entries: [
        assistant(MAIN_AGENT_ID, 'main one\nmain two'),
        assistant('agent-7', 'sub text'),
      ],
      lines: ['main one', 'main two'],
    },
    {
      given: 'eight lines with blank lines between',
      entries: [
        assistant(
          MAIN_AGENT_ID,
          ['l1', 'l2', 'l3', 'l4', 'l5', 'l6', 'l7', 'l8'].join('\n\n'),
        ),
      ],
      lines: ['l3', 'l4', 'l5', 'l6', 'l7', 'l8'],
    },
    {
      given: 'a line of 250 code points',
      entries: [assistant(MAIN_AGENT_ID, 'x'.repeat(250))],
      lines: [`${'x'.repeat(199)}…`],
    },
  ])('lastReplyLines_PicksTheMainReply: $given', ({ entries, lines }) => {
    expect(lastReplyLines(entries, 6)).toEqual(lines);
  });
});

describe('stopReportText', () => {
  it.each<{
    given: string;
    how: 'idle' | 'rested';
    wait?: StopWait;
    terminal?: TerminalAction | null;
    flow: Pick<SessionFlow, 'workflow' | 'stage'> | null;
    lines: string[];
    text: string;
  }>([
    {
      given: 'a finished turn with lines',
      how: 'idle',
      flow: null,
      lines: ['Done.', 'Tests pass.'],
      text: `Worker "Docs audit" (row row-w, project wigley-agents) finished its turn.\nIts last reply ends:\n> Done.\n> Tests pass.\n${NOTE_LINE}`,
    },
    {
      given: 'an ended process with no lines',
      how: 'rested',
      flow: null,
      lines: [],
      text: `Worker "Docs audit" (row row-w, project wigley-agents) its process ended.\nIts last reply holds no text.\n${NOTE_LINE}`,
    },
    {
      given: 'a worker with a flow',
      how: 'idle',
      flow: { workflow: 'p:large', stage: 'planReady' },
      lines: ['Plan ready.'],
      text: `Worker "Docs audit" (row row-w, project wigley-agents) finished its turn.\nIts workflow is p:large at stage planReady.\nIts last reply ends:\n> Plan ready.\n${NOTE_LINE}`,
    },
    {
      given: 'a finished turn after a result',
      how: 'idle',
      terminal: RESULT_41,
      flow: { workflow: 'p:large', stage: 'planReady' },
      lines: ['Done.'],
      text: `Worker "Docs audit" (row row-w, project wigley-agents) finished its turn.\nIts workflow is p:large at stage planReady.\nIt sent you a result (#41) this turn.\nIts last reply ends:\n> Done.\n${NOTE_LINE}`,
    },
    {
      given: 'a finished turn after an answer',
      how: 'idle',
      terminal: ANSWER_41,
      flow: null,
      lines: ['Done.'],
      text: `Worker "Docs audit" (row row-w, project wigley-agents) finished its turn.\nIt sent you an answer (#41) this turn.\nIts last reply ends:\n> Done.\n${NOTE_LINE}`,
    },
    {
      given: 'a finished turn waiting on its open form',
      how: 'idle',
      terminal: OPEN_FORM,
      flow: { workflow: 'p:large', stage: 'planReady' },
      lines: ['Asked.'],
      text: `Worker "Docs audit" (row row-w, project wigley-agents) finished its turn.\nIts workflow is p:large at stage planReady.\nIt waits on an open form of its own.\nIts last reply ends:\n> Asked.\n${NOTE_LINE}`,
    },
    {
      given: 'a finished turn whose plan is held',
      how: 'idle',
      terminal: PLAN_HOLD,
      flow: null,
      lines: ['Plan ready.'],
      text: `Worker "Docs audit" (row row-w, project wigley-agents) finished its turn.\nIts plan is held for review.\nIts last reply ends:\n> Plan ready.\n${NOTE_LINE}`,
    },
    {
      given: 'a finished turn with no terminal action',
      how: 'idle',
      terminal: null,
      flow: null,
      lines: ['Done.'],
      text: `Worker "Docs audit" (row row-w, project wigley-agents) finished its turn.\nIt ended its turn with no result, blocker, question, open form or plan hold.\nIts last reply ends:\n> Done.\n${NOTE_LINE}`,
    },
    {
      given: 'a finished turn waiting on its own work after a blocker',
      how: 'idle',
      wait: { on: 'own-work', running: 3 },
      terminal: { on: 'blocker', message: 7 },
      flow: null,
      lines: ['Waiting.'],
      text: `Worker "Docs audit" (row row-w, project wigley-agents) finished its turn.\nIt still waits on 3 subagents or background tasks of its own.\nIt sent you a blocker (#7) this turn.\nIts last reply ends:\n> Waiting.\n${NOTE_LINE}`,
    },
    {
      given: 'a finished turn waiting on its own work',
      how: 'idle',
      wait: { on: 'own-work', running: 3 },
      flow: null,
      lines: ['Waiting.'],
      text: `Worker "Docs audit" (row row-w, project wigley-agents) finished its turn.\nIt still waits on 3 subagents or background tasks of its own.\nIts last reply ends:\n> Waiting.\n${NOTE_LINE}`,
    },
  ])(
    'stopReportText_HowAndLines: $given',
    ({ how, wait, terminal, flow, lines, text }) => {
      expect(
        stopReportText({
          workerTitle: 'Docs audit',
          workerId: 'row-w',
          project: 'wigley-agents',
          how,
          wait,
          terminal,
          flow,
          lines,
          hookLines: [NOTE_LINE],
        }),
      ).toBe(text);
    },
  );
});

// A send, as [its recipients, its kind, its body, and what the event adds: whether a `worker-stopped` or
// `worker-ended` needs the manager, what ended the run and what a `worker-stopped` waits on, or whether a
// `worker-stalled` needs the manager, how long it waited and on how much].
type SendCall = [string, MailKind, string, Record<string, unknown> | null];

function callOf(request: SendRequest): SendCall {
  const { data } = request;
  let detail: Record<string, unknown> | null = null;
  if (data?.kind === 'worker-stopped') {
    detail = {
      needsManager: data.needsManager,
      terminal: data.terminal,
      waitingOn: data.waitingOn,
    };
  } else if (data?.kind === 'worker-ended') {
    detail = { needsManager: data.needsManager, terminal: data.terminal };
  } else if (data?.kind === 'worker-stalled') {
    detail = {
      needsManager: data.needsManager,
      minutes: data.minutes,
      running: data.running,
    };
  }
  return [request.to.join(','), request.kind, request.body, detail];
}

function detailOf(request: SendRequest): SendCall[3] {
  return callOf(request)[3];
}

function needsManager(body: string): SendCall {
  return [
    'row-m',
    'worker-stopped',
    body,
    { needsManager: true, terminal: null, waitingOn: null },
  ];
}

function answered(body: string, terminal: TerminalAction | null): SendCall {
  return [
    'row-m',
    'worker-stopped',
    body,
    { needsManager: false, terminal, waitingOn: null },
  ];
}

function waitsOnOwnWork(
  body: string,
  terminal: TerminalAction | null = null,
): SendCall {
  return [
    'row-m',
    'worker-stopped',
    body,
    { needsManager: false, terminal, waitingOn: 'own-work' },
  ];
}

function ended(
  body: string,
  needsTheManager = false,
  terminal: TerminalAction | null = null,
): SendCall {
  return [
    'row-m',
    'worker-ended',
    body,
    { needsManager: needsTheManager, terminal },
  ];
}

// A message the worker's main agent sent its manager.
function workerMail(kind: MailKind, at: number, id = 41): RowMail {
  const message = {
    id,
    at,
    kind,
    from: { agent: { rowId: 'row-w', agentId: null, title: 'Docs audit' } },
    to: ['row-m'],
  } as unknown as MailMessage;
  return { message, receipts: [] };
}

// The fake clock's reading.
const NOW = 1_700_000_000_000;

const NO_FACTS_FOUND: SessionFacts = { roots: [], checks: [] };

const APP = '/work/app';

const LIB = '/work/lib';

// Epoch ms of a local time on December 6, 2026.
function localAt(hour: number, minute: number): number {
  return new Date(2026, 11, 6, hour, minute).getTime();
}

// The facts of `root` with nothing to say, `fields` over them.
function rootFacts(root: string, fields: Partial<RootFacts> = {}): RootFacts {
  return {
    root,
    branch: 'main',
    head: null,
    base: null,
    contentId: null,
    diff: null,
    deletedTests: [],
    skippedTests: [],
    commits: [],
    unknown: null,
    ...fields,
  };
}

function check(
  kind: string,
  state: CheckState['state'],
  at: number | null,
  root = APP,
): CheckState {
  return {
    kind,
    root,
    state,
    command: at === null ? null : `npm run ${kind}`,
    at,
    paths: [],
    uncounted: null,
  };
}

// One root whose only check is `tests` in `state` at 14:02, `fields` over its facts.
function testsFacts(
  state: CheckState['state'],
  fields: Partial<RootFacts> = {},
): SessionFacts {
  return {
    roots: [rootFacts(APP, fields)],
    checks: [check('tests', state, localAt(14, 2))],
  };
}

const LET_THROUGH: GateOutcome = {
  nudges: 2,
  letThrough: true,
  missing: [
    'tests failed: the last `npm test` in app failed at 14:01.',
    'This work changed app and reported nothing.',
  ],
};

const BLOCKED_ONCE: GateOutcome = {
  nudges: 1,
  letThrough: false,
  missing: ['This work changed app and reported nothing.'],
};

const HELD_ROUND: HeldRound = {
  roundId: 'round-1',
  presentIn: 'row-m',
  stop: 'before-user',
  heading: 'Docs audit',
  handedOffTurn: null,
};

// The fields of the worker's flow the test sets; the rest take a new flow's.
type FlowFields = Partial<Omit<SessionFlow, 'sessionId' | 'projectDir'>>;

const PLAN_READY = { workflow: 'p:large', stage: 'planReady' } as const;

const HELD_REVIEW: StageReview = {
  stage: 'planReady',
  state: 'held',
  reviewer: 'row-m',
  subject: '/p/docs/features/x/plan-x/plan.md',
  heldAt: 1_700_000_000_000,
  handOff: { messageId: 1, takenInTurn: null },
};

// The worker's flow once its turn's end folded into a hold for its manager's review.
const HELD_FLOW: FlowFields = {
  ...PLAN_READY,
  turnRunning: false,
  review: HELD_REVIEW,
};

// The worker's flow before its turn's end folded.
const RUNNING_FLOW: FlowFields = { ...PLAN_READY, turnRunning: true };

const SETTLED_FLOW: FlowFields = { ...PLAN_READY, turnRunning: false };

interface FinishedRow {
  given: string;
  event: {
    sessionId: string;
    how: 'idle' | 'rested';
    turn: number;
    compactionOnly: boolean;
  };
  managerRunning?: boolean;
  held?: readonly HeldRound[];
  // The worker's presenter route is gone.
  noRoute?: true;
  flow?: FlowFields;
  result?: 'refused' | 'rejects';
  // The worker's running subagents and background tasks.
  background?: number;
  sends: SendCall[];
  log: string[];
  // The stall timers armed after the turn end.
  timers?: number;
}

const BASE_REPORT = {
  workerTitle: 'Docs audit',
  workerId: 'row-w',
  project: 'wigley-agents',
  how: 'idle',
  flow: null,
  lines: ['Done.'],
  hookLines: [NOTE_LINE],
} as const;

const REPORT = stopReportText({ ...BASE_REPORT, terminal: null });

const ENDED_WAIT_REPORT = stopReportText({
  ...BASE_REPORT,
  terminal: null,
  waitEnded: true,
});

const ONE_UNRECORDED = [
  '- 1 more the app has no record of: unknown if running.',
];

function waitedItem(
  label: string,
  state: WaitedItem['state'],
  kind: WaitedItem['kind'] = 'task',
): WaitedItem {
  return { id: label, kind, label, state, lastAt: null, tool: null };
}

const ENDED_TASK = waitedItem('Background task "Run full suite"', 'ended');

const RUNNING_TASK = waitedItem('Background task "Run full suite"', 'running');

const UNKNOWN_TASK = waitedItem('Background task "Watch"', 'unknown');

const ACTIVE_SUBAGENT = waitedItem(
  'Subagent "Fix stop gate"',
  'running',
  'subagent',
);

const QUIET_SUBAGENT = waitedItem(
  'Subagent "Fix stop gate"',
  'unknown',
  'subagent',
);

const UNROUTED_REPORT = stopReportText({
  ...BASE_REPORT,
  terminal: null,
  hookLines: [],
});

const FLOW_REPORT = stopReportText({
  ...BASE_REPORT,
  terminal: null,
  flow: PLAN_READY,
});

const PLAN_HOLD_FLOW_REPORT = stopReportText({
  ...BASE_REPORT,
  terminal: PLAN_HOLD,
  flow: PLAN_READY,
});

const RESTED_REPORT = stopReportText({ ...BASE_REPORT, how: 'rested' });

const RESTED_FLOW_REPORT = stopReportText({
  ...BASE_REPORT,
  how: 'rested',
  flow: PLAN_READY,
});

const RESTED_SILENT_REPORT = stopReportText({
  ...BASE_REPORT,
  how: 'rested',
  terminal: null,
});

const RESTED_OPEN_FORM_REPORT = stopReportText({
  ...BASE_REPORT,
  how: 'rested',
  terminal: OPEN_FORM,
});

const OPEN_FORM_REPORT = stopReportText({
  ...BASE_REPORT,
  terminal: OPEN_FORM,
});

const OWN_WORK_REPORT = stopReportText({
  ...BASE_REPORT,
  wait: { on: 'own-work', running: 2 },
});

const OWN_WORK_OPEN_FORM_REPORT = stopReportText({
  ...BASE_REPORT,
  wait: { on: 'own-work', running: 2 },
  terminal: OPEN_FORM,
});

const OWN_WORK_FLOW_REPORT = stopReportText({
  ...BASE_REPORT,
  wait: { on: 'own-work', running: 2 },
  flow: PLAN_READY,
});

const WORKER_IDLE = {
  sessionId: 'row-w',
  how: 'idle',
  turn: 3,
  compactionOnly: false,
} as const;

const SENT_LINE = 'stop report: Docs audit → Boss';

const HELD_LINE = 'stop report skipped: Docs audit held for review';

const DROPPED_LINE =
  'stop report dropped: Docs audit was forgotten or unlinked while its stop was read';

// A stop reports module over fakes the test can change between calls: the worker's manager (null once unlinked), its
// running subagents and tasks, its held rounds, its entries, its flow in a real `workflow.flows` slot, the manager's
// mail, the stall minutes, real run starts from a part started at NOW, and timers that run only when the test fires
// them.
function reportsFixture(
  options: {
    managerRunning?: boolean;
    held?: readonly HeldRound[];
    noRoute?: true;
    flow?: FlowFields;
    result?: 'refused' | 'rejects';
  } = {},
) {
  const store = createSlotStore(() => undefined);
  const flows = store.publish(workflowFlowsSlot);
  const setFlow = (fields: FlowFields): void => {
    flows.set('row-w', sampleFlow('row-w', '/p', fields));
  };
  if (options.flow !== undefined) {
    setFlow(options.flow);
  }
  const requests: SendRequest[] = [];
  const log: string[] = [];
  // Each `stopped` call: the worker, the turn and the block.
  const stops: [string, number | null, string][] = [];
  const titles: Record<string, string> = {
    'row-m': 'Boss',
    'row-n': 'Lead',
    'row-w': 'Docs audit',
  };
  const fake = {
    // The worker's manager; null for a row that is no worker.
    managerId: 'row-m' as string | null,
    now: NOW,
    background: 0,
    activity: 'idle' as ProcessActivity,
    processRuns: true,
    userStopped: false,
    // What the provider refused the worker's turn for.
    blocked: null as TurnBlock | null,
    held: options.held ?? [],
    entries: [assistant(MAIN_AGENT_ID, 'Done.')] as ChatEntry[],
    stallMinutes: 30,
    flaggedWakeStreak: 3,
    // Each set timer not yet cleared or fired, by handle.
    timers: new Map<number, { run: () => void; ms: number }>(),
    // What `factsOf` returns; `factsWait` instead while set.
    facts: NO_FACTS_FOUND,
    factsWait: null as Promise<SessionFacts> | null,
    // The `since` of each facts read.
    sinceReads: [] as [string, string][][],
    // The gate's outcome, cleared by `eventSent` as the gate clears it.
    gate: null as GateOutcome | null,
    // The outcome each `eventSent` call handed the gate.
    delivered: [] as (GateOutcome | null)[],
    // What `messagesOf` lists for the manager; `mailWait` instead while set.
    mail: [] as RowMail[],
    mailWait: null as Promise<readonly RowMail[]> | null,
    // Whether the mailbox refuses each send while set.
    sendFails: false,
    openWork: false as boolean | 'rejects',
    waited: [] as readonly WaitedItem[],
    ended: [] as string[],
    looks: [] as string[],
  };
  const chatListeners: (() => void)[] = [];
  let nextHandle = 1;
  const flowsRead = store.read(workflowFlowsSlot, 'test');
  const runStarts = createRunStarts({ now: () => fake.now });
  const stopReports = createStopReports({
    state: () => {
      const workers: Record<string, string> =
        fake.managerId === null ? {} : { 'row-w': fake.managerId };
      return {
        managers: {
          'row-m': { answersForms: false },
          'row-n': { answersForms: false },
        },
        workers,
        ended: {},
      };
    },
    mailbox: {
      send: async (request): Promise<SendResult> => {
        requests.push(request);
        if (options.result === 'rejects') {
          throw new Error('gone');
        }
        return options.result === 'refused' || fake.sendFails
          ? { ok: false, refusal: 'no row row-m' }
          : { ok: true, id: requests.length, receipts: Promise.resolve([]) };
      },
      messagesOf: (rowId) =>
        fake.mailWait ??
        Promise.resolve(rowId === 'row-w' ? [] : [...fake.mail]),
    },
    chatSessions: {
      get: (key) => {
        if (key === 'row-m' || key === 'row-n') {
          return {
            running: options.managerRunning ?? true,
          } as ChatSessionInfo;
        }
        return key === 'row-w'
          ? ({
              running: fake.processRuns,
              userStopped: fake.userStopped,
              activity: fake.activity,
              background: fake.background,
              blocked: fake.blocked,
            } as ChatSessionInfo)
          : undefined;
      },
      all: () => new Map(),
      on: (listener) => {
        chatListeners.push(() =>
          listener('row-w', {
            running: fake.processRuns,
            activity: fake.activity,
            background: fake.background,
          } as ChatSessionInfo),
        );
        return { dispose: () => undefined };
      },
    },
    waitedWork: {
      holds: (_sessionId, id) => !fake.ended.includes(id),
      look: async (sessionId) => {
        fake.looks.push(sessionId);
      },
      read: async () => fake.waited,
    },
    entries: {
      get: (key) => (key === 'row-w' ? fake.entries : []),
      on: () => ({ dispose: () => undefined }),
    },
    held: {
      get: (key) => (key === 'row-w' ? fake.held : undefined),
      all: () => new Map([['row-w', fake.held]]),
      on: () => ({ dispose: () => undefined }),
    },
    flows: flowsRead,
    sessions: {
      closeRefusal: () => null,
      project: () => 'wigley-agents',
      presenterOf: () =>
        options.noRoute === true
          ? null
          : {
              presentIn: 'row-m',
              reviews: true,
              hooks: createManagerHooks({ answersForms: () => false }),
            },
    },
    title: (rowId) => titles[rowId] ?? rowId,
    now: () => fake.now,
    timers: {
      set: (run, ms) => {
        const handle = nextHandle++;
        fake.timers.set(handle, { run, ms });
        return handle;
      },
      clear: (handle) => {
        fake.timers.delete(handle);
      },
    },
    stallMinutes: () => fake.stallMinutes,
    flaggedWakeStreak: () => fake.flaggedWakeStreak,
    factsOf: (_sessionId, since) => {
      fake.sinceReads.push([...since]);
      return fake.factsWait ?? Promise.resolve(fake.facts);
    },
    gate: {
      outcomeOf: () => fake.gate,
      eventSent: (_workerId, delivered) => {
        fake.delivered.push(delivered);
        if (fake.gate === delivered) {
          fake.gate = null;
        }
      },
    },
    hasOpenWork: () =>
      fake.openWork === 'rejects'
        ? Promise.reject(new Error('no ledger'))
        : Promise.resolve(fake.openWork),
    runStartOf: (workerId) => runStarts.of(workerId),
    stopped: (workerId, turn, block) => stops.push([workerId, turn, block]),
    log: (line) => log.push(line),
  });
  // A turn start and a forget reach the run starts too, as the part wires them.
  const reports: typeof stopReports = {
    ...stopReports,
    started: (workerId) => {
      runStarts.turnStarted(workerId);
      stopReports.started(workerId);
    },
    forget: (workerId) => {
      stopReports.forget(workerId);
      runStarts.forget(workerId);
    },
  };
  // Runs every pending timer once, as if its time came.
  const fireTimers = (): void => {
    const pending = [...fake.timers];
    fake.timers.clear();
    for (const [, timer] of pending) {
      timer.run();
    }
  };
  const sends = (): SendCall[] => requests.map(callOf);
  const chatChanged = (): void => {
    for (const listener of chatListeners) {
      listener();
    }
  };
  return {
    reports,
    requests,
    sends,
    log,
    stops,
    fake,
    fireTimers,
    setFlow,
    chatChanged,
  };
}

const NOTHING_NEW_LINE =
  'stop report skipped: Docs audit wrote nothing new since its last report';

describe('createStopReports', () => {
  it.each<FinishedRow>([
    {
      given: 'a row that is no worker',
      event: {
        sessionId: 'row-x',
        how: 'idle',
        turn: 3,
        compactionOnly: false,
      },
      sends: [],
      log: [],
    },
    {
      given: 'a manager not running',
      event: WORKER_IDLE,
      managerRunning: false,
      sends: [needsManager(REPORT)],
      log: [SENT_LINE],
    },
    {
      given: 'a round held for review',
      event: WORKER_IDLE,
      held: [HELD_ROUND],
      sends: [answered(OPEN_FORM_REPORT, OPEN_FORM)],
      log: [SENT_LINE],
    },
    {
      given: 'a round held for review while its own work runs',
      event: WORKER_IDLE,
      held: [HELD_ROUND],
      background: 2,
      sends: [waitsOnOwnWork(OWN_WORK_OPEN_FORM_REPORT, OPEN_FORM)],
      log: [SENT_LINE],
      timers: 1,
    },
    {
      given: 'a finished turn that needs the manager',
      event: WORKER_IDLE,
      sends: [needsManager(REPORT)],
      log: [SENT_LINE],
    },
    {
      given: 'a send the mailbox refuses',
      event: WORKER_IDLE,
      result: 'refused',
      sends: [needsManager(REPORT)],
      log: [SENT_LINE, 'stop report not sent to Boss: no row row-m'],
    },
    {
      given: 'a send that rejects',
      event: WORKER_IDLE,
      result: 'rejects',
      sends: [needsManager(REPORT)],
      log: [SENT_LINE, 'stop report not sent to Boss: gone'],
    },
    {
      given: 'an ended process',
      event: {
        sessionId: 'row-w',
        how: 'rested',
        turn: 3,
        compactionOnly: false,
      },
      sends: [ended(RESTED_REPORT)],
      log: [SENT_LINE],
    },
    {
      given: 'an ended process while its own work ran',
      event: {
        sessionId: 'row-w',
        how: 'rested',
        turn: 3,
        compactionOnly: false,
      },
      background: 2,
      sends: [ended(RESTED_REPORT)],
      log: [SENT_LINE],
    },
    {
      given: 'an ended process with an open form',
      event: {
        sessionId: 'row-w',
        how: 'rested',
        turn: 3,
        compactionOnly: false,
      },
      held: [HELD_ROUND],
      sends: [ended(RESTED_OPEN_FORM_REPORT, false, OPEN_FORM)],
      log: [SENT_LINE],
    },
    {
      given: 'a finished turn while its own work runs',
      event: WORKER_IDLE,
      background: 2,
      sends: [waitsOnOwnWork(OWN_WORK_REPORT)],
      log: [SENT_LINE],
      timers: 1,
    },
    {
      given: 'a worker with a flow',
      event: WORKER_IDLE,
      flow: { workflow: 'p:large', stage: 'planReady' },
      sends: [needsManager(FLOW_REPORT)],
      log: [SENT_LINE],
    },
    {
      given: 'no presenter route',
      event: WORKER_IDLE,
      noRoute: true,
      sends: [needsManager(UNROUTED_REPORT)],
      log: [SENT_LINE],
    },
    {
      given: 'a stop held for review',
      event: WORKER_IDLE,
      flow: HELD_FLOW,
      sends: [],
      log: [HELD_LINE],
    },
    {
      given: "a stop held for another manager's review",
      event: WORKER_IDLE,
      flow: { ...HELD_FLOW, review: { ...HELD_REVIEW, reviewer: 'row-n' } },
      sends: [answered(PLAN_HOLD_FLOW_REPORT, PLAN_HOLD)],
      log: [SENT_LINE],
    },
    {
      given: 'a held stop of a worker whose wait is own-work',
      event: WORKER_IDLE,
      flow: HELD_FLOW,
      background: 2,
      sends: [],
      log: [HELD_LINE],
      timers: 0,
    },
  ])('finished_SendsTheStopEvent: $given', async (row) => {
    const { reports, sends, log, fake } = reportsFixture(row);
    fake.background = row.background ?? 0;

    reports.finished(row.event);
    await flush();

    expect({ sends: sends(), log, timers: fake.timers.size }).toEqual({
      sends: row.sends,
      log: row.log,
      timers: row.timers ?? 0,
    });
  });

  // Breaks if the event leaves the app sender, its one recipient or the worker's facts out, or marks it important.
  it('finished_SendsTheWorkersFactsFromManagers', async () => {
    const { reports, requests } = reportsFixture({
      flow: { workflow: 'p:large', stage: 'planReady' },
    });

    reports.finished(WORKER_IDLE);
    await flush();

    expect(requests).toEqual([
      {
        from: { app: 'managers' },
        to: ['row-m'],
        kind: 'worker-stopped',
        body: FLOW_REPORT,
        refs: [],
        important: false,
        replyTo: null,
        forwardOf: null,
        answerBy: null,
        onNoAnswer: null,
        key: null,
        data: {
          kind: 'worker-stopped',
          worker: {
            rowId: 'row-w',
            title: 'Docs audit',
            project: 'wigley-agents',
            workflow: 'p:large',
            stage: 'planReady',
            replyLines: ['Done.'],
            hookLines: [NOTE_LINE],
            facts: NO_FACTS_FOUND,
            gate: null,
            flagged: 0,
          },
          needsManager: true,
          terminal: null,
          waitingOn: null,
          refusal: null,
        },
      },
    ]);
  });

  // Breaks if a worker's turn that wrote no new reply sends its manager the same stop again, or if a stop that
  // differs by its reply, a message sent to the worker, its manager, its need of the manager, its terminal action or a
  // process end is taken for a repeat.
  it.each<{
    given: string;
    how?: 'idle' | 'rested';
    background?: number;
    between?: (fake: ReturnType<typeof reportsFixture>['fake']) => void;
    sent: number;
  }>([
    { given: 'no new reply', sent: 1 },
    {
      given: 'a new reply with the same text',
      between: (fake) => {
        fake.entries = [{ ...assistant(MAIN_AGENT_ID, 'Done.'), id: 'next' }];
      },
      sent: 2,
    },
    {
      given: 'a message sent to the worker and no new reply',
      between: (fake) => {
        fake.entries = [...fake.entries, user('Status?')];
      },
      sent: 2,
    },
    {
      given: 'a new manager',
      between: (fake) => {
        fake.managerId = 'row-n';
      },
      sent: 2,
    },
    {
      given: 'a recorded stop, then the same stop needing the manager',
      background: 2,
      between: (fake) => {
        fake.background = 0;
      },
      sent: 2,
    },
    {
      given: 'a result sent since the silent stop and no new reply',
      between: (fake) => {
        fake.mail = [workerMail('result', NOW + 1)];
      },
      sent: 2,
    },
    { given: 'two process ends', how: 'rested', sent: 2 },
    {
      given: 'a refused turn and no new reply',
      between: (fake) => {
        fake.blocked = SIGN_IN;
      },
      sent: 2,
    },
  ])('finished_Again_SendsOnlyANewStop: $given', async (row) => {
    const { reports, requests, fake } = reportsFixture();
    fake.background = row.background ?? 0;
    const event = {
      sessionId: 'row-w',
      how: row.how ?? 'idle',
      turn: 3,
      compactionOnly: false,
    } as const;
    reports.started('row-w');

    reports.finished(event);
    await flush();
    row.between?.(fake);
    reports.finished(event);
    await flush();

    expect(requests.length).toBe(row.sent);
  });

  // Breaks if a worker forgotten while its facts are read still sends, or a second stop inside the read is not
  // taken for a repeat.
  it.each<{
    given: string;
    between: (reports: ReturnType<typeof reportsFixture>['reports']) => void;
    sent: number;
  }>([
    {
      given: 'forgotten',
      between: (reports) => reports.forget('row-w'),
      sent: 0,
    },
    {
      given: 'the same stop again',
      between: (reports) => reports.finished(WORKER_IDLE),
      sent: 1,
    },
  ])('finished_WhileItsFactsAreRead: $given', async (row) => {
    const { reports, requests, fake } = reportsFixture();
    let settle: (facts: SessionFacts) => void = () => undefined;
    fake.factsWait = new Promise((resolve) => {
      settle = resolve;
    });

    reports.finished(WORKER_IDLE);
    row.between(reports);
    settle(NO_FACTS_FOUND);
    await flush();

    expect(requests.length).toBe(row.sent);
  });

  // Breaks if stop reports hand the gate an outcome no sent event carried: one set while the facts are read, or one a
  // dropped repeat never delivered.
  it.each<{
    given: string;
    atTheStop: GateOutcome | null;
    // The gate's outcome once the first stop's facts are read, or after its send for a repeat.
    after: GateOutcome;
    repeat: boolean;
    delivered: (GateOutcome | null)[];
  }>([
    {
      given: 'a new outcome while the facts are read',
      atTheStop: BLOCKED_ONCE,
      after: LET_THROUGH,
      repeat: false,
      delivered: [BLOCKED_ONCE],
    },
    {
      given: 'an outcome, then a repeat stop',
      atTheStop: null,
      after: BLOCKED_ONCE,
      repeat: true,
      delivered: [null],
    },
  ])('finished_HandsTheGateTheOutcomeItSent: $given', async (row) => {
    const { reports, fake } = reportsFixture();
    let settle: (facts: SessionFacts) => void = () => undefined;
    fake.factsWait = new Promise((resolve) => {
      settle = resolve;
    });
    fake.gate = row.atTheStop;

    reports.finished(WORKER_IDLE);
    if (!row.repeat) {
      fake.gate = row.after;
    }
    settle(NO_FACTS_FOUND);
    await flush();
    if (row.repeat) {
      fake.gate = row.after;
      reports.finished(WORKER_IDLE);
      await flush();
    }

    expect({ delivered: fake.delivered, gate: fake.gate }).toEqual({
      delivered: row.delivered,
      gate: row.after,
    });
  });

  // Breaks if a repeat's skip is not logged.
  it('finished_Again_LogsTheSkip', async () => {
    const { reports, log } = reportsFixture();

    reports.finished(WORKER_IDLE);
    await flush();
    reports.finished(WORKER_IDLE);
    await flush();

    expect(log).toEqual([SENT_LINE, NOTHING_NEW_LINE]);
  });

  // Breaks if a stop that never reached the manager counts as sent, so the same stop is dropped as a repeat.
  it.each([{ result: 'refused' as const }, { result: 'rejects' as const }])(
    'finished_AfterAFailedSend_SendsTheSameStopAgain: $result',
    async ({ result }) => {
      const { reports, requests } = reportsFixture({ result });

      reports.finished(WORKER_IDLE);
      await flush();
      reports.finished(WORKER_IDLE);
      await flush();

      expect(requests.length).toBe(2);
    },
  );

  // Breaks if a forgotten worker's next stop is taken for a repeat.
  it('forget_ThenTheSameStop_SendsAgain', async () => {
    const { reports, requests } = reportsFixture();

    reports.finished(WORKER_IDLE);
    await flush();
    reports.forget('row-w');
    reports.finished(WORKER_IDLE);
    await flush();

    expect(requests.length).toBe(2);
  });

  // Breaks if a held turn end arms no stall timer, the wrong one, or one when the setting turns stall events off.
  it.each([
    { given: 'the default 30 minutes', stallMinutes: 30, timers: [1_800_000] },
    { given: 'stall events off', stallMinutes: 0, timers: [] },
  ])('finished_WhileItsOwnWorkRuns_ArmsTheStallTimer: $given', async (row) => {
    const { reports, fake } = reportsFixture();
    fake.background = 2;
    fake.stallMinutes = row.stallMinutes;

    reports.finished(WORKER_IDLE);
    await flush();

    expect({
      timers: [...fake.timers.values()].map((timer) => timer.ms),
      looks: fake.looks,
    }).toEqual({ timers: row.timers, looks: ['row-w'] });
  });

  // Breaks if the stall time sends the wrong event, or one after the worker's next turn started, it was forgotten, its
  // process ended, it opened a form or it was held for its manager's review, or if a worker with an open form or a hold
  // is watched past that mark.
  it.each([
    {
      given: 'the worker still waits, with no commit since its last stop',
      backgroundAtStallTime: 1,
      before: 'nothing',
      sends: [
        [
          'row-m',
          'worker-stalled',
          stopReportText({
            ...BASE_REPORT,
            how: 'stalled',
            stall: {
              minutes: 30,
              running: 1,
              wakes: true,
              items: ONE_UNRECORDED,
            },
          }),
          { needsManager: true, minutes: 30, running: 1 },
        ],
      ] as SendCall[],
      timers: 1,
    },
    {
      given: 'the worker still waits, with a commit since its last stop',
      backgroundAtStallTime: 1,
      before: 'committed',
      sends: [
        [
          'row-m',
          'worker-stalled',
          stopReportText({
            ...BASE_REPORT,
            how: 'stalled',
            stall: { minutes: 30, running: 1, items: ONE_UNRECORDED },
          }),
          { needsManager: false, minutes: 30, running: 1 },
        ],
      ] as SendCall[],
      timers: 1,
    },
    {
      given: 'the worker still waits, its commit read failing',
      backgroundAtStallTime: 1,
      before: 'read fails',
      sends: [
        [
          'row-m',
          'worker-stalled',
          stopReportText({
            ...BASE_REPORT,
            how: 'stalled',
            stall: { minutes: 30, running: 1, items: ONE_UNRECORDED },
          }),
          { needsManager: false, minutes: 30, running: 1 },
        ],
      ] as SendCall[],
      timers: 1,
    },
    {
      given: 'the worker still waits, one root unread',
      backgroundAtStallTime: 1,
      before: 'root unknown',
      sends: [
        [
          'row-m',
          'worker-stalled',
          stopReportText({
            ...BASE_REPORT,
            how: 'stalled',
            stall: { minutes: 30, running: 1, items: ONE_UNRECORDED },
          }),
          { needsManager: false, minutes: 30, running: 1 },
        ],
      ] as SendCall[],
      timers: 1,
    },
    {
      given: 'its wait ended with no turn after it',
      backgroundAtStallTime: 0,
      before: 'nothing',
      sends: [needsManager(ENDED_WAIT_REPORT)],
      timers: 0,
    },
    {
      given: 'it is in a turn',
      backgroundAtStallTime: 1,
      before: 'turn started',
      sends: [] as SendCall[],
      timers: 1,
    },
    {
      given: 'it owns an open form',
      backgroundAtStallTime: 1,
      before: 'form opened',
      sends: [] as SendCall[],
      timers: 0,
    },
    {
      given: "it is held for its manager's review",
      backgroundAtStallTime: 1,
      before: 'held',
      sends: [] as SendCall[],
      timers: 0,
    },
    {
      given: 'it was forgotten',
      backgroundAtStallTime: 1,
      before: 'forgotten',
      sends: [] as SendCall[],
      timers: 0,
    },
    {
      given: 'its process ended',
      backgroundAtStallTime: 1,
      before: 'rested',
      sends: [ended(RESTED_REPORT)],
      timers: 0,
    },
  ])('stallTime_SendsWhatTheWaitCameTo: $given', async (row) => {
    const { reports, sends, fake, fireTimers, setFlow } = reportsFixture();
    fake.background = 2;
    reports.finished(WORKER_IDLE);
    await flush();
    const sentAtTheHeldEnd = sends().length;
    if (row.before === 'held') {
      setFlow(HELD_FLOW);
    }
    if (row.before === 'turn started') {
      fake.activity = 'working';
    }
    if (row.before === 'committed') {
      fake.facts = {
        roots: [
          rootFacts(APP, {
            commits: [{ sha: 'abc1234', subject: 'Work', pushed: false }],
          }),
        ],
        checks: [],
      };
    }
    if (row.before === 'read fails') {
      fake.factsWait = Promise.reject(new Error('git gone'));
    }
    if (row.before === 'root unknown') {
      fake.facts = {
        roots: [rootFacts(APP, { unknown: 'git gone' })],
        checks: [],
      };
    }
    if (row.before === 'form opened') {
      fake.held = [HELD_ROUND];
    }
    if (row.before === 'forgotten') {
      reports.forget('row-w');
    }
    if (row.before === 'rested') {
      reports.finished({
        sessionId: 'row-w',
        how: 'rested',
        turn: 3,
        compactionOnly: false,
      });
      await flush();
    }
    fake.background = row.backgroundAtStallTime;
    fake.now = NOW + 30 * 60_000;

    fireTimers();
    await flush();

    expect({
      sends: sends().slice(sentAtTheHeldEnd),
      timers: fake.timers.size,
    }).toEqual({ sends: row.sends, timers: row.timers });
  });

  // Breaks if a wait still running past its stall event stops being watched, so its end never reaches the manager,
  // or if each later stall mark repeats the stall event.
  it('stallTime_AfterAStallEvent_SendsTheWaitsEndOnce', async () => {
    const { reports, sends, fake, fireTimers } = reportsFixture();
    fake.background = 2;
    reports.finished(WORKER_IDLE);
    await flush();
    fake.now = NOW + 30 * 60_000;

    // Each mark's commit read settles before the next, so no read's deadline fires with a stall timer.
    fireTimers();
    await flush();
    fireTimers();
    await flush();
    fake.background = 0;
    fireTimers();
    await flush();

    expect({
      events: sends().map(([, kind, , detail]) => [kind, detail]),
      timers: fake.timers.size,
    }).toEqual({
      events: [
        [
          'worker-stopped',
          { needsManager: false, terminal: null, waitingOn: 'own-work' },
        ],
        ['worker-stalled', { needsManager: true, minutes: 30, running: 2 }],
        [
          'worker-stopped',
          { needsManager: true, terminal: null, waitingOn: null },
        ],
      ],
      timers: 0,
    });
  });

  // Breaks if a wait wakes its manager at more than one stall mark when a later mark brings new content, or if a wake
  // whose send failed keeps the wait from waking the manager at the next mark.
  it.each([
    {
      given: 'the first wake sent',
      firstSendFails: false,
      wakes: [true, false],
    },
    {
      given: 'the first wake not sent',
      firstSendFails: true,
      wakes: [true, true],
    },
  ])('stallTime_LaterMarks_WakeOncePerWait: $given', async (row) => {
    const { reports, sends, fake, fireTimers } = reportsFixture();
    fake.background = 2;
    reports.finished(WORKER_IDLE);
    await flush();
    fake.now = NOW + 30 * 60_000;
    const sentAtTheHeldEnd = sends().length;

    fake.sendFails = row.firstSendFails;
    fireTimers();
    await flush();
    fake.sendFails = false;
    fake.entries = [
      { ...assistant(MAIN_AGENT_ID, 'Still going.'), id: 'reply-2' },
    ];
    fireTimers();
    await flush();

    expect(
      sends()
        .slice(sentAtTheHeldEnd)
        .map(
          ([, , , detail]) =>
            (detail as { needsManager: boolean }).needsManager,
        ),
    ).toEqual(row.wakes);
  });

  it.each<{
    given: string;
    committed: boolean;
    firstSendFails?: true;
    background: number;
    marks: WaitedItem[][];
    wakes: boolean[];
  }>([
    {
      given: 'a shell gone, with a commit made',
      committed: true,
      background: 1,
      marks: [[ENDED_TASK], [ENDED_TASK]],
      wakes: [true],
    },
    {
      given: 'a shell gone after the ordinary wake was spent',
      committed: false,
      background: 1,
      marks: [[RUNNING_TASK], [ENDED_TASK], [ENDED_TASK]],
      wakes: [true, true],
    },
    {
      given: 'a dead wake that was not sent',
      committed: true,
      firstSendFails: true,
      background: 1,
      marks: [[ENDED_TASK], [ENDED_TASK]],
      wakes: [true, true],
    },
    {
      given: 'one task gone beside one unknown',
      committed: true,
      background: 2,
      marks: [[ENDED_TASK, UNKNOWN_TASK]],
      wakes: [false],
    },
    {
      given: 'more counted than the one gone',
      committed: true,
      background: 2,
      marks: [[ENDED_TASK]],
      wakes: [false],
    },
    {
      given: 'the same picture twice',
      committed: true,
      background: 1,
      marks: [[RUNNING_TASK], [RUNNING_TASK]],
      wakes: [false],
    },
    {
      given: 'a subagent gone quiet between marks',
      committed: true,
      background: 1,
      marks: [[ACTIVE_SUBAGENT], [QUIET_SUBAGENT]],
      wakes: [false, false],
    },
  ])('stallTime_DeadWaitsAndRepeats: $given', async (row) => {
    const { reports, sends, fake, fireTimers } = reportsFixture();
    fake.background = row.background;
    reports.finished(WORKER_IDLE);
    await flush();
    fake.now = NOW + 30 * 60_000;
    const sentAtTheHeldEnd = sends().length;
    if (row.committed) {
      fake.facts = {
        roots: [
          rootFacts(APP, {
            commits: [{ sha: 'abc1234', subject: 'Work', pushed: false }],
          }),
        ],
        checks: [],
      };
    }

    for (const [index, waited] of row.marks.entries()) {
      fake.waited = waited;
      fake.sendFails = row.firstSendFails === true && index === 0;
      fireTimers();
      await flush();
    }

    expect(
      sends()
        .slice(sentAtTheHeldEnd)
        .map(
          ([, , , detail]) =>
            (detail as { needsManager: boolean }).needsManager,
        ),
    ).toEqual(row.wakes);
  });

  it('stallTime_DeadAgainAfterAFurtherTurn_WakesAgain', async () => {
    const { reports, sends, fake, fireTimers } = reportsFixture();
    fake.background = 1;
    fake.facts = {
      roots: [
        rootFacts(APP, {
          commits: [{ sha: 'abc1234', subject: 'Work', pushed: false }],
        }),
      ],
      checks: [],
    };
    reports.finished(WORKER_IDLE);
    await flush();
    fake.now = NOW + 30 * 60_000;
    fake.waited = [ENDED_TASK];
    fireTimers();
    await flush();

    reports.started('row-w');
    reports.finished(WORKER_IDLE);
    await flush();
    fake.waited = [waitedItem('Background task "Again"', 'ended')];
    fireTimers();
    await flush();

    expect(
      sends()
        .filter(([, kind]) => kind === 'worker-stalled')
        .map(
          ([, , , detail]) =>
            (detail as { needsManager: boolean }).needsManager,
        ),
    ).toEqual([true, true]);
  });

  it('stallTime_DeadWait_SaysNothingStillRuns', async () => {
    const { reports, sends, fake, fireTimers } = reportsFixture();
    fake.background = 1;
    reports.finished(WORKER_IDLE);
    await flush();
    fake.now = NOW + 30 * 60_000;
    fake.waited = [ENDED_TASK];

    fireTimers();
    await flush();

    expect(sends().at(-1)?.[2]).toContain(
      [
        'still waits on 1 subagent or background task of its own:',
        '- Background task "Run full suite": no longer running, last output unknown.',
        'Nothing it waits on still runs.',
        'It has made no commit since its last stop.',
      ].join('\n'),
    );
  });

  it('stallTime_ItemEndedDuringTheFactsRead_IsNotDead', async () => {
    const { reports, sends, fake, fireTimers } = reportsFixture();
    fake.background = 1;
    reports.finished(WORKER_IDLE);
    await flush();
    fake.now = NOW + 30 * 60_000;
    fake.waited = [ENDED_TASK];
    let settle: (facts: SessionFacts) => void = () => undefined;
    fake.factsWait = new Promise((resolve) => {
      settle = resolve;
    });

    fireTimers();
    await flush();
    fake.ended = [ENDED_TASK.id];
    settle({
      roots: [
        rootFacts(APP, {
          commits: [{ sha: 'abc1234', subject: 'Work', pushed: false }],
        }),
      ],
      checks: [],
    });
    await flush();

    expect(sends().at(-1)?.[2]).toContain(ONE_UNRECORDED[0]);
    expect(sends().at(-1)?.[2]).not.toContain('Nothing it waits on');
    expect(sends().at(-1)?.[3]).toMatchObject({ needsManager: false });
  });

  it.each<{
    given: string;
    before?:
      | 'turn started'
      | 'form opened'
      | 'held'
      | 'changed twice'
      | 'compacted'
      | 'compacted, then turn started';
    armed: number[];
    sends: SendCall[];
  }>([
    {
      given: 'no turn follows',
      armed: [1_800_000, 60_000],
      sends: [needsManager(ENDED_WAIT_REPORT)],
    },
    {
      given: 'a second change of the same shape',
      before: 'changed twice',
      armed: [1_800_000, 60_000],
      sends: [needsManager(ENDED_WAIT_REPORT)],
    },
    {
      given: 'a turn starts first',
      before: 'turn started',
      armed: [1_800_000],
      sends: [],
    },
    {
      given: 'it owns an open form',
      before: 'form opened',
      armed: [1_800_000, 60_000],
      sends: [],
    },
    {
      given: "it is held for its manager's review",
      before: 'held',
      armed: [1_800_000, 60_000],
      sends: [],
    },
    {
      given: 'only a compaction ends after it',
      before: 'compacted',
      armed: [1_800_000, 60_000],
      sends: [needsManager(ENDED_WAIT_REPORT)],
    },
    {
      given: 'a compaction ends after it, then a turn starts',
      before: 'compacted, then turn started',
      armed: [1_800_000],
      sends: [],
    },
  ])('waitEnded_IsSentAfterTheSettleTime: $given', async (row) => {
    const { reports, sends, fake, setFlow, chatChanged } = reportsFixture();
    fake.background = 2;
    reports.finished(WORKER_IDLE);
    await flush();
    const sentAtTheHeldEnd = sends().length;
    fake.background = 0;
    chatChanged();
    if (row.before === 'changed twice') {
      chatChanged();
    }
    if (row.before?.startsWith('compacted') === true) {
      reports.finished({ ...WORKER_IDLE, compactionOnly: true });
      await flush();
    }
    if (row.before?.endsWith('turn started') === true) {
      fake.activity = 'working';
      chatChanged();
    }
    if (row.before === 'form opened') {
      fake.held = [HELD_ROUND];
    }
    if (row.before === 'held') {
      setFlow(HELD_FLOW);
    }
    const armed = [...fake.timers.values()].map((timer) => timer.ms);

    [...fake.timers.values()].find((timer) => timer.ms === 60_000)?.run();
    await flush();

    expect({ armed, sends: sends().slice(sentAtTheHeldEnd) }).toEqual({
      armed: row.armed,
      sends: row.sends,
    });
  });

  // Breaks if a compaction's end is judged as a turn's when no wait is timed, as after an app start, or a silent worker
  // is then never reported.
  it.each<{
    given: string;
    next?: 'turn starts' | 'process ends' | 'flow changes';
    armed: number[];
    kinds: MailKind[];
  }>([
    {
      given: 'nothing waited on',
      armed: [60_000],
      kinds: ['worker-stopped'],
    },
    {
      given: 'nothing waited on, then a turn starts',
      next: 'turn starts',
      armed: [],
      kinds: [],
    },
    {
      given: 'nothing waited on, then its process ends',
      next: 'process ends',
      armed: [],
      kinds: [],
    },
    {
      given: 'nothing waited on, then its flow changes',
      next: 'flow changes',
      armed: [60_000],
      kinds: ['worker-stopped'],
    },
  ])('compactionEnded_WithNoTimedWait: $given', async (row) => {
    const { reports, sends, fake, setFlow, chatChanged } = reportsFixture();

    reports.finished({ ...WORKER_IDLE, compactionOnly: true });
    if (row.next === 'turn starts') {
      reports.started('row-w');
    }
    if (row.next === 'process ends') {
      fake.processRuns = false;
      chatChanged();
    }
    if (row.next === 'flow changes') {
      setFlow(SETTLED_FLOW);
    }
    await flush();
    const sentAtOnce = sends().length;
    const armed = [...fake.timers.values()].map((timer) => timer.ms);
    [...fake.timers.values()].forEach((timer) => timer.run());
    await flush();

    expect({
      sentAtOnce,
      armed,
      kinds: sends().map(([, kind]) => kind),
    }).toEqual({ sentAtOnce: 0, armed: row.armed, kinds: row.kinds });
  });

  it('compactionEnded_StillWaiting_ArmsNoEndedWait', async () => {
    const { reports, fake } = reportsFixture();
    fake.background = 2;
    reports.finished(WORKER_IDLE);

    reports.finished({ ...WORKER_IDLE, compactionOnly: true });
    await flush();

    expect([...fake.timers.values()].map((timer) => timer.ms)).toEqual([
      1_800_000,
    ]);
  });

  it.each<{
    given: string;
    userStopped?: true;
    reported?: true;
    runsAgain?: true;
    sent: [MailKind, boolean, boolean];
  }>([
    {
      given: 'the user stopped it',
      userStopped: true,
      sent: ['worker-ended', false, false],
    },
    { given: 'it crashed', sent: ['worker-ended', true, true] },
    {
      given: 'it crashed after its result',
      reported: true,
      sent: ['worker-ended', false, true],
    },
    {
      given: 'it runs again by the time the timer fires',
      runsAgain: true,
      sent: ['worker-stopped', true, false],
    },
  ])('waitEnded_WithItsProcessEnded: $given', async (row) => {
    const { reports, sends, fake, chatChanged } = reportsFixture();
    fake.background = 2;
    if (row.reported === true) {
      fake.mail = [workerMail('result', NOW)];
      reports.started('row-w');
    }
    reports.finished(WORKER_IDLE);
    await flush();
    const sentAtTheHeldEnd = sends().length;

    fake.processRuns = false;
    fake.userStopped = row.userStopped === true;
    fake.background = 0;
    chatChanged();
    fake.processRuns = row.runsAgain === true;
    [...fake.timers.values()].find((timer) => timer.ms === 60_000)?.run();
    await flush();

    expect(
      sends()
        .slice(sentAtTheHeldEnd)
        .map(([, kind, body, detail]) => [
          kind,
          (detail as { needsManager: boolean }).needsManager,
          body.includes(
            'its process ended.\nThe work it waited on ended with it.',
          ),
        ]),
    ).toEqual([row.sent]);
  });

  it('stallMark_InsideTheSettleTime_LeavesTheEndedWaitToDecide', async () => {
    const { reports, sends, fake, chatChanged } = reportsFixture();
    const run = (ms: number): void => {
      [...fake.timers].forEach(([handle, timer]) => {
        if (timer.ms === ms) {
          fake.timers.delete(handle);
          timer.run();
        }
      });
    };
    fake.background = 2;
    reports.finished(WORKER_IDLE);
    await flush();
    const sentAtTheHeldEnd = sends().length;
    fake.background = 0;
    chatChanged();

    run(1_800_000);
    await flush();
    const atTheMark = sends().slice(sentAtTheHeldEnd);
    const armed = [...fake.timers.values()].map((timer) => timer.ms);
    run(60_000);
    await flush();

    expect({
      atTheMark,
      armed,
      sends: sends().slice(sentAtTheHeldEnd),
    }).toEqual({
      atTheMark: [],
      armed: [60_000, 1_800_000],
      sends: [
        ['row-m', 'worker-stopped', ENDED_WAIT_REPORT, expect.anything()],
      ],
    });
  });

  it.each<{
    given: string;
    disposed?: true;
    atTheMark?: Partial<{ processRuns: boolean; userStopped: boolean }>;
    during: Partial<{
      processRuns: boolean;
      activity: ProcessActivity;
      background: number;
    }>;
    armed: number[];
    later: MailKind[];
  }>([
    {
      given: 'a turn started',
      during: { activity: 'working' },
      armed: [1_800_000],
      later: [],
    },
    {
      given: 'its process runs again',
      atTheMark: { processRuns: false },
      during: { processRuns: true },
      armed: [1_800_000, 60_000],
      later: ['worker-stopped'],
    },
    {
      given: "its process runs again after the user's stop",
      atTheMark: { processRuns: false, userStopped: true },
      during: { processRuns: true },
      armed: [1_800_000, 60_000],
      later: ['worker-stopped'],
    },
    {
      given: 'new work with no turn',
      during: { background: 1 },
      armed: [1_800_000],
      later: [],
    },
    {
      given: 'its process ended',
      during: { processRuns: false },
      armed: [1_800_000, 60_000],
      later: ['worker-ended'],
    },
    {
      given: 'disposed, with a turn started',
      disposed: true,
      during: { activity: 'working' },
      armed: [],
      later: [],
    },
  ])('waitEnded_MovedOnDuringTheRead_PutsTheWaitBack: $given', async (row) => {
    const { reports, sends, fake, chatChanged } = reportsFixture();
    const settleTime = async (): Promise<void> => {
      [...fake.timers.values()].find((timer) => timer.ms === 60_000)?.run();
      await flush();
    };
    fake.background = 2;
    reports.finished(WORKER_IDLE);
    await flush();
    const sentAtTheHeldEnd = sends().length;
    Object.assign(fake, row.atTheMark);
    fake.background = 0;
    chatChanged();
    let settleFacts: (facts: SessionFacts) => void = () => undefined;
    fake.factsWait = new Promise((resolve) => {
      settleFacts = resolve;
    });
    let settleMail: (mail: readonly RowMail[]) => void = () => undefined;
    fake.mailWait = new Promise((resolve) => {
      settleMail = resolve;
    });

    await settleTime();
    Object.assign(fake, row.during);
    if (row.disposed === true) {
      reports.dispose();
    }
    settleFacts(NO_FACTS_FOUND);
    settleMail([]);
    await flush();
    const atOnce = sends().slice(sentAtTheHeldEnd);
    const armed = [...fake.timers.values()].map((timer) => timer.ms);
    fake.factsWait = null;
    fake.mailWait = null;
    await settleTime();

    expect({
      atOnce,
      armed,
      later: sends()
        .slice(sentAtTheHeldEnd)
        .map(([, kind]) => kind),
    }).toEqual({ atOnce: [], armed: row.armed, later: row.later });
  });

  // Breaks if a stall mark whose wait ended while its commits were read is still sent.
  it('stallTime_WaitEndsDuringTheRead_SendsNoStall', async () => {
    const { reports, sends, fake, fireTimers } = reportsFixture();
    fake.background = 2;
    reports.finished(WORKER_IDLE);
    await flush();
    fake.now = NOW + 30 * 60_000;
    let settle: (facts: SessionFacts) => void = () => {};
    fake.factsWait = new Promise((resolve) => {
      settle = resolve;
    });

    fireTimers();
    fake.activity = 'working';
    settle(fake.facts);
    await flush();

    expect(sends().map(([, kind]) => kind)).toEqual(['worker-stopped']);
  });

  // Breaks if a turn end after a held one leaves the first wait's timer armed.
  // Breaks if a later held end restarts the wait's clock, so a worker whose turns keep ending held is never reported.
  it('finished_HeldAgain_KeepsTheWaitsClock', async () => {
    const { reports, sends, fake, fireTimers } = reportsFixture();
    fake.background = 2;
    reports.finished(WORKER_IDLE);
    await flush();
    const firstTimers = [...fake.timers.keys()];
    fake.now = NOW + 20 * 60_000;
    reports.finished(WORKER_IDLE);
    await flush();
    const timersAfterTheSecondEnd = [...fake.timers.keys()];
    fake.now = NOW + 30 * 60_000;

    fireTimers();
    await flush();

    expect({
      timersAfterTheSecondEnd,
      text: sends().map(([, , body]) => body),
    }).toEqual({
      timersAfterTheSecondEnd: firstTimers,
      text: [
        OWN_WORK_REPORT,
        expect.stringContaining('It finished its turn 30 minutes ago'),
      ],
    });
  });

  // Breaks if a worker in a turn at a stall mark gets a stall event, or its wait stops being watched.
  it('stallTime_WhileInATurn_WaitsForTheNextMark', async () => {
    const { reports, sends, fake, fireTimers } = reportsFixture();
    fake.background = 2;
    reports.finished(WORKER_IDLE);
    await flush();
    fake.activity = 'working';

    fireTimers();
    await flush();

    expect({
      kinds: sends().map(([, kind]) => kind),
      timers: fake.timers.size,
    }).toEqual({ kinds: ['worker-stopped'], timers: 1 });
  });

  it('finished_AfterAHeldEnd_ClearsItsStallTimer', async () => {
    const { reports, fake } = reportsFixture();
    fake.background = 2;
    reports.finished(WORKER_IDLE);
    fake.background = 0;

    reports.finished(WORKER_IDLE);
    await flush();

    expect(fake.timers.size).toBe(0);
  });

  // Breaks if a fact line is worded or ordered off the rules' wording, a check not passing, a deleted or skipped test
  // or a let-through stop is not flagged, a deleted or skipped test stops flagging while it lasts, the streak misses a
  // reset or advances on a held, timed-out or failed read's event, a failed read's line does not carry its error, or a
  // sent event leaves the gate's outcome for the next.
  it.each<{
    given: string;
    steps: {
      facts?: SessionFacts;
      gate?: GateOutcome;
      // The worker's own subagents and tasks still running: the event needs no manager.
      background?: number;
      timesOut?: true;
      // The facts read rejects with this error.
      rejects?: string;
    }[];
    // Each event's flagged count, gate and fact lines; its facts are its step's.
    events: { flagged: number; gate?: GateOutcome; lines: string[] }[];
  }>([
    {
      given: 'a failed check',
      steps: [{ facts: testsFacts('failed') }],
      events: [
        {
          flagged: 1,
          lines: ['Checks: tests failed 14:02.', 'Flagged stops in a row: 1.'],
        },
      ],
    },
    {
      given: 'three flagged events, then a clean one',
      steps: [
        { facts: testsFacts('stale') },
        { facts: testsFacts('none') },
        { facts: testsFacts('failed') },
        { facts: testsFacts('passed') },
      ],
      events: [
        {
          flagged: 1,
          lines: ['Checks: tests stale (14:02).', 'Flagged stops in a row: 1.'],
        },
        {
          flagged: 2,
          lines: ['Checks: tests none.', 'Flagged stops in a row: 2.'],
        },
        {
          flagged: 3,
          lines: ['Checks: tests failed 14:02.', 'Flagged stops in a row: 3.'],
        },
        { flagged: 0, lines: ['Checks: tests passed 14:02.'] },
      ],
    },
    {
      given: 'a stop the gate let through, then a clean one',
      steps: [{ gate: LET_THROUGH }, {}],
      events: [
        {
          flagged: 1,
          gate: LET_THROUGH,
          lines: [
            'Stop gate: let through after 2 nudges; missing: tests failed: the last `npm test` in app failed at 14:01. (and 1 more)',
            'Flagged stops in a row: 1.',
          ],
        },
        { flagged: 0, lines: [] },
      ],
    },
    {
      given: 'a stop the gate blocked once, then cleared',
      steps: [
        {
          facts: testsFacts('passed'),
          gate: { nudges: 1, letThrough: false, missing: ['m'] },
        },
      ],
      events: [
        {
          flagged: 0,
          gate: { nudges: 1, letThrough: false, missing: ['m'] },
          lines: [
            'Checks: tests passed 14:02.',
            'Stop gate: blocked 1 time, cleared.',
          ],
        },
      ],
    },
    {
      given: 'a flagged event, then a flagged held one',
      steps: [
        { facts: testsFacts('failed') },
        { facts: testsFacts('failed'), background: 2 },
      ],
      events: [
        {
          flagged: 1,
          lines: ['Checks: tests failed 14:02.', 'Flagged stops in a row: 1.'],
        },
        {
          flagged: 1,
          lines: ['Checks: tests failed 14:02.', 'Flagged stops in a row: 1.'],
        },
      ],
    },
    {
      given: 'a deleted test at two events, a skipped test, then neither',
      steps: [
        { facts: testsFacts('passed', { deletedTests: ['src/a.test.ts'] }) },
        { facts: testsFacts('passed', { deletedTests: ['src/a.test.ts'] }) },
        { facts: testsFacts('passed', { skippedTests: ['src/b.test.ts:4'] }) },
        { facts: testsFacts('passed') },
      ],
      events: [
        {
          flagged: 1,
          lines: [
            'Checks: tests passed 14:02.',
            'Deleted tests: src/a.test.ts.',
            'Flagged stops in a row: 1.',
          ],
        },
        {
          flagged: 2,
          lines: [
            'Checks: tests passed 14:02.',
            'Deleted tests: src/a.test.ts.',
            'Flagged stops in a row: 2.',
          ],
        },
        {
          flagged: 3,
          lines: [
            'Checks: tests passed 14:02.',
            'Skipped tests: src/b.test.ts:4.',
            'Flagged stops in a row: 3.',
          ],
        },
        { flagged: 0, lines: ['Checks: tests passed 14:02.'] },
      ],
    },
    {
      given: 'a stop that went through after one block',
      steps: [
        {
          facts: testsFacts('passed'),
          gate: { ...BLOCKED_ONCE, letThrough: true },
        },
      ],
      events: [
        {
          flagged: 1,
          gate: { ...BLOCKED_ONCE, letThrough: true },
          lines: [
            'Checks: tests passed 14:02.',
            'Stop gate: let through after 1 nudge; missing: This work changed app and reported nothing.',
            'Flagged stops in a row: 1.',
          ],
        },
      ],
    },
    {
      given: 'a diff on a detached head, and commits',
      steps: [
        {
          facts: testsFacts('passed', {
            branch: null,
            base: 'abcdef0123456789',
            diff: { files: 3, added: 40, removed: 12 },
            commits: [
              { sha: '1234567aaaa', subject: 'Add the gate', pushed: true },
              { sha: '89abcdebbbb', subject: 'Fix a test', pushed: false },
            ],
          }),
        },
      ],
      events: [
        {
          flagged: 0,
          lines: [
            'Checks: tests passed 14:02.',
            'Diff since abcdef0: 3 files, +40 −12.',
            'Commits since the last report: 2 (1 pushed): 1234567 Add the gate; 89abcde Fix a test',
          ],
        },
      ],
    },
    {
      given: 'two roots, one unknown, and six skipped tests',
      steps: [
        {
          facts: {
            roots: [
              rootFacts(APP, {
                base: 'abcdef0123456789',
                diff: { files: 3, added: 40, removed: 12 },
                skippedTests: ['a:1', 'b:2', 'c:3', 'd:4', 'e:5', 'f:6'],
              }),
              rootFacts(LIB, { branch: null, unknown: 'git missing' }),
            ],
            checks: [
              {
                ...check('tests', 'passed', localAt(14, 2)),
                uncounted: {
                  command: 'npm test | tail',
                  check: 'npm test',
                  at: localAt(14, 3),
                  reason: 'exitHidden',
                },
              },
              check('live', 'none', null),
              check('typecheck', 'stale', localAt(14, 0)),
              {
                ...check('lint', 'none', null),
                uncounted: {
                  command: 'npm run lint | tail',
                  check: 'npm run lint',
                  at: localAt(14, 1),
                  reason: 'exitHidden',
                },
              },
              check('tests', 'failed', localAt(13, 59), LIB),
            ],
          },
        },
      ],
      events: [
        {
          flagged: 1,
          lines: [
            'app: Checks: tests passed 14:02 · live none · typecheck stale (14:00) · lint unproven 14:01.',
            'lib: Checks: tests failed 13:59.',
            'app: Diff since abcdef0 on main: 3 files, +40 −12.',
            'app: Skipped tests: a:1, b:2, c:3, d:4, e:5 and 1 more.',
            'Facts unknown for lib: git missing.',
            'Flagged stops in a row: 1.',
          ],
        },
      ],
    },
    {
      given: 'a flagged event, then one whose facts time out',
      steps: [{ facts: testsFacts('failed') }, { timesOut: true }],
      events: [
        {
          flagged: 1,
          lines: ['Checks: tests failed 14:02.', 'Flagged stops in a row: 1.'],
        },
        {
          flagged: 1,
          lines: ['Facts not read: timed out.', 'Flagged stops in a row: 1.'],
        },
      ],
    },
    {
      given: 'a flagged event, then one whose facts read rejects',
      steps: [{ facts: testsFacts('failed') }, { rejects: 'git missing' }],
      events: [
        {
          flagged: 1,
          lines: ['Checks: tests failed 14:02.', 'Flagged stops in a row: 1.'],
        },
        {
          flagged: 1,
          lines: ['Facts not read: git missing.', 'Flagged stops in a row: 1.'],
        },
      ],
    },
    {
      given: 'a let-through stop whose facts time out, then a flagged one',
      steps: [
        { gate: { ...BLOCKED_ONCE, letThrough: true }, timesOut: true },
        { facts: testsFacts('failed') },
      ],
      events: [
        {
          flagged: 1,
          gate: { ...BLOCKED_ONCE, letThrough: true },
          lines: [
            'Facts not read: timed out.',
            'Stop gate: let through after 1 nudge; missing: This work changed app and reported nothing.',
            'Flagged stops in a row: 1.',
          ],
        },
        {
          flagged: 2,
          lines: ['Checks: tests failed 14:02.', 'Flagged stops in a row: 2.'],
        },
      ],
    },
  ])('finished_CarriesTheWorkersFacts: $given', async (row) => {
    const { reports, requests, fake, fireTimers } = reportsFixture();

    for (const [index, step] of row.steps.entries()) {
      fake.entries = [
        { ...assistant(MAIN_AGENT_ID, 'Done.'), id: `reply-${index}` },
      ];
      fake.background = step.background ?? 0;
      fake.facts = step.facts ?? NO_FACTS_FOUND;
      fake.factsWait = step.timesOut === true ? new Promise(() => {}) : null;
      if (step.rejects !== undefined) {
        fake.factsWait = Promise.reject(new Error(step.rejects));
      }
      if (step.gate !== undefined) {
        fake.gate = step.gate;
      }
      reports.finished(WORKER_IDLE);
      if (step.timesOut === true) {
        // The mail read settles first, so only the facts read runs out its deadline.
        await flush();
        fireTimers();
      }
      await flush();
    }

    expect(requests.map(eventFacts)).toEqual(
      row.events.map((event, index) => {
        const step = row.steps[index];
        return {
          flagged: event.flagged,
          gate: event.gate ?? null,
          facts:
            step.timesOut === true || step.rejects !== undefined
              ? null
              : (step.facts ?? NO_FACTS_FOUND),
          lines: event.lines,
        };
      }),
    );
  });

  // Breaks if a turn end that waits on own work wakes the manager before the run-ending flagged streak reaches the
  // `flaggedWakeStreak` setting, stays held once it has while flagged itself, wakes when it passes its own checks, when
  // its run already sent a terminal action, or when the setting is 0, or if a waiting stop moves the streak, a passing
  // one included, so a later flagged waiting stop no longer wakes.
  it.each([
    {
      given: 'two flagged stops',
      flaggedStops: 2,
      wakeStreak: 3,
      waiting: { checks: 'failed' as const, question: false },
      expected: { needsManager: false, terminal: null },
    },
    {
      given: 'three flagged stops',
      flaggedStops: 3,
      wakeStreak: 3,
      waiting: { checks: 'failed' as const, question: false },
      expected: { needsManager: true, terminal: null },
    },
    {
      given: 'three flagged stops, the waiting stop passing',
      flaggedStops: 3,
      wakeStreak: 3,
      waiting: { checks: 'passed' as const, question: false },
      expected: { needsManager: false, terminal: null },
    },
    {
      given: 'three flagged stops, the waiting run sent a question',
      flaggedStops: 3,
      wakeStreak: 3,
      waiting: { checks: 'failed' as const, question: true },
      expected: {
        needsManager: false,
        terminal: { on: 'question', message: 41 },
      },
    },
    {
      given: 'three flagged stops, wake off',
      flaggedStops: 3,
      wakeStreak: 0,
      waiting: { checks: 'failed' as const, question: false },
      expected: { needsManager: false, terminal: null },
    },
  ])(
    'finished_WaitingAfterFlaggedStops_WakesAtTheStreak: $given',
    async (row) => {
      const { reports, sends, requests, fake } = reportsFixture();
      fake.flaggedWakeStreak = row.wakeStreak;

      for (let index = 0; index <= row.flaggedStops; index++) {
        const isWaiting = index === row.flaggedStops;
        fake.entries = [
          { ...assistant(MAIN_AGENT_ID, 'Done.'), id: `reply-${index}` },
        ];
        fake.background = isWaiting ? 2 : 0;
        fake.facts = testsFacts(isWaiting ? row.waiting.checks : 'failed');
        fake.mail =
          isWaiting && row.waiting.question
            ? [workerMail('question', NOW)]
            : [];
        reports.finished(WORKER_IDLE);
        await flush();
      }

      // A second waiting stop, flagged, still meets the same streak.
      fake.entries = [
        { ...assistant(MAIN_AGENT_ID, 'Again.'), id: 'reply-again' },
      ];
      fake.facts = testsFacts('failed');
      fake.mail = [];
      reports.finished(WORKER_IDLE);
      await flush();

      expect({
        detail: sends().at(-2)?.[3],
        flagged: eventFacts(requests[requests.length - 2]).flagged,
        laterWakes: (
          sends().at(-1)?.[3] as { needsManager: boolean } | undefined
        )?.needsManager,
      }).toEqual({
        detail: { ...row.expected, waitingOn: 'own-work' },
        flagged: row.flaggedStops,
        laterWakes: row.flaggedStops >= row.wakeStreak && row.wakeStreak > 0,
      });
    },
  );

  // Breaks if commits are not read from the last event's HEADs, if an event the manager's agent never gets (held)
  // or one whose facts timed out moves them, or if a stop that sent a result does not.
  it.each<{
    given: string;
    first?: { result: true };
    second: { background?: number; timesOut?: true };
    since: [string, string][][];
  }>([
    {
      given: 'a result stop, then silent stops',
      first: { result: true },
      second: {},
      since: [[], [[APP, 'head-1']], [[APP, 'head-2']]],
    },
    {
      given: 'two events',
      second: {},
      since: [[], [[APP, 'head-1']], [[APP, 'head-2']]],
    },
    {
      given: 'a held event between',
      second: { background: 2 },
      since: [[], [[APP, 'head-1']], [[APP, 'head-1']]],
    },
    {
      given: 'a timed-out event between',
      second: { timesOut: true },
      since: [[], [[APP, 'head-1']], [[APP, 'head-1']]],
    },
  ])('finished_ReadsCommitsSinceTheLastEventsHeads: $given', async (row) => {
    const { reports, fake, fireTimers } = reportsFixture();
    const stops: ((typeof row)['second'] & { result?: true })[] = [
      row.first ?? {},
      row.second,
      {},
    ];

    for (const [index, stop] of stops.entries()) {
      fake.mail = stop.result === true ? [workerMail('result', NOW)] : [];
      fake.entries = [
        { ...assistant(MAIN_AGENT_ID, 'Done.'), id: `reply-${index}` },
      ];
      fake.background = stop.background ?? 0;
      fake.facts = {
        roots: [rootFacts(APP, { head: `head-${index + 1}` })],
        checks: [],
      };
      fake.factsWait = stop.timesOut === true ? new Promise(() => {}) : null;
      reports.finished(WORKER_IDLE);
      if (stop.timesOut === true) {
        fireTimers();
      }
      await flush();
    }

    expect(fake.sinceReads).toEqual(row.since);
  });

  // Breaks if the decision runs before the turn-end fold lands, waits forever when it never lands, decides on a flow
  // change that is not the fold, or leaves its timer armed.
  it.each<{
    given: string;
    settle: (fixture: ReturnType<typeof reportsFixture>) => void;
    sends: SendCall[];
    log: string[];
  }>([
    {
      given: 'the fold lands held',
      settle: ({ setFlow }) => setFlow(HELD_FLOW),
      sends: [],
      log: [HELD_LINE],
    },
    {
      given: 'the fold lands not held',
      settle: ({ setFlow }) => setFlow(SETTLED_FLOW),
      sends: [needsManager(FLOW_REPORT)],
      log: [SENT_LINE],
    },
    {
      given: 'the wait runs out while the flow still runs, held',
      settle: ({ setFlow, fireTimers }) => {
        setFlow({ ...RUNNING_FLOW, review: HELD_REVIEW });
        fireTimers();
      },
      sends: [],
      log: [HELD_LINE],
    },
    {
      given: 'the wait runs out while the flow still runs, not held',
      settle: ({ fireTimers }) => fireTimers(),
      sends: [needsManager(FLOW_REPORT)],
      log: [SENT_LINE],
    },
  ])('finished_WhileTheTurnRuns_WaitsForTheFold: $given', async (row) => {
    const fixture = reportsFixture({ flow: RUNNING_FLOW });
    const { reports, sends, log, fake } = fixture;

    reports.finished(WORKER_IDLE);
    await flush();
    const whileRunning = { sends: sends().length, timers: fake.timers.size };
    row.settle(fixture);
    await flush();

    expect({
      whileRunning,
      sends: sends(),
      log,
      timers: fake.timers.size,
    }).toEqual({
      whileRunning: { sends: 0, timers: 1 },
      sends: row.sends,
      log: row.log,
      timers: 0,
    });
  });

  // Breaks if a skipped held stop is not counted as reported, so the same stop is sent once the hold ends.
  it('finished_HeldThenAgainUnheld_DropsTheRepeat', async () => {
    const { reports, sends, log, setFlow } = reportsFixture({
      flow: HELD_FLOW,
    });

    reports.finished(WORKER_IDLE);
    setFlow(SETTLED_FLOW);
    reports.finished(WORKER_IDLE);
    await flush();

    expect({ sends: sends(), log }).toEqual({
      sends: [],
      log: [HELD_LINE, NOTHING_NEW_LINE],
    });
  });

  // Breaks if a forgotten, ended or disposed worker's wait still decides its stop when the flow settles, or leaves
  // its settle or stall timer armed.
  it.each<{
    given: string;
    // The worker's own running work at its turn end, which arms a stall timer on a settled flow.
    background?: number;
    drop: (reports: ReturnType<typeof reportsFixture>['reports']) => void;
    sends: SendCall[];
  }>([
    {
      given: 'forget',
      drop: (reports) => reports.forget('row-w'),
      sends: [],
    },
    {
      given: 'a process end',
      drop: (reports) =>
        reports.finished({
          sessionId: 'row-w',
          how: 'rested',
          turn: 3,
          compactionOnly: false,
        }),
      sends: [ended(RESTED_FLOW_REPORT)],
    },
    {
      given: 'dispose',
      drop: (reports) => reports.dispose(),
      sends: [],
    },
    {
      given: 'dispose while its own work runs',
      background: 2,
      drop: (reports) => reports.dispose(),
      sends: [waitsOnOwnWork(OWN_WORK_FLOW_REPORT)],
    },
  ])('forget_WhileWaiting_DropsTheWait: $given', async (row) => {
    const { reports, sends, fake, setFlow } = reportsFixture({
      flow: row.background === undefined ? RUNNING_FLOW : SETTLED_FLOW,
    });
    fake.background = row.background ?? 0;
    reports.finished(WORKER_IDLE);

    row.drop(reports);
    setFlow(SETTLED_FLOW);
    await flush();

    expect({ sends: sends(), timers: fake.timers.size }).toEqual({
      sends: row.sends,
      timers: 0,
    });
  });

  // Breaks if a second turn end while the first waits arms a second timer or decides the stop twice.
  it('finished_TwiceWhileWaiting_WaitsOnce', async () => {
    const { reports, sends, fake, setFlow } = reportsFixture({
      flow: RUNNING_FLOW,
    });
    reports.finished(WORKER_IDLE);
    reports.finished(WORKER_IDLE);
    const timersWhileWaiting = fake.timers.size;

    setFlow(SETTLED_FLOW);
    await flush();

    expect({
      timersWhileWaiting,
      sends: sends(),
      timers: fake.timers.size,
    }).toEqual({
      timersWhileWaiting: 1,
      sends: [needsManager(FLOW_REPORT)],
      timers: 0,
    });
  });

  // Breaks if the decision reports to the manager read at the turn end after the worker was unlinked.
  it('finished_UnlinkedWhileWaiting_SendsNothing', async () => {
    const { reports, sends, fake, setFlow } = reportsFixture({
      flow: RUNNING_FLOW,
    });
    reports.finished(WORKER_IDLE);
    fake.managerId = null;

    setFlow(SETTLED_FLOW);
    await flush();

    expect({ sends: sends(), timers: fake.timers.size }).toEqual({
      sends: [],
      timers: 0,
    });
  });

  // Breaks if the stop's terminal action misses a result, blocker or question sent in the run or, with no start heard,
  // since the part started, counts one sent before that, misses a plan hold the run began or any hold
  // when no start was heard, counts one from before a heard start, or if a stop with one still wakes the manager.
  it.each<{
    given: string;
    // Whether the worker's turn start was heard at NOW.
    started?: false;
    mail?: RowMail[];
    flow?: FlowFields;
    background?: number;
    openWork?: boolean | 'rejects';
    sends: SendCall[];
  }>([
    {
      given: 'a result sent in the run',
      mail: [workerMail('result', NOW)],
      sends: [
        answered(
          stopReportText({ ...BASE_REPORT, terminal: RESULT_41 }),
          RESULT_41,
        ),
      ],
    },
    {
      given: 'a blocker sent in the run',
      mail: [workerMail('progress', NOW), workerMail('blocker', NOW + 5)],
      sends: [
        answered(
          stopReportText({ ...BASE_REPORT, terminal: BLOCKER_41 }),
          BLOCKER_41,
        ),
      ],
    },
    {
      given: 'a question sent in the run',
      mail: [workerMail('question', NOW + 5, 9)],
      sends: [
        answered(
          stopReportText({
            ...BASE_REPORT,
            terminal: { on: 'question', message: 9 },
          }),
          { on: 'question', message: 9 },
        ),
      ],
    },
    {
      given: 'an answer sent in the run with no open work',
      mail: [workerMail('answer', NOW + 5)],
      sends: [
        answered(
          stopReportText({ ...BASE_REPORT, terminal: ANSWER_41 }),
          ANSWER_41,
        ),
      ],
    },
    {
      given: 'an answer sent in the run with open work',
      mail: [workerMail('answer', NOW + 5)],
      openWork: true,
      sends: [needsManager(REPORT)],
    },
    {
      given: 'an answer sent in the run and open work not read',
      mail: [workerMail('answer', NOW + 5)],
      openWork: 'rejects',
      sends: [
        answered(
          stopReportText({ ...BASE_REPORT, terminal: ANSWER_41 }),
          ANSWER_41,
        ),
      ],
    },
    {
      given: 'only progress sent in the run',
      mail: [workerMail('progress', NOW + 5)],
      sends: [needsManager(REPORT)],
    },
    {
      given: 'a result sent before the run started',
      mail: [workerMail('result', NOW - 1)],
      sends: [needsManager(REPORT)],
    },
    {
      given: 'a result and no turn start heard',
      started: false,
      mail: [workerMail('result', NOW)],
      sends: [
        answered(
          stopReportText({ ...BASE_REPORT, terminal: RESULT_41 }),
          RESULT_41,
        ),
      ],
    },
    {
      given: 'a result from before the part started',
      started: false,
      mail: [workerMail('result', NOW - 1)],
      sends: [needsManager(REPORT)],
    },
    {
      given: 'a plan hold from before the part started',
      started: false,
      flow: {
        ...HELD_FLOW,
        review: { ...HELD_REVIEW, reviewer: 'row-n', heldAt: NOW - 1 },
      },
      sends: [answered(PLAN_HOLD_FLOW_REPORT, PLAN_HOLD)],
    },
    {
      given: 'a result sent in the run while its own work runs',
      mail: [workerMail('result', NOW)],
      background: 2,
      sends: [
        waitsOnOwnWork(
          stopReportText({
            ...BASE_REPORT,
            wait: { on: 'own-work', running: 2 },
            terminal: RESULT_41,
          }),
          RESULT_41,
        ),
      ],
    },
    {
      given: "a plan hold for another manager's review the run began",
      flow: {
        ...HELD_FLOW,
        review: { ...HELD_REVIEW, reviewer: 'row-n', heldAt: NOW + 5 },
      },
      sends: [answered(PLAN_HOLD_FLOW_REPORT, PLAN_HOLD)],
    },
    {
      given: "a plan hold for another manager's review from before the run",
      flow: {
        ...HELD_FLOW,
        review: { ...HELD_REVIEW, reviewer: 'row-n', heldAt: NOW - 1 },
      },
      sends: [needsManager(FLOW_REPORT)],
    },
  ])('finished_TerminalActionOfTheRun: $given', async (row) => {
    const { reports, sends, fake } = reportsFixture({ flow: row.flow });
    fake.background = row.background ?? 0;
    fake.mail = row.mail ?? [];
    fake.openWork = row.openWork ?? false;
    if (row.started !== false) {
      reports.started('row-w');
    }

    reports.finished(WORKER_IDLE);
    await flush();

    expect(sends()).toEqual(row.sends);
  });

  // Breaks if a forget leaves the run's start standing, so mail from before it ends a later stop's run, or if a result
  // sent after the forget, or after the next turn start, is missed.
  it.each<{
    given: string;
    startsAgain?: true;
    resultAt: number;
    sends: SendCall[];
  }>([
    {
      given: 'a stop with no start heard and a result sent before the forget',
      resultAt: NOW,
      sends: [needsManager(REPORT)],
    },
    {
      given: 'a stop with no start heard and a result sent after the forget',
      resultAt: NOW + 15,
      sends: [
        answered(
          stopReportText({ ...BASE_REPORT, terminal: RESULT_41 }),
          RESULT_41,
        ),
      ],
    },
    {
      given: 'a turn start, then a result',
      startsAgain: true,
      resultAt: NOW + 20,
      sends: [
        answered(
          stopReportText({ ...BASE_REPORT, terminal: RESULT_41 }),
          RESULT_41,
        ),
      ],
    },
    {
      given: 'a turn start after a result sent since the forget',
      startsAgain: true,
      resultAt: NOW + 15,
      sends: [needsManager(REPORT)],
    },
  ])('forget_ClearsTheRun: $given', async (row) => {
    const { reports, sends, fake } = reportsFixture();
    reports.started('row-w');
    fake.now = NOW + 10;
    reports.forget('row-w');
    fake.now = NOW + 20;
    if (row.startsAgain === true) {
      reports.started('row-w');
    }
    fake.mail = [workerMail('result', row.resultAt)];

    reports.finished(WORKER_IDLE);
    await flush();

    expect(sends()).toEqual(row.sends);
  });

  // Breaks if a process end wakes the manager when no turn ran or a run ended with a terminal action, or stays quiet
  // when it ended mid-turn with none.
  it.each<{
    given: string;
    run: 'mid-turn' | 'after its turn end' | 'no turn heard';
    mail?: RowMail[];
    mailWait?: () => Promise<readonly RowMail[]>;
    send: SendCall;
  }>([
    {
      given: 'mid-turn with no terminal action',
      run: 'mid-turn',
      send: ended(RESTED_SILENT_REPORT, true),
    },
    {
      given: 'mid-turn with its mail not read',
      run: 'mid-turn',
      mailWait: () => Promise.reject(new Error('mailbox closed')),
      send: ended(
        stopReportText({
          ...BASE_REPORT,
          how: 'rested',
          terminal: null,
          factLines: ['Mail not read: mailbox closed.'],
        }),
        true,
      ),
    },
    {
      given: 'mid-turn after a blocker',
      run: 'mid-turn',
      mail: [workerMail('blocker', NOW)],
      send: ended(
        stopReportText({
          ...BASE_REPORT,
          how: 'rested',
          terminal: BLOCKER_41,
        }),
        false,
        BLOCKER_41,
      ),
    },
    {
      given: 'after a silent turn end',
      run: 'after its turn end',
      send: ended(RESTED_REPORT),
    },
    {
      given: "with no turn heard since the row's creation",
      run: 'no turn heard',
      send: ended(RESTED_REPORT),
    },
  ])('finished_ProcessEnd_NeedsTheManagerMidTurn: $given', async (row) => {
    const { reports, sends, fake } = reportsFixture();
    fake.mail = row.mail ?? [];
    if (row.mailWait !== undefined) {
      fake.mailWait = row.mailWait();
    }
    if (row.run !== 'no turn heard') {
      reports.started('row-w');
    }
    if (row.run === 'after its turn end') {
      reports.finished(WORKER_IDLE);
      await flush();
    }

    reports.finished({
      sessionId: 'row-w',
      how: 'rested',
      turn: 3,
      compactionOnly: false,
    });
    await flush();

    expect(sends().at(-1)).toEqual(row.send);
  });

  // Breaks if a mail read that fails or never settles blocks the stop, reads as a silent stop that wakes the manager,
  // or leaves out why the mail was not read.
  it.each<{
    given: string;
    mailWait: () => Promise<readonly RowMail[]>;
    reason: string;
  }>([
    {
      given: 'a read that rejects',
      mailWait: () => Promise.reject(new Error('mailbox closed')),
      reason: 'mailbox closed',
    },
    {
      given: 'a read that never settles',
      mailWait: () => new Promise(() => {}),
      reason: 'timed out',
    },
  ])('finished_MailNotRead_SaysSoWithNoWake: $given', async (row) => {
    const { reports, sends, log, fake, fireTimers } = reportsFixture();
    fake.mailWait = row.mailWait();
    reports.started('row-w');

    reports.finished(WORKER_IDLE);
    await flush();
    fireTimers();
    await flush();

    expect({ sends: sends(), log }).toEqual({
      sends: [
        answered(
          stopReportText({
            ...BASE_REPORT,
            factLines: [`Mail not read: ${row.reason}.`],
          }),
          null,
        ),
      ],
      log: [
        `stop report: mail of Docs audit not read: ${row.reason}`,
        SENT_LINE,
      ],
    });
  });

  // Breaks if a worker forgotten or unlinked while its process end's mail is read still sends.
  it.each<{
    given: string;
    between: (fixture: ReturnType<typeof reportsFixture>) => void;
  }>([
    { given: 'forgotten', between: ({ reports }) => reports.forget('row-w') },
    {
      given: 'unlinked',
      between: ({ fake }) => {
        fake.managerId = null;
      },
    },
  ])('finished_ProcessEndWhileItsMailIsRead: $given', async (row) => {
    const fixture = reportsFixture();
    const { reports, sends, log, fake } = fixture;
    let settle: (mail: readonly RowMail[]) => void = () => undefined;
    fake.mailWait = new Promise((resolve) => {
      settle = resolve;
    });

    reports.finished({
      sessionId: 'row-w',
      how: 'rested',
      turn: 3,
      compactionOnly: false,
    });
    row.between(fixture);
    settle([]);
    await flush();

    expect({ sends: sends(), log }).toEqual({
      sends: [],
      log: [DROPPED_LINE],
    });
  });

  // Breaks if a wait on its own work that ends at a stall mark loses the run's terminal action, or is taken for a
  // repeat of the run's own-work stop, so the run's end never reaches the manager.
  it('stallTime_WaitEndedAfterAResult_SendsTheRunsEnd', async () => {
    const { reports, requests, fake, fireTimers } = reportsFixture();
    fake.background = 2;
    fake.mail = [workerMail('result', NOW)];
    reports.started('row-w');
    reports.finished(WORKER_IDLE);
    await flush();
    fake.background = 0;
    fake.now = NOW + 30 * 60_000;

    fireTimers();
    await flush();

    expect(requests.map(detailOf)).toEqual([
      { needsManager: false, terminal: RESULT_41, waitingOn: 'own-work' },
      { needsManager: false, terminal: RESULT_41, waitingOn: null },
    ]);
  });

  // Breaks if a turn end's handling ends without telling `stopped`, tells it twice, tells it a turn other than the one
  // that ended or a process end's as a turn, tells it at a stall mark, or tells it a block other than the pinned one:
  // a sent report's fact lines and its own flag, or the one line of a stop with no report.
  it.each<{
    given: string;
    options?: Parameters<typeof reportsFixture>[0];
    act(fixture: ReturnType<typeof reportsFixture>): Promise<void>;
    // The turn every stop tells, `WORKER_IDLE`'s when left out.
    turn?: number | null;
    stops: string[];
  }>([
    {
      given: 'a report sent for a finished turn',
      async act({ reports, fake }) {
        fake.facts = testsFacts('passed');
        reports.finished(WORKER_IDLE);
        await flush();
      },
      stops: ['Stop of this turn:\nChecks: tests passed 14:02.\nFlagged: no'],
    },
    {
      given: 'a flagged report sent for a finished turn',
      async act({ reports, fake }) {
        fake.facts = testsFacts('failed');
        fake.gate = LET_THROUGH;
        reports.finished(WORKER_IDLE);
        await flush();
      },
      stops: [
        [
          'Stop of this turn:',
          'Checks: tests failed 14:02.',
          'Stop gate: let through after 2 nudges; missing: tests failed: the last `npm test` in app failed at 14:01. (and 1 more)',
          'Flagged stops in a row: 1.',
          'Flagged: yes',
        ].join('\n'),
      ],
    },
    {
      given: 'a report whose facts were not read',
      async act({ reports, fake }) {
        fake.factsWait = Promise.reject(new Error('git gone'));
        reports.finished(WORKER_IDLE);
        await flush();
      },
      stops: [
        'Stop of this turn:\nFacts not read: git gone.\nFlagged: unknown',
      ],
    },
    {
      given: 'a let-through report whose facts were not read',
      async act({ reports, fake }) {
        fake.factsWait = Promise.reject(new Error('git gone'));
        fake.gate = { ...BLOCKED_ONCE, letThrough: true };
        reports.finished(WORKER_IDLE);
        await flush();
      },
      stops: [
        [
          'Stop of this turn:',
          'Facts not read: git gone.',
          'Stop gate: let through after 1 nudge; missing: This work changed app and reported nothing.',
          'Flagged stops in a row: 1.',
          'Flagged: yes',
        ].join('\n'),
      ],
    },
    {
      given: 'a report with one root unread beside passed checks',
      async act({ reports, fake }) {
        fake.facts = {
          roots: [
            rootFacts(APP),
            rootFacts(LIB, { branch: null, unknown: 'git missing' }),
          ],
          checks: [check('tests', 'passed', localAt(14, 2))],
        };
        reports.finished(WORKER_IDLE);
        await flush();
      },
      stops: [
        [
          'Stop of this turn:',
          'app: Checks: tests passed 14:02.',
          'Facts unknown for lib: git missing.',
          'Flagged: unknown',
        ].join('\n'),
      ],
    },
    {
      given: 'a repeat of the last report',
      async act({ reports }) {
        reports.finished(WORKER_IDLE);
        await flush();
        reports.finished(WORKER_IDLE);
        await flush();
      },
      stops: [
        'Stop of this turn:\nFlagged: no',
        'Stop of this turn: not reported (nothing new since the last report)',
      ],
    },
    {
      given: 'a report the mailbox refuses',
      options: { result: 'refused' },
      async act({ reports }) {
        reports.finished(WORKER_IDLE);
        await flush();
      },
      stops: ['Stop of this turn: not reported (no row row-m)'],
    },
    {
      given: "a worker held for its manager's review",
      options: { flow: HELD_FLOW },
      async act({ reports }) {
        reports.finished(WORKER_IDLE);
        await flush();
      },
      stops: ['Stop of this turn: not reported (held for review)'],
    },
    {
      given: 'an unlinked worker',
      async act({ reports, fake }) {
        fake.managerId = null;
        reports.finished(WORKER_IDLE);
        await flush();
      },
      stops: ['Stop of this turn: not reported (unlinked)'],
    },
    {
      given: 'a worker unlinked while its stop was read',
      async act({ reports, fake }) {
        let readFacts = (_facts: SessionFacts): void => undefined;
        fake.factsWait = new Promise((resolve) => {
          readFacts = resolve;
        });
        reports.finished(WORKER_IDLE);
        fake.managerId = null;
        readFacts(NO_FACTS_FOUND);
        await flush();
      },
      stops: ['Stop of this turn: not reported (forgotten or unlinked)'],
    },
    {
      given: 'a process end',
      async act({ reports }) {
        reports.finished({
          sessionId: 'row-w',
          how: 'rested',
          turn: 3,
          compactionOnly: false,
        });
        await flush();
      },
      turn: null,
      stops: ['Stop of this turn: worker-ended'],
    },
    {
      given: 'a stall mark after a turn that waits on its own work',
      async act({ reports, fake, fireTimers }) {
        fake.background = 2;
        reports.finished(WORKER_IDLE);
        await flush();
        fireTimers();
        await flush();
      },
      stops: ['Stop of this turn:\nFlagged: no'],
    },
    {
      given: 'a stall mark of a worker that owns an open form',
      options: { held: [HELD_ROUND] },
      async act({ reports, fake, fireTimers }) {
        fake.background = 2;
        reports.finished(WORKER_IDLE);
        await flush();
        fireTimers();
        await flush();
      },
      stops: ['Stop of this turn:\nFlagged: no'],
    },
  ])(
    'finished_TellsStoppedItsBlock: $given',
    async ({ options, act, turn, stops }) => {
      const fixture = reportsFixture(options);

      await act(fixture);

      expect(fixture.stops).toEqual(
        stops.map((block) => [
          'row-w',
          turn === undefined ? WORKER_IDLE.turn : turn,
          block,
        ]),
      );
    },
  );
});

const SIGN_IN: TurnBlock = {
  reason: 'signIn',
  message: 'OAuth token expired.\nPlease run /login',
  resetsAt: null,
};

const CONTEXT_FULL: TurnBlock = {
  reason: 'contextFull',
  message: 'Prompt is too long',
  resetsAt: null,
};

const NO_TERMINAL_LINE =
  'It ended its turn with no result, blocker, question, open form or plan hold.';

function refusalOf(request: SendRequest): unknown {
  return request.data?.kind === 'worker-stopped'
    ? request.data.refusal
    : undefined;
}

describe('createStopReports refused turns', () => {
  // Breaks if a refused turn reads as a silent one: the refusal dropped from the event or its body, a reason's
  // wording crossed with another's, the reset dropped, or the message left on two lines.
  it.each<{ given: string; block: TurnBlock; line: string }>([
    {
      given: 'a login that no longer works',
      block: SIGN_IN,
      line: 'Its turn was refused because its login no longer works: "OAuth token expired. Please run /login". Messages to it wait until the user signs in again.',
    },
    {
      given: 'a usage limit with a reset',
      block: {
        reason: 'limit',
        message: 'Usage limit reached',
        resetsAt: localAt(16, 5),
      },
      line: 'Its turn was refused by a usage limit: "Usage limit reached". Messages to it wait until the limit resets at 4:05 PM.',
    },
    {
      given: 'a usage limit with no reset',
      block: {
        reason: 'limit',
        message: 'Usage limit reached',
        resetsAt: null,
      },
      line: 'Its turn was refused by a usage limit: "Usage limit reached". Messages to it wait until the user sends it one.',
    },
    {
      given: 'a full context',
      block: CONTEXT_FULL,
      line: 'Its turn was refused because its context is full: "Prompt is too long". Messages to it wait until it is compacted or cleared, or the user sends it one.',
    },
  ])('finished_Refused_NamesTheRefusal: $given', async ({ block, line }) => {
    const { reports, requests, fake } = reportsFixture();
    fake.now = localAt(14, 0);
    fake.blocked = block;

    reports.finished(WORKER_IDLE);
    await flush();

    expect(requests.map(refusalOf)).toEqual([block]);
    expect(requests[0]?.body.split('\n')).toContain(line);
    expect(requests[0]?.body).not.toContain(NO_TERMINAL_LINE);
  });

  // Breaks if the refusal is read before chat has set it: it may land after the turn's end is heard.
  it('finished_RefusalSetAfterTheTurnEnd_NamesTheRefusal', async () => {
    const { reports, requests, fake } = reportsFixture();

    reports.finished(WORKER_IDLE);
    fake.blocked = SIGN_IN;
    await flush();

    expect(requests.map(refusalOf)).toEqual([SIGN_IN]);
  });

  // Breaks if a refusal hides what the worker sent before it, or follows it.
  it('finished_RefusedAfterATerminalAction_NamesBoth', async () => {
    const { reports, requests, fake } = reportsFixture();
    fake.blocked = CONTEXT_FULL;
    fake.mail = [workerMail('result', NOW)];

    reports.finished(WORKER_IDLE);
    await flush();

    expect(requests[0]?.body.split('\n').slice(1, 3)).toEqual([
      expect.stringContaining('its context is full'),
      'It sent you a result (#41) this turn.',
    ]);
  });

  // Breaks if a turn not refused carries a refusal, or loses its line for no terminal action.
  it.each<{ how: 'idle' | 'rested'; blocked: TurnBlock | null }>([
    { how: 'idle', blocked: null },
    { how: 'rested', blocked: SIGN_IN },
  ])('finished_NotRefused_CarriesNone: $how', async ({ how, blocked }) => {
    const { reports, requests, fake } = reportsFixture();
    fake.blocked = blocked;

    reports.finished({ ...WORKER_IDLE, how });
    await flush();

    expect(requests[0]?.body).not.toContain('Its turn was refused');
    if (how === 'idle') {
      expect(requests.map(refusalOf)).toEqual([null]);
      expect(requests[0]?.body).toBe(REPORT);
    }
  });
});

// A `worker-stopped` request's flagged count, gate, facts and the body's fact lines, which follow the hook line.
function eventFacts({ body, data }: SendRequest) {
  const worker = data?.kind === 'worker-stopped' ? data.worker : undefined;
  const lines = body.split('\n');
  return {
    flagged: worker?.flagged,
    gate: worker?.gate,
    facts: worker?.facts,
    lines: lines.slice(lines.indexOf(NOTE_LINE) + 1),
  };
}
