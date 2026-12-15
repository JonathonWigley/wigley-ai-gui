import { describe, expect, it } from 'vitest';
import {
  type ChatEntry,
  MAIN_AGENT_ID,
  type ProcessActivity,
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
  SendRequest,
  SendResult,
} from '../../mailbox/contract';
import {
  type SessionFlow,
  type StageReview,
  sampleFlow,
  workflowFlowsSlot,
} from '../../workflow/contract';
import { createManagerHooks } from './hooks';
import {
  createStopReports,
  lastReplyLines,
  type StopWait,
  stopReportText,
} from './stop-reports';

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
      given: 'a finished turn waiting on its open form',
      how: 'idle',
      wait: { on: 'open-form' },
      flow: { workflow: 'p:large', stage: 'planReady' },
      lines: ['Asked.'],
      text: `Worker "Docs audit" (row row-w, project wigley-agents) finished its turn.\nIt waits on an open form of its own.\nIts workflow is p:large at stage planReady.\nIts last reply ends:\n> Asked.\n${NOTE_LINE}`,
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
    ({ how, wait, flow, lines, text }) => {
      expect(
        stopReportText({
          workerTitle: 'Docs audit',
          workerId: 'row-w',
          project: 'wigley-agents',
          how,
          wait,
          flow,
          lines,
          hookLines: [NOTE_LINE],
        }),
      ).toBe(text);
    },
  );
});

// A send, as [its recipients, its kind, its body, and what the event adds: whether a `worker-stopped` needs the
// manager and what it waits on, or how long a `worker-stalled` waited and on how much; null for a `worker-ended`].
type SendCall = [string, MailKind, string, Record<string, unknown> | null];

function callOf(request: SendRequest): SendCall {
  const { data } = request;
  let detail: Record<string, unknown> | null = null;
  if (data?.kind === 'worker-stopped') {
    detail = { needsManager: data.needsManager, waitingOn: data.waitingOn };
  } else if (data?.kind === 'worker-stalled') {
    detail = { minutes: data.minutes, running: data.running };
  }
  return [request.to.join(','), request.kind, request.body, detail];
}

function needsManager(body: string): SendCall {
  return [
    'row-m',
    'worker-stopped',
    body,
    { needsManager: true, waitingOn: null },
  ];
}

function waitsOn(body: string, on: 'open-form' | 'own-work'): SendCall {
  return [
    'row-m',
    'worker-stopped',
    body,
    { needsManager: false, waitingOn: on },
  ];
}

function ended(body: string): SendCall {
  return ['row-m', 'worker-ended', body, null];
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
  event: { sessionId: string; how: 'idle' | 'rested' };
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

const REPORT = stopReportText(BASE_REPORT);

const UNROUTED_REPORT = stopReportText({ ...BASE_REPORT, hookLines: [] });

const FLOW_REPORT = stopReportText({
  ...BASE_REPORT,
  flow: { workflow: 'p:large', stage: 'planReady' },
});

const RESTED_REPORT = stopReportText({ ...BASE_REPORT, how: 'rested' });

const RESTED_FLOW_REPORT = stopReportText({
  ...BASE_REPORT,
  how: 'rested',
  flow: PLAN_READY,
});

const OPEN_FORM_REPORT = stopReportText({
  ...BASE_REPORT,
  wait: { on: 'open-form' },
});

const OWN_WORK_REPORT = stopReportText({
  ...BASE_REPORT,
  wait: { on: 'own-work', running: 2 },
});

const OWN_WORK_FLOW_REPORT = stopReportText({
  ...BASE_REPORT,
  wait: { on: 'own-work', running: 2 },
  flow: PLAN_READY,
});

const WORKER_IDLE = { sessionId: 'row-w', how: 'idle' } as const;

const SENT_LINE = 'stop report: Docs audit → Boss';

const HELD_LINE = 'stop report skipped: Docs audit held for review';

// A stop reports module over fakes the test can change between calls: the worker's manager (null once unlinked), its
// running subagents and tasks, its held rounds, its entries, its flow in a real `workflow.flows` slot, the stall
// minutes, and timers that run only when the test fires them.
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
    held: options.held ?? [],
    entries: [assistant(MAIN_AGENT_ID, 'Done.')] as ChatEntry[],
    stallMinutes: 30,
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
  };
  let nextHandle = 1;
  const reports = createStopReports({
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
        return options.result === 'refused'
          ? { ok: false, refusal: 'no row row-m' }
          : { ok: true, id: requests.length, receipts: Promise.resolve([]) };
      },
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
              running: true,
              activity: fake.activity,
              background: fake.background,
            } as ChatSessionInfo)
          : undefined;
      },
      all: () => new Map(),
      on: () => ({ dispose: () => undefined }),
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
    flows: store.read(workflowFlowsSlot, 'test'),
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
    log: (line) => log.push(line),
  });
  // Runs every pending timer once, as if its time came.
  const fireTimers = (): void => {
    const pending = [...fake.timers];
    fake.timers.clear();
    for (const [, timer] of pending) {
      timer.run();
    }
  };
  const sends = (): SendCall[] => requests.map(callOf);
  return { reports, requests, sends, log, fake, fireTimers, setFlow };
}

const NOTHING_NEW_LINE =
  'stop report skipped: Docs audit wrote nothing new since its last report';

describe('createStopReports', () => {
  it.each<FinishedRow>([
    {
      given: 'a row that is no worker',
      event: { sessionId: 'row-x', how: 'idle' },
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
      sends: [waitsOn(OPEN_FORM_REPORT, 'open-form')],
      log: [SENT_LINE],
    },
    {
      given: 'a round held for review while its own work runs',
      event: WORKER_IDLE,
      held: [HELD_ROUND],
      background: 2,
      sends: [waitsOn(OPEN_FORM_REPORT, 'open-form')],
      log: [SENT_LINE],
      timers: 0,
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
      event: { sessionId: 'row-w', how: 'rested' },
      sends: [ended(RESTED_REPORT)],
      log: [SENT_LINE],
    },
    {
      given: 'an ended process while its own work ran',
      event: { sessionId: 'row-w', how: 'rested' },
      background: 2,
      sends: [ended(RESTED_REPORT)],
      log: [SENT_LINE],
    },
    {
      given: 'an ended process with an open form',
      event: { sessionId: 'row-w', how: 'rested' },
      held: [HELD_ROUND],
      sends: [ended(RESTED_REPORT)],
      log: [SENT_LINE],
    },
    {
      given: 'a finished turn while its own work runs',
      event: WORKER_IDLE,
      background: 2,
      sends: [waitsOn(OWN_WORK_REPORT, 'own-work')],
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
      sends: [needsManager(FLOW_REPORT)],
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
          waitingOn: null,
        },
      },
    ]);
  });

  // Breaks if a worker's turn that wrote no new reply sends its manager the same stop again, or if a stop that
  // differs by its reply, a message sent to the worker, its manager, its need of the manager or a process end is taken
  // for a repeat.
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
    { given: 'two process ends', how: 'rested', sent: 2 },
  ])('finished_Again_SendsOnlyANewStop: $given', async (row) => {
    const { reports, requests, fake } = reportsFixture();
    fake.background = row.background ?? 0;
    const event = { sessionId: 'row-w', how: row.how ?? 'idle' } as const;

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

    expect([...fake.timers.values()].map((timer) => timer.ms)).toEqual(
      row.timers,
    );
  });

  // Breaks if the stall time sends the wrong event, or one after the worker's next turn started, it was forgotten, its
  // process ended, it opened a form or it was held for its manager's review, or if a worker with an open form or a hold
  // is watched past that mark.
  it.each([
    {
      given: 'the worker still waits',
      backgroundAtStallTime: 1,
      before: 'nothing',
      sends: [
        [
          'row-m',
          'worker-stalled',
          stopReportText({
            ...BASE_REPORT,
            how: 'stalled',
            stall: { minutes: 30, running: 1 },
          }),
          { minutes: 30, running: 1 },
        ],
      ] as SendCall[],
      timers: 1,
    },
    {
      given: 'its wait ended with no turn after it',
      backgroundAtStallTime: 0,
      before: 'nothing',
      sends: [needsManager(REPORT)],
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
    if (row.before === 'form opened') {
      fake.held = [HELD_ROUND];
    }
    if (row.before === 'forgotten') {
      reports.forget('row-w');
    }
    if (row.before === 'rested') {
      reports.finished({ sessionId: 'row-w', how: 'rested' });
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

    fireTimers();
    fireTimers();
    fake.background = 0;
    fireTimers();
    await flush();

    expect({
      events: sends().map(([, kind, , detail]) => [kind, detail]),
      timers: fake.timers.size,
    }).toEqual({
      events: [
        ['worker-stopped', { needsManager: false, waitingOn: 'own-work' }],
        ['worker-stalled', { minutes: 30, running: 2 }],
        ['worker-stopped', { needsManager: true, waitingOn: null }],
      ],
      timers: 0,
    });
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

  // Breaks if commits are not read from the last event's HEADs, or if an event the manager's agent never gets (held)
  // or one whose facts timed out moves them.
  it.each<{
    given: string;
    second: { background?: number; timesOut?: true };
    since: [string, string][][];
  }>([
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
    const stops: (typeof row)['second'][] = [{}, row.second, {}];

    for (const [index, stop] of stops.entries()) {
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
        reports.finished({ sessionId: 'row-w', how: 'rested' }),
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
      sends: [waitsOn(OWN_WORK_FLOW_REPORT, 'own-work')],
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
