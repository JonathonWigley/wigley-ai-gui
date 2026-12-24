import { createHash } from 'node:crypto';
import type {
  AgentFormAnsweredBy,
  AgentFormReviewItem,
  AgentFormSettle,
} from '../../../contracts/agent-forms';
import type { SavedAgentForm } from '../../../shared/agent-forms/form-store';
import {
  approvalLine,
  blindProbeOf,
  type FormBody,
  MAX_ENTRIES,
  type MainItemKind,
  normalizeProbePicks,
  type Outcome,
  PROBE_PICKS_BODY_KEY,
  type ProbePick,
  type PythonJsonValue,
  type ReturnedRound,
  type Round,
  type RoundCallout,
  RoundError,
  combinedRoundError,
  roundErrorOf,
  type RoundEnd,
  type RoundErrorPath,
  type SettledItem,
} from '../contract';
import { BUILT_IN_KIND_SPECS } from '../item-kinds';
import { holdsLineBreak, userNotesOf } from './kinds/answer-results';
import {
  eitherList,
  fieldsOutside,
  parseLayoutField,
  quotedList,
  requireText,
  textOrEmpty,
} from './kinds/fields';
import { lookOf, lookQuestions } from './kinds/question/question-look';
import { isJsonObject, type JsonObject } from '../../../shared/json';
import { pagePathsIn } from '../../../shared/page-block';

const LAYOUT_PATH: RoundErrorPath = { at: 'field', field: 'layout' };
const CARDS_PATH: RoundErrorPath = { at: 'field', field: 'cards' };

// The round's own fields, before the kinds' lists.
const ROUND_OWN_FIELDS = ['heading', 'overview', 'layout', 'cards'];

const CARD_ID = /^[^/\s]+\/I[1-9][0-9]*$/;

// The body key listing the items a reviewer answered for the user at the
// release of the user's answers, each an ItemRef in the body's index space.
export const REVIEWER_FILLED_BODY_KEY = 'reviewer_filled';

export type FinishedOutcome = RoundEnd['kind'];

// The outcomes a round that ran can report.
export type RoundOutcome = FinishedOutcome | 'draft' | 'auto_answered';

// Why a round result holds what it holds.
export type RoundReason =
  | { kind: 'finished' } // submitted or cancelled, returned plainly
  | { kind: 'stillOpen' } // a draft of the round the call waits on
  | { kind: 'autoAnswered' }
  | { kind: 'handedBack'; heading: string } // an earlier round's answers
  | { kind: 'notShown'; heading: string; blockingHeading: string | null }
  | { kind: 'open'; heading: string } // returned at once, the form still open
  | { kind: 'noRound' }
  | { kind: 'rework'; rework: unknown }; // sent back by the reviewer unanswered

// A round call's result as records. `results` holds each registered kind's
// results by kind id, index-parallel with that kind's items; a kind with no
// items holds [].
export interface RoundResult {
  outcome: Outcome;
  reason: RoundReason;
  results: Readonly<Record<string, readonly unknown[]>>;
  // '' when the user wrote none.
  note: string;
  answeredBy: AgentFormAnsweredBy;
}

const REASON_OF_OUTCOME: Record<RoundOutcome, RoundReason> = {
  submitted: { kind: 'finished' },
  cancelled: { kind: 'finished' },
  draft: { kind: 'stillOpen' },
  auto_answered: { kind: 'autoAnswered' },
};

function roundFields(kinds: readonly MainItemKind[]): string[] {
  return [...ROUND_OWN_FIELDS, ...kinds.map((kind) => kind.spec.argsKey)];
}

function parseItems(kind: MainItemKind, raw: unknown): unknown[] {
  const { id, argsKey } = kind.spec;
  if (!Array.isArray(raw)) {
    throw new RoundError({
      path: { at: 'field', field: argsKey },
      problem: `${argsKey} must be a list of objects.`,
    });
  }
  const errors: RoundError[] = [];
  const parsed = raw.map((item, i) => {
    try {
      return kind.parse(item, { at: 'item', kind: id, number: i + 1 });
    } catch (error) {
      errors.push(roundErrorOrThrow(error));
      return undefined;
    }
  });
  throwCombined(errors);
  return parsed;
}

// `error` as a RoundError; throws it when it is none.
function roundErrorOrThrow(error: unknown): RoundError {
  const roundError = roundErrorOf(error);
  if (roundError === null) {
    throw error;
  }
  return roundError;
}

function throwCombined(errors: readonly RoundError[]): void {
  const combined = combinedRoundError(errors);
  if (combined !== null) {
    throw combined;
  }
}

// What `read` returns, or `fallback` after adding its RoundError to `errors`.
function collecting<Value>(
  errors: RoundError[],
  fallback: Value,
  read: () => Value,
): Value {
  try {
    return read();
  } catch (error) {
    errors.push(roundErrorOrThrow(error));
    return fallback;
  }
}

// The kind's items in the round; a kind registered after the round parsed has
// none.
export function itemsOf(round: Round, kind: MainItemKind): readonly unknown[] {
  return round.items[kind.spec.id] ?? [];
}

// Each item of the round's user-only kinds as `<noun> <n>`, in kind order.
export function userOnlyItemNames(
  kinds: readonly MainItemKind[],
  round: Round,
): string[] {
  return itemNamesWhere(kinds, round, (kind) => kind.userOnly === true);
}

export function userAnsweredItemNames(
  kinds: readonly MainItemKind[],
  round: Round,
): string[] {
  return itemNamesWhere(
    kinds,
    round,
    (kind, item, index) =>
      kind.userOnly === true || approvesAnyChoice(kind, item, index),
  );
}

function itemNamesWhere(
  kinds: readonly MainItemKind[],
  round: Round,
  isNamed: (kind: MainItemKind, item: unknown, index: number) => boolean,
): string[] {
  return kinds.flatMap((kind) =>
    itemsOf(round, kind).flatMap((item, i) =>
      isNamed(kind, item, i + 1) ? [`${kind.noun} ${i + 1}`] : [],
    ),
  );
}

// The kind's entries in a body: the one place main narrows body entries.
export function bodyEntries(
  body: FormBody,
  kind: MainItemKind,
): readonly unknown[] {
  const entries = body[kind.spec.bodyKey];
  return Array.isArray(entries) ? entries : [];
}

// Throws a RoundError at the first look question whose title an earlier look
// question has: send-backs and the verdict store key a look by its title.
function requireOneTitlePerLook(
  kinds: readonly MainItemKind[],
  items: Readonly<Record<string, readonly unknown[]>>,
): void {
  const lookNumbers = new Map<string, number>();
  for (const { index, title, kind } of lookQuestions(kinds, { items })) {
    const first = lookNumbers.get(title);
    if (first !== undefined) {
      throw new RoundError({
        path: { at: 'item', kind: kind.spec.id, number: index },
        problem:
          `has the same title as look question ${first}, ` +
          `${JSON.stringify(title)}; each look question in one form needs ` +
          'its own title.',
        detail:
          'Send-backs are counted by look title, so give each look question ' +
          'its own title.',
      });
    }
    lookNumbers.set(title, index);
  }
}

// Every error fires here, before anything is shown, so a malformed round
// costs the caller one retry and the user sees nothing.
export function parseRound(
  kinds: readonly MainItemKind[],
  args: unknown,
): Round {
  const fields = roundFields(kinds);
  if (!isJsonObject(args)) {
    throw new RoundError({
      path: { at: 'call' },
      problem: `takes an object with ${quotedList(fields)}.`,
      detail: 'Each list is optional, but the form needs at least one item.',
    });
  }
  const unknownFields = fieldsOutside(args, fields);
  if (unknownFields.length > 0) {
    throw new RoundError({
      path: { at: 'call' },
      problem: `got unknown field(s): ${unknownFields.join(', ')}.`,
      detail: `It takes ${quotedList(fields)}.`,
    });
  }
  const errors: RoundError[] = [];
  const heading = collecting(errors, '', () =>
    requireText(args.heading, 'heading', { at: 'field', field: 'heading' }),
  );
  // Optional here, required in the tool schema: a round saved before the
  // field existed still rebuilds from its stored args.
  const overview = Object.hasOwn(args, 'overview') ? args.overview : '';
  if (typeof overview !== 'string') {
    errors.push(
      new RoundError({
        path: { at: 'field', field: 'overview' },
        problem: 'overview must be a string.',
      }),
    );
  }
  const layout = collecting(errors, null, () =>
    parseLayoutField(args, LAYOUT_PATH),
  );
  const cards = collecting<string[]>(errors, [], () => parseCards(args.cards));
  const items: Record<string, unknown[]> = {};
  const bodyKeys: Record<string, string> = {};
  let itemCount = 0;
  for (const kind of kinds) {
    const parsed = collecting<unknown[]>(errors, [], () =>
      parseItems(kind, args[kind.spec.argsKey] ?? []),
    );
    items[kind.spec.id] = parsed;
    bodyKeys[kind.spec.id] = kind.spec.bodyKey;
    itemCount += parsed.length;
  }
  throwCombined(errors);
  if (itemCount === 0) {
    const nouns = kinds.map((kind) => kind.noun);
    throw new RoundError({
      path: { at: 'call' },
      problem: `needs at least one ${eitherList(nouns)}.`,
    });
  }
  requireOneTitlePerLook(kinds, items);
  return {
    heading,
    overview: (overview as string).trim(),
    layout,
    items,
    bodyKeys,
    ...(cards.length > 0 ? { cards } : {}),
  };
}

// The round's card ids in the order sent, duplicates dropped; [] when absent.
function parseCards(raw: unknown): string[] {
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new RoundError({
      path: CARDS_PATH,
      problem: 'cards must be a list of card ids such as managers/I29.',
    });
  }
  raw.forEach((entry: unknown, index) => {
    if (typeof entry !== 'string' || !CARD_ID.test(entry)) {
      throw new RoundError({
        path: CARDS_PATH,
        problem: `cards entry ${index + 1} (${JSON.stringify(entry)}) is not a card id such as managers/I29.`,
      });
    }
  });
  return [...new Set(raw as string[])];
}

function requireKnownLayout(
  name: string | null,
  at: RoundErrorPath,
  layoutNames: readonly string[],
): void {
  if (name !== null && !layoutNames.includes(name)) {
    throw new RoundError({
      path: at,
      problem:
        `layout '${name}' is not in the layouts folder, which holds ` +
        `${quotedList(layoutNames)}.`,
      detail: `Write ${name}/layout.js there first, or leave layout out.`,
    });
  }
}

// Throws a RoundError for the first layout the round names that is not in
// `layoutNames`: the round's own, then each item's in the kinds' order. Kept
// apart from parseRound, so a saved round still parses once its layout has
// left the folder.
export function requireKnownLayouts(
  kinds: readonly MainItemKind[],
  round: Round,
  layoutNames: readonly string[],
): void {
  requireKnownLayout(round.layout, LAYOUT_PATH, layoutNames);
  for (const kind of kinds) {
    itemsOf(round, kind).forEach((item, i) =>
      requireKnownLayout(
        kind.layout(item),
        { at: 'item', kind: kind.spec.id, number: i + 1 },
        layoutNames,
      ),
    );
  }
}

function entriesByIndex(list: unknown): Map<number, JsonObject> {
  const byIndex = new Map<number, JsonObject>();
  if (!Array.isArray(list)) {
    return byIndex;
  }
  for (const item of list) {
    if (isJsonObject(item) && Number.isInteger(item.index)) {
      byIndex.set(item.index as number, item);
    }
  }
  return byIndex;
}

// A body of `note` and each kind's entries at its bodyKey, in reverse
// registration order, so a body the built-ins alone wrote keeps its saved key
// order. The one place main builds a FormBody.
function bodyOf(
  kinds: readonly MainItemKind[],
  note: string,
  entriesByKind: (kind: MainItemKind) => unknown[],
): FormBody {
  const body: Record<string, unknown> = { note };
  for (const kind of kinds.toReversed()) {
    body[kind.spec.bodyKey] = entriesByKind(kind);
  }
  return body as FormBody;
}

// Any body — from the window or from a file another version wrote — as one
// entry per item of each registered kind, in order, each read against its
// item (a finding entry's action labels come from the pick, never the saved
// body), then the round's valid blind first picks at PROBE_PICKS_BODY_KEY
// and the items a reviewer answered at REVIEWER_FILLED_BODY_KEY, each when it
// holds any. Never throws: a field of the wrong type reads as its empty value.
export function readFormBody(
  kinds: readonly MainItemKind[],
  round: Round,
  raw: unknown,
): FormBody {
  const body = isJsonObject(raw) ? raw : {};
  const read = bodyOf(kinds, textOrEmpty(body.note), (kind) => {
    const saved = entriesByIndex(body[kind.spec.bodyKey]);
    return itemsOf(round, kind).map((item, i) =>
      kind.readEntry(i + 1, saved.get(i + 1) ?? {}, item),
    );
  });
  const probePicks = normalizeProbePicks(round, body[PROBE_PICKS_BODY_KEY]);
  const filled = reviewerFilledOf(kinds, round, body[REVIEWER_FILLED_BODY_KEY]);
  return {
    ...read,
    ...(probePicks.length === 0 ? {} : { [PROBE_PICKS_BODY_KEY]: probePicks }),
    ...(filled.length === 0 ? {} : { [REVIEWER_FILLED_BODY_KEY]: filled }),
  };
}

// The `{ kind, index }` entries of `raw` that name an item of `round`, each
// once, in order; [] for anything but a list.
function reviewerFilledOf(
  kinds: readonly MainItemKind[],
  round: Round,
  raw: unknown,
): ItemRef[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const seen = new Set<string>();
  const filled: ItemRef[] = [];
  for (const each of raw) {
    if (!isIndexedEntry(each)) {
      continue;
    }
    const kind = kinds.find((candidate) => candidate.spec.id === each.kind);
    const namesAnItem =
      kind !== undefined &&
      each.index >= 1 &&
      each.index <= itemsOf(round, kind).length;
    if (!namesAnItem) {
      continue;
    }
    const key = `${kind.spec.id} ${each.index}`;
    if (!seen.has(key)) {
      seen.add(key);
      filled.push({ kind: kind.spec.id, index: each.index });
    }
  }
  return filled;
}

// The 1-based indexes, ascending, that the items of kind `kindId` the
// reviewer settled had in the round the agent sent.
function settledIndexesOf(
  settled: readonly SettledItem[],
  kindId: string,
): number[] {
  return settled
    .filter((each) => each.kind === kindId)
    .map((each) => each.index)
    .toSorted((a, b) => a - b);
}

// The 1-based index in the sent round of the kind's shown item `shown`
// (1-based), given the kind's `settledIndexes` (ascending).
function sentIndexOf(settledIndexes: readonly number[], shown: number): number {
  let sent = shown;
  for (const index of settledIndexes) {
    if (index <= sent) {
      sent++;
    }
  }
  return sent;
}

// The 1-based index in the shown round of the kind's sent item `sent`; null
// when the reviewer settled it.
function shownIndexOf(
  settledIndexes: readonly number[],
  sent: number,
): number | null {
  if (settledIndexes.includes(sent)) {
    return null;
  }
  return sent - settledIndexes.filter((index) => index < sent).length;
}

// The 1-based index in the round the agent sent of the shown round's item
// `shown` (1-based) of kind `kindId`.
export function sentItemIndex(
  round: Round,
  kindId: string,
  shown: number,
): number {
  const { returned } = round;
  if (returned !== undefined) {
    const whole = returnedIndexesOf(returned, kindId)[shown - 1] ?? shown;
    return sentItemIndex(returned.whole, kindId, whole);
  }
  return sentIndexOf(settledIndexesOf(round.settled ?? [], kindId), shown);
}

// The 1-based index in `round` of its whole round's item `whole` of kind
// `kindId`: `whole` itself unless `round` is a returned round, which shows
// only the items its callouts name; null for an item it holds back.
export function shownItemIndex(
  round: Round,
  kindId: string,
  whole: number,
): number | null {
  const { returned } = round;
  if (returned === undefined) {
    return whole;
  }
  const at = returnedIndexesOf(returned, kindId).indexOf(whole);
  return at < 0 ? null : at + 1;
}

// The 1-based indexes, ascending, in the whole round of the items of kind
// `kindId` the returned round shows: the ones its callouts name.
function returnedIndexesOf(returned: ReturnedRound, kindId: string): number[] {
  return returned.callouts
    .filter((callout) => callout.kind === kindId)
    .map((callout) => callout.index)
    .toSorted((a, b) => a - b);
}

// `count` and `noun`, plural past one: `1 item`, `5 items`.
function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

// How many answerable items of `whole`, the repeat question included, a
// return with `shownCount` callouts holds back.
export function heldBackCount(
  kinds: readonly MainItemKind[],
  whole: Round,
  shownCount: number,
): number {
  const answerable = kinds
    .filter((kind) => kind.spec.answerable)
    .reduce((count, kind) => count + itemsOf(whole, kind).length, 0);
  return answerable - shownCount;
}

// The returned round's overview: the whole round's, then a line saying how
// many items need another look and that the other answers are kept.
function returnedOverview(
  kinds: readonly MainItemKind[],
  whole: Round,
  shownCount: number,
): string {
  const kept = heldBackCount(kinds, whole, shownCount);
  const needs = shownCount === 1 ? 'needs' : 'need';
  const keptText =
    kept === 0
      ? ''
      : `; your answers to the other ${counted(kept, 'item')} are kept as ` +
        'you gave them';
  const line = `**Returned:** ${counted(shownCount, 'item')} ${needs} another look${keptText}.`;
  return whole.overview === '' ? line : `${whole.overview} ${line}`;
}

// The round a reviewer returns to the user: only the items `callouts` names
// (numbered in `whole`, which `itemsNamed` has checked), each with its
// callout, and `returned` holding `whole` with the user's answers `body` to
// it, so every other item is held back with its answer. The settled items
// and the probe draw stay with `whole`, and the repeat question shows only
// when a callout names it. `whole` is never itself returned.
export function returnedRound(
  kinds: readonly MainItemKind[],
  whole: Round,
  body: FormBody,
  callouts: readonly RoundCallout[],
): Round {
  const returned: ReturnedRound = {
    whole,
    body: readFormBody(kinds, whole, body),
    callouts,
  };
  const items: Record<string, readonly unknown[]> = {};
  for (const kind of kinds) {
    const wholeItems = itemsOf(whole, kind);
    items[kind.spec.id] = returnedIndexesOf(returned, kind.spec.id).map(
      (index) => wholeItems[index - 1],
    );
  }
  const shownCallouts = callouts.map((callout) => ({
    ...callout,
    index: returnedIndexesOf(returned, callout.kind).indexOf(callout.index) + 1,
  }));
  const { repeat } = whole;
  const repeatAt =
    repeat === undefined
      ? -1
      : returnedIndexesOf(returned, BUILT_IN_KIND_SPECS.question.id).indexOf(
          repeat.index + 1,
        );
  return {
    heading: whole.heading,
    overview: returnedOverview(kinds, whole, callouts.length),
    layout: whole.layout,
    items,
    bodyKeys: whole.bodyKeys,
    callouts: shownCallouts,
    ...(repeat !== undefined && repeatAt >= 0
      ? { repeat: { ...repeat, index: repeatAt } }
      : {}),
    returned,
    ...(whole.cards !== undefined ? { cards: whole.cards } : {}),
  };
}

// The returned round of a saved form: `round` (read from the file as the
// user answered it) returned with the `sent_back` entry's `saved` body and
// `rawCallouts`. Throws when the callouts are not a non-empty list of
// callouts naming items `round` has.
export function savedReturnedRound(
  kinds: readonly MainItemKind[],
  round: Round,
  saved: unknown,
  rawCallouts: unknown,
): Round {
  const raw: readonly unknown[] = Array.isArray(rawCallouts) ? rawCallouts : [];
  const callouts = raw.filter(
    (each): each is RoundCallout =>
      isJsonObject(each) &&
      typeof each.kind === 'string' &&
      Number.isInteger(each.index) &&
      typeof each.text === 'string',
  );
  if (callouts.length === 0 || callouts.length !== raw.length) {
    throw new Error('the saved callouts are not a list of callouts');
  }
  itemsNamed(kinds, round, callouts, 'callouts');
  return returnedRound(
    kinds,
    round,
    shownBodyOf(kinds, round, saved),
    callouts,
  );
}

// A round with the user's answers to it.
export interface AnsweredRound {
  round: Round;
  body: FormBody;
}

// `round` and `body` as the whole round and its answers: for a returned
// round, its whole round with the answers held back at their own indexes and
// `body`'s answers to the items it shows, `body`'s form note, and the items a
// reviewer answered at their whole indexes; any other round as it is.
export function wholeOf(
  kinds: readonly MainItemKind[],
  round: Round,
  body: FormBody,
): AnsweredRound {
  const { returned } = round;
  if (returned === undefined) {
    return { round, body };
  }
  const read = readFormBody(kinds, round, body);
  const merged: Record<string, unknown> = {
    ...returned.body,
    note: read.note,
  };
  for (const kind of kinds) {
    const indexes = returnedIndexesOf(returned, kind.spec.id);
    if (indexes.length === 0) {
      continue;
    }
    const entries = [...bodyEntries(returned.body, kind)];
    bodyEntries(read, kind).forEach((entry, i) => {
      const index = indexes[i] as number;
      entries[index - 1] = isJsonObject(entry) ? { ...entry, index } : entry;
    });
    merged[kind.spec.bodyKey] = entries;
  }
  const filled = reviewerFilledOf(kinds, round, read[REVIEWER_FILLED_BODY_KEY]);
  if (filled.length > 0) {
    merged[REVIEWER_FILLED_BODY_KEY] = filled.map((each) => ({
      kind: each.kind,
      index: returnedIndexesOf(returned, each.kind)[each.index - 1],
    }));
  }
  return {
    round: returned.whole,
    body: readFormBody(kinds, returned.whole, merged),
  };
}

// `wholeBody`, answers to the returned round's whole round, as answers to
// the returned round: each shown item's entry at its shown index, the form
// note, and the shown items `wholeBody` lists as reviewer-answered.
function returnedBodyOf(
  kinds: readonly MainItemKind[],
  round: Round,
  returned: ReturnedRound,
  wholeBody: FormBody,
): FormBody {
  const shown: Record<string, unknown> = { note: wholeBody.note };
  for (const kind of kinds) {
    const entries = bodyEntries(wholeBody, kind);
    shown[kind.spec.bodyKey] = returnedIndexesOf(returned, kind.spec.id).map(
      (index, i) => {
        const entry = entries[index - 1];
        return isJsonObject(entry) ? { ...entry, index: i + 1 } : entry;
      },
    );
  }
  // An item the returned round does not show gets index 0, which readFormBody
  // drops.
  shown[REVIEWER_FILLED_BODY_KEY] = reviewerFilledOf(
    kinds,
    returned.whole,
    wholeBody[REVIEWER_FILLED_BODY_KEY],
  ).map(({ kind, index }) => ({
    kind,
    index: returnedIndexesOf(returned, kind).indexOf(index) + 1,
  }));
  return readFormBody(kinds, round, shown);
}

// The settled item's answer as the asking agent gets it: its kind's result
// for the settled entry, then `settled_by`.
function settledResult(kind: MainItemKind, settled: SettledItem): unknown {
  return settledByReviewer(kind.result(settled.item, settled.entry));
}

// `result` with `settled_by: "reviewer"` last.
function settledByReviewer(result: unknown): unknown {
  return isJsonObject(result) ? { ...result, settled_by: 'reviewer' } : result;
}

// `shown`, the kind's results for its shown items, with the result of each
// item of the kind the reviewer settled placed at its sent index, and every
// result's `index` set to its place; `shown` itself when none was settled.
function withSettledResults(
  kind: MainItemKind,
  shown: readonly unknown[],
  settled: readonly SettledItem[],
): readonly unknown[] {
  const own = settled
    .filter((each) => each.kind === kind.spec.id)
    .toSorted((a, b) => a.index - b.index);
  if (own.length === 0) {
    return shown;
  }
  const spliced = [...shown];
  for (const each of own) {
    spliced.splice(each.index - 1, 0, settledResult(kind, each));
  }
  return spliced.map((result, i) =>
    isJsonObject(result) ? { ...result, index: i + 1 } : result,
  );
}

// The result for a round that ran, its reason read from `outcome`;
// `answeredBy` is who gave `body`. A question the round draws blind carries
// its probe and first pick (withBlindProbe), and an item `body` lists at
// REVIEWER_FILLED_BODY_KEY carries `settled_by`. The repeat question gets no
// result, and each item the reviewer settled gets its settled answer at its
// sent index, so each kind's results stay index-parallel with the items the
// agent sent. A returned round answers for its whole round (wholeOf).
export function answersResult(
  kinds: readonly MainItemKind[],
  round: Round,
  outcome: RoundOutcome,
  body: FormBody,
  approvalPosted: boolean,
  answeredBy: AgentFormAnsweredBy,
): RoundResult {
  if (round.returned !== undefined) {
    const whole = wholeOf(kinds, round, body);
    return answersResult(
      kinds,
      whole.round,
      outcome,
      whole.body,
      approvalPosted,
      answeredBy,
    );
  }
  const read = readFormBody(kinds, round, body);
  const picks = normalizeProbePicks(round, read[PROBE_PICKS_BODY_KEY]);
  const filled = reviewerFilledOf(kinds, round, read[REVIEWER_FILLED_BODY_KEY]);
  const settled = round.settled ?? [];
  const results: Record<string, readonly unknown[]> = {};
  for (const kind of kinds) {
    const entries = bodyEntries(read, kind);
    const isQuestion = kind.spec.id === BUILT_IN_KIND_SPECS.question.id;
    const items = isQuestion
      ? itemsOf(round, kind).slice(0, round.repeat?.index)
      : itemsOf(round, kind);
    const filledIndexes = new Set(
      filled
        .filter((each) => each.kind === kind.spec.id)
        .map((each) => each.index),
    );
    const shown = items.map((item, i) => {
      const result = withApprovalPosted(kind, item, entries[i], approvalPosted);
      const probed = isQuestion
        ? withBlindProbe(result, round, i, picks)
        : result;
      return filledIndexes.has(i + 1) ? settledByReviewer(probed) : probed;
    });
    results[kind.spec.id] = withSettledResults(kind, shown, settled);
  }
  return {
    outcome,
    reason: REASON_OF_OUTCOME[outcome],
    results,
    note: read.note,
    answeredBy,
  };
}

// Question `index`'s (0-based) result with `probe` and `first_pick` placed
// after `took_recommendation` when the round draws it blind, `first_pick`
// null while `picks` holds none for it; the result itself otherwise.
function withBlindProbe(
  result: unknown,
  round: Round,
  index: number,
  picks: readonly ProbePick[],
): unknown {
  const probe = blindProbeOf(round, index);
  if (probe === null || !isJsonObject(result)) {
    return result;
  }
  const firstPick =
    picks.find((pick) => pick.index === index)?.first_pick ?? null;
  const placed: JsonObject = {};
  for (const [key, value] of Object.entries(result)) {
    placed[key] = value;
    if (key === 'took_recommendation') {
      placed.probe = probe.probe;
      placed.first_pick = firstPick;
    }
  }
  return placed;
}

// The item's result, with `approval_posted` when its pick approves an action:
// whether the approval message reached the agent's running turn.
function withApprovalPosted(
  kind: MainItemKind,
  item: unknown,
  entry: unknown,
  approvalPosted: boolean,
): unknown {
  const result = kind.result(item, entry);
  const approves = kind.approvedActions?.(item, entry) ?? [];
  return approves.length === 0 || !isJsonObject(result)
    ? result
    : { ...result, approval_posted: approvalPosted };
}

// Whether `entry` is a body entry with an integer `index`, the entries a body
// is read by.
function isIndexedEntry(
  entry: unknown,
): entry is JsonObject & { index: number } {
  return isJsonObject(entry) && Number.isInteger(entry.index);
}

// The blind first picks of `raw` with each `index` (0-based) as `moveIndex`
// gives it, a pick it gives null dropped; `raw` itself when it is no list.
function movedProbePicks(
  raw: unknown,
  moveIndex: (index: number) => number | null,
): unknown {
  if (!Array.isArray(raw)) {
    return raw;
  }
  return raw.flatMap((pick: unknown) => {
    if (!isIndexedEntry(pick)) {
      return [pick];
    }
    const index = moveIndex(pick.index);
    return index === null ? [] : [{ ...pick, index }];
  });
}

// `body`, given for the shown `round`, as the saved file holds it: in the index
// space of the round the agent sent. Each kind's entries move to their sent
// indexes, each settled item's answer sits at its sent index as answersResult
// gives it, and the blind first picks and the items a reviewer answered name
// the sent items. `body` itself when the reviewer settled nothing. A returned
// round saves its whole round's answers (wholeOf).
export function savedBodyOf(
  kinds: readonly MainItemKind[],
  round: Round,
  body: FormBody,
): FormBody {
  if (round.returned !== undefined) {
    const whole = wholeOf(kinds, round, body);
    return savedBodyOf(kinds, whole.round, whole.body);
  }
  const settled = round.settled ?? [];
  if (settled.length === 0) {
    return body;
  }
  const saved: Record<string, unknown> = { ...body };
  for (const kind of kinds) {
    const { id, bodyKey } = kind.spec;
    const own = settled.filter((each) => each.kind === id);
    if (own.length === 0) {
      continue;
    }
    const entries = bodyEntries(body, kind).filter(isIndexedEntry);
    const indexes = settledIndexesOf(settled, id);
    const placed = [
      ...entries.map((entry) => {
        const index = sentIndexOf(indexes, entry.index);
        return { index, entry: { ...entry, index } };
      }),
      ...own.map((each) => ({
        index: each.index,
        entry: settledResult(kind, each),
      })),
    ];
    saved[bodyKey] = placed
      .toSorted((a, b) => a.index - b.index)
      .map((each) => each.entry);
  }
  const questionIndexes = settledIndexesOf(
    settled,
    BUILT_IN_KIND_SPECS.question.id,
  );
  if (Object.hasOwn(body, PROBE_PICKS_BODY_KEY)) {
    saved[PROBE_PICKS_BODY_KEY] = movedProbePicks(
      body[PROBE_PICKS_BODY_KEY],
      (index) => sentIndexOf(questionIndexes, index + 1) - 1,
    );
  }
  if (Object.hasOwn(body, REVIEWER_FILLED_BODY_KEY)) {
    saved[REVIEWER_FILLED_BODY_KEY] = reviewerFilledOf(
      kinds,
      round,
      body[REVIEWER_FILLED_BODY_KEY],
    ).map((each) => ({
      kind: each.kind,
      index: sentIndexOf(settledIndexesOf(settled, each.kind), each.index),
    }));
  }
  return saved as FormBody;
}

// A saved body, in the index space of the round the agent sent, read for the
// shown `round` as the user sees it: finishedBodyOf's, with each item a
// reviewer answered for the user as the user left it (asTheUserLeftIt) and
// their list dropped.
export function shownBodyOf(
  kinds: readonly MainItemKind[],
  round: Round,
  saved: unknown,
): FormBody {
  const raw = isJsonObject(saved) ? saved : {};
  const {
    [REVIEWER_FILLED_BODY_KEY]: list,
    ...asLeft
  }: Record<string, unknown> = raw;
  const filled = new Set(
    entriesOf(list).map((each) => `${String(each.kind)} ${each.index}`),
  );
  for (const { spec } of kinds) {
    asLeft[spec.bodyKey] = entriesOf(raw[spec.bodyKey]).map((entry) =>
      filled.has(`${spec.id} ${entry.index}`)
        ? { ...asTheUserLeftIt(entry), index: entry.index }
        : entry,
    );
  }
  return finishedBodyOf(kinds, round, asLeft);
}

// A saved body, in the index space of the round the agent sent, read for the
// shown `round` with the answers a reviewer gave for the user, as answersResult
// takes it: every entry carrying `settled_by`, and every entry of an item
// `round` settles, dropped (so a reviewer's settle never shows as a filled
// pick), and the rest, and the list of the items a reviewer answered, moved to
// their shown indexes. A returned round reads it for its whole round, then
// keeps the entries of the items it shows.
export function finishedBodyOf(
  kinds: readonly MainItemKind[],
  round: Round,
  saved: unknown,
): FormBody {
  const { returned } = round;
  if (returned !== undefined) {
    const wholeBody = finishedBodyOf(kinds, returned.whole, saved);
    return returnedBodyOf(kinds, round, returned, wholeBody);
  }
  const raw = isJsonObject(saved) ? saved : {};
  const settled = round.settled ?? [];
  const shown: Record<string, unknown> = { ...raw };
  for (const kind of kinds) {
    const { id, bodyKey } = kind.spec;
    const indexes = settledIndexesOf(settled, id);
    shown[bodyKey] = entriesOf(raw[bodyKey]).flatMap((entry) => {
      if (Object.hasOwn(entry, 'settled_by')) {
        return [];
      }
      const index = shownIndexOf(indexes, entry.index);
      return index === null ? [] : [{ ...entry, index }];
    });
  }
  shown[REVIEWER_FILLED_BODY_KEY] = entriesOf(
    raw[REVIEWER_FILLED_BODY_KEY],
  ).flatMap((each) => {
    const indexes = settledIndexesOf(settled, String(each.kind));
    const index = shownIndexOf(indexes, each.index);
    return index === null ? [] : [{ ...each, index }];
  });
  const questionIndexes = settledIndexesOf(
    settled,
    BUILT_IN_KIND_SPECS.question.id,
  );
  shown[PROBE_PICKS_BODY_KEY] = movedProbePicks(
    raw[PROBE_PICKS_BODY_KEY],
    (index) => {
      const shownIndex = shownIndexOf(questionIndexes, index + 1);
      return shownIndex === null ? null : shownIndex - 1;
    },
  );
  return readFormBody(kinds, round, shown);
}

// The saved entry of an item a reviewer answered for the user, as the user
// left it: no pick, the user's own note (userNotesOf), and the user's Don't
// ask press.
function asTheUserLeftIt(entry: JsonObject): JsonObject {
  return {
    notes: userNotesOf(typeof entry.notes === 'string' ? entry.notes : ''),
    dont_ask: entry.dont_ask ?? false,
    dont_ask_reason: entry.dont_ask_reason ?? '',
  };
}

// The body entries of `list` with an integer `index`; [] for anything but a
// list.
function entriesOf(list: unknown): (JsonObject & { index: number })[] {
  return Array.isArray(list) ? list.filter(isIndexedEntry) : [];
}

// An earlier round's finished answers, returned by an open call that did not
// open its own round.
export function handedBackResult(
  kinds: readonly MainItemKind[],
  round: Round,
  outcome: FinishedOutcome,
  body: FormBody,
  approvalPosted: boolean,
  answeredBy: AgentFormAnsweredBy,
): RoundResult {
  return {
    ...answersResult(kinds, round, outcome, body, approvalPosted, answeredBy),
    reason: { kind: 'handedBack', heading: round.heading },
  };
}

// A round never shown, so its answers are blank; `blockingHeading` names the
// open round it waited behind, when one is open.
export function notShownResult(
  kinds: readonly MainItemKind[],
  round: Round,
  blockingHeading: string | null,
): RoundResult {
  return {
    ...answersResult(
      kinds,
      round,
      'draft',
      readFormBody(kinds, round, {}),
      false,
      'user',
    ),
    reason: { kind: 'notShown', heading: round.heading, blockingHeading },
  };
}

// A collect call with nothing to collect: a normal result, not an error.
export function noRoundResult(kinds: readonly MainItemKind[]): RoundResult {
  return {
    outcome: 'no_round',
    reason: { kind: 'noRound' },
    results: Object.fromEntries(kinds.map((kind) => [kind.spec.id, []])),
    note: '',
    answeredBy: 'user',
  };
}

// A round a call returned at once while it stays open: no answers, whatever
// its draft holds.
export function openResult(
  kinds: readonly MainItemKind[],
  round: Round,
): RoundResult {
  return {
    outcome: 'open',
    reason: { kind: 'open', heading: round.heading },
    results: Object.fromEntries(kinds.map((kind) => [kind.spec.id, []])),
    note: '',
    answeredBy: 'user',
  };
}

// A round a reviewer sent back unanswered with `rework`: no answers, whatever
// its draft holds.
export function reworkResult(
  kinds: readonly MainItemKind[],
  rework: unknown,
): RoundResult {
  return {
    outcome: 'rework',
    reason: { kind: 'rework', rework },
    results: Object.fromEntries(kinds.map((kind) => [kind.spec.id, []])),
    note: '',
    answeredBy: 'user',
  };
}

// Each action an answered item's pick in `body` approves, in the kinds' and
// items' order.
export function approvedActionsOf(
  kinds: readonly MainItemKind[],
  round: Round,
  body: unknown,
): string[] {
  if (round.returned !== undefined) {
    const whole = wholeOf(kinds, round, readFormBody(kinds, round, body));
    return approvedActionsOf(kinds, whole.round, whole.body);
  }
  const read = readFormBody(kinds, round, body);
  const actions: string[] = [];
  for (const kind of kinds) {
    const { approvedActions } = kind;
    if (approvedActions === undefined) {
      continue;
    }
    const entries = bodyEntries(read, kind);
    itemsOf(round, kind).forEach((item, i) =>
      actions.push(...approvedActions(item, entries[i])),
    );
  }
  return actions;
}

// The message a submit of `body` posts as the user's own: one
// `Approved in form:` line per action approvedActionsOf gives; null when no
// pick approves one.
export function approvalMessage(
  kinds: readonly MainItemKind[],
  round: Round,
  body: FormBody,
): string | null {
  const actions = approvedActionsOf(kinds, round, body);
  return actions.length === 0 ? null : actions.map(approvalLine).join('\n');
}

// The actions the user's own submit of the saved `record` approved; [] for a
// form that ended any other way, or whose args do not parse as a round.
export function approvedActionsOfRecord(
  kinds: readonly MainItemKind[],
  record: SavedAgentForm,
): string[] {
  const isUserSubmit =
    record.outcome === 'submitted' &&
    record.answered_by === 'user' &&
    !record.auto_answered;
  if (!isUserSubmit) {
    return [];
  }
  let round: Round;
  try {
    round = parseRound(kinds, record.args);
  } catch (error) {
    if (error instanceof RoundError) {
      return [];
    }
    throw error;
  }
  return approvedActionsOf(kinds, round, record.body);
}

// Every item on its kind's recommended entry, the note empty: the body a
// headless session's round is answered with.
export function recommendedBody(
  kinds: readonly MainItemKind[],
  round: Round,
): FormBody {
  return bodyOf(kinds, '', (kind) =>
    itemsOf(round, kind).map((item, i) => kind.recommendedEntry(item, i + 1)),
  );
}

// One entry of a list that names a round's item by its kind id and its
// 1-based index within that kind.
export interface ItemRef {
  kind: string;
  index: number;
}

// A review's change to one item's recommendation; a field left out keeps the
// item's own. The saved review records the same shape.
export type ReviewedItem = AgentFormReviewItem;

// The fields of a ReviewedItem the item's kind parses over its own.
const REVIEW_FIELDS = ['recommend', 'rationale', 'recommend_action'] as const;

// One entry of `entries` with the registered kind and the round's item it
// names.
export interface NamedItem<Entry extends ItemRef> {
  entry: Entry;
  kind: MainItemKind;
  item: unknown;
}

// Each entry with its kind and item, in order. Throws a RoundError, naming the
// list `listName`, for the first entry whose kind no registered kind has,
// whose index the round's items of that kind lack, or that names an item an
// earlier entry named. `seen` holds the items named so far, so a caller that
// names one list's entries a call at a time passes one set to every call.
export function itemsNamed<Entry extends ItemRef>(
  kinds: readonly MainItemKind[],
  round: Round,
  entries: readonly Entry[],
  listName: string,
  seen = new Set<string>(),
): NamedItem<Entry>[] {
  return entries.map((entry) => {
    const kind = kinds.find((each) => each.spec.id === entry.kind);
    if (kind === undefined) {
      throw new RoundError({
        path: { at: 'call' },
        problem: `${listName} names no item kind "${entry.kind}".`,
        detail: `The kinds are ${quotedList(kinds.map((each) => each.spec.id))}.`,
      });
    }
    const at: RoundErrorPath = {
      at: 'item',
      kind: kind.spec.id,
      number: entry.index,
    };
    const items = itemsOf(round, kind);
    if (entry.index < 1 || entry.index > items.length) {
      const count = items.length;
      throw new RoundError({
        path: at,
        problem: `is not in the round, which has ${count} ${kind.noun}${count !== 1 ? 's' : ''}.`,
      });
    }
    const key = `${kind.spec.id} ${entry.index}`;
    if (seen.has(key)) {
      throw new RoundError({
        path: at,
        problem: `is listed twice in ${listName}.`,
      });
    }
    seen.add(key);
    return { entry, kind, item: items[entry.index - 1] };
  });
}

// The item `reviewed` names, parsed again by its kind from its fingerprint
// content and layout with the reviewed fields over them; a
// `recommend_action` sent without `recommend` drops the item's own
// `recommend` first, only when the item's own content holds a
// `recommend_action`. Throws the kind's RoundError for a field it refuses.
function reviewedItem(
  named: NamedItem<ReviewedItem>,
  overrides: Readonly<Record<string, unknown>>,
): unknown {
  const { entry, kind, item } = named;
  const layout = kind.layout(item);
  const args: Record<string, unknown> = {
    ...(kind.fingerprintContent(item) as Record<string, PythonJsonValue>),
    ...(layout !== null ? { layout } : {}),
  };
  const dropsRecommend =
    Object.hasOwn(args, 'recommend_action') &&
    Object.hasOwn(overrides, 'recommend_action') &&
    !Object.hasOwn(overrides, 'recommend');
  if (dropsRecommend) {
    delete args.recommend;
  }
  return kind.parse(
    { ...args, ...overrides },
    { at: 'item', kind: kind.spec.id, number: entry.index },
  );
}

// The fields `entry` gives among REVIEW_FIELDS.
function reviewOverrides(entry: ReviewedItem): Record<string, unknown> {
  const overrides: Record<string, unknown> = {};
  for (const field of REVIEW_FIELDS) {
    if (entry[field] !== undefined) {
      overrides[field] = entry[field];
    }
  }
  return overrides;
}

// `round` as a reviewer passes it on: each item `items` names with its
// recommendation changed, and `note`, when it trims non-empty, after the
// overview as a review note. Every other field stays; `round` itself is not
// changed. Throws a RoundError for an entry `itemsNamed` refuses, a field the
// item's kind refuses, or an html block naming a page file the round does not:
// the form holds copies only of the pages its agent sent.
export function reviewedRound(
  kinds: readonly MainItemKind[],
  round: Round,
  items: readonly ReviewedItem[],
  note: string,
): Round {
  const sentPages = pagePathsIn(round);
  const newPage = pagePathsIn([items, note]).find(
    (path) => !sentPages.includes(path),
  );
  if (newPage !== undefined) {
    throw new RoundError({
      path: { at: 'call' },
      problem: `review names the page file ${newPage}, which the form does not hold.`,
      detail: 'Write the page in the html block instead.',
    });
  }
  const changed: Record<string, unknown[]> = {};
  for (const named of itemsNamed(kinds, round, items, 'items')) {
    const overrides = reviewOverrides(named.entry);
    if (Object.keys(overrides).length === 0) {
      continue;
    }
    const id = named.kind.spec.id;
    const list = changed[id] ?? [...itemsOf(round, named.kind)];
    list[named.entry.index - 1] = reviewedItem(named, overrides);
    changed[id] = list;
  }
  const trimmedNote = note.trim();
  const reviewNote = `**Review note:** ${trimmedNote}`;
  const overview =
    trimmedNote === ''
      ? round.overview
      : round.overview === ''
        ? reviewNote
        : `${round.overview} ${reviewNote}`;
  return { ...round, overview, items: { ...round.items, ...changed } };
}

// Whether some choice of `item`, answered alone, approves an action, so only
// the user may answer it.
export function approvesAnyChoice(
  kind: MainItemKind,
  item: unknown,
  index: number,
): boolean {
  const { approvedActions } = kind;
  if (approvedActions === undefined) {
    return false;
  }
  for (let choice = 1; choice <= MAX_ENTRIES; choice++) {
    const entry = kind.readEntry(index, { index, choice }, item);
    if (approvedActions(item, entry).length > 0) {
      return true;
    }
  }
  return false;
}

// A ReviewedItem that settles its item.
type SettleItem = ReviewedItem & { settle: AgentFormSettle };

// Whether item `index` (1-based) of `kind` is the app's repeat question.
export function isRepeatQuestion(
  round: Round,
  kind: MainItemKind,
  index: number,
): boolean {
  return (
    kind.spec.id === BUILT_IN_KIND_SPECS.question.id &&
    round.repeat !== undefined &&
    index === round.repeat.index + 1
  );
}

// The entry the settle of `named` answers its item with, as the item's kind
// reads it, the trimmed cite in `notes`. Throws a RoundError at the item for a
// settle the item refuses: on a kind the user does not answer, beside a changed
// recommendation, on the app's repeat question, a look sign-off, an item with an
// approving choice or an item of a user-only kind, with a blank cite, on a live
// call (`isLive`) a cite of more than one line or a blank reason, an action the
// kind does not take or lacks, or a pick that answers nothing.
function settleEntryOf(
  round: Round,
  named: NamedItem<SettleItem>,
  isLive: boolean,
): Record<string, unknown> {
  const { entry, kind, item } = named;
  const { index, settle } = entry;
  const refusal = (problem: string) =>
    new RoundError({
      path: { at: 'item', kind: kind.spec.id, number: index },
      problem,
    });
  const { status } = kind;
  if (!kind.spec.answerable || status === undefined) {
    throw refusal('takes no settle.');
  }
  if (REVIEW_FIELDS.some((field) => entry[field] !== undefined)) {
    throw refusal(
      'has a settle beside a recommend, rationale or recommend_action: ' +
        'send the settle without them.',
    );
  }
  if (isRepeatQuestion(round, kind, index)) {
    throw refusal("is the app's repeat question, which only the user answers.");
  }
  if (lookOf(kind, item) !== null) {
    throw refusal(
      'is a look sign-off, which only the user may answer: pass it with its ' +
        'verdict in looks.',
    );
  }
  if (approvesAnyChoice(kind, item, index)) {
    throw refusal(
      'has a choice that approves an action, so only the user may answer it.',
    );
  }
  if (kind.userOnly === true) {
    throw refusal(
      `is a ${kind.noun}, which only the user may answer: send your pick ` +
        'as its recommend.',
    );
  }
  const cite = settle.cite.trim();
  if (cite === '') {
    throw refusal('has a settle with no cite: name the source it rests on.');
  }
  if (isLive && holdsLineBreak(cite)) {
    throw refusal(
      'has a settle with a cite of more than one line: send the cite on one line.',
    );
  }
  if (isLive && settle.reason.trim() === '') {
    throw refusal(
      'has a settle with no reason: give one plain sentence on why the source settles it.',
    );
  }
  const isFinding = kind.spec.id === BUILT_IN_KIND_SPECS.finding.id;
  if (!isFinding && settle.action !== undefined) {
    throw refusal(
      'takes no action in its settle: send choice, cite and reason.',
    );
  }
  if (isFinding && settle.action === undefined) {
    throw refusal('needs an action in its settle.');
  }
  const built = {
    index,
    choice: settle.choice,
    ...(settle.action !== undefined ? { action: settle.action } : {}),
    notes: cite,
  };
  const read = kind.readEntry(index, built, item);
  if (status(kind.result(item, read)) !== 'answered') {
    throw refusal(
      'has a settle that answers nothing: pick a choice the item has.',
    );
  }
  return read as Record<string, unknown>;
}

// The item's `title`, or its kind id and number when it has none.
export function itemTitleOf(
  kind: MainItemKind,
  item: unknown,
  index: number,
): string {
  return isJsonObject(item) && typeof item.title === 'string'
    ? item.title
    : `${kind.spec.id} ${index}`;
}

// `round` with the items `items` settles answered by the reviewer: each
// settled item off its kind's list and recorded in `settled`, in `items`
// order, and the repeat question and the probes placed on the shown
// questions, a probe on a settled question dropped. `round` itself when no
// entry has a `settle`. Throws a RoundError for a
// `round` settled already or returned to the user, an entry `itemsNamed`
// refuses or a settle its item refuses (settleEntryOf), a blank reason or a
// cite of more than one line only when `options.isLive` is set: a replay from a
// saved file keeps a settle saved before either rule.
export function settledRound(
  kinds: readonly MainItemKind[],
  round: Round,
  items: readonly ReviewedItem[],
  options: { isLive: boolean },
): Round {
  const settles = items.filter(
    (item): item is SettleItem => item.settle !== undefined,
  );
  if (settles.length === 0) {
    return round;
  }
  if (round.settled !== undefined) {
    throw new RoundError({
      path: { at: 'call' },
      problem:
        'The round is settled already: its settles apply once, to the ' +
        'round as sent.',
    });
  }
  if (round.returned !== undefined) {
    throw new RoundError({
      path: { at: 'call' },
      problem:
        'The round was returned to the user already: settles apply only ' +
        'before the user answers.',
    });
  }
  const settled: SettledItem[] = [];
  for (const named of itemsNamed(kinds, round, settles, 'items')) {
    const { entry, kind, item } = named;
    settled.push({
      kind: kind.spec.id,
      index: entry.index,
      item,
      entry: settleEntryOf(round, named, options.isLive),
    });
  }
  const shownItems: Record<string, readonly unknown[]> = { ...round.items };
  for (const kindId of new Set(settled.map((each) => each.kind))) {
    const indexes = settledIndexesOf(settled, kindId);
    shownItems[kindId] = (round.items[kindId] ?? []).filter(
      (_, i) => !indexes.includes(i + 1),
    );
  }
  const questionIndexes = settledIndexesOf(
    settled,
    BUILT_IN_KIND_SPECS.question.id,
  );
  const { repeat, probes } = round;
  return {
    ...round,
    items: shownItems,
    ...(repeat !== undefined
      ? { repeat: { ...repeat, index: repeat.index - questionIndexes.length } }
      : {}),
    ...(probes !== undefined
      ? {
          probes: probes.flatMap((probe) => {
            const shown = shownIndexOf(questionIndexes, probe.index + 1);
            return shown === null ? [] : [{ ...probe, index: shown - 1 }];
          }),
        }
      : {}),
    settled,
  };
}

// Python's json.dumps(value, sort_keys=True, ensure_ascii=False) for the
// strings, integers, lists and objects a fingerprint holds.
function pythonJsonDumps(value: PythonJsonValue): string {
  if (typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => pythonJsonDumps(item)).join(', ')}]`;
  }
  const members = Object.keys(value)
    .toSorted()
    .map((key) => `${JSON.stringify(key)}: ${pythonJsonDumps(value[key])}`);
  return `{${members.join(', ')}}`;
}

// What a re-sent round is matched on: every field of its items but their
// layouts, keyed by each kind's round field, never the heading, overview
// or round layout, which a re-send may change and still match the open round.
// An empty list joins only for a kind whose spec says so (the kinds the
// Python server's fingerprint held), so a round it could send with no
// questions hashes the same and its saved rounds match.
export function fingerprint(
  kinds: readonly MainItemKind[],
  round: Round,
): string {
  const content: Record<string, PythonJsonValue> = {};
  for (const kind of kinds) {
    const items = itemsOf(round, kind).map((item) =>
      kind.fingerprintContent(item),
    );
    if (kind.spec.fingerprintJoinsWhenEmpty || items.length > 0) {
      content[kind.spec.argsKey] = items;
    }
  }
  const text = pythonJsonDumps(content);
  return createHash('sha256').update(text, 'utf8').digest('hex');
}
