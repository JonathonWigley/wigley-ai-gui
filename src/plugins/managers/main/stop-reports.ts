import {
  type ChatEntry,
  MAIN_AGENT_ID,
  type MessageNotice,
} from '../../../contracts/agent';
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

type AssistantEntry = Extract<ChatEntry, { kind: 'assistant' }>;

// The last `count` non-empty lines of the session's own agent's last reply, each without trailing white space and
// cut to `STOP_REPORT_LINE_MAX` code points; [] when the main agent wrote no reply.
export function lastReplyLines(
  entries: readonly ChatEntry[],
  count: number,
): string[] {
  const reply = entries.findLast(
    (entry): entry is AssistantEntry =>
      entry.kind === 'assistant' && entry.agentId === MAIN_AGENT_ID,
  );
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
function stopWords(how: 'idle' | 'rested'): string {
  return how === 'idle' ? 'finished its turn' : 'its process ended';
}

// The message a manager gets when its worker stops, the `turn-end` hand-off: the worker, its workflow, its last reply
// and the `turn-end` hooks' lines; the managing-workers skill reads its wording.
export function stopReportText(report: {
  workerTitle: string;
  workerId: string;
  project: string;
  how: 'idle' | 'rested';
  flow: Pick<SessionFlow, 'workflow' | 'stage'> | null;
  lines: readonly string[];
  hookLines: readonly string[];
}): string {
  const how = stopWords(report.how);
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
  log: PluginLog;
}

// Sends a worker's manager a report each time the worker's turn finishes or its process ends, by `sendIntoTurn`,
// else `send`, with the `turn-end` lines of the worker's presenter route and a `stopped` notice, one per report;
// skips a manager that is not running and a worker that owns an open form, held or shown.
export function createStopReports(deps: StopReportsDeps): {
  finished(event: { sessionId: string; how: 'idle' | 'rested' }): void;
} {
  const { chat, log } = deps;
  // Reports made so far, so two in one millisecond keep two notice ids.
  let reportCount = 0;

  return {
    finished({ sessionId: workerId, how }) {
      const state = deps.state();
      if (!Object.hasOwn(state.workers, workerId)) {
        return;
      }
      const managerId = state.workers[workerId];
      const managerTitle = deps.title(managerId);
      if (deps.chatSessions.get(managerId)?.running !== true) {
        log(`stop report skipped: ${managerTitle} is not running`);
        return;
      }
      const workerTitle = deps.title(workerId);
      if (ownsOpenForm(deps.held, deps.sessions, workerId)) {
        log(`stop report skipped: ${workerTitle} owns an open form`);
        return;
      }
      const flow = deps.flows.get(workerId) ?? null;
      const route = deps.sessions.presenterOf(workerId);
      const text = stopReportText({
        workerTitle,
        workerId,
        project: deps.sessions.project(workerId) ?? workerId,
        how,
        flow,
        lines: lastReplyLines(deps.entries.get(workerId), STOP_REPORT_LINES),
        hookLines: hookLines(
          route?.hooks ?? [],
          {
            stop: 'turn-end',
            ownerSessionId: workerId,
            presentIn: managerId,
            how,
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
      log(`stop report: ${workerTitle} → ${managerTitle}`);
      sendIntoTurnOrSend(
        chat,
        managerId,
        text,
        (reason) => log(`stop report not sent to ${managerTitle}: ${reason}`),
        notice,
      );
    },
  };
}
