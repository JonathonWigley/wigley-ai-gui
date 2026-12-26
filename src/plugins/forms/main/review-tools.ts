import type {
  AgentFormHolds,
  AgentFormReleaseTrail,
  AgentFormReview,
  AgentFormReviewAnswer,
  AgentFormSettle,
  HeldAgentAnswers,
  HeldAgentForm,
  PagePictures,
  ReviewResearch,
} from '../../../contracts/agent-forms';
import type { Clock } from '../../../contracts/ambient';
import { errorText } from '../../../shared/error-text';
import {
  isIndex,
  isJsonObject,
  isWholeNumber,
  type JsonObject,
} from '../../../shared/json';
import {
  type AgentSession,
  errorResult,
  type SessionsMainExports,
  textResult,
  type ToolResult,
  type ToolSession,
} from '../../sessions/contract';
import {
  type FormBody,
  type MainItemKind,
  type Question,
  type Round,
  type RoundCallout,
  RoundError,
  type RoundErrorPath,
  roundErrorOf,
  type RoundItemPath,
  type RoundRework,
  type RoundReworkItem,
} from '../contract';
import type { RuleMemory } from './ask-round-rules';
import { type CriticReport, readCriticReport } from './critic-report';
import type { FormSendBackLine, FormSendBacks } from './form-send-backs';
import { holdsLineBreak, notesWithCite } from './kinds/answer-results';
import {
  type LookQuestion,
  lookOf,
  lookQuestions,
  questionKindOf,
} from './kinds/question/question-look';
import { parseReviewResearch } from './kinds/research-field';
import {
  type LookVerdictLine,
  type LookVerdicts,
  MAX_SEND_BACKS,
} from './look-verdicts';
import {
  countOf,
  oneLine,
  ROUND_ANSWER_TOOL,
  ROUND_PASS_TOOL,
  ROUND_RELEASE_TOOL,
  ROUND_RETURN_TOOL,
  ROUND_SEND_BACK_TOOL,
  roundErrorText,
} from './mcp-wording';
import { recordIdError, type ShownText } from './record-ids';
import { ownerTitle } from './review';
import {
  type AnsweredRound,
  approvesAnyChoice,
  bodyEntries,
  heldBackCount,
  isRepeatQuestion,
  type ItemRef,
  itemsNamed,
  itemsOf,
  itemTitleOf,
  type NamedItem,
  readFormBody,
  type ReviewedItem,
  REVIEWER_FILLED_BODY_KEY,
  returnedRound,
  reviewedRound,
  sentItemIndex,
  settledRound,
  shownItemIndex,
  userOnlyItemNames,
  wholeOf,
} from './round';

const PASS_ARGS_TEXT =
  `${ROUND_PASS_TOOL} takes round_id (string), items (list of {kind, ` +
  'index, research, recommend?, rationale?, recommend_action?, settle?}, ' +
  'one per answerable item), and optional note (string) and looks (list ' +
  "of {index, report}, report the look critic's final report whole).";
const SEND_BACK_ARGS_TEXT =
  `${ROUND_SEND_BACK_TOOL} takes round_id (string), looks (a list of ` +
  "{index, report}, report the look critic's final report whole, one per look question, on a form " +
  'with a look question), items (a list of {kind, index, research, note?}, ' +
  'one per answerable item), optional note (string) and optional broken_run ' +
  '(boolean).';
const RESEARCH_FIELDS_TEXT =
  'searches the research searches you ran, findings the finding and ' +
  'decision ids you kept (at least one search when findings is empty), and ' +
  'outcome settled, forked, send_back or no_hits.';
const EXEMPT_ITEMS_TEXT =
  "A look sign-off and the app's repeat question need none.";
const PASS_RESEARCH_TEXT =
  'Send one items entry per answerable item with research { searches, ' +
  `findings, outcome }: ${RESEARCH_FIELDS_TEXT} An entry may carry research alone. ` +
  EXEMPT_ITEMS_TEXT;
const ANSWER_RESEARCH_TEXT =
  "Send research { searches, findings, outcome } beside each answer's " +
  `entry: ${RESEARCH_FIELDS_TEXT}`;
const SEND_BACK_RESEARCH_TEXT =
  'Send one items entry per answerable item with research { searches, ' +
  `findings, outcome }: ${RESEARCH_FIELDS_TEXT} An entry needs a note only for an ` +
  `item you send back. ${EXEMPT_ITEMS_TEXT}`;
const SETTLES_EVERY_ITEM_TEXT =
  'Every answerable item would be settled: answer the form with ' +
  `${ROUND_ANSWER_TOOL}, each answer's notes holding its cite line.`;
const FORM_NOTE_TEXT =
  'A form send-back needs a note naming what to research, settle or ' +
  're-ask: send note, and items for single items.';
const ANSWER_ARGS_TEXT =
  `${ROUND_ANSWER_TOOL} takes round_id (string) and answers (list of {kind, ` +
  'index, entry, research}).';
const RELEASE_ARGS_TEXT =
  `${ROUND_RELEASE_TOOL} takes round_id (string) and optional answers (list ` +
  'of {kind, index, entry, research, cite}).';
const RETURN_ARGS_TEXT =
  `${ROUND_RETURN_TOOL} takes round_id (string) and callouts (a list of ` +
  '{kind, index, text}, at least one).';

const PASS_ID_PLACE = "research, or a settle's cite";
const RETURN_ID_PLACE = 'a message to the asking session';

// The fields of an answer's `entry` a reviewer's answer carries; the user's
// own signals, such as dont_ask, stay out.
const ANSWER_ENTRY_FIELDS = [
  'choice',
  'action',
  'not_applicable',
  'notes',
] as const;

// The prefix of the look critic's REGIONS line.
const REGIONS_PREFIX = 'REGIONS:';

// One `looks` entry of a pass_round or send_back_round call, as sent.
interface SentLook {
  index: number;
  report: string;
}

// A `looks` entry with the critic's report read.
interface LookEntry extends CriticReport {
  index: number;
}

// An entry of a review call's list, its `research` as sent, any JSON value,
// until `researchedEntries` parses it; absent when the entry sent none.
interface SentResearch extends ItemRef {
  research?: unknown;
}

// `Entry` with its research parsed.
type Researched<Entry extends SentResearch> = Omit<Entry, 'research'> & {
  research?: ReviewResearch;
};

// pass_round's arguments after `readReviewArgs`.
interface ReviewArgs {
  roundId: string;
  items: SentReviewedItem[];
  // '' when the call sent none.
  note: string;
  // [] when the call sent none.
  looks: SentLook[];
}

// One `items` entry of a pass_round call, its research as sent.
type SentReviewedItem = Omit<ReviewedItem, 'research'> & SentResearch;

// One `items` entry of a send_back_round call.
interface NoteRef extends SentResearch {
  // Absent when the entry sent none.
  note?: string;
}

// send_back_round's arguments after `readSendBackArgs`.
interface SendBackArgs {
  roundId: string;
  // [] when the call sent none.
  looks: SentLook[];
  // [] when the call sent none.
  items: NoteRef[];
  // '' when the call sent none.
  note: string;
  // True when the item goes back for a broken or oversized test of agent docs
  // or behaviour, which lifts the form send-back cap; false when the call sent
  // none.
  brokenRun: boolean;
}

// A send_back_round call past its checks: the held round, the call's looks
// with their look questions, its noted items as rework items, and its items
// as the saved review records them.
interface SendBackCall {
  kinds: readonly MainItemKind[];
  caller: AgentSession;
  read: SendBackArgs;
  held: HeldAgentForm<Round>;
  judged: JudgedLook[];
  noted: RoundReworkItem[];
  reviewed: ReviewedItem[];
}

// The round's question count and its look questions, in question order.
interface RoundLooks {
  questionCount: number;
  looks: LookQuestion[];
}

// A `looks` entry with the look question it names.
interface JudgedLook {
  entry: LookEntry;
  look: LookQuestion;
}

// A failing look with its send-backs used so far.
interface CountedLook extends JudgedLook {
  used: number;
}

// One `answers` entry of an answer_round call.
interface AnswerRef extends SentResearch {
  entry: JsonObject;
}

// One `answers` entry of a release_round call: the reviewer's answer to an
// item the user left blank, numbered as the whole round (wholeOf) numbers it,
// with the cite that becomes its notes.
interface FillRef extends AnswerRef {
  research: unknown;
  cite: string;
}

// A FillRef past its checks, with its item's kind, its index in the held
// body and its research parsed.
interface CheckedFill {
  fill: FillRef;
  kind: MainItemKind;
  heldIndex: number;
  research: ReviewResearch;
}

// The entry's `research` as sent, or nothing when it sent none.
function sentResearchOf(raw: JsonObject): { research?: unknown } {
  return Object.hasOwn(raw, 'research') ? { research: raw.research } : {};
}

// The entry with only its known fields, its research as sent, or null when
// a field other than research is missing or of the wrong type.
function reviewedItemOf(raw: unknown): SentReviewedItem | null {
  if (!isJsonObject(raw)) {
    return null;
  }
  const { kind, index, recommend, rationale } = raw;
  const action = raw.recommend_action;
  const hasRecommend = Object.hasOwn(raw, 'recommend');
  const hasRationale = Object.hasOwn(raw, 'rationale');
  const hasAction = Object.hasOwn(raw, 'recommend_action');
  const hasSettle = Object.hasOwn(raw, 'settle');
  const settle = hasSettle ? settleOf(raw.settle) : null;
  const isWellFormed =
    typeof kind === 'string' &&
    isIndex(index) &&
    (!hasRecommend || isIndex(recommend)) &&
    (!hasRationale || typeof rationale === 'string') &&
    (!hasAction || typeof action === 'string') &&
    (!hasSettle || settle !== null);
  if (!isWellFormed) {
    return null;
  }
  return {
    kind,
    index,
    ...(hasRecommend ? { recommend: recommend as number } : {}),
    ...(hasRationale ? { rationale: rationale as string } : {}),
    ...(hasAction ? { recommend_action: action as string } : {}),
    ...(settle !== null ? { settle } : {}),
    ...sentResearchOf(raw),
  };
}

// The settle with only its known fields, or null unless it is an object with
// an integer `choice` of 0 or more, a string `cite`, a string `reason` and,
// when sent, a string `action`.
function settleOf(raw: unknown): AgentFormSettle | null {
  if (!isJsonObject(raw)) {
    return null;
  }
  const { choice, action, cite, reason } = raw;
  const hasAction = Object.hasOwn(raw, 'action');
  const isWellFormed =
    isWholeNumber(choice) &&
    typeof cite === 'string' &&
    typeof reason === 'string' &&
    (!hasAction || typeof action === 'string');
  if (!isWellFormed) {
    return null;
  }
  return {
    choice,
    ...(hasAction ? { action: action as string } : {}),
    cite: (cite as string).trim(),
    reason: reason as string,
  };
}

// The entry with only its known fields, or null when a field is missing or
// of the wrong type.
function sentLookOf(raw: unknown): SentLook | null {
  if (!isJsonObject(raw)) {
    return null;
  }
  const { index, report } = raw;
  if (!isIndex(index) || typeof report !== 'string') {
    return null;
  }
  return { index, report };
}

// The `looks` list, or null when it is not a list of well-formed entries.
function readLooks(raw: unknown): SentLook[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  const looks = raw.map(sentLookOf);
  if (looks.some((look) => look === null)) {
    return null;
  }
  return looks.filter((look) => look !== null);
}

// The call's round_id, items, note and looks, or null when one is missing or
// of the wrong type: a host does not always enforce the input schema.
function readReviewArgs(args: unknown): ReviewArgs | null {
  if (!isJsonObject(args) || typeof args.round_id !== 'string') {
    return null;
  }
  const note = Object.hasOwn(args, 'note') ? args.note : '';
  const rawItems = Object.hasOwn(args, 'items') ? args.items : [];
  const looks = readLooks(Object.hasOwn(args, 'looks') ? args.looks : []);
  if (typeof note !== 'string' || !Array.isArray(rawItems) || looks === null) {
    return null;
  }
  const items = rawItems.map(reviewedItemOf);
  if (items.some((item) => item === null)) {
    return null;
  }
  return {
    roundId: args.round_id,
    items: items.filter((item) => item !== null),
    note,
    looks,
  };
}

// The call's round_id, looks, items and note, or null when one is missing or
// of the wrong type.
function readSendBackArgs(args: unknown): SendBackArgs | null {
  if (!isJsonObject(args) || typeof args.round_id !== 'string') {
    return null;
  }
  const note = Object.hasOwn(args, 'note') ? args.note : '';
  const looks = readLooks(Object.hasOwn(args, 'looks') ? args.looks : []);
  const items = readNoteRefs(Object.hasOwn(args, 'items') ? args.items : []);
  const brokenRun = Object.hasOwn(args, 'broken_run') ? args.broken_run : false;
  if (
    typeof note !== 'string' ||
    looks === null ||
    items === null ||
    typeof brokenRun !== 'boolean'
  ) {
    return null;
  }
  return { roundId: args.round_id, looks, items, note, brokenRun };
}

// The `items` list with each entry's known fields, its research as sent, or
// null when it is not a list of entries each with a string kind, an index
// and, when sent, a string note.
function readNoteRefs(raw: unknown): NoteRef[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  const refs: NoteRef[] = [];
  for (const entry of raw) {
    if (!isJsonObject(entry)) {
      return null;
    }
    const { kind, index, note } = entry;
    const hasNote = Object.hasOwn(entry, 'note');
    const isWellFormed =
      typeof kind === 'string' &&
      isIndex(index) &&
      (!hasNote || typeof note === 'string');
    if (!isWellFormed) {
      return null;
    }
    refs.push({
      kind,
      index,
      ...(hasNote ? { note: note as string } : {}),
      ...sentResearchOf(entry),
    });
  }
  return refs;
}

// The call's answers, each research as sent, or null when they are not a
// list of entries each with a string kind, an index and an object entry.
function readAnswers(args: unknown): AnswerRef[] | null {
  if (!isJsonObject(args) || !Array.isArray(args.answers)) {
    return null;
  }
  const answers: AnswerRef[] = [];
  for (const raw of args.answers) {
    if (!isJsonObject(raw)) {
      return null;
    }
    const { kind, index, entry } = raw;
    const isWellFormed =
      typeof kind === 'string' && isIndex(index) && isJsonObject(entry);
    if (!isWellFormed) {
      return null;
    }
    answers.push({ kind, index, entry, ...sentResearchOf(raw) });
  }
  return answers;
}

// A release_round call's answers, [] when it sent none, or null when they are
// not a list of entries each with a string kind, an index, an object entry,
// a research and a string cite.
function readFills(args: unknown): FillRef[] | null {
  if (!isJsonObject(args)) {
    return null;
  }
  if (!Object.hasOwn(args, 'answers')) {
    return [];
  }
  if (!Array.isArray(args.answers)) {
    return null;
  }
  const fills: FillRef[] = [];
  for (const raw of args.answers) {
    if (!isJsonObject(raw)) {
      return null;
    }
    const { kind, index, entry, cite } = raw;
    const isWellFormed =
      typeof kind === 'string' &&
      isIndex(index) &&
      isJsonObject(entry) &&
      Object.hasOwn(raw, 'research') &&
      typeof cite === 'string';
    if (!isWellFormed) {
      return null;
    }
    fills.push({ kind, index, entry, research: raw.research, cite });
  }
  return fills;
}

// The call's round_id, or null when it is missing or not a string.
function readRoundId(args: unknown): string | null {
  return isJsonObject(args) && typeof args.round_id === 'string'
    ? args.round_id
    : null;
}

// The call's callouts with their known fields, or null when they are not a
// non-empty list of entries each with a string kind, an index and a string
// text.
function readCallouts(args: unknown): RoundCallout[] | null {
  if (!isJsonObject(args) || !Array.isArray(args.callouts)) {
    return null;
  }
  const callouts: RoundCallout[] = [];
  for (const raw of args.callouts) {
    if (!isJsonObject(raw)) {
      return null;
    }
    const { kind, index, text } = raw;
    const isWellFormed =
      typeof kind === 'string' && isIndex(index) && typeof text === 'string';
    if (!isWellFormed) {
      return null;
    }
    callouts.push({ kind, index, text });
  }
  return callouts.length === 0 ? null : callouts;
}

// The answer's entry with the reviewer's fields only, before its kind reads
// it into the body.
function answerEntryOf(answer: AnswerRef): Record<string, unknown> {
  const entry: Record<string, unknown> = { index: answer.index };
  for (const field of ANSWER_ENTRY_FIELDS) {
    if (Object.hasOwn(answer.entry, field)) {
      entry[field] = answer.entry[field];
    }
  }
  return entry;
}

// The answer as the saved review records it, its entry exactly as `body`
// holds it for the item, as its kind read it, with its research;
// `answerEntries` has already checked the answer's kind and index against
// the round.
function reviewAnswerOf(
  kinds: readonly MainItemKind[],
  body: FormBody,
  answer: Researched<AnswerRef>,
): AgentFormReviewAnswer {
  const kind = kinds.find((each) => each.spec.id === answer.kind);
  if (kind === undefined) {
    throw new Error(`no item kind ${answer.kind}`);
  }
  return {
    kind: answer.kind,
    index: answer.index,
    entry: bodyEntries(body, kind)[answer.index - 1] as Record<string, unknown>,
    ...(answer.research !== undefined ? { research: answer.research } : {}),
  };
}

// The call's review as the saved form records it: the caller's host session
// id as it is now, the items as checked, and the note trimmed, null when
// blank.
function reviewOf(
  caller: AgentSession,
  read: { items: readonly ReviewedItem[]; note: string },
  answers: AgentFormReviewAnswer[] | null,
): AgentFormReview {
  const note = read.note.trim();
  return {
    reviewedBy: caller.info.sessionId,
    items: read.items,
    answers,
    note: note === '' ? null : note,
  };
}

function notHeldText(roundId: string): string {
  return (
    `Round ${roundId} is not held for review: it was shown, it ended, or no ` +
    'such round is open.'
  );
}

function noAnswersText(roundId: string): string {
  return (
    `Round ${roundId} holds no answers for review: they were released, sent ` +
    'back, or the round ended.'
  );
}

// The refusal of an answer_round call that leaves items for the user: a
// reviewer's pick never shows in the user's form as an answer, so the items
// it is sure of reach the user as recommendations through pass_round.
function partialAnswerText(left: number): string {
  return (
    `${ROUND_ANSWER_TOOL} answers every answerable item or none, and ` +
    `${countOf(left, 'item')} ${left === 1 ? 'is' : 'are'} left. To leave ` +
    `items to the user, call ${ROUND_PASS_TOOL} instead and send your pick ` +
    'for each item you are sure of as its recommend, with your reason in its ' +
    "rationale: an answer filled in the user's form is only ever the user's " +
    'own.'
  );
}

function passTexts(read: ReviewArgs): ShownText[] {
  const rationales = read.items.flatMap(({ kind, index, rationale }, i) =>
    rationale === undefined
      ? []
      : [
          {
            name: `items[${i + 1}].rationale`,
            item: `${read.roundId} ${kind} ${index}`,
            text: rationale,
          },
        ],
  );
  return [
    ...rationales,
    { name: 'note', item: `${read.roundId} note`, text: read.note },
  ];
}

function calloutTexts(
  roundId: string,
  callouts: readonly RoundCallout[],
): ShownText[] {
  return callouts.map(({ kind, index, text }, i) => ({
    name: `callouts[${i + 1}].text`,
    item: `${roundId} ${kind} ${index}`,
    text,
  }));
}

// A RoundError's text for the tool's error: an item's text with its prefix,
// a call's as its problem and detail alone, since `roundErrorText` names
// ask_round. Throws `error` when it is no RoundError.
function refusalText(kinds: readonly MainItemKind[], error: unknown): string {
  const roundError = roundErrorOf(error);
  if (roundError === null) {
    throw error;
  }
  if (roundError.path.at !== 'call' || roundError.also.length > 0) {
    return roundErrorText(kinds, roundError);
  }
  const { problem, detail } = roundError;
  return detail === '' ? problem : `${problem} ${detail}`;
}

// A RoundError as the tool's error, worded by `refusalText`.
function roundRefusal(
  kinds: readonly MainItemKind[],
  error: unknown,
): ToolResult {
  return errorResult(refusalText(kinds, error));
}

// The answers' entries under each kind's body key, refusing with a RoundError
// an answer `itemsNamed` or `checkedAnswerEntry` refuses.
function answerEntries(
  kinds: readonly MainItemKind[],
  round: Round,
  answers: readonly AnswerRef[],
): Record<string, unknown[]> {
  const entries: Record<string, unknown[]> = {};
  for (const named of itemsNamed(kinds, round, answers, 'answers')) {
    const key = named.kind.spec.bodyKey;
    entries[key] = [...(entries[key] ?? []), checkedAnswerEntry(round, named)];
  }
  return entries;
}

// The answer's entry with the reviewer's fields only, refusing with a
// RoundError an answer to a kind that takes none, to the app's repeat
// question, to an item with a choice that approves an action, or that answers
// nothing.
function checkedAnswerEntry(
  round: Round,
  named: NamedItem<AnswerRef>,
): Record<string, unknown> {
  const { entry, kind, item } = named;
  const at: RoundErrorPath = {
    at: 'item',
    kind: kind.spec.id,
    number: entry.index,
  };
  if (!kind.spec.answerable) {
    throw new RoundError({ path: at, problem: 'takes no answer.' });
  }
  if (isRepeatQuestion(round, kind, entry.index)) {
    throw new RoundError({
      path: at,
      problem: "is the app's repeat question, which only the user answers.",
      detail: 'Leave it out of answers: it stays unanswered.',
    });
  }
  if (approvesAnyChoice(kind, item, entry.index)) {
    throw new RoundError({
      path: at,
      problem:
        'has a choice that approves an action, so only the user may ' +
        'answer it.',
      detail: `Pass the round with ${ROUND_PASS_TOOL}, your pick as its recommend.`,
    });
  }
  const built = answerEntryOf(entry);
  const read = kind.readEntry(entry.index, built, item);
  if (kind.status?.(kind.result(item, read)) === 'untouched') {
    throw new RoundError({
      path: at,
      problem: 'answers nothing: pick a choice, or set not_applicable true.',
    });
  }
  return built;
}

// The fills checked against the held answers `held` and their whole round
// `whole`, or the refusal text of each fill refused: one `itemsNamed`
// refuses, a repeat of an item an earlier fill named, or `checkedFill`.
function checkedFills(
  kinds: readonly MainItemKind[],
  held: HeldAgentAnswers<Round, FormBody>,
  whole: AnsweredRound,
  fills: readonly FillRef[],
): { checked: CheckedFill[] } | { refusals: string[] } {
  const seen = new Set<string>();
  const checked: CheckedFill[] = [];
  const refusals: string[] = [];
  for (const fill of fills) {
    try {
      const named = itemsNamed(kinds, whole.round, [fill], 'answers', seen)[0];
      checked.push(checkedFill(held.form, whole, named));
    } catch (error) {
      refusals.push(refusalText(kinds, error));
    }
  }
  return refusals.length > 0 ? { refusals } : { checked };
}

// The fill with its index in the held body and its research parsed, refusing
// with a RoundError a fill on an item a returned round `shown` holds back, on
// an item the user answered, one `checkedAnswerEntry` refuses, one whose
// entry carries notes, one with a blank cite or a cite of more than one line,
// or one whose research `parseReviewResearch` refuses.
function checkedFill(
  shown: Round,
  whole: AnsweredRound,
  named: NamedItem<FillRef>,
): CheckedFill {
  const { entry: fill, kind, item } = named;
  const at: RoundItemPath = {
    at: 'item',
    kind: kind.spec.id,
    number: fill.index,
  };
  const heldIndex = shownItemIndex(shown, kind.spec.id, fill.index);
  if (heldIndex === null) {
    throw new RoundError({
      path: at,
      problem:
        'was not returned to the user this time: its answer is held back ' +
        'as the user gave it.',
    });
  }
  const userEntry = bodyEntries(whole.body, kind)[fill.index - 1];
  const userStatus = kind.status?.(kind.result(item, userEntry)) ?? 'untouched';
  if (userStatus !== 'untouched') {
    throw new RoundError({
      path: at,
      problem: "holds the user's answer, which you never change.",
      detail: 'Leave it out of answers.',
    });
  }
  if (Object.hasOwn(fill.entry, 'notes')) {
    throw new RoundError({
      path: at,
      problem:
        'sends entry.notes: your cite is the note the asking agent reads.',
      detail: 'Leave notes out of entry.',
    });
  }
  checkedAnswerEntry(whole.round, named);
  const cite = fill.cite.trim();
  if (cite === '') {
    throw new RoundError({ path: at, problem: 'has a blank cite.' });
  }
  if (holdsLineBreak(cite)) {
    throw new RoundError({
      path: at,
      problem: 'has a cite of more than one line.',
      detail: 'Send the cite on one line.',
    });
  }
  const research = parseReviewResearch(fill.research, at);
  return { fill, kind, heldIndex, research };
}

// The held answers `held` with each fill's pick in its item's entry, the
// item's notes the user's note then the cite (the user's Don't ask press
// kept), and the filled items listed at REVIEWER_FILLED_BODY_KEY, read for
// the held round.
function filledBody(
  kinds: readonly MainItemKind[],
  held: HeldAgentAnswers<Round, FormBody>,
  checked: readonly CheckedFill[],
): FormBody {
  const body: Record<string, unknown> = {
    ...readFormBody(kinds, held.form, held.body),
  };
  for (const { fill, kind, heldIndex } of checked) {
    const key = kind.spec.bodyKey;
    const entries = [...bodyEntries(body as FormBody, kind)];
    const userEntry = entries[heldIndex - 1];
    const userFields: Record<string, unknown> = isJsonObject(userEntry)
      ? userEntry
      : {};
    const userNotes =
      typeof userFields.notes === 'string' ? userFields.notes : '';
    entries[heldIndex - 1] = {
      ...userFields,
      ...answerEntryOf(fill),
      index: heldIndex,
      notes: notesWithCite(userNotes, fill.cite.trim()),
    };
    body[key] = entries;
  }
  body[REVIEWER_FILLED_BODY_KEY] = checked.map(({ fill, heldIndex }) => ({
    kind: fill.kind,
    index: heldIndex,
  }));
  return readFormBody(kinds, held.form, body);
}

// The fill as the saved review records it: numbered as the saved body numbers
// its item (sentItemIndex), its entry exactly as `body` holds it, with its
// research.
function fillReviewAnswer(
  shown: Round,
  body: FormBody,
  checked: CheckedFill,
): AgentFormReviewAnswer {
  const { fill, kind, heldIndex, research } = checked;
  return {
    kind: fill.kind,
    index: sentItemIndex(shown, fill.kind, heldIndex),
    entry: bodyEntries(body, kind)[heldIndex - 1] as Record<string, unknown>,
    research,
  };
}

// The callouts with their text trimmed, refusing with a RoundError a callout
// `itemsNamed` refuses, one on a kind that takes no answer, or one whose text
// is blank.
function trimmedCallouts(
  kinds: readonly MainItemKind[],
  round: Round,
  callouts: readonly RoundCallout[],
): RoundCallout[] {
  return itemsNamed(kinds, round, callouts, 'callouts').map(
    ({ entry, kind }) => {
      const at: RoundErrorPath = {
        at: 'item',
        kind: kind.spec.id,
        number: entry.index,
      };
      if (!kind.spec.answerable) {
        throw new RoundError({ path: at, problem: 'takes no callout.' });
      }
      const text = entry.text.trim();
      if (text === '') {
        throw new RoundError({ path: at, problem: 'has an empty callout.' });
      }
      return { kind: entry.kind, index: entry.index, text };
    },
  );
}

// The send-back's items that carry a note as rework items, each note
// trimmed, refusing with a RoundError an entry `itemsNamed` refuses, or a
// note on a kind that takes no answer, on a look sign-off, or left blank.
function notedItems(
  kinds: readonly MainItemKind[],
  round: Round,
  items: readonly NoteRef[],
): RoundReworkItem[] {
  return itemsNamed(kinds, round, items, 'items').flatMap(
    ({ entry, kind, item }) => {
      if (entry.note === undefined) {
        return [];
      }
      const at: RoundErrorPath = {
        at: 'item',
        kind: kind.spec.id,
        number: entry.index,
      };
      if (!kind.spec.answerable) {
        throw new RoundError({ path: at, problem: 'takes no send-back note.' });
      }
      if (lookOf(kind, item) !== null) {
        throw new RoundError({
          path: at,
          problem: 'is a look sign-off: send its verdict in looks instead.',
        });
      }
      const note = entry.note.trim();
      if (note === '') {
        throw new RoundError({ path: at, problem: 'has an empty note.' });
      }
      return [
        {
          kind: entry.kind,
          index: entry.index,
          title: itemTitleOf(kind, item, entry.index),
          note,
        },
      ];
    },
  );
}

// The round's items that need research and whose `<kind id> <index>` key
// `researched` lacks, each as `<noun> <index> "<title>"`, in reverse
// registration order (how a form body and a round payload list their kinds,
// questions first), then by index: every item of an answerable kind but a
// look sign-off and the app's repeat question.
function itemsLackingResearch(
  kinds: readonly MainItemKind[],
  round: Round,
  researched: ReadonlySet<string>,
): string[] {
  const lacking: string[] = [];
  for (const kind of kinds
    .filter((each) => each.spec.answerable)
    .toReversed()) {
    const items = itemsOf(round, kind);
    for (let index = 1; index <= items.length; index++) {
      const item = items[index - 1];
      const isExempt =
        lookOf(kind, item) !== null || isRepeatQuestion(round, kind, index);
      const hasResearch = researched.has(`${kind.spec.id} ${index}`);
      if (!isExempt && !hasResearch) {
        lacking.push(
          `${kind.noun} ${index} "${itemTitleOf(kind, item, index)}"`,
        );
      }
    }
  }
  return lacking;
}

// `entries` with each research parsed, in order. Throws a RoundError for an
// entry `itemsNamed` refuses or a research `parseReviewResearch` refuses,
// then one at the call naming every item `itemsLackingResearch` finds, its
// problem naming `tool` and its detail `missingDetail`.
function researchedEntries<Entry extends SentResearch>(
  kinds: readonly MainItemKind[],
  round: Round,
  entries: readonly Entry[],
  call: { tool: string; listName: string; missingDetail: string },
): Researched<Entry>[] {
  const named = itemsNamed(kinds, round, entries, call.listName);
  const researched = named.map(({ entry, kind }): Researched<Entry> => {
    const { research, ...rest } = entry;
    const parsed =
      research === undefined
        ? null
        : parseReviewResearch(research, {
            at: 'item',
            kind: kind.spec.id,
            number: entry.index,
          });
    return { ...rest, ...(parsed !== null ? { research: parsed } : {}) };
  });
  const researchedKeys = new Set(
    named
      .filter(({ entry }) => entry.research !== undefined)
      .map(({ entry, kind }) => `${kind.spec.id} ${entry.index}`),
  );
  const lacking = itemsLackingResearch(kinds, round, researchedKeys);
  if (lacking.length > 0) {
    throw new RoundError({
      path: { at: 'call' },
      problem: `${call.tool} needs research on ${lacking.join(', ')}.`,
      detail: call.missingDetail,
    });
  }
  return researched;
}

// A send-back's entry as the saved review records it: its kind, index and
// research, the note left to the rework.
function sentBackItemOf(entry: Researched<NoteRef>): ReviewedItem {
  const { kind, index, research } = entry;
  return { kind, index, ...(research !== undefined ? { research } : {}) };
}

// `items` ordered by their kind's place in `kinds`, then by index.
function reworkOrder(
  kinds: readonly MainItemKind[],
  items: readonly RoundReworkItem[],
): RoundReworkItem[] {
  const rank = (kindId: string) =>
    kinds.findIndex((kind) => kind.spec.id === kindId);
  return items.toSorted(
    (a, b) => rank(a.kind) - rank(b.kind) || a.index - b.index,
  );
}

// The round's questions of the built-in question kind that carry a look.
function roundLooks(kinds: readonly MainItemKind[], round: Round): RoundLooks {
  const kind = questionKindOf(kinds);
  return {
    questionCount: kind === undefined ? 0 : itemsOf(round, kind).length,
    looks: lookQuestions(kinds, round),
  };
}

// The critic's REGIONS line without a leading `REGIONS:`, trimmed.
function regionsText(regions: string): string {
  const trimmed = regions.trim();
  const rest = trimmed.startsWith(REGIONS_PREFIX)
    ? trimmed.slice(REGIONS_PREFIX.length)
    : trimmed;
  return rest.trim();
}

// The `looks` list with each critic report read, or the refusal of a list
// that does not match the round's look questions one to one or holds a
// report not in the critic's shape. Each check runs over the whole list
// before the next one starts.
function checkedLooks(
  entries: readonly SentLook[],
  round: RoundLooks,
): LookEntry[] | string {
  for (const { index } of entries) {
    if (index > round.questionCount) {
      return `looks names question ${index}, but the round has ${countOf(round.questionCount, 'question')}.`;
    }
  }
  for (const { index } of entries) {
    if (!round.looks.some((look) => look.index === index)) {
      return `looks names question ${index}, which is not a look sign-off: send looks entries only for questions with a look field.`;
    }
  }
  const seen = new Set<number>();
  for (const { index } of entries) {
    if (seen.has(index)) {
      return `looks names question ${index} twice.`;
    }
    seen.add(index);
  }
  for (const { index, title } of round.looks) {
    if (!entries.some((entry) => entry.index === index)) {
      return `looks has no entry for question ${index} "${title}", a look sign-off: send one entry per look question with the critic's report.`;
    }
  }
  const looks: LookEntry[] = [];
  for (const { index, report } of entries) {
    const read = readCriticReport(report);
    if (typeof read === 'string') {
      return `looks entry for question ${index}: ${read}`;
    }
    looks.push({ index, ...read });
  }
  return looks;
}

// Each entry with the look question it names, by index; `checkedLooks` has
// matched them one to one.
function judgedLooks(
  looks: readonly LookQuestion[],
  entries: readonly LookEntry[],
): JudgedLook[] {
  return entries
    .toSorted((a, b) => a.index - b.index)
    .map((entry) => {
      const look = looks.find((each) => each.index === entry.index);
      if (look === undefined) {
        throw new Error(`no look question ${entry.index}`);
      }
      return { entry, look };
    });
}

// The line the shown rationale gains for the entry; a fail passes only once
// its send-backs are spent.
function verdictLine(entry: LookEntry): string {
  const regions = oneLine(regionsText(entry.regions));
  if (entry.verdict === 'pass') {
    return `**Look critic:** pass — ${regions}`;
  }
  const checklist = entry.checklist.map((line) => `\n- ${line}`).join('');
  return `**Look critic:** fail after ${MAX_SEND_BACKS} send-backs — ${regions}${checklist}`;
}

// `round` with each judged look question's verdict line beside its rationale:
// a fail's leads it, so the user reads the critic's failing lines first, and a
// pass's follows it; `round` itself is not changed.
function withVerdictLines(round: Round, judged: readonly JudgedLook[]): Round {
  const [first] = judged;
  if (first === undefined) {
    return round;
  }
  const { kind } = first.look;
  const questions = [...itemsOf(round, kind)];
  for (const { entry } of judged) {
    const question = questions[entry.index - 1] as Question;
    const line = verdictLine(entry);
    questions[entry.index - 1] = {
      ...question,
      rationale:
        entry.verdict === 'fail'
          ? `${line}\n\n${question.rationale}`
          : `${question.rationale}\n\n${line}`,
    };
  }
  return { ...round, items: { ...round.items, [kind.spec.id]: questions } };
}

// The paths of the look question's Reference or Mock images, in order, a live
// page's being those of its pictures.
function referencesOf(
  look: LookQuestion,
  homeDir: string,
  pagePictures: PagePictures,
): string[] {
  return (look.kind.images?.(look.item, homeDir, pagePictures) ?? [])
    .filter((image) => image.isReference)
    .map((image) => image.path);
}

// How many items of the round's answerable kinds there are.
function answerableCount(kinds: readonly MainItemKind[], round: Round): number {
  return kinds
    .filter((kind) => kind.spec.answerable)
    .reduce((count, kind) => count + itemsOf(round, kind).length, 0);
}

// How many items of the round's answerable kinds the asking agent sent: the
// app's repeat question is left out.
function sentAnswerableCount(
  kinds: readonly MainItemKind[],
  round: Round,
): number {
  const repeatCount = round.repeat === undefined ? 0 : 1;
  return answerableCount(kinds, round) - repeatCount;
}

// The review tools a presenting session calls on a round held for it:
// `pass_round` shows the round to the user in that session with its changed
// recommendations, the items it settles left out of the form, refusing a
// call that would settle every answerable item, `answer_round` answers
// every item in the user's place and finishes the round, refusing a round
// holding an item of a user-only kind and a call that leaves any item open,
// so no reviewer's pick ever shows in the user's form as
// an answer, and `send_back_round` ends the round unanswered with a rework for
// the owner: a look send-back when the look critic failed one of its looks,
// else a form send-back with the reviewer's note, at most `MAX_SEND_BACKS` per
// owner and heading as `formSendBacks` counts them; and on the user's answers
// held for it: `release_round` sends them to the owner's waiting call
// unchanged, or with its `answers` to items the user left blank, each marked
// `settled_by: reviewer` with its cite as notes, refusing the whole call on
// any item it may not fill; and `return_round` shows the user only the items
// the reviewer questions, each with its callout and the user's answer as its
// draft, the rest held back with their answers (returnedRound). `pass_round`,
// `answer_round` and `send_back_round` each take a `research` entry per item
// but a look sign-off and the app's repeat question, refuse a call that
// leaves one out, and save each entry with the review. A round holding
// a look question takes the critic's reports in `looks`: pass_round refuses a
// fail with send-backs left and adds each verdict line to its question's
// rationale, answer_round refuses the round, and both pass_round and
// send_back_round record each verdict in `verdicts`, stamped by `clock`, once
// the round has moved on. `service` is the agents' service as
// `createAgentFormService` returns it; `homeDir` expands a `~` image path in a
// rework's references. `start` is the tool session of the contribution that
// lists `reviewToolDefinitions`; its `call` rejects any other tool name.
export function createReviewTools(deps: {
  service: AgentFormHolds<Round, FormBody>;
  sessions: Pick<SessionsMainExports, 'presenterOf' | 'titles' | 'label'>;
  kinds: () => readonly MainItemKind[];
  verdicts: LookVerdicts;
  formSendBacks: FormSendBacks;
  homeDir: string;
  clock: Clock;
  // The names of a session's tool calls made at or after `sinceSeconds`.
  callsSince(hostSessionId: string, sinceSeconds: number): readonly string[];
}): {
  start(session: AgentSession): ToolSession;
} {
  const { service, sessions } = deps;

  // What a release saves of the reviewer's work since the answers were held:
  // its tool calls in that span, this release call left out. A service with
  // no clock holds no time to count from, so the span is empty.
  const trailOf = (
    caller: AgentSession,
    answeredAt: number | null,
  ): AgentFormReleaseTrail => {
    const sessionId = caller.info.sessionId;
    const calls =
      sessionId === null || answeredAt === null
        ? []
        : deps
            .callsSince(sessionId, answeredAt)
            .filter((name) => !name.endsWith(ROUND_RELEASE_TOOL));
    return { reviewer: sessionId, calls };
  };

  // The held round when it is held for `callerId`, else the refusal.
  const reach = (
    callerId: string,
    roundId: string,
  ): { held: HeldAgentForm<Round> } | { refusal: ToolResult } => {
    const held = service.heldForm(roundId);
    if (held === null) {
      return { refusal: errorResult(notHeldText(roundId)) };
    }
    const route = sessions.presenterOf(held.ownerSessionId);
    if (route?.presentIn !== callerId) {
      return {
        refusal: errorResult(
          `Round ${roundId} is held for another session's review.`,
        ),
      };
    }
    return { held };
  };

  // The held answers when they are held for `callerId`, else the refusal.
  const reachAnswers = (
    callerId: string,
    roundId: string,
  ):
    | { answers: HeldAgentAnswers<Round, FormBody> }
    | { refusal: ToolResult } => {
    const answers = service.heldAnswers(roundId);
    if (answers === null) {
      return { refusal: errorResult(noAnswersText(roundId)) };
    }
    const route = sessions.presenterOf(answers.ownerSessionId);
    if (route?.presentIn !== callerId) {
      return {
        refusal: errorResult(
          `Round ${roundId}'s answers are held for another session's review.`,
        ),
      };
    }
    return { answers };
  };

  // Each failing look with its send-backs used, or the refusal when the store
  // read rejects.
  const countedSendBacks = async (
    tool: string,
    ownerSessionId: string,
    failing: readonly JudgedLook[],
  ): Promise<{ counted: CountedLook[] } | { refusal: ToolResult }> => {
    try {
      const counted = await Promise.all(
        failing.map(async (judged) => ({
          ...judged,
          used: await deps.verdicts.sendBacksOf(
            ownerSessionId,
            judged.look.title,
          ),
        })),
      );
      return { counted };
    } catch (error) {
      return {
        refusal: errorResult(
          `The look verdicts file could not be read: ${errorText(error)}. ` +
            `Call ${tool} again.`,
        ),
      };
    }
  };

  // One store line per judged look, each with the action `actionOf` gives it.
  const storeLines = (
    roundId: string,
    ownerSessionId: string,
    judged: readonly JudgedLook[],
    actionOf: (entry: LookEntry) => LookVerdictLine['action'],
  ): LookVerdictLine[] => {
    const at = deps.clock.now() / 1000;
    const worker = ownerTitle(sessions, ownerSessionId);
    return judged.map(({ entry, look }) => ({
      at,
      round: roundId,
      worker,
      worker_row: ownerSessionId,
      look: look.title,
      verdict: entry.verdict,
      regions: entry.regions,
      action: actionOf(entry),
    }));
  };

  // '' once `lines` are saved, else the sentence a result adds to say they
  // were not.
  const appendVerdicts = async (
    lines: readonly LookVerdictLine[],
  ): Promise<string> => {
    if (lines.length === 0) {
      return '';
    }
    try {
      await deps.verdicts.appendVerdicts(lines);
      return '';
    } catch (error) {
      return (
        ` The look verdicts were not saved (${errorText(error)}), so they ` +
        'do not count toward the send-back cap.'
      );
    }
  };

  // '' once `line` is saved, else the sentence a result adds to say it was
  // not.
  const appendFormSendBack = async (
    line: FormSendBackLine,
  ): Promise<string> => {
    try {
      await deps.formSendBacks.appendSendBack(line);
      return '';
    } catch (error) {
      return (
        ` The send-back was not saved (${errorText(error)}), so it does not ` +
        'count toward the cap.'
      );
    }
  };

  const passRound = async (
    caller: AgentSession,
    args: unknown,
    refusedIds: RuleMemory,
  ): Promise<ToolResult> => {
    const read = readReviewArgs(args);
    if (read === null) {
      return errorResult(PASS_ARGS_TEXT);
    }
    const reached = reach(caller.id, read.roundId);
    if ('refusal' in reached) {
      return reached.refusal;
    }
    const kinds = deps.kinds();
    const { ownerSessionId } = reached.held;
    const looks = roundLooks(kinds, reached.held.form);
    const isLookSignOff = looks.looks.length > 0 || read.looks.length > 0;
    const checked = isLookSignOff ? checkedLooks(read.looks, looks) : [];
    if (typeof checked === 'string') {
      return errorResult(checked);
    }
    const judged = judgedLooks(looks.looks, checked);
    const failing = judged.filter(({ entry }) => entry.verdict === 'fail');
    let held = reached.held;
    if (failing.length > 0) {
      const counts = await countedSendBacks(
        ROUND_PASS_TOOL,
        ownerSessionId,
        failing,
      );
      if ('refusal' in counts) {
        return counts.refusal;
      }
      // The hold may have ended or moved during the read.
      const again = reach(caller.id, read.roundId);
      if ('refusal' in again) {
        return again.refusal;
      }
      held = again.held;
      const spare = counts.counted.find(({ used }) => used < MAX_SEND_BACKS);
      if (spare !== undefined) {
        const { index } = spare.entry;
        return errorResult(
          `Question ${index} "${spare.look.title}" failed the look critic ` +
            `with ${spare.used} of ${MAX_SEND_BACKS} send-backs used: call ` +
            `${ROUND_SEND_BACK_TOOL} with round_id ${read.roundId} so the ` +
            'asking agent fixes it before the user sees it.',
        );
      }
    }
    let items: ReviewedItem[];
    let shown: Round;
    try {
      items = researchedEntries(kinds, held.form, read.items, {
        tool: ROUND_PASS_TOOL,
        listName: 'items',
        missingDetail: PASS_RESEARCH_TEXT,
      });
      shown = settledRound(
        kinds,
        withVerdictLines(
          reviewedRound(kinds, held.form, items, read.note),
          judged,
        ),
        items,
        { isLive: true },
      );
    } catch (error) {
      return roundRefusal(kinds, error);
    }
    const settledCount = shown.settled?.length ?? 0;
    const settlesEveryItem =
      settledCount > 0 &&
      settledCount === sentAnswerableCount(kinds, held.form);
    if (settlesEveryItem) {
      return errorResult(SETTLES_EVERY_ITEM_TEXT);
    }
    const idRefusal = recordIdError(passTexts(read), refusedIds, PASS_ID_PLACE);
    if (idRefusal !== null) {
      return roundRefusal(kinds, idRefusal);
    }
    const review = reviewOf(caller, { items, note: read.note }, null);
    if (service.present(read.roundId, shown, review) === 'not-held') {
      return errorResult(notHeldText(read.roundId));
    }
    const notSaved = await appendVerdicts(
      storeLines(read.roundId, ownerSessionId, judged, () => 'pass'),
    );
    const title = ownerTitle(sessions, ownerSessionId);
    const settledText =
      settledCount === 0
        ? ''
        : settledCount === 1
          ? ' 1 item settled is left out of the form.'
          : ` ${countOf(settledCount, 'item')} settled are left out of the form.`;
    return textResult(
      `Round ${read.roundId} is shown to the user in this session. The ` +
        "user's answers come back to you for review before they reach " +
        `"${title}"'s waiting call.${settledText}${notSaved}`,
    );
  };

  // The look send-back of `call`: the round goes back with each failing look
  // that has send-backs left, and every look's verdict is stored.
  const lookSendBack = async (
    call: SendBackCall,
    failing: readonly JudgedLook[],
  ): Promise<ToolResult> => {
    const { caller, read, judged } = call;
    const { roundId } = read;
    const { ownerSessionId } = call.held;
    const counts = await countedSendBacks(
      ROUND_SEND_BACK_TOOL,
      ownerSessionId,
      failing,
    );
    if ('refusal' in counts) {
      return counts.refusal;
    }
    // The hold may have ended or moved during the read.
    const again = reach(caller.id, roundId);
    if ('refusal' in again) {
      return again.refusal;
    }
    const { counted } = counts;
    if (counted.every(({ used }) => used >= MAX_SEND_BACKS)) {
      return errorResult(
        `Every failing look in round ${roundId} has used its ` +
          `${MAX_SEND_BACKS} send-backs: call ${ROUND_PASS_TOOL} with the ` +
          "fail verdicts, and the user judges the look with the critic's " +
          'checklist.',
      );
    }
    const note = read.note.trim();
    const used = Math.max(
      ...counted.map((each) => Math.min(each.used + 1, MAX_SEND_BACKS)),
    );
    const lookItems: RoundReworkItem[] = counted.map(({ entry, look }) => ({
      kind: look.kind.spec.id,
      index: entry.index,
      title: look.title,
      checklist: entry.checklist,
      references: referencesOf(look, deps.homeDir, call.held.pagePictures),
    }));
    const rework: RoundRework = {
      items: reworkOrder(call.kinds, [...lookItems, ...call.noted]),
      note: note === '' ? null : note,
      send_backs: { used, of: MAX_SEND_BACKS },
    };
    const review = reviewOf(
      caller,
      { items: call.reviewed, note: read.note },
      null,
    );
    if (service.sendBack(roundId, review, rework) === 'not-held') {
      return errorResult(notHeldText(roundId));
    }
    const notSaved = await appendVerdicts(
      storeLines(roundId, ownerSessionId, judged, (entry) =>
        entry.verdict === 'fail' ? 'send_back' : 'pass',
      ),
    );
    const title = ownerTitle(sessions, ownerSessionId);
    return textResult(
      `Round ${roundId} went back to "${title}" unanswered with ` +
        `${countOf(failing.length, 'look')} to fix; the user saw nothing. ` +
        `Send-backs used: ${used} of ${MAX_SEND_BACKS}. Its next form comes ` +
        `back to you for review.${notSaved}`,
    );
  };

  // The form send-back of `call`, whose looks all pass: the round goes back
  // with the reviewer's note and items while the owner has send-backs left
  // for its heading, and the send-back and every look's pass are stored.
  const formSendBack = async (call: SendBackCall): Promise<ToolResult> => {
    const { caller, read, held, judged } = call;
    const { roundId } = read;
    const note = read.note.trim();
    if (note === '') {
      return errorResult(FORM_NOTE_TEXT);
    }
    const { ownerSessionId } = held;
    const { heading } = held.form;
    let count: number;
    try {
      count = await deps.formSendBacks.sendBacksOf(ownerSessionId, heading);
    } catch (error) {
      return errorResult(
        `The form send-backs file could not be read: ${errorText(error)}. ` +
          `Call ${ROUND_SEND_BACK_TOOL} again.`,
      );
    }
    // The hold may have ended or moved during the read.
    const again = reach(caller.id, roundId);
    if ('refusal' in again) {
      return again.refusal;
    }
    if (count >= MAX_SEND_BACKS && !read.brokenRun) {
      return errorResult(
        `Round ${roundId} "${heading}" has used its ${MAX_SEND_BACKS} ` +
          `send-backs: call ${ROUND_PASS_TOOL} with the findings cited, and ` +
          'the user decides. An item that rests on a broken or oversized ' +
          'test of agent docs or agent behaviour (Reviewing a held form, step 1) ' +
          `never passes: call ${ROUND_SEND_BACK_TOOL} again with ` +
          'broken_run: true.',
      );
    }
    const used = count + 1;
    const rework: RoundRework = {
      items: reworkOrder(call.kinds, call.noted),
      note,
      send_backs: { used, of: MAX_SEND_BACKS },
    };
    const review = reviewOf(
      caller,
      { items: call.reviewed, note: read.note },
      null,
    );
    if (service.sendBack(roundId, review, rework) === 'not-held') {
      return errorResult(notHeldText(roundId));
    }
    const title = ownerTitle(sessions, ownerSessionId);
    const sendBackNotSaved = await appendFormSendBack({
      at: deps.clock.now() / 1000,
      round: roundId,
      worker: title,
      worker_row: ownerSessionId,
      heading,
      action: 'send_back',
    });
    const verdictsNotSaved = await appendVerdicts(
      storeLines(roundId, ownerSessionId, judged, () => 'pass'),
    );
    return textResult(
      `Round ${roundId} went back to "${title}" unanswered with your note; ` +
        `the user saw nothing. Send-backs used: ${used} of ` +
        `${MAX_SEND_BACKS}. Its next form comes back to you for ` +
        `review.${sendBackNotSaved}${verdictsNotSaved}`,
    );
  };

  const sendBackRound = async (
    caller: AgentSession,
    args: unknown,
  ): Promise<ToolResult> => {
    const read = readSendBackArgs(args);
    if (read === null) {
      return errorResult(SEND_BACK_ARGS_TEXT);
    }
    const reached = reach(caller.id, read.roundId);
    if ('refusal' in reached) {
      return reached.refusal;
    }
    const kinds = deps.kinds();
    const { held } = reached;
    let noted: RoundReworkItem[];
    try {
      noted = notedItems(kinds, held.form, read.items);
    } catch (error) {
      return roundRefusal(kinds, error);
    }
    const looks = roundLooks(kinds, held.form);
    const checked = checkedLooks(read.looks, looks);
    if (typeof checked === 'string') {
      return errorResult(checked);
    }
    let reviewed: ReviewedItem[];
    try {
      reviewed = researchedEntries(kinds, held.form, read.items, {
        tool: ROUND_SEND_BACK_TOOL,
        listName: 'items',
        missingDetail: SEND_BACK_RESEARCH_TEXT,
      }).map(sentBackItemOf);
    } catch (error) {
      return roundRefusal(kinds, error);
    }
    const judged = judgedLooks(looks.looks, checked);
    const failing = judged.filter(({ entry }) => entry.verdict === 'fail');
    const call: SendBackCall = {
      kinds,
      caller,
      read,
      held,
      judged,
      noted,
      reviewed,
    };
    return failing.length > 0
      ? lookSendBack(call, failing)
      : formSendBack(call);
  };

  const answerRound = (caller: AgentSession, args: unknown): ToolResult => {
    const roundId = readRoundId(args);
    const answers = readAnswers(args);
    if (roundId === null || answers === null) {
      return errorResult(ANSWER_ARGS_TEXT);
    }
    const reached = reach(caller.id, roundId);
    if ('refusal' in reached) {
      return reached.refusal;
    }
    const kinds = deps.kinds();
    const round = reached.held.form;
    const [firstLook] = roundLooks(kinds, round).looks;
    if (firstLook !== undefined) {
      return errorResult(
        `Round ${roundId} holds a look sign-off (question ${firstLook.index} ` +
          `"${firstLook.title}"), which only the user may answer: run the ` +
          `look critic, then call ${ROUND_PASS_TOOL} or ` +
          `${ROUND_SEND_BACK_TOOL} with its verdict in looks.`,
      );
    }
    const [firstUserOnly] = userOnlyItemNames(kinds, round);
    if (firstUserOnly !== undefined) {
      return errorResult(
        `Round ${roundId} holds ${firstUserOnly}, which only the user may ` +
          `answer: call ${ROUND_PASS_TOOL} with your pick as its recommend.`,
      );
    }
    const answerable = sentAnswerableCount(kinds, round);
    if (answerable === 0) {
      return errorResult(
        `The round has nothing to answer: pass it with ${ROUND_PASS_TOOL}.`,
      );
    }
    let entries: Record<string, unknown[]>;
    try {
      entries = answerEntries(kinds, round, answers);
    } catch (error) {
      return roundRefusal(kinds, error);
    }
    if (answers.length < answerable) {
      return errorResult(partialAnswerText(answerable - answers.length));
    }
    let researched: Researched<AnswerRef>[];
    try {
      researched = researchedEntries(kinds, round, answers, {
        tool: ROUND_ANSWER_TOOL,
        listName: 'answers',
        missingDetail: ANSWER_RESEARCH_TEXT,
      });
    } catch (error) {
      return roundRefusal(kinds, error);
    }
    const body = readFormBody(kinds, round, { note: '', ...entries });
    const review = reviewOf(
      caller,
      { items: [], note: '' },
      researched.map((answer) => reviewAnswerOf(kinds, body, answer)),
    );
    if (service.finishHeld(roundId, body, review) === 'not-held') {
      return errorResult(notHeldText(roundId));
    }
    const title = ownerTitle(sessions, reached.held.ownerSessionId);
    return textResult(
      `Round ${roundId} is answered: "${title}"'s call returns your ` +
        'answers, marked answered_by: reviewer.',
    );
  };

  // The release of `held` with the reviewer's `fills` for items the user left
  // blank, refusing the whole call, every refused fill named, on a round
  // holding a look sign-off or a user-only item, or on any refused fill.
  const releaseFilled = (
    caller: AgentSession,
    roundId: string,
    held: HeldAgentAnswers<Round, FormBody>,
    fills: readonly FillRef[],
    title: string,
  ): ToolResult => {
    const kinds = deps.kinds();
    const whole = wholeOf(kinds, held.form, held.body);
    const [firstLook] = roundLooks(kinds, whole.round).looks;
    if (firstLook !== undefined) {
      return errorResult(
        `Round ${roundId} holds a look sign-off (question ${firstLook.index} ` +
          `"${firstLook.title}"), which only the user may answer: call ` +
          `${ROUND_RELEASE_TOOL} without answers, or ${ROUND_RETURN_TOOL}.`,
      );
    }
    const [firstUserOnly] = userOnlyItemNames(kinds, whole.round);
    if (firstUserOnly !== undefined) {
      return errorResult(
        `Round ${roundId} holds ${firstUserOnly}, which only the user may ` +
          `answer: call ${ROUND_RELEASE_TOOL} without answers, or ` +
          `${ROUND_RETURN_TOOL}.`,
      );
    }
    const result = checkedFills(kinds, held, whole, fills);
    if ('refusals' in result) {
      return errorResult(
        `${ROUND_RELEASE_TOOL} released nothing; round ${roundId}'s answers ` +
          `stay held. ${result.refusals.join(' ')}`,
      );
    }
    const body = filledBody(kinds, held, result.checked);
    const review = reviewOf(
      caller,
      { items: [], note: '' },
      result.checked.map((checked) =>
        fillReviewAnswer(held.form, body, checked),
      ),
    );
    if (
      service.releaseAnswersWith(
        roundId,
        body,
        review,
        trailOf(caller, held.answeredAt),
      ) === 'not-held'
    ) {
      return errorResult(noAnswersText(roundId));
    }
    return textResult(
      `Round ${roundId}'s answers went to "${title}"'s waiting call: your ` +
        `answers to ${countOf(fills.length, 'item')}, marked settled_by: ` +
        'reviewer with your cite as their notes, and the rest as the user ' +
        'gave them.',
    );
  };

  const releaseRound = (caller: AgentSession, args: unknown): ToolResult => {
    const roundId = readRoundId(args);
    const fills = readFills(args);
    if (roundId === null || fills === null) {
      return errorResult(RELEASE_ARGS_TEXT);
    }
    const reached = reachAnswers(caller.id, roundId);
    if ('refusal' in reached) {
      return reached.refusal;
    }
    const title = ownerTitle(sessions, reached.answers.ownerSessionId);
    if (fills.length > 0) {
      return releaseFilled(caller, roundId, reached.answers, fills, title);
    }
    if (
      service.releaseAnswers(
        roundId,
        trailOf(caller, reached.answers.answeredAt),
      ) === 'not-held'
    ) {
      return errorResult(noAnswersText(roundId));
    }
    return textResult(
      `Round ${roundId}'s answers went to "${title}"'s waiting call ` +
        'unchanged.',
    );
  };

  const returnRound = (
    callerId: string,
    args: unknown,
    refusedIds: RuleMemory,
  ): ToolResult => {
    const roundId = readRoundId(args);
    const callouts = readCallouts(args);
    if (roundId === null || callouts === null) {
      return errorResult(RETURN_ARGS_TEXT);
    }
    const reached = reachAnswers(callerId, roundId);
    if ('refusal' in reached) {
      return reached.refusal;
    }
    const kinds = deps.kinds();
    const whole = wholeOf(kinds, reached.answers.form, reached.answers.body);
    let trimmed: RoundCallout[];
    try {
      trimmed = trimmedCallouts(kinds, whole.round, callouts);
    } catch (error) {
      return roundRefusal(kinds, error);
    }
    const idRefusal = recordIdError(
      calloutTexts(roundId, trimmed),
      refusedIds,
      RETURN_ID_PLACE,
    );
    if (idRefusal !== null) {
      return roundRefusal(kinds, idRefusal);
    }
    const shown = returnedRound(kinds, whole.round, whole.body, trimmed);
    if (service.returnAnswers(roundId, shown, trimmed) === 'not-held') {
      return errorResult(noAnswersText(roundId));
    }
    const kept = heldBackCount(kinds, whole.round, trimmed.length);
    return textResult(
      `Round ${roundId} is back with the user in this session, showing only ` +
        `the ${countOf(trimmed.length, 'item')} you called out; the other ` +
        `${countOf(kept, 'answer')} ${kept === 1 ? 'is' : 'are'} held back as the user gave ` +
        `${kept === 1 ? 'it' : 'them'}. The whole answer set comes back to you for review.`,
    );
  };

  const call = (
    caller: AgentSession,
    name: string,
    args: unknown,
    refusedIds: RuleMemory,
  ): ToolResult | Promise<ToolResult> => {
    switch (name) {
      case ROUND_PASS_TOOL:
        return passRound(caller, args, refusedIds);
      case ROUND_SEND_BACK_TOOL:
        return sendBackRound(caller, args);
      case ROUND_ANSWER_TOOL:
        return answerRound(caller, args);
      case ROUND_RELEASE_TOOL:
        return releaseRound(caller, args);
      case ROUND_RETURN_TOOL:
        return returnRound(caller.id, args, refusedIds);
      default:
        throw new Error(`no review tool ${name}`);
    }
  };

  return {
    start: (session) => {
      const refusedIds = new Set<string>();
      return {
        call: (name, args) =>
          Promise.resolve().then(() => call(session, name, args, refusedIds)),
        end: () => undefined,
      };
    },
  };
}
