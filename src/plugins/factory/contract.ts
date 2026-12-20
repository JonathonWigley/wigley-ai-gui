// The factory plugin's contracts: the bound plugin's report (contract A), the
// decisions file the app writes for the apply session (contract B), the
// apply session's step tool (contract C), and the `factory.state` slot and
// channel between Factory's main and page parts
// (docs/features/factory/design.md). Report and decisions fields keep the
// JSON's snake case, since the app reads the report as the script prints it.

import type { CommandKey } from '../../contracts/commands';
import type { ChannelShape } from '../../contracts/plugin';
import type { SlotKey } from '../../contracts/state';

export const FACTORY_REPORT_SCHEMA = 'factory.report/2';
export const FACTORY_DECISIONS_SCHEMA = 'factory.decisions/1';

// Contract A: `report.py report`'s stdout. `week_start`: the Monday on or
// before today, local time, as `YYYY-MM-DD`. `watch`: the absolute paths whose
// changes run the report again.
export interface FactoryReport {
  schema: typeof FACTORY_REPORT_SCHEMA;
  generated: string;
  week_start: string;
  watch: string[];
  factories: FactoryReportFactory[];
  blockers: FactoryBlocker[];
}

// One factory. `task`: the scheduled task's name that runs it. `report`: the
// absolute path of its newest dated report this week.
export interface FactoryReportFactory {
  name: string;
  task: string | null;
  kind: 'retro' | 'watch' | 'track';
  report: string | null;
  runs: FactoryRun[];
  candidates: FactoryCandidate[];
}

// One run of a factory this week. `run`: its session id; `date`:
// `YYYY-MM-DD`; `offered`: how many cards it queued.
export interface FactoryRun {
  run: string;
  date: string;
  source: 'run' | 'review';
  note: string | null;
  offered: { card: number };
  test_usd: number;
}

// One queued finding, drawn as a card. `card`: the findings card the report
// assembled. `memory_review`: the Memory Review card's fields, null or absent
// (an older report) on a findings card.
export interface FactoryCandidate {
  slug: string;
  title: string;
  kind: string;
  severity: 'high' | 'medium' | 'low' | null;
  status: 'carded' | 'committed' | 'promoted' | 'rejected';
  sessions: FactorySession[];
  draft: 'fresh' | 'stale' | 'missing';
  commit: string | null;
  card: FactoryCard;
  memory_review?: FactoryMemoryReview | null;
}

// A session a finding came from; `note` is its occurrence line.
export interface FactorySession {
  id: string;
  date: string;
  note: string;
}

// `size`: `large` when the draft's edits add or rewrite more than 20 lines
// in all, however many places they touch. `challenges`: one row per edit
// challenge, null while the card is not checked against them.
export interface FactoryCard {
  headline: string;
  size: 'small' | 'large';
  challenges: FactoryCardChallenge[] | null;
  changes: {
    today: string[];
    after: { text: string; new: boolean }[];
    build: string | null;
  };
  why: { problem: string; seen: string };
  performance: FactoryCardPerformance;
  confidence: { level: 'low' | 'medium' | 'high'; why: string } | null;
  risk: string | null;
  sources: FactoryCardSources;
}

// One edit challenge's row: `ok` false when the edit fails it or names a
// clash. `caution`, only on a row whose `ok` is false: the edit still passes.
export interface FactoryCardChallenge {
  challenge: string;
  ok: boolean;
  note: string;
  caution?: true;
}

// The Memory Review card's fields, snake case as `report.py` prints them.
// `rule` is read from the decision ledger; `record` is `<domain>/D<n>`.
export interface FactoryMemoryReview {
  title: string;
  summary: string;
  intro: string;
  rule: string;
  evidence: { lead: string; text: string }[];
  if_discarded: string;
  record: string;
  replacement: string | null;
  sources: string | null;
}

// The candidate's Memory Review, or null.
export function memoryReviewOf(
  candidate: FactoryCandidate,
): FactoryMemoryReview | null {
  return candidate.memory_review ?? null;
}

export type FactoryCardPerformance =
  | {
      kind: 'trial';
      stale: boolean;
      rows: FactoryCardTrialRow[];
      would_show: null;
    }
  | {
      kind: 'untested';
      stale: boolean;
      line: string;
      would_show: string | null;
    }
  | {
      kind: 'pairwise';
      stale: boolean;
      line: string;
      rows: FactoryCardPairwiseRow[];
    };

// One pairwise case: `wins` and `ties` of its `n` runs.
export interface FactoryCardPairwiseRow {
  case: string;
  wins: number;
  ties: number;
  n: number;
}

// One trial case; `before` and `after` are `[k, n]`: k passes of n runs.
export interface FactoryCardTrialRow {
  case: string;
  model: string | null;
  role: 'improve' | 'hold';
  before: [number, number] | null;
  after: [number, number] | null;
}

// `edits[].path` holds the home folder as `~`.
export interface FactoryCardSources {
  decision: string | null;
  // `section` is absent in a report written before the slim card.
  edits: { path: string; old: string; new: string; section?: string }[];
  draft_text: string | null;
  occurrences: { date: string; note: string; new: boolean }[];
  not_checked: string[];
  disprove: string | null;
  counts: string[];
}

// One line shared by the week's run notes and untested reasons, with the
// factories it came from.
export interface FactoryBlocker {
  text: string;
  factories: string[];
}

// The three `rule_` decisions are a Memory Review card's Keep, Discard and
// Replace.
export type FactoryDecision =
  | 'approve'
  | 'reject'
  | 'keep'
  | 'rule_keep'
  | 'rule_discard'
  | 'rule_replace';

// `<factory>/<slug>`, built only by `decisionKey`.
export type DecisionKey = string;

// The key of one factory's finding, the same in main, the page and every
// decision store.
export function decisionKey(factory: string, slug: string): DecisionKey {
  return `${factory}/${slug}`;
}

// Contract B: the file `factory.apply` writes for the apply session.
export interface FactoryDecisionsFile {
  schema: typeof FACTORY_DECISIONS_SCHEMA;
  created: string;
  decisions: {
    factory: string;
    slug: string;
    decision: FactoryDecision;
    reason: string | null;
  }[];
}

export type FactoryTaskResult =
  | 'upcoming'
  | 'running'
  | 'ran'
  | 'ran-late'
  | 'ran-twice'
  | 'failed'
  | 'skipped'
  | 'paused'
  | 'missed';

// One scheduled task due this week. `due`: its occurrence, ISO. `factory`: the
// report factory whose `task` names it. `runs[].rowId`: the run's session row.
// `toDecide`: its queued cards with no decision; null when no factory backs it.
export interface FactoryTaskRow {
  taskId: string;
  name: string;
  due: string;
  factory: string | null;
  result: FactoryTaskResult;
  runs: { at: string; outcome: string; rowId: string | null }[];
  toDecide: number | null;
}

// Main's published state. `unseen`: the factory runs finished this week while
// Factory mode was not showing. `batchToastDay`: today's local day while its
// batch toast waits for a page to show it, else null. `tasks`: in schedule
// order. `report`: the last good report. `failures`: the last apply's error
// per failed decision.
export interface FactoryState {
  status: 'unbound' | 'loading' | 'ready' | 'error';
  error: string | null;
  unseen: number;
  batchToastDay: string | null;
  week: {
    start: string;
    counts: { scheduled: number; ran: number; paused: number; missed: number };
    notes: string[];
  };
  tasks: FactoryTaskRow[];
  report: FactoryReport | null;
  decisions: Record<
    DecisionKey,
    { decision: FactoryDecision; reason: string | null }
  >;
  failures: Record<DecisionKey, string>;
  apply: {
    phase: 'idle' | 'running' | 'done';
    sessionRow: string | null;
    steps: {
      key: DecisionKey;
      decision: FactoryDecision;
      result: 'pending' | 'done' | 'failed';
      detail: string | null;
    }[];
  };
}

export const factoryStateSlot: SlotKey<FactoryState, 'main', 'factory'> = {
  id: 'factory.state',
  process: 'main',
  kind: 'value',
};

// A toast main asks the page to show; `offersOpen` adds the Open action.
// `tone` holds the core toast tones Factory uses.
export interface FactoryToast {
  text: string;
  tone: 'info' | 'error';
  offersOpen: boolean;
}

// The toast the page shows for `batchToastDay`.
export const BATCH_TOAST: FactoryToast = {
  text: "Today's factory runs are done.",
  tone: 'info',
  offersOpen: true,
};

// Every user action is a command, so the channel carries main's toasts and
// `batchToastShown`, the page telling main it showed the batch toast of `day`.
export interface FactoryChannel extends ChannelShape {
  invoke: { batchToastShown(day: string): void };
  messages: { toast: FactoryToast };
}

export const FACTORY_MODE_ID = 'main';
export const FACTORY_MODE_QUALIFIED_ID = 'factory.main';

// The Retro weekly task's id in main's sample state, which the demo step's
// page half opens the walk of.
export const FACTORY_FIXTURE_RETRO_TASK_ID = 'fixture-retro-weekly';

// Opens the walk of the task `taskId` names, as its row's Review button does.
export const factoryReviewTaskCommand: CommandKey<
  { readonly taskId: string },
  'factory.reviewTask'
> = { id: 'factory.reviewTask' };

// Contract C: the apply session's tool, answering only that session.
export const REPORT_FACTORY_STEP_TOOL_NAME = 'report_factory_step';

// `detail`: a sha, a place or an error, one line.
export interface FactoryStepReport {
  factory: string;
  slug: string;
  result: 'done' | 'failed';
  detail: string;
}
