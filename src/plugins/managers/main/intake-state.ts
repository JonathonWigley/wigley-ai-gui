import { isJsonObject, type JsonObject } from '../../../shared/json';
import {
  INITIATIVE_WAITS_KINDS,
  type Initiative,
  type InitiativeWaits,
} from '../contract';

// One ledger `intake ledgers --json` lists: `path` is its `intake.jsonl`, `managerSession` is null when the ledger's
// charter names no manager, and `parent` is its parent domain's name, null on a root, on a non-domain ledger and from
// an `intake` that prints none. `kind` is kept whatever its word, so a reader picks the kinds it shows.
export interface IntakeLedger {
  ledger: string;
  kind: string;
  managerSession: string | null;
  path: string;
  parent: string | null;
}

// Why the output was not read: a version other than 1, or a shape version 1 does not allow, the reason naming the
// first field path it could not read (`ledgers.2.path`).
export type IntakeUnread =
  | { kind: 'unknownVersion'; version: unknown }
  | { kind: 'invalid'; reason: string };

export type LedgersRead =
  | { kind: 'ok'; ledgers: IntakeLedger[] }
  | IntakeUnread;

// `skipped` holds the reason each unreadable item was left out, so the rest of the ledger still reads.
export type LedgerShowRead =
  | {
      kind: 'ok';
      ledger: string;
      managerSession: string | null;
      initiatives: Initiative[];
      skipped: string[];
    }
  | IntakeUnread;

const STATES: readonly Initiative['state'][] = [
  'new',
  'routed',
  'in progress',
  'done',
  'parked',
  'dropped',
];

// Reads `intake ledgers --json`, version 1 only, every ledger whatever its kind, in the tool's order.
export function readLedgers(stdout: string): LedgersRead {
  const output = readVersionOne(stdout);
  if (output.kind !== 'one') {
    return output;
  }
  const { ledgers } = output.fields;
  if (!Array.isArray(ledgers)) {
    return { kind: 'invalid', reason: unread(ledgers, 'ledgers', 'an array') };
  }
  const read: IntakeLedger[] = [];
  for (const [index, entry] of ledgers.entries()) {
    const ledger = readLedger(entry, `ledgers.${index}`);
    if (typeof ledger === 'string') {
      return { kind: 'invalid', reason: ledger };
    }
    read.push(ledger);
  }
  return { kind: 'ok', ledgers: read };
}

// Reads `intake show <ledger> --json`, version 1 only: each item in the tool's order, closed ones included, its
// `request` as the text, an empty or missing `owner` or `title` as null, and a missing `waits` or `waits.text` as null,
// an empty text too. An item with an unknown state word, an `open` that is no boolean, a request that is no string, an
// owner or title that is neither null nor a string, a `waits` that is neither null nor an object of a known kind and a
// string or null text, or an id or update time that is no string is skipped.
export function readLedgerShow(stdout: string): LedgerShowRead {
  const output = readVersionOne(stdout);
  if (output.kind !== 'one') {
    return output;
  }
  const { ledger, items } = output.fields;
  const managerSession = output.fields.manager_session;
  if (typeof ledger !== 'string') {
    return { kind: 'invalid', reason: unread(ledger, 'ledger', 'a string') };
  }
  if (managerSession !== null && typeof managerSession !== 'string') {
    return {
      kind: 'invalid',
      reason: unread(managerSession, 'manager_session', 'a string or null'),
    };
  }
  if (!Array.isArray(items)) {
    return { kind: 'invalid', reason: unread(items, 'items', 'an array') };
  }
  const initiatives: Initiative[] = [];
  const skipped: string[] = [];
  for (const [index, item] of items.entries()) {
    const initiative = readItem(item, `items.${index}`);
    if (typeof initiative === 'string') {
      skipped.push(initiative);
    } else {
      initiatives.push(initiative);
    }
  }
  return { kind: 'ok', ledger, managerSession, initiatives, skipped };
}

function readVersionOne(
  stdout: string,
): { kind: 'one'; fields: JsonObject } | IntakeUnread {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return { kind: 'invalid', reason: 'not JSON' };
  }
  if (!isJsonObject(parsed)) {
    return { kind: 'invalid', reason: 'not a JSON object' };
  }
  if (parsed.version !== 1) {
    return { kind: 'unknownVersion', version: parsed.version };
  }
  return { kind: 'one', fields: parsed };
}

// The ledger, or the reason it does not read.
function readLedger(value: unknown, at: string): IntakeLedger | string {
  if (!isJsonObject(value)) {
    return unread(value, at, 'an object');
  }
  const { ledger, kind, path, parent } = value;
  const managerSession = value.manager_session;
  if (typeof ledger !== 'string') {
    return unread(ledger, `${at}.ledger`, 'a string');
  }
  if (typeof kind !== 'string') {
    return unread(kind, `${at}.kind`, 'a string');
  }
  if (managerSession !== null && typeof managerSession !== 'string') {
    return unread(managerSession, `${at}.manager_session`, 'a string or null');
  }
  if (typeof path !== 'string') {
    return unread(path, `${at}.path`, 'a string');
  }
  if (parent !== undefined && parent !== null && typeof parent !== 'string') {
    return unread(parent, `${at}.parent`, 'a string or null');
  }
  return {
    ledger,
    kind,
    managerSession,
    path,
    parent: typeof parent === 'string' ? parent : null,
  };
}

// The item as an initiative, or the reason it is skipped.
function readItem(value: unknown, at: string): Initiative | string {
  if (!isJsonObject(value)) {
    return unread(value, at, 'an object');
  }
  const { id, request, title, state, open, owner, updated } = value;
  const word = STATES.find((each) => each === state);
  if (typeof id !== 'string') {
    return unread(id, `${at}.id`, 'a string');
  }
  if (typeof request !== 'string') {
    return unread(request, `${at}.request`, 'a string');
  }
  if (title !== undefined && title !== null && typeof title !== 'string') {
    return unread(title, `${at}.title`, 'a string or null');
  }
  if (word === undefined) {
    return unread(state, `${at}.state`, `one of ${STATES.join(', ')}`);
  }
  if (typeof open !== 'boolean') {
    return unread(open, `${at}.open`, 'a boolean');
  }
  if (owner !== undefined && owner !== null && typeof owner !== 'string') {
    return unread(owner, `${at}.owner`, 'a string or null');
  }
  const waits = readWaits(value.waits, `${at}.waits`);
  if (typeof waits === 'string') {
    return waits;
  }
  if (typeof updated !== 'string') {
    return unread(updated, `${at}.updated`, 'a string');
  }
  return {
    id,
    text: request,
    title: typeof title === 'string' && title !== '' ? title : null,
    state: word,
    open,
    owner: typeof owner === 'string' && owner !== '' ? owner : null,
    waits,
    updated,
  };
}

// The item's waits, null for none, or the reason it is skipped.
function readWaits(
  value: unknown,
  at: string,
): InitiativeWaits | null | string {
  if (value === undefined || value === null) {
    return null;
  }
  if (!isJsonObject(value)) {
    return unread(value, at, 'an object or null');
  }
  const { kind, text } = value;
  const word = INITIATIVE_WAITS_KINDS.find((each) => each === kind);
  if (word === undefined) {
    return unread(
      kind,
      `${at}.kind`,
      `one of ${INITIATIVE_WAITS_KINDS.join(', ')}`,
    );
  }
  if (text !== undefined && text !== null && typeof text !== 'string') {
    return unread(text, `${at}.text`, 'a string or null');
  }
  return {
    kind: word,
    text: typeof text === 'string' && text !== '' ? text : null,
  };
}

function unread(value: unknown, at: string, expected: string): string {
  return value === undefined ? `${at} is missing` : `${at} is not ${expected}`;
}
