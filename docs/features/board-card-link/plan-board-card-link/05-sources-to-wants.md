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
Consumes:  `CardWants`, `WaitsSource`, `CardSync`, `CardEvent` ← 04 · `CardMove`, `WriteOutcome`, `isUnroutedWaits`
           (one entry), `Initiative.waits` list ← 03
Produces:  `cardChangesOf(event: BoardEvent, cards: readonly CardId[]): CardChange[]` and
           `type CardChange = { kind: 'wants'; source: 'workerForm' | 'stage'; card: CardId; waits: CardWaits | null }
           | { kind: 'event'; move: CardEvent }` in `card-moves.ts` (replaces `cardMovesOf`) ·
           `FormCardWaits.reconcile(rounds: ReadonlyMap<string, readonly RoundCards[]>): void` ·
           `CompletionNotice.result(workerRow, { text, managerRow, cards }): Promise<void>` where `cards` are the cards
           whose close came back `written` · `ResetListDeps.cardsOf(managerId): Promise<readonly Initiative[]>`
Decisions: each source sets and clears only its own want and keeps no record of what it sent (form 1797349114 notices)
           · the install card follows the close outcome, and the notice posts only for `written` closes · the reset list
           reads fresh before it sends (H9)
Done when: the five test files pass (npm test script, filtered); typecheck errors only in `start.ts`/`start.test.ts`
           and the files 06 lists
Commit:    one commit for the group

## Each module

**card-moves.ts.** `BoardEvent` keeps its members. `cardChangesOf` per card: `turnStarted` → event `start`;
`stageHeld` → wants `stage` `{kind: 'review', text: null}`; `stageReleased` → wants `stage` null; `sentBack` → wants
`stage` null, then event `start`; `formWithUser` → wants `workerForm` `{kind: 'answer', text: null}` when open, null
when not; `result` pushed → event `close` with the text as evidence; unpushed and `closed` → nothing.
`isFormWithUser` stays.

**form-card-waits.ts.** Deps: `isManager`, `wants: Pick<CardWants, 'setWaits' | 'cardsWaitedBy'>`, `log`; `initiative`
and `board` go. It keeps `roundsByRow` (the input it derives from), and its target map card → heading (`targetOf`,
unchanged). `changed`/`forget` recompute the target and call `setWaits('managerForm', card, {kind: 'answer', text:
heading})` for each target card and `setWaits('managerForm', card, null)` for each of `cardsWaitedBy('managerForm')`
not in the target. `reconcile(rounds)` replaces `roundsByRow` with every manager row's rounds and does the same.
`applied`, `adoptApplied`, `movesTo`'s read and `waitsIsOurs` go — the worker form's own `answer` is the `workerForm`
source now, so `linked`/`kept` go too.

**route-gate.ts.** Deps: `board` → `wants: Pick<CardWants, 'setWaits' | 'cardsWaitedBy'>`. The judge's fresh read
(`deps.cards`, after `settled`) stays the gate's input. A mark is `setWaits('routeGate', card.id, UNROUTED_WAITS)`.
`clearMovesOf` becomes: for each of `cardsWaitedBy('routeGate')` in this row's read that is not `captured` (or absent
from the read of the row's ledgers), `setWaits('routeGate', card, null)`. `blocking` still skips `card.unrouted`.
Nudge counts, streaks and the deadline are unchanged.

**completion-notice.ts.** Deps: `board` → `sync: Pick<CardSync, 'event'>`; `initiative` stays only for labels.
`result` runs only on the cards whose close came back `written` (the wiring, 07, passes those). The `isSourceOpen`
read goes: the install card is the result's install item whenever there is one. Order: post the notice and mark the
manager, then `await sync.event({card: firstCard, kind: 'install', text})`; a non-`written` install outcome is logged
(`completion notice: install card for <card> <outcome kind>`), and posts nothing more.

**reset-list.ts.** `cardsOf` becomes async; `sendList` awaits it before filtering and sending; a reset handled while
the read is in flight is still handled once (the `handled` set is filled before the await). The wiring (07) passes a
`cardsOf` that refreshes the manager's ledgers first.

## Tests

- `card-moves.test.ts`: `cardMovesOf_MapsEachEvent` → `cardChangesOf_MapsEachEvent ($case)`, one row per event,
  two cards per row.
- `form-card-waits.test.ts`: with a fake `CardWants` recording calls: `changed_SetsAndClearsAnswerWaits` rows
  (open, heading change, closed, another manager's round on the same card keeps it); `reconcile_EndsWantsNoRoundHolds`;
  delete `changed_AFailedApplyIsLoggedAndTheRecordAdvances` (no writes here now).
- `route-gate.test.ts`: `handler_BlocksTwiceThenMarksUnrouted` asserts the `setWaits` call;
  `handler_ClearsTheMarkOfARoutedCard` rows: routed, closed, missing from the read, still captured (kept).
- `completion-notice.test.ts`: `result_InstallCardOnlyForAnOpenCard` → `result_OpensTheInstallCardAfterTheNotice
  ($case)`: notice posted before the install event, install outcome not written logged; `result_PostsForTheClosingCards`
  keeps its rows.
- `reset-list.test.ts`: `reset_ParkedUntilReset_SendsOneListToTheManager` with an async `cardsOf` whose read differs
  from a stale one (the fresh one is listed); `snapshot_LateTimer_HandlesThePassedResetOnce` with a slow `cardsOf`.

## Premises

## Proof
