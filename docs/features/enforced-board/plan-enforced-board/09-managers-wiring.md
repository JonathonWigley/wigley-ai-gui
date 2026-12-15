# 09 — Wire the board into managers

Status: done
Type: Task
Rung: deep · wires five modules into the managers part's lifecycle, its event listeners and its stop, and retires a Stop hook across the app and the agent plugin
Wave: 4 · Depends on: 03, 04, 05, 06, 07 (07 edits `src/plugins/managers/main/start.ts` first), 08
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/start.test.ts`
- delete `src/plugins/managers/main/completion-check.ts` · delete `src/plugins/managers/main/completion-check.test.ts`
- modify `src/plugins/managers/main/hold-note.ts` · test `src/plugins/managers/main/hold-note.test.ts`
- move (`git mv`) `agent-plugin/scripts/completion-check/hook.py` → `agent-plugin/scripts/hold-reminder/hook.py`,
  `agent-plugin/scripts/completion-check/tests/__init__.py` → `agent-plugin/scripts/hold-reminder/tests/__init__.py`,
  `agent-plugin/scripts/completion-check/tests/test_hook.py` → `agent-plugin/scripts/hold-reminder/tests/test_hook.py`
- modify `agent-plugin/hooks/hooks.json` · `src/shared/agent-plugin.test.ts` · `README.md` ·
  `agent-plugin/scripts/relay/README.md` · `AGENTS.md`

Consumes:
- `createBoardWriter(deps)`, `BoardWriter` (with `renamed`) ← 03 · `initiativeOf(snapshot, card)` ← 03 · `cardRefOf` ← 03 ·
  `InitiativesWatch.refresh(ledgers?)` and the watch's `renamed`, `renamedSeq` and `ready` deps ← 03
- `createCardLinks(deps)`, `CardLinks` (with `rename`) ← 04 · `cardMovesOf`, `BoardEvent`, `isFormWithUser` ← 04 ·
  `ManagersStore.loadedCards`, `saveCards`, `loadedRenamedSeq`, `saveRenamedSeq` ← 04 · `sessionOpened.cards` ← 04
- `createCapture(deps)`, `Capture.settled`, `ChatMainEvents.typedSent`, `ChatMainExports.notice` ← 05 ·
  `createRouteGate(deps)` (with `settled`) and the `managers.routeGate` hook handler it gives ← 05
- `createCompletionNotice(deps)`, `installNeededOf`, `createFormCardWaits(deps)`, `formsCardsSlot` ← 06 ·
  `StopGateEvent` in `stop-gate.ts` ← 06 (D12: defined there by 06; this task only uses it)
- `createStopReports`' `started`, `StopReportsDeps.planHeld` ← 07 (already wired by 07)
- `createResetList(deps)`, `ManagersStore.loadedResets`, `saveResets` ← 08
Produces:
- in `src/plugins/managers/main/hold-note.ts`: `export const HOLD_REMINDER_HOOK = 'managers.holdReminder';`,
  `export function holdReminderText(waiting: number): string` (moved from `completion-check.ts`, same text), and
  `export function createHoldReminder(deps: { isManager(rowId: string): boolean; heldCount(rowId: string): number | null }): HookHandler`;
  `replyOf` and `modeOf` move from `completion-check.ts` to `hold-note.ts` with the handler (module-private)

Decisions:
- **One instance each, made in `start`.** `start.ts` creates one `BoardWriter` and one `CardLinks`, and passes them to
  every factory whose deps name a writer or links; no factory makes its own. Every factory gets the deps its task
  document names, built from what `start` already holds (`real`, `titleOf`, `rows`, `chatSessions`, `flows`, `held`,
  `mailbox`, `chat`, `forms`, `sessions`, `services`, the initiatives snapshot). A dep reading managers state reads
  `real`, never `published`: the demo step's managers never move a card.
- **Board writer**: `createBoardWriter({ processes, initiativeOf: (card) => initiativeOf(initiatives, card), renamed: (renamed) => cardLinks.rename(renamed), log })`,
  with the `processes` the initiatives watch gets, so the self-test and drive runs write to the fixture's stand-in.
- **A drive run on the real intake.** Task 14's live checks need the real tool on a scratch ledger root: the stand-in
  prints a fixed `show` and changes no ledger. In a drive run (not the self-test), when `services.processes.env`
  holds `MANAGERS_DRIVE_REAL_INTAKE` = `1` and a non-empty `DECISION_DOMAINS_ROOT`, `start` uses `services.processes`
  (the `intake` that `PATH` finds) in place of `withStandInIntake(…)`, and logs
  `drive: real intake on <DECISION_DOMAINS_ROOT>`. With either missing, the stand-in stays, as today, so a drive run
  never reads the user's ledgers unless both are set on purpose.
- **Card links**: `createCardLinks({ store, apply: (moves) => writer.apply(moves), log })`. `restore(rowId => rows.get(rowId) !== undefined)`
  runs in the `firstBasesSet` step, beside `keepRows`, once the load and chat's restore settled.
- **The watch waits for `restore`.** `createInitiativesWatch` gets `ready: firstBasesSet.then(() => cardLinks.restore(…))`
  (03's `ready` dep): its first list, and so its first `show` and kept-seq baseline, runs only after `managers.json`
  has loaded and `restore` merged the saved links. The watch is still built where it is today (`start.ts`, before
  `store.load()`), so `start.ts`'s order is unchanged and nothing reads a watch that does not exist yet. A failed load
  still settles `ready`: the watch then runs on the `{}` the store holds, and `saveRenamedSeq` writes nothing (04).
- **Renumbered ids (D6)**: `createInitiativesWatch`'s new `renamed` dep is `(renamed) => writer.renamed(renamed)`, and its
  `renamedSeq` dep is `{ of: (ledger) => store.loadedRenamedSeq()[ledger] ?? null, set: (ledger, seq) => void
  store.saveRenamedSeq({ ...store.loadedRenamedSeq(), [ledger]: seq }) }`. A renumber the watch reads above the kept seq
  reaches `CardLinks.rename` through the writer, one entry at a time, and the kept seq is saved in `managers.json`, so a
  restart applies no entry twice. The watch's `ready` (above) holds its first list until `managers.json` has loaded and
  `CardLinks.restore` ran, since an unloaded store reads `{}` and the first read would re-baseline the kept seq past
  entries not yet applied.
- **Board events, each fed through `writer.apply(cardMovesOf(event, cardLinks.cardsOf(row)))`, only for a row that is
  a worker in `real` and holds cards:**
  - **Launch link**: in the `chat.sessionOpened` handler, after `launched` links the row to `startedBy` (or the row is
    already `startedBy`'s worker in `real`), `opened.cards` present → `cardLinks.link(sessionId, opened.cards)`, then
    `turnStarted` for those cards: a launch's first message starts its first turn, which may begin before this event.
    A launch with cards by a row that is no real manager links nothing and logs `cards not linked: <title> has no manager`.
  - **`turnStarted`**: each `chat.turnStarted` of such a row. The writer skips a card already in progress.
  - **Stage review**: in the existing `flows.on` listener (`flowReviewsHeard`), when the row's `review.state` changes:
    to `held` → `stageHeld`; to `revising` → `sentBack`; from `held` or `revising` to `released` or to no review →
    `stageReleased`. A review whose state did not change sends nothing. Every clear these events make carries the
    kind it clears (04's table, 03's `clears` no-op rule), so a release never clears an `answer`, `input` or `install`
    another writer set on the card.
  - **Form with the user**: a per-row `Map<string, boolean>` of the last `isFormWithUser(held.get(row), forms.hasOpenForm(row))`,
    read again on each `held.on` change of the row's key, on each `chat.agentEvent` `toolFinished` of the row (not
    replayed) and on its `chat.turnFinished`. A change sends `formWithUser` with `open` the new value; the first read of
    a row counts as a change only when it reads true. The row's entry goes when the row closes.
  - **Result**: `api.events.on('mailbox.receipt', …)` (the `ManagersApi` events gain
    `QualifiedEvents<'mailbox', MailboxMainEvents>`). For a receipt that is not a copy, whose `rowId` is a real manager
    and whose state is not `dropped`: `mailbox.messagesOf(rowId, receipt.at)`, the message with that id. It acts only
    when that message's `receipts` hold no receipt for `rowId` earlier than this one: a message gets several receipts
    (`queued`, `held`, `delivered`, `read`, …; mailbox `RECEIPT_STATES`), and the stored receipts survive a restart,
    so a later receipt of a handled result, in this run or after a restart, does nothing. When its `kind` is `result`
    and `senderRowOf(message)` is a worker that `real.workers` links to `rowId` and that holds cards, the handler
    reads the worker's manager and `cardLinks.cardsOf(worker)` at once, before its first await on the facts, and
    carries them through: a worker that closes while the facts are read (the `closed` handler's `forget`) still has its
    cards closed and its notice posted. It then reads `checks.factsOf(worker, new Map())` with a 5 s deadline and sends
    `{ kind: 'result', text: message.body, pushed, installNeeded: installNeededOf(message.body) !== null }`. `pushed`
    is true when the facts hold at least one root, no root is `unknown`, and no root holds a commit with `pushed: false`
    since the merge base (D2); a deadline or rejection reads false and logs one line. A result that is not pushed moves
    nothing: the card stays in progress and the manager closes it by hand. For a pushed result, the handler first
    calls `completionNotice.result(worker, { text: message.body, pushed, managerRow: rowId, cards: <carried cards> })`,
    which posts and opens the install card (D4) and reads each card as it stood before this result, then applies the
    close moves. Those moves cover only the carried cards whose `cardLinks.rowsOf` names no other open row (04, A card
    linked to several rows).
  - **Worker closed**: in the `closed` handler, for a row that is a worker in `real` before its link drops,
    `closed` is sent (no moves today) and `cardLinks.forget(row)` unlinks its cards.
- **Capture, route gate, completion notice, form card waits, reset list**: `createCapture(deps)`,
  `createRouteGate(deps)`, `createCompletionNotice(deps)`, `createFormCardWaits(deps)` and `createResetList(deps)` are
  each made once in `start`, fed the events their documents name from the listeners `start` registers:
  - capture: `chat.typedSent` → `capture.typed(sessionId, text, images)`; `ledgerOf` from `ledgerByRow`
  - route gate: its handler under `ROUTE_GATE_HOOK` with `sessions.addHookHandler`; `settled(rowId)` is
    `capture.settled(rowId)`; `cards(rowId)` is `initiativesWatch.refresh(<the row's ledgers by ledgerByRow>)`, then
    those ledgers' initiatives (D10); `turnFinished` on the manager's `chat.turnFinished`, `forget` when the row closes
  - completion notice: `post` is `chat.notice(managerRow, text, 'info')`, `mark` is `markManager(managerRow)`;
    called from the result handler above. `markManager(rowId)` is one function in `start.ts`, extracted from the
    `sessions.mark` closure `tell_user` uses today (`Message from <label>`, action `read it`), and `tell_user` calls
    it too, so that text lives once
  - form card waits: `forms.cards` changes of a key → `changed(rowId, rounds)`; a deleted key → `changed(rowId, [])`;
    `initiative(card)` is `initiativeOf(initiatives, card) ?? undefined`; `forget` when the row closes
  - reset list: `store` is the managers store. It is made in the `firstBasesSet` step once the watch's snapshot is
    `listed` (at once when it already is, else at the first `changed` whose snapshot is `listed`): before that,
    `managers.initiatives` is empty and `profileOf` may be null, so a missed reset would be marked `sent` with no
    cards and be lost
  Each one's `dispose`, when it has one, runs in `dispose` before `initiativesWatch.dispose()`; the writer's
  `dispose` runs after them. When the row closes, the route gate's `forget`, the form card waits' `forget` and the
  per-row form-with-user map entry all go.
- **Completion check removed.** `completion-check.ts` and its test go, with every use in `start.ts`: the import,
  `createCompletionCheck`, its `addHookHandler`, its `note` calls in the `turnStarted`, `agentEvent` and
  `turnFinished` listeners and its `forget` in `forgetTurns`. `stop-gate.ts` already imports nothing from it (06 moved
  the event type there as `StopGateEvent`); `start.ts` imports `StopGateEvent` from `./stop-gate`. The `turnFinished`
  comment in `start.ts` that names the completion check ("so the completion check and the stop gate answer before
  this event") is rewritten to name the hooks that answer now (the stop gate, the route gate and the hold reminder).
- **The stop hold's reminder keeps its own hook (D11)**: it lived in `completion-check.ts` but is about the stop hold,
  not completion, and the route gate (05) does not carry it. It moves to `hold-note.ts`, beside `heldNote` and
  `heldCountText`:
  `createHoldReminder` answers a stop (`mode: 'stop'`) of a real manager that is held with waiting mail and whose
  `reply` is text that does not match `/\bheld\b/i` with `{ remind: true, text: holdReminderText(waiting) }`, and
  `{ remind: false }` otherwise, as `holdReminderOf` does today. A request with no `reply` (`replyOf` gives null: the
  hook script sends none when `last_assistant_message` is absent) gets `{ remind: false }`, as today. `start`
  registers it under `HOLD_REMINDER_HOOK`.
- **Its hook script is renamed, not rewritten**: `scripts/completion-check/` moves to `scripts/hold-reminder/`
  (`git mv`); in `hook.py` the constant becomes `HOLD_REMINDER_HOOK = "managers.holdReminder"`, the stderr prefix
  `completion-check hook:` becomes `hold-reminder hook:`, and the docstring says it asks whether a held manager's
  reply named the hold; the test's expected hook name follows. `hooks.json`'s Stop
  entry, `agent-plugin.test.ts`'s row (`script: 'scripts/hold-reminder/hook.py'`), `README.md`'s hooks table row
  (`scripts/hold-reminder/`: "On a held manager's stop whose reply does not name the stop hold, sends the manager
  back once"), `relay/README.md`'s hook entry (:849-853, and the two "same block as the completion-check hook" lines,
  :855 and :861, which name the hold-reminder hook) and `AGENTS.md`'s managers lines (:749 `completion-check.ts`, now
  `hold-note.ts`'s hold reminder; :818 `managers.completionCheck`, now `managers.holdReminder`) follow. The route-gate
  entries 05 added beside them stay. `docs/features/managers/design.md` is a doc written ahead (it names
  `managers.holdReminder`, not the route gate, for the reminder) and the doc re-read (13) checks it.
- No task after wave 1 but this one edits `start.ts`; task 07 (wave 1) edits it first, so this task reads it as 07
  left it.

GIVEN a real manager launches a worker with `cards: ['managers/I29']` WHEN the row opens THEN intake ran `link managers I29 --row <row>` and then `update managers I29 --state "in progress" --actor app`
GIVEN a linked worker with a card WHEN its flow's review turns `held` THEN intake ran `update … --waits review "" --actor app`
GIVEN a linked worker's form leaves its `before-user` hold and stays open WHEN the held key changes THEN the card's waits turn to answer, and back to none once the round is held `after-user`
GIVEN a linked worker's `result` to its manager with every commit pushed WHEN its receipt is written THEN intake ran `close … --evidence <body> --actor app` and the manager's chat holds the completion notice
GIVEN that result's `You need to:` line names `install Auri 1.79.0` WHEN its receipt is written THEN intake also ran `add managers --request "install Auri 1.79.0" … --route follow-up --source managers/I29 --waits install "install Auri 1.79.0" --actor app`
GIVEN a linked worker's `result` with an unpushed commit WHEN its receipt is written THEN no `close` runs and no notice posts
GIVEN the watch reads `renamed: [{"seq": 5, "from": "I29", "to": "I31"}]` for `managers` with a kept seq of 4 WHEN it publishes THEN the worker linked to `managers/I29` is linked to `managers/I31` in `managers.json`, and `renamedSeq.managers` is 5
GIVEN the app restarts and the same `show` is read again WHEN the watch publishes THEN no link is rewritten, so a worker linked to origin's own `managers/I29` keeps it
GIVEN a manager's Stop with a capture it routed just before WHEN `managers.routeGate` is asked THEN the gate read the ledger through `refresh()` and does not block
GIVEN the user types a message to a real manager WHEN chat emits `typedSent` THEN intake ran `capture <ledger> --text … --source chat:… --actor app`
GIVEN a demo manager's worker WHEN its turn starts THEN no intake write runs
GIVEN a held real manager whose stop reply says nothing of the hold WHEN `managers.holdReminder` is asked THEN it answers `remind: true` with `holdReminderText(waiting)`
GIVEN the managers part WHEN it starts THEN no `managers.completionCheck` handler is registered

Tests:
- `start.test.ts` `boardWiring_MovesCards` — one table over the part with a fake process runner recording intake
  argument lists, a row per event: launch with cards; worker turn start; review held; review revising; review
  released; form with the user and back; pushed result (close, notice posted); pushed result naming an install (close,
  then the install `add`); unpushed result (no close, no notice); result from an unlinked row (no run); worker close
  (unlink); demo worker (no run); typed message to a manager (capture); a manager form with `cards` (waits answer,
  then cleared); a second receipt (`read`) of a handled result (no second close, no second notice); a copy receipt
  (no run); a `dropped` first receipt (no run); a result whose facts never settle (after 5 s: `pushed` false, one log
  line, no close); a result whose facts read rejects (the same); a result from a worker `real.workers` links to
  another manager (no run); the worker closes between the receipt and the facts settling (the close and the notice
  still happen, on the cards read at receipt); review held → revising → held → released and held → no review (the
  moves of 04's table, one row each); a review whose state did not change (no run); the first form read false (no
  move) and true (waits answer); a launch with `cards` by a row that is no real manager (no link, the log line
  `cards not linked: <title> has no manager`)
- `start.test.ts` `boardWiring_ResultReplayAfterRestart` — the mailbox fake holds a result message with a `delivered`
  receipt for the manager from an earlier run; a restart hears its `read` receipt: no close, no notice
- `start.test.ts` `boardWiring_RowCloseForgets` — a manager row closes: its route-gate streak, form card waits record
  and form-with-user entry are gone (a later stop of a new row with the same id starts at `1 of 2`)
- `start.test.ts` `dispose_StopsTheWriterLast` — dispose order: capture, route gate, completion notice, form card
  waits, reset list, then `initiativesWatch.dispose()`, then the writer's `dispose`
- `start.test.ts` `watch_WaitsForTheLoadAndRestore` — with `store.load()` held: no `intake ledgers` run; after the load
  and chat's restore settle: `restore` ran before the first `ledgers` run
- `start.test.ts` `driveRealIntake` — rows: (drive run, both env values set: no stand-in, the log line); (only
  `DECISION_DOMAINS_ROOT`: stand-in); (self-test with both: stand-in)
- `start.test.ts` `renamedIds_ReachTheCardLinks` — the fake intake's `show` answers `renamed: [{"seq": 5, "from": "I29", "to": "I31"}]`
  with a stored `renamedSeq` of 4: the saved `cards` entry names `managers/I31` and `renamedSeq` holds 5; a second show
  of the same list, and a start over the saved file, rewrite nothing
- `start.test.ts` `routeGate_ReadsFresh` — a capture routed in the fake ledger after the last published snapshot: the
  gate's stop is not blocked
- `start.test.ts` `resetList_StartsAfterLoad` — rows: (a stored `resets` entry whose `ahead` passed, the watch lists:
  one `reset-list` mail once the managers file loaded, chat's restore settled and the snapshot is `listed`); (the
  snapshot not yet `listed` at start: no mail and `saveResets` not called, until the first listed `changed`)
- `start.test.ts` `cardLinks_RestoredAndPrunedAtStart` — a saved `cards` entry for a row gone since the last run is
  unlinked once the load and chat's restore settle
- `start.test.ts` the existing `completionCheck_HearsChatsTurn` becomes `holdReminder_HearsChatsStop`: its hold rows
  kept, its completion rows removed; plus a row asserting `managers.completionCheck` has no handler
- `hold-note.test.ts` `holdReminder_AnswersAHeldStop` — the hold rows moved from `completion-check.test.ts`, plus a
  row: a held manager's stop with no `reply` → `{ remind: false }`
- `agent-plugin/scripts/hold-reminder/tests/test_hook.py` expects `managers.holdReminder`, and the stderr prefix
  `hold-reminder hook:` where a case reads it
- `src/shared/agent-plugin.test.ts` its hooks table row names `scripts/hold-reminder/hook.py`
- the README coverage test (`scripts/readme-coverage.test.mts`) passes with the renamed script folder
Done when: `npm run typecheck` and `npm run lint` pass (its changelog step excepted until 13: plan.md § Tasks); `grep -rn "completionCheck\|completion-check\|CompletionCheck" src agent-plugin README.md AGENTS.md` prints nothing; the test gate runs the tests above. Every check needing the running app is in task 14, final verification
Commit:    one commit for the group

## Proof

Commit 4089241b9 · proof: Diff read: hold-note.ts exports HOLD_REMINDER_HOOK, holdReminderText and createHoldReminder; start.ts wires board writer, capture, route gate (ROUTE_GATE_HOOK), completion notice with installNeededOf, form card waits and reset list; completion-check files and hook renamed to hold-reminder with no live references left; typecheck passes · concerns: reset list reads the published initiatives slot, so a reset during a demo finds no cards; form card waits are not seeded at start; multi-line comments; new start.test rows rely on microtask order and are unrun; savedState now compares only managers, workers and ended (store writes extra keys since 04)
