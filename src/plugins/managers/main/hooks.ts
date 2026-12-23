import type { PresenterHook } from '../../../contracts/presenter-route';
import { MANAGER_REVIEW_NOTE } from './review-note';

// The behaviours a manager's presenter route registers, in hand-off order; the manager rules read their lines.
// `before-user`: the Answers forms switch, then the review pointer. `after-user`: the answer review.
// `turn-end`: the nudge.
export function createManagerHooks(deps: {
  answersForms(managerId: string): boolean;
}): readonly PresenterHook[] {
  return [
    {
      stop: 'before-user',
      line: (event) =>
        deps.answersForms(event.presentIn)
          ? 'Answers forms switch: on. You may answer a whole form with answer_round when you are sure of every item, design and scope questions included. Otherwise pass it with pass_round, with one items entry per answerable item, each carrying its research, settling each item a source answers by the settle test in auri:forms, and send your picks for the rest as recommendations. Send it back with send_back_round and a note when an item needs research nobody did. A form holding a look sign-off is never answered with answer_round: run the look critic, then call pass_round or send_back_round with its verdict in looks. A form holding a memory review is never answered with answer_round either: pass it with pass_round.'
          : 'Answers forms switch: off. You may answer a whole form with answer_round only when every item settles from a source by the settle test in auri:forms, is a small forked item that test leaves to your judgement, or is an unblock or approval question you are sure of. Otherwise pass it with pass_round, with one items entry per answerable item, each carrying its research, settling each item a source answers, and send your picks for the rest as recommendations. Send it back with send_back_round and a note when an item needs research nobody did. A form holding a look sign-off is never answered with answer_round: run the look critic, then call pass_round or send_back_round with its verdict in looks. A form holding a memory review is never answered with answer_round either: pass it with pass_round.',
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
        `${MANAGER_REVIEW_NOTE} Then nudge the worker with send_message, kind answer, replyTo this event's id, to: ["${event.ownerSessionId}"], or ask the user with your own form.`,
    },
  ];
}
