import { describe, expect, it } from 'vitest';
import type { LinesState, MailMessage, Sender } from '../contract';
import { mailMessage, receipt } from './mail-store.test-support';
import { VIEW_MAIL_MAX, viewMailOf } from './views';

const LINES: LinesState = {
  managers: { 'row-m': {} },
  workers: { 'row-w1': 'row-m', 'row-w2': 'row-m' },
};

function agent(rowId: string): Sender {
  return { agent: { rowId, agentId: null, title: rowId } };
}

function message(
  id: number,
  from: string,
  to: string,
  copies: string[] = [],
): MailMessage {
  return mailMessage({ id, from: agent(from), to: [to], copies });
}

const OWN_SEND = message(1, 'row-m', 'row-w1');
const COPIED = message(2, 'row-w1', 'row-w2', ['row-m']);
const BETWEEN_WORKERS = message(3, 'row-w2', 'row-w1');
const UNRELATED = message(4, 'row-u1', 'row-u2');

function delivered(messageId: number, rowId: string, turn: number) {
  return receipt({ messageId, rowId, state: 'delivered', turn });
}

const OWN_DELIVERED = delivered(1, 'row-w1', 2);
const COPY_QUEUED = receipt({ messageId: 2, rowId: 'row-m', copy: true });
const UNRELATED_DELIVERED = delivered(4, 'row-u2', 1);
const PEER_DELIVERED = delivered(2, 'row-w2', 5);

const LOG = [UNRELATED, BETWEEN_WORKERS, OWN_SEND, COPIED];
const RECEIPTS = [
  COPY_QUEUED,
  OWN_DELIVERED,
  UNRELATED_DELIVERED,
  PEER_DELIVERED,
];

describe('viewMailOf', () => {
  it.each([
    {
      name: 'a manager',
      rowId: 'row-m',
      expected: [
        { message: OWN_SEND, receipts: [OWN_DELIVERED] },
        { message: COPIED, receipts: [COPY_QUEUED, PEER_DELIVERED] },
        { message: BETWEEN_WORKERS, receipts: [] },
      ],
    },
    {
      name: 'a worker',
      rowId: 'row-w2',
      expected: [
        { message: COPIED, receipts: [COPY_QUEUED, PEER_DELIVERED] },
        { message: BETWEEN_WORKERS, receipts: [] },
      ],
    },
  ])('$name', ({ rowId, expected }) => {
    expect(viewMailOf(rowId, LOG, RECEIPTS, LINES)).toEqual(expected);
  });

  it.each([
    { count: VIEW_MAIL_MAX, firstId: 1 },
    { count: VIEW_MAIL_MAX + 1, firstId: 2 },
  ])('viewMailOf_$count messages_KeepsTheNewest', ({ count, firstId }) => {
    const log = Array.from({ length: count }, (_, index) =>
      message(count - index, 'row-u1', 'row-u2'),
    );

    const ids = viewMailOf('row-u2', log, [], LINES).map(
      (mail) => mail.message.id,
    );

    expect(ids).toHaveLength(VIEW_MAIL_MAX);
    expect(ids[0]).toBe(firstId);
    expect(ids.at(-1)).toBe(count);
  });
});
