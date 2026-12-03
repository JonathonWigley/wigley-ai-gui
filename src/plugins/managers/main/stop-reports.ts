import {
  type ChatEntry,
  MAIN_AGENT_ID,
  type MessageNotice,
} from '../../../contracts/agent';
import type { Timers } from '../../../contracts/ambient';
import type { PluginLog } from '../../../contracts/log';
import type { KeyedSlotReader, ListSlotReader } from '../../../contracts/state';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { hookLines } from '../../../shared/presenter-hooks';
import type { ChatMainExports, ChatSessionInfo } from '../../chat/contract';
import type { HeldRound } from '../../forms/contract';
import type { SessionsMainExports } from '../../sessions/contract';
import type { SessionFlow } from '../../workflow/contract';
import type { ManagersState } from '../contract';
import { ownsOpenForm } from './owns-open-form';
import { sendIntoTurnOrSend } from './send-into-turn-or-send';

// The most lines of a worker's last reply a stop report quotes.
export const STOP_REPORT_LINES = 6;

// The most code points of one quoted line.
const STOP_REPORT_LINE_MAX = 200;

const MS_PER_MINUTE = 60_000;

type AssistantEntry = Extract<ChatEntry, { kind: 'assistant' }>;

// How a worker stopped: its turn ended, its process ended, or it has waited on its own subagents or background tasks
// past the stall time.
export type StopHow = 'idle' | 'rested' | 'stalled';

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

// How a worker stopped, in the words its report and the report's notice use.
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

// `count` of the worker's own subagents or background tasks, in words.
function waitedOnWork(count: number): string {
  return count === 1
    ? '1 subagent or background task of its own'
    : `${count} subagents or background tasks of its own`;
}

// The message a manager gets when its worker stops, the `turn-end` hand-off: the worker, its workflow, its last reply
// and the `turn-end` hooks' lines; a stall report also says how long the worker has waited. The managing-workers skill
// reads its wording.
export function stopReportText(report: {
  workerTitle: string;
  workerId: string;
  project: string;
  how: StopHow;
  stall?: { minutes: number; running: number };
  flow: Pick<SessionFlow, 'workflow' | 'stage'> | null;
  lines: readonly string[];
  hookLines: readonly string[];
}): string {
  const how = stopWords(report.how);
  const stallLines =
    report.stall === undefined ? [] : [stallLine(report.stall)];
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
    ...flowLines,
    ...replyLines,
    ...report.hookLines,
  ].join('\n');
}

export interface StopReportsDeps {
  // The real state, the demo step's links left out.
  state(): ManagersState;
  chat: Pick<ChatMainExports, 'send' | 'sendIntoTurn'>;
  chatSessions: KeyedSlotReader<ChatSessionInfo>;
  entries: ListSlotReader<ChatEntry>;
  held: KeyedSlotReader<readonly HeldRound[]>;
  flows: KeyedSlotReader<SessionFlow>;
  sessions: Pick<
    SessionsMainExports,
    'closeRefusal' | 'project' | 'presenterOf'
  >;
  title(rowId: string): string;
  // The clock's epoch ms, read into each report's notice id.
  now(): number;
  timers: Timers;
  // The `stallMinutes` setting: how long a worker may wait on its own subagents or background tasks before its
  // manager hears of it; 0 for never.
  stallMinutes(): number;
  log: PluginLog;
}

// Sends a worker's manager a report each time the worker's turn finishes or its process ends, by `sendIntoTurn`,
// else `send`, with the `turn-end` lines of the worker's presenter route and a `stopped` notice, one per report;
// skips a manager that is not running, a worker that owns an open form, held or shown, and a turn-end report that
// would repeat the worker's last one to that manager (the same stop, stage, last reply and last message sent to it).
// A turn that ends while the worker's own subagents or background tasks still run sends nothing: that wait ends in
// another turn, whose end reports. The wait's clock starts at its first held end and runs across later held turns: at
// each `stallMinutes` mark a worker idle and still waiting sends a stall report, the repeats dropped, and a wait found
// ended there sends the finished-turn report.
export function createStopReports(deps: StopReportsDeps): {
  finished(event: { sessionId: string; how: 'idle' | 'rested' }): void;
  forget(sessionId: string): void;
} {
  const { chat, log } = deps;
  // Reports made so far, so two in one millisecond keep two notice ids.
  let reportCount = 0;
  // Each waiting worker's stall timer and the clock's ms when its wait began, by worker row id.
  const stallTimers = new Map<string, { handle: number; heldAt: number }>();
  // What each worker's last sent turn-end report said, by worker row id, so the same report is not sent twice.
  const lastReported = new Map<string, string>();

  function clearStallTimer(workerId: string): void {
    const timer = stallTimers.get(workerId);
    if (timer !== undefined) {
      deps.timers.clear(timer.handle);
      stallTimers.delete(workerId);
    }
  }

  // The worker's manager when a report to it may go now; undefined, logged, when the worker is no longer a worker,
  // its manager is not running or it owns an open form.
  function reportableManager(workerId: string): string | undefined {
    const state = deps.state();
    if (!Object.hasOwn(state.workers, workerId)) {
      return undefined;
    }
    const managerId = state.workers[workerId];
    if (deps.chatSessions.get(managerId)?.running !== true) {
      log(`stop report skipped: ${deps.title(managerId)} is not running`);
      return undefined;
    }
    if (ownsOpenForm(deps.held, deps.sessions, workerId)) {
      log(`stop report skipped: ${deps.title(workerId)} owns an open form`);
      return undefined;
    }
    return managerId;
  }

  function report(
    workerId: string,
    managerId: string,
    how: StopHow,
    stall?: { minutes: number; running: number },
  ): void {
    const workerTitle = deps.title(workerId);
    const managerTitle = deps.title(managerId);
    const flow = deps.flows.get(workerId) ?? null;
    const entries = deps.entries.get(workerId);
    const sameAs = [
      managerId,
      how,
      flow?.stage ?? '',
      lastMainReply(entries)?.id ?? '',
      lastUserEntryId(entries),
    ];
    const reportKey = JSON.stringify(sameAs);
    const repeatsTheLastReport =
      how !== 'rested' && lastReported.get(workerId) === reportKey;
    if (repeatsTheLastReport) {
      log(
        `stop report skipped: ${workerTitle} wrote nothing new since its last report`,
      );
      return;
    }
    const route = deps.sessions.presenterOf(workerId);
    const text = stopReportText({
      workerTitle,
      workerId,
      project: deps.sessions.project(workerId) ?? workerId,
      how,
      stall,
      flow,
      lines: lastReplyLines(entries, STOP_REPORT_LINES),
      hookLines: hookLines(
        route?.hooks ?? [],
        {
          stop: 'turn-end',
          ownerSessionId: workerId,
          presentIn: managerId,
          how: how === 'rested' ? 'rested' : 'idle',
        },
        log,
      ),
    });
    const notice: MessageNotice = {
      id: `stop:${workerId}:${deps.now()}:${reportCount++}`,
      from: workerTitle,
      kind: 'stopped',
      summary: stopWords(how),
    };
    if (how !== 'rested') {
      lastReported.set(workerId, reportKey);
    }
    log(`stop report: ${workerTitle} → ${managerTitle}`);
    sendIntoTurnOrSend(
      chat,
      managerId,
      text,
      (reason) => {
        log(`stop report not sent to ${managerTitle}: ${reason}`);
        if (lastReported.get(workerId) === reportKey) {
          lastReported.delete(workerId);
        }
      },
      notice,
    );
  }

  // At a stall mark: a worker in a turn is left to that turn's end, and one still waiting gets its manager a stall
  // report, the timer armed for the next mark either way; a wait that ended with no turn after it is the worker's real
  // stop, reported as a finished turn.
  function stallTimeReached(workerId: string, heldAt: number): void {
    stallTimers.delete(workerId);
    const managerId = reportableManager(workerId);
    if (managerId === undefined) {
      return;
    }
    const info = deps.chatSessions.get(workerId);
    if (info !== undefined && info.activity !== 'idle') {
      armStallTimer(workerId, heldAt);
      return;
    }
    const running = info?.background ?? 0;
    if (running === 0) {
      report(workerId, managerId, 'idle');
      return;
    }
    const minutes = Math.round((deps.now() - heldAt) / MS_PER_MINUTE);
    report(workerId, managerId, 'stalled', { minutes, running });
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

  return {
    finished({ sessionId: workerId, how }) {
      const managerId = reportableManager(workerId);
      if (managerId === undefined) {
        clearStallTimer(workerId);
        return;
      }
      const running = deps.chatSessions.get(workerId)?.background ?? 0;
      const waitsOnItsOwnWork = how === 'idle' && running > 0;
      if (!waitsOnItsOwnWork) {
        clearStallTimer(workerId);
        report(workerId, managerId, how);
        return;
      }
      log(
        `stop report held: ${deps.title(workerId)} waits on ${waitedOnWork(running)}`,
      );
      if (!stallTimers.has(workerId)) {
        armStallTimer(workerId, deps.now());
      }
    },
    forget(workerId) {
      clearStallTimer(workerId);
      lastReported.delete(workerId);
    },
  };
}
