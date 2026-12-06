import { describe, expect, it, vi } from 'vitest';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import type { SendRequest, SendResult } from '../contract';
import {
  DEADLINE_CHECK_MAX_MS,
  startAppEvents,
  UNANSWERED_RETRY_MS,
} from './app-events';
import { localAt } from './mail-store.test-support';
import type { QuestionDeadline } from './question-deadlines';

const NOW = localAt(5, 9, 0);
const MINUTE = 60_000;

// A macrotask, so every pending promise chain settles first.
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function deadline(
  questionId: number,
  due: number,
  onNoAnswer: string | null = null,
): QuestionDeadline {
  return { questionId, due, to: ['row-a', 'row-m'], onNoAnswer };
}

function questionIdOf(request: SendRequest): number | null {
  return request.data?.kind === 'question-unanswered'
    ? request.data.questionId
    : null;
}

// App events over `open` deadlines and a clock the test moves. The first
// `failures` sends reject; each other send, once it settles, closes its
// question as the stored event does and tells the `onSent` listener.
function startEvents(open: QuestionDeadline[], failures = 0) {
  const fake = { now: NOW, open, sentListener: (): void => undefined };
  const { timers, armed, fireAll } = fakeTimers();
  let failuresLeft = failures;
  const send = vi.fn(async (request: SendRequest): Promise<SendResult> => {
    await Promise.resolve();
    if (failuresLeft > 0) {
      failuresLeft -= 1;
      throw new Error('disk full');
    }
    const questionId = questionIdOf(request);
    fake.open = fake.open.filter((each) => each.questionId !== questionId);
    fake.sentListener();
    return { ok: true, id: 90, receipts: new Promise(() => undefined) };
  });
  startAppEvents({
    deadlines: () => fake.open,
    send,
    onSent: (listener) => {
      fake.sentListener = listener;
      return { dispose: () => (fake.sentListener = () => undefined) };
    },
    clock: { now: () => fake.now },
    timers,
    log: () => undefined,
  });
  // Moves the clock to `at` and fires every armed timer.
  const fireAt = (at: number) => {
    fake.now = at;
    fireAll();
  };
  return { fake, armed, send, fireAt };
}

describe('startAppEvents', () => {
  it('sends question-unanswered once when a deadline passes', async () => {
    const due = NOW + 5 * MINUTE;
    const { send, fireAt } = startEvents([deadline(3, due, 'I take the form')]);

    fireAt(due);
    fireAt(due);
    await settle();
    fireAt(due + MINUTE);
    await settle();

    expect(send.mock.calls.map(([request]) => request)).toEqual([
      {
        from: { app: 'mailbox' },
        to: ['row-a', 'row-m'],
        kind: 'question-unanswered',
        body: 'No answer to #3 by its deadline. You said you would: I take the form',
        refs: [],
        important: false,
        replyTo: null,
        forwardOf: null,
        answerBy: null,
        onNoAnswer: null,
        key: 'question-unanswered:3',
        data: {
          kind: 'question-unanswered',
          questionId: 3,
          onNoAnswer: 'I take the form',
        },
      },
    ]);
  });

  it('sends a failed question-unanswered again after the retry wait', async () => {
    const due = NOW + 5 * MINUTE;
    const { armed, send, fireAt } = startEvents([deadline(3, due)], 1);

    fireAt(due);
    await settle();
    const waitAfterFailure = [...armed.values()].map(({ ms }) => ms);
    fireAt(due + UNANSWERED_RETRY_MS);
    await settle();

    expect(waitAfterFailure).toEqual([UNANSWERED_RETRY_MS]);
    expect(send.mock.calls.map(([request]) => questionIdOf(request))).toEqual([
      3, 3,
    ]);
    expect(armed.size).toBe(0);
  });

  it('sends nothing for a question answered before its deadline', () => {
    const due = NOW + 5 * MINUTE;
    const { fake, armed, send, fireAt } = startEvents([deadline(3, due)]);

    fake.open = [];
    fake.sentListener();
    fireAt(due);

    expect(armed.size).toBe(0);
    expect(send).not.toHaveBeenCalled();
  });

  it('sends two deadlines in due order', async () => {
    const later = NOW + 10 * MINUTE;
    const earlier = NOW + 5 * MINUTE;
    const { armed, send, fireAt } = startEvents([
      deadline(3, later),
      deadline(7, earlier),
    ]);
    const firstWait = [...armed.values()].map(({ ms }) => ms);

    fireAt(earlier);
    await settle();
    const sentAtEarlier = send.mock.calls.map(([request]) =>
      questionIdOf(request),
    );
    fireAt(later);
    await settle();

    expect(firstWait).toEqual([5 * MINUTE]);
    expect(sentAtEarlier).toEqual([7]);
    expect(send.mock.calls.map(([request]) => questionIdOf(request))).toEqual([
      7, 3,
    ]);
  });

  it('waits at most a day at a time for a far deadline', () => {
    const due = NOW + 50_000 * MINUTE;
    const { armed, send, fireAt } = startEvents([deadline(3, due)]);
    const firstWait = [...armed.values()].map(({ ms }) => ms);

    fireAt(NOW + DEADLINE_CHECK_MAX_MS);

    expect(firstWait).toEqual([DEADLINE_CHECK_MAX_MS]);
    expect(send).not.toHaveBeenCalled();
    expect([...armed.values()].map(({ ms }) => ms)).toEqual([
      DEADLINE_CHECK_MAX_MS,
    ]);
  });
});
