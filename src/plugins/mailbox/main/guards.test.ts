import { describe, expect, it } from 'vitest';
import type { MailMessage, SendRequest } from '../contract';
import { DUPLICATE_WINDOW_MS, type GuardLimits, guardRefusal } from './guards';
import { mailMessage } from './mail-store.test-support';

const LIMITS: GuardLimits = { bodyCap: 40, sendsPerMinute: 3 };
const NOW = 1_800_000_000_000;
const ANN = { agent: { rowId: 'row-ann', agentId: null, title: 'Ann' } };
const ANN_SUBAGENT = {
  agent: { rowId: 'row-ann', agentId: 'agent-2', title: 'Ann' },
};

// A valid note from Ann's main agent to Bo and Cy.
function request(fields: Partial<SendRequest> = {}): SendRequest {
  return {
    from: ANN,
    to: ['row-bo', 'row-cy'],
    kind: 'note',
    body: 'The hub is free.',
    refs: [],
    important: false,
    replyTo: null,
    forwardOf: null,
    answerBy: null,
    onNoAnswer: null,
    key: null,
    data: null,
    ...fields,
  };
}

// Ann's message `id`, sent `ago` ms before now, to Dee with its own body.
function sent(
  id: number,
  ago: number,
  fields: Partial<MailMessage> = {},
): MailMessage {
  return mailMessage({
    id,
    at: NOW - ago,
    from: ANN,
    to: ['row-dee'],
    body: `earlier ${id}`,
    ...fields,
  });
}

// `count` of Ann's sends, the oldest `oldestAgo` ms before now.
function sends(count: number, oldestAgo: number): MailMessage[] {
  return Array.from({ length: count }, (_, index) =>
    sent(index + 1, oldestAgo - index),
  );
}

const SAME_BODY = { to: ['row-cy', 'row-bo'], body: 'The hub is free.' };

describe('guardRefusal', () => {
  it.each<{
    name: string;
    request: SendRequest;
    history: readonly MailMessage[];
    limits?: GuardLimits;
    refusal: string | null;
  }>([
    { name: 'a valid note', request: request(), history: [], refusal: null },
    {
      name: 'an empty body',
      request: request({ body: ' \n' }),
      history: [],
      refusal: 'body is empty',
    },
    {
      name: 'a body at the cap',
      request: request({ body: 'x'.repeat(LIMITS.bodyCap) }),
      history: [],
      refusal: null,
    },
    {
      name: 'a body one past the cap',
      request: request({ body: 'x'.repeat(LIMITS.bodyCap + 1) }),
      history: [],
      refusal: `body is ${LIMITS.bodyCap + 1} characters`,
    },
    {
      name: 'an answer with no replyTo',
      request: request({ kind: 'answer' }),
      history: [],
      refusal: 'replyTo',
    },
    {
      name: 'an answer with replyTo',
      request: request({ kind: 'answer', replyTo: 4 }),
      history: [],
      refusal: null,
    },
    {
      name: 'answerBy on a note',
      request: request({ answerBy: 10 }),
      history: [],
      refusal: 'only on a question',
    },
    {
      name: 'onNoAnswer on a note',
      request: request({ onNoAnswer: 'I go on' }),
      history: [],
      refusal: 'only on a question',
    },
    {
      name: 'answerBy on a question',
      request: request({
        kind: 'question',
        answerBy: 10,
        onNoAnswer: 'I go on',
      }),
      history: [],
      refusal: null,
    },
    {
      name: 'the same body to the same recipients inside the window',
      request: request(),
      history: [sent(7, DUPLICATE_WINDOW_MS - 1, SAME_BODY)],
      refusal: 'same as #7',
    },
    {
      name: 'the same body to the same recipients at the window',
      request: request(),
      history: [sent(7, DUPLICATE_WINDOW_MS, SAME_BODY)],
      refusal: null,
    },
    {
      name: 'the same body to the same recipients, sent since with another',
      request: request(),
      history: [
        sent(7, 20_000, SAME_BODY),
        sent(8, 10_000, { to: SAME_BODY.to }),
      ],
      refusal: null,
    },
    {
      name: 'the same body from a subagent of the same row',
      request: request(),
      history: [sent(7, 1_000, { ...SAME_BODY, from: ANN_SUBAGENT })],
      refusal: null,
    },
    {
      name: 'one send fewer than the rate in the window',
      request: request(),
      history: sends(LIMITS.sendsPerMinute - 1, 30_000),
      refusal: null,
    },
    {
      name: 'the rate of sends in the window',
      request: request(),
      history: sends(LIMITS.sendsPerMinute, 30_000),
      refusal: `at most ${LIMITS.sendsPerMinute} messages a minute`,
    },
    {
      name: 'the rate of sends, the oldest 59 999 ms ago',
      request: request(),
      history: sends(LIMITS.sendsPerMinute, 59_999),
      refusal: `at most ${LIMITS.sendsPerMinute} messages a minute`,
    },
    {
      name: 'the rate of sends, the oldest 60 000 ms ago',
      request: request(),
      history: sends(LIMITS.sendsPerMinute, 60_000),
      refusal: null,
    },
    {
      name: 'the rate of sends by a subagent of the same row',
      request: request(),
      history: sends(LIMITS.sendsPerMinute, 30_000).map((message) => ({
        ...message,
        from: ANN_SUBAGENT,
      })),
      refusal: null,
    },
    {
      name: 'a rate setting of 0 and no sends in the window',
      request: request(),
      history: [],
      limits: { ...LIMITS, sendsPerMinute: 0 },
      refusal: null,
    },
    {
      name: 'a rate setting of 0 and one send in the window',
      request: request(),
      history: sends(1, 30_000),
      limits: { ...LIMITS, sendsPerMinute: 0 },
      refusal: 'at most 1 messages a minute',
    },
    {
      name: 'an app sender',
      request: request({ from: { app: 'managers' }, body: '' }),
      history: [],
      refusal: null,
    },
  ])('$name', ({ request: given, history, limits = LIMITS, refusal }) => {
    const refused = guardRefusal(given, history, NOW, limits);

    if (refusal === null) {
      expect(refused).toBeNull();
    } else {
      expect(refused).toContain(refusal);
    }
  });
});
