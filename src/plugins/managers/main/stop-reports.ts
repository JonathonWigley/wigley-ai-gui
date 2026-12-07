import { type ChatEntry, MAIN_AGENT_ID } from '../../../contracts/agent';
import type { Timers } from '../../../contracts/ambient';
import type { PluginLog } from '../../../contracts/log';
import type { KeyedSlotReader, ListSlotReader } from '../../../contracts/state';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { hookLines } from '../../../shared/presenter-hooks';
import type { ChatSessionInfo } from '../../chat/contract';
import type { HeldRound } from '../../forms/contract';
import type {
  EventData,
  MailboxMainExports,
  StoppedWorker,
} from '../../mailbox/contract';
import type { SessionsMainExports } from '../../sessions/contract';
import { isHeldForReview, type SessionFlow } from '../../workflow/contract';
import type { ManagersState } from '../contract';
import { ownsOpenForm } from './owns-open-form';
import { sendEvent } from './send-event';

// The most lines of a worker's last reply a stop report quotes.
export const STOP_REPORT_LINES = 6;

// The most code points of one quoted line.
const STOP_REPORT_LINE_MAX = 200;

const MS_PER_MINUTE = 60_000;

// The longest a finished turn's report waits for the worker's flow to fold the turn's end; it must stay above workflow's plan-read wait limit.
export const STOP_REPORT_SETTLE_MS = 6_000;

type AssistantEntry = Extract<ChatEntry, { kind: 'assistant' }>;

// How a worker stopped: its turn ended, its process ended, or it has waited on its own subagents or background tasks
// past the stall time.
export type StopHow = 'idle' | 'rested' | 'stalled';

// What a finished turn waits on when its manager need not act: an open form of the worker's own, or `running` of its
// own subagents or background tasks.
export type StopWait =
  | { on: 'open-form' }
  | { on: 'own-work'; running: number };

// One stop a report tells: a finished turn, with what it still waits on or null when it needs the manager, a process
// end, or a stall mark with how long the worker has waited and on how many of its own subagents or tasks.
type Stop =
  | { how: 'idle'; wait: StopWait | null }
  | { how: 'rested' }
  | { how: 'stalled'; minutes: number; running: number };

// A stop compared with the worker's last report: every stop but a process end, which always sends.
type RepeatableStop = Exclude<Stop, { how: 'rested' }>;

// What a stop is compared by, so the same stop is not reported twice: its manager, how it stopped, the worker's stage,
// last reply and last message sent to it, and whether it needs the manager.
function reportKeyOf(
  deps: Pick<StopReportsDeps, 'entries' | 'flows'>,
  workerId: string,
  managerId: string,
  stop: RepeatableStop,
): string {
  const entries = deps.entries.get(workerId);
  const needsManager = stop.how !== 'idle' || stop.wait === null;
  return JSON.stringify([
    managerId,
    stop.how,
    deps.flows.get(workerId)?.stage ?? '',
    lastMainReply(entries)?.id ?? '',
    lastUserEntryId(entries),
    needsManager,
  ]);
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

// The line a stall report adds: how long the worker has waited and on how many of its own subagents or tasks.
function stallLine(stall: { minutes: number; running: number }): string {
  return `It finished its turn ${stall.minutes} minutes ago and still waits on ${waitedOnWork(stall.running)}.`;
}

// The line a finished turn that needs no manager adds: what it still waits on.
function waitLine(wait: StopWait): string {
  return wait.on === 'open-form'
    ? 'It waits on an open form of its own.'
    : `It still waits on ${waitedOnWork(wait.running)}.`;
}

// `count` of the worker's own subagents or background tasks, in words.
function waitedOnWork(count: number): string {
  return count === 1
    ? '1 subagent or background task of its own'
    : `${count} subagents or background tasks of its own`;
}

// The message a manager gets when its worker stops, the `turn-end` hand-off: the worker, its workflow, its last reply
// and the `turn-end` hooks' lines; a stall report also says how long the worker has waited, and a finished turn that
// needs no manager what it still waits on. The pinned manager rules read its wording.
export function stopReportText(report: {
  workerTitle: string;
  workerId: string;
  project: string;
  how: StopHow;
  stall?: { minutes: number; running: number };
  wait?: StopWait;
  flow: Pick<SessionFlow, 'workflow' | 'stage'> | null;
  lines: readonly string[];
  hookLines: readonly string[];
}): string {
  const how = stopWords(report.how);
  const stallLines =
    report.stall === undefined ? [] : [stallLine(report.stall)];
  const waitLines = report.wait === undefined ? [] : [waitLine(report.wait)];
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
    ...stallLines,
    ...waitLines,
    ...flowLines,
    ...replyLines,
    ...report.hookLines,
  ].join('\n');
}

// The mailbox event a stop sends about `worker`.
function stopEvent(stop: Stop, worker: StoppedWorker): EventData {
  switch (stop.how) {
    case 'idle':
      return {
        kind: 'worker-stopped',
        worker,
        needsManager: stop.wait === null,
        waitingOn: stop.wait?.on ?? null,
      };
    case 'rested':
      return { kind: 'worker-ended', worker };
    case 'stalled':
      return {
        kind: 'worker-stalled',
        worker,
        minutes: stop.minutes,
        running: stop.running,
      };
  }
}

export interface StopReportsDeps {
  // The real state, the demo step's links left out.
  state(): ManagersState;
  mailbox: Pick<MailboxMainExports, 'send'>;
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
  log: PluginLog;
}

// Sends a worker's manager a stop event through the mailbox each time the worker's turn finishes or its process ends,
// with the `turn-end` lines of the worker's presenter route; the mailbox starts or waits for the manager as its state
// asks. A finished turn that needs the manager is a `worker-stopped` that needs it; one while the worker owns an open
// form, held or shown, or while its own subagents or background tasks still run, is a `worker-stopped` that needs no
// manager, naming what it waits on, which the mailbox only records; a process end is always a `worker-ended`. A
// `worker-stopped` or `worker-stalled` that would repeat the worker's last one to that manager (the same stop, stage,
// last reply, last message sent to it and need of the manager) is dropped. A wait on the worker's own work starts a
// clock at its first held end, which runs across later held turns: at each `stallMinutes` mark a worker idle and still
// waiting sends a `worker-stalled`, one that owns an open form or is held for its manager's review is left be with no
// next mark, and a wait found ended there sends the `worker-stopped` that needs the manager. A finished turn is decided
// once the worker's flow folds its end, or after `STOP_REPORT_SETTLE_MS` on the flow as it stands. A flow held for its
// own manager's review sends nothing, at a turn end or a stall mark, since the hold's hand-off already reached the
// manager, and counts as reported, so the same stop is not sent once the hold ends.
export function createStopReports(deps: StopReportsDeps): {
  finished(event: { sessionId: string; how: 'idle' | 'rested' }): void;
  forget(sessionId: string): void;
  dispose(): void;
} {
  const { log } = deps;
  // Each waiting worker's stall timer and the clock's ms when its wait began, by worker row id.
  const stallTimers = new Map<string, { handle: number; heldAt: number }>();
  // What each worker's last sent `worker-stopped` or `worker-stalled` said, by worker row id, so the same one is not
  // sent twice.
  const lastReported = new Map<string, string>();
  // The fallback timer of each finished turn that waits for its flow to settle, by worker row id.
  const settleWaits = new Map<string, number>();

  function dropSettleWait(workerId: string): void {
    const handle = settleWaits.get(workerId);
    if (handle !== undefined) {
      deps.timers.clear(handle);
      settleWaits.delete(workerId);
    }
  }

  function clearStallTimer(workerId: string): void {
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

  function report(workerId: string, managerId: string, stop: Stop): void {
    const workerTitle = deps.title(workerId);
    const managerTitle = deps.title(managerId);
    const flow = deps.flows.get(workerId) ?? null;
    const entries = deps.entries.get(workerId);
    const reportKey =
      stop.how === 'rested'
        ? null
        : reportKeyOf(deps, workerId, managerId, stop);
    const repeatsTheLastReport =
      reportKey !== null && lastReported.get(workerId) === reportKey;
    if (repeatsTheLastReport) {
      log(
        `stop report skipped: ${workerTitle} wrote nothing new since its last report`,
      );
      return;
    }
    const route = deps.sessions.presenterOf(workerId);
    const worker: StoppedWorker = {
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
    const text = stopReportText({
      workerTitle,
      workerId,
      project: worker.project,
      how: stop.how,
      stall: stop.how === 'stalled' ? stop : undefined,
      wait: stop.how === 'idle' ? (stop.wait ?? undefined) : undefined,
      flow,
      lines: worker.replyLines,
      hookLines: worker.hookLines,
    });
    if (reportKey !== null) {
      lastReported.set(workerId, reportKey);
    }
    log(`stop report: ${workerTitle} → ${managerTitle}`);
    sendEvent(
      deps.mailbox,
      managerId,
      text,
      stopEvent(stop, worker),
      (reason) => {
        log(`stop report not sent to ${managerTitle}: ${reason}`);
        if (reportKey !== null && lastReported.get(workerId) === reportKey) {
          lastReported.delete(workerId);
        }
      },
    );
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

  // Counts `stop` as reported while the worker is held for its manager's review, so it is not sent once the hold ends.
  function skipHeldStop(
    workerId: string,
    managerId: string,
    stop: RepeatableStop,
  ): void {
    lastReported.set(workerId, reportKeyOf(deps, workerId, managerId, stop));
    log(`stop report skipped: ${deps.title(workerId)} held for review`);
  }

  // At a stall mark: a worker that owns an open form, or is held for its manager's review, is left be, its timer not
  // armed again and the held one's stop counted as reported; a worker in a turn is left to that turn's end, and one
  // still waiting gets its manager a stall event, the timer armed for the next mark either way; a wait that ended with
  // no turn after it is the worker's real stop, sent as a finished turn that needs the manager.
  function stallTimeReached(workerId: string, heldAt: number): void {
    stallTimers.delete(workerId);
    const managerId = managerOf(workerId);
    if (managerId === undefined) {
      return;
    }
    if (ownsOpenForm(deps.held, deps.sessions, workerId)) {
      log(`stop report skipped: ${deps.title(workerId)} owns an open form`);
      return;
    }
    if (isHeldForItsManager(workerId, managerId)) {
      skipHeldStop(workerId, managerId, {
        how: 'idle',
        wait: waitOf(workerId),
      });
      return;
    }
    const info = deps.chatSessions.get(workerId);
    if (info !== undefined && info.activity !== 'idle') {
      armStallTimer(workerId, heldAt);
      return;
    }
    const running = info?.background ?? 0;
    if (running === 0) {
      report(workerId, managerId, { how: 'idle', wait: null });
      return;
    }
    const minutes = Math.round((deps.now() - heldAt) / MS_PER_MINUTE);
    report(workerId, managerId, { how: 'stalled', minutes, running });
    armStallTimer(workerId, heldAt);
  }

  function armStallTimer(workerId: string, heldAt: number): void {
    const minutes = deps.stallMinutes();
    if (minutes <= 0) {
      return;
    }
    const handle = deps.timers.set(
      () => stallTimeReached(workerId, heldAt),
      minutes * MS_PER_MINUTE,
    );
    stallTimers.set(workerId, { handle, heldAt });
  }

  // What a finished turn waits on: an open form first, then the worker's own running work; null when it needs the
  // manager.
  function waitOf(workerId: string): StopWait | null {
    if (ownsOpenForm(deps.held, deps.sessions, workerId)) {
      return { on: 'open-form' };
    }
    const running = deps.chatSessions.get(workerId)?.background ?? 0;
    return running > 0 ? { on: 'own-work', running } : null;
  }

  // A finished turn's stop, decided on the worker's flow as it stands and its manager read now: a worker unlinked while
  // its turn's end settled has none.
  function decideFinishedTurn(workerId: string): void {
    const managerId = managerOf(workerId);
    if (managerId === undefined) {
      clearStallTimer(workerId);
      return;
    }
    const stop: RepeatableStop = { how: 'idle', wait: waitOf(workerId) };
    if (isHeldForItsManager(workerId, managerId)) {
      clearStallTimer(workerId);
      skipHeldStop(workerId, managerId, stop);
      return;
    }
    if (stop.wait?.on !== 'own-work') {
      clearStallTimer(workerId);
    } else if (!stallTimers.has(workerId)) {
      armStallTimer(workerId, deps.now());
    }
    report(workerId, managerId, stop);
  }

  const flowsHeard = deps.flows.on((workerId) => {
    if (settleWaits.has(workerId) && isTurnSettled(deps.flows, workerId)) {
      dropSettleWait(workerId);
      decideFinishedTurn(workerId);
    }
  });

  return {
    finished({ sessionId: workerId, how }) {
      dropSettleWait(workerId);
      const managerId = managerOf(workerId);
      if (managerId === undefined) {
        clearStallTimer(workerId);
        return;
      }
      if (how === 'rested') {
        clearStallTimer(workerId);
        report(workerId, managerId, { how: 'rested' });
        return;
      }
      if (isTurnSettled(deps.flows, workerId)) {
        decideFinishedTurn(workerId);
        return;
      }
      const handle = deps.timers.set(() => {
        settleWaits.delete(workerId);
        decideFinishedTurn(workerId);
      }, STOP_REPORT_SETTLE_MS);
      settleWaits.set(workerId, handle);
    },
    forget(workerId) {
      dropSettleWait(workerId);
      clearStallTimer(workerId);
      lastReported.delete(workerId);
    },
    dispose() {
      for (const workerId of [...settleWaits.keys()]) {
        dropSettleWait(workerId);
      }
      for (const workerId of [...stallTimers.keys()]) {
        clearStallTimer(workerId);
      }
      flowsHeard.dispose();
    },
  };
}
