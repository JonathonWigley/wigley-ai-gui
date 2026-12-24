import {
  type ChatEntry,
  MAIN_AGENT_ID,
  type TurnBlock,
  type TurnBlockReason,
} from '../../../contracts/agent';
import type { Timers } from '../../../contracts/ambient';
import type { PluginLog } from '../../../contracts/log';
import type { KeyedSlotReader, ListSlotReader } from '../../../contracts/state';
import {
  clockTime,
  resetTimeText,
  rootLabel,
} from '../../../shared/clock-text';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { errorText } from '../../../shared/error-text';
import { hookLines } from '../../../shared/presenter-hooks';
import { TIMED_OUT, withinDeadline } from '../../../shared/within-deadline';
import type { ChatSessionInfo } from '../../chat/contract';
import type {
  CheckState,
  ChecksMainExports,
  RootFacts,
  SessionFacts,
} from '../../checks/contract';
import type { HeldRound } from '../../forms/contract';
import type {
  EventData,
  GateOutcome,
  MailboxMainExports,
  MailMessage,
  StoppedWorker,
  TerminalAction,
} from '../../mailbox/contract';
import type { SessionsMainExports } from '../../sessions/contract';
import { isHeldForReview, type SessionFlow } from '../../workflow/contract';
import type { ManagersState } from '../contract';
import { ownsOpenForm } from './owns-open-form';
import type { RunStart } from './run-starts';
import { sendEvent } from './send-event';
import {
  hasAnswer,
  type StopGate,
  sentToManager,
  terminalActionOf,
} from './stop-gate';
import { type WaitedWork, waitedLines } from './waited-work';

// The most lines of a worker's last reply a stop report quotes.
export const STOP_REPORT_LINES = 6;

// The most code points of one quoted line.
const STOP_REPORT_LINE_MAX = 200;

const ENDED_WAIT_SETTLE_MS = 60_000;

const MS_PER_MINUTE = 60_000;

// How long a stop event waits on the worker's facts and its mail to the manager.
const FACTS_WAIT_MS = 5_000;

const SHORT_SHA_LENGTH = 7;

// The most entries a fact line lists.
const FACT_LIST_MAX = 5;

// The longest a finished turn's report waits for the worker's flow to fold the turn's end; it must stay above workflow's plan-read wait limit.
export const STOP_REPORT_SETTLE_MS = 6_000;

type AssistantEntry = Extract<ChatEntry, { kind: 'assistant' }>;

// How a worker stopped: its turn ended, its process ended, or it has waited on its own subagents or background tasks
// past the stall time.
export type StopHow = 'idle' | 'rested' | 'stalled';

// What a finished turn still waits on: `running` of the worker's own subagents or background tasks.
export interface StopWait {
  on: 'own-work';
  running: number;
}

type Liveness = 'dead' | 'quiet' | 'running';

type EndedWaitStop = Extract<Stop, { how: 'idle' | 'rested' }>;

// One stop a report tells: a finished turn, with what it still waits on or null when its run ended, a process end,
// mid-turn or not, or a stall mark with how long the worker has waited and on how many of its own subagents or tasks,
// the epoch ms its wait began, and whether it wakes the manager (decided once its commits are read).
type Stop =
  | { how: 'idle'; wait: StopWait | null; waitEnded?: true }
  | { how: 'rested'; midTurn: boolean; waitEnded?: true }
  | {
      how: 'stalled';
      minutes: number;
      running: number;
      heldAt: number;
      wakes: boolean;
      deadWakes: boolean;
      liveness: Liveness;
      items: readonly string[];
    };

// How a stop is told apart from the worker's last report, beside the worker's state.
interface StopKey {
  how: StopHow;
  terminal: TerminalAction | null;
  waitsOnOwnWork: boolean;
  needsManager: boolean;
  refusal: TurnBlockReason | null;
  liveness?: Liveness;
}

// What a stop is compared by, so the same stop is not reported twice: its manager, how it stopped, the worker's stage,
// last reply and last message sent to it, what ended its run, whether it waits on its own work, whether it needs the
// manager and why the provider refused its turn.
function reportKeyOf(
  deps: Pick<StopReportsDeps, 'entries' | 'flows'>,
  workerId: string,
  managerId: string,
  stop: StopKey,
): string {
  const entries = deps.entries.get(workerId);
  return JSON.stringify([
    managerId,
    stop.how,
    deps.flows.get(workerId)?.stage ?? '',
    lastMainReply(entries)?.id ?? '',
    lastUserEntryId(entries),
    stop.terminal?.on ?? '',
    stop.waitsOnOwnWork,
    stop.needsManager,
    stop.refusal,
    stop.liveness ?? null,
  ]);
}

// Whether `flow` is held for review by a hold that began at or after `runStartedAt`; by any hold when it is null.
export function planHeldSince(
  flow: SessionFlow | undefined,
  runStartedAt: number | null,
): boolean {
  if (flow === undefined || !isHeldForReview(flow)) {
    return false;
  }
  return runStartedAt === null || (flow.review?.heldAt ?? 0) >= runStartedAt;
}

// Whether the worker's flow has folded its turn's end: it has no flow, or the flow shows no running turn.
function isTurnSettled(
  flows: KeyedSlotReader<SessionFlow>,
  workerId: string,
): boolean {
  return flows.get(workerId)?.turnRunning !== true;
}

// The session's own agent's last reply; undefined when the main agent wrote none.
function lastMainReply(
  entries: readonly ChatEntry[],
): AssistantEntry | undefined {
  return entries.findLast(
    (entry): entry is AssistantEntry =>
      entry.kind === 'assistant' && entry.agentId === MAIN_AGENT_ID,
  );
}

// The id of the last message the session was sent; '' when it was sent none.
function lastUserEntryId(entries: readonly ChatEntry[]): string {
  return entries.findLast((entry) => entry.kind === 'user')?.id ?? '';
}

// The last `count` non-empty lines of the session's own agent's last reply, each without trailing white space and
// cut to `STOP_REPORT_LINE_MAX` code points; [] when the main agent wrote no reply.
export function lastReplyLines(
  entries: readonly ChatEntry[],
  count: number,
): string[] {
  const reply = lastMainReply(entries);
  if (reply === undefined) {
    return [];
  }
  return reply.text
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line !== '')
    .slice(-count)
    .map((line) => cutToCodePoints(line, STOP_REPORT_LINE_MAX));
}

// How a worker stopped, in the words its report uses.
function stopWords(how: StopHow): string {
  switch (how) {
    case 'idle':
      return 'finished its turn';
    case 'rested':
      return 'its process ended';
    case 'stalled':
      return 'waits past the stall time';
  }
}

// The lines a stall report adds: how long the worker has waited and on how many of its own subagents or tasks, a line
// for each, whether none of them still runs, and, when it wakes the manager for it, that the worker made no commit since
// its last stop.
function stallLines(stall: {
  minutes: number;
  running: number;
  wakes?: boolean;
  liveness?: Liveness;
  items?: readonly string[];
}): string[] {
  const items = stall.items ?? [];
  const end = items.length > 0 ? ':' : '.';
  const waited = `It finished its turn ${stall.minutes} minutes ago and still waits on ${waitedOnWork(stall.running)}${end}`;
  const dead =
    stall.liveness === 'dead' ? ['Nothing it waits on still runs.'] : [];
  const noCommit =
    stall.wakes === true ? ['It has made no commit since its last stop.'] : [];
  return [waited, ...items, ...dead, ...noCommit];
}

// The line a finished turn that waits on its own work adds.
function waitLine(wait: StopWait): string {
  return `It still waits on ${waitedOnWork(wait.running)}.`;
}

// The line naming what ended the worker's run; null for a run that ended with none.
function terminalLine(terminal: TerminalAction | null): string {
  if (terminal === null) {
    return 'It ended its turn with no result, blocker, question, open form or plan hold.';
  }
  switch (terminal.on) {
    case 'open-form':
      return 'It waits on an open form of its own.';
    case 'plan-hold':
      return 'Its plan is held for review.';
    case 'answer':
      return `It sent you an answer (#${terminal.message}) this turn.`;
    default:
      return `It sent you a ${terminal.on} (#${terminal.message}) this turn.`;
  }
}

// The line naming what the provider refused the worker's turn for, and what ends the wait of the messages to it.
function refusalLine(block: TurnBlock, now: number): string {
  const message = cutToCodePoints(
    block.message.replace(/\s+/g, ' ').trim(),
    STOP_REPORT_LINE_MAX,
  );
  switch (block.reason) {
    case 'signIn':
      return `Its turn was refused because its login no longer works: "${message}". Messages to it wait until the user signs in again.`;
    case 'limit': {
      const until =
        block.resetsAt === null
          ? 'the user sends it one'
          : `the limit resets at ${resetTimeText(block.resetsAt, now)}`;
      return `Its turn was refused by a usage limit: "${message}". Messages to it wait until ${until}.`;
    }
    case 'contextFull':
      return `Its turn was refused because its context is full: "${message}". Messages to it wait until it is compacted or cleared, or the user sends it one.`;
  }
}

// The lines saying how the worker's turn or run ended: a refusal takes the place of the line for no terminal action.
function endLines(
  terminal: TerminalAction | null | undefined,
  refusal: { block: TurnBlock; now: number } | null | undefined,
): string[] {
  const terminalLines = terminal === undefined ? [] : [terminalLine(terminal)];
  if (refusal === null || refusal === undefined) {
    return terminalLines;
  }
  const actionLines = terminal === null ? [] : terminalLines;
  return [refusalLine(refusal.block, refusal.now), ...actionLines];
}

// `count` of the worker's own subagents or background tasks, in words.
function waitedOnWork(count: number): string {
  return count === 1
    ? '1 subagent or background task of its own'
    : `${count} subagents or background tasks of its own`;
}

// The message a manager gets when its worker stops, the `turn-end` hand-off: the worker, its workflow, its last reply,
// the `turn-end` hooks' lines and a finished turn's fact lines; a stall report also says how long the worker has
// waited, a finished turn that waits on its own work what it waits on, `terminal` what ended the run, null for
// none and undefined for no line, and a refused turn's `refusal` what the provider refused it for, `now` dating a
// reset. The manager rules (`manager-reference/worker-events.md`) read its wording.
export function stopReportText(report: {
  workerTitle: string;
  workerId: string;
  project: string;
  how: StopHow;
  stall?: {
    minutes: number;
    running: number;
    wakes?: boolean;
    liveness?: Liveness;
    items?: readonly string[];
  };
  wait?: StopWait;
  waitEnded?: true;
  terminal?: TerminalAction | null;
  refusal?: { block: TurnBlock; now: number } | null;
  flow: Pick<SessionFlow, 'workflow' | 'stage'> | null;
  lines: readonly string[];
  hookLines: readonly string[];
  factLines?: readonly string[];
}): string {
  const how = stopWords(report.how);
  const stallReportLines =
    report.stall === undefined ? [] : stallLines(report.stall);
  const waitLines = report.wait === undefined ? [] : [waitLine(report.wait)];
  const endedLine =
    report.how === 'rested'
      ? 'The work it waited on ended with it.'
      : 'What it waited on ended, and no turn of its own followed.';
  const endedLines = report.waitEnded === true ? [endedLine] : [];
  const flowLines =
    report.flow === null
      ? []
      : [
          `Its workflow is ${report.flow.workflow} at stage ${report.flow.stage}.`,
        ];
  const replyLines =
    report.lines.length === 0
      ? ['Its last reply holds no text.']
      : ['Its last reply ends:', ...report.lines.map((line) => `> ${line}`)];
  return [
    `Worker "${report.workerTitle}" (row ${report.workerId}, project ${report.project}) ${how}.`,
    ...stallReportLines,
    ...waitLines,
    ...endedLines,
    ...flowLines,
    ...endLines(report.terminal, report.refusal),
    ...replyLines,
    ...report.hookLines,
    ...(report.factLines ?? []),
  ].join('\n');
}

function shortSha(sha: string): string {
  return sha.slice(0, SHORT_SHA_LENGTH);
}

// The first `FACT_LIST_MAX` of `items` joined by `separator`, then ` and <n> more` for the rest.
function listText(items: readonly string[], separator: string): string {
  const shown = items.slice(0, FACT_LIST_MAX).join(separator);
  const more = items.length - FACT_LIST_MAX;
  return more > 0 ? `${shown} and ${more} more` : shown;
}

function checkText({ kind, state, at, uncounted }: CheckState): string {
  if (uncounted !== null && state !== 'passed') {
    return `${kind} unproven ${clockTime(uncounted.at)}`;
  }
  if (at === null || state === 'none') {
    return `${kind} ${state}`;
  }
  return state === 'stale'
    ? `${kind} stale (${clockTime(at)})`
    : `${kind} ${state} ${clockTime(at)}`;
}

// One root's facts and its check states; `facts` is undefined for a root only a check run names.
interface RootView {
  root: string;
  facts: RootFacts | undefined;
  checks: readonly CheckState[];
}

// The root fact lines in body order, each null when it has nothing to say of the root.
const ROOT_LINES: readonly ((view: RootView) => string | null)[] = [
  ({ checks }) =>
    checks.length === 0
      ? null
      : `Checks: ${checks.map(checkText).join(' · ')}.`,
  ({ facts }) => {
    if (facts === undefined || facts.base === null || facts.diff === null) {
      return null;
    }
    const onBranch = facts.branch === null ? '' : ` on ${facts.branch}`;
    const { files, added, removed } = facts.diff;
    return `Diff since ${shortSha(facts.base)}${onBranch}: ${files} files, +${added} \u2212${removed}.`;
  },
  ({ facts }) =>
    facts === undefined || facts.deletedTests.length === 0
      ? null
      : `Deleted tests: ${listText(facts.deletedTests, ', ')}.`,
  ({ facts }) =>
    facts === undefined || facts.skippedTests.length === 0
      ? null
      : `Skipped tests: ${listText(facts.skippedTests, ', ')}.`,
  ({ facts }) => {
    if (facts === undefined || facts.commits.length === 0) {
      return null;
    }
    const pushed = facts.commits.filter((commit) => commit.pushed).length;
    const subjects = facts.commits.map(
      ({ sha, subject }) => `${shortSha(sha)} ${subject}`,
    );
    return `Commits since the last report: ${facts.commits.length} (${pushed} pushed): ${listText(subjects, '; ')}`;
  },
];

// Each root the facts name, in root order, then any root only a check run names.
function rootViews(facts: SessionFacts): RootView[] {
  const roots = new Set([
    ...facts.roots.map(({ root }) => root),
    ...facts.checks.map(({ root }) => root),
  ]);
  return [...roots].map((root) => ({
    root,
    facts: facts.roots.find((each) => each.root === root),
    checks: facts.checks.filter((check) => check.root === root),
  }));
}

function gateText(gate: GateOutcome): string {
  if (!gate.letThrough) {
    const times = gate.nudges === 1 ? 'time' : 'times';
    return `Stop gate: blocked ${gate.nudges} ${times}, cleared.`;
  }
  const nudges = gate.nudges === 1 ? 'nudge' : 'nudges';
  const [first, ...rest] = gate.missing;
  const more = rest.length > 0 ? ` (and ${rest.length} more)` : '';
  return `Stop gate: let through after ${gate.nudges} ${nudges}; missing: ${first ?? ''}${more}`;
}

// A worker's facts read: the facts, or why there are none (`timed out`, or the read's error).
type FactsRead =
  | { facts: SessionFacts; notRead: null }
  | { facts: null; notRead: string };

// The worker's mail to its manager in the run, or why it was not read; `sent` is empty then.
interface MailRead {
  sent: readonly MailMessage[];
  notRead: string | null;
}

// The lines a `worker-stopped` body adds after its hook lines: the root facts, each kind one line per root and
// prefixed with the root's label when there are several, or why they were not read; then the gate, each root whose
// facts are unknown, and the flagged streak.
function factLines(report: {
  read: FactsRead;
  mailNotRead: string | null;
  gate: GateOutcome | null;
  flagged: number;
}): string[] {
  const { read, mailNotRead, gate, flagged } = report;
  const { facts } = read;
  const lines: string[] = [];
  if (facts === null) {
    lines.push(`Facts not read: ${read.notRead}.`);
  } else {
    const views = rootViews(facts);
    const prefixOf = (root: string): string =>
      views.length > 1 ? `${rootLabel(root)}: ` : '';
    for (const lineOf of ROOT_LINES) {
      for (const view of views) {
        const line = lineOf(view);
        if (line !== null) {
          lines.push(prefixOf(view.root) + line);
        }
      }
    }
  }
  lines.push(...mailLines(mailNotRead));
  if (gate !== null) {
    lines.push(gateText(gate));
  }
  for (const { root, unknown } of facts?.roots ?? []) {
    if (unknown !== null) {
      lines.push(`Facts unknown for ${rootLabel(root)}: ${unknown}.`);
    }
  }
  if (flagged > 0) {
    lines.push(`Flagged stops in a row: ${flagged}.`);
  }
  return lines;
}

function mailLines(mailNotRead: string | null): string[] {
  return mailNotRead === null ? [] : [`Mail not read: ${mailNotRead}.`];
}

// Whether one stop is flagged, `unknown` when facts that were not read could hold a flag.
type StopFlag = 'yes' | 'no' | 'unknown';

// What a turn end tells a worker's held result: a sent finished turn's report, its fact lines and whether this stop
// flags, or one line saying how the turn ended or why it was not reported.
export type TurnStop =
  | { factLines: readonly string[]; flagged: StopFlag }
  | { line: string };

const STOP_BLOCK_HEADING = 'Stop of this turn:';

// The block a worker's held result carries under its body, told by the manager rules (`manager-reference/closing.md`):
// the heading, a report's fact lines and a `Flagged:` line, or the heading and a single line on that line.
export function stopBlock(stop: TurnStop): string {
  if ('line' in stop) {
    return `${STOP_BLOCK_HEADING} ${stop.line}`;
  }
  return [
    STOP_BLOCK_HEADING,
    ...stop.factLines,
    `Flagged: ${stop.flagged}`,
  ].join('\n');
}

// Tells `stopped` how one stop's handling ended.
type Tell = (stop: TurnStop) => void;

// A stall mark's: it tells `stopped` nothing.
const NO_TELL: Tell = () => undefined;

function notReported(reason: string): TurnStop {
  return { line: `not reported (${reason})` };
}

// Flagged: a stop the gate let through, whatever was read, a check not passing, or a deleted or skipped test. With none
// of these, `unknown` when the facts, or one root's, were not read.
function stopFlagOf(
  facts: SessionFacts | null,
  gate: GateOutcome | null,
): StopFlag {
  if (gate?.letThrough === true) {
    return 'yes';
  }
  if (facts === null) {
    return 'unknown';
  }
  const hasCheckNotPassing = facts.checks.some(
    ({ state }) => state !== 'passed',
  );
  const hasDeletedOrSkippedTest = facts.roots.some(
    ({ deletedTests, skippedTests }) =>
      deletedTests.length > 0 || skippedTests.length > 0,
  );
  if (hasCheckNotPassing || hasDeletedOrSkippedTest) {
    return 'yes';
  }
  return facts.roots.some(({ unknown }) => unknown !== null) ? 'unknown' : 'no';
}

// The flagged streak after a run-ending stop: a flagged one adds one, a clean one resets it, an unknown one keeps it.
function streakAfter(streak: number, flag: StopFlag): number {
  switch (flag) {
    case 'yes':
      return streak + 1;
    case 'no':
      return 0;
    case 'unknown':
      return streak;
  }
}

// `facts`' HEAD of each read root over `heads`.
function headsAfter(
  heads: ReadonlyMap<string, string>,
  facts: SessionFacts,
): Map<string, string> {
  const after = new Map(heads);
  for (const { root, head } of facts.roots) {
    if (head !== null) {
      after.set(root, head);
    }
  }
  return after;
}

const NO_FACTS = { facts: null, gate: null, flagged: 0 } as const;

// What a finished turn or a process end found: what ended the run, whether the stop needs the manager, and why the
// worker's mail was not read, when it was not.
interface RunEnd {
  terminal: TerminalAction | null;
  needsManager: boolean;
  mailNotRead: string | null;
}

// Whether `stop` needs the manager, each case with no terminal action: a finished turn whose run ended with no own work
// still running; a finished turn that waits on own work, is flagged itself (`stopFlagOf`), and follows `flagged`
// flagged run-ending stops in a row that reached `wakeStreak` (0 for never); or a process that ended mid-turn or
// crashed while the worker waited.
function needsManagerOf(
  stop: Exclude<Stop, { how: 'stalled' }>,
  terminal: TerminalAction | null,
  streak: { flagged: number; isFlagged: boolean; wakeStreak: number },
): boolean {
  if (terminal !== null) {
    return false;
  }
  if (stop.how === 'rested') {
    return stop.midTurn || stop.waitEnded === true;
  }
  if (stop.wait === null) {
    return true;
  }
  const { flagged, isFlagged: isStreakFlagged, wakeStreak } = streak;
  return isStreakFlagged && wakeStreak > 0 && flagged >= wakeStreak;
}

// The terminal action a stop's report names: a stop that needs the manager names its own, null printing the line for
// none; any other names only a real one, and a stall mark (`run` null) none.
function terminalOfReport(
  run: RunEnd | null,
): TerminalAction | null | undefined {
  if (run === null) {
    return undefined;
  }
  return run.needsManager ? run.terminal : (run.terminal ?? undefined);
}

// The mailbox event a stop sends about `worker`; `run` is null for a stall mark.
function stopEvent(
  stop: Stop,
  worker: StoppedWorker,
  run: RunEnd | null,
  refusal: TurnBlock | null,
): EventData {
  const terminal = run?.terminal ?? null;
  const needsManager = run?.needsManager ?? false;
  switch (stop.how) {
    case 'idle':
      return {
        kind: 'worker-stopped',
        worker,
        needsManager,
        terminal,
        waitingOn: stop.wait?.on ?? null,
        refusal,
      };
    case 'rested':
      return { kind: 'worker-ended', worker, needsManager, terminal };
    case 'stalled':
      return {
        kind: 'worker-stalled',
        worker,
        needsManager: stop.wakes || stop.deadWakes,
        minutes: stop.minutes,
        running: stop.running,
      };
  }
}

export interface StopReportsDeps {
  // The real state, the demo step's links left out.
  state(): ManagersState;
  mailbox: Pick<MailboxMainExports, 'send' | 'messagesOf'>;
  chatSessions: KeyedSlotReader<ChatSessionInfo>;
  entries: ListSlotReader<ChatEntry>;
  held: KeyedSlotReader<readonly HeldRound[]>;
  flows: KeyedSlotReader<SessionFlow>;
  sessions: Pick<
    SessionsMainExports,
    'closeRefusal' | 'project' | 'presenterOf'
  >;
  title(rowId: string): string;
  // The clock's epoch ms, read when a wait begins and at each stall mark.
  now(): number;
  timers: Timers;
  // The `stallMinutes` setting: how long a worker may wait on its own subagents or background tasks before its
  // manager gets a stall event; 0 for never.
  stallMinutes(): number;
  // The `flaggedWakeStreak` setting: how many flagged stops in a row make a turn end that waits on own work wake the
  // manager; 0 for never.
  flaggedWakeStreak(): number;
  factsOf: ChecksMainExports['factsOf'];
  gate: Pick<StopGate, 'outcomeOf' | 'eventSent'>;
  hasOpenWork(workerId: string): Promise<boolean>;
  runStartOf(workerId: string): RunStart;
  waitedWork: Pick<WaitedWork, 'holds' | 'look' | 'read'>;
  // Hears each turn end of a row once its handling ends, with the turn it ended, null for a process end, and its
  // `stopBlock`: a report sent, or why none was. A stall mark tells nothing.
  stopped?(workerId: string, turn: number | null, block: string): void;
  log: PluginLog;
}

// What the worker's last sent run-ending `worker-stopped` (one waiting on no own work) left for the next: each root's
// HEAD and its flagged streak.
interface Reported {
  heads: ReadonlyMap<string, string>;
  flagged: number;
}

const NOTHING_REPORTED: Reported = { heads: new Map(), flagged: 0 };

// Sends a worker's manager a stop event at each turn end, process end and stall mark, dropping a repeat of the last,
// and tells `stopped` how each turn end's and process end's handling ended.
export function createStopReports(deps: StopReportsDeps): {
  started(sessionId: string): void;
  finished(event: {
    sessionId: string;
    how: 'idle' | 'rested';
    turn: number;
    compactionOnly: boolean;
  }): void;
  forget(sessionId: string): void;
  dispose(): void;
} {
  const { log } = deps;
  // The workers whose turn started with no end heard since.
  const running = new Set<string>();
  // Each waiting worker's stall timer and the clock's ms when its wait began, by worker row id.
  const stallTimers = new Map<string, { handle: number; heldAt: number }>();
  // What each worker's last sent `worker-stopped` or `worker-stalled` said, by worker row id, so the same one is not
  // sent twice.
  const lastReported = new Map<string, string>();
  // What each worker's last sent run-ending `worker-stopped` left for the next, by worker row id.
  const reported = new Map<string, Reported>();
  // Each root's HEAD at each worker's last sent `worker-stopped` whose facts were read, run-ending or not, by worker row
  // id: a stall mark reads the commits since it.
  const stopHeads = new Map<string, ReadonlyMap<string, string>>();
  // The `heldAt` of the wait whose stall woke each worker's manager, by worker row id: a wait wakes it once.
  const stallWoke = new Map<string, number>();
  const deadWoke = new Map<string, number>();
  const endedWaitTimers = new Map<string, number>();
  // Bumped by `forget`, so a report whose stop was read across it sends nothing.
  const generations = new Map<string, number>();
  let isDisposed = false;
  // The fallback timer of each finished turn that waits for its flow to settle, and how its stop tells `stopped`, by
  // worker row id. After a compaction alone, with no stall timer, the wait is for a turn to start, which drops it.
  const settleWaits = new Map<
    string,
    { handle: number; tell: Tell; afterCompaction: boolean }
  >();

  function armSettleWait(
    workerId: string,
    tell: Tell,
    afterCompaction: boolean,
  ): void {
    const handle = deps.timers.set(
      () => {
        settleWaits.delete(workerId);
        decideFinishedTurn(workerId, tell);
      },
      afterCompaction ? ENDED_WAIT_SETTLE_MS : STOP_REPORT_SETTLE_MS,
    );
    settleWaits.set(workerId, { handle, tell, afterCompaction });
  }

  function dropSettleWait(workerId: string): void {
    const settleWait = settleWaits.get(workerId);
    if (settleWait !== undefined) {
      deps.timers.clear(settleWait.handle);
      settleWaits.delete(workerId);
    }
  }

  function clearEndedWaitTimer(workerId: string): void {
    const handle = endedWaitTimers.get(workerId);
    if (handle !== undefined) {
      deps.timers.clear(handle);
      endedWaitTimers.delete(workerId);
    }
  }

  function clearStallTimer(workerId: string): void {
    clearEndedWaitTimer(workerId);
    const timer = stallTimers.get(workerId);
    if (timer !== undefined) {
      deps.timers.clear(timer.handle);
      stallTimers.delete(workerId);
    }
  }

  // The worker's manager; undefined when the row is no worker.
  function managerOf(workerId: string): string | undefined {
    const state = deps.state();
    return Object.hasOwn(state.workers, workerId)
      ? state.workers[workerId]
      : undefined;
  }

  // How a stop of `workerId` tells `stopped`: as a stop of turn `turn`, null for a process end.
  function tellOf(workerId: string, turn: number | null): Tell {
    return (stop) => deps.stopped?.(workerId, turn, stopBlock(stop));
  }

  function forgetReportKey(workerId: string, reportKey: string | null): void {
    if (reportKey !== null && lastReported.get(workerId) === reportKey) {
      lastReported.delete(workerId);
    }
  }

  // Reads what a finished turn, a process end or a stall mark needs, then sends its event. `tell` tells
  // `stopped` how it ended.
  async function report(
    workerId: string,
    managerId: string,
    stop: Stop,
    tell: Tell,
    endedWaitHeldAt?: number,
  ): Promise<void> {
    const workerTitle = deps.title(workerId);
    const generation = generations.get(workerId) ?? 0;
    const earlier = reported.get(workerId) ?? NOTHING_REPORTED;
    if (stop.how === 'stalled') {
      await reportStall(workerId, managerId, stop, generation, earlier, tell);
      return;
    }
    const runStart = deps.runStartOf(workerId);
    const gate = stop.how === 'idle' ? deps.gate.outcomeOf(workerId) : null;
    const [read, mail] = await Promise.all([
      stop.how === 'idle'
        ? readFacts(workerId, workerTitle, earlier.heads)
        : null,
      readSent(workerId, workerTitle, managerId, runStart),
    ]);
    const hasOpenWork =
      hasAnswer(mail.sent) && (await readOpenWork(workerId, workerTitle));
    const isCurrent = (): boolean =>
      (generations.get(workerId) ?? 0) === generation &&
      managerOf(workerId) === managerId;
    if (!isCurrent()) {
      log(
        `stop report dropped: ${workerTitle} was forgotten or unlinked while its stop was read`,
      );
      tell(notReported('forgotten or unlinked'));
      return;
    }
    if (
      endedWaitHeldAt !== undefined &&
      !readsTheSameEndedWait(workerId, stop)
    ) {
      log(
        `stop report dropped: ${workerTitle} moved on while its ended wait was read`,
      );
      tell(notReported('moved on'));
      putWaitBack(workerId, endedWaitHeldAt);
      return;
    }
    const terminal = terminalActionOf({
      sent: mail.sent,
      ownsOpenForm: ownsOpenForm(deps.held, deps.sessions, workerId),
      planHeld: planHeldSince(
        deps.flows.get(workerId),
        runStart.known ? runStart.at : null,
      ),
      hasOpenWork,
    });
    // A failed mail read silences a turn end's wake, never a process end's.
    const isMailRead = mail.notRead === null;
    const run = {
      terminal,
      needsManager:
        (isMailRead || stop.how === 'rested') &&
        needsManagerOf(stop, terminal, {
          flagged: earlier.flagged,
          isFlagged: read !== null && stopFlagOf(read.facts, gate) === 'yes',
          wakeStreak: deps.flaggedWakeStreak(),
        }),
      mailNotRead: mail.notRead,
    };
    const turnRead = read === null ? null : { read, gate, earlier, isCurrent };
    sendStop(workerId, managerId, stop, run, turnRead, tell);
  }

  function isIdleWithNothingWaitedOn(
    info: ChatSessionInfo | undefined,
  ): boolean {
    return info?.activity === 'idle' && info.background === 0;
  }

  function readsTheSameEndedWait(
    workerId: string,
    stop: EndedWaitStop,
  ): boolean {
    const info = deps.chatSessions.get(workerId);
    const now = endedWaitStop(info);
    return (
      isIdleWithNothingWaitedOn(info) &&
      now.how === stop.how &&
      now.waitEnded === stop.waitEnded
    );
  }

  function armEndedWaitTimer(workerId: string): void {
    if (!endedWaitTimers.has(workerId)) {
      endedWaitTimers.set(
        workerId,
        deps.timers.set(() => endedWaitReached(workerId), ENDED_WAIT_SETTLE_MS),
      );
    }
  }

  function putWaitBack(workerId: string, heldAt: number): void {
    if (isDisposed) {
      return;
    }
    if (!stallTimers.has(workerId)) {
      armStallTimer(workerId, heldAt);
    }
    if (isIdleWithNothingWaitedOn(deps.chatSessions.get(workerId))) {
      armEndedWaitTimer(workerId);
    }
  }

  // Sends a stall mark's event, which wakes the manager once per wait when the worker made no commit since its last
  // stop, so the turn its held stops lead does come, and once when nothing it waits on still runs; a commit read that
  // fails or times out, for any root, counts as a commit made.
  // A mark whose wait ended or moved on while its commits were read is dropped, since its text would be stale.
  async function reportStall(
    workerId: string,
    managerId: string,
    stop: Extract<Stop, { how: 'stalled' }>,
    generation: number,
    earlier: Reported,
    tell: Tell,
  ): Promise<void> {
    const workerTitle = deps.title(workerId);
    const read = await deps.waitedWork.read(workerId);
    const since = stopHeads.get(workerId) ?? earlier.heads;
    const { facts } = await readFacts(workerId, workerTitle, since);
    const isCurrent =
      (generations.get(workerId) ?? 0) === generation &&
      managerOf(workerId) === managerId;
    if (!isCurrent) {
      log(
        `stop report dropped: ${workerTitle} was forgotten or unlinked while its stall was read`,
      );
      return;
    }
    const info = deps.chatSessions.get(workerId);
    const stillWaits =
      stallTimers.get(workerId)?.heldAt === stop.heldAt &&
      info !== undefined &&
      info.activity === 'idle' &&
      info.background > 0;
    if (!stillWaits) {
      log(
        `stop report dropped: ${workerTitle}'s wait ended while its stall was read`,
      );
      return;
    }
    const hasWoken = stallWoke.get(workerId) === stop.heldAt;
    const madeNoCommit =
      facts !== null &&
      facts.roots.every(
        (root) => root.unknown === null && root.commits.length === 0,
      );
    const wakes = !hasWoken && madeNoCommit;
    if (wakes) {
      stallWoke.set(workerId, stop.heldAt);
    }
    const waiting = info.background;
    const items = read.filter(({ id }) => deps.waitedWork.holds(workerId, id));
    const isDead =
      items.length >= waiting && items.every(({ state }) => state === 'ended');
    const isQuiet = items.some(
      ({ kind, state }) => kind === 'subagent' && state === 'unknown',
    );
    let liveness: Liveness = isQuiet ? 'quiet' : 'running';
    if (isDead) {
      liveness = 'dead';
    }
    const deadWakes = isDead && deadWoke.get(workerId) !== stop.heldAt;
    if (deadWakes) {
      deadWoke.set(workerId, stop.heldAt);
    }
    sendStop(
      workerId,
      managerId,
      {
        ...stop,
        running: waiting,
        wakes,
        deadWakes,
        liveness,
        items: waitedLines(items, waiting, deps.now()),
      },
      null,
      null,
      tell,
    );
  }

  // Sends `stop`'s event unless it repeats the worker's last report: `run` is null for a stall mark, and `turnRead` is
  // what a finished turn read, null for any other stop; `tell` tells `stopped` how it ended.
  function sendStop(
    workerId: string,
    managerId: string,
    stop: Stop,
    run: RunEnd | null,
    turnRead: {
      read: FactsRead;
      gate: GateOutcome | null;
      earlier: Reported;
      isCurrent: () => boolean;
    } | null,
    tell: Tell,
  ): void {
    const workerTitle = deps.title(workerId);
    const managerTitle = deps.title(managerId);
    const flow = deps.flows.get(workerId) ?? null;
    const entries = deps.entries.get(workerId);
    // Read after the stop's reads: chat may set the refusal after it says the turn finished.
    const refusal =
      stop.how === 'idle'
        ? (deps.chatSessions.get(workerId)?.blocked ?? null)
        : null;
    const reportKey =
      stop.how === 'rested'
        ? null
        : reportKeyOf(deps, workerId, managerId, {
            how: stop.how,
            terminal: run?.terminal ?? null,
            waitsOnOwnWork: stop.how === 'idle' && stop.wait !== null,
            // A stall's key holds whether its wait has woken the manager, so later marks of the same wait repeat it.
            needsManager:
              stop.how === 'stalled'
                ? stallWoke.get(workerId) === stop.heldAt
                : (run?.needsManager ?? true),
            refusal: refusal?.reason ?? null,
            liveness: stop.how === 'stalled' ? stop.liveness : undefined,
          });
    const repeatsTheLastReport =
      reportKey !== null &&
      lastReported.get(workerId) === reportKey &&
      !(stop.how === 'stalled' && stop.deadWakes);
    if (repeatsTheLastReport) {
      log(
        `stop report skipped: ${workerTitle} wrote nothing new since its last report`,
      );
      tell(notReported('nothing new since the last report'));
      return;
    }
    const route = deps.sessions.presenterOf(workerId);
    const stopped = {
      rowId: workerId,
      title: workerTitle,
      project: deps.sessions.project(workerId) ?? workerId,
      workflow: flow?.workflow ?? null,
      stage: flow?.stage ?? null,
      replyLines: lastReplyLines(entries, STOP_REPORT_LINES),
      hookLines: hookLines(
        route?.hooks ?? [],
        {
          stop: 'turn-end',
          ownerSessionId: workerId,
          presentIn: managerId,
          how: stop.how === 'rested' ? 'rested' : 'idle',
        },
        log,
      ),
    };
    const textOf = (lines: readonly string[]): string =>
      stopReportText({
        workerTitle,
        workerId,
        project: stopped.project,
        how: stop.how,
        stall: stop.how === 'stalled' ? stop : undefined,
        wait: stop.how === 'idle' ? (stop.wait ?? undefined) : undefined,
        waitEnded: stop.how === 'stalled' ? undefined : stop.waitEnded,
        terminal: terminalOfReport(run),
        refusal: refusal === null ? null : { block: refusal, now: deps.now() },
        flow,
        lines: stopped.replyLines,
        hookLines: stopped.hookLines,
        factLines: lines,
      });
    const notSent = (reason: string): void => {
      log(`stop report not sent to ${managerTitle}: ${reason}`);
      forgetReportKey(workerId, reportKey);
      // A wake that never reached the manager leaves the wait free to wake it at a later mark.
      if (stop.how === 'stalled' && stop.wakes) {
        stallWoke.delete(workerId);
      }
      if (stop.how === 'stalled' && stop.deadWakes) {
        deadWoke.delete(workerId);
      }
      tell(notReported(reason));
    };
    if (reportKey !== null) {
      lastReported.set(workerId, reportKey);
    }
    log(`stop report: ${workerTitle} → ${managerTitle}`);
    if (turnRead === null) {
      const data = stopEvent(stop, { ...stopped, ...NO_FACTS }, run, refusal);
      sendEvent(
        deps.mailbox,
        managerId,
        textOf(mailLines(run?.mailNotRead ?? null)),
        data,
        notSent,
        () => tell({ line: data.kind }),
      );
      return;
    }
    const { read, gate, earlier, isCurrent } = turnRead;
    const { facts } = read;
    const endsTheRun = stop.how === 'idle' && stop.wait === null;
    const flag = stopFlagOf(facts, gate);
    const flagged = endsTheRun
      ? streakAfter(earlier.flagged, flag)
      : earlier.flagged;
    const lines = factLines({
      read,
      mailNotRead: run?.mailNotRead ?? null,
      gate,
      flagged,
    });
    sendEvent(
      deps.mailbox,
      managerId,
      textOf(lines),
      stopEvent(stop, { ...stopped, facts, gate, flagged }, run, refusal),
      notSent,
      () => {
        tell({ factLines: lines, flagged: flag });
        if (!isCurrent()) {
          return;
        }
        if (facts !== null) {
          stopHeads.set(workerId, headsAfter(earlier.heads, facts));
        }
        if (!endsTheRun) {
          return;
        }
        reported.set(workerId, {
          heads:
            facts === null ? earlier.heads : headsAfter(earlier.heads, facts),
          flagged,
        });
        deps.gate.eventSent(workerId, gate);
      },
    );
  }

  // The worker's main agent's mail to its manager in the run from `runStart` (`sentToManager`), waited on for
  // `FACTS_WAIT_MS`.
  async function readSent(
    workerId: string,
    workerTitle: string,
    managerId: string,
    runStart: RunStart,
  ): Promise<MailRead> {
    const notRead = (reason: string): MailRead => {
      log(`stop report: mail of ${workerTitle} not read: ${reason}`);
      return { sent: [], notRead: reason };
    };
    try {
      const mail = await withinDeadline(
        deps.mailbox.messagesOf(managerId, deps.now()),
        deps.timers,
        FACTS_WAIT_MS,
      );
      if (mail === TIMED_OUT) {
        return notRead('timed out');
      }
      return {
        sent: sentToManager(mail, workerId, managerId, runStart),
        notRead: null,
      };
    } catch (error) {
      return notRead(errorText(error));
    }
  }

  async function readOpenWork(
    workerId: string,
    workerTitle: string,
  ): Promise<boolean> {
    const notRead = (reason: string): boolean => {
      log(`stop report: open work of ${workerTitle} not read: ${reason}`);
      return false;
    };
    try {
      const hasOpenWork = await withinDeadline(
        deps.hasOpenWork(workerId),
        deps.timers,
        FACTS_WAIT_MS,
      );
      return hasOpenWork === TIMED_OUT ? notRead('timed out') : hasOpenWork;
    } catch (error) {
      return notRead(errorText(error));
    }
  }

  // The worker's facts since `heads`, waited on for `FACTS_WAIT_MS`, or why the read timed out or failed.
  async function readFacts(
    workerId: string,
    workerTitle: string,
    heads: ReadonlyMap<string, string>,
  ): Promise<FactsRead> {
    try {
      const read = await withinDeadline(
        deps.factsOf(workerId, heads),
        deps.timers,
        FACTS_WAIT_MS,
      );
      if (read === TIMED_OUT) {
        log(`stop report: facts of ${workerTitle} timed out`);
        return { facts: null, notRead: 'timed out' };
      }
      return { facts: read, notRead: null };
    } catch (error) {
      const reason = errorText(error);
      log(`stop report: facts of ${workerTitle} not read: ${reason}`);
      return { facts: null, notRead: reason };
    }
  }

  // Whether the worker's flow is held for `managerId`'s review.
  function isHeldForItsManager(workerId: string, managerId: string): boolean {
    const flow = deps.flows.get(workerId);
    return (
      flow !== undefined &&
      isHeldForReview(flow) &&
      flow.review?.reviewer === managerId
    );
  }

  // Counts the finished turn's stop as reported while the worker is held for its manager's review, as the silent stop
  // it would be with `wait`, so it is not sent once the hold ends.
  function skipHeldStop(
    workerId: string,
    managerId: string,
    wait: StopWait | null,
    tell: Tell,
  ): void {
    lastReported.set(
      workerId,
      reportKeyOf(deps, workerId, managerId, {
        how: 'idle',
        terminal: null,
        waitsOnOwnWork: wait !== null,
        needsManager: wait === null,
        refusal: null,
      }),
    );
    log(`stop report skipped: ${deps.title(workerId)} held for review`);
    tell(notReported('held for review'));
  }

  // At a stall mark: a worker that owns an open form, or is held for its manager's review, is left be, its timer not
  // armed again and the held one's stop counted as reported; a worker in a turn is left to that turn's end, and one
  // still waiting gets its manager a stall event, the timer armed for the next mark either way; a wait that ended with
  // no turn after it is the worker's real stop, sent as a finished turn of the last run that says so, or as its process
  // end when the process has ended.
  function stallTimeReached(workerId: string, heldAt: number): void {
    clearStallTimer(workerId);
    const managerId = managerOf(workerId);
    if (managerId === undefined) {
      return;
    }
    if (ownsOpenForm(deps.held, deps.sessions, workerId)) {
      log(`stop report skipped: ${deps.title(workerId)} owns an open form`);
      return;
    }
    if (isHeldForItsManager(workerId, managerId)) {
      skipHeldStop(workerId, managerId, waitOf(workerId), NO_TELL);
      return;
    }
    const info = deps.chatSessions.get(workerId);
    if (info !== undefined && info.activity !== 'idle') {
      armStallTimer(workerId, heldAt);
      return;
    }
    const backgroundRunning = info?.background ?? 0;
    if (backgroundRunning === 0) {
      void report(workerId, managerId, endedWaitStop(info), NO_TELL, heldAt);
      return;
    }
    const minutes = Math.round((deps.now() - heldAt) / MS_PER_MINUTE);
    void report(
      workerId,
      managerId,
      {
        how: 'stalled',
        minutes,
        running: backgroundRunning,
        heldAt,
        wakes: false,
        deadWakes: false,
        liveness: 'running',
        items: [],
      },
      NO_TELL,
    );
    armStallTimer(workerId, heldAt);
  }

  function endedWaitStop(info: ChatSessionInfo | undefined): EndedWaitStop {
    if (info?.running === true) {
      return { how: 'idle', wait: null, waitEnded: true };
    }
    return info?.userStopped === true
      ? { how: 'rested', midTurn: false }
      : { how: 'rested', midTurn: false, waitEnded: true };
  }

  function armStallTimer(workerId: string, heldAt: number): void {
    const minutes = deps.stallMinutes();
    if (minutes <= 0) {
      return;
    }
    const handle = deps.timers.set(() => {
      if (endedWaitTimers.has(workerId)) {
        armStallTimer(workerId, heldAt);
        return;
      }
      stallTimeReached(workerId, heldAt);
    }, minutes * MS_PER_MINUTE);
    stallTimers.set(workerId, { handle, heldAt });
  }

  function endedWaitReached(workerId: string): void {
    const timer = stallTimers.get(workerId);
    if (timer !== undefined) {
      stallTimeReached(workerId, timer.heldAt);
    }
  }

  // What a finished turn waits on: the worker's own running work; null when there is none.
  function waitOf(workerId: string): StopWait | null {
    const backgroundRunning = deps.chatSessions.get(workerId)?.background ?? 0;
    return backgroundRunning > 0
      ? { on: 'own-work', running: backgroundRunning }
      : null;
  }

  // A finished turn's stop, decided on the worker's flow as it stands and its manager read now: a worker unlinked while
  // its turn's end settled has none.
  function decideFinishedTurn(workerId: string, tell: Tell): void {
    const managerId = managerOf(workerId);
    if (managerId === undefined) {
      clearStallTimer(workerId);
      tell(notReported('unlinked'));
      return;
    }
    const wait = waitOf(workerId);
    if (isHeldForItsManager(workerId, managerId)) {
      clearStallTimer(workerId);
      skipHeldStop(workerId, managerId, wait, tell);
      return;
    }
    if (wait === null) {
      clearStallTimer(workerId);
    } else if (!stallTimers.has(workerId)) {
      armStallTimer(workerId, deps.now());
    }
    if (wait !== null) {
      deadWoke.delete(workerId);
      void deps.waitedWork.look(workerId);
    }
    void report(workerId, managerId, { how: 'idle', wait }, tell);
  }

  const flowsHeard = deps.flows.on((workerId) => {
    const settleWait = settleWaits.get(workerId);
    const isSettled =
      settleWait !== undefined &&
      !settleWait.afterCompaction &&
      isTurnSettled(deps.flows, workerId);
    if (isSettled) {
      dropSettleWait(workerId);
      decideFinishedTurn(workerId, settleWait.tell);
    }
  });

  const chatHeard = deps.chatSessions.on((workerId, info) => {
    // A process that ends at idle starts no turn and ends none.
    const isWaitMoot =
      info?.running !== true &&
      settleWaits.get(workerId)?.afterCompaction === true;
    if (isWaitMoot) {
      dropSettleWait(workerId);
    }
    const hasWaitEnded =
      stallTimers.has(workerId) &&
      info?.activity === 'idle' &&
      info.background === 0;
    if (!hasWaitEnded) {
      clearEndedWaitTimer(workerId);
    } else {
      armEndedWaitTimer(workerId);
    }
  });

  return {
    started(workerId) {
      running.add(workerId);
      if (settleWaits.get(workerId)?.afterCompaction === true) {
        dropSettleWait(workerId);
      }
    },
    finished({ sessionId: workerId, how, turn, compactionOnly }) {
      dropSettleWait(workerId);
      const midTurn = running.delete(workerId);
      const tell = tellOf(workerId, how === 'rested' ? null : turn);
      const managerId = managerOf(workerId);
      if (managerId === undefined) {
        clearStallTimer(workerId);
        tell(notReported('unlinked'));
        return;
      }
      if (how === 'rested') {
        clearStallTimer(workerId);
        void report(workerId, managerId, { how: 'rested', midTurn }, tell);
        return;
      }
      // What the worker waited on may have ended while it compacted: the turn that end starts is still to come, so the
      // settle time decides, as it does for a wait that ends at idle.
      if (compactionOnly && waitOf(workerId) === null) {
        if (stallTimers.has(workerId)) {
          armEndedWaitTimer(workerId);
        } else {
          armSettleWait(workerId, NO_TELL, true);
        }
        tell(notReported('only compacted'));
        return;
      }
      if (isTurnSettled(deps.flows, workerId)) {
        decideFinishedTurn(workerId, tell);
        return;
      }
      armSettleWait(workerId, tell, false);
    },
    forget(workerId) {
      dropSettleWait(workerId);
      clearStallTimer(workerId);
      lastReported.delete(workerId);
      reported.delete(workerId);
      stopHeads.delete(workerId);
      stallWoke.delete(workerId);
      deadWoke.delete(workerId);
      running.delete(workerId);
      generations.set(workerId, (generations.get(workerId) ?? 0) + 1);
    },
    dispose() {
      isDisposed = true;
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
      for (const workerId of [...settleWaits.keys()]) {
        dropSettleWait(workerId);
      }
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
      for (const workerId of [...stallTimers.keys()]) {
        clearStallTimer(workerId);
      }
      flowsHeard.dispose();
      chatHeard.dispose();
    },
  };
}
