import type { AgentFormPayloadContext } from '../../../contracts/agent-forms';
import type {
  AnswersPayload,
  AnswerStatus,
  MainItemKind,
  RoundError,
  RoundErrorPath,
  RoundRework,
} from '../contract';
import type { RoundReason, RoundResult } from './round';
import { capitalised } from '../../../shared/capitalised';
import { isJsonObject, type JsonObject } from '../../../shared/json';
import { AUTO_ANSWER_GATE_CLAUSE } from '../../chat/contract';

// The round's MCP wording: its tool names, the text of a malformed call, and
// the payload an agent reads for each round result.

export const ROUND_OPEN_TOOL = 'ask_round';
export const ROUND_COLLECT_TOOL = 'collect_last_round';
export const ROUND_PASS_TOOL = 'pass_round';
export const ROUND_ANSWER_TOOL = 'answer_round';
export const ROUND_RELEASE_TOOL = 'release_round';
export const ROUND_RETURN_TOOL = 'return_round';
export const ROUND_SEND_BACK_TOOL = 'send_back_round';

// The most code points of a choice, and of a rationale, an item's review
// hand-off line writes before cutting it.
export const REVIEW_CHOICE_MAX = 80;
export const REVIEW_RATIONALE_MAX = 200;

const NEXT_ON_DRAFT =
  `The user has not submitted yet. Call ${ROUND_COLLECT_TOOL} with this ` +
  'round_id to keep waiting. Do not re-ask these questions.';

const NEXT_ON_OPEN =
  'Carry on with work no answer can change, then end the turn. When the ' +
  'user submits or cancels, the app wakes this session with the round_id; ' +
  `then call ${ROUND_COLLECT_TOOL} with that round_id.`;

const NEXT_ON_AUTO_ANSWERED =
  'This session is headless until a tool result says the session is no ' +
  'longer headless: the app showed no form and answered every item with its ' +
  'recommendation. Build no more forms, and list every pick as a Decided ' +
  `notice in your reply. ${AUTO_ANSWER_GATE_CLAUSE}`;

const NEXT_ON_NO_ROUND =
  'No form is open for this session, and no finished answers are waiting ' +
  'for it. If you sent a form whose answers you never received, send the ' +
  `same form again with ${ROUND_OPEN_TOOL}: the user's saved answers fill ` +
  'in. Do not move the questions into the reply.';

const NEXT_ON_REWORK =
  'Fix each item in rework against its checklist and reference images, ' +
  `render it again, then send the form again with ${ROUND_OPEN_TOOL}. If ` +
  `this came back from ${ROUND_OPEN_TOOL} for a form you had just sent, that ` +
  'form was not opened: send it again too.';

const NEXT_ON_FORM_REWORK =
  "Research and settle what the rework note and each item's note name, by " +
  'the settle test in the auri:forms skill: send each item it settles as a ' +
  `Decided notice. Then send the form again with ${ROUND_OPEN_TOOL}. If this ` +
  `came back from ${ROUND_OPEN_TOOL} for a form you had just sent, that form ` +
  'was not opened: send it again too.';

// Follows NEXT_ON_REWORK on a rework that sends back looks and other items.
const NEXT_ON_MIXED_REWORK =
  'For each item with a note, research and settle what it names by the ' +
  'settle test in the auri:forms skill, then send the form again.';

const SETTLED_NEXT =
  'Each answer marked settled_by "reviewer" is your reviewer\'s settle, its ' +
  'source in notes: for the rest of this session, settle that kind of ' +
  'item yourself the same way and send it as a Decided notice, while it ' +
  'is a small question or the same source settles it. An ' +
  "override on it is the user's comment, which overrides the settle.";

// The noun the count names when no answerable kind has items.
const EMPTY_COUNT_NOUN = 'question';

// The item's noun, capitalised; the kind id itself when no registered kind
// has it.
function itemName(kinds: readonly MainItemKind[], id: string): string {
  const kind = kinds.find((each) => each.spec.id === id);
  return kind === undefined ? id : capitalised(kind.noun);
}

// What comes before an error's problem: the call, the round's field, or the
// item. The heading's message has no prefix.
function errorPrefix(
  kinds: readonly MainItemKind[],
  path: RoundErrorPath,
): string {
  switch (path.at) {
    case 'call':
      return `${ROUND_OPEN_TOOL} `;
    case 'field':
      return path.field === 'heading' ? '' : `${ROUND_OPEN_TOOL}'s `;
    case 'item':
      return `${itemName(kinds, path.kind)} ${path.number}: `;
  }
}

// The tool error text of a malformed round call.
export function roundErrorText(
  kinds: readonly MainItemKind[],
  error: RoundError,
): string {
  const text =
    error.detail === '' ? error.problem : `${error.problem} ${error.detail}`;
  return `${errorPrefix(kinds, error.path)}${text}`;
}

export function countOf(n: number, noun: string): string {
  return `${n} ${noun}${n !== 1 ? 's' : ''}`;
}

// `text` with each line break and the spaces around it folded to one space.
export function oneLine(text: string): string {
  return text.replace(/\s*[\r\n]\s*/g, ' ');
}

// The kind's results' statuses; a kind with no `status` takes no answer.
function statusesOf(
  kind: MainItemKind,
  results: readonly unknown[],
): AnswerStatus[] {
  const { status } = kind;
  return status === undefined ? [] : results.map((result) => status(result));
}

// Counted from the same statuses the answers carry, so the two never
// disagree; the answerable kinds count in registration order.
function summarise(
  kinds: readonly MainItemKind[],
  result: RoundResult,
  stillOpen: boolean,
): string {
  const answerable = kinds
    .filter((kind) => kind.spec.answerable)
    .map((kind) => ({ kind, results: result.results[kind.spec.id] ?? [] }));
  const parts = answerable
    .filter(({ results }) => results.length > 0)
    .map(({ kind, results }) => countOf(results.length, kind.noun));
  const items =
    parts.length > 0 ? parts.join(', ') : countOf(0, EMPTY_COUNT_NOUN);
  const statuses = answerable.flatMap(({ kind, results }) =>
    statusesOf(kind, results),
  );
  const count = (status: AnswerStatus) =>
    statuses.filter((each) => each === status).length;
  const line =
    `${items}: ${count('answered')} answered, ` +
    `${count('not_applicable')} not applicable, ${count('untouched')} untouched.`;
  return stillOpen ? `${line} The form is still open.` : line;
}

// The form a notShown result waits behind, as its texts name it.
function blockingRound(blockingHeading: string | null): string {
  return blockingHeading === null
    ? 'another form'
    : `the form '${blockingHeading}'`;
}

function summaryOf(
  kinds: readonly MainItemKind[],
  result: RoundResult,
): string {
  const { reason } = result;
  switch (reason.kind) {
    case 'stillOpen':
      return summarise(kinds, result, true);
    case 'finished':
    case 'autoAnswered':
    case 'handedBack':
      return summarise(kinds, result, false);
    case 'notShown':
      return (
        `This form, '${reason.heading}', was not shown: ` +
        `${blockingRound(reason.blockingHeading)} is still open in the app.`
      );
    case 'open':
      return `The form '${reason.heading}' is open in the user's popup.`;
    case 'noRound':
      return 'No form is open.';
    case 'rework':
      return 'The reviewer sent this form back unanswered; the user saw none of it.';
  }
}

// The sentence a collect's `next` ends with while `finishedWaiting` more
// finished forms wait: 'forms wait' from 2, 'form waits' at 1; '' at 0.
function moreFinishedOf(finishedWaiting: number): string {
  if (finishedWaiting === 0) {
    return '';
  }
  const waiting =
    finishedWaiting === 1 ? 'finished form waits' : 'finished forms wait';
  return `${finishedWaiting} more ${waiting}: call ${ROUND_COLLECT_TOOL} again.`;
}

function hasSettledAnswer(result: RoundResult): boolean {
  return Object.values(result.results).some((results) =>
    results.some(
      (each) => isJsonObject(each) && Object.hasOwn(each, 'settled_by'),
    ),
  );
}

// The sentence a collect's `next` opens with on a form a `cancelForm` command
// ended: who cancelled it and why; '' otherwise.
function cancelledNextOf(context: AgentFormPayloadContext | null): string {
  const cancelledBy = context?.cancelledBy;
  return cancelledBy === undefined
    ? ''
    : `"${cancelledBy.by}" cancelled this form, not the user: ${cancelledBy.reason}`;
}

function nextOf(
  result: RoundResult,
  context: AgentFormPayloadContext | null,
): string {
  return [
    cancelledNextOf(context),
    reasonNextOf(result.reason),
    hasSettledAnswer(result) ? SETTLED_NEXT : '',
    moreFinishedOf(context?.finishedWaiting ?? 0),
  ]
    .filter((part) => part !== '')
    .join(' ');
}

// The rework's item entries; `rework` is send_back_round's record, typed
// unknown on the reason.
function reworkEntriesOf(rework: unknown): JsonObject[] {
  if (!isJsonObject(rework) || !Array.isArray(rework.items)) {
    return [];
  }
  return rework.items.filter(isJsonObject);
}

function reworkNextOf(rework: unknown): string {
  const entries = reworkEntriesOf(rework);
  const sendsBackALook = entries.some((entry) =>
    Array.isArray(entry.checklist),
  );
  const sendsBackANote = entries.some(
    (entry) => typeof entry.note === 'string',
  );
  if (!sendsBackALook) {
    return NEXT_ON_FORM_REWORK;
  }
  return sendsBackANote
    ? `${NEXT_ON_REWORK} ${NEXT_ON_MIXED_REWORK}`
    : NEXT_ON_REWORK;
}

function reasonNextOf(reason: RoundReason): string {
  switch (reason.kind) {
    case 'finished':
      return '';
    case 'stillOpen':
      return NEXT_ON_DRAFT;
    case 'open':
      return NEXT_ON_OPEN;
    case 'autoAnswered':
      return NEXT_ON_AUTO_ANSWERED;
    case 'handedBack':
      return (
        `These answers are for an earlier form, '${reason.heading}', that ` +
        `you never received. Read them as that form's answers. The form ` +
        `you just sent was not opened: send it again with ${ROUND_OPEN_TOOL}.`
      );
    case 'notShown': {
      const other = blockingRound(reason.blockingHeading);
      return (
        `The user has not finished ${other} in the app, so this form was ` +
        `not opened and has no answers. Send this form again with ` +
        `${ROUND_OPEN_TOOL}, and again after every draft like this one. ` +
        `Once the user finishes ${other}, a send may return that form's ` +
        `answers instead, marked with earlier_heading: act on them, then ` +
        `send this form again. If ${other} is no longer needed, ask the ` +
        `user to cancel it in the app. Do not call ${ROUND_COLLECT_TOOL} for ` +
        `this form: that returns the other form's answers.`
      );
    }
    case 'noRound':
      return NEXT_ON_NO_ROUND;
    case 'rework':
      return reworkNextOf(reason.rework);
  }
}

// The tool result for a round result. Its keys keep this order, since the
// tool text is the payload's JSON: `round_id` only when `context` names the
// saved form; each registered kind's results at its resultKey, [] when the
// round has none of its items, in reverse registration order, so a payload of
// the built-ins alone reads `answers, memory_reviews, findings, notices`;
// `note` only when the user wrote one, `answered_by` only on the reviewing
// session's answers, `earlier_heading` only on an earlier round's answers,
// `rework` only on a round sent back, as send_back_round built it. The one
// place main builds an AnswersPayload.
export function roundPayload(
  kinds: readonly MainItemKind[],
  result: RoundResult,
  context: AgentFormPayloadContext | null,
): AnswersPayload {
  const payload: Record<string, unknown> = { outcome: result.outcome };
  if (context !== null) {
    payload.round_id = context.formId;
  }
  payload.summary = summaryOf(kinds, result);
  payload.next = nextOf(result, context);
  for (const kind of kinds.toReversed()) {
    payload[kind.spec.resultKey] = result.results[kind.spec.id] ?? [];
  }
  if (result.note !== '') {
    payload.note = result.note;
  }
  if (result.answeredBy === 'reviewer') {
    payload.answered_by = 'reviewer';
  }
  if (result.reason.kind === 'handedBack') {
    payload.earlier_heading = result.reason.heading;
  }
  if (result.reason.kind === 'rework') {
    payload.rework = result.reason.rework as RoundRework;
  }
  return payload as AnswersPayload;
}
