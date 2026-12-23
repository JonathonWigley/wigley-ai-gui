// The runtime of a stage review: the `stage-held` hand-off to the reviewer and
// its receipts, the re-check when reviewers may have changed, the reviewer's
// three decisions (approve, send back, hand to the user) and the end a stage
// action run makes of a record.

import type { Clock } from '../../../contracts/ambient';
import type { StageDecl } from '../../../contracts/contributions';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import {
  FINAL_RECEIPT_STATES,
  type MailboxMainExports,
  type MailRef,
  type Receipt,
  type SendRequest,
  type SendResult,
  takenInTurn,
} from '../../mailbox/contract';
import {
  actionCommandShortId,
  type DeclaredWorkflow,
  isBusy,
  type MainStageReview,
  type SessionFlow,
  type StageReview,
  type WorkflowSignal,
} from '../contract';
import { workflowManifest } from '../manifest';
import { reviewAfterFold, revisionHeldAgain } from './review-fold';

export type ReviewOutcome =
  | { ok: true; text: string }
  | { ok: false; refusal: string };

// `afterFold` is the review step of every full fold, run before the fold is
// saved; `folded` runs after the observers heard it. `opened` and
// `reviewersChanged` re-check records against `reviewerOf` and send a held
// record with no hand-off its `stage-held` (none while the demo runs);
// `workflowsChanged` does so for the flows with a reviewer only, so it releases
// none. A hold that begins with no reviewer waits for one to send; one that
// begins while the demo runs sends to its record's own reviewer. `acted`
// ends the record before a main-run action runs; the returned settle takes
// whether the action ran. The three decisions refuse unless the flow is held
// for `callerId`. Every record written back outside a fold is re-checked at
// once.
export interface StageReviews {
  afterFold(
    before: SessionFlow,
    after: SessionFlow,
    signal: WorkflowSignal,
  ): SessionFlow;
  folded(before: SessionFlow, after: SessionFlow): void;
  opened(flow: SessionFlow): void;
  reviewersChanged(): void;
  workflowsChanged(): void;
  acted(
    sessionId: string,
    callerSessionId: string | null,
  ): (ran: boolean) => void;
  approve(
    callerId: string,
    sessionId: string,
    action: string | null,
  ): Promise<ReviewOutcome>;
  sendBack(
    callerId: string,
    sessionId: string,
    note: string,
  ): Promise<ReviewOutcome>;
  handToUser(callerId: string, sessionId: string): ReviewOutcome;
}

export interface StageReviewsDeps {
  log: PluginLog;
  clock: Clock;
  flowOf(sessionId: string): SessionFlow | null;
  flows(): readonly SessionFlow[];
  setReviewNow(
    sessionId: string,
    patch: Partial<Pick<SessionFlow, 'review' | 'reviewSendBacks'>>,
  ): void;
  // Writes these fields with no fold, keeping the save time.
  setReview(
    sessionId: string,
    patch: Partial<Pick<SessionFlow, 'review' | 'reviewSendBacks'>>,
  ): void;
  // Writes countdownEndsAt null and stops the session's timer.
  cancelCountdown(sessionId: string): void;
  // The review of the flow's stage in its registered workflow; null for none.
  specOf(flow: SessionFlow): MainStageReview | null;
  // The flow's declared workflow and its current stage's declaration; null
  // when the flow has neither.
  declOf(
    flow: SessionFlow,
  ): { workflow: DeclaredWorkflow; stage: StageDecl } | null;
  // The route's presentIn when the route reviews, else null.
  reviewerOf(sessionId: string): string | null;
  isDemoRunning(): boolean;
  // The row's name, else the row id.
  title(rowId: string): string;
  mailbox: Pick<MailboxMainExports, 'send' | 'messagesOf'>;
  inOrder(sessionId: string, run: () => Promise<void> | null): void;
  onReceipt(listener: (receipt: Receipt) => void): Disposable;
  onTurnStarted(listener: (rowId: string, turn: number) => void): Disposable;
  // Runs a declared action by its short id; resolves whether it ran.
  runAction(
    sessionId: string,
    shortId: string,
    callerSessionId: string | null,
  ): Promise<boolean>;
}

// A flow held for the caller, with what its decisions read.
interface HeldReview {
  flow: SessionFlow;
  record: StageReview;
  spec: MainStageReview;
  workflow: DeclaredWorkflow;
  stage: StageDecl;
}

export function createStageReviews(deps: StageReviewsDeps): StageReviews {
  const { log, title } = deps;
  // Sessions whose stage action ran, or runs now, since they entered their
  // stage.
  const actedInStage = new Set<string>();
  // Each row's latest turn, as `onTurnStarted` heard it.
  const latestTurns = new Map<string, number>();
  // Each hold whose `stage-held` send has not resolved, as `holdKey` names it.
  const handOffsSending = new Set<string>();

  const clearNote = (
    sessionId: string,
    messageId: number,
    receipt: Receipt | null,
  ) => {
    const record = deps.flowOf(sessionId)?.review ?? null;
    const awaitsTheNote =
      record?.state === 'revising' && record.handOff?.messageId === messageId;
    if (!awaitsTheNote) {
      return;
    }
    if (receipt?.state === 'dropped') {
      log(
        `stage-sent-back to ${title(sessionId)} dropped: ${receipt.reason ?? 'no reason given'}`,
      );
    }
    deps.setReview(sessionId, { review: { ...record, handOff: null } });
  };

  const takeNoteReceipt = (sessionId: string, receipt: Receipt) => {
    if (settlesNote(receipt, sessionId)) {
      deps.inOrder(sessionId, () => {
        clearNote(sessionId, receipt.messageId, receipt);
        return null;
      });
    }
  };

  const readMissedReceipt = (sessionId: string) => {
    const record = deps.flowOf(sessionId)?.review ?? null;
    if (record?.state !== 'revising' || record.handOff === null) {
      return;
    }
    const { messageId } = record.handOff;
    deps.inOrder(sessionId, async () => {
      const mail = await deps.mailbox.messagesOf(sessionId, deps.clock.now());
      const note = mail.find(({ message }) => message.id === messageId);
      const receipt =
        note?.receipts.find((each) => settlesNote(each, sessionId)) ?? null;
      if (note === undefined || receipt !== null) {
        clearNote(sessionId, messageId, receipt);
      }
    });
  };

  const takeReceipt = (receipt: Receipt) => {
    const flow = deps
      .flows()
      .find((each) => each.review?.handOff?.messageId === receipt.messageId);
    const record = flow?.review ?? null;
    const handOff = record?.handOff ?? null;
    if (
      flow === undefined ||
      record === null ||
      handOff === null ||
      receipt.copy
    ) {
      return;
    }
    if (record.state === 'revising') {
      takeNoteReceipt(flow.sessionId, receipt);
      return;
    }
    if (record.reviewer !== receipt.rowId || handOff.takenInTurn !== null) {
      return;
    }
    if (receipt.state === 'dropped') {
      log(
        `stage-held to ${title(receipt.rowId)} for ${title(flow.sessionId)} dropped: ${receipt.reason ?? 'no reason given'}`,
      );
      deps.setReview(flow.sessionId, { review: { ...record, handOff: null } });
      return;
    }
    const taken = takenInTurn(receipt, latestTurns.get(receipt.rowId) ?? null);
    const turn = taken?.turn ?? null;
    if (turn !== null) {
      deps.setReview(flow.sessionId, {
        review: { ...record, handOff: { ...handOff, takenInTurn: turn } },
      });
    }
  };
  deps.onReceipt(takeReceipt);
  deps.onTurnStarted((rowId, turn) => latestTurns.set(rowId, turn));

  // Sends a held record with no hand-off its `stage-held` to its reviewer,
  // unless that hold's send is under way, and writes the hand-off once sent
  // while the record is still the same hold.
  const sendHandOff = (sessionId: string) => {
    const flow = deps.flowOf(sessionId);
    const record = flow?.review ?? null;
    const decl = flow === null ? null : deps.declOf(flow);
    const spec = flow === null ? null : deps.specOf(flow);
    const reviewer = record?.reviewer ?? null;
    if (
      flow === null ||
      record?.state !== 'held' ||
      record.handOff !== null ||
      reviewer === null ||
      decl === null ||
      spec === null
    ) {
      return;
    }
    const key = holdKey(sessionId, record.heldAt, reviewer);
    if (handOffsSending.has(key)) {
      return;
    }
    handOffsSending.add(key);
    const request = stageHeldRequest({
      flow,
      record,
      reviewer,
      spec,
      workflow: decl.workflow,
      stage: decl.stage,
      title,
    });
    void sendSafely(deps.mailbox, request).then((sent) => {
      handOffsSending.delete(key);
      if (!sent.ok) {
        log(`stage hand-off not sent to ${title(reviewer)}: ${sent.refusal}`);
        return;
      }
      log(
        `stage-held sent to ${title(reviewer)} for ${title(sessionId)} (message #${String(sent.id)})`,
      );
      const current = deps.flowOf(sessionId)?.review ?? null;
      const isSameHold =
        current?.state === 'held' &&
        current.heldAt === record.heldAt &&
        current.reviewer === reviewer;
      if (isSameHold) {
        deps.setReview(sessionId, {
          review: {
            ...current,
            handOff: { messageId: sent.id, takenInTurn: null },
          },
        });
      }
      void sent.receipts.then((receipts) => {
        for (const receipt of receipts) {
          takeReceipt(receipt);
        }
      });
    });
  };

  // Writes a record outside a fold: no countdown runs while it exists.
  const writeRecord = (sessionId: string, review: StageReview) => {
    deps.setReview(sessionId, { review });
    deps.cancelCountdown(sessionId);
  };

  // Moves or releases the flow's record when its reviewer changed, and holds
  // an idle flow with no record on a reviewed stage whose action has not run.
  const matchReviewer = (flow: SessionFlow) => {
    const { sessionId } = flow;
    const reviewer = deps.reviewerOf(sessionId);
    const record = flow.review;
    if (record === null) {
      const spec = deps.specOf(flow);
      const holds =
        !isBusy(flow) &&
        spec !== null &&
        !actedInStage.has(sessionId) &&
        reviewer !== null;
      if (holds) {
        writeRecord(sessionId, {
          stage: flow.stage,
          state: 'held',
          reviewer,
          subject: spec.subject(flow),
          heldAt: deps.clock.now(),
          handOff: null,
        });
      }
      return;
    }
    if (record.state === 'released' || record.reviewer === reviewer) {
      return;
    }
    if (reviewer === null) {
      deps.setReview(sessionId, {
        review: { ...record, state: 'released', reviewer: null, handOff: null },
      });
      log(`review of ${title(sessionId)} released: it has no reviewer`);
      return;
    }
    if (record.state === 'revising') {
      deps.setReview(sessionId, { review: { ...record, reviewer } });
      return;
    }
    writeRecord(sessionId, {
      ...record,
      reviewer,
      heldAt: deps.clock.now(),
      handOff: null,
    });
  };

  // Matches the flow's record to its reviewer, then sends a held record with
  // no hand-off its `stage-held` and reads the mailbox for a revising one's
  // note; skips a flow whose workflow is not
  // registered.
  const recheck = (flow: SessionFlow) => {
    if (deps.declOf(flow) === null) {
      return;
    }
    matchReviewer(flow);
    sendHandOff(flow.sessionId);
    readMissedReceipt(flow.sessionId);
  };

  const recheckEach = (applies: (flow: SessionFlow) => boolean) => {
    if (deps.isDemoRunning()) {
      return;
    }
    for (const flow of deps.flows()) {
      if (applies(flow)) {
        recheck(flow);
      }
    }
  };

  // Re-checks the session's flow as it is now, unless the demo runs.
  const recheckNow = (sessionId: string) => {
    const flow = deps.flowOf(sessionId);
    if (flow !== null && !deps.isDemoRunning()) {
      recheck(flow);
    }
  };

  // Counts the session's stage action as run while it runs; the returned undo
  // takes that back when it did not run, unless it had run before.
  const markActed = (sessionId: string): (() => void) => {
    const hadActed = actedInStage.has(sessionId);
    actedInStage.add(sessionId);
    return () => {
      if (!hadActed) {
        actedInStage.delete(sessionId);
      }
    };
  };

  // Whether the session's record is held for `callerId` now.
  const isHeldFor = (callerId: string, sessionId: string): boolean => {
    const record = deps.flowOf(sessionId)?.review ?? null;
    return record?.state === 'held' && record.reviewer === callerId;
  };

  // Writes back the record `record` a run ended while the flow still sits
  // idle in its stage, on `workflow`, with no record, then re-checks it; true
  // when written.
  const putBack = (
    sessionId: string,
    record: StageReview,
    workflow: string,
    stageLabel: string,
  ): boolean => {
    const flow = deps.flowOf(sessionId);
    const canPutBack =
      flow !== null &&
      flow.workflow === workflow &&
      flow.stage === record.stage &&
      !isBusy(flow) &&
      flow.review === null;
    if (!canPutBack) {
      log(
        `review of ${title(sessionId)} not put back: it left ${stageLabel} or started a turn`,
      );
      return false;
    }
    writeRecord(sessionId, record);
    recheckNow(sessionId);
    return true;
  };

  // The flow held for `callerId`, else the refusal saying why not.
  const heldFor = (
    callerId: string,
    sessionId: string,
  ): HeldReview | { refusal: string } => {
    const worker = title(sessionId);
    const flow = deps.flowOf(sessionId);
    const record = flow?.review ?? null;
    const spec = flow === null ? null : deps.specOf(flow);
    const decl = flow === null ? null : deps.declOf(flow);
    if (flow === null || record === null || spec === null || decl === null) {
      return {
        refusal: `"${worker}" is not held for review: it has no review at its stage.`,
      };
    }
    switch (record.state) {
      case 'revising':
        return {
          refusal: `"${worker}" is not held for review: it is being revised after a send-back.`,
        };
      case 'released':
        return {
          refusal: `"${worker}" is not held for review: it was handed to the user.`,
        };
      case 'held':
        break;
    }
    if (record.reviewer !== callerId) {
      return {
        refusal: `"${worker}" is held for another manager's review, not yours.`,
      };
    }
    return { flow, record, spec, workflow: decl.workflow, stage: decl.stage };
  };

  return {
    afterFold(before, after, signal) {
      const isRecordOfTheFoldsStage =
        after.review !== null &&
        after.review.stage === after.stage &&
        after.workflow === before.workflow;
      if (deps.declOf(after) === null) {
        return isRecordOfTheFoldsStage
          ? revisionHeldAgain(
              after,
              signal,
              null,
              after.review?.subject ?? '',
              deps.clock.now(),
            )
          : after;
      }
      const demoReviewer = isRecordOfTheFoldsStage
        ? (after.review?.reviewer ?? null)
        : null;
      const reviewer = deps.isDemoRunning()
        ? demoReviewer
        : deps.reviewerOf(after.sessionId);
      return reviewAfterFold(
        before,
        after,
        signal,
        deps.specOf(after),
        reviewer,
        deps.clock.now(),
      );
    },

    folded(before, after) {
      const leftTheStage =
        after.stage !== before.stage || after.workflow !== before.workflow;
      if (leftTheStage) {
        actedInStage.delete(after.sessionId);
      }
      const record = after.review;
      const holdBegan =
        record?.state === 'held' &&
        record.handOff === null &&
        (before.review?.state !== 'held' ||
          before.review.heldAt !== record.heldAt);
      if (
        holdBegan &&
        (deps.isDemoRunning() || deps.reviewerOf(after.sessionId) !== null)
      ) {
        sendHandOff(after.sessionId);
      }
    },

    opened(flow) {
      actedInStage.delete(flow.sessionId);
      if (deps.isDemoRunning()) {
        return;
      }
      recheck(flow);
    },

    reviewersChanged() {
      recheckEach(() => true);
    },

    workflowsChanged() {
      recheckEach((flow) => deps.reviewerOf(flow.sessionId) !== null);
    },

    acted(sessionId, callerSessionId) {
      const undoActed = markActed(sessionId);
      const flow = deps.flowOf(sessionId);
      const record = flow?.review ?? null;
      if (flow === null || record === null) {
        return (ran) => {
          if (!ran) {
            undoActed();
            recheckNow(sessionId);
          }
        };
      }
      const decl = deps.declOf(flow);
      const labels = reviewLabels(decl?.workflow ?? null, flow, record);
      const oldReviewer = record.reviewer;
      const byReviewer =
        oldReviewer !== null && oldReviewer === callerSessionId;
      deps.setReview(sessionId, { review: null });
      if (byReviewer) {
        log(
          `review of ${title(sessionId)} ended: ${title(oldReviewer)} approved it`,
        );
      }
      return (ran) => {
        if (!ran) {
          undoActed();
          putBack(sessionId, record, flow.workflow, labels.stage);
          return;
        }
        if (byReviewer || oldReviewer === null) {
          return;
        }
        const request = stageReleasedRequest({
          sessionId,
          reviewer: oldReviewer,
          record,
          labels,
          title,
        });
        void sendSafely(deps.mailbox, request).then((sent) => {
          log(
            sent.ok
              ? `review of ${title(sessionId)} ended by the user: stage-released to ${title(oldReviewer)}`
              : `stage-released not sent to ${title(oldReviewer)}: ${sent.refusal}`,
          );
        });
      };
    },

    async approve(callerId, sessionId, action) {
      const held = heldFor(callerId, sessionId);
      if ('refusal' in held) {
        return { ok: false, refusal: held.refusal };
      }
      const { flow, record, spec, workflow, stage } = held;
      const worker = title(sessionId);
      const actionId = action ?? spec.approve[0];
      if (!spec.approve.includes(actionId)) {
        return {
          ok: false,
          refusal: `"${action ?? ''}" is not an action this review approves: use "" or one of ${spec.approve.join(', ')}.`,
        };
      }
      if (isBusy(flow)) {
        return {
          ok: false,
          refusal: `"${worker}" is busy: approve once its turn ends.`,
        };
      }
      const label = actionLabel(workflow, actionId);
      const undoActed = markActed(sessionId);
      deps.setReview(sessionId, { review: null });
      let failure: string | null = null;
      try {
        const ran = await deps.runAction(
          sessionId,
          actionCommandShortId(workflow.id, actionId),
          callerId,
        );
        if (ran) {
          return { ok: true, text: `Approved "${worker}": ${label} runs.` };
        }
        failure = `${label} did not run for "${worker}": the workflow log says why.`;
      } catch (error) {
        failure = `${label} failed for "${worker}": ${errorText(error)}.`;
      }
      undoActed();
      const isPutBack = putBack(sessionId, record, flow.workflow, stage.label);
      if (!isPutBack) {
        return {
          ok: false,
          refusal: `${failure} Its review ended: it left ${stage.label} or started a turn.`,
        };
      }
      return {
        ok: false,
        refusal: isHeldFor(callerId, sessionId)
          ? `${failure} It is still held for your review.`
          : `${failure} Its review changed meanwhile.`,
      };
    },

    async sendBack(callerId, sessionId, note) {
      const held = heldFor(callerId, sessionId);
      if ('refusal' in held) {
        return { ok: false, refusal: held.refusal };
      }
      const { flow, record, spec, stage } = held;
      const worker = title(sessionId);
      const text = note.trim();
      if (text === '') {
        return {
          ok: false,
          refusal: 'The note is empty: write what the worker should change.',
        };
      }
      const cap = spec.sendBacks;
      const used = flow.reviewSendBacks[record.subject] ?? 0;
      if (used >= cap) {
        return {
          ok: false,
          refusal: `${String(used)} of ${String(cap)} used: approve it or hand it to the user`,
        };
      }
      if (isBusy(flow)) {
        return {
          ok: false,
          refusal: `"${worker}" is busy: send it back once its turn ends.`,
        };
      }
      const left = Math.max(0, cap - (used + 1));
      deps.setReviewNow(sessionId, {
        review: { ...record, state: 'revising', handOff: null },
        reviewSendBacks: {
          ...flow.reviewSendBacks,
          [record.subject]: used + 1,
        },
      });
      const sent = await sendSafely(
        deps.mailbox,
        stageSentBackRequest({
          sessionId,
          callerId,
          record,
          stage,
          note: text,
          left,
          cap,
          title,
        }),
      );
      if (sent.ok) {
        const revising = deps.flowOf(sessionId)?.review ?? null;
        const isSameRevision =
          revising?.state === 'revising' && revising.heldAt === record.heldAt;
        if (isSameRevision) {
          deps.setReview(sessionId, {
            review: {
              ...revising,
              handOff: { messageId: sent.id, takenInTurn: null },
            },
          });
        }
        void sent.receipts.then((receipts) => {
          for (const receipt of receipts) {
            takeReceipt(receipt);
          }
        });
        return {
          ok: true,
          text: `Sent "${worker}" back with your note (${String(left)} of ${String(cap)} send-backs left). It comes back for your review when its turn ends.`,
        };
      }
      const current = deps.flowOf(sessionId);
      const isOwnRevising =
        current?.review?.state === 'revising' &&
        current.review.heldAt === record.heldAt;
      if (current === null || !isOwnRevising) {
        return {
          ok: false,
          refusal: `The note did not reach "${worker}": ${sent.refusal}. Its review changed meanwhile.`,
        };
      }
      deps.setReview(sessionId, {
        review: record,
        reviewSendBacks: withCount(
          current.reviewSendBacks,
          record.subject,
          flow.reviewSendBacks[record.subject],
        ),
      });
      recheckNow(sessionId);
      return {
        ok: false,
        refusal: isHeldFor(callerId, sessionId)
          ? `The note did not reach "${worker}": ${sent.refusal}. It stays held for your review.`
          : `The note did not reach "${worker}": ${sent.refusal}. Its review changed meanwhile.`,
      };
    },

    handToUser(callerId, sessionId) {
      const held = heldFor(callerId, sessionId);
      if ('refusal' in held) {
        return { ok: false, refusal: held.refusal };
      }
      deps.setReview(sessionId, {
        review: {
          ...held.record,
          state: 'released',
          reviewer: null,
          handOff: null,
        },
      });
      return {
        ok: true,
        text: `Handed "${title(sessionId)}" to the user. Tell the user why: in the form you send now, or with tell_user.`,
      };
    },
  };
}

function settlesNote(receipt: Receipt, workerRowId: string): boolean {
  return (
    !receipt.copy &&
    receipt.rowId === workerRowId &&
    FINAL_RECEIPT_STATES.includes(receipt.state)
  );
}

// One hold of a session, as its `heldAt` and reviewer name it.
function holdKey(sessionId: string, heldAt: number, reviewer: string): string {
  return `${sessionId} ${String(heldAt)} ${reviewer}`;
}

// `send`'s result, a rejection read as a refusal.
function sendSafely(
  mailbox: Pick<MailboxMainExports, 'send'>,
  request: SendRequest,
): Promise<SendResult> {
  return mailbox.send(request).catch((error: unknown): SendResult => ({
    ok: false,
    refusal: errorText(error),
  }));
}

// `counts` with `subject` at `count`, or without it when `count` is undefined.
function withCount(
  counts: Readonly<Record<string, number>>,
  subject: string,
  count: number | undefined,
): Readonly<Record<string, number>> {
  const { [subject]: _dropped, ...others } = counts;
  return count === undefined ? others : { ...others, [subject]: count };
}

function actionLabel(workflow: DeclaredWorkflow, actionId: string): string {
  return workflow.decl.actions?.[actionId]?.label ?? actionId;
}

// The labels a review's mail names: its workflow's, and its stage's.
interface ReviewLabels {
  workflow: string;
  stage: string;
}

// The labels of `record`'s workflow and stage in `workflow`; the ids when the
// flow's workflow is not declared now.
function reviewLabels(
  workflow: DeclaredWorkflow | null,
  flow: SessionFlow,
  record: StageReview,
): ReviewLabels {
  const stage = workflow?.decl.stages.find((each) => each.id === record.stage);
  return {
    workflow: workflow?.decl.label ?? flow.workflow,
    stage: stage?.label ?? record.stage,
  };
}

const APP_SENDER = { app: workflowManifest.id };

// The fields every review mail leaves unset.
const NO_THREAD = {
  important: false,
  replyTo: null,
  forwardOf: null,
  answerBy: null,
  onNoAnswer: null,
  key: null,
} as const;

function subjectRefs(subject: string): MailRef[] {
  return subject === '' ? [] : [{ type: 'file', value: subject }];
}

// The qualified id of one of this plugin's review commands.
function commandId(command: string): string {
  return `${workflowManifest.id}.${command}`;
}

function stageHeldRequest(input: {
  flow: SessionFlow;
  record: StageReview;
  reviewer: string;
  spec: MainStageReview;
  workflow: DeclaredWorkflow;
  stage: StageDecl;
  title: (rowId: string) => string;
}): SendRequest {
  const { flow, record, reviewer, spec, workflow, stage, title } = input;
  const row = flow.sessionId;
  const { subject } = record;
  const word = stage.review?.heldActivity.word ?? '';
  const cap = spec.sendBacks;
  const left = Math.max(0, cap - (flow.reviewSendBacks[subject] ?? 0));
  const [first, ...further] = spec.approve;
  const approveLine =
    `- approve it: run_command ${commandId('approveReview')} with arg "" to run ${actionLabel(workflow, first)}` +
    further
      .map((id) => `, or arg "${id}" to run ${actionLabel(workflow, id)}`)
      .join('');
  const body = [
    `Worker "${title(row)}" (row ${row}) is held at ${workflow.decl.label} · ${stage.label} for your review (${word}).`,
    subject === ''
      ? `Do one of these, each with session "${row}":`
      : `Read ${subject}, then do one of these, each with session "${row}":`,
    approveLine,
    `- send it back for changes: run_command ${commandId('sendBackReview')} with your note as arg (${String(left)} of ${String(cap)} send-backs left)`,
    `- hand it to the user: run_command ${commandId('handReviewToUser')}, then tell the user why in your form or with tell_user`,
  ].join('\n');
  return {
    from: APP_SENDER,
    to: [reviewer],
    kind: 'stage-held',
    body,
    refs: subjectRefs(subject),
    ...NO_THREAD,
    data: {
      kind: 'stage-held',
      workerRowId: row,
      workflow: workflow.id,
      stage: stage.id,
      word,
      subject,
      sendBacksLeft: left,
    },
  };
}

function stageSentBackRequest(input: {
  sessionId: string;
  callerId: string;
  record: StageReview;
  stage: StageDecl;
  note: string;
  left: number;
  cap: number;
  title: (rowId: string) => string;
}): SendRequest {
  const { sessionId, callerId, record, stage, note, left, cap, title } = input;
  const { subject } = record;
  const word = stage.review?.revisingWord ?? '';
  const revised = subject === '' ? 'your work' : subject;
  const body = [
    `Your manager "${title(callerId)}" sent ${stage.label} back (${word}): ${note}`,
    `Revise ${revised} as the note asks, then end your turn: the app holds ${stage.label} for your manager's review again. ${String(left)} of ${String(cap)} send-backs left.`,
  ].join('\n');
  return {
    from: APP_SENDER,
    to: [sessionId],
    kind: 'stage-sent-back',
    body,
    refs: subjectRefs(subject),
    ...NO_THREAD,
    data: {
      kind: 'stage-sent-back',
      reviewerRowId: callerId,
      stage: stage.id,
      word,
      subject,
      note,
      sendBacksLeft: left,
    },
  };
}

function stageReleasedRequest(input: {
  sessionId: string;
  reviewer: string;
  record: StageReview;
  labels: ReviewLabels;
  title: (rowId: string) => string;
}): SendRequest {
  const { sessionId, reviewer, record, labels, title } = input;
  return {
    from: APP_SENDER,
    to: [reviewer],
    kind: 'stage-released',
    body: `The user acted on "${title(sessionId)}" (row ${sessionId}) at ${labels.workflow} · ${labels.stage} themselves, so its review ended: nothing waits on you.`,
    refs: [],
    ...NO_THREAD,
    data: {
      kind: 'stage-released',
      workerRowId: sessionId,
      stage: record.stage,
      by: 'user',
    },
  };
}
