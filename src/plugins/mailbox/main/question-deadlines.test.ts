import { describe, expect, it } from 'vitest';
import type { MailMessage } from '../contract';
import { localAt, mailMessage } from './mail-store.test-support';
import { openDeadlines } from './question-deadlines';

const ASKED_AT = localAt(4, 9, 0);

// A worker's question to a peer, copied to their manager, due in 15 minutes.
const QUESTION = mailMessage({
  id: 5,
  at: ASKED_AT,
  from: { agent: { rowId: 'row-w1', agentId: null, title: 'One' } },
  to: ['row-w2'],
  copies: ['row-mgr'],
  kind: 'question',
  answerBy: 15,
  onNoAnswer: 'I take the form',
});

function answerTo(replyTo: number): MailMessage {
  return mailMessage({ id: 6, kind: 'answer', replyTo });
}

const REPORTED = mailMessage({
  id: 7,
  from: { app: 'mailbox' },
  kind: 'question-unanswered',
  data: {
    kind: 'question-unanswered',
    questionId: 5,
    onNoAnswer: 'I take the form',
  },
});

const OPEN = {
  questionId: 5,
  due: ASKED_AT + 15 * 60_000,
  to: ['row-w1', 'row-mgr'],
  onNoAnswer: 'I take the form',
};

describe('openDeadlines', () => {
  it.each([
    {
      name: 'no answerBy',
      messages: [{ ...QUESTION, answerBy: null }],
      expected: [],
    },
    { name: 'unanswered', messages: [QUESTION], expected: [OPEN] },
    {
      name: 'answered by an answer naming it',
      messages: [QUESTION, answerTo(5)],
      expected: [],
    },
    {
      name: 'an answer naming another id',
      messages: [QUESTION, answerTo(4)],
      expected: [OPEN],
    },
    {
      name: 'already reported unanswered',
      messages: [QUESTION, REPORTED],
      expected: [],
    },
  ])('$name', ({ messages, expected }) => {
    expect(openDeadlines(messages)).toEqual(expected);
  });
});
