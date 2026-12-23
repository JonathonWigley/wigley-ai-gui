// The usage plugin's records and its snapshot slot.

import type {
  CompactionTrigger,
  PlanUsage,
  UsageAgentEvent,
} from '../../contracts/agent';
import type { CommandKey } from '../../contracts/commands';
import type { DependencyKey } from '../../contracts/plugin';
import type { SlotKey } from '../../contracts/state';

// One registered harness profile's plan usage. `profileDir` is the profile's
// `configDir` as its harness's profiles setting writes it; `isDefault` is true
// for the first profile only. `usage` is the last good poll with the live rows folded in,
// null before the first good poll; `lastGoodAt` is that poll's `at`. `error`
// is the last poll's failure, null once a poll succeeds; `stale` is true
// while it stands.
export interface ProfilePlan {
  name: string;
  profileDir: string | null;
  isDefault: boolean;
  usage: PlanUsage | null;
  lastGoodAt: number | null;
  error: string | null;
  stale: boolean;
}

// One session's profile, its last main-agent `usage` event and the compaction
// it is running; `usage` is null until its first one, `compaction` null while
// none runs, its `startedAt` the `compactionStarted` event's `at`.
export interface SessionUsage {
  sessionId: string;
  profileDir: string | null;
  usage: UsageAgentEvent | null;
  compaction: { trigger: CompactionTrigger; startedAt: number } | null;
}

export interface SpendReport {
  at: number;
  total: Readonly<Record<'today' | '7d', number>>;
  unpricedTokens: readonly { model: string; tokens: number }[];
  skippedProfiles: readonly { profile: string; error: string }[];
}

export interface SpendLine {
  key: string;
  label: string;
  report: SpendReport | null;
  lastGoodAt: number | null;
  error: string | null;
  stale: boolean;
}

// `plans` in harness registration order then each harness's profile order;
// `spendLines` in the `spendLines` setting's order; `sessions` in the order
// each was first reported.
export interface UsageSnapshot {
  plans: readonly ProfilePlan[];
  spendLines: readonly SpendLine[];
  sessions: readonly SessionUsage[];
}

export const usageRefreshSpendLinesCommand: CommandKey<
  void,
  'usage.refreshSpendLines'
> = { id: 'usage.refreshSpendLines' };

// The whole snapshot, written on every change.
export const usageSnapshotSlot: SlotKey<UsageSnapshot, 'main', 'usage'> = {
  id: 'usage.snapshot',
  process: 'main',
  kind: 'value',
};

// A part usage draws one session's usage line into: the same { id, build }
// shape as chat's status part and sessions' bar part.
export interface UsageLinePart {
  id: string;
  build(parent: HTMLElement, sessionId: string): { dispose(): void };
}

// The page part's exports. `sessionLinePart` returns a part with the given
// `id` that draws a session's whole line through usage's layout into the tab bar
// wrapper its host hands it, a zero line (context `0k`) while the session has no
// usage, and logs through `log` `session line in <name>: <text>` when a session's
// text changes, the name its side-bar label. Usage redraws every such part until
// the dependent that asked for it stops.
export interface UsagePageExports {
  sessionLinePart(id: string, log: (line: string) => void): UsageLinePart;
}

export const usagePageKey: DependencyKey<UsagePageExports, 'page', 'usage'> = {
  id: 'usage',
  process: 'page',
};
