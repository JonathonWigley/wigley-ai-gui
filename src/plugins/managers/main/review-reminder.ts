import type { PluginLog } from '../../../contracts/log';
import type { KeyedSlotReader } from '../../../contracts/state';
import type { ChatSessionInfo } from '../../chat/contract';
import type { HeldRound } from '../../forms/contract';
import type { MailboxMainExports } from '../../mailbox/contract';
import { isHeldForReview, type SessionFlow } from '../../workflow/contract';
import { sendEvent } from './send-event';

export interface ReviewReminderDeps {
  // A row in the real state's managers; demo managers are left out.
  isManager(rowId: string): boolean;
  held: KeyedSlotReader<readonly HeldRound[]>;
  flows: KeyedSlotReader<SessionFlow>;
  mailbox: Pick<MailboxMainExports, 'send'>;
  title(rowId: string): string;
  // Each row's chat session; its `background` (the session's own subagents and background tasks still running) holds
  // a manager's reminder until a turn end, or a drop to 0 at idle, with none.
  chatSessions: KeyedSlotReader<ChatSessionInfo>;
  // The clock's epoch ms, read when the reminder is made and when a manager's turn starts.
  now(): number;
  isMarked(rowId: string): boolean;
  log: PluginLog;
}

// A held worker form a reminder names.
export interface DueForm {
  heading: string;
  workerRowId: string;
  workerTitle: string;
  roundId: string;
}

// A worker's stage held for its manager's review that a reminder names; `subject` is '' for none.
export interface DueStage {
  workerRowId: string;
  workerTitle: string;
  stage: string;
  subject: string;
}

// A due stage with the time its hold began, which keys it in `reminded`.
interface HeldStage extends DueStage {
  heldAt: number;
}

interface HeldItems {
  forms: readonly DueForm[];
  stages: readonly HeldStage[];
}

export interface TakenIn extends HeldItems {
  forms: readonly (DueForm & { wasReminded: boolean })[];
  stages: readonly (HeldStage & { wasReminded: boolean })[];
}

const NONE_REMINDED: ReadonlySet<string> = new Set();

// Which held stages a pass names beside the ones a turn up to `lastTurn` took in: `lostBefore`, one with no hand-off
// held before that epoch ms, or none for null; `earlierRun`, one held in an earlier app run whose hand-off a turn of
// that run took in.
interface StageRules {
  lastTurn: number;
  lostBefore: number | null;
  earlierRun: boolean;
}

function formsParagraph(forms: readonly DueForm[]): string {
  const list = forms
    .map(
      (form) =>
        `"${form.heading}" from ${form.workerTitle} (round_id ${form.roundId})`,
    )
    .join('; ');
  return `Worker forms wait for your review: ${list}. Review each with pass_round, send_back_round or answer_round (before the user) or release_round or return_round (after the user); a form holding a look sign-off takes pass_round or send_back_round with the look critic's report and a form holding a memory review or a choice that approves an action takes pass_round, never answer_round. This reminder comes once per form.`;
}

function stagesParagraph(stages: readonly DueStage[]): string {
  const list = stages
    .map((stage) => {
      const at = `"${stage.workerTitle}" (row ${stage.workerRowId}) at ${stage.stage}`;
      return stage.subject === '' ? at : `${at}, reading ${stage.subject}`;
    })
    .join('; ');
  return `Worker stages wait for your review: ${list}. Act on each with run_command, session set to the worker's row: workflow.approveReview (arg: an action id, or '' for the default), workflow.sendBackReview (arg: your note) or workflow.handReviewToUser (then tell the user why in your form or with tell_user). This reminder comes once per hold.`;
}

// The message a manager gets about the worker forms and stages that wait for its review, a paragraph for each kind
// present; the manager rules read its wording.
export function reviewReminderText(
  forms: readonly DueForm[],
  stages: readonly DueStage[],
): string {
  const paragraphs: string[] = [];
  if (forms.length > 0) {
    paragraphs.push(formsParagraph(forms));
  }
  if (stages.length > 0) {
    paragraphs.push(stagesParagraph(stages));
  }
  return paragraphs.join('\n');
}

// The rounds `held` holds for `managerId` that a turn up to `lastTurn` took in and `reminded` does not hold for it, by
// worker key in `held` order, then each worker's rounds in order.
function dueForms(
  held: KeyedSlotReader<readonly HeldRound[]>,
  managerId: string,
  lastTurn: number,
  reminded: ReadonlySet<string>,
  title: (rowId: string) => string,
): DueForm[] {
  const due: DueForm[] = [];
  for (const [workerId, rounds] of held.all()) {
    for (const round of rounds) {
      const isTakenIn =
        round.handedOffTurn !== null && round.handedOffTurn <= lastTurn;
      const isDue =
        round.presentIn === managerId &&
        isTakenIn &&
        !reminded.has(formKey(managerId, round.roundId));
      if (isDue) {
        due.push({
          heading: round.heading,
          workerRowId: workerId,
          workerTitle: title(workerId),
          roundId: round.roundId,
        });
      }
    }
  }
  return due;
}

// The stages `flows` holds for `managerId`'s review that `rules` names and `reminded` does not hold, in `flows` order;
// `earlierRunHolds` holds, by `stageKey`, whether each hold from an earlier app run was taken in when first seen.
function dueStages(
  flows: KeyedSlotReader<SessionFlow>,
  managerId: string,
  rules: StageRules,
  reminded: ReadonlySet<string>,
  earlierRunHolds: ReadonlyMap<string, boolean>,
  title: (rowId: string) => string,
): HeldStage[] {
  const due: HeldStage[] = [];
  for (const [workerId, flow] of flows.all()) {
    const { review } = flow;
    const isHeldForManager =
      isHeldForReview(flow) && review?.reviewer === managerId;
    if (review === null || !isHeldForManager) {
      continue;
    }
    const key = stageKey(managerId, workerId, review.heldAt);
    const takenInTurn = review.handOff?.takenInTurn ?? null;
    const isTakenIn = takenInTurn !== null && takenInTurn <= rules.lastTurn;
    const isLostHandOff =
      review.handOff === null &&
      rules.lostBefore !== null &&
      review.heldAt < rules.lostBefore;
    const isTakenInAnEarlierRun =
      rules.earlierRun && earlierRunHolds.get(key) === true;
    const isDue =
      (isTakenIn || isLostHandOff || isTakenInAnEarlierRun) &&
      !reminded.has(key);
    if (isDue) {
      due.push({
        workerRowId: workerId,
        workerTitle: title(workerId),
        stage: review.stage,
        subject: review.subject,
        heldAt: review.heldAt,
      });
    }
  }
  return due;
}

// The real managers `flows` holds a stage for, by its reviewer.
function stageReviewers(
  flows: KeyedSlotReader<SessionFlow>,
  isManager: (rowId: string) => boolean,
): Set<string> {
  const reviewers = new Set<string>();
  for (const flow of flows.all().values()) {
    const reviewer = flow.review?.reviewer ?? null;
    if (isHeldForReview(flow) && reviewer !== null && isManager(reviewer)) {
      reviewers.add(reviewer);
    }
  }
  return reviewers;
}

// The `remindedForms` key of a round held for a manager: a hold that moves to another manager is a new key, reminded
// again.
function formKey(managerId: string, roundId: string): string {
  return `${managerId}\n${roundId}`;
}

// The `remindedStages` key of a stage held for a manager: a hold that moves to another manager, or a stage held again,
// is a new key, reminded again.
function stageKey(managerId: string, workerId: string, heldAt: number): string {
  return `${managerId}\n${workerId}\n${heldAt}`;
}

// Reminds a real manager once of each held worker form a turn of it took in and it has not reviewed, and once per
// hold of each worker stage held for its review, as one `review-reminder` event through the mailbox: at the idle end
// of the turn, or at once when the hand-off lands after that turn already ended, and at `seed`, of every taken-in form
// and every held stage already held when the part starts. A stage with no hand-off is named at the end of a turn that
// started after it was held; one held during that turn is left to its own `stage-held`, whose send may still be in
// flight. A stage held in an earlier app run is named as soon as `flows` holds it once `seed` has run, since workflow
// opens its flows only after the seed, but only when it was first seen taken in: workflow sends a fresh or owed
// `stage-held` for any other. A process end (`rested`) forgets the turn. Reminded forms and stages live in memory,
// each dropped once it leaves `held` or `flows`, so a round that comes back, a stage held again, or a hold that moves
// to another manager, is named again; a send that fails forgets its keys, so the next turn end or change sends them
// again. While a manager's own subagents or background tasks run, nothing is sent to it: what is due goes at the first
// turn end with none running, when the last of them ends while the manager is idle, or when its process ends. A manager
// `isMarked` names is sent nothing: its next message names what `takenIn` gives. `unremind` forgets that any of that
// was named, so it is due again once the mark ends.
export function createReviewReminder(deps: ReviewReminderDeps): {
  started(event: { sessionId: string }): void;
  finished(event: {
    sessionId: string;
    how: 'idle' | 'rested';
    turn: number;
  }): void;
  // Reminds each real manager of the taken-in forms `held` holds for it and the taken-in stages `flows` holds for it,
  // once the managers are known.
  seed(): void;
  takenIn(managerId: string): TakenIn;
  markReminded(managerId: string, items: TakenIn): void;
  unmarkReminded(managerId: string, items: TakenIn): void;
  unremind(managerId: string): void;
  dispose(): void;
} {
  const { held, flows, chatSessions, log } = deps;
  const createdAt = deps.now();
  const remindedForms = new Set<string>();
  const remindedStages = new Set<string>();
  // Each manager's last turn that finished idle.
  const lastFinished = new Map<string, number>();
  // Each manager's latest turn start, epoch ms.
  const turnStarts = new Map<string, number>();
  // The managers whose turn started with no end heard since.
  const inTurn = new Set<string>();
  // Each stage held before the reminder was made, by `stageKey`: whether its hand-off was taken in when first seen.
  const earlierRunHolds = new Map<string, boolean>();
  let seeded = false;

  const noteEarlierRunHolds = (): void => {
    for (const [workerId, flow] of flows.all()) {
      const { review } = flow;
      const reviewer = review?.reviewer ?? null;
      if (review === null || reviewer === null || !isHeldForReview(flow)) {
        continue;
      }
      const key = stageKey(reviewer, workerId, review.heldAt);
      const isUnseenEarlierRunHold =
        review.heldAt < createdAt && !earlierRunHolds.has(key);
      if (isUnseenEarlierRunHold) {
        const takenInTurn = review.handOff?.takenInTurn ?? null;
        earlierRunHolds.set(key, takenInTurn !== null);
      }
    }
  };

  const addReminded = (
    managerId: string,
    { forms, stages }: HeldItems,
  ): void => {
    for (const { roundId } of forms) {
      remindedForms.add(formKey(managerId, roundId));
    }
    for (const { workerRowId, heldAt } of stages) {
      remindedStages.add(stageKey(managerId, workerRowId, heldAt));
    }
  };

  const deleteReminded = (
    managerId: string,
    { forms, stages }: HeldItems,
  ): void => {
    for (const { roundId } of forms) {
      remindedForms.delete(formKey(managerId, roundId));
    }
    for (const { workerRowId, heldAt } of stages) {
      remindedStages.delete(stageKey(managerId, workerRowId, heldAt));
    }
  };

  const remind = (
    managerId: string,
    forms: readonly DueForm[],
    stages: readonly HeldStage[],
  ): void => {
    addReminded(managerId, { forms, stages });
    const managerTitle = deps.title(managerId);
    const rounds = forms.map(({ roundId, workerRowId, heading }) => ({
      roundId,
      workerRowId,
      heading,
    }));
    const stageData = stages.map(({ workerRowId, stage, subject }) => ({
      workerRowId,
      stage,
      subject,
    }));
    log(
      stages.length === 0
        ? `review reminder: ${forms.length} forms → ${managerTitle}`
        : `review reminder: ${forms.length} forms, ${stages.length} stages → ${managerTitle}`,
    );
    sendEvent(
      deps.mailbox,
      managerId,
      reviewReminderText(forms, stages),
      { kind: 'review-reminder', rounds, stages: stageData },
      (reason) => {
        log(`review reminder not sent to ${managerTitle}: ${reason}`);
        deleteReminded(managerId, { forms, stages });
      },
    );
  };

  // Whether the manager's own subagents or background tasks still run.
  const isBusy = (managerId: string): boolean =>
    (chatSessions.get(managerId)?.background ?? 0) > 0;

  // Sends what is due for `managerId` by `rules`, unless it is marked, or its own work still runs and `evenIfBusy` is
  // not set.
  const remindDue = (
    managerId: string,
    rules: StageRules,
    evenIfBusy = false,
  ): void => {
    const isHeldBack = !evenIfBusy && isBusy(managerId);
    if (isHeldBack || deps.isMarked(managerId)) {
      return;
    }
    const forms = dueForms(
      held,
      managerId,
      rules.lastTurn,
      remindedForms,
      deps.title,
    );
    const stages = dueStages(
      flows,
      managerId,
      rules,
      remindedStages,
      earlierRunHolds,
      deps.title,
    );
    if (forms.length > 0 || stages.length > 0) {
      remind(managerId, forms, stages);
    }
  };

  // After a change to `held` or `flows`: reminds each manager whose turn ended of what that turn took in, and, once
  // seeded, each real manager of the stages held for it in an earlier app run.
  const remindChanged = (): void => {
    const managerIds = new Set<string>();
    for (const managerId of lastFinished.keys()) {
      if (deps.isManager(managerId)) {
        managerIds.add(managerId);
      } else {
        lastFinished.delete(managerId);
      }
    }
    if (seeded) {
      for (const reviewer of stageReviewers(flows, deps.isManager)) {
        managerIds.add(reviewer);
      }
    }
    for (const managerId of managerIds) {
      remindDue(managerId, {
        lastTurn: lastFinished.get(managerId) ?? Number.NEGATIVE_INFINITY,
        lostBefore: null,
        earlierRun: seeded,
      });
    }
  };

  const forgetLeftRounds = (): void => {
    const heldKeys = new Set<string>();
    for (const rounds of held.all().values()) {
      for (const round of rounds) {
        heldKeys.add(formKey(round.presentIn, round.roundId));
      }
    }
    for (const key of remindedForms) {
      if (!heldKeys.has(key)) {
        remindedForms.delete(key);
      }
    }
  };

  const forgetLeftStages = (): void => {
    const heldKeys = new Set<string>();
    for (const [workerId, flow] of flows.all()) {
      const { review } = flow;
      const reviewer = review?.reviewer ?? null;
      const isHeldForAReviewer =
        review !== null && reviewer !== null && isHeldForReview(flow);
      if (isHeldForAReviewer) {
        heldKeys.add(stageKey(reviewer, workerId, review.heldAt));
      }
    }
    for (const key of remindedStages) {
      if (!heldKeys.has(key)) {
        remindedStages.delete(key);
      }
    }
    for (const key of earlierRunHolds.keys()) {
      if (!heldKeys.has(key)) {
        earlierRunHolds.delete(key);
      }
    }
  };

  const heldHeard = held.on(() => {
    forgetLeftRounds();
    remindChanged();
  });
  const flowsHeard = flows.on(() => {
    forgetLeftStages();
    noteEarlierRunHolds();
    remindChanged();
  });
  // A manager idle after a turn end whose own work has just all ended gets what that turn end held back.
  const sessionsHeard = chatSessions.on((rowId, session) => {
    const lastTurn = lastFinished.get(rowId);
    const isIdleWithNoneRunning =
      lastTurn !== undefined &&
      !inTurn.has(rowId) &&
      (session?.background ?? 0) === 0 &&
      deps.isManager(rowId);
    if (isIdleWithNoneRunning) {
      remindDue(rowId, {
        lastTurn,
        lostBefore: turnStarts.get(rowId) ?? null,
        earlierRun: seeded,
      });
    }
  });

  const takenIn = (managerId: string): TakenIn => {
    const forms = dueForms(
      held,
      managerId,
      Number.POSITIVE_INFINITY,
      NONE_REMINDED,
      deps.title,
    );
    const stages = dueStages(
      flows,
      managerId,
      {
        lastTurn: Number.POSITIVE_INFINITY,
        lostBefore: turnStarts.get(managerId) ?? null,
        earlierRun: true,
      },
      NONE_REMINDED,
      earlierRunHolds,
      deps.title,
    );
    return {
      forms: forms.map((form) => ({
        ...form,
        wasReminded: remindedForms.has(formKey(managerId, form.roundId)),
      })),
      stages: stages.map((stage) => ({
        ...stage,
        wasReminded: remindedStages.has(
          stageKey(managerId, stage.workerRowId, stage.heldAt),
        ),
      })),
    };
  };

  return {
    started({ sessionId }) {
      if (deps.isManager(sessionId)) {
        turnStarts.set(sessionId, deps.now());
        inTurn.add(sessionId);
      }
    },
    finished({ sessionId, how, turn }) {
      inTurn.delete(sessionId);
      if (!deps.isManager(sessionId)) {
        return;
      }
      if (how === 'rested') {
        // An ended process runs nothing of its own, so what its last turn end held back goes now.
        const lastTurn = lastFinished.get(sessionId);
        if (lastTurn !== undefined) {
          remindDue(
            sessionId,
            {
              lastTurn,
              lostBefore: turnStarts.get(sessionId) ?? null,
              earlierRun: seeded,
            },
            true,
          );
        }
        lastFinished.delete(sessionId);
        return;
      }
      lastFinished.set(sessionId, turn);
      remindDue(sessionId, {
        lastTurn: turn,
        lostBefore: turnStarts.get(sessionId) ?? null,
        earlierRun: seeded,
      });
    },
    seed() {
      seeded = true;
      noteEarlierRunHolds();
      const managerIds = stageReviewers(flows, deps.isManager);
      for (const rounds of held.all().values()) {
        for (const round of rounds) {
          if (deps.isManager(round.presentIn)) {
            managerIds.add(round.presentIn);
          }
        }
      }
      for (const managerId of managerIds) {
        remindDue(managerId, {
          lastTurn: Number.POSITIVE_INFINITY,
          lostBefore: null,
          earlierRun: true,
        });
      }
    },
    takenIn,
    markReminded: addReminded,
    unremind(managerId) {
      deleteReminded(managerId, takenIn(managerId));
    },
    unmarkReminded(managerId, { forms, stages }) {
      deleteReminded(managerId, {
        forms: forms.filter(({ wasReminded }) => !wasReminded),
        stages: stages.filter(({ wasReminded }) => !wasReminded),
      });
    },
    dispose() {
      heldHeard.dispose();
      flowsHeard.dispose();
      sessionsHeard.dispose();
    },
  };
}
