// The review step of a fold: whether the stage a fold left, entered or stayed
// in is held for the flow's reviewer.

import {
  isBusy,
  type MainStageReview,
  type SessionFlow,
  type WorkflowSignal,
} from '../contract';

// `after` with its review moved by the fold from `before`: a record ends when
// the fold changes the workflow, leaves the record's stage or reaches a stage
// whose `spec` is null; a fold entering a stage with a `spec` holds it for
// `reviewer`; a revising record holds again for `reviewer`, or is released with
// none, when an idle turn ends. Each record it writes clears `countdownEndsAt`.
// Returns `after` itself when nothing changed.
export function reviewAfterFold(
  before: SessionFlow,
  after: SessionFlow,
  signal: WorkflowSignal,
  spec: MainStageReview | null,
  reviewer: string | null,
  now: number,
): SessionFlow {
  const record = after.review;
  const changedWorkflow = after.workflow !== before.workflow;
  const recordEnds =
    record !== null &&
    (changedWorkflow || after.stage !== record.stage || spec === null);
  let flow = recordEnds ? { ...after, review: null } : after;
  const enteredTheStage = after.stage !== before.stage || changedWorkflow;
  if (
    flow.review === null &&
    enteredTheStage &&
    spec !== null &&
    reviewer !== null
  ) {
    flow = {
      ...flow,
      countdownEndsAt: null,
      review: {
        stage: after.stage,
        state: 'held',
        reviewer,
        subject: spec.subject(after),
        heldAt: now,
        handOff: null,
      },
    };
  }
  const revisedTurnEnded =
    record?.state === 'revising' &&
    flow.review === record &&
    signal.type === 'turnEnded' &&
    !isBusy(after);
  if (!revisedTurnEnded || spec === null) {
    return flow;
  }
  return {
    ...flow,
    countdownEndsAt: null,
    review:
      reviewer === null
        ? { ...record, state: 'released', reviewer: null, handOff: null }
        : {
            ...record,
            state: 'held',
            reviewer,
            subject: spec.subject(after),
            heldAt: now,
            handOff: null,
          },
  };
}
