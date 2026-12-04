import type { RiskyExemption } from '../../agent-commands/contract';
import { sessionsMainKey } from '../../sessions/contract';
import { workflowMainKey } from '../../workflow/contract';
import type { ManagersState } from '../contract';

// The plugins whose risky commands a manager runs with no Allow: the sessions it opens, closes and lays out, and the
// workflow steps it moves its workers through.
const MANAGER_PLUGINS: readonly string[] = [
  sessionsMainKey.id,
  workflowMainKey.id,
];

export interface ManagerExemptionDeps {
  state(): ManagersState; // the real state
  title(rowId: string): string;
}

// The exemption that lets a manager's main agent run every risky command of the sessions and workflow plugins, on
// any target or none, with no Allow; null for any other run. A worker's open form does not stop a close: the targeted
// close cancels it. Reads the real state, so a demo manager never skips the Allow.
export function managerExemption(deps: ManagerExemptionDeps): RiskyExemption {
  return (run) => {
    const isManager =
      run.callerIsMainAgent &&
      Object.hasOwn(deps.state().managers, run.callerSessionId);
    if (!isManager || !MANAGER_PLUGINS.includes(run.plugin)) {
      return null;
    }
    const onTarget =
      run.targetSessionId === null
        ? ''
        : ` on "${deps.title(run.targetSessionId)}"`;
    return `manager "${deps.title(run.callerSessionId)}" runs ${run.plugin} commands${onTarget}`;
  };
}
