import {
  type ChatEntry,
  MAIN_AGENT_ID,
  type UserMessage,
} from '../../../contracts/agent';
import type { PluginLog } from '../../../contracts/log';
import type { KeyedSlotReader, ListSlotReader } from '../../../contracts/state';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { errorText } from '../../../shared/error-text';
import { hookLines } from '../../../shared/presenter-hooks';
import type { ChatMainExports, ChatSessionInfo } from '../../chat/contract';
import type { HeldRound } from '../../forms/contract';
import type { SessionsMainExports } from '../../sessions/contract';
import type { SessionFlow } from '../../workflow/contract';
import type { ManagersState } from '../contract';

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
  const how = report.how === 'idle' ? 'finished its turn' : 'its process ended';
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
  log: PluginLog;
}

// Sends a worker's manager a report each time the worker's turn finishes or its process ends, by `sendIntoTurn`,
// else `send`, with the `turn-end` lines of the worker's presenter route; skips a manager that is not running and a
// worker that owns an open form, held or shown.
export function createStopReports(deps: StopReportsDeps): {
  finished(event: { sessionId: string; how: 'idle' | 'rested' }): void;
} {
  const { chat, log } = deps;

  const ownsOpenForm = (workerId: string): boolean => {
    const holdsRound = (deps.held.get(workerId)?.length ?? 0) > 0;
    const showsForm = deps.sessions.closeRefusal(workerId) !== null;
    return holdsRound || showsForm;
  };

  // A rejection of `sendIntoTurn` ends the report: no `send` follows.
  const sendReport = (managerId: string, text: string): void => {
    const message: UserMessage = { text, images: [] };
    chat
      .sendIntoTurn(managerId, message)
      .then((joined) => (joined ? undefined : chat.send(managerId, message)))
      .catch((error: unknown) =>
        log(
          `stop report not sent to ${deps.title(managerId)}: ${errorText(error)}`,
        ),
      );
  };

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
      if (ownsOpenForm(workerId)) {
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
      log(`stop report: ${workerTitle} → ${managerTitle}`);
      sendReport(managerId, text);
    },
  };
}
