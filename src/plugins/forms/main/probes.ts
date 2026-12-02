import { createHash } from 'node:crypto';
import { isJsonObject, type JsonObject } from '../../../shared/json';
import type {
  ProbeAssignment,
  Question,
  QuestionKind,
  RepeatProbe,
  SavedProbe,
} from '../contract';

// The forms settings the probe draw reads, as `forms.<key>` in settings.json.
export interface ProbeSettings {
  probeBlindEnabled: boolean;
  probeBlindRate: number;
  probeBlindMaxPerDay: number;
  probeFormatEnabled: boolean;
  probeFormatRate: number;
  probeSettleAuditEnabled: boolean;
  probeSettleAuditRate: number;
  probeSettleAuditMaxPerDay: number;
  probeRepeatEnabled: boolean;
  probeRepeatShare: number;
  probeRepeatMaxPerDay: number;
}

// One form's probes: the probed questions only, in question order, each not
// yet picked; the past blind question asked again, or null; and whether the
// session owes a settle audit.
export interface ProbeDraw {
  probes: SavedProbe[];
  repeat: RepeatProbe | null;
  settleAuditDue: boolean;
}

const BLIND_KINDS: readonly QuestionKind[] = [
  'design',
  'architecture',
  'scope',
  'triage',
];

const FORMAT_KINDS: readonly QuestionKind[] = ['scope', 'triage'];

// Items carrying the user's text that make a session engaged.
const ENGAGED_TEXT_ITEMS = 2;

const DAY_MS = 24 * 60 * 60 * 1000;
const REPEAT_MIN_AGE_MS = 14 * DAY_MS;
const REPEAT_MAX_AGE_MS = 42 * DAY_MS;

// The times a repeat's shuffle is drawn again while it comes out unshuffled.
const MAX_SHUFFLE_REDRAWS = 3;

// The leading hex characters of the repeat hash, read as a fraction of 2^32.
const REPEAT_HASH_HEX_CHARS = 8;
const REPEAT_HASH_RANGE = 0x100000000;

// A saved form file's fields the draw reads, each read leniently: the files
// are raw JSON from any version.
interface SavedRound {
  id: string | null;
  sessionId: string | null;
  fingerprint: string | null;
  // Epoch seconds; 0 when absent.
  created: number;
  isUserSubmitted: boolean;
  questions: readonly unknown[];
  body: JsonObject;
  probes: readonly unknown[] | null;
  repeatProbes: readonly unknown[];
  // Epoch seconds, or null when the file carries no marker.
  settleAuditPosted: number | null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function savedRoundOf(raw: Readonly<Record<string, unknown>>): SavedRound {
  const args = isJsonObject(raw.args) ? raw.args : {};
  const posted = raw.settle_audit_posted;
  return {
    id: stringOrNull(raw.id),
    sessionId: stringOrNull(raw.session_id),
    fingerprint: stringOrNull(raw.fingerprint),
    created: typeof raw.created === 'number' ? raw.created : 0,
    isUserSubmitted: raw.outcome === 'submitted' && raw.auto_answered !== true,
    questions: Array.isArray(args.questions) ? args.questions : [],
    body: isJsonObject(raw.body) ? raw.body : {},
    probes: Array.isArray(raw.probes) ? raw.probes : null,
    repeatProbes: Array.isArray(raw.repeat_probes) ? raw.repeat_probes : [],
    settleAuditPosted: typeof posted === 'number' ? posted : null,
  };
}

function isBlank(value: unknown): boolean {
  return typeof value !== 'string' || value.trim() === '';
}

// Whether two epoch-millisecond times fall on the same local calendar day.
export function sameLocalDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

// The `list` entries of a body whose `field` holds the user's text.
function textEntryCount(list: unknown, field: string): number {
  if (!Array.isArray(list)) {
    return 0;
  }
  return list.filter((entry) => isJsonObject(entry) && !isBlank(entry[field]))
    .length;
}

// The answer notes of one file, past the questions it sent excluded: the
// repeat card's answer sits there.
function answerNoteCount(round: SavedRound): number {
  const answers = round.body.answers;
  if (!Array.isArray(answers)) {
    return 0;
  }
  const sentCount = round.questions.length;
  return answers.filter((entry) => {
    if (!isJsonObject(entry)) {
      return false;
    }
    const { index } = entry;
    const answersSentQuestion =
      typeof index === 'number' &&
      Number.isInteger(index) &&
      index >= 1 &&
      index <= sentCount;
    return answersSentQuestion && !isBlank(entry.notes);
  }).length;
}

function userTextCount(round: SavedRound): number {
  const noteCount = isBlank(round.body.note) ? 0 : 1;
  return (
    noteCount +
    answerNoteCount(round) +
    textEntryCount(round.body.finding_answers, 'notes') +
    textEntryCount(round.body.notice_comments, 'comment')
  );
}

function isEngagedOver(
  sessionId: string | null,
  rounds: readonly SavedRound[],
): boolean {
  if (sessionId === null) {
    return false;
  }
  let count = 0;
  for (const round of rounds) {
    if (round.sessionId === sessionId && round.isUserSubmitted) {
      count += userTextCount(round);
      if (count >= ENGAGED_TEXT_ITEMS) {
        return true;
      }
    }
  }
  return false;
}

// Whether the host session `sessionId` is engaged: its submitted saved forms,
// auto-answered ones aside, hold at least two items carrying the user's text
// (answer notes, finding notes, notice comments, a form note once per form).
// A null session is never engaged. Never throws on a malformed file.
export function isEngaged(
  sessionId: string | null,
  saved: readonly Readonly<Record<string, unknown>>[],
): boolean {
  return isEngagedOver(sessionId, saved.map(savedRoundOf));
}

function newestCreated(rounds: readonly SavedRound[]): SavedRound | null {
  let newest: SavedRound | null = null;
  for (const round of rounds) {
    if (newest === null || round.created > newest.created) {
      newest = round;
    }
  }
  return newest;
}

function holdsSettleAudit(round: SavedRound): boolean {
  return round.questions.some(
    (question) => isJsonObject(question) && question.settle_audit !== undefined,
  );
}

function isSettleAuditDueOver(
  sessionId: string | null,
  rounds: readonly SavedRound[],
  now: number,
): boolean {
  if (sessionId === null) {
    return false;
  }
  const own = rounds.filter((round) => round.sessionId === sessionId);
  const marker = newestCreated(
    own.filter((round) => round.settleAuditPosted !== null),
  );
  if (marker === null || marker.settleAuditPosted === null) {
    return false;
  }
  const audit = newestCreated(
    own.filter((round) => round.isUserSubmitted && holdsSettleAudit(round)),
  );
  const isAfterLastAudit = audit === null || marker.created > audit.created;
  const isMarkerDay = sameLocalDay(marker.settleAuditPosted * 1000, now);
  return isAfterLastAudit && isMarkerDay;
}

// Whether the host session `sessionId` owes a settle audit at `now` (epoch
// ms): its newest file carrying the posted marker is newer than its newest
// submitted file holding a settle-audit question, and was posted today.
export function isSettleAuditDue(
  sessionId: string | null,
  saved: readonly Readonly<Record<string, unknown>>[],
  now: number,
): boolean {
  return isSettleAuditDueOver(sessionId, saved.map(savedRoundOf), now);
}

// The line a submit that draws a settle audit posts into the running turn
// (drawSettleAuditLine), after any approval lines.
export const SETTLE_AUDIT_LINE =
  'Settle audit due: ask your next Decided notice as a question with settle_audit set (auri:forms § Settle audit).';

// The settle-audit lines posted on `now`'s local day across every session:
// the files whose marker's own time falls on that day.
function settleAuditLinesOn(
  rounds: readonly SavedRound[],
  now: number,
): number {
  return rounds.filter(
    (round) =>
      round.settleAuditPosted !== null &&
      sameLocalDay(round.settleAuditPosted * 1000, now),
  ).length;
}

// Whether a submit holding `decidedNotices` Decided notices posts the
// settle-audit line: never with the probe off, in a headless session, in a
// session not engaged (isEngaged), one already owing an audit
// (isSettleAuditDue), or once today's lines across every session reach
// `probeSettleAuditMaxPerDay`; otherwise `random` is drawn once per Decided
// notice, in order, until one falls under `probeSettleAuditRate`. `sessionId`
// is the host's id, `now` epoch ms and `saved` every saved form file but the
// one being submitted, as plain JSON.
export function drawSettleAuditLine(input: {
  settings: ProbeSettings;
  random: () => number;
  now: number;
  decidedNotices: number;
  sessionId: string | null;
  headless: boolean;
  saved: readonly Readonly<Record<string, unknown>>[];
}): boolean {
  const { random, now, sessionId } = input;
  const settings = boundedSettings(input.settings);
  const rounds = input.saved.map(savedRoundOf);
  const isUnderDailyCap =
    settleAuditLinesOn(rounds, now) < settings.probeSettleAuditMaxPerDay;
  const mayDraw =
    settings.probeSettleAuditEnabled &&
    !input.headless &&
    isEngagedOver(sessionId, rounds) &&
    !isSettleAuditDueOver(sessionId, rounds, now) &&
    isUnderDailyCap;
  if (!mayDraw) {
    return false;
  }
  for (let notice = 0; notice < input.decidedNotices; notice += 1) {
    if (random() < settings.probeSettleAuditRate) {
      return true;
    }
  }
  return false;
}

// The draw's settings with each rate and share clamped to [0, 1] and each cap
// a non-negative integer, a non-finite value becoming 0.
function boundedSettings(settings: ProbeSettings): ProbeSettings {
  const rate = (value: number) =>
    Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
  const cap = (value: number) =>
    Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
  return {
    probeBlindEnabled: settings.probeBlindEnabled === true,
    probeBlindRate: rate(settings.probeBlindRate),
    probeBlindMaxPerDay: cap(settings.probeBlindMaxPerDay),
    probeFormatEnabled: settings.probeFormatEnabled === true,
    probeFormatRate: rate(settings.probeFormatRate),
    probeSettleAuditEnabled: settings.probeSettleAuditEnabled === true,
    probeSettleAuditRate: rate(settings.probeSettleAuditRate),
    probeSettleAuditMaxPerDay: cap(settings.probeSettleAuditMaxPerDay),
    probeRepeatEnabled: settings.probeRepeatEnabled === true,
    probeRepeatShare: rate(settings.probeRepeatShare),
    probeRepeatMaxPerDay: cap(settings.probeRepeatMaxPerDay),
  };
}

// Whether `round` re-sends an earlier file's draw: an earlier file of the
// same host session and fingerprint holds `probes`, which this one copied.
function isResentCopy(
  round: SavedRound,
  rounds: readonly SavedRound[],
): boolean {
  return rounds.some(
    (earlier) =>
      earlier.created < round.created &&
      earlier.sessionId !== null &&
      earlier.sessionId === round.sessionId &&
      earlier.fingerprint === round.fingerprint &&
      earlier.probes !== null,
  );
}

// Today's blind probes and repeat cards across every session's saved forms,
// each re-sent copy left out.
function todayCounts(
  rounds: readonly SavedRound[],
  now: number,
): { blind: number; repeat: number } {
  let blind = 0;
  let repeat = 0;
  for (const round of rounds) {
    const isToday = sameLocalDay(round.created * 1000, now);
    if (!isToday || isResentCopy(round, rounds)) {
      continue;
    }
    blind += (round.probes ?? []).filter(
      (probe) => isJsonObject(probe) && probe.probe === 'blind',
    ).length;
    repeat += round.repeatProbes.length;
  }
  return { blind, repeat };
}

// What a question may be probed for, read off the question alone.
interface QuestionEligibility {
  settleAudit: boolean;
  blind: boolean;
  format: boolean;
}

function eligibilityOf(question: Question): QuestionEligibility {
  const kind = question.kind;
  return {
    settleAudit: question.settle_audit !== undefined,
    blind: kind !== undefined && BLIND_KINDS.includes(kind),
    format:
      kind !== undefined &&
      FORMAT_KINDS.includes(kind) &&
      question.choice_reasons !== undefined,
  };
}

// One question's draw; `blindOpen` says the form and the day still take a
// blind probe. Draws a random number only for a blind or format draw made.
function assignmentFor(
  question: Question,
  index: number,
  isAnswered: boolean,
  blindOpen: boolean,
  settings: ProbeSettings,
  random: () => number,
): ProbeAssignment | null {
  if (question.approves.length > 0 || isAnswered) {
    return null;
  }
  const eligible = eligibilityOf(question);
  if (eligible.settleAudit) {
    return settings.probeSettleAuditEnabled
      ? { index, probe: 'settle_audit', arm: 'blind', propensity: 1 }
      : null;
  }
  const drawsBlind = eligible.blind && settings.probeBlindEnabled && blindOpen;
  if (drawsBlind && random() < settings.probeBlindRate) {
    return {
      index,
      probe: 'blind',
      arm: 'blind',
      propensity: settings.probeBlindRate,
    };
  }
  if (eligible.format && settings.probeFormatEnabled) {
    const rate = settings.probeFormatRate;
    return random() < rate
      ? { index, probe: 'format', arm: 'reasons_all', propensity: rate }
      : {
          index,
          probe: 'format',
          arm: 'reasons_recommended',
          propensity: 1 - rate,
        };
  }
  return null;
}

// Each question's draw in question order, at most one blind among them.
function questionProbes(
  questions: readonly Question[],
  answered: readonly boolean[],
  blindsToday: number,
  settings: ProbeSettings,
  random: () => number,
): SavedProbe[] {
  const probes: SavedProbe[] = [];
  let hasBlind = false;
  questions.forEach((question, index) => {
    const blindOpen = !hasBlind && blindsToday < settings.probeBlindMaxPerDay;
    const assignment = assignmentFor(
      question,
      index,
      answered[index] === true,
      blindOpen,
      settings,
      random,
    );
    if (assignment !== null) {
      hasBlind ||= assignment.probe === 'blind';
      probes.push({ ...assignment, first_pick: null, revealed_at: null });
    }
  });
  return probes;
}

// A past blind first pick that may be asked again.
interface RepeatSource {
  round: SavedRound & { id: string };
  index: number;
  choiceCount: number;
}

function isRepeatAge(round: SavedRound, now: number): boolean {
  const ageMs = now - round.created * 1000;
  return ageMs >= REPEAT_MIN_AGE_MS && ageMs <= REPEAT_MAX_AGE_MS;
}

// The `<id>:<index>` keys of every question any saved file already repeated.
function repeatedKeys(rounds: readonly SavedRound[]): Set<string> {
  const keys = new Set<string>();
  for (const round of rounds) {
    for (const repeat of round.repeatProbes) {
      if (isJsonObject(repeat)) {
        const { source_round: sourceRound, source_index: sourceIndex } = repeat;
        keys.add(`${String(sourceRound)}:${String(sourceIndex)}`);
      }
    }
  }
  return keys;
}

// Whether the deterministic hash of `key` falls under `share`, so about that
// share of blind probes is ever repeated.
function isSelectedForRepeat(key: string, share: number): boolean {
  const hex = createHash('sha256')
    .update(key, 'utf8')
    .digest('hex')
    .slice(0, REPEAT_HASH_HEX_CHARS);
  return Number.parseInt(hex, 16) / REPEAT_HASH_RANGE < share;
}

function choiceCountOf(round: SavedRound, index: number): number {
  const question = round.questions[index];
  const choices = isJsonObject(question) ? question.choices : undefined;
  return Array.isArray(choices) ? choices.length : 0;
}

// The blind first picks of `round` that are due a repeat.
function repeatSourcesOf(
  round: SavedRound & { id: string },
  repeated: ReadonlySet<string>,
  share: number,
): RepeatSource[] {
  const sources: RepeatSource[] = [];
  for (const probe of round.probes ?? []) {
    if (!isJsonObject(probe) || probe.probe !== 'blind') {
      continue;
    }
    const { index } = probe;
    const isPicked =
      typeof index === 'number' &&
      Number.isInteger(index) &&
      Number.isInteger(probe.first_pick);
    if (!isPicked) {
      continue;
    }
    const key = `${round.id}:${index}`;
    const choiceCount = choiceCountOf(round, index);
    const isDue =
      !repeated.has(key) && isSelectedForRepeat(key, share) && choiceCount > 0;
    if (isDue) {
      sources.push({ round, index, choiceCount });
    }
  }
  return sources;
}

// The oldest saved blind first pick due a repeat, or null; a re-sent copy
// holds none of its own.
function oldestRepeatSource(
  rounds: readonly SavedRound[],
  now: number,
  share: number,
): RepeatSource | null {
  const repeated = repeatedKeys(rounds);
  let oldest: RepeatSource | null = null;
  for (const round of rounds) {
    const id = round.id;
    const mayHoldSource =
      id !== null &&
      round.isUserSubmitted &&
      isRepeatAge(round, now) &&
      !isResentCopy(round, rounds);
    if (!mayHoldSource) {
      continue;
    }
    for (const source of repeatSourcesOf({ ...round, id }, repeated, share)) {
      if (oldest === null || source.round.created < oldest.round.created) {
        oldest = source;
      }
    }
  }
  return oldest;
}

// A Fisher–Yates shuffle of 1..count: `i` from count-1 down to 1 swaps with
// `floor(random() * (i + 1))`.
function shuffled(count: number, random: () => number): number[] {
  const order = Array.from({ length: count }, (_, i) => i + 1);
  for (let i = count - 1; i >= 1; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

function isIdentity(order: readonly number[]): boolean {
  return order.every((choice, i) => choice === i + 1);
}

// A shuffle of 1..count drawn again, up to MAX_SHUFFLE_REDRAWS times, while
// it comes out unshuffled.
function repeatOrder(count: number, random: () => number): number[] {
  let order = shuffled(count, random);
  for (
    let redraw = 0;
    redraw < MAX_SHUFFLE_REDRAWS && isIdentity(order);
    redraw += 1
  ) {
    order = shuffled(count, random);
  }
  return order;
}

function repeatProbe(
  rounds: readonly SavedRound[],
  repeatsToday: number,
  settings: ProbeSettings,
  random: () => number,
  now: number,
): RepeatProbe | null {
  const mayRepeat =
    settings.probeRepeatEnabled && repeatsToday < settings.probeRepeatMaxPerDay;
  if (!mayRepeat) {
    return null;
  }
  const source = oldestRepeatSource(rounds, now, settings.probeRepeatShare);
  if (source === null) {
    return null;
  }
  return {
    source_round: source.round.id,
    source_index: source.index,
    order: repeatOrder(source.choiceCount, random),
    pick: null,
  };
}

// The probes of one form as it opens. `questions` are the form's sent
// questions, `answered[i]` true when its draft already holds a choice for
// question i, `sessionId` the host's id (the saved files' `session_id`), `now`
// epoch ms and `saved` every saved form file as plain JSON. Nothing is drawn
// in a headless session, with no host id, or in a session not engaged
// (isEngaged). `random` is called once per blind or format draw made, in
// question order, then once per step of the repeat's shuffle.
export function drawProbes(input: {
  settings: ProbeSettings;
  random: () => number;
  now: number;
  questions: readonly Question[];
  answered: readonly boolean[];
  sessionId: string | null;
  headless: boolean;
  saved: readonly Readonly<Record<string, unknown>>[];
}): ProbeDraw {
  const { random, now, sessionId } = input;
  const settings = boundedSettings(input.settings);
  const rounds = input.saved.map(savedRoundOf);
  const settleAuditDue = isSettleAuditDueOver(sessionId, rounds, now);
  const mayProbe = !input.headless && isEngagedOver(sessionId, rounds);
  if (!mayProbe) {
    return { probes: [], repeat: null, settleAuditDue };
  }
  const today = todayCounts(rounds, now);
  const probes = questionProbes(
    input.questions,
    input.answered,
    today.blind,
    settings,
    random,
  );
  const repeat = repeatProbe(rounds, today.repeat, settings, random, now);
  return { probes, repeat, settleAuditDue };
}
