import type { PresenterHook } from '../../../contracts/presenter-route';
import { MANAGER_REVIEW_NOTE } from './review-note';

// The behaviours a manager's presenter route registers, in hand-off order; the managing-workers skill reads their
// lines. `before-user`: the Answers forms switch, then the review pointer. `after-user`: the answer review.
// `turn-end`: the nudge.
export function createManagerHooks(deps: {
  answersForms(managerId: string): boolean;
}): readonly PresenterHook[] {
  return [
    {
      stop: 'before-user',
      line: (event) =>
        deps.answersForms(event.presentIn)
          ? 'Answers forms switch: on. You may answer design and scope questions you are sure of with answer_round, as well as unblock and approval questions.'
          : 'Answers forms switch: off. You may answer unblock and approval questions with answer_round; pass design and scope questions to the user.',
    },
    { stop: 'before-user', line: () => MANAGER_REVIEW_NOTE },
    {
      stop: 'after-user',
      line: () =>
        `${MANAGER_REVIEW_NOTE} Before the worker gets these answers, check them against the user's earlier decisions, the notes in this form, and what each pick leaves undefined for the worker. Never change an answer yourself.`,
    },
    {
      stop: 'turn-end',
      line: (event) =>
        `${MANAGER_REVIEW_NOTE} Then nudge the worker with run_command chat.sendTo, arg { sessionId: "${event.ownerSessionId}", text }, or ask the user with your own form.`,
    },
  ];
}
