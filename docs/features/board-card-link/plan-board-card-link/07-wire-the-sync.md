# 07 — Wire the sync into the managers part

Status: done
Type: Task
Rung: deep · rewires the part's start, restore and result handling across async events, restarts and renumbers
Wave: 4 · Depends on: 04, 05, 06 (06: the typecheck is first green here, over 06's read-side types)
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/start.test.ts` ·
           delete `src/plugins/managers/main/card-links.ts` · delete `src/plugins/managers/main/card-links.test.ts` ·
           modify `src/plugins/managers/main/selftest-fixture.ts` (its stand-in `intake`'s write branch) ·
           modify `CHANGELOG.md`
Trees:     wigley-ai-gui@board-card-link · ai@board-card-link (read only: the intake README's outcome line)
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
  `cardSync.read(snapshot.ledgers.flatMap(({ initiatives }) => initiatives))` (the read takes every item, so the
  whole-truth rule reaches cards no want names: Run log ruling after 04).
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
flow behind it ends with a `--clear-waits review`. `boardWiring_RowCloseForgets_*` keep their rows with the new argv.
`renamedIds_ReachTheCardLinks` → `renamedIds_ReachTheCardWants`; `watch_WaitsForTheLoadAndRestore` writes the `wants`
field; `dispose_StopsTheWriterLast` records the sync's dispose too and pins `[…, 'cardSync', 'writer']`. Delete rows
that pinned the overlay, and rewrite the `boardWiring_MovesCards` "Breaks if" comment.

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `start.ts` builds the board writer and card links around lines 861–896 | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 861–896 (`createBoardWriter` 862, `createCardLinks` 868, watch 880–896); file unchanged since ccde61267 |
| the saved renumber seq is read as `store.loadedRenamedSeq()[ledger] ?? null` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 887; `src/plugins/managers/main/managers-store.ts` 64 |
| the watch has a `renamed` dep to repoint at `cardSync.rename` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 885; `src/plugins/managers/main/initiatives-watch.ts` 129 |
| `resultHeard` and the `chat.sessionOpened` handler hold locals named `cards` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 1383 (destructured), 1606 |
| `real`, `listedInitiatives` and `moving` exist for `managerOf`, and `ledgerByRow` maps a manager row to its ledgers | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 295, 466, 490; `src/plugins/managers/main/initiatives-watch.ts` 644–667 |
| a card id names its ledger (for `managerOf`) | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/contract.ts` 49–57 (`cardIdOf` 49, `cardRefOf` 54); 05's edits to the file start at 59 |
| the `cardLinks` calls to replace are `link`, `cardsOf`, `rowsOf`, `forget`, `restore` (plus rename via the writer) | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 865, 960, 1376, 1424, 1606, 1621, 1795, 1864; `src/plugins/managers/main/card-links.ts` 16–21 |
| the watch's `changed` callback sets `initiatives = snapshot` and branches on `snapshot.listed` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 897–921 |
| a listed snapshot's `ledgers` each carry `initiatives: readonly Initiative[]`, for `snapshot.ledgers.flatMap(({ initiatives }) => initiatives)` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 40–45 (`LedgerInitiatives.initiatives`), 49–57 (`InitiativesSnapshot.ledgers`, `listed`) |
| `initiativeOf(snapshot, card)` returns `Initiative \| null` (still used by the completion notice's `initiative` dep) | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 625–635; `src/plugins/managers/main/completion-notice.ts` 16 |
| the `firstBasesSet` step calls `cardLinks.restore(isOpenRow)` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 1851–1868 (call at 1864) |
| `settleFirstShows`'s queued step runs `reconcileFormCardWaits()` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 1810–1827 |
| `moveCards`, `closedByThisRun`, `workerCardsOf` exist | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 957–972 |
| `followFormWithUser` computes `open` and keeps `formsWithUser` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 976–987, 1749, 1797 |
| `flowReviews` map feeds `setBases`'s change check, and its review event goes through `moveCards` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 995–1013, 201 (`reviewEventOf`) |
| `linkLaunchCards` links then sends `turnStarted` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 1365–1378 |
| a worker's close moves `closed` then forgets the row's cards | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 1423–1424 |
| `resultHeard`'s closing filter has the `closedByThisRun`, `open` read and row check; the notice is awaited before the close write | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 1617–1637 |
| a parked card counts as not open today, so its result skips the close | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 1620 (`open !== false`) |
| `reconcileFormCardWaits` walks every real worker and calls `formCardWaits.reconcile(formsCards.all(), linked, kept)` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 1790–1804 |
| flows expose their current review (`flows.all()`, `flow.review`) for the `stage` want | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 996–1002 |
| the route gate's `cards` dep sits at lines 1510–1524 and reads `initiativesWatch.refresh(ledgers)` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 1510–1524; `src/plugins/managers/main/initiatives-watch.ts` 82 |
| `realDomainsOf` exists at lines 636–637 | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 636–637 |
| `ledgersOf` is taken, imported from `initiatives-watch` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 96; `src/plugins/managers/main/initiatives-watch.ts` 693 |
| the reset list's `cardsOf` reads `initiativesByRow(initiatives, real, [...rows.all().values()], moving)[managerId]` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 1828–1836; `src/plugins/managers/main/initiatives-watch.ts` 672 |
| disposal calls `writer.dispose()` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 2014 |
| completion notice, form card waits and route gate take `board: writer` today | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 1525, 1535, 1541 (form card waits also gets `initiative` 1540 and `log` 1542 today) |
| the part's `mailbox` is `MailboxMainExports`, as `sendEvent` and `createCardSync` take it | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/mailbox/contract.ts` 385–391 (shifted by 04's `card-refused` lines); `src/plugins/managers/main/send-event.ts` 7–9; `src/plugins/managers/main/card-sync.ts` 53; `src/plugins/managers/main/start.ts` 281 |
| the mailbox knows a `card-refused` event kind and data, with a policy | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/mailbox/contract.ts` 37, 207–215; `src/plugins/mailbox/main/policy.ts` 28 |
| the file's header comment says what `managers.json` holds | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.ts` 236–237 |
| `capture.ts` types its dep as `Pick<BoardWriter, 'capture'>` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/capture.ts` 15 |
| `card-links.ts` and `card-links.test.ts` exist to delete | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/card-links.ts`, `src/plugins/managers/main/card-links.test.ts` (ls-tree at c434c1907) |
| the selftest fixture's stand-in `intake` has a write branch over `update`, `close`, `link`, `unlink`, `add`, and `capture` prints `I<n> add` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/selftest-fixture.ts` 64–67, 77 (`WRITE_COMMANDS` also holds `capture`, `relay`, `pick`, `park`), 101–107 |
| 06 moved the fixture's show to version 3 | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/selftest-fixture.ts` 64, 97 (`"version": 3`) |
| the intake README § Output, The write's outcome gives a version 1 outcome line (`written`, ledger folder, id, event name) | ai@board-card-link | tree | holds | `wigley-agents/tools/intake/README.md` 274–290 at d6c04a64e: `{"version": 1, "outcome": "written", "ledger": …, "id": …, "events": [...], "reasons": []}`; `events` is a list of event names |
| `CHANGELOG.md` has `## Unreleased`, entries under `### Added`/`### Changed`/`### Fixed` | wigley-ai-gui@board-card-link | tree | holds | `CHANGELOG.md` 1–8; `AGENTS.md` 1503–1505 |
| `npm run typecheck`, `npm test` (vitest) and `npm run selftest -- --plugin managers` exist | wigley-ai-gui@board-card-link | tree | holds | `package.json` 15, 22, 23; `AGENTS.md` 1603 |
| `FakeProcesses.script` matches exact args, a later script replaces the earlier, an unscripted run rejects | wigley-ai-gui@board-card-link | tree | holds | `src/shared/fake-processes.ts` 147–174 |
| `start.test.ts` has argv helpers `startArgs`, `waitsArgs`, `closeArgs`, `clearArgs` (`--waits none`) and `savedCards` reading `cards` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.test.ts` 1278–1338 |
| `start.test.ts` holds `version: 2` shows and a `waits: null` factory | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.test.ts` 983, 1068, 1231, 1441; 5713 |
| the install row writes the install `add` before the close today | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.test.ts` 4700–4737 |
| tests `boardWiring_MovesCards: $given` (with a "Breaks if" comment), its rows `two pushed results in a row, with no ledger re-read between` and `a pushed result for a card already closed` exist | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.test.ts` 4565–4568, 4755, 4772, 4924 |
| tests `boardWiring_StartReconcilesFormWaits` with row `no form behind the waits` expecting `clearArgs`, `RowCloseForgets_*`, `dispose_StopsTheWriterLast` pinning `['resetList','initiativesWatch','writer']`, `watch_WaitsForTheLoadAndRestore`, `renamedIds_ReachTheCardLinks` exist | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/start.test.ts` 4994, 5034 (named `boardWiring_RowCloseForgets_*`), 5065–5074, 5095–5106, 5114, 5208 |
| `createBoardWriter({processes, renumberSeqOf, log})`, `BoardWriter.capture` kept, writer queue in call order | plan | sibling | holds | `03-board-writer-runner.md` Produces; in the tree: `src/plugins/managers/main/board-writer.ts` 48, 59–63 |
| intake argv `--clear-waits <kind>`, `--since-renumber <seq>`, `--json` on the app's writes | plan | sibling | holds | `03-board-writer-runner.md` 19, 40–41; `01-intake-write-outcomes.md` Produces; `02-intake-waits-per-kind.md` Produces; intake README 135 at ai d6c04a64e |
| `createCardSync({writer, store, managerOf, mailbox, log})` returning `CardSync & CardWants & Disposable` with `link`, `cardsOf`, `rowsOf`, `forget`, `restore`, `rename`, `setWaits`, `cardsWaitedBy`, `event`, `read`, `start`, `dispose` | plan | sibling | holds | `04-card-wants-and-sync.md` Produces; in the tree: `src/plugins/managers/main/card-sync.ts` 21–27, 49–55; `src/plugins/managers/main/card-wants.ts` 23–31 |
| `CardSync.read` takes `readonly Initiative[]`, every item of a listed snapshot (Run log ruling after 04) | plan | sibling | holds | plan.md Run log § Contract changes (04 → 07); `src/plugins/managers/main/card-sync.ts` 23–24 |
| `CardSync.event` takes a `CardEvent` (`start`, `close`, `install`), the type `CardChange`'s `event` move carries | plan | sibling | holds | `src/plugins/managers/main/card-sync.ts` 15–22; `src/plugins/managers/main/card-moves.ts` 16–23 |
| `WaitsSource` names `workerForm` and `stage` for `setWaits` and `cardsWaitedBy` | plan | sibling | holds | `src/plugins/managers/main/card-wants.ts` 14–20 |
| the sync holds events sent before `start()` | plan | sibling | holds | `04-card-wants-and-sync.md` § Sync, first bullet; `src/plugins/managers/main/card-sync.ts` 20 |
| a later `start` or want on a closed card is refused and logged by the sync with no message | plan | sibling | holds | `04-card-wants-and-sync.md` § Sync, Outcomes and `event` (refused `start`, `waits`, `clearWaits` logged, no message) |
| `managers.json`'s `wants` field replaces `cards` (for `savedCards` and the watch test) | plan | sibling | holds | `04-card-wants-and-sync.md` Decisions and § Store; `src/plugins/managers/main/managers-store.ts` 61–62 (`loadedWants`, `saveWants`) |
| `cardChangesOf(event, cards)`, `CardChange` (`wants` with `source`, `event` with `move`); `closed` ends `workerForm` and `stage` wants | plan | sibling | holds | `05-sources-to-wants.md` Produces and § card-moves.ts; `src/plugins/managers/main/card-moves.ts` 16–33 |
| `FormCardWaits.reconcile(rounds)` takes one argument | plan | sibling | holds | `05-sources-to-wants.md` Produces; `src/plugins/managers/main/form-card-waits.ts` 15 |
| `FormCardWaitsDeps` is `{ isManager, wants }` with no `log` (Run log ruling after 05), so 07 passes neither `initiative`, `board` nor `log` | plan | sibling | holds | plan.md Run log § Contract changes (05 → 07); `src/plugins/managers/main/form-card-waits.ts` 5–8 |
| `CompletionNotice.result(workerRow, {text, managerRow, cards})` takes the `written` cards | plan | sibling | holds | `05-sources-to-wants.md` Produces; `src/plugins/managers/main/completion-notice.ts` 26–36 |
| `ResetListDeps.cardsOf` becomes async | plan | sibling | holds | `05-sources-to-wants.md` Produces; `src/plugins/managers/main/reset-list.ts` 27 |
| 05's deps: completion notice `sync`, form card waits and route gate `wants` | plan | sibling | holds | `05-sources-to-wants.md` § Each module; `src/plugins/managers/main/completion-notice.ts` 20; `src/plugins/managers/main/form-card-waits.ts` 7; `src/plugins/managers/main/route-gate.ts` 30 |
| a parked card's pushed result closes it and posts Finished (form 1797348358 Q5) | world | world | holds | `~/.agents/wigley-forms/rounds/1797348358-0c58874d.json` question 5 answered choice 1 (carried from the last check; not re-read) |
| scope covers the close-and-announce pick (H6), as the form chose | world | world | holds | `~/.agents/wigley-forms/rounds/1797348358-0c58874d.json` question 3 answered choice 1; plan.md Decisions (H6) (carried from the last check) |
| the Finished notice and install card follow the close outcome | world | world | holds | `~/.agents/wigley-forms/rounds/1797349114-aca3f4ff.json` notice 6 (carried from the last check) |
| a refused move reaches the manager through the mailbox | world | world | holds | `~/.agents/wigley-forms/rounds/1797349114-aca3f4ff.json` question 2 choice 1 (settled by reviewer) (carried from the last check) |

## Proof

Commit f5cc681e8 · proof: Diff read: card sync wired in place of card links, read takes every item, FormCardWaits gets {isManager, wants}, closes via sync events with notice for written; repo typecheck green (wave compile); oxfmt clean, oxlint only no-useless-spread warnings. Tests and selftest at the test gate. · concerns: edited selftest-fixture.test.ts outside the Files line (asserted the old output); start.test.ts writes worked out by hand, four timing rows likeliest to fail (not-yet link, result before first list, renumber resend, resetList_ReadsTheCardsFresh); two workers sharing a card can end each other's workerForm/stage want (one want per source per card); every want change resends the card's link (extra intake run); BoardEvent 'result' kind has no caller now
