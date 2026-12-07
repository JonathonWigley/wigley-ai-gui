import {
  type FlowBase,
  MANAGER_WORKFLOW_ID,
  type StageId,
} from '../../workflow/contract';
import { type Initiative, needYouCount } from '../contract';

export interface ManagerBaseInput {
  initiatives: readonly Initiative[];
  // `forms.held` holds a round this manager reviews, at either stop, or a worker's flow is held for its review
  // (`isHeldForReview`, `review.reviewer` this row).
  reviewing: boolean;
  // The manager's row shows Needs you.
  waiting: boolean;
}

// A manager row's Manager flow: `waiting`, else `reviewing`, else `managing`, with `needYou` the count of its initiatives
// that need the user.
export function managerBase(input: ManagerBaseInput): FlowBase {
  return {
    workflow: MANAGER_WORKFLOW_ID,
    stage: managerStage(input),
    needYou: needYouCount(input.initiatives),
  };
}

function managerStage({ reviewing, waiting }: ManagerBaseInput): StageId {
  if (waiting) {
    return 'waiting';
  }
  return reviewing ? 'reviewing' : 'managing';
}
