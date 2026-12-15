import type { Timers } from '../../../contracts/ambient';
import type { PluginLog } from '../../../contracts/log';
import type { SlotReader } from '../../../contracts/state';
import { resetTimeText } from '../../../shared/clock-text';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { errorText } from '../../../shared/error-text';
import { TIMED_OUT, withinDeadline } from '../../../shared/within-deadline';
import type { MailboxMainExports } from '../../mailbox/contract';
import type { UsageSnapshot } from '../../usage/contract';
import type { Initiative } from '../contract';
import type { ManagersStore, ResetsRecord, RowResets } from './managers-store';
import { CARDS_DEADLINE_MS } from './route-gate';
import { sendEvent } from './send-event';

const LABEL_MAX = 200;

const NO_RESETS: RowResets = { ahead: null, sent: null };

export interface ResetListDeps {
  // The resets record as `managers.json` last held it, and its write (`ManagersStore.loadedResets`/`saveResets`).
  store: Pick<ManagersStore, 'loadedResets' | 'saveResets'>;
  // The usage plugin's snapshot: each profile's plan rows with their `resetsAt`.
  usage: SlotReader<UsageSnapshot>;
  // A fresh read of a real manager's cards.
  cardsOf(managerId: string): Promise<readonly Initiative[]>;
  // A real manager's cards in the watch's last listed snapshot.
  listedCardsOf(managerId: string): readonly Initiative[];
  // The real manager rows, as `managers.state` holds them now.
  managers(): readonly string[];
  // A row's profile name (chat's `profileOf`); null when chat holds no such row.
  profileOf(rowId: string): string | null;
  mailbox: Pick<MailboxMainExports, 'send'>;
  title(rowId: string): string;
  now(): number;
  timers: Timers;
  log: PluginLog;
}

// One plan row's window that passed at `resetAt`, of the plan of `profile`.
interface DueReset {
  profile: string;
  resetAt: number;
}

// Profile name → plan row `kind` → the row's `resetsAt`.
type ShownResets = ReadonlyMap<string, ReadonlyMap<string, number>>;

function laterOf(a: number | null, b: number | null): number | null {
  if (a === null || b === null) {
    return a ?? b;
  }
  return Math.max(a, b);
}

// Each plan's rows with a `resetsAt`, by profile then row kind; a plan with no usage shows none.
function shownResetsOf(snapshot: UsageSnapshot | undefined): ShownResets {
  const shown = new Map<string, Map<string, number>>();
  for (const plan of snapshot?.plans ?? []) {
    const rows = shown.get(plan.name) ?? new Map<string, number>();
    for (const { kind, resetsAt } of plan.usage?.rows ?? []) {
      const later = laterOf(rows.get(kind) ?? null, resetsAt);
      if (later !== null) {
        rows.set(kind, later);
      }
    }
    shown.set(plan.name, rows);
  }
  return shown;
}

// The row after it showed `shown` at `now`, and its reset due: the latest passed of its `ahead` and `shown`, when
// newer than its `sent`.
function reviewRow(
  row: RowResets,
  shown: number | null,
  now: number,
): { row: RowResets; due: number | null } {
  const passed = [row.ahead, shown].filter(
    (at): at is number => at !== null && at <= now,
  );
  const latestPassed = passed.length === 0 ? null : Math.max(...passed);
  const isNewer =
    latestPassed !== null && (row.sent === null || latestPassed > row.sent);
  return {
    row: {
      ahead: laterOf(row.ahead, shown),
      sent: isNewer ? latestPassed : row.sent,
    },
    due: isNewer ? latestPassed : null,
  };
}

// Every row of `resets` and `shown` reviewed at `now`: the record after it, whether it changed, and the resets due.
function reviewResets(
  resets: ResetsRecord,
  shown: ShownResets,
  now: number,
): { resets: ResetsRecord; changed: boolean; due: DueReset[] } {
  const next: Record<string, Record<string, RowResets>> = {};
  const due: DueReset[] = [];
  let changed = false;
  const profiles = new Set([...Object.keys(resets), ...shown.keys()]);
  for (const profile of profiles) {
    const stored = resets[profile] ?? {};
    const shownRows = shown.get(profile) ?? new Map<string, number>();
    const rows: Record<string, RowResets> = {};
    for (const kind of new Set([...Object.keys(stored), ...shownRows.keys()])) {
      const before = stored[kind] ?? NO_RESETS;
      const reviewed = reviewRow(before, shownRows.get(kind) ?? null, now);
      rows[kind] = reviewed.row;
      const isRowChanged =
        reviewed.row.ahead !== before.ahead ||
        reviewed.row.sent !== before.sent;
      changed ||= isRowChanged;
      if (reviewed.due !== null) {
        due.push({ profile, resetAt: reviewed.due });
      }
    }
    if (Object.keys(rows).length > 0) {
      next[profile] = rows;
    }
  }
  return { resets: next, changed, due };
}

// The earliest `ahead` of `resets` still after `now`; null when none is.
function nextResetOf(resets: ResetsRecord, now: number): number | null {
  let next: number | null = null;
  for (const rows of Object.values(resets)) {
    for (const { ahead } of Object.values(rows)) {
      if (ahead !== null && ahead > now && (next === null || ahead < next)) {
        next = ahead;
      }
    }
  }
  return next;
}

function isParkedUntilReset(card: Initiative): boolean {
  return card.state === 'parked' && card.until === 'reset';
}

// The mail a manager gets at a plan usage reset: the cards it parked until the reset, each by id and label.
export function resetListText(
  resetAt: number,
  now: number,
  cards: readonly Initiative[],
): string {
  return [
    `Plan usage reset at ${resetTimeText(resetAt, now)}. These cards were parked until the reset:`,
    ...cards.map(
      (card) =>
        `- ${card.id} ${card.title ?? cutToCodePoints(card.text, LABEL_MAX)}`,
    ),
    'Go over them with the user before starting any, unless the user said to start one as soon as tokens reset (managers/D44).',
  ].join('\n');
}

// Sends each manager its cards parked until the reset once per plan usage reset of its profile, at the timer armed for
// the earliest reset ahead or at a usage snapshot change, and at creation for a reset that passed while the app was
// closed. The list comes from a fresh cards read; when that fails or takes past `CARDS_DEADLINE_MS`, from the manager's
// last fresh read, or from the watch's last listed snapshot when it has none.
export function createResetList(deps: ResetListDeps): { dispose(): void } {
  const handled = new Set<string>();
  const lastCards = new Map<string, readonly Initiative[]>();
  let timer: number | null = null;
  let disposed = false;

  const readCards = async (
    managerId: string,
  ): Promise<readonly Initiative[]> => {
    let failure: string;
    try {
      const read = await withinDeadline(
        deps.cardsOf(managerId),
        deps.timers,
        CARDS_DEADLINE_MS,
      );
      if (read !== TIMED_OUT) {
        lastCards.set(managerId, read);
        return read;
      }
      failure = 'timed out';
    } catch (error) {
      failure = errorText(error);
    }
    deps.log(`reset list: cards of ${managerId} not read fresh: ${failure}`);
    return lastCards.get(managerId) ?? deps.listedCardsOf(managerId);
  };

  const sendList = async (managerId: string, resetAt: number) => {
    const read = await readCards(managerId);
    const isManagerGone = !deps.managers().includes(managerId);
    if (disposed || isManagerGone) {
      return;
    }
    const cards = read.filter(isParkedUntilReset);
    if (cards.length === 0) {
      return;
    }
    const title = deps.title(managerId);
    sendEvent(
      deps.mailbox,
      managerId,
      resetListText(resetAt, deps.now(), cards),
      { kind: 'reset-list', resetAt, cards: cards.map((card) => card.id) },
      (reason) => deps.log(`reset list not sent to ${title}: ${reason}`),
      () => deps.log(`reset list: ${cards.length} cards → ${title}`),
    );
  };

  const handle = ({ profile, resetAt }: DueReset): void => {
    for (const managerId of deps.managers()) {
      const key = `${managerId} ${resetAt}`;
      if (deps.profileOf(managerId) !== profile || handled.has(key)) {
        continue;
      }
      handled.add(key);
      void sendList(managerId, resetAt);
    }
  };

  const clearTimer = (): void => {
    if (timer !== null) {
      deps.timers.clear(timer);
      timer = null;
    }
  };

  const review = (): void => {
    const now = deps.now();
    const reviewed = reviewResets(
      deps.store.loadedResets(),
      shownResetsOf(deps.usage.get()),
      now,
    );
    if (reviewed.changed) {
      deps.store
        .saveResets(reviewed.resets)
        .catch((error: unknown) =>
          deps.log(`reset list: resets not saved: ${errorText(error)}`),
        );
    }
    for (const due of reviewed.due) {
      handle(due);
    }
    clearTimer();
    const next = nextResetOf(reviewed.resets, now);
    if (next !== null) {
      timer = deps.timers.set(() => {
        timer = null;
        review();
      }, next - now);
    }
  };

  const listener = deps.usage.on(review);
  review();

  return {
    dispose() {
      disposed = true;
      listener.dispose();
      clearTimer();
    },
  };
}
