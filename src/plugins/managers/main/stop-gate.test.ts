import { describe, expect, it } from 'vitest';
import { MAIN_AGENT_ID } from '../../../contracts/agent';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { posixPaths } from '../../../shared/paths/posix-paths';
import type {
  CheckState,
  CheckStateKind,
  RootFacts,
  SessionFacts,
  UncountedRun,
} from '../../checks/contract';
import type {
  GateOutcome,
  MailKind,
  MailMessage,
  RowMail,
  TerminalAction,
} from '../../mailbox/contract';
import type { SessionInfo } from '../../sessions/contract';
import {
  ANSWERED_WITH_OPEN_WORK_LINE,
  createStopGate,
  SILENT_STOP_LINE,
  type StopGateEvent,
  sentToManager,
  terminalActionOf,
} from './stop-gate';
import type { RunStart } from './run-starts';

const WORKER = 'row-w';
const MANAGER = 'row-m';
const APP = '/w/app';
const LIB = '/w/lib';
const MINUTE = 60_000;

const flush = () => new Promise<void>((settle) => setImmediate(settle));

// Local times, so the block's clock text reads the same in any time zone.
const T0 = new Date(2026, 11, 6, 14, 0).getTime();
const RUN_AT = T0 + 5 * MINUTE;

function at(minutes: number): number {
  return T0 + minutes * MINUTE;
}

const UNREPORTED_APP =
  'This work changed app and reported nothing: send your manager a result, question or blocker, or tick the plan box.';
const UNREPORTED_LIB =
  'This work changed lib and reported nothing: send your manager a result, question or blocker, or tick the plan box.';
const TESTS_FAILED_APP =
  'tests failed: the last `npm test` in app failed at 14:05. Fix it and run it again, or send your manager a blocker naming the failure.';
const TESTS_STALE_APP =
  'tests is stale: app changed after the last passing `npm test` at 14:05. Run it again.';
const LIVE_NEVER_RAN_APP =
  'live never ran: app changed src/page/a.ts and more, which need a passing live run.';
const LIVE_NEVER_RAN_APP_ONE_PATH =
  'live never ran: app changed src/page/a.ts, which need a passing live run.';
const TESTS_PIPED_APP =
  'tests is not proven: the last `npm test 2>&1 | tail -3` in app at 14:05 hid its exit code behind a `|`, `;`, `||` or `&`. Run `npm test` again with only `&&` after it, or start the line with `set -o pipefail;` to pipe its output.';
const TESTS_FILTERED_APP =
  'tests is not proven: the last `npm test -- a.test.ts` in app at 14:05 ran part of the check, which counts for nothing. Run the whole `npm test` with no arguments past it and only `&&` after it.';
const TESTS_PIPE_FAILED_APP =
  'tests is not proven: the last `set -o pipefail; npm test | tail` in app at 14:05 failed under pipefail, and the failure may be a command piped after it. Run `npm test` again with only `&&` after it to see its own result.';
const TESTS_BACKGROUNDED_APP =
  'tests is not proven: the last `npm test` in app at 14:05 ran in the background, so its exit code never arrived. Run `npm test` in the foreground.';
const BLOCKED_1 = 'Stop blocked 1 of 2 by the worker stop gate.';
const BLOCKED_2 = 'Stop blocked 2 of 2 by the worker stop gate.';

function rootFacts(
  root: string,
  {
    head = 'h1',
    contentId = 'c1' as string | null,
    unknown = null as string | null,
  } = {},
): RootFacts {
  return {
    root,
    branch: 'main',
    head,
    base: 'b1',
    contentId,
    diff: null,
    deletedTests: [],
    skippedTests: [],
    commits: [],
    unknown,
  };
}

function check(
  kind: string,
  state: CheckStateKind,
  root = APP,
  paths: string[] = [],
  uncounted: UncountedRun | null = null,
): CheckState {
  const ran = state !== 'none';
  const command = kind === 'tests' ? 'npm test' : 'npm run drive';
  return {
    kind,
    root,
    state,
    command: ran ? command : null,
    at: ran ? RUN_AT : null,
    paths,
    uncounted,
  };
}

// A run of `npm test` at RUN_AT that proved nothing, for `reason`.
function uncountedTests(
  command: string,
  reason: UncountedRun['reason'],
): UncountedRun {
  return { command, check: 'npm test', at: RUN_AT, reason };
}

function facts(roots: RootFacts[], checks: CheckState[] = []): SessionFacts {
  return { roots, checks };
}

// A message the worker's agent (its main agent unless named) sent the manager, its id its time.
function sent(
  kind: MailKind,
  sentAt: number,
  agentId: string | null = null,
): RowMail {
  const message = {
    id: sentAt,
    at: sentAt,
    kind,
    from: { agent: { rowId: WORKER, agentId, title: 'Worker' } },
    to: [MANAGER],
  } as unknown as MailMessage;
  return { message, receipts: [] };
}

// The manager's main agent's message to the worker at `sentAt`.
function askedBy(sentAt: number): RowMail {
  const message = {
    id: sentAt,
    at: sentAt,
    kind: 'note',
    from: { agent: { rowId: MANAGER, agentId: null, title: 'Manager' } },
    to: [WORKER],
  } as unknown as MailMessage;
  return { message, receipts: [] };
}

function wrote(path: string, agentId = MAIN_AGENT_ID): StopGateEvent {
  return {
    type: 'agentEvent',
    event: { type: 'fileWritten', at: 1, agentId, path },
  };
}

// One turn of the worker that ends in a stop: the clock at its start and stop, what `factsOf` answers at its start
// (no roots unless named) and at its stop ('never' settles), the files its agents wrote, the mail its main agent sent
// the manager in it, its plan boxes at the start and at the stop, whether its turn start goes unheard, whether the
// worker is forgotten or its turn finishes while the stop reads, and the block's lines, null when the stop goes
// through.
interface Stop {
  at: number;
  wrote?: StopGateEvent[];
  startFacts?: SessionFacts;
  facts: SessionFacts | 'never';
  mail?: RowMail[];
  ownsForm?: boolean;
  // The reviewer the worker's turn end would hold its flow for.
  heldFor?: string;
  openWork?: boolean | 'never';
  background?: number;
  checked?: [number, number];
  noTurnStart?: true;
  duringRead?: 'forget' | 'turnFinished';
  blocked: string[] | null;
}

const FORGET = 'forget';
// Stop reports read the outcome for an event.
const OUTCOME_READ = 'outcomeRead';
// That event is sent, carrying the outcome last read.
const EVENT_SENT = 'eventSent';
// The worker's turn finishes, `factsOf` answering as at the last stop.
const TURN_FINISHED = 'turnFinished';
// The worker is unlinked from its manager.
const UNLINK = 'unlink';
// The worker is linked to its manager again.
const LINK = 'link';

// A turn that ends with no stop, as an interrupted one does, and what `factsOf` answers when it finishes.
interface Interrupted {
  interrupted: Promise<SessionFacts>;
}

// A `factsOf` answer held back until now arrives.
type Arrive = () => void;

type Step =
  | Stop
  | Interrupted
  | Arrive
  | typeof UNLINK
  | typeof LINK
  | typeof FORGET
  | typeof OUTCOME_READ
  | typeof EVENT_SENT
  | typeof TURN_FINISHED;

// A run of the gate: its steps, whether the row is a worker, the hook's mode, whether the manager's mail read rejects
// or never settles, the outcome kept at the end, the `factsOf` calls and the log.
interface GateRow {
  given: string;
  steps: Step[];
  worker?: boolean;
  mode?: string;
  mailRejects?: boolean;
  mailNever?: boolean;
  outcome?: GateOutcome | null;
  factsCalls?: number;
  logs?: string[];
}

const APP_ONLY = facts([rootFacts(APP)]);

function blockOf(lines: string[] | null): Record<string, unknown> {
  return lines === null
    ? { remind: false }
    : { remind: true, text: lines.join('\n') };
}

// Runs `row`'s steps through a gate over fakes and checks its replies, kept outcome, log and `factsOf` calls.
async function expectGateRun(row: GateRow): Promise<void> {
  let clock = 0;
  // The run's start (`RunStarts`): the part's start until a turn start is heard.
  let runStart: RunStart = { at: 0, known: false };
  let checkedNow: number | null = null;
  let ownsForm = false;
  let heldFor: string | null = null;
  let openWork: boolean | 'never' = false;
  let background = 0;
  let factsAnswer: SessionFacts | Promise<SessionFacts> | 'never' = facts([]);
  let linked = row.worker ?? true;
  let factsCalls = 0;
  const mail: RowMail[] = [];
  const logs: string[] = [];
  const { timers, fireAll } = fakeTimers();
  const gate = createStopGate({
    managerOf: (rowId) => (linked && rowId === WORKER ? MANAGER : undefined),
    factsOf: () => {
      factsCalls += 1;
      return factsAnswer === 'never'
        ? new Promise<SessionFacts>(() => {})
        : Promise.resolve(factsAnswer);
    },
    messagesOf: (rowId) => {
      if (row.mailRejects === true) {
        return Promise.reject(new Error('mailbox stopped'));
      }
      if (row.mailNever === true) {
        return new Promise<readonly RowMail[]>(() => {});
      }
      return Promise.resolve(rowId === MANAGER ? [...mail] : []);
    },
    ownsOpenForm: () => ownsForm,
    reviewerAtTurnEnd: () => heldFor,
    hasOpenWork: () =>
      openWork === 'never'
        ? new Promise<boolean>(() => {})
        : Promise.resolve(openWork),
    background: () => background,
    checked: () => checkedNow,
    git: {
      topLevel: (folder) =>
        Promise.resolve(
          [APP, LIB].find(
            (root) => folder === root || folder.startsWith(`${root}/`),
          ) ?? null,
        ),
    },
    paths: posixPaths,
    title: (rowId) => (rowId === WORKER ? 'Worker' : rowId),
    runStartOf: () => runStart,
    now: () => clock,
    timers,
    log: (line) => logs.push(line),
  });

  const replies: Record<string, unknown>[] = [];
  let readOutcome: GateOutcome | null = null;
  for (const step of row.steps) {
    if (typeof step === 'function') {
      step();
      await flush();
      continue;
    }
    if (step === UNLINK || step === LINK) {
      linked = step === LINK;
      continue;
    }
    if (typeof step === 'object' && 'interrupted' in step) {
      gate.note(WORKER, { type: 'turnStarted' });
      factsAnswer = step.interrupted;
      gate.note(WORKER, { type: 'turnFinished' });
      await flush();
      continue;
    }
    if (step === FORGET) {
      gate.forget(WORKER);
      continue;
    }
    if (step === OUTCOME_READ) {
      readOutcome = gate.outcomeOf(WORKER);
      continue;
    }
    if (step === EVENT_SENT) {
      gate.eventSent(WORKER, readOutcome);
      continue;
    }
    if (step === TURN_FINISHED) {
      gate.note(WORKER, { type: 'turnFinished' });
      continue;
    }
    clock = step.at;
    checkedNow = step.checked?.[0] ?? null;
    ownsForm = step.ownsForm ?? false;
    heldFor = step.heldFor ?? null;
    openWork = step.openWork ?? false;
    background = step.background ?? 0;
    mail.push(...(step.mail ?? []));
    factsAnswer = step.startFacts ?? facts([]);
    if (step.noTurnStart !== true) {
      runStart = { at: clock, known: true };
      gate.note(WORKER, { type: 'turnStarted' });
    }
    for (const event of step.wrote ?? []) {
      gate.note(WORKER, event);
    }
    factsAnswer = step.facts;
    checkedNow = step.checked?.[1] ?? null;
    const reply = gate.handler(
      { id: WORKER, info: {} as SessionInfo },
      { mode: row.mode ?? 'stop' },
    );
    if (step.duringRead === 'forget') {
      gate.forget(WORKER);
    }
    if (step.duringRead === 'turnFinished') {
      gate.note(WORKER, { type: 'turnFinished' });
    }
    if (
      step.facts === 'never' ||
      step.openWork === 'never' ||
      row.mailNever === true
    ) {
      // The read that settles does first, so only the one that never settles runs out its deadline.
      await flush();
      fireAll();
    }
    replies.push(await reply);
  }

  const stops = row.steps.filter(
    (step): step is Stop => typeof step === 'object' && 'at' in step,
  );
  expect({
    replies,
    outcome: gate.outcomeOf(WORKER),
    logs,
  }).toEqual({
    replies: stops.map(({ blocked }) => blockOf(blocked)),
    outcome: row.outcome ?? null,
    logs: row.logs ?? [],
  });
  if (row.factsCalls !== undefined) {
    expect(factsCalls).toBe(row.factsCalls);
  }
}

describe('createStopGate', () => {
  const slowRead = Promise.withResolvers<SessionFacts>();

  // Breaks if a written file, a moved HEAD or content goes unseen, the window's start read sets no baseline or
  // overwrites one, a first-seen root counts as changed, a report from before the window, a subagent or with no plan
  // tick, form or running work exempts nothing, a check line skips a state, a never-ran line drops its first path or
  // misplaces `and more`, a blocker or question stops exempting checks, the nudge count misses its cap or its reset at
  // a pass or a forget, the outcome is not kept, not cleared by the event that carried it or cleared by an earlier one,
  // lines leave root order, an unknown root adds lines, a failed read or one across a forget blocks or records
  // anything, a later window reads its roots again at its start, a turn that finished with its window open leaves
  // the window open, its baselines unread or its block standing as not let through, a report sent since the part
  // started stops counting when no turn start was heard, a worker linked again keeps its nudges or baselines, or a
  // baselines read that lands after a newer one records.
  it.each<GateRow>([
    {
      given:
        'a first turn that changed a file only through Bash and sent nothing',
      steps: [
        {
          at: at(1),
          startFacts: APP_ONLY,
          facts: facts([rootFacts(APP, { contentId: 'c2' })]),
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given:
        'a Bash change in a later turn, or between a stop that went through and that turn, and nothing sent',
      steps: [
        {
          at: at(1),
          facts: APP_ONLY,
          mail: [sent('result', at(1))],
          blocked: null,
        },
        {
          at: at(2),
          facts: facts([rootFacts(APP, { contentId: 'c2' })]),
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given: 'a turn that only committed and sent nothing',
      steps: [
        {
          at: at(1),
          facts: APP_ONLY,
          mail: [sent('result', at(1))],
          blocked: null,
        },
        {
          at: at(2),
          facts: facts([rootFacts(APP, { head: 'h2' })]),
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given:
        'a turn that removed a linked worktree, read from its main clone with no content, and sent nothing',
      steps: [
        {
          at: at(1),
          startFacts: APP_ONLY,
          facts: facts([rootFacts(APP, { contentId: null })]),
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given: 'a turn that wrote a file and sent nothing, at three stops',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
        {
          at: at(2),
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_2],
        },
        { at: at(3), facts: APP_ONLY, blocked: null },
      ],
      outcome: {
        nudges: 2,
        letThrough: true,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given: 'a turn that wrote a file, sent a result and passed its tests',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: facts([rootFacts(APP)], [check('tests', 'passed')]),
          mail: [sent('result', at(1))],
          blocked: null,
        },
      ],
    },
    {
      given: 'failed tests and a blocker sent',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: facts([rootFacts(APP)], [check('tests', 'failed')]),
          mail: [sent('blocker', at(1))],
          blocked: null,
        },
      ],
    },
    {
      given: 'failed tests and a question sent',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: facts([rootFacts(APP)], [check('tests', 'failed')]),
          mail: [sent('question', at(1))],
          blocked: null,
        },
      ],
    },
    {
      given: 'failed tests and a result sent',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: facts([rootFacts(APP)], [check('tests', 'failed')]),
          mail: [sent('result', at(1))],
          blocked: [TESTS_FAILED_APP, BLOCKED_1],
        },
      ],
      outcome: { nudges: 1, letThrough: false, missing: [TESTS_FAILED_APP] },
    },
    {
      given: 'stale tests and a result sent',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: facts([rootFacts(APP)], [check('tests', 'stale')]),
          mail: [sent('result', at(1))],
          blocked: [TESTS_STALE_APP, BLOCKED_1],
        },
      ],
      outcome: { nudges: 1, letThrough: false, missing: [TESTS_STALE_APP] },
    },
    ...[
      {
        how: 'piped',
        run: uncountedTests('npm test 2>&1 | tail -3', 'exitHidden'),
        line: TESTS_PIPED_APP,
      },
      {
        how: 'filtered',
        run: uncountedTests('npm test -- a.test.ts', 'filtered'),
        line: TESTS_FILTERED_APP,
      },
      {
        how: 'backgrounded',
        run: uncountedTests('npm test', 'backgrounded'),
        line: TESTS_BACKGROUNDED_APP,
      },
      {
        how: 'piped under pipefail on a failing line',
        run: uncountedTests('set -o pipefail; npm test | tail', 'pipeFailed'),
        line: TESTS_PIPE_FAILED_APP,
      },
    ].map(({ how, run, line }) => ({
      given: `tests whose last run was ${how}, and a result sent`,
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: facts(
            [rootFacts(APP)],
            [check('tests', 'none', APP, ['src/a.ts'], run)],
          ),
          mail: [sent('result', at(1))],
          blocked: [line, BLOCKED_1],
        },
      ],
      outcome: { nudges: 1, letThrough: false, missing: [line] },
    })),
    {
      given: 'stale tests whose later run was piped, and a result sent',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: facts(
            [rootFacts(APP)],
            [
              check(
                'tests',
                'stale',
                APP,
                [],
                uncountedTests('npm test 2>&1 | tail -3', 'exitHidden'),
              ),
            ],
          ),
          mail: [sent('result', at(1))],
          blocked: [TESTS_PIPED_APP, BLOCKED_1],
        },
      ],
      outcome: { nudges: 1, letThrough: false, missing: [TESTS_PIPED_APP] },
    },
    {
      given: 'a live run that never ran after page changes, and a result sent',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/page/a.ts`)],
          facts: facts(
            [rootFacts(APP)],
            [check('live', 'none', APP, ['src/page/a.ts', 'src/page/b.ts'])],
          ),
          mail: [sent('result', at(1))],
          blocked: [LIVE_NEVER_RAN_APP, BLOCKED_1],
        },
      ],
      outcome: { nudges: 1, letThrough: false, missing: [LIVE_NEVER_RAN_APP] },
    },
    {
      given:
        'a live run that never ran after one page change, and a result sent',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/page/a.ts`)],
          facts: facts(
            [rootFacts(APP)],
            [check('live', 'none', APP, ['src/page/a.ts'])],
          ),
          mail: [sent('result', at(1))],
          blocked: [LIVE_NEVER_RAN_APP_ONE_PATH, BLOCKED_1],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [LIVE_NEVER_RAN_APP_ONE_PATH],
      },
    },
    {
      given: "a manager's own stop or a row with no manager",
      worker: false,
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: null,
        },
      ],
      factsCalls: 0,
    },
    {
      given: 'a request whose mode is not stop',
      mode: 'other',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: null,
        },
      ],
      // The window's start read alone.
      factsCalls: 1,
    },
    {
      given: 'a mailbox read that rejects',
      mailRejects: true,
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: null,
        },
      ],
      logs: ['stop gate: mail of Worker not read: mailbox stopped'],
    },
    {
      given: 'a first stop that only ran a passing check in a new root',
      steps: [
        {
          at: at(1),
          facts: facts([rootFacts(LIB)], [check('tests', 'passed', LIB)]),
          mail: [sent('result', at(1))],
          blocked: null,
        },
      ],
    },
    {
      given: 'failed tests in a root let through two turns ago, then no write',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: facts([rootFacts(APP)], [check('tests', 'failed')]),
          blocked: [
            SILENT_STOP_LINE,
            UNREPORTED_APP,
            TESTS_FAILED_APP,
            BLOCKED_1,
          ],
        },
        {
          at: at(2),
          facts: facts([rootFacts(APP)], [check('tests', 'failed')]),
          blocked: [
            SILENT_STOP_LINE,
            UNREPORTED_APP,
            TESTS_FAILED_APP,
            BLOCKED_2,
          ],
        },
        {
          at: at(3),
          facts: facts([rootFacts(APP)], [check('tests', 'failed')]),
          blocked: null,
        },
        {
          at: at(4),
          facts: facts([rootFacts(APP)], [check('tests', 'failed')]),
          mail: [sent('result', at(4))],
          blocked: null,
        },
      ],
      outcome: {
        nudges: 2,
        letThrough: true,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP, TESTS_FAILED_APP],
      },
    },
    {
      given: 'one nudge, a stop with nothing missing, then a new problem',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
        {
          at: at(2),
          facts: APP_ONLY,
          mail: [sent('result', at(2))],
          blocked: null,
        },
        {
          at: at(3),
          wrote: [wrote(`${APP}/src/b.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given: 'writes in two roots, one by a subagent, and nothing sent',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`), wrote(`${LIB}/b.ts`, 'sub-1')],
          facts: facts([rootFacts(LIB), rootFacts(APP)]),
          blocked: [
            SILENT_STOP_LINE,
            UNREPORTED_LIB,
            UNREPORTED_APP,
            BLOCKED_1,
          ],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_LIB, UNREPORTED_APP],
      },
    },
    {
      given: "a write and only a subagent's message to the manager",
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          mail: [sent('result', at(1), 'sub-1')],
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given: 'a write while the worker owns an open form',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          ownsForm: true,
          blocked: null,
        },
      ],
    },
    {
      given: 'a write whose turn end holds the plan for its manager',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          heldFor: MANAGER,
          blocked: null,
        },
      ],
    },
    {
      given: 'a write whose turn end holds the plan for another reviewer',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          heldFor: 'row-other',
          blocked: [UNREPORTED_APP, BLOCKED_1],
        },
      ],
      outcome: { nudges: 1, letThrough: false, missing: [UNREPORTED_APP] },
    },
    {
      given: 'a write while its own subagent still runs',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          background: 1,
          blocked: null,
        },
      ],
    },
    {
      given: 'a write and no plan box ticked',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          checked: [3, 3],
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given: 'a write in a root whose facts are unknown',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: facts([rootFacts(APP, { unknown: 'git missing' })]),
          mail: [sent('result', at(1))],
          blocked: null,
        },
      ],
    },
    {
      given: 'a block, then its event sent',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
        OUTCOME_READ,
        EVENT_SENT,
      ],
    },
    {
      given: 'a block read for an event, a second block, then that event sent',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
        OUTCOME_READ,
        {
          at: at(2),
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_2],
        },
        EVENT_SENT,
      ],
      outcome: {
        nudges: 2,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given: 'a block, then the turn finished',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
        TURN_FINISHED,
      ],
      outcome: {
        nudges: 1,
        letThrough: true,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given:
        "a block, then the turn finished, then the next turn's stop with the same problem",
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
        TURN_FINISHED,
        {
          at: at(2),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given:
        "a Bash change blocked, then the turn finished, then the next turn's stop with no new change",
      steps: [
        {
          at: at(1),
          startFacts: APP_ONLY,
          facts: facts([rootFacts(APP, { contentId: 'c2' })]),
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
        TURN_FINISHED,
        {
          at: at(2),
          facts: facts([rootFacts(APP, { contentId: 'c2' })]),
          mail: [sent('result', at(2))],
          blocked: null,
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: true,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given: 'a block, a stop with nothing missing, then the turn finished',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
        {
          at: at(2),
          facts: APP_ONLY,
          mail: [sent('result', at(2))],
          blocked: null,
        },
        TURN_FINISHED,
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given: 'a forget while a stop reads its facts',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          duringRead: 'forget',
          blocked: null,
        },
      ],
    },
    {
      given: 'a turn that finished while a stop reads its facts',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          duringRead: 'turnFinished',
          blocked: null,
        },
      ],
    },
    {
      given:
        "a stop blocked with no turn start heard, then the turn finished, then the next turn's stop",
      steps: [
        {
          at: at(1),
          noTurnStart: true,
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
        TURN_FINISHED,
        {
          at: at(2),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given:
        'a stop with no turn start heard and a result since the part started',
      steps: [
        {
          at: at(1),
          noTurnStart: true,
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          mail: [sent('result', at(1))],
          blocked: null,
        },
      ],
    },
    {
      given: 'two turns whose stops went through, each turn finished',
      steps: [
        {
          at: at(1),
          facts: APP_ONLY,
          mail: [sent('result', at(1))],
          blocked: null,
        },
        TURN_FINISHED,
        {
          at: at(2),
          facts: APP_ONLY,
          mail: [sent('result', at(2))],
          blocked: null,
        },
        TURN_FINISHED,
      ],
      // The first window's start read and one read per stop; a turn the gate let through reads nothing at its end.
      factsCalls: 3,
    },
    {
      given: 'a block, the worker unlinked as the turn finishes, then linked',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
        UNLINK,
        TURN_FINISHED,
        LINK,
        {
          at: at(2),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given: 'a commit in a turn while unlinked, then linked',
      steps: [
        {
          at: at(1),
          facts: APP_ONLY,
          mail: [sent('result', at(1))],
          blocked: null,
        },
        UNLINK,
        {
          interrupted: Promise.resolve(facts([rootFacts(APP, { head: 'h2' })])),
        },
        LINK,
        {
          at: at(2),
          startFacts: facts([rootFacts(APP, { head: 'h2' })]),
          facts: facts([rootFacts(APP, { head: 'h2' })]),
          blocked: [SILENT_STOP_LINE, BLOCKED_1],
        },
      ],
      outcome: { nudges: 1, letThrough: false, missing: [SILENT_STOP_LINE] },
    },
    {
      given: 'a baselines read that lands after a newer one',
      steps: [
        {
          at: at(1),
          facts: APP_ONLY,
          mail: [sent('result', at(1))],
          blocked: null,
        },
        { interrupted: slowRead.promise },
        {
          interrupted: Promise.resolve(facts([rootFacts(APP, { head: 'h2' })])),
        },
        () => slowRead.resolve(APP_ONLY),
        {
          at: at(2),
          facts: facts([rootFacts(APP, { head: 'h2' })]),
          blocked: [SILENT_STOP_LINE, BLOCKED_1],
        },
      ],
      outcome: { nudges: 1, letThrough: false, missing: [SILENT_STOP_LINE] },
    },
    {
      given: 'a block, a forget, then the same problem',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
        FORGET,
        {
          at: at(2),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
  ])('$given', expectGateRun);

  // Breaks if a stop with no terminal action goes through unnudged, a terminal action or the worker's own running work
  // still draws the silent line, a progress mail or a ticked plan box counts as a terminal action, the silent line
  // leaves its place before the work's lines, a facts read that misses drops the silent line, or a mail read that misses
  // adds it.
  it.each<GateRow>([
    {
      given: 'no change, nothing sent, nothing open, at three stops',
      steps: [
        { at: at(1), facts: APP_ONLY, blocked: [SILENT_STOP_LINE, BLOCKED_1] },
        { at: at(2), facts: APP_ONLY, blocked: [SILENT_STOP_LINE, BLOCKED_2] },
        { at: at(3), facts: APP_ONLY, blocked: null },
      ],
      outcome: { nudges: 2, letThrough: true, missing: [SILENT_STOP_LINE] },
    },
    {
      given: 'a result sent',
      steps: [
        {
          at: at(1),
          facts: APP_ONLY,
          mail: [sent('result', at(1))],
          blocked: null,
        },
      ],
    },
    {
      given: 'an open form',
      steps: [{ at: at(1), facts: APP_ONLY, ownsForm: true, blocked: null }],
    },
    {
      given: 'a turn end that holds the plan for a reviewer',
      steps: [
        { at: at(1), facts: APP_ONLY, heldFor: 'row-other', blocked: null },
      ],
    },
    {
      given: 'two background tasks running',
      steps: [{ at: at(1), facts: APP_ONLY, background: 2, blocked: null }],
    },
    {
      given: 'a changed clone and nothing sent',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          blocked: [SILENT_STOP_LINE, UNREPORTED_APP, BLOCKED_1],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [SILENT_STOP_LINE, UNREPORTED_APP],
      },
    },
    {
      given: 'only a progress mail sent',
      steps: [
        {
          at: at(1),
          facts: APP_ONLY,
          mail: [sent('progress', at(1))],
          blocked: [SILENT_STOP_LINE, BLOCKED_1],
        },
      ],
      outcome: { nudges: 1, letThrough: false, missing: [SILENT_STOP_LINE] },
    },
    {
      given: 'an answer sent with no open work',
      steps: [
        {
          at: at(1),
          facts: APP_ONLY,
          mail: [sent('answer', at(1))],
          blocked: null,
        },
      ],
    },
    {
      given: 'an answer sent with open work',
      steps: [
        {
          at: at(1),
          facts: APP_ONLY,
          mail: [sent('answer', at(1))],
          openWork: true,
          blocked: [ANSWERED_WITH_OPEN_WORK_LINE, BLOCKED_1],
        },
      ],
      outcome: {
        nudges: 1,
        letThrough: false,
        missing: [ANSWERED_WITH_OPEN_WORK_LINE],
      },
    },
    {
      given: 'a result sent with open work',
      steps: [
        {
          at: at(1),
          facts: APP_ONLY,
          mail: [sent('result', at(1))],
          openWork: true,
          blocked: null,
        },
      ],
    },
    {
      given: 'an answer sent and an open-work read that never settles',
      steps: [
        {
          at: at(1),
          facts: APP_ONLY,
          mail: [sent('answer', at(1))],
          openWork: 'never',
          blocked: null,
        },
      ],
      logs: ['stop gate: open work of Worker not read: timed out'],
    },
    {
      given: 'a facts read that never settles and nothing sent',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: 'never',
          blocked: [SILENT_STOP_LINE, BLOCKED_1],
        },
      ],
      outcome: { nudges: 1, letThrough: false, missing: [SILENT_STOP_LINE] },
      logs: ['stop gate: facts of Worker timed out'],
    },
    {
      given: 'a mail read that never settles',
      mailNever: true,
      steps: [{ at: at(1), facts: APP_ONLY, blocked: null }],
      logs: ['stop gate: mail of Worker not read: timed out'],
    },
    {
      given: 'a ticked plan box, no change line and nothing sent',
      steps: [
        {
          at: at(1),
          wrote: [wrote(`${APP}/src/a.ts`)],
          facts: APP_ONLY,
          checked: [3, 4],
          blocked: [SILENT_STOP_LINE, BLOCKED_1],
        },
      ],
      outcome: { nudges: 1, letThrough: false, missing: [SILENT_STOP_LINE] },
    },
  ])('handler_NudgesASilentStop: $given', expectGateRun);
});

describe('terminalActionOf', () => {
  const result = sent('result', at(2)).message;
  const question = sent('question', at(1)).message;
  const blocker = sent('blocker', at(1)).message;
  const answer = sent('answer', at(3)).message;

  // Breaks if an older terminal mail wins over a newer one, a progress or note counts, or a form or hold outranks a
  // message the worker sent.
  it.each<{
    given: string;
    sent: MailMessage[];
    ownsOpenForm?: boolean;
    planHeld?: boolean;
    hasOpenWork?: boolean;
    terminal: TerminalAction | null;
  }>([
    {
      given: 'a question, then a result',
      sent: [question, result],
      terminal: { on: 'result', message: result.id },
    },
    {
      given: 'a blocker only',
      sent: [blocker],
      terminal: { on: 'blocker', message: blocker.id },
    },
    {
      given: 'no mail and an open form',
      sent: [],
      ownsOpenForm: true,
      terminal: { on: 'open-form' },
    },
    {
      given: 'no mail, no form and a plan held',
      sent: [],
      planHeld: true,
      terminal: { on: 'plan-hold' },
    },
    {
      given: 'an answer and no open work',
      sent: [answer],
      terminal: { on: 'answer', message: answer.id },
    },
    {
      given: 'an answer and open work',
      sent: [answer],
      hasOpenWork: true,
      terminal: null,
    },
    {
      given: 'a blocker, then an answer, and open work',
      sent: [blocker, answer],
      hasOpenWork: true,
      terminal: { on: 'blocker', message: blocker.id },
    },
    {
      given: 'an answer, open work and an open form',
      sent: [answer],
      hasOpenWork: true,
      ownsOpenForm: true,
      terminal: { on: 'open-form' },
    },
    {
      given: 'only a progress and a note',
      sent: [sent('progress', at(1)).message, sent('note', at(2)).message],
      terminal: null,
    },
    {
      given: 'an open form and a question',
      sent: [question],
      ownsOpenForm: true,
      terminal: { on: 'question', message: question.id },
    },
    {
      given: 'an open form and a result',
      sent: [result],
      ownsOpenForm: true,
      planHeld: true,
      terminal: { on: 'result', message: result.id },
    },
  ])('terminalActionOf_FirstThatHolds: $given', (row) => {
    expect(
      terminalActionOf({
        sent: row.sent,
        ownsOpenForm: row.ownsOpenForm ?? false,
        planHeld: row.planHeld ?? false,
        hasOpenWork: row.hasOpenWork ?? false,
      }),
    ).toEqual(row.terminal);
  });
});

describe('sentToManager', () => {
  // Breaks if the run's start is not inclusive, mail from before it counts, or a start unknown after a restart drops
  // a result sent since the manager's last message.
  it.each<{
    given: string;
    sentAt: number;
    startedAt: number;
    known?: boolean;
    askedAt?: number;
    counts: boolean;
  }>([
    {
      given: 'a result at the start',
      sentAt: at(2),
      startedAt: at(2),
      counts: true,
    },
    {
      given: 'a result 1 ms before the start',
      sentAt: at(2) - 1,
      startedAt: at(2),
      counts: false,
    },
    {
      given: 'an unknown start and a result after the last ask',
      sentAt: at(1),
      startedAt: at(2),
      known: false,
      askedAt: at(0),
      counts: true,
    },
    {
      given: 'an unknown start and a result before the last ask',
      sentAt: at(1),
      startedAt: at(2),
      known: false,
      askedAt: at(1) + 1,
      counts: false,
    },
    {
      given: 'an unknown start and no ask',
      sentAt: at(2) - 1,
      startedAt: at(2),
      known: false,
      counts: false,
    },
    {
      given: 'a known start and a result after the last ask',
      sentAt: at(1),
      startedAt: at(2),
      askedAt: at(0),
      counts: false,
    },
  ])('sentToManager_CountsFromTheRunsStart: $given', (row) => {
    const mail = sent('result', row.sentAt);
    const asks = row.askedAt === undefined ? [] : [askedBy(row.askedAt)];

    const counted = sentToManager([...asks, mail], WORKER, MANAGER, {
      at: row.startedAt,
      known: row.known ?? true,
    });

    expect(counted).toEqual(row.counts ? [mail.message] : []);
  });
});
