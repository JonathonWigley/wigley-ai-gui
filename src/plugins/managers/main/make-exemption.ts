import type { KeyedSlotReader } from '../../../contracts/state';
import type { RiskyExemption } from '../../agent-commands/contract';
import {
  actionCommandShortId,
  type DeclaredWorkflow,
  type SessionFlow,
  workflowMainKey,
} from '../../workflow/contract';
import type { ManagersState } from '../contract';

export interface MakeExemptionDeps {
  state(): ManagersState; // the real state
  flows: KeyedSlotReader<SessionFlow>; // workflowFlowsSlot
  declared: KeyedSlotReader<DeclaredWorkflow>; // workflowDeclaredSlot
  title(rowId: string): string;
}

// The exemption that lets a manager's main agent run, with no Allow, the action its own linked worker's current
// stage declares as `auto`, on that worker; null for any other run. Reads the real state, so a demo link never
// skips the Allow.
export function makeExemption(deps: MakeExemptionDeps): RiskyExemption {
  return (run) => {
    if (!run.callerIsMainAgent || run.targetSessionId === null) {
      return null;
    }
    const workerId = run.targetSessionId;
    const isOwnWorker = deps.state().workers[workerId] === run.callerSessionId;
    if (!isOwnWorker) {
      return null;
    }
    const flow = deps.flows.get(workerId);
    const entry =
      flow === undefined ? undefined : deps.declared.get(flow.workflow);
    const stage = entry?.decl.stages.find((each) => each.id === flow?.stage);
    if (flow === undefined || stage?.auto === undefined) {
      return null;
    }
    const autoCommand = `${workflowMainKey.id}.${actionCommandShortId(flow.workflow, stage.auto)}`;
    const isStageAuto =
      run.plugin === workflowMainKey.id && run.command === autoCommand;
    if (!isStageAuto) {
      return null;
    }
    return `manager "${deps.title(run.callerSessionId)}" runs the ${stage.auto} action of its worker "${deps.title(workerId)}" at stage ${flow.stage}`;
  };
}
