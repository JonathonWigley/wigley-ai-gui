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
// `reviewer`; a revising record awaiting no note holds again when an idle turn
// ends, for `reviewer`, or with none for the reviewer it names. Each record it
// writes clears `countdownEndsAt`.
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
  return spec === null
    ? flow
    : revisionHeldAgain(flow, signal, reviewer, spec.subject(after), now);
}

export function revisionHeldAgain(
  flow: SessionFlow,
  signal: WorkflowSignal,
  reviewer: string | null,
  subject: string,
  now: number,
): SessionFlow {
  const record = flow.review;
  const revisedTurnEnded =
    record?.state === 'revising' &&
    record.handOff === null &&
    signal.type === 'turnEnded' &&
    !isBusy(flow);
  const holder = reviewer ?? record?.reviewer ?? null;
  if (!revisedTurnEnded || holder === null) {
    return flow;
  }
  return {
    ...flow,
    countdownEndsAt: null,
    review: {
      ...record,
      state: 'held',
      reviewer: holder,
      subject,
      heldAt: now,
      handOff: null,
    },
  };
}
