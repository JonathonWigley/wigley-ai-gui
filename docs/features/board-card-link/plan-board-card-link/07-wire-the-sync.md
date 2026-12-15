# 07 — Wire the sync into the managers part

Status: not started
Type: Task
Rung: deep · rewires the part's start, restore and result handling across async events, restarts and renumbers
Wave: 4 · Depends on: 04, 05, 06 (06: the typecheck is first green here, over 06's read-side types)
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/start.test.ts` ·
           delete `src/plugins/managers/main/card-links.ts` · delete `src/plugins/managers/main/card-links.test.ts` ·
           modify `src/plugins/managers/main/selftest-fixture.ts` (its stand-in `intake`'s write branch) ·
           modify `CHANGELOG.md`
Trees:     wigley-ai-gui@board-card-link
Consumes:  `createBoardWriter` ← 03 · `createCardSync`, `CardWants`, `CardSync` ← 04 · `cardChangesOf`, `CardChange`,
           `FormCardWaits.reconcile(rounds)`, `CompletionNotice.result`, async `cardsOf` ← 05
Produces:  the wiring; no new export
Decisions: the app never decides a write from its read — `closedByThisRun`, `formsWithUser` and the closing filter's
           `open` read go (H6) · a parked card's pushed result closes it and posts Finished (form 1797348358 Q5) ·
           the closing filter's row check stays: it reads the app's own wants (`rowsOf`), not the ledger · a later
           `start` or want on a card the result closed is refused and logged by the sync with no message (04) · a
           result's closes go out together and its notice covers the ones `written` (a close written only after a
           `not-yet` gets no notice; the sync logs it) · `capture.ts` stays as is (it types its dep as
           `Pick<BoardWriter, 'capture'>`)
Done when: `npm run typecheck` green over the repo; `start.test.ts` and every test file of 03–06 pass (npm test script,
           filtered to the managers and mailbox plugins); `npm run selftest -- --plugin managers` (or the filtered form
           AGENTS.md § Tests names) green
Commit:    one commit for the group

## What changes in start.ts

- **Construction** (around lines 861-896 today): `createBoardWriter({processes, renumberSeqOf: (ledger) =>
  store.loadedRenamedSeq()[ledger] ?? null, log})`; `const cardSync = createCardSync({writer, store, managerOf,
  mailbox, log})` — named `cardSync`, since `resultHeard` and the `chat.sessionOpened` handler hold locals named
  `cards`. `managerOf(card)`: the row id of the one real manager (over `real`, with `listedInitiatives` and `moving`,
  as the board writes act on the real state only) whose ledgers hold the card's ledger; null when none or more than
  one does. Every `cardLinks.*` call becomes `cardSync.*` (`link`, `cardsOf`, `rowsOf`, `forget`, `restore`). The
  watch's `renamed` dep calls `cardSync.rename`.
- **Reads.** In the watch's `changed` callback, after `initiatives = snapshot` and only for a `listed` snapshot, call
  `cardSync.read((card) => initiativeOf(snapshot, card) ?? undefined)`.
- **Start of sync.** In the `firstBasesSet` step, `cardSync.restore(isOpenRow)` as `cardLinks.restore` was; in
  `settleFirstShows`'s queued step, after `reconcileFormCardWaits()`, call `cardSync.start()`. Events before it are
  held by the sync (04); if the first list never succeeds, no write goes out until it does.
- **moveCards** → `changeCards(rowId, event)`: for each `CardChange` of `cardChangesOf(event, workerCardsOf(rowId))`,
  `wants` → `cardSync.setWaits(source, card, waits)`, `event` → `void cardSync.event(move)`. `closedByThisRun` goes.
- **followFormWithUser**: computes `open` and calls `changeCards(rowId, {kind: 'formWithUser', open})` every time;
  `formsWithUser` goes (an equal want changes nothing, 04).
- **flowReviews**: keeps its map for `setBases`'s change check; its review event goes through `changeCards`.
- **linkLaunchCards**: `cardSync.link`, then `changeCards(rowId, {kind: 'turnStarted'})`.
- **Worker close**: `changeCards(closed)` (ends the worker's `workerForm` and `stage` wants, 05) then
  `cardSync.forget(sessionId)`.
- **resultHeard**: `closing` keeps only the row check (`cardSync.rowsOf(card)` all this worker or gone). Send every
  closing card's `cardSync.event({card, kind: 'close', evidence: text})` at once and await them together (the writer's
  queue still runs them in call order); after the await, return when the part is stopped; the `written` ones go to
  `completionNotice.result(workerRow, {text, managerRow, cards: written})` when any; nothing else posts.
- **reconcileFormCardWaits**: `followFormWithUser` for each real worker; `setWaits('workerForm', card, null)` for each
  of `cardSync.cardsWaitedBy('workerForm')` that no real worker with a form with the user holds; set each held flow's
  `stage` want from its current review and end the `stage` wants no held flow backs; then
  `formCardWaits.reconcile(formsCards.all())`.
- **One helper for a manager's ledgers.** The route gate's `cards` dep (lines 1510-1524 today) and the reset list share
  one helper, `domainLedgersOf(managerId)`, built on the existing `realDomainsOf` (lines 636-637); `ledgersOf` is
  taken (imported from `initiatives-watch`). Both callers return `[]` for a manager with no ledgers before any
  refresh, and both read the snapshot `initiativesWatch.refresh` returns, not the closure's `initiatives`.
- **Reset list's `cardsOf`**: `async (managerId) => { const ledgers = domainLedgersOf(managerId); if (ledgers.length
  === 0) return []; const snapshot = await initiativesWatch.refresh(ledgers); return initiativesByRow(snapshot, real,
  [...rows.all().values()], moving)[managerId] ?? []; }`.
- **Disposal**: `cardSync.dispose()` before `writer.dispose()`.
- `createCompletionNotice`, `createFormCardWaits`, `createRouteGate` get their 05 deps (`sync: cardSync`, `wants:
  cardSync`).
- Prose that goes untrue: the file's header comment on what `managers.json` holds (now the wants).

## selftest-fixture.ts

The stand-in `intake`'s write branch (`update`, `close`, `link`, `unlink`, `add`) prints the version 1 outcome line
of the intake README § Output, The write's outcome (`written`, the ledger folder, the id, the event name), and
`capture` prints it with the new id in place of `I<n> add`. 06 already moved its show to version 3.

## CHANGELOG.md (`## Unreleased`)

Three lines in the file's voice, one per user-visible change, under the root AGENTS.md's headings:

- `### Fixed`: a worker's card link, a waits change, a close, an install card and the reset list no longer go missing
  when the board's last read lags: intake decides each card write.
- `### Changed`: a card in Needs you shows every reason it waits on.
- `### Added`: a card write intake refuses for good reaches the manager as a message.

The rollout note (the app needs the matching intake from the `ai` repo) goes in the commit message.

## Tests (start.test.ts)

The seam: the real board writer over the scripted fake processes, as every neighbouring test runs. Add a helper that
scripts each expected write's args with its `--json` outcome line (`FakeProcesses.script` matches exact args, a later
script for the same args replaces the earlier one, and an unscripted run rejects, which the writer turns into
`failed`, resent at the next read — so a row whose outcome changes between steps re-scripts between them). Rewrite the
argv helpers (`startArgs`, `waitsArgs`, `closeArgs`; `clearArgs` becomes `--clear-waits <kind>`), each ending
`--since-renumber <seq>` when a seq is held, then `--json`; the file's `version: 2` shows become version 3 with list
`waits`, and its `waits: null` factories `[]`; `savedCards` reads the `wants` field; the install row's order becomes
the close, then the install `add`.

`boardWiring_MovesCards: $given` keeps its rows with the new argv and outcomes, changes in place the rows that pinned
the skip, and gains rows:

- `a link sent while the read still shows the card captured` — the link is sent at once; the read lags; the next read
  that lacks the row sends it again; the outcome `unchanged` sends nothing more. (H1, the reported bug)
- `a launch whose link comes back not-yet` — held; sent again when a read shows the card's `updated` changed.
- `a launch whose link is refused` — one `card-refused` to the manager; none when no manager owns the ledger.
- `a pushed result for a parked card` — close sent, `written`, the notice posts.
- `a pushed result for a card already closed` (existing row, changed in place) → its outcome `unchanged`: no notice, no
  install.
- `a pushed result whose close is refused` (dropped card) — one `card-refused` to the manager, no notice.
- `two pushed results in a row, with no ledger re-read between` (existing row, changed in place) — the second close is
  `unchanged`; one notice.
- `a result over two cards, one not-yet` — the written card's notice posts without waiting on the other.
- `a result before the first list` — held; the close goes at `cardSync.start()`.
- `a turn starts after the card was closed` — the `start` is refused, logged, no message.
- `a form read open twice` — one `--waits answer` write.
- `a failed write` — resent at the next read.
- `a worker closes with its form open` — its `workerForm` want ends: one `--clear-waits answer`; then the unlink.
- `a renumber read after a link` — the wants follow it; a later write names the new id.
- `the reset list after a manager reopened a parked card` — the refresh runs before the list is read, and the list
  holds the fresh card.

`boardWiring_StartReconcilesFormWaits`: `no form behind the waits` now expects a `--clear-waits answer` after
`start()` (the whole-truth rule), and nothing before it; a row where a `stage` want saved before a restart has no held
flow behind it ends with a `--clear-waits review`. `RowCloseForgets_*` keep their rows with the new argv.
`renamedIds_ReachTheCardLinks` → `renamedIds_ReachTheCardWants`; `watch_WaitsForTheLoadAndRestore` writes the `wants`
field; `dispose_StopsTheWriterLast` records the sync's dispose too and pins `[…, 'cardSync', 'writer']`. Delete rows
that pinned the overlay, and rewrite the `boardWiring_MovesCards` "Breaks if" comment.

## Premises

## Proof
