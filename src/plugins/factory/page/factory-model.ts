import type {
  DotStatus,
  FindingCardInput,
  FindingPerformance,
  MemoryReviewCardInput,
} from '../../../shared/page/layout-host/kit';
import {
  type DecisionKey,
  decisionKey,
  type FactoryCandidate,
  type FactoryCard,
  type FactoryCardPerformance,
  type FactoryDecision,
  type FactoryMemoryReview,
  type FactoryReportFactory,
  type FactoryState,
  type FactoryTaskRow,
  memoryReviewOf,
} from '../contract';
import type {
  ApplySheetInput,
  AttentionItemInput,
  BottomBarInput,
  CardInput,
  ConfirmGroupInput,
  ConfirmSheetInput,
  DecisionInput,
  EmptyInput,
  MarkTone,
  StatsInput,
} from '../layouts/layout';
import type { FactoryFinding } from './factory-state';

// What the page draws, as plain data from `factory.state`: every text the
// page builds from report or schedule data. Times read in local time.

const WEEKDAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEK_LINE =
  'Scheduled agents look for fixes to your agent docs and tools, and propose changes for you to approve.';

// `YYYY-MM-DD` as local midnight of that day.
function localDay(date: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

// An ISO time as local `HH:MM`.
export function clockText(iso: string): string {
  const at = new Date(iso);
  return `${twoDigits(at.getHours())}:${twoDigits(at.getMinutes())}`;
}

// An ISO time as local `Ddd HH:MM` (`Thu 08:00`).
function dayClockText(iso: string): string {
  const at = new Date(iso);
  return `${WEEKDAYS[at.getDay()].slice(0, 3)} ${clockText(iso)}`;
}

// `Week of Monday 30 November. Scheduled agents look …` from the week's
// Monday, `YYYY-MM-DD`.
export function weekSentence(weekStart: string): string {
  const day = localDay(weekStart);
  return `Week of ${WEEKDAYS[day.getDay()]} ${String(day.getDate())} ${MONTHS[day.getMonth()]}. ${WEEK_LINE}`;
}

// The title bar's detail outside a walk: `Week of 30 November`.
export function weekDetail(weekStart: string): string {
  const day = localDay(weekStart);
  return `Week of ${String(day.getDate())} ${MONTHS[day.getMonth()]}`;
}

// The Scheduled column: `HH:MM` when `due` falls on `now`'s local day, else
// `Ddd HH:MM`.
export function scheduledText(due: string, now: number): string {
  const dueAt = new Date(due);
  const today = new Date(now);
  const isToday =
    dueAt.getFullYear() === today.getFullYear() &&
    dueAt.getMonth() === today.getMonth() &&
    dueAt.getDate() === today.getDate();
  return isToday ? clockText(due) : dayClockText(due);
}

// The newest of a factory's runs: the latest date, the later entry on a tie.
function newestRun(factory: FactoryReportFactory | null) {
  let newest: FactoryReportFactory['runs'][number] | null = null;
  for (const run of factory?.runs ?? []) {
    if (newest === null || run.date >= newest.date) {
      newest = run;
    }
  }
  return newest;
}

// The Result column's text and dot. `HH:MM` is the newest run's start; a ran
// row whose factory's newest run has a note adds it and warns.
export function resultOf(
  row: FactoryTaskRow,
  factory: FactoryReportFactory | null,
): { text: string; dot: DotStatus } {
  const at = clockText(row.runs[0]?.at ?? row.due);
  switch (row.result) {
    case 'upcoming':
      return { text: `Due ${dayClockText(row.due)}`, dot: 'idle' };
    case 'running':
      return { text: 'Running', dot: 'running' };
    case 'ran':
    case 'ran-late':
    case 'ran-twice': {
      const note = newestRun(factory)?.note ?? null;
      return note === null
        ? { text: `Ran ${at}`, dot: 'success' }
        : { text: `Ran ${at} · ${note}`, dot: 'warning' };
    }
    case 'failed':
      return { text: `Failed ${at}`, dot: 'error' };
    case 'skipped':
      return { text: `Skipped ${at}`, dot: 'warning' };
    case 'paused':
      return { text: 'Did not run · paused', dot: 'error' };
    case 'missed':
      return { text: 'Did not run · missed', dot: 'error' };
  }
}

// The report factory a row names, or null.
export function factoryOf(
  data: FactoryState,
  name: string | null,
): FactoryReportFactory | null {
  return data.report?.factories.find((each) => each.name === name) ?? null;
}

// `Needs your attention`'s items: main's error, the proposals to decide, the
// report's blockers, then each paused and each missed task. Empty draws no
// box. The pick problem is no item: the overview draws it as its empty line.
export function attentionItems(data: FactoryState): AttentionItemInput[] {
  const reportError = data.status === 'unbound' ? null : data.error;
  const items: AttentionItemInput[] =
    reportError === null ? [] : [{ strong: null, text: reportError }];
  const toDecide = data.tasks.reduce(
    (sum, task) => sum + (task.toDecide ?? 0),
    0,
  );
  if (toDecide > 0) {
    items.push(
      toDecide === 1
        ? {
            strong: '1 proposal',
            text: ' is waiting for your decision. Open a task below.',
          }
        : {
            strong: `${String(toDecide)} proposals`,
            text: ' are waiting for your decision. Open a task below.',
          },
    );
  }
  for (const blocker of data.report?.blockers ?? []) {
    items.push({ strong: null, text: blocker.text });
  }
  for (const task of data.tasks) {
    if (task.result === 'paused') {
      items.push({
        strong: task.name,
        text: ` is paused, so it didn't run at ${clockText(task.due)}.`,
      });
    }
  }
  for (const task of data.tasks) {
    if (task.result === 'missed') {
      items.push({
        strong: task.name,
        text: ` missed its run at ${clockText(task.due)}.`,
      });
    }
  }
  return items;
}

// What the overview draws below its header. `pickProblem`: main's pick
// problem, drawn under the header while no strategy is picked. `hasStats`:
// false while the first report runs. `tableEmpty`: the line drawn in place of
// the table, null while the table has a row.
export interface OverviewBody {
  pickProblem: EmptyInput | null;
  attention: AttentionItemInput[];
  hasStats: boolean;
  tableEmpty: EmptyInput | null;
}

const LOADING_LINE: EmptyInput = {
  text: 'Running the factory report…',
  isLoading: true,
  hint: null,
};

const NO_TASKS_LINE: EmptyInput = {
  text: 'No scheduled tasks this week.',
  isLoading: false,
  hint: { command: 'scheduling.showMode', label: 'schedule one in Scheduling' },
};

// The overview's body for main's state, null before its first value: the
// loading line in place of the counts and the table until the first report,
// else the no-tasks line in place of an empty table.
export function overviewBodyOf(data: FactoryState | null): OverviewBody {
  if (data === null) {
    return {
      pickProblem: null,
      attention: [],
      hasStats: false,
      tableEmpty: LOADING_LINE,
    };
  }
  const attention = attentionItems(data);
  const isFirstReportRunning =
    data.status === 'loading' && data.report === null;
  if (isFirstReportRunning) {
    return {
      pickProblem: null,
      attention,
      hasStats: false,
      tableEmpty: LOADING_LINE,
    };
  }
  return {
    pickProblem:
      data.status === 'unbound'
        ? { text: data.error ?? '', isLoading: false, hint: null }
        : null,
    attention,
    hasStats: true,
    tableEmpty: data.tasks.length === 0 ? NO_TASKS_LINE : null,
  };
}

export function statsOf(data: FactoryState): StatsInput {
  const note = data.week.notes.join(' ');
  return { ...data.week.counts, note: note === '' ? null : note };
}

// A ledger kind in sentence case: `skill-fix` → `Skill fix`.
export function kindInWords(kind: string): string {
  const words = kind.replaceAll('-', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// A mini-list item's mark: the cursor's `●` whatever its decision, then the
// decision's mark, then a failure's `!`, else undecided's `○`.
export function markOf(
  candidate: FactoryCandidate,
  decision: FactoryDecision | null,
  hasFailure: boolean,
  isCursor: boolean,
): { mark: string; markTone: MarkTone } {
  if (isCursor) {
    return { mark: '●', markTone: 'cursor' };
  }
  switch (decision) {
    case 'approve':
      return { mark: '✓', markTone: 'success' };
    case 'reject':
      return { mark: '✕', markTone: 'error' };
    case 'keep':
      return candidate.queue === 'notice'
        ? { mark: '✓', markTone: 'tertiary' }
        : { mark: '↻', markTone: 'secondary' };
    case 'revert':
      return { mark: '↶', markTone: 'error' };
    case 'rule_keep':
      return { mark: '✓', markTone: 'success' };
    case 'rule_discard':
      return { mark: '✕', markTone: 'error' };
    case 'rule_replace':
      return { mark: '✎', markTone: 'success' };
    case null:
      return hasFailure
        ? { mark: '!', markTone: 'error' }
        : { mark: '○', markTone: 'tertiary' };
  }
}

// The decision `key` holds in `data`, or null.
export function heldDecision(
  data: FactoryState | null,
  key: DecisionKey,
): FactoryDecision | null {
  return data?.decisions[key]?.decision ?? null;
}

// The summary's line, zero parts left out: `<task>: 2 approved, 1 seen`.
export function summaryLine(
  taskName: string,
  findings: readonly FactoryFinding[],
  data: FactoryState | null,
): string {
  const counts = {
    approved: 0,
    rejected: 0,
    'rule kept': 0,
    discarded: 0,
    replaced: 0,
    later: 0,
    'kept watching': 0,
    seen: 0,
    reverted: 0,
    undecided: 0,
  };
  for (const finding of findings) {
    counts[summaryPart(finding, heldDecision(data, finding.key))] += 1;
  }
  const parts = Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([label, count]) => `${String(count)} ${label}`);
  return `${taskName}: ${parts.join(', ')}`;
}

function summaryPart(
  finding: FactoryFinding,
  decision: FactoryDecision | null,
):
  | 'approved'
  | 'rejected'
  | 'rule kept'
  | 'discarded'
  | 'replaced'
  | 'later'
  | 'kept watching'
  | 'seen'
  | 'reverted'
  | 'undecided' {
  switch (decision) {
    case 'approve':
      return 'approved';
    case 'reject':
      return 'rejected';
    case 'rule_keep':
      return 'rule kept';
    case 'rule_discard':
      return 'discarded';
    case 'rule_replace':
      return 'replaced';
    case 'keep':
      return finding.candidate.queue === 'notice'
        ? 'seen'
        : memoryReviewOf(finding.candidate) === null
          ? 'kept watching'
          : 'later';
    case 'revert':
      return 'reverted';
    case null:
      return 'undecided';
  }
}

// `<N> decisions`, or `1 decision`.
export function decisionsText(count: number): string {
  return count === 1 ? '1 decision' : `${String(count)} decisions`;
}

// The Apply Button's label: `Apply <N> decisions`, `Apply decisions` with 0.
export function applyLabel(count: number): string {
  return count === 0 ? 'Apply decisions' : `Apply ${decisionsText(count)}`;
}

// The bottom bar: the decisions' state at the left, Apply at the right.
export function bottomBarOf(data: FactoryState | null): BottomBarInput {
  const count = data === null ? 0 : Object.keys(data.decisions).length;
  const text =
    data?.apply.phase === 'running'
      ? `Applying ${decisionsText(data.apply.steps.length)}…`
      : count === 0
        ? 'No decisions yet. Open a proposal to decide on it.'
        : `${String(count)} decided, not applied yet`;
  return { text, applyLabel: applyLabel(count), canApply: count > 0 };
}

// Every finding of the report, by key, with its factory.
function reportFindings(data: FactoryState): FactoryFinding[] {
  return (data.report?.factories ?? []).flatMap((factory) =>
    factory.candidates.map((candidate) => ({
      key: decisionKey(factory.name, candidate.slug),
      factory: factory.name,
      candidate,
    })),
  );
}

// The confirm sheet's groups, in order.
const CONFIRM_GROUPS = [
  'approve',
  'reject',
  'ruleKeep',
  'ruleDiscard',
  'ruleReplace',
  'later',
  'keepWatching',
  'seen',
  'revert',
] as const;

type ConfirmGroupKind = (typeof CONFIRM_GROUPS)[number];

const CONFIRM_HEADINGS: Record<ConfirmGroupKind, string> = {
  approve: 'Approve · the change is applied and committed',
  reject: 'Reject · it is not proposed again',
  ruleKeep: 'Keep · the rule is recorded as reviewed',
  ruleDiscard: 'Discard · the rule is withdrawn',
  ruleReplace: 'Replace · the proposed wording supersedes the rule',
  later: 'Later · it stays in the queue',
  keepWatching: 'Keep watching · it stays in the queue',
  seen: 'Seen · it stays applied',
  revert: 'Revert · the commit is reverted',
};

function confirmGroupOf(
  candidate: FactoryCandidate,
  decision: FactoryDecision,
): ConfirmGroupKind {
  switch (decision) {
    case 'keep':
      return candidate.queue === 'notice'
        ? 'seen'
        : memoryReviewOf(candidate) === null
          ? 'keepWatching'
          : 'later';
    case 'rule_keep':
      return 'ruleKeep';
    case 'rule_discard':
      return 'ruleDiscard';
    case 'rule_replace':
      return 'ruleReplace';
    default:
      return decision;
  }
}

// The confirm sheet: one group per decision present, in the groups' order,
// each listing its findings in report order.
export function confirmSheetOf(data: FactoryState): ConfirmSheetInput {
  const count = Object.keys(data.decisions).length;
  const grouped = new Map<
    ConfirmGroupKind,
    ConfirmGroupInput['items'][number][]
  >();
  for (const finding of reportFindings(data)) {
    const held = data.decisions[finding.key];
    if (held === undefined) {
      continue;
    }
    const kind = confirmGroupOf(finding.candidate, held.decision);
    const items = grouped.get(kind) ?? [];
    items.push({
      name: `${finding.factory} · ${finding.candidate.title}`,
      reason: held.reason === '' ? null : held.reason,
    });
    grouped.set(kind, items);
  }
  const groups = CONFIRM_GROUPS.filter((kind) => grouped.has(kind)).map(
    (kind) => ({
      heading: CONFIRM_HEADINGS[kind],
      items: grouped.get(kind) ?? [],
    }),
  );
  return {
    title: `Apply ${decisionsText(count)}?`,
    groups,
    applyLabel: applyLabel(count),
  };
}

const STEP_DOTS: Record<
  FactoryState['apply']['steps'][number]['result'],
  DotStatus
> = { pending: 'running', done: 'success', failed: 'error' };

// An apply step's decision as the sheet's tag reads it.
function stepDecisionText(
  decision: FactoryDecision,
  candidate: FactoryCandidate | undefined,
): string {
  switch (decision) {
    case 'keep':
      return candidate !== undefined && memoryReviewOf(candidate) !== null
        ? 'later'
        : decision;
    case 'rule_keep':
      return 'keep rule';
    case 'rule_discard':
      return 'discard rule';
    case 'rule_replace':
      return 'replace rule';
    default:
      return decision;
  }
}

// The running or done sheet: one row per step, named by its finding.
export function applySheetOf(data: FactoryState): ApplySheetInput {
  const { apply } = data;
  const findings = new Map(
    reportFindings(data).map((finding) => [finding.key, finding.candidate]),
  );
  const total = apply.steps.length;
  const done = apply.steps.filter((step) => step.result === 'done').length;
  const isDone = apply.phase === 'done';
  return {
    phase: isDone ? 'done' : 'running',
    title: isDone
      ? `Applied ${String(done)} of ${decisionsText(total)}`
      : `Applying ${decisionsText(total)}`,
    hasSession: apply.sessionRow !== null,
    steps: apply.steps.map((step) => {
      const factory = step.key.slice(0, step.key.indexOf('/'));
      const candidate = findings.get(step.key);
      const title = candidate?.title ?? step.key.slice(factory.length + 1);
      return {
        name: `${factory} · ${title}`,
        decision: stepDecisionText(step.decision, candidate),
        dot: STEP_DOTS[step.result],
        detail: step.detail,
        isFailed: step.result === 'failed',
      };
    }),
  };
}

function performanceOf(
  performance: FactoryCardPerformance,
): FindingPerformance {
  switch (performance.kind) {
    case 'trial':
      return {
        kind: 'trial',
        stale: performance.stale,
        rows: performance.rows,
      };
    case 'untested':
      return {
        kind: 'untested',
        stale: performance.stale,
        line: performance.line,
        wouldShow: performance.would_show,
      };
    case 'pairwise':
      return {
        kind: 'pairwise',
        stale: performance.stale,
        line: performance.line,
        rows: performance.rows.map((row) => ({
          case: row.case,
          wins: row.wins,
          ties: row.ties,
          n: row.n,
        })),
      };
  }
}

// The report's card in the kit's shape: its snake-case fields camel-cased and
// each `new` read as `isNew`; every other value passes unchanged.
function findingCardOf(card: FactoryCard): FindingCardInput {
  const { sources } = card;
  return {
    headline: card.headline,
    changes: {
      today: card.changes.today,
      after: card.changes.after.map((line) => ({
        text: line.text,
        isNew: line.new,
      })),
    },
    why: card.why,
    performance: performanceOf(card.performance),
    confidence: card.confidence,
    risk: card.risk,
    sources: {
      decision: sources.decision,
      edits: sources.edits,
      draftText: sources.draft_text,
      occurrences: sources.occurrences.map((occurrence) => ({
        date: occurrence.date,
        note: occurrence.note,
        isNew: occurrence.new,
      })),
      notChecked: sources.not_checked,
      disprove: sources.disprove,
      counts: sources.counts,
    },
  };
}

function memoryReviewCardOf(
  review: FactoryMemoryReview,
): MemoryReviewCardInput {
  return {
    name: review.title,
    summary: review.summary,
    intro: review.intro,
    rule: review.rule,
    evidence: review.evidence,
    ifDiscarded: review.if_discarded,
    replacement: review.replacement,
    record: review.record,
    sources: review.sources,
  };
}

// The finding's card: its kind line, and the Memory Review card when the
// candidate carries one, else its title and findings card.
export function cardOf(candidate: FactoryCandidate): CardInput {
  const sessionCount = candidate.sessions.length;
  const sessionsText =
    sessionCount === 1 ? '1 session' : `${String(sessionCount)} sessions`;
  const kindLine = `${kindInWords(candidate.kind)} · from ${sessionsText}`;
  const review = memoryReviewOf(candidate);
  if (review !== null) {
    return {
      kind: 'memoryReview',
      kindLine,
      card: memoryReviewCardOf(review),
    };
  }
  return {
    kind: 'findings',
    title: candidate.title,
    kindLine,
    card: findingCardOf(candidate.card),
  };
}

// The decision area of `finding`.
export function decisionOf(
  finding: FactoryFinding,
  data: FactoryState | null,
): DecisionInput {
  const review = memoryReviewOf(finding.candidate);
  return {
    queue: finding.candidate.queue,
    held: heldDecision(data, finding.key),
    memoryReview:
      review === null ? null : { canReplace: review.replacement !== null },
    canRevert: finding.candidate.status !== 'rejected',
    failure: data?.failures[finding.key] ?? null,
    noticeReason: finding.candidate.notice_reason,
  };
}
