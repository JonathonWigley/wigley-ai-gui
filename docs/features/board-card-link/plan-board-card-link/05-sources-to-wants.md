# 05 — The sources become wants and events

Status: not started
Type: Batch
Rung: hard · five modules change their outputs from writer calls to wants and events, each against 04's interfaces
Wave: 3 · Depends on: 04
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/card-moves.ts` · test `src/plugins/managers/main/card-moves.test.ts` ·
           modify `src/plugins/managers/main/form-card-waits.ts` · test `src/plugins/managers/main/form-card-waits.test.ts` ·
           modify `src/plugins/managers/main/route-gate.ts` · test `src/plugins/managers/main/route-gate.test.ts` ·
           modify `src/plugins/managers/main/completion-notice.ts` · test `src/plugins/managers/main/completion-notice.test.ts` ·
           modify `src/plugins/managers/main/reset-list.ts` · test `src/plugins/managers/main/reset-list.test.ts`
Trees:     wigley-ai-gui@board-card-link
Consumes:  `CardWants`, `WaitsSource`, `CardSync`, `CardEvent` ← 04 · `CardMove`, `HeldWaits`, `WriteOutcome`,
           `isUnroutedWaits` (one entry), `Initiative.waits` list ← 03
Produces:  `cardChangesOf(event: BoardEvent, cards: readonly CardId[]): CardChange[]` and
           `type CardChange = { kind: 'wants'; source: 'workerForm' | 'stage'; card: CardId; waits: HeldWaits | null }
           | { kind: 'event'; move: CardEvent }` in `card-moves.ts` (replaces `cardMovesOf`) ·
           `FormCardWaits.reconcile(rounds: ReadonlyMap<string, readonly RoundCards[]>): void` ·
           `CompletionNotice.result(workerRow, { text, managerRow, cards }): Promise<void>` where `cards` are the cards
           whose close came back `written` · `ResetListDeps.cardsOf(managerId): Promise<readonly Initiative[]>`
Decisions: each source sets and clears only its own want and keeps no record of what it sent (form 1797349114 notices)
           · stray marks (no source wants them) are cleared by 04's whole-truth rule, not by the sources · the install
           card follows the close outcome, and the notice posts only for `written` closes · the reset list reads fresh
           before it sends (H9), falling back to the last read when the fresh one fails
Done when: the five test files pass (npm test script, filtered); typecheck errors only in `start.ts`/`start.test.ts`
           and the files 06 lists
Commit:    one commit for the group

## Each module

**card-moves.ts.** `BoardEvent` keeps its members. `cardChangesOf` per card: `turnStarted` → event `start`;
`stageHeld` → wants `stage` `{kind: 'review', text: null}`; `stageReleased` → wants `stage` null; `sentBack` → wants
`stage` null, then event `start`; `formWithUser` → wants `workerForm` `{kind: 'answer', text: null}` when open, null
when not (the `stage` want untouched); `result` pushed → event `close` with the text as evidence; unpushed → nothing;
`closed` → wants `workerForm` null and wants `stage` null (the worker's wants end with it). `isFormWithUser` stays.

**form-card-waits.ts.** Deps: `isManager`, `wants: Pick<CardWants, 'setWaits' | 'cardsWaitedBy'>`, `log`; `initiative`
and `board` go. It keeps `roundsByRow` (the input it derives from), its `isManager` check and the `isTrackedRowsEnd`
path, and its target map card → heading (`targetOf`, unchanged). `changed`/`forget` recompute the target and call
`setWaits('managerForm', card, {kind: 'answer', text: heading})` for each target card and `setWaits('managerForm',
card, null)` for each of `cardsWaitedBy('managerForm')` not in the target. `reconcile(rounds)` replaces `roundsByRow`
with every manager row's rounds and does the same. `applied`, `adoptApplied`, `movesTo`'s read and `waitsIsOurs` go —
the worker form's own `answer` is the `workerForm` source now, so `linked`/`kept` go too.

**route-gate.ts.** Deps: `board` → `wants: Pick<CardWants, 'setWaits' | 'cardsWaitedBy'>`. The judge's fresh read
(`deps.cards`, after `settled`) stays the gate's input. A mark is `setWaits('routeGate', card.id, UNROUTED_WAITS)`.
`clearMovesOf` becomes: for each of `cardsWaitedBy('routeGate')` that appears in this row's read and is not
`captured`, `setWaits('routeGate', card, null)`. A wanted card absent from the read is left alone (it may be another
manager's; a gone card's want ends when its write is refused, 04). `blocking` still skips `card.unrouted`. Nudge
counts, streaks and the deadline are unchanged.

**completion-notice.ts.** Deps: `board` → `sync: Pick<CardSync, 'event'>`; `initiative` stays only for labels.
`result` runs only on the cards whose close came back `written` (the wiring, 07, passes those). The `isSourceOpen`
read goes: the install card is the result's install item whenever there is one. Order: post the notice and mark the
manager, then send `sync.event({card: firstCard, kind: 'install', text})` without awaiting it in `result`: its outcome
is logged when it is not `written` (`completion notice: install card for <card> <outcome kind>`), and nothing more
posts. A `post` that throws still sends the install event.

**reset-list.ts.** `cardsOf` becomes async; `sendList` awaits it before filtering and sending; a reset handled while
the read is in flight is still handled once (the `handled` set is filled before the await). When `cardsOf` rejects or
takes longer than 2 s (the route gate's read bound), log `reset list: cards of <manager> not read fresh: <error>` and
send from the last cards `cardsOf` returned for that manager (none yet: send no list). After the await, a disposed
module or a manager no longer known sends nothing. The wiring (07) passes a `cardsOf` that refreshes the manager's
ledgers first.

## Tests

- `card-moves.test.ts`: `cardMovesOf_MapsEachEvent` → `cardChangesOf_MapsEachEvent ($case)`, one row per event,
  two cards per row; `formWithUser {open: false}` gives `workerForm` null and no `stage` change; `closed` ends both.
- `form-card-waits.test.ts`: with a fake `CardWants` recording calls: `changed_SetsAndClearsAnswerWaits` rows (open,
  heading change, closed, another manager's round on the same card keeps it, a card whose first round closes while a
  second names it carries the second's heading, a non-manager row's round ignored); `forget_EndsWantsNoOtherRoundHolds`;
  `reconcile_EndsWantsNoRoundHolds`; delete `changed_AFailedApplyIsLoggedAndTheRecordAdvances` and the "card already
  waits review" row (review is its own kind now).
- `route-gate.test.ts`: `handler_BlocksTwiceThenMarksUnrouted` asserts the `setWaits` call;
  `handler_ClearsTheMarkOfARoutedCard` rows: routed (cleared), closed (cleared), a wanted card absent from the read
  (kept), still captured (kept), a card marked this stop (kept).
- `completion-notice.test.ts`: `result_InstallCardOnlyForAnOpenCard` → `result_OpensTheInstallCardAfterTheNotice
  ($case)`: notice posted before the install event; install outcome `written` (no log), `unchanged`, `refused`,
  `failed`, `not-yet` (log text asserted); no install item (no event); a throwing `post` still sends the event; an
  install event that never resolves leaves `result` resolved; `result_PostsForTheClosingCards` keeps its rows.
- `reset-list.test.ts`: `reset_ParkedUntilReset_SendsOneListToTheManager` with an async `cardsOf` whose read differs
  from a stale one (the fresh one is listed); `snapshot_LateTimer_HandlesThePassedResetOnce` with a slow `cardsOf`;
  new `reset_FreshReadFails ($case)`: a rejecting `cardsOf` and one past 2 s send the last cards with the log line; no
  earlier cards sends nothing; dispose during the read sends nothing.

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `card-moves.ts` exports `cardMovesOf(event, cards)` for `cardChangesOf` to replace | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/card-moves.ts` 17–22 |
| `BoardEvent` has members `turnStarted`, `stageHeld`, `stageReleased`, `sentBack`, `formWithUser {open}`, `result {text, pushed}`, `closed` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/card-moves.ts` 5–12 |
| today's per-event moves match the mapping the task restates (start; review set/clear; sentBack clear then start; answer set/clear on `open`; close with text as evidence only when pushed; closed nothing) | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/card-moves.ts` 33–56 |
| `isFormWithUser` exists in `card-moves.ts` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/card-moves.ts` 25–31 |
| `FormCardWaitsDeps` holds `isManager`, `initiative`, `board`, `log` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/form-card-waits.ts` 7–12 |
| `form-card-waits.ts` keeps `roundsByRow` and a `targetOf` card → heading (first round naming it) | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/form-card-waits.ts` 31, 91–106 |
| `applied`, `adoptApplied`, `movesTo`, `waitsIsOurs`, and `reconcile`'s `linked`/`kept` params exist to remove | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/form-card-waits.ts` 17–24, 33, 108–160 |
| `RoundCards` carries `heading` and `cards` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/forms/contract.ts` 997–1001 |
| `RouteGateDeps` has `board`, `settled`, `cards` (fresh read after `settled`) | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/route-gate.ts` 29–38, 69–72 |
| route gate marks with `UNROUTED_WAITS` and has a `clearMovesOf` to replace | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/route-gate.ts` 109–115, 159–169 |
| `blocking` skips `card.unrouted`; `Initiative.unrouted` exists | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/route-gate.ts` 87–89; `src/plugins/managers/contract.ts` 151 |
| `UNROUTED_WAITS` is kind `input`, a `HeldWaitsKind` the wants accept | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/contract.ts` 101–104; plan.md § File Structure `HeldWaitsKind` |
| nudge counts, streaks and deadline exist to keep unchanged | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/route-gate.ts` 18–22, 51–67 |
| `CompletionNoticeDeps` has `board` and `initiative` (labels and the `isSourceOpen` read) | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/completion-notice.ts` 15–22, 47–52 |
| `CompletionNotice.result(workerRow, { text, managerRow, cards })` signature exists | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/completion-notice.ts` 25–35 |
| the notice posts and marks before the install write | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/completion-notice.ts` 59–80 |
| `ResetListDeps.cardsOf` is sync today and `sendList` reads it before filtering | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/reset-list.ts` 24, 162–163 |
| the `handled` set is filled before `sendList` runs | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/reset-list.ts` 176–184 |
| test `cardMovesOf_MapsEachEvent ($case)` exists, as a table | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/card-moves.test.ts` 20, 117 |
| tests `changed_SetsAndClearsAnswerWaits` and `changed_AFailedApplyIsLoggedAndTheRecordAdvances` exist | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/form-card-waits.test.ts` 201, 218 |
| tests `handler_BlocksTwiceThenMarksUnrouted` and `handler_ClearsTheMarkOfARoutedCard` exist | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/route-gate.test.ts` 92, 193 (the latter a plain `it`, to become a table) |
| tests `result_InstallCardOnlyForAnOpenCard` and `result_PostsForTheClosingCards` (with rows) exist | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/completion-notice.test.ts` 142, 214 |
| tests `reset_ParkedUntilReset_SendsOneListToTheManager` and `snapshot_LateTimer_HandlesThePassedResetOnce` exist | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/reset-list.test.ts` 166, 367 |
| the five modules' only callers outside their own tests are `start.ts`/`start.test.ts` (typecheck Done-when) | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 73–132, 970, 1510–1538, 1637, 1803, 1830; `start.test.ts` 92, 101 import only `completionText`, `ROUTE_GATE_HOOK` |
| `CardWants`, `WaitsSource` (`managerForm`/`workerForm`/`stage`/`routeGate`), `setWaits`, `cardsWaitedBy` | plan | sibling | holds | `04-card-wants-and-sync.md` Produces; plan.md § File Structure `card-wants.ts` |
| `CardSync.event(move: CardEvent): Promise<WriteOutcome>` and `CardEvent` = start/close/install | plan | sibling | holds | `04-card-wants-and-sync.md` Produces; plan.md § File Structure `card-sync.ts` |
| `CardMove`, `WriteOutcome`, `isUnroutedWaits` (one entry), `Initiative.waits` list, `CardWaits` | plan | sibling | holds | `03-board-writer-runner.md` Produces; plan.md § File Structure `contract.ts`, `board-writer.ts` |
| 07 passes `completionNotice.result` only the `written` cards | plan | sibling | holds | `07-wire-the-sync.md` 44–45 |
| 07 passes a `cardsOf` that refreshes the manager's ledgers first | plan | sibling | holds | `07-wire-the-sync.md` 47 |
| 07 calls `formCardWaits.reconcile(rounds)` with one argument and consumes `cardChangesOf`/`CardChange` | plan | sibling | holds | `07-wire-the-sync.md` 14–15, 36, 46 |
| 06 lists the read-side files whose typecheck errors are allowed | plan | sibling | holds | `06-waits-list-read-side.md` Files 9–14 |
| form 1797349114 notices: sources keep no record of what they sent; Finished notice and install card follow the close outcome; reset list waits for a fresh read | world | world | holds | `~/.agents/wigley-forms/rounds/1797349114-aca3f4ff.json` notices 2, 6, 7 |
| H9 is the reset list's fresh read | plan | sibling | holds | plan.md 90–91; `docs/features/managers/design.md` 247, 385–395 |

## Proof
