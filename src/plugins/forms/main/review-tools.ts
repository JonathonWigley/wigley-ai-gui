import type {
  AgentFormHolds,
  AgentFormReview,
  AgentFormReviewAnswer,
  HeldAgentAnswers,
  HeldAgentForm,
} from '../../../contracts/agent-forms';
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
  type Round,
  type RoundCallout,
  RoundError,
  type RoundErrorPath,
  roundErrorOf,
} from '../contract';
import {
  countOf,
  ROUND_ANSWER_TOOL,
  ROUND_PASS_TOOL,
  ROUND_RELEASE_TOOL,
  ROUND_RETURN_TOOL,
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
  `${ROUND_PASS_TOOL} takes round_id (string), and optional items (list) ` +
  'and note (string).';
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

// pass_round's arguments after `readReviewArgs`.
interface ReviewArgs {
  roundId: string;
  items: ReviewedItem[];
  // '' when the call sent none.
  note: string;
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

// The call's round_id, items and note, or null when one is missing or of the
// wrong type: a host does not always enforce the input schema.
function readReviewArgs(args: unknown): ReviewArgs | null {
  if (!isJsonObject(args) || typeof args.round_id !== 'string') {
    return null;
  }
  const note = Object.hasOwn(args, 'note') ? args.note : '';
  const rawItems = Object.hasOwn(args, 'items') ? args.items : [];
  if (typeof note !== 'string' || !Array.isArray(rawItems)) {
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
  };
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
  read: ReviewArgs,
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

// How many items of the round's answerable kinds there are.
function answerableCount(kinds: readonly MainItemKind[], round: Round): number {
  return kinds
    .filter((kind) => kind.spec.answerable)
    .reduce((count, kind) => count + itemsOf(round, kind).length, 0);
}

// The review tools a presenting session calls on a round held for it:
// `pass_round` shows the round to the user in that session with its changed
// recommendations, and `answer_round` answers every item in the user's place
// and finishes the round, refusing a call that leaves any item open, so no
// reviewer's pick ever shows in the user's form as an answer; and on the user's
// answers held for it: `release_round` sends them to the owner's waiting call
// unchanged, and `return_round` shows the round to the user again with them
// as its draft and a callout on each item the reviewer questions. `service` is
// the agents' service as `createAgentFormService` returns it. `start` is the
// tool session of the contribution that lists `reviewToolDefinitions`; its
// `call` rejects any other tool name.
export function createReviewTools(deps: {
  service: AgentFormHolds<Round, FormBody>;
  sessions: Pick<SessionsMainExports, 'presenterOf' | 'titles' | 'label'>;
  kinds: () => readonly MainItemKind[];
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

  const passRound = (caller: AgentSession, args: unknown): ToolResult => {
    const read = readReviewArgs(args);
    if (read === null) {
      return errorResult(PASS_ARGS_TEXT);
    }
    const reached = reach(caller.id, read.roundId);
    if ('refusal' in reached) {
      return reached.refusal;
    }
    const kinds = deps.kinds();
    let shown: Round;
    try {
      shown = reviewedRound(kinds, reached.held.form, read.items, read.note);
    } catch (error) {
      return roundRefusal(kinds, error);
    }
    const review = reviewOf(caller, read, null);
    if (service.present(read.roundId, shown, review) === 'not-held') {
      return errorResult(notHeldText(read.roundId));
    }
    const title = ownerTitle(sessions, reached.held.ownerSessionId);
    return textResult(
      `Round ${read.roundId} is shown to the user in this session. The ` +
        "user's answers come back to you for review before they reach " +
        `"${title}"'s waiting call.`,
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
  ): ToolResult => {
    switch (name) {
      case ROUND_PASS_TOOL:
        return passRound(caller, args);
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
