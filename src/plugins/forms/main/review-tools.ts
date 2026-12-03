import type {
  AgentFormHolds,
  AgentFormReview,
  AgentFormReviewAnswer,
  HeldAgentAnswers,
  HeldAgentForm,
} from '../../../contracts/agent-forms';
import type { Clock } from '../../../contracts/ambient';
import { errorText } from '../../../shared/error-text';
import { isIndex, isJsonObject, type JsonObject } from '../../../shared/json';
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
  type RoundRework,
} from '../contract';
import { BUILT_IN_KIND_SPECS } from '../item-kinds';
import { lookOf } from './kinds/question/question-format';
import {
  type LookVerdictLine,
  type LookVerdicts,
  MAX_SEND_BACKS,
} from './look-verdicts';
import {
  countOf,
  ROUND_ANSWER_TOOL,
  ROUND_PASS_TOOL,
  ROUND_RELEASE_TOOL,
  ROUND_RETURN_TOOL,
  ROUND_SEND_BACK_TOOL,
  roundErrorText,
} from './mcp-wording';
import { ownerTitle } from './review';
import {
  approvesAnyChoice,
  bodyEntries,
  type ItemRef,
  itemsNamed,
  itemsOf,
  readFormBody,
  type ReviewedItem,
  reviewedRound,
} from './round';

const PASS_ARGS_TEXT =
  `${ROUND_PASS_TOOL} takes round_id (string), and optional items (list), ` +
  'note (string) and looks (list of {index, verdict, regions, checklist}).';
const SEND_BACK_ARGS_TEXT =
  `${ROUND_SEND_BACK_TOOL} takes round_id (string), looks (a list of ` +
  '{index, verdict, regions, checklist}, one per look question) and ' +
  'optional note (string).';
const ANSWER_ARGS_TEXT =
  `${ROUND_ANSWER_TOOL} takes round_id (string) and answers (list of {kind, ` +
  'index, entry}).';
const RELEASE_ARGS_TEXT = `${ROUND_RELEASE_TOOL} takes round_id (string).`;
const RETURN_ARGS_TEXT =
  `${ROUND_RETURN_TOOL} takes round_id (string) and callouts (a list of ` +
  '{kind, index, text}, at least one).';

// The fields of an answer's `entry` a reviewer's answer carries; the user's
// own signals, such as dont_ask, stay out.
const ANSWER_ENTRY_FIELDS = [
  'choice',
  'action',
  'not_applicable',
  'notes',
] as const;

// What the look critic's REGIONS line may open with.
const REGIONS_PREFIX = 'REGIONS:';

// One `looks` entry of a pass_round or send_back_round call.
interface LookEntry {
  index: number;
  verdict: 'pass' | 'fail';
  regions: string;
  // [] on a pass, and on a fail that sent none.
  checklist: string[];
}

// pass_round's arguments after `readReviewArgs`.
interface ReviewArgs {
  roundId: string;
  items: ReviewedItem[];
  // '' when the call sent none.
  note: string;
  // [] when the call sent none.
  looks: LookEntry[];
}

// send_back_round's arguments after `readSendBackArgs`.
interface SendBackArgs {
  roundId: string;
  looks: LookEntry[];
  // '' when the call sent none.
  note: string;
}

// A question of the round with a look field; `index` is 1-based among the
// round's questions.
interface LookQuestion {
  index: number;
  title: string;
  item: unknown;
  kind: MainItemKind;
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
interface AnswerRef extends ItemRef {
  entry: JsonObject;
}

// The entry as a ReviewedItem with only its known fields, or null when a
// field is missing or of the wrong type.
function reviewedItemOf(raw: unknown): ReviewedItem | null {
  if (!isJsonObject(raw)) {
    return null;
  }
  const { kind, index, recommend, rationale } = raw;
  const action = raw.recommend_action;
  const hasRecommend = Object.hasOwn(raw, 'recommend');
  const hasRationale = Object.hasOwn(raw, 'rationale');
  const hasAction = Object.hasOwn(raw, 'recommend_action');
  const isWellFormed =
    typeof kind === 'string' &&
    isIndex(index) &&
    (!hasRecommend || isIndex(recommend)) &&
    (!hasRationale || typeof rationale === 'string') &&
    (!hasAction || typeof action === 'string');
  if (!isWellFormed) {
    return null;
  }
  return {
    kind,
    index,
    ...(hasRecommend ? { recommend: recommend as number } : {}),
    ...(hasRationale ? { rationale: rationale as string } : {}),
    ...(hasAction ? { recommend_action: action as string } : {}),
  };
}

// The entry as a LookEntry with only its known fields, or null when a field
// is missing or of the wrong type.
function lookEntryOf(raw: unknown): LookEntry | null {
  if (!isJsonObject(raw)) {
    return null;
  }
  const { index, verdict, regions } = raw;
  const checklist = Object.hasOwn(raw, 'checklist') ? raw.checklist : [];
  const isChecklist =
    Array.isArray(checklist) &&
    checklist.every((line) => typeof line === 'string');
  const isWellFormed =
    isIndex(index) &&
    (verdict === 'pass' || verdict === 'fail') &&
    typeof regions === 'string' &&
    isChecklist;
  if (!isWellFormed) {
    return null;
  }
  return {
    index,
    verdict,
    regions,
    checklist: verdict === 'pass' ? [] : (checklist as string[]),
  };
}

// The `looks` list, or null when it is not a list of well-formed entries.
function readLooks(raw: unknown): LookEntry[] | null {
  if (!Array.isArray(raw)) {
    return null;
  }
  const looks = raw.map(lookEntryOf);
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

// The call's round_id, looks and note, or null when one is missing or of the
// wrong type.
function readSendBackArgs(args: unknown): SendBackArgs | null {
  if (!isJsonObject(args) || typeof args.round_id !== 'string') {
    return null;
  }
  const note = Object.hasOwn(args, 'note') ? args.note : '';
  const looks = readLooks(args.looks);
  if (typeof note !== 'string' || looks === null) {
    return null;
  }
  return { roundId: args.round_id, looks, note };
}

// The call's answers, or null when they are not a list of entries each with
// a string kind, an index and an object entry.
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
    answers.push({ kind, index, entry });
  }
  return answers;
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
// holds it for the item, as its kind read it; `answerEntries` has already
// checked the answer's kind and index against the round.
function reviewAnswerOf(
  kinds: readonly MainItemKind[],
  body: FormBody,
  answer: AnswerRef,
): AgentFormReviewAnswer {
  const kind = kinds.find((each) => each.spec.id === answer.kind);
  if (kind === undefined) {
    throw new Error(`no item kind ${answer.kind}`);
  }
  return {
    kind: answer.kind,
    index: answer.index,
    entry: bodyEntries(body, kind)[answer.index - 1] as Record<string, unknown>,
  };
}

// The call's review as the saved form records it: the caller's host session
// id as it is now, the items as read, and the note trimmed, null when blank.
function reviewOf(
  caller: AgentSession,
  read: Pick<ReviewArgs, 'items' | 'note'>,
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
    `${ROUND_ANSWER_TOOL} answers every question and finding or none, and ` +
    `${countOf(left, 'item')} ${left === 1 ? 'is' : 'are'} left. To leave ` +
    `items to the user, call ${ROUND_PASS_TOOL} instead and send your pick ` +
    'for each item you are sure of as its recommend, with your reason in its ' +
    "rationale: an answer filled in the user's form is only ever the user's " +
    'own.'
  );
}

// A RoundError as the tool's error: an item's text with its prefix, a call's
// as its problem and detail alone, since `roundErrorText` names ask_round.
function roundRefusal(
  kinds: readonly MainItemKind[],
  error: unknown,
): ToolResult {
  const roundError = roundErrorOf(error);
  if (roundError === null) {
    throw error;
  }
  if (roundError.path.at !== 'call') {
    return errorResult(roundErrorText(kinds, roundError));
  }
  const { problem, detail } = roundError;
  return errorResult(detail === '' ? problem : `${problem} ${detail}`);
}

// The answers' entries under each kind's body key, refusing with a RoundError
// an answer to a kind that takes none, to an item with a choice that
// approves an action, or that answers nothing.
function answerEntries(
  kinds: readonly MainItemKind[],
  round: Round,
  answers: readonly AnswerRef[],
): Record<string, unknown[]> {
  const entries: Record<string, unknown[]> = {};
  for (const { entry, kind, item } of itemsNamed(
    kinds,
    round,
    answers,
    'answers',
  )) {
    const at: RoundErrorPath = {
      at: 'item',
      kind: kind.spec.id,
      number: entry.index,
    };
    if (!kind.spec.answerable) {
      throw new RoundError({ path: at, problem: 'takes no answer.' });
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
    const key = kind.spec.bodyKey;
    entries[key] = [...(entries[key] ?? []), built];
  }
  return entries;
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

// The round's questions of the built-in question kind that carry a look.
function roundLooks(kinds: readonly MainItemKind[], round: Round): RoundLooks {
  const kind = kinds.find(
    (each) => each.spec.id === BUILT_IN_KIND_SPECS.question.id,
  );
  if (kind === undefined) {
    return { questionCount: 0, looks: [] };
  }
  const questions = itemsOf(round, kind);
  const looks: LookQuestion[] = [];
  questions.forEach((item, i) => {
    if (lookOf(kind, item) !== null) {
      looks.push({ index: i + 1, title: (item as Question).title, item, kind });
    }
  });
  return { questionCount: questions.length, looks };
}

// The critic's REGIONS line without a leading `REGIONS:`, trimmed.
function regionsText(regions: string): string {
  const trimmed = regions.trim();
  const rest = trimmed.startsWith(REGIONS_PREFIX)
    ? trimmed.slice(REGIONS_PREFIX.length)
    : trimmed;
  return rest.trim();
}

// The refusal of a `looks` list that does not match the round's look
// questions one to one, or null when it does. Each check runs over the whole
// list before the next one starts.
function looksRefusalText(
  entries: readonly LookEntry[],
  round: RoundLooks,
): string | null {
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
  for (const { index, verdict, checklist } of entries) {
    if (verdict === 'fail' && checklist.length === 0) {
      return `looks entry for question ${index} is a fail with no checklist: list each defect the critic found.`;
    }
  }
  for (const { index, regions } of entries) {
    if (regionsText(regions) === '') {
      return `looks entry for question ${index} has no regions: send the critic's REGIONS line.`;
    }
  }
  for (const { index, title } of round.looks) {
    if (!entries.some((entry) => entry.index === index)) {
      return `looks has no entry for question ${index} "${title}", a look sign-off: send one entry per look question with the critic's verdict.`;
    }
  }
  return null;
}

// Each entry with the look question it names, by index; `looksRefusalText`
// has matched them one to one.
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
  const regions = regionsText(entry.regions).replace(/\s*\n\s*/g, ' ');
  if (entry.verdict === 'pass') {
    return `**Look critic:** pass — ${regions}`;
  }
  const checklist = entry.checklist.map((line) => `\n- ${line}`).join('');
  return `**Look critic:** fail after ${MAX_SEND_BACKS} send-backs — ${regions}${checklist}`;
}

// `round` with each judged look question's rationale followed by its verdict
// line; `round` itself is not changed.
function withVerdictLines(round: Round, judged: readonly JudgedLook[]): Round {
  const [first] = judged;
  if (first === undefined) {
    return round;
  }
  const { kind } = first.look;
  const questions = [...itemsOf(round, kind)];
  for (const { entry } of judged) {
    const question = questions[entry.index - 1] as Question;
    questions[entry.index - 1] = {
      ...question,
      rationale: `${question.rationale}\n\n${verdictLine(entry)}`,
    };
  }
  return { ...round, items: { ...round.items, [kind.spec.id]: questions } };
}

// The paths of the look question's Reference or Mock images, in order.
function referencesOf(look: LookQuestion, homeDir: string): string[] {
  return (look.kind.images?.(look.item, homeDir) ?? [])
    .filter((image) => image.isReference)
    .map((image) => image.path);
}

// How many items of the round's answerable kinds there are.
function answerableCount(kinds: readonly MainItemKind[], round: Round): number {
  return kinds
    .filter((kind) => kind.spec.answerable)
    .reduce((count, kind) => count + itemsOf(round, kind).length, 0);
}

// The review tools a presenting session calls on a round held for it:
// `pass_round` shows the round to the user in that session with its changed
// recommendations, `answer_round` answers every item in the user's place
// and finishes the round, refusing a call that leaves any item open, so no
// reviewer's pick ever shows in the user's form as an answer, and
// `send_back_round` ends the round unanswered with a rework for the owner when
// the look critic failed one of its looks; and on the user's answers held for
// it: `release_round` sends them to the owner's waiting call unchanged, and
// `return_round` shows the round to the user again with them as its draft and
// a callout on each item the reviewer questions. A round holding a look
// question takes the critic's verdicts in `looks`: pass_round refuses a fail
// with send-backs left and shows each verdict under its question's rationale,
// answer_round refuses the round, and both pass_round and send_back_round
// record each verdict in `verdicts`, stamped by `clock`, once the round has
// moved on. `service` is the agents' service as `createAgentFormService`
// returns it; `homeDir` expands a `~` image path in a rework's references.
// `start` is the tool session of the contribution that lists
// `reviewToolDefinitions`; its `call` rejects any other tool name.
export function createReviewTools(deps: {
  service: AgentFormHolds<Round, FormBody>;
  sessions: Pick<SessionsMainExports, 'presenterOf' | 'titles' | 'label'>;
  kinds: () => readonly MainItemKind[];
  verdicts: LookVerdicts;
  homeDir: string;
  clock: Clock;
}): {
  start(session: AgentSession): ToolSession;
} {
  const { service, sessions } = deps;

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

  const passRound = async (
    caller: AgentSession,
    args: unknown,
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
    const looksRefusal = isLookSignOff
      ? looksRefusalText(read.looks, looks)
      : null;
    if (looksRefusal !== null) {
      return errorResult(looksRefusal);
    }
    const judged = judgedLooks(looks.looks, read.looks);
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
    let shown: Round;
    try {
      shown = withVerdictLines(
        reviewedRound(kinds, held.form, read.items, read.note),
        judged,
      );
    } catch (error) {
      return roundRefusal(kinds, error);
    }
    const review = reviewOf(caller, read, null);
    if (service.present(read.roundId, shown, review) === 'not-held') {
      return errorResult(notHeldText(read.roundId));
    }
    const notSaved = await appendVerdicts(
      storeLines(read.roundId, ownerSessionId, judged, () => 'pass'),
    );
    const title = ownerTitle(sessions, ownerSessionId);
    return textResult(
      `Round ${read.roundId} is shown to the user in this session. The ` +
        "user's answers come back to you for review before they reach " +
        `"${title}"'s waiting call.${notSaved}`,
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
    const { roundId } = read;
    const reached = reach(caller.id, roundId);
    if ('refusal' in reached) {
      return reached.refusal;
    }
    const { ownerSessionId } = reached.held;
    const looks = roundLooks(deps.kinds(), reached.held.form);
    if (looks.looks.length === 0) {
      return errorResult(
        `Round ${roundId} holds no look sign-off, so there is nothing to ` +
          `send back: call ${ROUND_PASS_TOOL}, or ${ROUND_ANSWER_TOOL} when ` +
          'you are sure of every item.',
      );
    }
    const looksRefusal = looksRefusalText(read.looks, looks);
    if (looksRefusal !== null) {
      return errorResult(looksRefusal);
    }
    const judged = judgedLooks(looks.looks, read.looks);
    const failing = judged.filter(({ entry }) => entry.verdict === 'fail');
    if (failing.length === 0) {
      return errorResult(
        `${ROUND_SEND_BACK_TOOL} needs at least one fail verdict in looks; ` +
          `for a round whose looks all pass, call ${ROUND_PASS_TOOL}.`,
      );
    }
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
    const rework: RoundRework = {
      items: counted.map(({ entry, look }) => ({
        index: entry.index,
        title: look.title,
        checklist: entry.checklist,
        references: referencesOf(look, deps.homeDir),
      })),
      note: note === '' ? null : note,
      send_backs: { used, of: MAX_SEND_BACKS },
    };
    const review = reviewOf(caller, { items: [], note: read.note }, null);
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
    const answerable = answerableCount(kinds, round);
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
    const body = readFormBody(kinds, round, { note: '', ...entries });
    const review = reviewOf(
      caller,
      { roundId, items: [], note: '' },
      answers.map((answer) => reviewAnswerOf(kinds, body, answer)),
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

  const releaseRound = (callerId: string, args: unknown): ToolResult => {
    const roundId = readRoundId(args);
    if (roundId === null) {
      return errorResult(RELEASE_ARGS_TEXT);
    }
    const reached = reachAnswers(callerId, roundId);
    if ('refusal' in reached) {
      return reached.refusal;
    }
    if (service.releaseAnswers(roundId) === 'not-held') {
      return errorResult(noAnswersText(roundId));
    }
    const title = ownerTitle(sessions, reached.answers.ownerSessionId);
    return textResult(
      `Round ${roundId}'s answers went to "${title}"'s waiting call ` +
        'unchanged.',
    );
  };

  const returnRound = (callerId: string, args: unknown): ToolResult => {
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
    const round = reached.answers.form;
    let trimmed: RoundCallout[];
    try {
      trimmed = trimmedCallouts(kinds, round, callouts);
    } catch (error) {
      return roundRefusal(kinds, error);
    }
    const shown: Round = { ...round, callouts: trimmed };
    if (service.returnAnswers(roundId, shown, trimmed) === 'not-held') {
      return errorResult(noAnswersText(roundId));
    }
    return textResult(
      `Round ${roundId} is back with the user in this session with your ` +
        `${countOf(trimmed.length, 'callout')}; the user's new answers come back to you ` +
        'for review.',
    );
  };

  const call = (
    caller: AgentSession,
    name: string,
    args: unknown,
  ): ToolResult | Promise<ToolResult> => {
    switch (name) {
      case ROUND_PASS_TOOL:
        return passRound(caller, args);
      case ROUND_SEND_BACK_TOOL:
        return sendBackRound(caller, args);
      case ROUND_ANSWER_TOOL:
        return answerRound(caller, args);
      case ROUND_RELEASE_TOOL:
        return releaseRound(caller.id, args);
      case ROUND_RETURN_TOOL:
        return returnRound(caller.id, args);
      default:
        throw new Error(`no review tool ${name}`);
    }
  };

  return {
    start: (session) => ({
      call: (name, args) =>
        Promise.resolve().then(() => call(session, name, args)),
      end: () => undefined,
    }),
  };
}
