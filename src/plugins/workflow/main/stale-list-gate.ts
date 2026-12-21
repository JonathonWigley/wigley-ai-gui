import { type AgentEvent, MAIN_AGENT_ID } from '../../../contracts/agent';
import { type HookHandler, modeOf } from '../../sessions/contract';
import type { SessionFlow } from '../contract';
import type { ChecklistHookReply } from '../declared/checklist-hook';

export const STALE_LIST_GATE_HOOK = 'workflow.staleListGate';

export interface StaleListGateDeps {
  // The checklist hook's `stop` reply, the ledger read again first.
  checklist(sessionId: string): Promise<ChecklistHookReply>;
  flowOf(sessionId: string): SessionFlow | null;
  stageFinishes(flow: SessionFlow): boolean;
  // Whether work in a live turn that started on a finishing stage still waits
  // for its `workResumed` fold.
  pendingResumedWork(sessionId: string): boolean;
  didWork(sessionId: string): boolean;
  formOpen(sessionId: string): boolean;
  // Whether `path` lies in a folder the session works in.
  inWorkFolder(sessionId: string, path: string): boolean;
}

export interface StaleListGate {
  // A live agent event of the session.
  note(sessionId: string, event: AgentEvent): void;
  // Every turn end, whether or not the gate blocked its stops.
  turnFinished(sessionId: string): void;
  forget(sessionId: string): void;
  handler: HookHandler;
}

// The stops in a row the gate blocks before it lets the next one through.
const MAX_NUDGES = 2;

const NO_BLOCK = { remind: false };

type Running = ChecklistHookReply['running'];

// Answers the stale-list Stop hook: a main agent's stop is blocked at most
// `MAX_NUDGES` times in a row while its task list is stale.
export function createStaleListGate(deps: StaleListGateDeps): StaleListGate {
  const nudges = new Map<string, number>();
  // Each session's latest live main-agent write in a work folder, epoch ms.
  const lastWrites = new Map<string, number>();
  // Each session's token, dropped by a forget or turn end mid-judgement.
  const tokens = new Map<string, object>();
  const tokenOf = (sessionId: string) => {
    const token = tokens.get(sessionId) ?? {};
    tokens.set(sessionId, token);
    return token;
  };

  const judge = async (sessionId: string): Promise<string | null> => {
    const reply = await deps.checklist(sessionId);
    const flow = deps.flowOf(sessionId);
    const isJudged =
      flow !== null &&
      reply.tracked &&
      !reply.plan &&
      reply.open > 0 &&
      !deps.formOpen(sessionId) &&
      flow.runningSubagents.length === 0;
    if (!isJudged) {
      return null;
    }
    return staleLine(
      reply,
      deps.stageFinishes(flow) && !deps.pendingResumedWork(sessionId),
      wroteInRun(lastWrites.get(sessionId), flow),
      deps.didWork(sessionId),
    );
  };

  return {
    note(sessionId, event) {
      const isWorkFolderWrite =
        event.type === 'fileWritten' &&
        event.agentId === MAIN_AGENT_ID &&
        deps.inWorkFolder(sessionId, event.path);
      if (isWorkFolderWrite) {
        lastWrites.set(
          sessionId,
          Math.max(event.at, lastWrites.get(sessionId) ?? event.at),
        );
      }
    },
    turnFinished(sessionId) {
      nudges.delete(sessionId);
      tokens.delete(sessionId);
    },
    forget(sessionId) {
      nudges.delete(sessionId);
      lastWrites.delete(sessionId);
      tokens.delete(sessionId);
    },
    handler: async (session, request) => {
      if (modeOf(request) !== 'stop') {
        return NO_BLOCK;
      }
      const token = tokenOf(session.id);
      const line = await judge(session.id);
      if (tokens.get(session.id) !== token) {
        return NO_BLOCK;
      }
      const count = nudges.get(session.id) ?? 0;
      if (line === null || count >= MAX_NUDGES) {
        nudges.delete(session.id);
        return NO_BLOCK;
      }
      nudges.set(session.id, count + 1);
      const blocked = `Stop blocked ${count + 1} of ${MAX_NUDGES} by the stale-list gate.`;
      return { remind: true, text: `${line}\n${blocked}` };
    },
  };
}

// The line of the first stale rule that holds; null when the list is not stale.
function staleLine(
  reply: ChecklistHookReply,
  stageFinishes: boolean,
  didWriteInRun: boolean,
  didWork: boolean,
): string | null {
  if (stageFinishes) {
    return reply.running.length > 0 ? closeLine(reply.running) : null;
  }
  const isAllPending = reply.items.every(
    (item) => !item.done && item.running !== true,
  );
  if (isAllPending && didWriteInRun) {
    return (
      'You wrote files in this run, and every task on your list is still pending. Start the task you are on ' +
      '(`intake task start <id>`) and mark each finished one done (`intake task done <id>`).'
    );
  }
  if (reply.running.length === 0 && didWork) {
    return (
      'No task on your list is running while you work. Start the task you are on (`intake task start <id>`), mark ' +
      'finished ones done, and drop the ones no longer needed.'
    );
  }
  return null;
}

function closeLine(running: Running): string {
  const ids = running.map((entry) => entry.id ?? `#${entry.number}`).join(', ');
  return (
    `Your task list still shows ${ids} running, but this run reached its close. Mark each finished task done ` +
    '(`intake task done <id>`) and drop the rest (`intake task drop <id> --why <reason>`).'
  );
}

// Whether the main agent's latest write falls in the flow's current run; any
// write when no run switch is recorded.
function wroteInRun(lastWrite: number | undefined, flow: SessionFlow): boolean {
  if (lastWrite === undefined) {
    return false;
  }
  return flow.runStart === null || lastWrite >= flow.runStart.carrySince;
}
