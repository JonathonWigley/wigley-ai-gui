import type {
  AgentFormOpenContext,
  AgentFormType,
} from '../../../contracts/agent-forms';
import type { Clock } from '../../../contracts/ambient';
import { isJsonObject } from '../../../shared/json';
import {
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
  type SavedProbe,
} from '../contract';
import { drawProbes, isSettleAuditDue, type ProbeSettings } from './probes';
import {
  ROUND_COLLECT_TOOL,
  ROUND_OPEN_TOOL,
  roundErrorText,
  roundPayload,
} from './mcp-wording';
import {
  answersResult,
  approvalMessage,
  bodyEntries,
  fingerprint,
  handedBackResult,
  noRoundResult,
  notShownResult,
  parseRound,
  readFormBody,
  requireKnownLayouts,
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
// and `ROUND_COLLECT_TOOL` collects it. Each member reads `kinds()` when
// called.
export function createRoundType(
  kinds: () => readonly MainItemKind[],
): AgentFormType<Round, FormBody, AnswersPayload> {
  return {
    openTool: ROUND_OPEN_TOOL,
    collectTool: ROUND_COLLECT_TOOL,
    noun: 'form',
    argsErrorText: (error) => {
      const roundError = roundErrorOf(error);
      return roundError === null ? null : roundErrorText(kinds(), roundError);
    },
    parse: (args) => parseRound(kinds(), args),
    fingerprint: (round) => fingerprint(kinds(), round),
    heading: (round) => round.heading,
    savedHeading,
    readBody: (round, raw) => readFormBody(kinds(), round, raw),
    prefill: (_round, saved, finished) =>
      prefillDraft(kinds(), saved, finished),
    payload: (round, outcome, body, messagePosted) =>
      roundPayload(
        kinds(),
        answersResult(kinds(), round, outcome, body, messagePosted),
      ),
    handedBackPayload: (round, outcome, body, messagePosted) =>
      roundPayload(
        kinds(),
        handedBackResult(kinds(), round, outcome, body, messagePosted),
      ),
    noFormPayload: () => roundPayload(kinds(), noRoundResult(kinds())),
    notShownPayload: (round, blockingHeading) =>
      roundPayload(kinds(), notShownResult(kinds(), round, blockingHeading)),
    submitMessage: (round, body) => approvalMessage(kinds(), round, body),
  };
}

// A round the app answered with `body` and never showed.
export function autoAnsweredPayload(
  kinds: readonly MainItemKind[],
  round: Round,
  body: FormBody,
): AnswersPayload {
  return roundPayload(
    kinds,
    answersResult(kinds, round, 'auto_answered', body, false),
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
  return value === null || (typeof value === 'number' && Number.isFinite(value));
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

// A new round file's probe fields: a re-send's draw kept from its `resent`
// copy with only `settle_audit_due` read again, else a fresh draw.
function openProbeFields(
  round: Round,
  context: AgentFormOpenContext<FormBody>,
  deps: ProbeTypeDeps,
): Readonly<Record<string, unknown>> {
  const { owner, saved, resent } = context;
  const now = deps.clock.now();
  if (resent !== null && Array.isArray(resent.probes)) {
    return {
      probes: resent.probes,
      repeat_probes: Array.isArray(resent.repeat_probes)
        ? resent.repeat_probes
        : [],
      settle_audit_due: isSettleAuditDue(owner.sessionId, saved, now),
    };
  }
  const draw = drawProbes({
    settings: deps.settings(),
    random: () => deps.random(),
    now,
    questions: questionsOf(round),
    answered: answeredQuestions(round, context.draft),
    sessionId: owner.sessionId,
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
// first pick never changes.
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
    const pick = picks.find((entry) => entry.index === probe.index);
    if (pick === undefined) {
      return probe;
    }
    isChanged = true;
    return { ...probe, first_pick: pick.first_pick, revealed_at: nowSeconds };
  });
  return isChanged ? { ...fields, probes: picked } : fields;
}

// `type` drawing probes on every round it opens: each new round's file starts
// with `probes`, `repeat_probes` and `settle_audit_due` (drawProbes), the
// round shows with its probes, and each save lifts the page's blind first
// picks into `probes`. For the agents' service only, so preview and sample
// rounds never draw (withFixedProbes).
export function withProbes(
  type: AgentFormType<Round, FormBody, AnswersPayload>,
  deps: ProbeTypeDeps,
): AgentFormType<Round, FormBody, AnswersPayload> {
  return {
    ...type,
    openFields: (round, context) => openProbeFields(round, context, deps),
    shownForm: shownRound,
    fieldsAfterSave: fieldsWithFirstPicks,
  };
}

// `type` showing every round it opens with the probes `probesFor(round)`
// fixes, drawing none, and lifting the page's blind first picks into them on
// each save as withProbes does. For the preview's service, whose sample shows
// every probe card.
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
        collect: (wait, signal) => session.collect(wait, signal),
        end: () => session.end(),
      };
    },
    detach: () => service.detach(),
  };
}
