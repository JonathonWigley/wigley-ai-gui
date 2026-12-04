import { describe, expect, it } from 'vitest';
import type { OwedMail, Receipt, ReceiptState } from '../contract';
import { mailMessage, receipt } from './mail-store.test-support';
import { owedOf } from './owed';

// Each row's owed mail as `#<id>`, ` copy` added for a copy.
function summary(
  owed: ReadonlyMap<string, readonly OwedMail[]>,
): Record<string, string[]> {
  return Object.fromEntries(
    [...owed].map(([rowId, mail]) => [
      rowId,
      mail.map(({ message, copy }) => `#${message.id}${copy ? ' copy' : ''}`),
    ]),
  );
}

function boReceipts(...states: ReceiptState[]): Receipt[] {
  return states.map((state) => receipt({ messageId: 1, state }));
}

// A worker's note to Bo, copied to the manager.
const NOTE = mailMessage({ id: 1, to: ['row-bo'], copies: ['row-mgr'] });

describe('owedOf', () => {
  it.each<{ name: string; receipts: Receipt[]; expected: object }>([
    {
      name: 'no receipt',
      receipts: [],
      expected: { 'row-bo': ['#1'], 'row-mgr': ['#1 copy'] },
    },
    {
      name: 'queued',
      receipts: boReceipts('queued'),
      expected: { 'row-bo': ['#1'], 'row-mgr': ['#1 copy'] },
    },
    {
      name: 'held',
      receipts: boReceipts('queued', 'held'),
      expected: { 'row-bo': ['#1'], 'row-mgr': ['#1 copy'] },
    },
    {
      name: 'returned after delivered',
      receipts: boReceipts('queued', 'delivered', 'returned'),
      expected: { 'row-bo': ['#1'], 'row-mgr': ['#1 copy'] },
    },
    {
      name: 'delivered',
      receipts: boReceipts('queued', 'delivered'),
      expected: { 'row-mgr': ['#1 copy'] },
    },
    {
      name: 'read',
      receipts: boReceipts('read'),
      expected: { 'row-mgr': ['#1 copy'] },
    },
    {
      name: 'recorded',
      receipts: boReceipts('recorded'),
      expected: { 'row-mgr': ['#1 copy'] },
    },
    {
      name: 'dropped',
      receipts: boReceipts('dropped'),
      expected: { 'row-mgr': ['#1 copy'] },
    },
    {
      name: 'the copy delivered',
      receipts: [
        receipt({ rowId: 'row-mgr', state: 'delivered', copy: true }),
      ],
      expected: { 'row-bo': ['#1'] },
    },
  ])('$name', ({ receipts, expected }) => {
    expect(summary(owedOf([NOTE], receipts))).toEqual(expected);
  });

  it('owedOf_TwoRecipients_ListsEachInIdOrderWithItsForward', () => {
    const first = mailMessage({ id: 1, to: ['row-bo', 'row-cy'] });
    const second = mailMessage({ id: 2, to: ['row-cy'], forwardOf: 1 });
    const third = mailMessage({ id: 3, to: ['row-bo'], forwardOf: 99 });

    const owed = owedOf([third, first, second], []);

    expect(summary(owed)).toEqual({
      'row-bo': ['#1', '#3'],
      'row-cy': ['#1', '#2'],
    });
    expect(owed.get('row-cy')?.[1].forwarded).toEqual(first);
    expect(owed.get('row-bo')?.[1].forwarded).toBeNull();
  });
});
