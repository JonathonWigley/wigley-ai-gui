import { isJsonObject, type JsonObject } from '../../../shared/json';
import {
  cardIdOf,
  type DoneLine,
  INITIATIVE_WAITS_KINDS,
  type Initiative,
  type InitiativeAsk,
  type InitiativeOrigin,
  type InitiativeVerdict,
  isVerdictKind,
  type InitiativeWaits,
  type InitiativeWaitsKind,
  isUnroutedWaits,
} from '../contract';

// One ledger `intake ledgers --json` lists: `path` is its `intake.jsonl`, `managerSession` is null when the ledger's
// charter names no manager, `parent` is its parent domain's name, null on a root, on a non-domain ledger and from an
// `intake` that prints none. `kind` is kept whatever its word, so a reader picks the kinds it shows.
export interface IntakeLedger {
  ledger: string;
  kind: string;
  managerSession: string | null;
  path: string;
  parent: string | null;
  aliases: readonly string[];
}

// Why the output was not read: a version other than the one the command prints, or a shape that version does not
// allow, the reason naming the first field path it could not read (`ledgers.2.path`).
export type IntakeUnread =
  | { kind: 'unknownVersion'; version: unknown }
  | { kind: 'invalid'; reason: string };

export type LedgersRead =
  | { kind: 'ok'; ledgers: IntakeLedger[] }
  | IntakeUnread;

// One renumber of an item id the ledger's store made, `from` and `to` bare item ids (`I12`), `seq` rising across the
// renumber log.
export interface LedgerRenumber {
  seq: number;
  from: string;
  to: string;
}

// `skipped` holds the reason each unreadable item was left out, so the rest of the ledger still reads. `renamed` is the
// ledger's renumbers in the tool's order; `renamedUnread` is true when the tool printed a `renamed` that is no list of
// renumbers, which then reads as none.
export type LedgerShowRead =
  | {
      kind: 'ok';
      ledger: string;
      managerSession: string | null;
      initiatives: Initiative[];
      skipped: string[];
      renamed: readonly LedgerRenumber[];
      renamedUnread: boolean;
    }
  | IntakeUnread;

const STATES: readonly Initiative['state'][] = [
  'captured',
  'new',
  'routed',
  'in progress',
  'offered',
  'parked',
  'done',
  'dropped',
  'moved',
];

const ITEM_ID = /^I\d+$/;

// Reads `intake ledgers --json`, version 1 only, every ledger whatever its kind, in the tool's order.
export function readLedgers(stdout: string): LedgersRead {
  const output = readVersion(stdout, 1);
  if (output.kind !== 'read') {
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

// Reads `intake show <ledger> --json`, version 3 only: each item in the tool's order, closed ones included, its card id
// `<ledger>/<id>`, its `request` as the text, an empty or missing `owner`, `title` or `route` as null, a `rank` that is
// missing or no positive whole number as null, a missing or null `waits` as none, a missing or empty waits text as
// null, missing `rows` and a missing or null `decisions`, `done_when` or `for` as none, and a missing or null `until`,
// `origin`, `closed`, `verdict`, `note`, `goal`, `plan` or `ask` as null. Each `for` id reads with a null name. The
// waits entries read back in `INITIATIVE_WAITS_KINDS` order, an entry of an unknown kind word and a second entry of one
// kind dropped. An item with an unknown state word, an `open` that is no boolean, a request that is no string, an
// owner, title or route that is neither null nor a string, a `waits` that is neither null nor a list of objects of a
// string kind and a string or null text, `rows`, `decisions` or `for` that are no array of strings, a `note`, `goal` or
// `plan` that is neither null nor a string, a `done_when` that is no list of lines of string `line` and `text` with a
// `met` of a string `evidence` and a `dropped` of a string `why`, each or null, an `ask` that is no object of string
// `kind` and `target`, an `until` other than `reset`, an `origin` that is no object of string `ledger`, `id` and
// `words`, a `closed` that is no time, a `verdict` that is no object of a known `kind`, string `measured` and `source`
// and an `at` time, or an id or update time that is no string is skipped.
export function readLedgerShow(stdout: string): LedgerShowRead {
  const output = readVersion(stdout, 3);
  if (output.kind !== 'read') {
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
    const initiative = readItem(item, ledger, `items.${index}`);
    if (typeof initiative === 'string') {
      skipped.push(initiative);
    } else {
      initiatives.push(initiative);
    }
  }
  const renamed = readRenamed(output.fields.renamed);
  return {
    kind: 'ok',
    ledger,
    managerSession,
    initiatives,
    skipped,
    renamed: renamed ?? [],
    renamedUnread: renamed === null,
  };
}

function readVersion(
  stdout: string,
  version: number,
): { kind: 'read'; fields: JsonObject } | IntakeUnread {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return { kind: 'invalid', reason: 'not JSON' };
  }
  if (!isJsonObject(parsed)) {
    return { kind: 'invalid', reason: 'not a JSON object' };
  }
  if (parsed.version !== version) {
    return { kind: 'unknownVersion', version: parsed.version };
  }
  return { kind: 'read', fields: parsed };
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
  const aliases = readAliases(value.aliases, `${at}.aliases`);
  if (typeof aliases === 'string') {
    return aliases;
  }
  return {
    ledger,
    kind,
    managerSession,
    path,
    parent: typeof parent === 'string' ? parent : null,
    aliases,
  };
}

function readAliases(value: unknown, at: string): string[] | string {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    return unread(value, at, 'a list');
  }
  const aliases: string[] = [];
  for (const [index, alias] of value.entries()) {
    if (typeof alias !== 'string') {
      return unread(alias, `${at}.${index}`, 'a string');
    }
    aliases.push(alias);
  }
  return aliases;
}

// The item of `ledger` as an initiative, or the reason it is skipped.
function readItem(
  value: unknown,
  ledger: string,
  at: string,
): Initiative | string {
  if (!isJsonObject(value)) {
    return unread(value, at, 'an object');
  }
  const { id, request, title, route, state, open, owner, updated, when, due } =
    value;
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
  if (route !== undefined && route !== null && typeof route !== 'string') {
    return unread(route, `${at}.route`, 'a string or null');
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
  const rows = readStrings(
    value.rows === undefined ? [] : value.rows,
    `${at}.rows`,
  );
  if (typeof rows === 'string') {
    return rows;
  }
  const decisions = readStrings(value.decisions ?? [], `${at}.decisions`);
  if (typeof decisions === 'string') {
    return decisions;
  }
  const { until } = value;
  if (until !== undefined && until !== null && until !== 'reset') {
    return `${at}.until is not "reset" or null`;
  }
  const origin = readOrigin(value.origin, `${at}.origin`);
  if (typeof origin === 'string') {
    return origin;
  }
  const closed = readClosed(value.closed, `${at}.closed`);
  if (typeof closed === 'string') {
    return closed;
  }
  if (when !== undefined && when !== null && typeof when !== 'string') {
    return unread(when, `${at}.when`, 'a string or null');
  }
  if (due !== undefined && due !== null && typeof due !== 'string') {
    return unread(due, `${at}.due`, 'a string or null');
  }
  const verdict = readVerdict(value.verdict, `${at}.verdict`);
  if (typeof verdict === 'string') {
    return verdict;
  }
  const { note, goal, plan } = value;
  if (note !== undefined && note !== null && typeof note !== 'string') {
    return unread(note, `${at}.note`, 'a string or null');
  }
  if (goal !== undefined && goal !== null && typeof goal !== 'string') {
    return unread(goal, `${at}.goal`, 'a string or null');
  }
  if (plan !== undefined && plan !== null && typeof plan !== 'string') {
    return unread(plan, `${at}.plan`, 'a string or null');
  }
  const doneWhen = readDoneWhen(value.done_when, `${at}.done_when`);
  if (typeof doneWhen === 'string') {
    return doneWhen;
  }
  const ask = readAsk(value.ask, `${at}.ask`);
  if (typeof ask === 'string') {
    return ask;
  }
  const askedFor = readStrings(value.for ?? [], `${at}.for`);
  if (typeof askedFor === 'string') {
    return askedFor;
  }
  return {
    id: cardIdOf(ledger, id),
    text: request,
    title: typeof title === 'string' && title !== '' ? title : null,
    route: typeof route === 'string' && route !== '' ? route : null,
    rank: rankOf(value.rank),
    state: word,
    open,
    owner: typeof owner === 'string' && owner !== '' ? owner : null,
    waits,
    updated,
    rows,
    decisions,
    until: until === 'reset' ? 'reset' : null,
    origin,
    closed,
    unrouted: word === 'captured' && waits.some(isUnroutedWaits),
    when: typeof when === 'string' ? when : null,
    due: typeof due === 'string' ? due : null,
    verdict,
    note: typeof note === 'string' ? note : null,
    goal: typeof goal === 'string' ? goal : null,
    doneWhen,
    plan: typeof plan === 'string' ? plan : null,
    ask,
    for: askedFor.map((card) => ({ id: card, name: null })),
  };
}

function readDoneWhen(value: unknown, at: string): DoneLine[] | string {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    return unread(value, at, 'a list or null');
  }
  const lines: DoneLine[] = [];
  for (const [index, entry] of value.entries()) {
    const line = readDoneLine(entry, `${at}.${index}`);
    if (typeof line === 'string') {
      return line;
    }
    lines.push(line);
  }
  return lines;
}

function readDoneLine(value: unknown, at: string): DoneLine | string {
  if (!isJsonObject(value)) {
    return unread(value, at, 'an object');
  }
  const { line, text } = value;
  if (typeof line !== 'string') {
    return unread(line, `${at}.line`, 'a string');
  }
  if (typeof text !== 'string') {
    return unread(text, `${at}.text`, 'a string');
  }
  const met = readMark(value.met, 'evidence', `${at}.met`);
  if (typeof met === 'string') {
    return met;
  }
  const dropped = readMark(value.dropped, 'why', `${at}.dropped`);
  if (typeof dropped === 'string') {
    return dropped;
  }
  return { line, text, met, dropped };
}

function readMark<Key extends string>(
  value: unknown,
  key: Key,
  at: string,
): Record<Key, string> | null | string {
  if (value === undefined || value === null) {
    return null;
  }
  if (!isJsonObject(value)) {
    return unread(value, at, 'an object or null');
  }
  const member = value[key];
  if (typeof member !== 'string') {
    return unread(member, `${at}.${key}`, 'a string');
  }
  return { [key]: member } as Record<Key, string>;
}

function readAsk(value: unknown, at: string): InitiativeAsk | null | string {
  if (value === undefined || value === null) {
    return null;
  }
  if (!isJsonObject(value)) {
    return unread(value, at, 'an object or null');
  }
  const { kind, target } = value;
  if (typeof kind !== 'string') {
    return unread(kind, `${at}.kind`, 'a string');
  }
  if (typeof target !== 'string') {
    return unread(target, `${at}.target`, 'a string');
  }
  return { kind, target };
}

// The item's last verdict, null when missing or null, or the reason the item is skipped.
function readVerdict(
  value: unknown,
  at: string,
): InitiativeVerdict | null | string {
  if (value === undefined || value === null) {
    return null;
  }
  const shape =
    'an object of a verdict kind, string measured and source, and an at time';
  if (!isJsonObject(value)) {
    return unread(value, at, shape);
  }
  const { kind, measured, source } = value;
  const time = typeof value.at === 'string' ? Date.parse(value.at) : Number.NaN;
  const isVerdict =
    isVerdictKind(kind) &&
    typeof measured === 'string' &&
    typeof source === 'string' &&
    !Number.isNaN(time);
  return isVerdict
    ? { kind, measured, source, at: time }
    : `${at} is not ${shape}`;
}

// The item's rank: null when missing or no positive whole number.
function rankOf(value: unknown): number | null {
  const isRank =
    typeof value === 'number' && Number.isInteger(value) && value >= 1;
  return isRank ? value : null;
}

// The item's waits in `INITIATIVE_WAITS_KINDS` order, none for null or missing, or the reason it is skipped. The first
// entry of each known kind is kept.
function readWaits(value: unknown, at: string): InitiativeWaits[] | string {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    return unread(value, at, 'a list or null');
  }
  const byKind = new Map<InitiativeWaitsKind, InitiativeWaits>();
  for (const [index, entry] of value.entries()) {
    const waits = readWaitsEntry(entry, `${at}.${index}`);
    if (typeof waits === 'string') {
      return waits;
    }
    if (waits !== null && !byKind.has(waits.kind)) {
      byKind.set(waits.kind, waits);
    }
  }
  return INITIATIVE_WAITS_KINDS.flatMap((kind) => {
    const waits = byKind.get(kind);
    return waits === undefined ? [] : [waits];
  });
}

// One waits entry, null for a kind word this app does not know, or the reason the item is skipped.
function readWaitsEntry(
  value: unknown,
  at: string,
): InitiativeWaits | null | string {
  if (!isJsonObject(value)) {
    return unread(value, at, 'an object');
  }
  const { kind, text } = value;
  if (typeof kind !== 'string') {
    return unread(kind, `${at}.kind`, 'a string');
  }
  if (text !== undefined && text !== null && typeof text !== 'string') {
    return unread(text, `${at}.text`, 'a string or null');
  }
  const word = INITIATIVE_WAITS_KINDS.find((each) => each === kind);
  if (word === undefined) {
    return null;
  }
  return {
    kind: word,
    text: typeof text === 'string' && text !== '' ? text : null,
  };
}

// The item's list of strings, or the reason it is skipped.
function readStrings(value: unknown, at: string): string[] | string {
  if (
    Array.isArray(value) &&
    value.every((each): each is string => typeof each === 'string')
  ) {
    return value;
  }
  return `${at} is not an array of strings`;
}

// The relayed card's origin, null when missing or null, or the reason the item is skipped.
function readOrigin(
  value: unknown,
  at: string,
): InitiativeOrigin | null | string {
  if (value === undefined || value === null) {
    return null;
  }
  if (!isJsonObject(value)) {
    return `${at} is not an object of string ledger, id and words`;
  }
  const { ledger, id, words } = value;
  if (
    typeof ledger !== 'string' ||
    typeof id !== 'string' ||
    typeof words !== 'string'
  ) {
    return `${at} is not an object of string ledger, id and words`;
  }
  return { ledger, id, words };
}

// The close time in epoch ms, null when missing or null, or the reason the item is skipped.
function readClosed(value: unknown, at: string): number | null | string {
  if (value === undefined || value === null) {
    return null;
  }
  const time = typeof value === 'string' ? Date.parse(value) : Number.NaN;
  return Number.isNaN(time) ? `${at} is not a time` : time;
}

// The renumbers, none when missing, or null when `value` is no list of renumbers.
function readRenamed(value: unknown): LedgerRenumber[] | null {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    return null;
  }
  const renamed: LedgerRenumber[] = [];
  for (const entry of value) {
    const renumber = readRenumber(entry);
    if (renumber === null) {
      return null;
    }
    renamed.push(renumber);
  }
  return renamed;
}

function readRenumber(value: unknown): LedgerRenumber | null {
  if (!isJsonObject(value)) {
    return null;
  }
  const { seq, from, to } = value;
  if (
    typeof seq !== 'number' ||
    typeof from !== 'string' ||
    typeof to !== 'string'
  ) {
    return null;
  }
  const isRenumber =
    Number.isInteger(seq) && seq >= 1 && ITEM_ID.test(from) && ITEM_ID.test(to);
  return isRenumber ? { seq, from, to } : null;
}

function unread(value: unknown, at: string, expected: string): string {
  return value === undefined ? `${at} is missing` : `${at} is not ${expected}`;
}
