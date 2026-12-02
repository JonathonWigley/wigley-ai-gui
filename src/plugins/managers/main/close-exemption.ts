import type { KeyedSlotReader } from '../../../contracts/state';
import type { RiskyExemption } from '../../agent-commands/contract';
import type { ChatSessionInfo } from '../../chat/contract';
import type { HeldRound } from '../../forms/contract';
import {
  type SessionsMainExports,
  sessionsMainKey,
} from '../../sessions/contract';
import type { ManagersState } from '../contract';

const CLOSE_COMMAND = `${sessionsMainKey.id}.closeSession`;

export interface CloseExemptionDeps {
  state(): ManagersState; // the real state
  chatSessions: KeyedSlotReader<ChatSessionInfo>; // chatSessionSlot
  held: KeyedSlotReader<readonly HeldRound[]>; // formsHeldSlot
  sessions: Pick<SessionsMainExports, 'closeRefusal'>;
  title(rowId: string): string;
}

// The exemption that lets a manager's main agent close, with no Allow, its own linked worker while chat holds the
// worker's row, the worker is idle and it owns no open form; null for any other run. Reads the real state, so a demo
// link never skips the Allow.
export function closeExemption(deps: CloseExemptionDeps): RiskyExemption {
  return (run) => {
    const isClose =
      run.plugin === sessionsMainKey.id && run.command === CLOSE_COMMAND;
    if (!isClose || !run.callerIsMainAgent || run.targetSessionId === null) {
      return null;
    }
    const workerId = run.targetSessionId;
    const isOwnWorker = deps.state().workers[workerId] === run.callerSessionId;
    if (!isOwnWorker) {
      return null;
    }
    const info = deps.chatSessions.get(workerId);
    if (info === undefined) {
      return null;
    }
    const isIdle =
      !info.running ||
      (info.activity === 'idle' &&
        info.background === 0 &&
        info.compaction === null);
    const ownsOpenForm =
      (deps.held.get(workerId)?.length ?? 0) > 0 ||
      deps.sessions.closeRefusal(workerId) !== null;
    if (!isIdle || ownsOpenForm) {
      return null;
    }
    return `manager "${deps.title(run.callerSessionId)}" closes its idle worker "${deps.title(workerId)}"`;
  };
}
