import { describe, expect, it } from 'vitest';
import type { PresenterHookEvent } from '../../../contracts/presenter-route';
import { hookLines } from '../../../shared/presenter-hooks';
import { createManagerHooks } from './hooks';

const SWITCH_OFF =
  'Answers forms switch: off. You may answer a whole form with answer_round only when every item settles from a source by the settle test in auri:forms, is a small forked item that test leaves to your judgement, or is an unblock or approval question you are sure of. Otherwise pass it with pass_round, with one items entry per answerable item, each carrying its research, settling each item a source answers, and send your picks for the rest as recommendations. Send it back with send_back_round and a note when an item needs research nobody did. A form holding a look sign-off is never answered with answer_round: run the look critic, then call pass_round or send_back_round with its verdict in looks. A form holding a memory review is never answered with answer_round either: pass it with pass_round.';
const SWITCH_ON =
  'Answers forms switch: on. You may answer a whole form with answer_round when you are sure of every item, design and scope questions included. Otherwise pass it with pass_round, with one items entry per answerable item, each carrying its research, settling each item a source answers by the settle test in auri:forms, and send your picks for the rest as recommendations. Send it back with send_back_round and a note when an item needs research nobody did. A form holding a look sign-off is never answered with answer_round: run the look critic, then call pass_round or send_back_round with its verdict in looks. A form holding a memory review is never answered with answer_round either: pass it with pass_round.';
const REVIEW = 'Follow your pinned manager rules.';
const ANSWER_REVIEW =
  "Follow your pinned manager rules. Before the worker gets these answers, check them against the user's earlier decisions, the notes in this form, and what each pick leaves undefined for the worker. Never change an answer yourself.";
const NUDGE =
  'Follow your pinned manager rules. Then nudge the worker with send_message, kind answer, replyTo this event\'s id, to: ["row-w"], or ask the user with your own form.';

function formStop(stop: 'before-user' | 'after-user'): PresenterHookEvent {
  return {
    stop,
    ownerSessionId: 'row-w',
    presentIn: 'row-m',
    formId: 'r-1',
    heading: 'Pick one',
  };
}

describe('createManagerHooks', () => {
  it.each([
    {
      given: 'a form before the user, the switch off',
      answersForms: false,
      event: formStop('before-user'),
      lines: [SWITCH_OFF, REVIEW],
    },
    {
      given: 'a form before the user, the switch on',
      answersForms: true,
      event: formStop('before-user'),
      lines: [SWITCH_ON, REVIEW],
    },
    {
      given: "the user's answers",
      answersForms: false,
      event: formStop('after-user'),
      lines: [ANSWER_REVIEW],
    },
    {
      given: "a worker's turn end",
      answersForms: false,
      event: {
        stop: 'turn-end',
        ownerSessionId: 'row-w',
        presentIn: 'row-m',
        how: 'idle',
      } satisfies PresenterHookEvent,
      lines: [NUDGE],
    },
  ])('createManagerHooks_Lines: $given', ({ answersForms, event, lines }) => {
    // The switch belongs to the presenting session, never the owner.
    const hooks = createManagerHooks({
      answersForms: (managerId) => managerId === 'row-m' && answersForms,
    });

    expect(hookLines(hooks, event, () => undefined)).toEqual(lines);
  });
});
