import type {
  AgentFormOpenContext,
  AgentFormPayloadContext,
  AgentFormType,
} from '../../../contracts/agent-forms';
import type { Clock } from '../../../contracts/ambient';
import { appNoteBlock } from '../../../shared/app-note';
import { savedPagesFrom } from '../../../shared/agent-forms/form-store';
import { isJsonObject, type JsonObject } from '../../../shared/json';
import { withPageCopies } from '../../../shared/page-block';
import {
  approvalLine,
  type AnswersPayload,
  type FormBody,
  type FormsService,
  type MainItemKind,
  normalizeProbePicks,
  PROBE_PICKS_BODY_KEY,
  type ProbeArm,
  type ProbeKind,
  type Question,
  type Round,
  roundErrorOf,
  type RoundRepeat,
  type SavedProbe,
} from '../contract';
import { questionKind } from './kinds/question/question-format';
import {
  drawProbes,
  drawSettleAuditLine,
  isSettleAuditDue,
  type ProbeSettings,
  SETTLE_AUDIT_LINE,
} from './probes';
import {
  ROUND_COLLECT_TOOL,
  ROUND_OPEN_TOOL,
  roundErrorText,
  roundPayload,
} from './mcp-wording';
import {
  answersResult,
  approvalMessage,
  approvedActionsOf,
  bodyEntries,
  fingerprint,
  finishedBodyOf,
  handedBackResult,
  noRoundResult,
  notShownResult,
  openResult,
  parseRound,
  readFormBody,
  requireKnownLayouts,
  reworkResult,
  savedBodyOf,
  savedReturnedRound,
  sentItemIndex,
  settledRound,
  shownBodyOf,
} from './round';

// A finished round's copy holds each kind's `finishedEntry` of its entries
// (a press belongs to the round it was made in); an open draft's copy keeps
// them whole, since retro reads finished rounds only.
function prefillDraft(
  kinds: readonly MainItemKind[],
  body: FormBody,
  finished: boolean,
): FormBody {
  if (!finished) {
    return body;
  }
  let prefilled = body;
  for (const kind of kinds) {
    const { finishedEntry } = kind;
    if (finishedEntry !== undefined) {
      prefilled = {
        ...prefilled,
        [kind.spec.bodyKey]: bodyEntries(body, kind).map((entry) =>
          finishedEntry(entry),
        ),
      };
    }
  }
  return prefilled;
}

function savedHeading(args: unknown): string | null {
  const heading = (args as { heading?: unknown } | null)?.heading;
  return typeof heading === 'string' && heading.trim() !== '' ? heading : null;
}

// Forms' review round over the registered kinds as an agent form type, the
// round logic's results worded by the MCP wording: `ROUND_OPEN_TOOL` opens one
// and `ROUND_COLLECT_TOOL` collects it, each payload that names a saved form
// carrying its `round_id`. Each member reads `kinds()` when called.
export function createRoundType(
  kinds: () => readonly MainItemKind[],
): AgentFormType<Round, FormBody, AnswersPayload> {
  return {
    openTool: ROUND_OPEN_TOOL,
    collectTool: ROUND_COLLECT_TOOL,
    noun: 'form',
    plugin: 'forms',
    takesRoundIds: true,
    argsErrorText: (error) => {
      const roundError = roundErrorOf(error);
      return roundError === null ? null : roundErrorText(kinds(), roundError);
    },
    parse: (args) => parseRound(kinds(), args),
    fingerprint: (round) => fingerprint(kinds(), round),
    heading: (round) => round.heading,
    savedHeading,
    readBody: (round, raw) => readFormBody(kinds(), round, raw),
    savedBody: (round, body) => savedBodyOf(kinds(), round, body),
    shownBody: (round, saved) => shownBodyOf(kinds(), round, saved),
    finishedBody: (round, saved) => finishedBodyOf(kinds(), round, saved),
    settledForm: (round, items) =>
      settledRound(kinds(), round, items, { isLive: false }),
    returnedForm: (round, saved, callouts) =>
      savedReturnedRound(kinds(), round, saved, callouts),
    prefill: (_round, saved, finished) =>
      prefillDraft(kinds(), saved, finished),
    payload: (round, outcome, body, messagePosted, answeredBy, context) =>
      roundPayload(
        kinds(),
        outcome === 'open'
          ? openResult(kinds(), round)
          : answersResult(
              kinds(),
              round,
              outcome,
              body,
              messagePosted,
              answeredBy,
            ),
        context,
      ),
    handedBackPayload: (
      round,
      outcome,
      body,
      messagePosted,
      answeredBy,
      context,
    ) =>
      roundPayload(
        kinds(),
        handedBackResult(
          kinds(),
          round,
          outcome,
          body,
          messagePosted,
          answeredBy,
        ),
        context,
      ),
    reworkPayload: (_round, rework, context) =>
      roundPayload(kinds(), reworkResult(kinds(), rework), context),
    noFormPayload: () => roundPayload(kinds(), noRoundResult(kinds()), null),
    notShownPayload: (round, blockingHeading) =>
      roundPayload(
        kinds(),
        notShownResult(kinds(), round, blockingHeading),
        null,
      ),
    submitMessage: (round, body) => approvalMessage(kinds(), round, body),
    submitApprovals: (round, body) =>
      approvedActionsOf(kinds(), round, body).map((action) => ({
        action,
        text: approvalLine(action),
      })),
  };
}

// A round the app answered with `body` and never showed.
export function autoAnsweredPayload(
  kinds: readonly MainItemKind[],
  round: Round,
  body: FormBody,
  context: AgentFormPayloadContext,
): AnswersPayload {
  return roundPayload(
    kinds,
    answersResult(kinds, round, 'auto_answered', body, false, 'user'),
    context,
  );
}

export interface ProbeTypeDeps {
  // The forms settings, read at each form's draw.
  settings(): ProbeSettings;
  // Uniform in [0, 1).
  random(): number;
  clock: Clock;
  // Takes the app's id for the session.
  isHeadless(sessionId: string): boolean;
  // The saved round file with this `id`, as plain JSON; null when none is.
  savedById(id: string): Readonly<Record<string, unknown>> | null;
}

const PROBE_KINDS: readonly ProbeKind[] = ['blind', 'format', 'settle_audit'];
const PROBE_ARMS: readonly ProbeArm[] = [
  'blind',
  'reasons_recommended',
  'reasons_all',
];

function questionsOf(round: Round): readonly Question[] {
  return (round.items.question ?? []) as readonly Question[];
}

function isNumberOrNull(value: unknown): value is number | null {
  return (
    value === null || (typeof value === 'number' && Number.isFinite(value))
  );
}

// `raw` as a probe of one of `questionCount` questions, or null when any field
// is missing or of the wrong shape.
function savedProbeOf(raw: unknown, questionCount: number): SavedProbe | null {
  if (!isJsonObject(raw)) {
    return null;
  }
  const { index, probe, arm, propensity } = raw;
  const { first_pick: firstPick, revealed_at: revealedAt } = raw;
  const isWellFormed =
    typeof index === 'number' &&
    Number.isInteger(index) &&
    index >= 0 &&
    index < questionCount &&
    PROBE_KINDS.includes(probe as ProbeKind) &&
    PROBE_ARMS.includes(arm as ProbeArm) &&
    typeof propensity === 'number' &&
    Number.isFinite(propensity) &&
    isNumberOrNull(firstPick) &&
    isNumberOrNull(revealedAt);
  if (!isWellFormed) {
    return null;
  }
  return {
    index,
    probe: probe as ProbeKind,
    arm: arm as ProbeArm,
    propensity,
    first_pick: firstPick,
    revealed_at: revealedAt,
  };
}

// The round as shown: with the well-formed probes of `fields.probes` attached,
// or `round` itself when it holds none.
function shownRound(
  round: Round,
  fields: Readonly<Record<string, unknown>>,
): Round {
  const raw = fields.probes;
  if (!Array.isArray(raw)) {
    return round;
  }
  const questionCount = questionsOf(round).length;
  const probes = raw
    .map((entry) => savedProbeOf(entry, questionCount))
    .filter((probe) => probe !== null);
  return probes.length === 0 ? round : { ...round, probes };
}

// Whether the draft holds a choice for each of the round's questions.
function answeredQuestions(round: Round, draft: FormBody | null): boolean[] {
  const answers = draft?.answers ?? [];
  return questionsOf(round).map((_, i) =>
    answers.some((entry) => entry.index === i + 1 && entry.choice > 0),
  );
}

// Whether the file a re-send copies was submitted: the newest by `updated` of
// the files `owns` picks with `formFingerprint`, auto-answered ones aside.
function isResentSubmitted(
  saved: readonly Readonly<Record<string, unknown>>[],
  owns: AgentFormOpenContext<FormBody>['owns'],
  formFingerprint: string,
): boolean {
  let newest: Readonly<Record<string, unknown>> | null = null;
  let newestUpdated = 0;
  for (const file of saved) {
    const updated = typeof file.updated === 'number' ? file.updated : 0;
    const isCopied =
      file.fingerprint === formFingerprint &&
      file.auto_answered !== true &&
      owns(file);
    if (isCopied && (newest === null || updated > newestUpdated)) {
      newest = file;
      newestUpdated = updated;
    }
  }
  return newest?.outcome === 'submitted';
}

// A new round file's probe fields: a re-send's draw kept from its `resent`
// copy with only `settle_audit_due` read again, its repeat card dropped once
// the copied file was submitted; else a fresh draw. Nothing reads
// `settle_audit_due` yet: it is written for a future reader of the saved file.
function openProbeFields(
  round: Round,
  formFingerprint: string,
  context: AgentFormOpenContext<FormBody>,
  deps: ProbeTypeDeps,
): Readonly<Record<string, unknown>> {
  const { saved, resent } = context;
  const owns: typeof context.owns = (file) => context.owns(file);
  const now = deps.clock.now();
  if (resent !== null && Array.isArray(resent.probes)) {
    const keepsRepeat =
      Array.isArray(resent.repeat_probes) &&
      !isResentSubmitted(saved, owns, formFingerprint);
    return {
      probes: resent.probes,
      repeat_probes: keepsRepeat ? resent.repeat_probes : [],
      settle_audit_due: isSettleAuditDue(owns, saved, now),
    };
  }
  const draw = drawProbes({
    settings: deps.settings(),
    random: () => deps.random(),
    now,
    questions: questionsOf(round),
    answered: answeredQuestions(round, context.draft),
    owns,
    headless: deps.isHeadless(context.sessionId),
    saved,
  });
  return {
    probes: draw.probes,
    repeat_probes: draw.repeat === null ? [] : [draw.repeat],
    settle_audit_due: draw.settleAuditDue,
  };
}

// `fields` with each blind first pick `body` records copied into its probe
// whose `first_pick` is still null, stamped `revealed_at` `nowSeconds`; a set
// first pick never changes. A pick names a shown question and a saved probe
// a sent one.
function fieldsWithFirstPicks(
  round: Round,
  body: FormBody,
  fields: Readonly<Record<string, unknown>>,
  nowSeconds: number,
): Readonly<Record<string, unknown>> {
  const probes = fields.probes;
  const picks = normalizeProbePicks(round, body[PROBE_PICKS_BODY_KEY]);
  if (!Array.isArray(probes) || picks.length === 0) {
    return fields;
  }
  let isChanged = false;
  const picked = probes.map((probe: unknown) => {
    if (!isJsonObject(probe) || probe.first_pick !== null) {
      return probe;
    }
    const pick = picks.find(
      (entry) =>
        sentItemIndex(round, questionKind.spec.id, entry.index + 1) - 1 ===
        probe.index,
    );
    if (pick === undefined) {
      return probe;
    }
    isChanged = true;
    return { ...probe, first_pick: pick.first_pick, revealed_at: nowSeconds };
  });
  return isChanged ? { ...fields, probes: picked } : fields;
}

// The source round, index and order of `fields.repeat_probes[0]`, or null
// when it is missing or malformed.
function repeatEntryOf(
  fields: Readonly<Record<string, unknown>>,
): Omit<RoundRepeat, 'index'> | null {
  const raw = fields.repeat_probes;
  const entry: unknown = Array.isArray(raw) ? raw[0] : undefined;
  if (!isJsonObject(entry)) {
    return null;
  }
  const { source_round: sourceRound, source_index: sourceIndex } = entry;
  const { order } = entry;
  const isWellFormed =
    typeof sourceRound === 'string' &&
    typeof sourceIndex === 'number' &&
    Number.isInteger(sourceIndex) &&
    sourceIndex >= 0 &&
    Array.isArray(order) &&
    order.every((choice) => Number.isInteger(choice));
  if (!isWellFormed) {
    return null;
  }
  return {
    source_round: sourceRound,
    source_index: sourceIndex,
    order: order as number[],
  };
}

// The question `entry` repeats, parsed as its saved round sent it, naming that
// round's own copies of its pages, so the user meets what they saw; null when
// that round or question is gone or no longer parses.
function sourceQuestionOf(
  entry: Omit<RoundRepeat, 'index'>,
  savedById: ProbeTypeDeps['savedById'],
): Question | null {
  const saved = savedById(entry.source_round);
  const args: JsonObject =
    saved !== null && isJsonObject(saved.args)
      ? withPageCopies(saved.args, savedPagesFrom(saved.pages))
      : {};
  const questions = Array.isArray(args.questions) ? args.questions : [];
  if (entry.source_index >= questions.length) {
    return null;
  }
  try {
    return questionKind.parse(questions[entry.source_index], {
      at: 'item',
      kind: questionKind.spec.id,
      number: entry.source_index + 1,
    });
  } catch (error) {
    if (roundErrorOf(error) === null) {
      throw error;
    }
    return null;
  }
}

// Whether `order` names each of choices 1..`count` once.
function isOrderOf(order: readonly number[], count: number): boolean {
  const sorted = order.toSorted((a, b) => a - b);
  return (
    sorted.length === count && sorted.every((choice, i) => choice === i + 1)
  );
}

// `source` asked again: its title, summary and context, its choices in
// `order`, and no recommendation, rationale, approvals or layout.
function repeatQuestionOf(
  source: Question,
  order: readonly number[],
): Question {
  return {
    title: source.title,
    summary: source.summary,
    context: source.context,
    choices: order.map((choice) => source.choices[choice - 1]),
    recommend: 0,
    rationale: '',
    approves: [],
    layout: null,
  };
}

// `round` with the question `fields.repeat_probes` repeats appended after its
// questions and placed by `repeat`; `round` itself when it names none, or its
// source is gone, no longer parses or does not fit its order.
function withRepeatQuestion(
  round: Round,
  fields: Readonly<Record<string, unknown>>,
  savedById: ProbeTypeDeps['savedById'],
): Round {
  const entry = repeatEntryOf(fields);
  const source = entry === null ? null : sourceQuestionOf(entry, savedById);
  if (entry === null || source === null) {
    return round;
  }
  if (!isOrderOf(entry.order, source.choices.length)) {
    return round;
  }
  const questions = questionsOf(round);
  return {
    ...round,
    items: {
      ...round.items,
      question: [...questions, repeatQuestionOf(source, entry.order)],
    },
    repeat: { index: questions.length, ...entry },
  };
}

// `fields` with `repeat_probes[0].pick` set from the body's answer to the
// round's repeat question: the source choice its pick shows, through the
// repeat's order, or null for no pick or a not-applicable answer. `fields`
// itself when the round shows no repeat or the pick is unchanged.
function fieldsWithRepeatPick(
  round: Round,
  body: FormBody,
  fields: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> {
  const { repeat } = round;
  const raw = fields.repeat_probes;
  const entry: unknown = Array.isArray(raw) ? raw[0] : undefined;
  if (repeat === undefined || !Array.isArray(raw) || !isJsonObject(entry)) {
    return fields;
  }
  const answer = body.answers.find((each) => each.index === repeat.index + 1);
  const isPicked =
    answer !== undefined && answer.choice >= 1 && !answer.not_applicable;
  const pick = isPicked ? (repeat.order[answer.choice - 1] ?? null) : null;
  if (entry.pick === pick) {
    return fields;
  }
  return {
    ...fields,
    repeat_probes: [{ ...entry, pick }, ...raw.slice(1)],
  };
}

// `saved` without its answer to the round's repeat question, so a repeat
// answer never pre-fills another form.
function withoutRepeatAnswer(round: Round, saved: FormBody): FormBody {
  const { repeat } = round;
  if (repeat === undefined) {
    return saved;
  }
  return {
    ...saved,
    answers: saved.answers.filter((entry) => entry.index <= repeat.index),
  };
}

// `type` drawing probes on every round it opens: each new round's file starts
// with `probes`, `repeat_probes` and `settle_audit_due` (openProbeFields), the
// round shows with its probes and its repeat question after the sent ones,
// each save lifts the page's blind first picks into `probes` and the repeat's
// pick into `repeat_probes`, and a pre-fill never carries a repeat answer. A
// submit's message adds the settle-audit line after the approval lines when
// drawSettleAuditLine draws it over the session's own files, never in a
// headless session, and the file gains `settle_audit_posted` once the agent
// queued that message. For the agents' service only, so preview and sample
// rounds never draw (withFixedProbes).
export function withProbes(
  type: AgentFormType<Round, FormBody, AnswersPayload>,
  deps: ProbeTypeDeps,
): AgentFormType<Round, FormBody, AnswersPayload> {
  // The submitted bodies whose message drew the settle-audit line.
  const drewLine = new WeakSet<FormBody>();
  return {
    ...type,
    prefill: (round, saved, finished) =>
      type.prefill(round, withoutRepeatAnswer(round, saved), finished),
    submitMessage: (round, body, context) => {
      const approvals = type.submitMessage?.(round, body, context) ?? null;
      const drawsLine = drawSettleAuditLine({
        settings: deps.settings(),
        random: () => deps.random(),
        now: deps.clock.now(),
        owns: (file) => context.owns(file),
        headless: deps.isHeadless(context.sessionId),
        saved: context.saved,
      });
      const lines = approvals === null ? [] : [approvals];
      if (drawsLine) {
        drewLine.add(body);
        lines.push(appNoteBlock('forms', SETTLE_AUDIT_LINE));
      }
      return lines.length === 0 ? null : lines.join('\n');
    },
    submitMessageSent: (_round, body, queued, nowSeconds) =>
      queued && drewLine.has(body) ? { settle_audit_posted: nowSeconds } : null,
    openFields: (round, context) =>
      openProbeFields(round, type.fingerprint(round), context, deps),
    shownForm: (round, fields) =>
      withRepeatQuestion(shownRound(round, fields), fields, deps.savedById),
    fieldsAfterSave: (round, body, fields, nowSeconds) =>
      fieldsWithRepeatPick(
        round,
        body,
        fieldsWithFirstPicks(round, body, fields, nowSeconds),
      ),
  };
}

// `type` showing every round it opens with the probes `probesFor(round)`
// fixes, drawing none, and lifting the page's blind first picks into them on
// each save as withProbes does; it shows no repeat question and posts no
// settle-audit line. For the preview's service, whose sample shows every
// probe card.
export function withFixedProbes(
  type: AgentFormType<Round, FormBody, AnswersPayload>,
  probesFor: (round: Round) => readonly SavedProbe[],
): AgentFormType<Round, FormBody, AnswersPayload> {
  return {
    ...type,
    openFields: (round) => ({ probes: probesFor(round) }),
    shownForm: shownRound,
    fieldsAfterSave: fieldsWithFirstPicks,
  };
}

// Rejects, before the service sees the call, an open whose round names a
// layout `layoutNames()` lacks.
export function withKnownLayouts(
  service: FormsService,
  kinds: () => readonly MainItemKind[],
  layoutNames: () => readonly string[],
): FormsService {
  return {
    startSession: (owner) => {
      const session = service.startSession(owner);
      return {
        open: (args, toolUseId, signal) => {
          try {
            const known = kinds();
            requireKnownLayouts(known, parseRound(known, args), layoutNames());
          } catch (error) {
            return Promise.reject(error);
          }
          return session.open(args, toolUseId, signal);
        },
        collect: (roundId, signal) => session.collect(roundId, signal),
        end: () => session.end(),
      };
    },
    detach: () => service.detach(),
  };
}
