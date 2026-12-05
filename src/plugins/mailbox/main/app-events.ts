import type { Clock, Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import type { SendRequest, SendResult } from '../contract';
import type { QuestionDeadline } from './question-deadlines';

// The longest one deadline timer waits before it looks again.
export const DEADLINE_CHECK_MAX_MS = 86_400_000;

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

// The mailbox's own app events: a `question-unanswered` to the asker, and to
// the manager a question between two of its workers was copied to, once the
// question's `answerBy` passes with no answer. One timer waits for the
// earliest open deadline, at most `DEADLINE_CHECK_MAX_MS` at a time, and is
// set again at start and after every send.
export function startAppEvents(deps: AppEventsDeps): Disposable {
  const { clock, timers, log } = deps;
  const sending = new Set<number>();
  let handle: number | null = null;
  let isStopped = false;

  const openDeadlines = (): QuestionDeadline[] =>
    deps
      .deadlines()
      .filter(({ questionId }) => !sending.has(questionId))
      .sort((a, b) => a.due - b.due);

  const sendUnanswered = (deadline: QuestionDeadline): void => {
    sending.add(deadline.questionId);
    deps
      .send(unansweredRequest(deadline))
      .then((result) => {
        if (!result.ok) {
          log(
            `question-unanswered for #${deadline.questionId} refused: ${result.refusal}`,
          );
        }
      })
      .catch((error: unknown) => {
        log(
          `question-unanswered for #${deadline.questionId} not sent: ${errorText(error)}`,
        );
      })
      .finally(() => sending.delete(deadline.questionId));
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
    if (isStopped || earliest === undefined) {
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
