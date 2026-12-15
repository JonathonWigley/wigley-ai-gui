# 07 — Wire the sync into the managers part

Status: not started
Type: Task
Rung: deep · rewires the part's start, restore and result handling across async events, restarts and renumbers
Wave: 4 · Depends on: 04, 05, 06 (06: the typecheck is first green here, over 06's read-side types)
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/start.test.ts` ·
           delete `src/plugins/managers/main/card-links.ts` · delete `src/plugins/managers/main/card-links.test.ts` ·
           modify `src/plugins/managers/main/capture.ts` (only if it types its board dep on the writer's removed `apply`; it keeps `capture`) ·
           modify `CHANGELOG.md`
Trees:     wigley-ai-gui@board-card-link
Consumes:  `createBoardWriter` ← 03 · `createCardSync`, `CardWants`, `CardSync` ← 04 · `cardChangesOf`, `CardChange`,
           `FormCardWaits.reconcile(rounds)`, `CompletionNotice.result`, async `cardsOf` ← 05
Produces:  the wiring; no new export
Decisions: the app never decides a write from its read — `closedByThisRun`, `formsWithUser` and the closing filter's
           `open` read go (H6) · a parked card's pushed result closes it and posts Finished (form 1797348358 Q5) ·
           the closing filter's row check stays: it reads the app's own wants (`rowsOf`), not the ledger
Done when: `npm run typecheck` green over the repo; `start.test.ts` and every test file of 03–06 pass (npm test script,
           filtered to the managers and mailbox plugins); `npm run selftest -- --plugin managers` (or the filtered form
           AGENTS.md § Tests names) green
Commit:    one commit for the group

## What changes in start.ts

- **Construction** (around lines 861-896 today): `createBoardWriter({processes, renumberSeqOf: (ledger) =>
  store.loadedRenamedSeq()[ledger] ?? null, log})`; `const cards = createCardSync({writer, store, managerOf, mailbox,
  log})`, where `managerOf(card)` is the manager row that owns the card's ledger, from the same `ledgerByRow` the
  publish uses (null when none). Every `cardLinks.*` call becomes `cards.*` (`link`, `cardsOf`, `rowsOf`, `forget`,
  `restore`). The watch's `renamed` dep calls `cards.rename`.
- **Reads.** In the watch's `changed` callback, after `initiatives = snapshot`, call `cards.read((card) =>
  initiativeOf(snapshot, card))`.
- **Start of sync.** In the `firstBasesSet` step, `cards.restore(isOpenRow)` as `cardLinks.restore` was; in
  `settleFirstShows`'s queued step, after `reconcileFormCardWaits()`, call `cards.start()`.
- **moveCards** → `changeCards(rowId, event)`: for each `CardChange` of `cardChangesOf(event, workerCardsOf(rowId))`,
  `wants` → `cards.setWaits(source, card, waits)`, `event` → `void cards.event(move)`. `closedByThisRun` goes.
- **followFormWithUser**: computes `open` and calls `changeCards(rowId, {kind: 'formWithUser', open})` every time;
  `formsWithUser` goes (setting the same want twice changes nothing).
- **flowReviews**: keeps its map for `setBases`'s change check; its review event goes through `changeCards`.
- **linkLaunchCards**: `cards.link`, then `changeCards(rowId, {kind: 'turnStarted'})`.
- **Worker close**: `changeCards(closed)` then `cards.forget(sessionId)`.
- **resultHeard**: `closing` keeps only the row check (`cards.rowsOf(card)` all this worker or gone). For each closing
  card `await cards.event({card, kind: 'close', evidence: text})` (in order); `written` ones go to
  `completionNotice.result(workerRow, {text, managerRow, cards: written})` when any; nothing else posts.
- **reconcileFormCardWaits**: `followFormWithUser` for each real worker, then `formCardWaits.reconcile(formsCards.all())`.
- **Reset list's `cardsOf`**: `async (managerId) => { await initiativesWatch.refresh(ledgersOf(managerId)); return
  initiativesByRow(initiatives, real, [...rows.all().values()], moving)[managerId] ?? []; }`, with `ledgersOf` the
  manager's ledgers as the route gate's `cards` dep finds them (lines 1510-1524 today; lift that lookup into one helper
  both use).
- **Disposal**: `cards.dispose()` before `writer.dispose()`.
- `createCompletionNotice`, `createFormCardWaits`, `createRouteGate` get their 05 deps (`sync: cards`, `wants: cards`).

## CHANGELOG.md (`## Unreleased`)

One entry under the managers lines, in the file's voice: the app's card writes now let intake decide each one, so a
worker's card link, a waits change, a close, an install card or the reset list no longer goes missing when the board's
last read lags; a card shows every reason it waits on in Needs you; a write intake refuses for good reaches the manager
as a message. A note that the app needs the matching intake from the `ai` repo.

## Tests (start.test.ts)

`boardWiring_MovesCards: $given` keeps its rows with the expected writes now `write` calls on a fake writer that
returns scripted outcomes, and gains rows:

- `a link sent while the read still shows the card captured` — the link is sent at once; the read lags; the next read
  that lacks the row sends it again; the outcome `unchanged` sends nothing more. (H1, the reported bug)
- `a launch whose link comes back not-yet` — held; sent again when a read shows the card's `updated` changed.
- `a pushed result for a parked card` — close sent, `written`, the notice posts.
- `a pushed result for a card already closed` → its outcome `unchanged`: no notice, no install.
- `a pushed result whose close is refused` (dropped card) — one `card-refused` to the manager, no notice.
- `two pushed results in a row, with no ledger re-read between` — the second close is `unchanged`; one notice.
- `a renumber read after a link` — the wants follow it; a later write names the new id.
- `the reset list after a manager reopened a parked card` — the refresh runs before the list is read.

Delete rows that pinned the skip or the overlay; `renamedIds_ReachTheCardLinks` → `renamedIds_ReachTheCardWants`.

## Premises

## Proof
