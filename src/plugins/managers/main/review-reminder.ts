import type { MessageNotice } from '../../../contracts/agent';
import type { PluginLog } from '../../../contracts/log';
import type { KeyedSlotReader } from '../../../contracts/state';
import type { ChatMainExports } from '../../chat/contract';
import type { HeldRound } from '../../forms/contract';
import { sendIntoTurnOrSend } from './send-into-turn-or-send';

export interface ReviewReminderDeps {
  // A row in the real state's managers; demo managers are left out.
  isManager(rowId: string): boolean;
  held: KeyedSlotReader<readonly HeldRound[]>;
  chat: Pick<ChatMainExports, 'send' | 'sendIntoTurn'>;
  title(rowId: string): string;
  // The clock's epoch ms, read into each reminder's notice id.
  now(): number;
  log: PluginLog;
}

// A held worker form a reminder names.
interface DueForm {
  heading: string;
  workerTitle: string;
  roundId: string;
}

// The message a manager gets about the worker forms that wait for its review; the managing-workers skill reads its
// wording.
export function reviewReminderText(forms: readonly DueForm[]): string {
  const list = forms
    .map(
      (form) =>
        `"${form.heading}" from ${form.workerTitle} (round_id ${form.roundId})`,
    )
    .join('; ');
  return `Worker forms wait for your review: ${list}. Review each with pass_round, send_back_round or answer_round (before the user) or release_round or return_round (after the user); a form holding a look sign-off takes pass_round or send_back_round with the look critic's verdict, never answer_round. This reminder comes once per form.`;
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
        !reminded.has(reminderKey(managerId, round.roundId));
      if (isDue) {
        due.push({
          heading: round.heading,
          workerTitle: title(workerId),
          roundId: round.roundId,
        });
      }
    }
  }
  return due;
}

// The `reminded` key of a round held for a manager: a hold that moves to another manager is a new key, reminded again.
function reminderKey(managerId: string, roundId: string): string {
  return `${managerId}\n${roundId}`;
}

// Reminds a real manager once of each held worker form a turn of it took in and it has not reviewed: at the idle end
// of the turn, or at once when the hand-off lands after that turn already ended, and at `seed`, of every taken-in
// form already held when the part starts. A process end (`rested`) reminds of nothing and forgets the turn, as it
// releases the holds. Reminded manager and round pairs live in memory, dropped once they leave `held`, so a round that
// comes back, or a hold that moves to another manager, is named again; a send that fails forgets its ids, so the next
// turn end or `held` change sends them again.
export function createReviewReminder(deps: ReviewReminderDeps): {
  finished(event: {
    sessionId: string;
    how: 'idle' | 'rested';
    turn: number;
  }): void;
  // Reminds each real manager of the taken-in forms `held` holds for it, once the managers are known.
  seed(): void;
  dispose(): void;
} {
  const { chat, held, log } = deps;
  const reminded = new Set<string>();
  // Each manager's last turn that finished idle.
  const lastFinished = new Map<string, number>();
  // Reminders made so far, so two in one millisecond keep two notice ids.
  let reminderCount = 0;

  const remind = (managerId: string, forms: readonly DueForm[]): void => {
    const roundIds = forms.map((form) => form.roundId);
    for (const roundId of roundIds) {
      reminded.add(reminderKey(managerId, roundId));
    }
    const managerTitle = deps.title(managerId);
    const notice: MessageNotice = {
      id: `review-reminder:${managerId}:${deps.now()}:${reminderCount++}`,
      from: 'Forms',
      kind: 'note',
      summary: 'worker forms wait for review',
    };
    log(`review reminder: ${forms.length} forms → ${managerTitle}`);
    sendIntoTurnOrSend(
      chat,
      managerId,
      reviewReminderText(forms),
      (reason) => {
        log(`review reminder not sent to ${managerTitle}: ${reason}`);
        for (const roundId of roundIds) {
          reminded.delete(reminderKey(managerId, roundId));
        }
      },
      notice,
    );
  };

  const remindDue = (managerId: string, lastTurn: number): void => {
    const forms = dueForms(held, managerId, lastTurn, reminded, deps.title);
    if (forms.length > 0) {
      remind(managerId, forms);
    }
  };

  const forgetLeftRounds = (): void => {
    const heldKeys = new Set<string>();
    for (const rounds of held.all().values()) {
      for (const round of rounds) {
        heldKeys.add(reminderKey(round.presentIn, round.roundId));
      }
    }
    for (const key of reminded) {
      if (!heldKeys.has(key)) {
        reminded.delete(key);
      }
    }
  };

  const heard = held.on(() => {
    forgetLeftRounds();
    for (const [managerId, lastTurn] of lastFinished) {
      if (!deps.isManager(managerId)) {
        lastFinished.delete(managerId);
        continue;
      }
      remindDue(managerId, lastTurn);
    }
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
      remindDue(sessionId, turn);
    },
    seed() {
      const managerIds = new Set<string>();
      for (const rounds of held.all().values()) {
        for (const round of rounds) {
          if (deps.isManager(round.presentIn)) {
            managerIds.add(round.presentIn);
          }
        }
      }
      for (const managerId of managerIds) {
        remindDue(managerId, Number.POSITIVE_INFINITY);
      }
    },
    dispose() {
      heard.dispose();
    },
  };
}
