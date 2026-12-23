import type { AgentEvent } from '../../../contracts/agent';
import type { Timers } from '../../../contracts/ambient';
import type { Git } from '../../../contracts/git';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import { clockTime, rootLabel } from '../../../shared/clock-text';
import { errorText } from '../../../shared/error-text';
import { TIMED_OUT, withinDeadline } from '../../../shared/within-deadline';
import type {
  CheckState,
  ChecksMainExports,
  RootFacts,
  SessionFacts,
  UncountedReason,
} from '../../checks/contract';
import type {
  GateOutcome,
  MailKind,
  MailMessage,
  RowMail,
  TerminalAction,
} from '../../mailbox/contract';
import { type HookHandler, modeOf } from '../../sessions/contract';
import type { RunStart } from './run-starts';

export const STOP_GATE_HOOK = 'managers.stopGate';

// The stops in a row the gate blocks before it lets the next one through.
const MAX_NUDGES = 2;

// The hook script gives up 3 s after it starts; this leaves the relay hop its second.
const FACTS_DEADLINE_MS = 2_000;

// The mail read runs beside the facts read, under the same hook budget.
export const MAIL_DEADLINE_MS = 2_000;

export const SILENT_STOP_LINE =
  'You ended your turn with no result, blocker, question, open form or plan hold. Send your manager a result, blocker or question, or ask the user in a form.';

export const ANSWERED_WITH_OPEN_WORK_LINE =
  'You answered your manager, but your task list still has open items. Go on with them, mark the finished ones done, or send your manager a result, blocker or question.';

// The mail that asks the manager for help, which lets a worker stop with a check not passing.
const HELP_KINDS: ReadonlySet<MailKind> = new Set<MailKind>([
  'blocker',
  'question',
]);

type TerminalMailKind = Extract<TerminalAction, { message: number }>['on'];

const TERMINAL_MAIL_KINDS: readonly MailKind[] = [
  'result',
  'blocker',
  'question',
  'answer',
] satisfies readonly TerminalMailKind[];

const NO_BLOCK = { remind: false };

export interface StopGateDeps {
  // The worker's manager in the real state; undefined for a row that is no worker.
  managerOf(rowId: string): string | undefined;
  factsOf: ChecksMainExports['factsOf'];
  messagesOf(rowId: string, until: number): Promise<readonly RowMail[]>;
  ownsOpenForm(rowId: string): boolean;
  // The reviewer the row's flow is held for once its turn ends now; null when it would not be held.
  reviewerAtTurnEnd(rowId: string): string | null;
  hasOpenWork(rowId: string): Promise<boolean>;
  // The row's own subagents and background tasks still running.
  background(rowId: string): number;
  // The plan boxes the row's flow has ticked; null with no plan read.
  checked(rowId: string): number | null;
  // When the row's run began (`RunStarts`).
  runStartOf(rowId: string): RunStart;
  git: Pick<Git, 'topLevel'>;
  paths: Pick<Paths, 'isAbsolute' | 'parent'>;
  title(rowId: string): string;
  now(): number;
  timers: Timers;
  log: PluginLog;
}

// What the gate hears of a session: a turn that started, a live agent event, and the turn's end.
export type StopGateEvent =
  | { type: 'turnStarted' }
  | { type: 'agentEvent'; event: AgentEvent }
  | { type: 'turnFinished' };

export interface StopGate {
  note(sessionId: string, event: StopGateEvent): void;
  handler: HookHandler;
  // The last outcome of a stop the gate blocked or let through, until an event carrying it is sent.
  outcomeOf(workerId: string): GateOutcome | null;
  // Clears the kept outcome when it is still `delivered`, the one the sent event carried.
  eventSent(workerId: string, delivered: GateOutcome | null): void;
  forget(sessionId: string): void;
}

// A root's HEAD and content at the worker's last stop that went through, or when the gate first saw it at the worker's
// first window's start or at a stop.
interface Baseline {
  head: string | null;
  contentId: string | null;
}

// One worker's work since its last stop that went through.
interface WorkWindow {
  // The window's first turn start was heard.
  isStarted: boolean;
  checkedAtStart: number | null;
  // The baselines read the window's stops wait on, taken at its first turn start; null when none was running.
  baselinesRead: Promise<void> | null;
  // The clone of each folder an agent wrote a file in, by that folder.
  writtenRoots: Map<string, Promise<string | null>>;
  // The stops blocked in the window.
  nudges: number;
}

// What one stop's work read found: the worker's facts and the roots its agents wrote in.
interface WorkRead {
  facts: SessionFacts;
  writtenRoots: ReadonlySet<string>;
}

// What one stop read: its work, null when that read timed out or failed, and its main agent's mail to the manager.
interface StopRead {
  work: WorkRead | null;
  sent: readonly MailMessage[];
  hasOpenWork: boolean;
}

// A read within its deadline: its value, or whether it timed out and why it missed.
type ReadWithin<T> =
  | { ok: true; value: T }
  | { ok: false; timedOut: boolean; reason: string };

async function readWithin<T>(
  work: Promise<T>,
  timers: Timers,
  ms: number,
): Promise<ReadWithin<T>> {
  try {
    const value = await withinDeadline(work, timers, ms);
    return value === TIMED_OUT
      ? { ok: false, timedOut: true, reason: 'timed out' }
      : { ok: true, value };
  } catch (error) {
    return { ok: false, timedOut: false, reason: errorText(error) };
  }
}

// The stop-gate Stop hook of a real manager's worker: blocks a silent, unreported or unchecked stop up to `MAX_NUDGES`.
export function createStopGate(deps: StopGateDeps): StopGate {
  const windows = new Map<string, WorkWindow>();
  const baselines = new Map<string, Map<string, Baseline>>();
  const outcomes = new Map<string, GateOutcome>();
  // The baselines read a stop that went through without the gate started, until the worker's next window takes it.
  const closingReads = new Map<string, Promise<void>>();
  // The baselines read last started for each worker, the only one that records.
  const latestReads = new Map<string, symbol>();

  const windowOf = (workerId: string): WorkWindow => {
    let window = windows.get(workerId);
    if (window === undefined) {
      window = {
        isStarted: false,
        checkedAtStart: null,
        baselinesRead: null,
        writtenRoots: new Map(),
        nudges: 0,
      };
      windows.set(workerId, window);
    }
    return window;
  };

  const baselinesOf = (workerId: string): Map<string, Baseline> => {
    let known = baselines.get(workerId);
    if (known === undefined) {
      known = new Map();
      baselines.set(workerId, known);
    }
    return known;
  };

  const rootOf = (folder: string): Promise<string | null> =>
    deps.git.topLevel(folder).catch((error: unknown) => {
      deps.log(`stop gate: clone of ${folder} not read: ${errorText(error)}`);
      return null;
    });

  // Reads the worker's roots and records their baselines, every one when `replace` or else those with none, while
  // `isCurrent()` and no later such read has started.
  const readBaselines = (
    workerId: string,
    replace: boolean,
    isCurrent: () => boolean,
  ): Promise<void> => {
    const read = Symbol();
    latestReads.set(workerId, read);
    return deps.factsOf(workerId, new Map()).then(
      (facts) => {
        if (latestReads.get(workerId) === read && isCurrent()) {
          recordBaselines(baselinesOf(workerId), facts, replace);
        }
      },
      (error: unknown) => {
        deps.log(
          `stop gate: baselines of ${deps.title(workerId)} not read: ${errorText(error)}`,
        );
      },
    );
  };

  // Reads the worker's facts and the roots it wrote in, after the baselines.
  const readWork = async (
    workerId: string,
    window: WorkWindow,
  ): Promise<WorkRead> => {
    await window.baselinesRead;
    const since = new Map<string, string>();
    for (const [root, { head }] of baselinesOf(workerId)) {
      if (head !== null) {
        since.set(root, head);
      }
    }
    const [facts, roots] = await Promise.all([
      deps.factsOf(workerId, since),
      Promise.all(window.writtenRoots.values()),
    ]);
    const writtenRoots = new Set(
      roots.filter((root): root is string => root !== null),
    );
    return { facts, writtenRoots };
  };

  // Records the worker's baselines as a fresh read finds them; the worker's next window waits on that read.
  const rereadBaselines = (workerId: string): void => {
    const known = baselinesOf(workerId);
    closingReads.set(
      workerId,
      readBaselines(workerId, true, () => baselines.get(workerId) === known),
    );
  };

  // The stop went through: the next window is judged against the roots as they are now.
  const closeWindow = (workerId: string, facts: SessionFacts | null): void => {
    windows.delete(workerId);
    if (facts === null) {
      rereadBaselines(workerId);
    } else {
      recordBaselines(baselinesOf(workerId), facts, true);
    }
  };

  // The worker's turn finished with its window open, so its stop went through without the gate letting it: the window
  // closes on the roots as a fresh read finds them, and a block still standing becomes a let-through.
  const closeUnjudged = (workerId: string): void => {
    const window = windows.get(workerId);
    if (window === undefined) {
      return;
    }
    windows.delete(workerId);
    const blocked = outcomes.get(workerId);
    if (window.nudges > 0 && blocked !== undefined) {
      outcomes.set(workerId, { ...blocked, letThrough: true });
    }
    rereadBaselines(workerId);
  };

  // A window's first turn start: its stops wait on a closing read not yet taken, else on the worker's first read of
  // its roots when it has no baselines yet.
  const startWindow = (workerId: string, window: WorkWindow): void => {
    window.isStarted = true;
    window.checkedAtStart = deps.checked(workerId);
    const closingRead = closingReads.get(workerId);
    closingReads.delete(workerId);
    if (closingRead !== undefined) {
      window.baselinesRead = closingRead;
    } else if (!baselines.has(workerId)) {
      window.baselinesRead = readBaselines(
        workerId,
        false,
        () => windows.get(workerId) === window,
      );
    }
  };

  // The block's lines: the silent line, then the work's lines when its read came back.
  const missingOf = (
    workerId: string,
    window: WorkWindow,
    read: StopRead,
  ): string[] => {
    const ownsForm = deps.ownsOpenForm(workerId);
    const reviewer = deps.reviewerAtTurnEnd(workerId);
    const runsOwnWork = deps.background(workerId) > 0;
    const terminal = terminalActionOf({
      sent: read.sent,
      ownsOpenForm: ownsForm,
      planHeld: reviewer !== null,
      hasOpenWork: read.hasOpenWork,
    });
    const silentLine = hasAnswer(read.sent)
      ? ANSWERED_WITH_OPEN_WORK_LINE
      : SILENT_STOP_LINE;
    const silentLines = terminal === null && !runsOwnWork ? [silentLine] : [];
    if (read.work === null) {
      return silentLines;
    }
    const known = baselinesOf(workerId);
    const checkedNow = deps.checked(workerId);
    const tickedPlanBox =
      window.checkedAtStart !== null &&
      checkedNow !== null &&
      checkedNow > window.checkedAtStart;
    const heldForItsManager = reviewer === deps.managerOf(workerId);
    const accountedFor =
      read.sent.length > 0 ||
      ownsForm ||
      heldForItsManager ||
      runsOwnWork ||
      tickedPlanBox;
    const askedForHelp = read.sent.some(({ kind }) => HELP_KINDS.has(kind));
    const { facts, writtenRoots } = read.work;
    const workLines = missingLines(
      facts,
      changedRootsOf(facts, known, writtenRoots),
      accountedFor,
      askedForHelp,
    );
    return [...silentLines, ...workLines];
  };

  const judge = (
    workerId: string,
    window: WorkWindow,
    read: StopRead,
  ): Record<string, unknown> => {
    const missing = missingOf(workerId, window, read);
    const facts = read.work?.facts ?? null;
    if (facts !== null) {
      recordBaselines(baselinesOf(workerId), facts, false);
    }
    if (missing.length === 0) {
      closeWindow(workerId, facts);
      return NO_BLOCK;
    }
    if (window.nudges < MAX_NUDGES) {
      window.nudges += 1;
      outcomes.set(workerId, {
        nudges: window.nudges,
        letThrough: false,
        missing,
      });
      const blocked = `Stop blocked ${window.nudges} of ${MAX_NUDGES} by the worker stop gate.`;
      return { remind: true, text: [...missing, blocked].join('\n') };
    }
    outcomes.set(workerId, { nudges: MAX_NUDGES, letThrough: true, missing });
    closeWindow(workerId, facts);
    return NO_BLOCK;
  };

  const forget = (sessionId: string): void => {
    windows.delete(sessionId);
    baselines.delete(sessionId);
    outcomes.delete(sessionId);
    closingReads.delete(sessionId);
    latestReads.delete(sessionId);
  };

  return {
    note(sessionId, event) {
      // A row with no manager keeps nothing, so one linked again starts fresh.
      if (deps.managerOf(sessionId) === undefined) {
        forget(sessionId);
        return;
      }
      if (event.type === 'turnStarted') {
        const window = windowOf(sessionId);
        if (!window.isStarted) {
          startWindow(sessionId, window);
        }
        return;
      }
      if (event.type === 'turnFinished') {
        closeUnjudged(sessionId);
        return;
      }
      if (event.type !== 'agentEvent' || event.event.type !== 'fileWritten') {
        return;
      }
      const { path } = event.event;
      if (deps.paths.isAbsolute(path)) {
        const { writtenRoots } = windowOf(sessionId);
        const folder = deps.paths.parent(path);
        if (!writtenRoots.has(folder)) {
          writtenRoots.set(folder, rootOf(folder));
        }
      }
    },
    handler: async (session, request) => {
      const managerId = deps.managerOf(session.id);
      if (modeOf(request) !== 'stop' || managerId === undefined) {
        return NO_BLOCK;
      }
      const window = windowOf(session.id);
      const title = deps.title(session.id);
      const sentRead = deps
        .messagesOf(managerId, deps.now())
        .then((mail) =>
          sentToManager(
            mail,
            session.id,
            managerId,
            deps.runStartOf(session.id),
          ),
        );
      const [work, mail, openWork] = await Promise.all([
        readWithin(
          readWork(session.id, window),
          deps.timers,
          FACTS_DEADLINE_MS,
        ),
        readWithin(sentRead, deps.timers, MAIL_DEADLINE_MS),
        readWithin(
          sentRead.then(
            (sent) => hasAnswer(sent) && deps.hasOpenWork(session.id),
          ),
          deps.timers,
          MAIL_DEADLINE_MS,
        ),
      ]);
      if (!work.ok) {
        deps.log(
          work.timedOut
            ? `stop gate: facts of ${title} timed out`
            : `stop gate: ${title} not judged: ${work.reason}`,
        );
      }
      // Without the mail no line can tell what the worker reported.
      if (!mail.ok) {
        deps.log(`stop gate: mail of ${title} not read: ${mail.reason}`);
        return NO_BLOCK;
      }
      if (!openWork.ok) {
        deps.log(
          `stop gate: open work of ${title} not read: ${openWork.reason}`,
        );
      }
      // A forget or a finished turn during the read closed the window.
      if (windows.get(session.id) !== window) {
        return NO_BLOCK;
      }
      return judge(session.id, window, {
        work: work.ok ? work.value : null,
        sent: mail.value,
        hasOpenWork: openWork.ok && openWork.value,
      });
    },
    outcomeOf: (workerId) => outcomes.get(workerId) ?? null,
    eventSent: (workerId, delivered) => {
      if (outcomes.get(workerId) === delivered) {
        outcomes.delete(workerId);
      }
    },
    forget,
  };
}

// The messages the worker's main agent sent the manager in its run: at or after the run's start, or, with the start
// unknown, at or after the manager's last message to the worker when `mail` holds one.
export function sentToManager(
  mail: readonly RowMail[],
  workerId: string,
  managerId: string,
  runStart: RunStart,
): MailMessage[] {
  const messages = mail.map(({ message }) => message);
  const lastAsk = runStart.known
    ? undefined
    : messages.findLast(
        (message) =>
          'agent' in message.from &&
          message.from.agent.rowId === managerId &&
          message.to.includes(workerId),
      );
  const since = lastAsk?.at ?? runStart.at;
  return messages.filter(
    (message) =>
      'agent' in message.from &&
      message.from.agent.rowId === workerId &&
      message.from.agent.agentId === null &&
      message.to.includes(managerId) &&
      message.at >= since,
  );
}

function isTerminalMailKind(kind: MailKind): kind is TerminalMailKind {
  return TERMINAL_MAIL_KINDS.includes(kind);
}

export function hasAnswer(sent: readonly MailMessage[]): boolean {
  return sent.some(({ kind }) => kind === 'answer');
}

// What ended the run, the first that holds: the newest result, blocker, question, or answer with no open work, in
// `sent`, an open form of the worker's own, a plan hold; null for none.
export function terminalActionOf(facts: {
  sent: readonly MailMessage[];
  ownsOpenForm: boolean;
  planHeld: boolean;
  hasOpenWork: boolean;
}): TerminalAction | null {
  for (const { kind, id } of facts.sent.toReversed()) {
    const isMidTaskAnswer = kind === 'answer' && facts.hasOpenWork;
    if (isTerminalMailKind(kind) && !isMidTaskAnswer) {
      return { on: kind, message: id };
    }
  }
  if (facts.ownsOpenForm) {
    return { on: 'open-form' };
  }
  return facts.planHeld ? { on: 'plan-hold' } : null;
}

// Each read root that an agent wrote in, or whose HEAD or content moved off its baseline.
function changedRootsOf(
  facts: SessionFacts,
  known: ReadonlyMap<string, Baseline>,
  writtenRoots: ReadonlySet<string>,
): Set<string> {
  const changed = new Set<string>();
  for (const root of readRoots(facts)) {
    const baseline = known.get(root.root);
    const moved =
      baseline !== undefined &&
      (baseline.head !== root.head || baseline.contentId !== root.contentId);
    if (writtenRoots.has(root.root) || moved) {
      changed.add(root.root);
    }
  }
  return changed;
}

// The block's lines: each changed root unreported, in root order, then each check not passing in a changed root.
function missingLines(
  facts: SessionFacts,
  changedRoots: ReadonlySet<string>,
  accountedFor: boolean,
  askedForHelp: boolean,
): string[] {
  const unreported = accountedFor
    ? []
    : readRoots(facts)
        .filter(({ root }) => changedRoots.has(root))
        .map(({ root }) => unreportedLine(root));
  const checks = askedForHelp
    ? []
    : facts.checks
        .filter(
          ({ root, state }) => state !== 'passed' && changedRoots.has(root),
        )
        .map(checkLine);
  return [...unreported, ...checks];
}

function unreportedLine(root: string): string {
  return `This work changed ${rootLabel(root)} and reported nothing: send your manager a result, question or blocker, or tick the plan box.`;
}

// The fix the line for an uncounted run names, by its reason.
const UNCOUNTED_FIXES: Readonly<
  Record<UncountedReason, (check: string) => string>
> = {
  exitHidden: (check) =>
    `hid its exit code behind a \`|\`, \`;\`, \`||\` or \`&\`. Run \`${check}\` again with only \`&&\` after it, or start the line with \`set -o pipefail;\` to pipe its output.`,
  filtered: (check) =>
    `ran part of the check, which counts for nothing. Run the whole \`${check}\` with no arguments past it and only \`&&\` after it.`,
  backgrounded: (check) =>
    `ran in the background, so its exit code never arrived. Run \`${check}\` in the foreground.`,
  pipeFailed: (check) =>
    `failed under pipefail, and the failure may be a command piped after it. Run \`${check}\` again with only \`&&\` after it to see its own result.`,
};

// The line for a check not passing: its last uncounted run when it came after the last counted one; else a failed or
// stale state with no run known reads as never ran.
function checkLine({
  kind,
  root,
  state,
  command,
  at,
  paths,
  uncounted,
}: CheckState): string {
  const label = rootLabel(root);
  if (uncounted !== null) {
    const fix = UNCOUNTED_FIXES[uncounted.reason](uncounted.check);
    return `${kind} is not proven: the last \`${uncounted.command}\` in ${label} at ${clockTime(uncounted.at)} ${fix}`;
  }
  if (command !== null && at !== null && state === 'failed') {
    return `${kind} failed: the last \`${command}\` in ${label} failed at ${clockTime(at)}. Fix it and run it again, or send your manager a blocker naming the failure.`;
  }
  if (command !== null && at !== null && state === 'stale') {
    return `${kind} is stale: ${label} changed after the last passing \`${command}\` at ${clockTime(at)}. Run it again.`;
  }
  const [firstPath] = paths;
  if (firstPath === undefined) {
    return `${kind} never ran: ${label} changed files that need a passing ${kind} run.`;
  }
  const more = paths.length > 1 ? ' and more' : '';
  return `${kind} never ran: ${label} changed ${firstPath}${more}, which need a passing ${kind} run.`;
}

// Sets the baseline of each read root from its facts: every one, or only the roots that have none yet.
function recordBaselines(
  known: Map<string, Baseline>,
  facts: SessionFacts,
  replace: boolean,
): void {
  for (const { root, head, contentId } of readRoots(facts)) {
    if (replace || !known.has(root)) {
      known.set(root, { head, contentId });
    }
  }
}

// The roots whose facts were read; a root with `unknown` set adds no lines and keeps its baseline.
function readRoots(facts: SessionFacts): RootFacts[] {
  return facts.roots.filter(({ unknown }) => unknown === null);
}
