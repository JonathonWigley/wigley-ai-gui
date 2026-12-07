import type { PluginLog } from '../../../contracts/log';
import type { KeyedSlotReader } from '../../../contracts/state';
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
  // The clock's epoch ms, read once when the reminder is made.
  now(): number;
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

// Which held stages a pass names beside the ones a turn up to `lastTurn` took in: `lostHandOffs`, one whose hand-off
// was never sent, which only a turn end may call lost, since a fresh hold's send is still in flight; `heldBefore`, one
// held before that epoch ms, in an earlier app run, whatever its hand-off holds, or none for null.
interface StageRules {
  lastTurn: number;
  lostHandOffs: boolean;
  heldBefore: number | null;
}

function formsParagraph(forms: readonly DueForm[]): string {
  const list = forms
    .map(
      (form) =>
        `"${form.heading}" from ${form.workerTitle} (round_id ${form.roundId})`,
    )
    .join('; ');
  return `Worker forms wait for your review: ${list}. Review each with pass_round, send_back_round or answer_round (before the user) or release_round or return_round (after the user); a form holding a look sign-off takes pass_round or send_back_round with the look critic's verdict and a form holding a memory review takes pass_round, never answer_round. This reminder comes once per form.`;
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
// present; the pinned manager rules read its wording.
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

// The stages `flows` holds for `managerId`'s review that `rules` names and `reminded` does not hold, in `flows` order.
function dueStages(
  flows: KeyedSlotReader<SessionFlow>,
  managerId: string,
  rules: StageRules,
  reminded: ReadonlySet<string>,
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
    const takenInTurn = review.handOff?.takenInTurn ?? null;
    const isTakenIn = takenInTurn !== null && takenInTurn <= rules.lastTurn;
    const isLostHandOff = rules.lostHandOffs && review.handOff === null;
    const isFromAnEarlierRun =
      rules.heldBefore !== null && review.heldAt < rules.heldBefore;
    const isDue =
      (isTakenIn || isLostHandOff || isFromAnEarlierRun) &&
      !reminded.has(stageKey(managerId, workerId, review.heldAt));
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
// and every held stage already held when the part starts. A stage whose hand-off was never sent is named at a turn
// end, and one held in an earlier app run is named as soon as `flows` holds it once `seed` has run, since workflow opens
// its flows only after the seed. A process end (`rested`) forgets the turn. Reminded forms and stages live in memory,
// each dropped once it leaves `held` or `flows`, so a round that comes back, a stage held again, or a hold that moves
// to another manager, is named again; a send that fails forgets its keys, so the next turn end or change sends them
// again.
export function createReviewReminder(deps: ReviewReminderDeps): {
  finished(event: {
    sessionId: string;
    how: 'idle' | 'rested';
    turn: number;
  }): void;
  // Reminds each real manager of the taken-in forms `held` holds for it and the stages `flows` holds for it, once the
  // managers are known.
  seed(): void;
  dispose(): void;
} {
  const { held, flows, log } = deps;
  const createdAt = deps.now();
  const remindedForms = new Set<string>();
  const remindedStages = new Set<string>();
  // Each manager's last turn that finished idle.
  const lastFinished = new Map<string, number>();
  let seeded = false;

  const heldBefore = (): number | null => (seeded ? createdAt : null);

  const remind = (
    managerId: string,
    forms: readonly DueForm[],
    stages: readonly HeldStage[],
  ): void => {
    const formKeys = forms.map((form) => formKey(managerId, form.roundId));
    const stageKeys = stages.map((stage) =>
      stageKey(managerId, stage.workerRowId, stage.heldAt),
    );
    for (const key of formKeys) {
      remindedForms.add(key);
    }
    for (const key of stageKeys) {
      remindedStages.add(key);
    }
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
        for (const key of formKeys) {
          remindedForms.delete(key);
        }
        for (const key of stageKeys) {
          remindedStages.delete(key);
        }
      },
    );
  };

  const remindDue = (managerId: string, rules: StageRules): void => {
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
        lostHandOffs: false,
        heldBefore: heldBefore(),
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
  };

  const heldHeard = held.on(() => {
    forgetLeftRounds();
    remindChanged();
  });
  const flowsHeard = flows.on(() => {
    forgetLeftStages();
    remindChanged();
  });

  return {
    finished({ sessionId, how, turn }) {
      if (!deps.isManager(sessionId)) {
        return;
      }
      if (how === 'rested') {
        lastFinished.delete(sessionId);
        return;
      }
      lastFinished.set(sessionId, turn);
      remindDue(sessionId, {
        lastTurn: turn,
        lostHandOffs: true,
        heldBefore: heldBefore(),
      });
    },
    seed() {
      seeded = true;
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
          lostHandOffs: true,
          heldBefore: createdAt,
        });
      }
    },
    dispose() {
      heldHeard.dispose();
      flowsHeard.dispose();
    },
  };
}
