import type { Clock, Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { SendRequest, SendResult } from '../contract';
import type { QuestionDeadline } from './question-deadlines';

// The longest one deadline timer waits before it looks again.
export const DEADLINE_CHECK_MAX_MS = 86_400_000;

// How long after a failed `question-unanswered` send it is tried again.
export const UNANSWERED_RETRY_MS = 60_000;

// `deadlines` reads the open questions' deadlines; `onSent` hears each stored
// send.
export interface AppEventsDeps {
  deadlines(): readonly QuestionDeadline[];
  send(request: SendRequest): Promise<SendResult>;
  onSent(listener: () => void): Disposable;
  clock: Clock;
  timers: Timers;
  log: PluginLog;
}

function unansweredBody(deadline: QuestionDeadline): string {
  const passed = `No answer to #${deadline.questionId} by its deadline.`;
  return deadline.onNoAnswer === null
    ? passed
    : `${passed} You said you would: ${deadline.onNoAnswer}`;
}

function unansweredRequest(deadline: QuestionDeadline): SendRequest {
  return {
    from: { app: 'mailbox' },
    to: deadline.to,
    kind: 'question-unanswered',
    body: unansweredBody(deadline),
    refs: [],
    important: false,
    replyTo: null,
    forwardOf: null,
    answerBy: null,
    onNoAnswer: null,
    key: `question-unanswered:${deadline.questionId}`,
    data: {
      kind: 'question-unanswered',
      questionId: deadline.questionId,
      onNoAnswer: deadline.onNoAnswer,
    },
  };
}

export function signedInRequest(rowId: string): SendRequest {
  return {
    from: { app: 'mailbox' },
    to: [rowId],
    kind: 'signed-in',
    body: "The login of this session's profile works again. The provider refused your last turn while it was signed out, so carry on from where you stopped. Subagents that were running may have been refused too: check them before you rely on them.",
    refs: [],
    important: false,
    replyTo: null,
    forwardOf: null,
    answerBy: null,
    onNoAnswer: null,
    key: null,
    data: { kind: 'signed-in' },
  };
}

// The mailbox's own app events: a `question-unanswered` to the asker, and to
// the manager a question between two of its workers was copied to, once the
// question's `answerBy` passes with no answer, a failed send tried again
// `UNANSWERED_RETRY_MS` later.
export function startAppEvents(deps: AppEventsDeps): Disposable {
  const { clock, timers, log } = deps;
  const sending = new Set<number>();
  // Question id → when a failed send is tried again.
  const retryAt = new Map<number, number>();
  let handle: number | null = null;
  let isStopped = false;

  const openDeadlines = (): QuestionDeadline[] =>
    deps
      .deadlines()
      .filter(({ questionId }) => !sending.has(questionId))
      .map((deadline) => ({
        ...deadline,
        due: Math.max(deadline.due, retryAt.get(deadline.questionId) ?? 0),
      }))
      .toSorted((a, b) => a.due - b.due);

  const sendUnanswered = (deadline: QuestionDeadline): void => {
    const { questionId } = deadline;
    const failed = (why: string): void => {
      log(`question-unanswered for #${questionId} ${why}`);
      retryAt.set(questionId, clock.now() + UNANSWERED_RETRY_MS);
    };
    sending.add(questionId);
    deps
      .send(unansweredRequest(deadline))
      .then((result) => {
        if (result.ok) {
          retryAt.delete(questionId);
        } else {
          failed(`refused: ${result.refusal}`);
        }
      })
      .catch((error: unknown) => {
        failed(`not sent: ${errorText(error)}`);
      })
      .finally(() => {
        sending.delete(questionId);
        schedule();
      });
  };

  const fire = (): void => {
    handle = null;
    if (isStopped) {
      return;
    }
    const now = clock.now();
    for (const deadline of openDeadlines()) {
      if (deadline.due <= now) {
        sendUnanswered(deadline);
      }
    }
    schedule();
  };

  const schedule = (): void => {
    if (handle !== null) {
      timers.clear(handle);
      handle = null;
    }
    const [earliest] = openDeadlines();
    const hasNothingToWaitFor = isStopped || earliest === undefined;
    if (hasNothingToWaitFor) {
      return;
    }
    const wait = Math.max(0, earliest.due - clock.now());
    handle = timers.set(fire, Math.min(wait, DEADLINE_CHECK_MAX_MS));
  };

  const sent = deps.onSent(schedule);
  schedule();

  return {
    dispose() {
      isStopped = true;
      sent.dispose();
      if (handle !== null) {
        timers.clear(handle);
        handle = null;
      }
    },
  };
}
