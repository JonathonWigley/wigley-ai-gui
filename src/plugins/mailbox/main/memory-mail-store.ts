import type { MailMessage, Receipt } from '../contract';
import { dayOf, type MailStore } from './mail-store';

function append<T>(byDay: Map<string, T[]>, day: string, record: T): void {
  const records = byDay.get(day) ?? [];
  records.push(record);
  byDay.set(day, records);
}

function inDayOrder<T>(byDay: ReadonlyMap<string, readonly T[]>): T[] {
  return [...byDay.keys()].toSorted().flatMap((day) => byDay.get(day) ?? []);
}

// The store held in maps by day, touching no file: the double tests use and
// the store a demo stage swaps in.
export function createMemoryMailStore(): MailStore {
  const messages = new Map<string, MailMessage[]>();
  const receipts = new Map<string, Receipt[]>();
  let holds: readonly string[] = [];
  let next = 1;
  let highestId = 0;
  return {
    async load() {
      return {
        messages: inDayOrder(messages).toSorted((a, b) => a.id - b.id),
        receipts: inDayOrder(receipts),
        holds: [...holds],
      };
    },
    async nextId() {
      const id = Math.max(next, highestId + 1, 1);
      next = id + 1;
      return id;
    },
    async appendMessage(message) {
      append(messages, dayOf(message.at), message);
      highestId = Math.max(highestId, message.id);
    },
    async appendReceipt(receipt) {
      append(receipts, dayOf(receipt.at), receipt);
    },
    async writeHolds(rowIds) {
      holds = [...rowIds];
    },
    async days() {
      return {
        messages: [...messages.keys()].toSorted(),
        receipts: [...receipts.keys()].toSorted(),
      };
    },
    async deleteDays(days) {
      days.messages.forEach((day) => messages.delete(day));
      days.receipts.forEach((day) => receipts.delete(day));
    },
    async settled() {},
  };
}
