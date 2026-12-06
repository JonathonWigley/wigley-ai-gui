import type { MailMessage, Receipt } from '../contract';

// The plugin data folders of the day files, `<YYYY-MM-DD>.jsonl` each.
export const MESSAGES_FOLDER = 'messages';
export const RECEIPTS_FOLDER = 'receipts';
// `{ "next": <id> }`: the next id to hand out.
export const SEQUENCE_FILE = 'sequence.json';
// A JSON array of the row ids under a stop hold.
export const HOLDS_FILE = 'holds.json';

// The mailbox's message and receipt logs, its id sequence and its holds.
// `load` returns every message in id order and every receipt in log order.
// `nextId` hands out an id above every id handed out before and every id
// `load` or `appendMessage` saw, so it is called after `load`. `days` lists the
// day files on disk by folder, oldest first; `deleteDays` removes the named
// ones. `settled` resolves once every write called before it is done.
export interface MailStore {
  load(): Promise<{
    messages: readonly MailMessage[];
    receipts: readonly Receipt[];
    holds: readonly string[];
  }>;
  nextId(): Promise<number>;
  appendMessage(message: MailMessage): Promise<void>;
  appendReceipt(receipt: Receipt): Promise<void>;
  writeHolds(rowIds: readonly string[]): Promise<void>;
  days(): Promise<{
    messages: readonly string[];
    receipts: readonly string[];
  }>;
  deleteDays(days: {
    messages: readonly string[];
    receipts: readonly string[];
  }): Promise<void>;
  settled(): Promise<void>;
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

// The local date of epoch milliseconds `at`, as `YYYY-MM-DD`: the day file a
// message or receipt is written to.
export function dayOf(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
}
