import type { RiskyRun } from '../../agent-commands/contract';
import type { ManagersState } from '../contract';

// The run's target when its caller is a manager's main agent and the target is that manager's own linked worker in
// `state`; null for any other run.
export function ownWorkerTarget(
  state: ManagersState,
  run: RiskyRun,
): string | null {
  const workerId = run.targetSessionId;
  if (!run.callerIsMainAgent || workerId === null) {
    return null;
  }
  return state.workers[workerId] === run.callerSessionId ? workerId : null;
}
