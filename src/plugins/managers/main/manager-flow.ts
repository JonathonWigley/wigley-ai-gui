import {
  type FlowBase,
  MANAGER_WORKFLOW_ID,
  type StageId,
} from '../../workflow/contract';
import { type Initiative, isOpenInitiative } from '../contract';

export interface ManagerBaseInput {
  initiatives: readonly Initiative[];
  // `forms.held` holds a round this manager reviews, at either stop.
  reviewing: boolean;
  // The page reported the manager's row showing Needs you.
  waiting: boolean;
}

// A manager row's Manager flow: `waiting`, else `reviewing`, else `managing`, with `open` the count of its open
// initiatives.
export function managerBase(input: ManagerBaseInput): FlowBase {
  return {
    workflow: MANAGER_WORKFLOW_ID,
    stage: managerStage(input),
    open: input.initiatives.filter(isOpenInitiative).length,
  };
}

function managerStage({ reviewing, waiting }: ManagerBaseInput): StageId {
  if (waiting) {
    return 'waiting';
  }
  return reviewing ? 'reviewing' : 'managing';
}
