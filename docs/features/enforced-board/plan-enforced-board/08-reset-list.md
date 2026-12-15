# 08 — Token-reset list

Status: done
Type: Task
Rung: deep · a timer-driven once-per-reset rule that persists its record in `managers.json` (save data) across app restarts
Wave: 3 · Depends on: 03, 04 (both edit `src/plugins/managers/main/managers-store.ts`), 07 (both edit the mailbox contract and policy), 10 (both edit `src/plugins/managers/manifest.ts`)
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/managers/main/reset-list.ts`
- test `src/plugins/managers/main/reset-list.test.ts`
- modify `src/plugins/mailbox/contract.ts`
- modify `src/plugins/mailbox/main/policy.ts`
- modify `src/plugins/managers/manifest.ts`
- modify `src/plugins/managers/main/managers-store.ts`
- test `src/plugins/managers/main/managers-store.test.ts`
- test `src/plugins/mailbox/main/policy.test.ts`

Consumes:
- `Initiative` with `state: 'parked'`, `until: 'reset' | null` and `id: CardId` (`<ledger>/I<n>`) ← 03
- `CardId` ← 03
- `src/plugins/mailbox/contract.ts` and `src/plugins/mailbox/main/policy.ts` as 07 leaves them ← 07 (both list the files)
- `ManagersStore` with `loadedCards` / `saveCards` and the `cards` key in `managers.json` ← 04 (this task adds a
  `resets` key on the same pattern)
- `src/plugins/managers/manifest.ts` as 10 leaves it ← 10
- existing: `usageSnapshotSlot`, `UsageSnapshot`, `ProfilePlan` (`src/plugins/usage/contract.ts`), `managersInitiativesSlot`,
  `sendEvent` (`send-event.ts`), `resetTimeText` (`src/shared/clock-text.ts`), `cutToCodePoints`, `Timers`, `SlotReader`,
  `KeyedSlotReader`, chat's `ChatMainExports.profileOf`

Produces:
- `src/plugins/mailbox/contract.ts`: `'reset-list'` appended to `EVENT_KINDS`; `EventData` gains
  `{ kind: 'reset-list'; resetAt: number; cards: readonly string[] }`
- `src/plugins/mailbox/main/policy.ts`: `DIRECT_DELIVERY['reset-list'] = 'interrupt'`
- `src/plugins/managers/manifest.ts`: `reads.main` gains `'usage'`
- `src/plugins/managers/main/managers-store.ts`, `ManagersStore` gains (D16):
  - `loadedResets(): ResetsRecord`
  - `saveResets(resets: ResetsRecord): Promise<void>`
  - `export type ResetsRecord = Readonly<Record<string, Readonly<Record<string, { ahead: number | null; sent: number | null }>>>>`,
    keyed by profile name, then by plan row `kind` (an opaque string: managers names no harness's kinds): the latest
    `resetsAt` seen for that row, and the latest reset of that row handled
- `src/plugins/managers/main/reset-list.ts`:
  ```ts
  export interface ResetListDeps {
    // The resets record as `managers.json` last held it, and its write (`ManagersStore.loadedResets`/`saveResets`).
    store: Pick<ManagersStore, 'loadedResets' | 'saveResets'>;
    // The usage plugin's snapshot: each profile's plan rows with their `resetsAt`.
    usage: SlotReader<UsageSnapshot>;
    initiatives: KeyedSlotReader<readonly Initiative[]>;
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
  export function createResetList(deps: ResetListDeps): { dispose(): void };
  export function resetListText(resetAt: number, now: number, cards: readonly Initiative[]): string;
  ```

Decisions:
- **Source of the reset time**: the usage plugin's `usage.snapshot` slot already publishes each profile's plan rows,
  each with `resetsAt` (epoch ms or null), folded from `claude-code`'s `plan-usage.ts` polls and live rows. No new slot
  or claude-code contract is added. Managers reads it from main, so `manifest.ts` lists `usage` in `reads.main`.
- **A reset** is one `resetsAt` value of one plan row (one profile, one row `kind`) passing: `now() >= resetsAt`.
  Rows are read by every kind alike (no harness's kind names in managers). Every row's window passing is a reset that
  sends the list: the app cannot tell which limit stopped the work, and the manager goes over the list with the user
  each time (the user can park a card again). Rows of one profile whose resets pass at the same `resetsAt` send one
  list (the per-manager `Set` below). Rows with `resetsAt: null` and plans with `usage: null` are skipped.
- **A manager's profile** is `profileOf(managerId)`, matched to `ProfilePlan.name`. A manager whose profile matches no
  plan gets nothing.
- **Detection, free (managers/D41)**: no model, no polling. The list keeps each profile's known reset times. One
  `timers.set` is armed for the earliest known reset still ahead, delay `resetsAt - now()`. When it fires, and at each
  `usage.snapshot` change, every known reset that has passed and is not handled is handled, then the timer is armed
  again for the next one ahead. A snapshot change also adds the new `resetsAt` values it shows.
- **A missed reset is sent at the next start (D16).** The app keeps, per profile and row kind, the last reset it
  handled (`sent`) and the latest `resetsAt` it has seen (`ahead`), in `managers.json` under a top-level `resets` key
  through `ManagersStore.saveResets` (04's `cards` pattern: a missing key reads `{}`, a bad entry is dropped on load,
  nothing is written before a good load). `ahead` is saved whenever a snapshot shows a later `resetsAt` for the row;
  `sent` is saved when a reset is handled, before its sends. A `saveResets` that rejects is logged
  (`reset list: resets not saved: <error>`) and the sends still go. At creation (09 creates the list once the
  managers file loaded, chat's restore settled and the initiatives watch has listed, so the cards and each manager's
  profile are known), the latest passed reset of each row is the later of a passed `resetsAt` in the snapshot and a
  passed stored `ahead`; it is handled once when it is newer than the stored `sent` (or `sent` is null and `ahead` is
  not), and sends nothing otherwise. So a plugin restart over a reset already handled sends nothing again, and a reset
  that passed while the app was closed reaches the manager at the next start. Every older passed reset of the row is
  marked handled without a send.
- **Handling a reset** of profile P at `resetAt`: for each manager in `managers()` whose profile is P, the cards are its
  `initiatives.get(managerId)` items with `state === 'parked'` and `until === 'reset'`, in slot order. None: nothing is
  sent. Otherwise send one `reset-list` event through `sendEvent(mailbox, managerId, resetListText(resetAt, now(), cards),
  { kind: 'reset-list', resetAt, cards: cards.map((card) => card.id) }, notSent, sent)` and log
  `reset list: <n> cards → <manager title>`.
- **At most once per reset per manager**: a `Set` keyed by `` `${managerId} ${resetAt}` `` records each reset handled
  for each manager, marked before the send. A send the mailbox refuses or that rejects logs
  `reset list not sent to <manager title>: <reason>` and is not retried. Two rows resetting at different times are two
  resets, each its own message.
- **Delivery**: `reset-list` is `interrupt`, so it starts a resting manager and enters a running turn (D44: the
  manager goes over the list with the user at the reset).
- **Body** (`resetListText`), lines joined by `\n`, the time by `resetTimeText(resetAt, now)` from
  `src/shared/clock-text.ts` (`4:00 AM`, or `Dec 1, 4:00 AM` when the reset was not on `now`'s day, as for a reset
  missed while the app was closed), each card's label its `title`, else its `text` cut to 200 code points by
  `cutToCodePoints`:
  ```
  Plan usage reset at <time>. These cards were parked until the reset:
  - <card id> <label>
  Go over them with the user before starting any, unless the user said to start one as soon as tokens reset (managers/D44).
  ```
- **Lifecycle**: `dispose` clears the armed timer and disposes the `usage.snapshot` listener. Task 09 calls
  `createResetList` from `start.ts` with the real state's manager rows and the managers store, once the managers file
  loaded, chat's restore settled and the watch's snapshot is `listed`, and disposes it with the part.

GIVEN a manager on profile `main` with cards `managers/I3` and `managers/I7` parked `until: reset` and one parked with `until: null`, and the `main` plan's row resetting at T WHEN the clock reaches T and the timer fires THEN that manager gets one `reset-list` event with `resetAt: T` and `cards: ['managers/I3', 'managers/I7']`, delivered `interrupt`.
GIVEN that reset was handled WHEN a later snapshot change still shows `resetsAt` T THEN nothing is sent again.
GIVEN a manager with no card parked until the reset WHEN its profile's reset passes THEN nothing is sent.
GIVEN a stored `resets` entry for `main`'s row with `sent` equal to a passed `resetsAt` T WHEN the list starts over a snapshot still showing T THEN nothing is sent for it.
GIVEN a stored `ahead` T for `main`, `sent` older than T, and now past T (the app was closed at T) WHEN the list starts THEN the manager on `main` gets one `reset-list` for T, and the stored `sent` is T.
GIVEN a first start with no stored `resets` and a snapshot `resetsAt` already past WHEN the list starts THEN that reset is handled once and `sent` is saved.
GIVEN two managers on different profiles WHEN only one profile's reset passes THEN only that profile's manager is sent the list.
GIVEN the timer fired late (the machine slept) and a snapshot change shows the row's next `resetsAt` WHEN that change is heard THEN the passed reset is handled once and the timer armed for the new one.
GIVEN the mailbox refuses the send WHEN the reset is handled THEN the log holds `reset list not sent to <title>: <refusal>` and the same reset sends nothing again.

Tests:
- `policy.test.ts` `deliveryOf` table, row added: `reset-list` → `interrupt` (copy false).
- `reset-list.test.ts` (fake timers and clock, a published `usage.snapshot` and `managers.initiatives` through the
  plugin harness's state, a fake mailbox recording sends):
  - `reset_ParkedUntilReset_SendsOneListToTheManager`: the first GIVEN above, asserting the `data`, the body text and the `to`.
  - `reset_SameResetSeenAgain_SendsOnce` table: a snapshot change after handling; the timer firing twice.
  - `reset_NothingParkedUntilReset_SendsNothing` table: no cards; parked with `until: null`; open card.
  - `start_MissedReset (<case>)` table: (stored `sent` = passed T: nothing); (stored `ahead` T passed, `sent` older:
    one send, `saveResets` with `sent` T); (no record, snapshot T passed: one send); (two passed resets missed: one
    send, for the later); (stored `ahead` still ahead: nothing, timer armed).
  - `snapshot_LaterResetsAt_SavesAhead`: a change showing a later `resetsAt` saves it as `ahead`; an equal one saves
    nothing.
  - `reset_OtherProfile_SendsNothing`: two managers, two profiles.
  - `snapshot_LateTimer_HandlesThePassedResetOnce`.
  - `reset_SendRefused_LogsAndDoesNotRetry`.
  - `reset_TwoRowsSameTime_SendsOneList`; `reset_TwoRowsDifferentTimes_SendsAListEach`.
  - `start_TwoRowsAppClosedAcrossTheNearerOne`: row kinds `a` (stored `ahead` T1, passed while closed) and `b`
    (`resetsAt` T2 still ahead): one list at start for T1, `sent` T1 saved under `a`; when T2 passes, a second list.
  - `reset_SkippedRows` table: (a plan with `usage: null`: nothing sent, no timer); (a row with `resetsAt: null`:
    nothing sent for it).
  - `reset_SaveRejected_StillSends`: `saveResets` rejects: the log holds `reset list: resets not saved:`, the list is
    still sent once.
  - `dispose_ClearsTheTimer`: no send after dispose when the clock passes the reset.
  - `resetListText` table: title present; title null, long text cut to 200 code points; a reset on `now`'s day
    (`Plan usage reset at 4:00 AM.`); a reset the day before `now` (`Plan usage reset at Dec 13, 4:00 AM.`).
- `managers-store.test.ts` `resets_RoundTrip` — rows: save then saveResets writes both, `cards` kept; saveResets
  before load writes nothing; an entry whose `ahead` is a string dropped on load; a file without `resets` reads `{}`;
  two row kinds under one profile round-trip.

Done when: `npm run typecheck` and `npm run lint` pass (`check-layers` accepts managers main importing `usage/contract.ts`
with `usage` in `reads.main`; its changelog step excepted until 13: plan.md § Tasks); the test gate runs `reset-list.test.ts`,
`managers-store.test.ts` and `policy.test.ts`. The live reset check is in
14 (Final verification).

Commit: one commit for the group.

## Proof

Commit 17f4ac591 · proof: Diff read: every Produces line present (reset-list kind and EventData, interrupt delivery, usage in reads.main, loadedResets/saveResets/ResetsRecord, createResetList and resetListText); typecheck passes · concerns: multi-line comments in reset-list.ts; manifest header comment left for 13; a failed resets save is logged and the lists still send
