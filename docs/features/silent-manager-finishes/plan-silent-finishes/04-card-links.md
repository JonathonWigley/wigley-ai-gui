# 04 — Card links

Status: done
Type: Batch
Rung: deep · adds a deadline-raced async ledger read ahead of the close decision and writes the saved wants
Wave: 3 · Depends on: 02
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/main/start-session-tool.ts` · modify `src/plugins/managers/main/domain-status.ts` · modify `src/plugins/managers/main/start.ts` · modify `src/plugins/managers/main/card-wants.ts` · modify `src/plugins/managers/main/card-sync.ts` · test `src/plugins/chat/main/start-session-tool.test.ts` · test `src/plugins/chat/main/start.test.ts` · test `src/plugins/managers/main/start.test.ts` · test `src/plugins/managers/main/card-wants.test.ts` · test `src/plugins/managers/main/card-sync.test.ts`
Trees:     wigley-ai-gui@silent-finishes
Consumes:  `ChatMainExports.addLaunchCheck(check: LaunchCheck): Disposable` (`src/plugins/chat/contract.ts`, present) · `resultHeard` as task 02 leaves it in `src/plugins/managers/main/start.ts`
Produces:  in `src/plugins/chat/contract.ts`: `LaunchCheckInput` gains `cards: readonly string[]`
           in `src/plugins/managers/main/domain-status.ts`: `export const CARDS_REFUSAL: string`
           in `src/plugins/managers/main/card-wants.ts`: on `CardWants`, `takeLedgerLinks(managerRow: string, cards: readonly Pick<Initiative, 'id' | 'rows' | 'open'>[]): void`
           in `src/plugins/managers/main/card-wants.ts`: on `WantsState`, `takeLinks(row: string, cards: readonly CardId[]): CardId[]`
           in `src/plugins/managers/main/card-sync.ts`: `createCardSync` deps gain `isWorkerOf(row: string, managerRow: string): boolean`

## (a) `start_session` refuses a manager's worker start with no cards

The launch-check slot exists. Chat main exports `addLaunchCheck(check)` (`src/plugins/chat/contract.ts`). The tool
asks the checks through `deps.launchRefusal(input)` before `deps.launch` (`startSession` in `start-session-tool.ts`).
Managers registers one check in `src/plugins/managers/main/start.ts` (`const launchCheck = chat.addLaunchCheck(…)`),
which refuses a domain-pending manager with `LAUNCH_REFUSAL`. Chat imports nothing from managers. This task extends
that slot and that check. plan.md names a new `checkLaunch(starterId, request)`; the code already holds the slot
under another name, so the task uses `addLaunchCheck` and `LaunchCheckInput`.

Decisions:

1. `LaunchCheckInput` gains `cards: readonly string[]`: the ids the call names, `[]` when the call names none.
   `startSession` passes `cards.cards` from `chooseCards`. Update the `LaunchCheckInput` comment.
2. The managers check keeps one registration and answers in this order:
   1. A launch with the managers role (`(role ?? chat.defaultRole()) === api.settings().role`) → null. This is the
      existing `isManagerLaunch`.
   2. A domain-pending caller → `LAUNCH_REFUSAL`, as today.
   3. A caller for which `isRealManager(callerRowId)` is true, with `cards` empty → `CARDS_REFUSAL`, and the log line
      `start_session refused: <title> named no cards`.
   4. Else null.
3. "Becomes its worker" is the rule `launched()` in `managers-state.ts` applies: the starter is a manager and the new
   row is not. The role test in step 1 stands for "the row is not a manager", since a row started with the managers
   role becomes a manager when its role is reconciled.
4. A caller that is a worker or a plain session is never refused for cards.
5. `chooseCards` keeps its shape check only. The check does not test that each card exists: `linkLaunchCards` and the
   card sync refuse an unknown card later, as today.
6. Update the `addLaunchCheck` comment in the managers `start.ts` to name both refusals.

Pinned value, `CARDS_REFUSAL`, verbatim:

```
This session is a manager, and a session it starts becomes its worker, so start_session needs `cards`. Pass `cards` with the ids of the Initiatives cards the worker works on, each `<ledger>/I<n>` (such as managers/I29). When the work has no card yet, add one with `intake add` first. A session started with the manager role needs no cards.
```

GIVEN a bound real manager WHEN it calls `start_session` with no `cards`, or `cards: []`, and no managers role
THEN the call returns an error result with `CARDS_REFUSAL` and starts nothing

GIVEN the same manager WHEN it passes `role` equal to the managers role setting THEN the launch goes on

## (b) Card wants take in ledger links

Today `cardSync.cardsOf(row)` answers only from the wants (`createWantsState`, `rows` map). A wants link comes from a
launch (`linkLaunchCards` → `cardSync.link`). A link a manager adds by hand with `intake link --row` reaches the
ledger card's `rows`, but never the wants. So `resultHeard` does not see the card and does not close it.

Decisions:

1. **`WantsState.takeLinks(row, cards)`** adds each card to `rows[row]` as `link` does, with two exceptions. It skips
   a card that a pending unlink of that row holds (`unlinks`), so a link the app is removing does not come back. It
   skips a card already held. A card that `cardRefOf` cannot read is skipped and logged as `link` logs it. It returns
   the cards it added.
2. **`CardWants.takeLedgerLinks(managerRow, cards)`**, implemented in `createCardSync`, does this for each card with
   `open` true: for each row in its `rows` where `deps.isWorkerOf(row, managerRow)` is true, it calls
   `wants.takeLinks(row, [card.id])`. It passes every added card to the sync's existing `changed(cards)`. That saves
   the wants, and its `lacking` read sends no link that the ledger already shows. A closed card is never taken.
3. **No card event.** A taken link sends no `turnStarted` card change. `linkLaunchCards` sends one, but a hand link is
   the manager's own move on a card it already routed. A taken link is held like a launch link until the worker row
   closes: a hand unlink the manager makes later is written back by the sync, as a launch link's is today (accepted).
4. **`isWorkerOf`** in `start.ts` is `Object.hasOwn(real.workers, row) && real.workers[row] === managerRow`. This is the
   same test `resultHeard` names `isManagersWorker`. A closed row has lost its link, so it is not live.
5. **When the read runs.** `readDomainLedgers` in `start.ts`, the shared fresh read that both `freshDomainCardsOf` and
   `heldResultCardsOf` wrap, calls `cardSync.takeLedgerLinks(managerId, cards)` with the open cards it read, after
   its refresh, before it returns. Every fresh read takes links: the route gate and the reset list
   (`freshDomainCardsOf`) and the result hold's follow-ups read (`heldResultCardsOf`).
6. **Before `resultHeard` reads `cardsOf`.** The result hold's own fresh read can time out or be skipped. So
   `resultHeard` runs its own read:
   1. It reads `cardSync.cardsOf(workerRow)` first, as now, so a worker that closes during the read keeps its cards.
      Then task 02's close-rule return (`closesCards` false and no install item) runs, before the fresh read, so a
      partial or blocked result waits on no ledger read. The `cards.length === 0` return moves after step 3: a worker
      with only hand links has no launch cards. A result with no cards after the merge returns there, install item
      or not, as today.
   2. It awaits `freshDomainCardsOf(managerRow)` within `RESULT_LINKS_DEADLINE_MS = 5_000`, through `withinDeadline`
      as `resultPushed` does. A timeout or a rejection writes the log line
      `result of <title>: ledger links not read: <reason>` and goes on.
   3. Its cards are the earlier list, then each card `cardSync.cardsOf(workerRow)` adds, without repeats.
   4. The rest of `resultHeard` (the close rule from task 02, the facts read, the `closing` filter) is not changed.
   Place the new constant beside `RESULT_FACTS_DEADLINE_MS`.
7. Update the comments on `CardWants`, `createCardSync`, `readDomainLedgers` and `resultHeard` to say that ledger
   links count.
8. **Docs and changelog.** The planned marks in `agent-plugin/rules/manager.md` § Starting and linking workers, the
   managers design doc and the changelog line are task 05's (doc re-read). This task edits none of them.

GIVEN a live worker W of manager M, started with cards [A], and M's ledger shows W in the `rows` of open card B
WHEN W's result reaches M and closes cards
THEN both A and B close

GIVEN a card whose `rows` names a row that is no live worker of M THEN `cardsOf` of that row does not change

## Tests

- `src/plugins/chat/main/start-session-tool.test.ts`, the existing table whose rows carry `checked?: LaunchCheckInput`:
  - `startSession_PassesItsCardsToTheLaunchChecks: $given` — no `cards` → `cards: []`; `cards: ['managers/I29']` → the same list.
  - Existing `checked` expectations gain `cards`.
- `src/plugins/chat/main/start.test.ts`: the `addLaunchCheck` row gets an input with `cards: []` where it builds one.
- `src/plugins/managers/main/start.test.ts`, beside `launchCheck_PendingManagerStartsNoWorker`, whose rows gain `cards` in their `launchRefusal` input: one card for the `a bound manager` and `intake unread` rows (callers that are real managers with no role, which the new rule would otherwise refuse), `[]` for the rest:
  - `launchCheck_ManagerWorkerStartNeedsCards: $given`, a table with expected refusal and log lines:
    - a bound manager, no role, `cards: []` → `CARDS_REFUSAL`, log `start_session refused: <title> named no cards`
    - a bound manager, no role, one card → null
    - a bound manager, the managers role, `cards: []` → null
    - a bound manager, no role, chat default role is managers, `cards: []` → null
    - a worker, `cards: []` → null
    - a domain-pending manager, `cards: []` → `LAUNCH_REFUSAL`, the cards line not logged
  - `boardWiring_ResultClosesLedgerLinkedCards`: a worker launched with [A], the scripted ledger shows it on open card B, a result that closes cards (task 02's rule) → closes for A and B are written.
  - `boardWiring_ResultLedgerReadFails_ClosesLaunchCards: $given`: the fresh show is unreadable (`initiativesWatch.refresh` drops that ledger and never rejects) → A closes, and no `result of … ledger links not read` line is logged (the watch logs its own `intake show … showing nothing` line, which the row ignores); the show never settles and 5 s of fake time pass → A closes, and `result of <title>: ledger links not read: timed out` is logged.
  - `boardWiring_ResultWithOnlyHandLinks`: a worker launched with no cards, the ledger shows it on open card B → B closes.
  - `boardWiring_RouteGateTakesLedgerLinks`: a route-gate fresh read with the ledger showing a worker on card B → `cardsOf(worker)` holds B.
  - `boardWiring_ClosedRowTakesNoLinks`: the ledger shows a closed worker row on card B → no link taken.
- `src/plugins/managers/main/card-wants.test.ts`:
  - `takeLinks_AddsOnlyNewLinks: $given`, a table: a card not held → added and returned; a held card → `[]`; a card with a pending unlink for that row → `[]` and unlink kept; no card id → `[]` and logged.
- `src/plugins/managers/main/card-sync.test.ts`:
  - `takeLedgerLinks_TakesOpenCardsOfLiveWorkers: $given`, a table over `cardsOf`, the saved wants and the writes sent: a live worker of the manager on an open card → `cardsOf` holds it, wants saved, no link write; a row `isWorkerOf` rejects → nothing; a closed card → nothing; a card already in the wants → nothing saved.

Done when: `npm run typecheck` passes; the test gate runs the five test files above.
Commit:    one commit for the group

## Claims this task rests on

- `ChatMainExports.addLaunchCheck` exists; checks run in registration order and the first text refuses (`createLaunchChecks` in `start-session-tool.ts`).
- `startSession` calls `deps.launchRefusal({ callerRowId, role })` after `chooseCards` and before `deps.launch`.
- `LaunchCheckInput` today is `{ callerRowId: string; role: string | null }`.
- The managers check in `src/plugins/managers/main/start.ts` (`chat.addLaunchCheck`) exempts `(role ?? chat.defaultRole()) === api.settings().role` and refuses `isDomainPending` with `LAUNCH_REFUSAL` from `domain-status.ts`.
- `isRealManager(rowId)` is `Object.hasOwn(real.managers, rowId)`.
- `launched()` in `managers-state.ts` links a row to its starter when the starter is a manager and the row is not.
- `chooseCards` returns `[]` for an absent `cards` and checks only the shape.
- `Initiative` carries `id`, `rows: readonly string[]` and `open: boolean` (`src/plugins/managers/contract.ts`).
- `createWantsState` keeps `rows` and pending `unlinks` per row; `link` skips an unreadable card id and logs it.
- `createCardSync`'s `changed(cards)` saves the wants and sends only the moves `lacking` finds against the last read.
- `readDomainLedgers` is the one fresh read of a manager's ledgers; `freshDomainCardsOf` (route gate, reset list) and `heldResultCardsOf` (result hold) wrap it.
- `resultHeard` reads `cardSync.cardsOf(workerRow)` before the facts, and tests `isManagersWorker` with `real.workers`.
- `withinDeadline` and `TIMED_OUT` are what `resultPushed` uses for its deadline.
- A row close drops its `real.workers` link (`rowClosed` in `managers-state.ts`).
- Task 02 leaves `resultHeard`'s `cardsOf` read and its `closing` filter in place (unchecked: 02 is not written yet).

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `ChatMainExports.addLaunchCheck(check: LaunchCheck): Disposable` exists; checks run in registration order, first text refuses | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/chat/contract.ts` 1103–1108 |
| `createLaunchChecks` asks checks in registration order, first text wins, a throw is logged and counts as null | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/chat/main/start-session-tool.ts` 101–132 |
| `LaunchCheckInput` today is `{ callerRowId: string; role: string \| null }`, with a comment to update | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/chat/contract.ts` 311–318 |
| `startSession` calls `deps.launchRefusal({ callerRowId, role })` after `chooseCards` and before `deps.launch` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/chat/main/start-session-tool.ts` 368 (`chooseCards`), 402–408 (`launchRefusal`), 411 (`deps.launch`) |
| `chooseCards` returns `{ cards: [] }` for an absent `cards` and checks only the shape | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/chat/main/start-session-tool.ts` 269–283 |
| The managers check is one `chat.addLaunchCheck` registration, `const launchCheck`, exempting `(role ?? chat.defaultRole()) === api.settings().role` and refusing `isDomainPending` with `LAUNCH_REFUSAL`, log `start_session refused: <title> has no domain`; its comment names one refusal | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 647–657 |
| `LAUNCH_REFUSAL` lives in `domain-status.ts` (where `CARDS_REFUSAL` goes beside it) | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/domain-status.ts` 49–53 |
| `isRealManager(rowId)` is `Object.hasOwn(real.managers, rowId)` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 351–353 |
| `titleOf` exists in managers main `start.ts` for the log line | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 370–379 |
| `launched()` links a row to its starter when the starter is a manager and the row is not | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/managers-state.ts` 293–311 (`isLinkableLaunch`, `launched`) |
| A row close drops its `real.workers` link (`rowClosed`) | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/managers-state.ts` 328–336: a worker is `unlinked` |
| `Initiative` carries `id: CardId`, `rows: readonly string[]`, `open: boolean` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/contract.ts` 147–175 |
| `createWantsState` keeps `rows` and pending `unlinks` per row | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/card-wants.ts` 76–78 |
| `WantsState.link` skips an id `cardRefOf` cannot read and logs `card link skipped: <card> is no card id`, skips held cards, returns the added ones | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/card-wants.ts` 153–168; `link` also removes added cards from `unlinks` (165), which `takeLinks` must not copy, since it skips those cards instead |
| `CardWants` and `WantsState` are the interfaces to extend; `cardsOf` answers only from the wants | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/card-wants.ts` 24–33 (comment: "the reads answer from the wants, never from a ledger read"), 39–74 |
| `createCardSync` returns `CardSync & CardWants & Disposable`, takes a deps object (where `isWorkerOf` joins), and `link` goes through `changed(wants.link(…))` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/card-sync.ts` 107–113, 571–573 |
| `changed(cards)` saves the wants and sends only the moves `lacking` finds against the last read | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/card-sync.ts` 256–280 (`save()`, then `lackingOf` plus `wants.endsOf` for a read ledger), 194–195; `lacking` sends a link only for a row the read lacks, `card-wants.ts` 297–300. It also sends the card's pending ends (`endsOf`), as it does for any change |
| A fresh read's snapshot reaches `cardSync.read` before `refresh` resolves, so `lacking` sees the ledger's `rows` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 446–505 (`applyShow` → `publish` before `showSettled`), file unchanged since the last check; `src/plugins/managers/main/start.ts` 979–982 (`cardSync.read` on a listed snapshot) |
| `linkLaunchCards` → `cardSync.link` then `changeCards(rowId, { kind: 'turnStarted' })` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 1472–1487 |
| `readDomainLedgers` is the shared fresh read under `freshDomainCardsOf` (route gate, reset list) and `heldResultCardsOf` (result hold), so a `takeLedgerLinks` call inside it reaches every fresh read (Decision 5, fixed by a make ruling) | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 1625–1657: the shared read is now `readDomainLedgers`; `freshDomainCardsOf` (1648–1651) and `heldResultCardsOf` (1653–1657) both wrap it. The route gate (1663) and the reset list (1973) call `freshDomainCardsOf`, but the result hold calls `heldResultCardsOf` (1146–1152, `cards: (managerRow) => heldResultCardsOf(managerRow)`). A `takeLedgerLinks` placed in `freshDomainCardsOf` misses the result hold's read; placing it in `readDomainLedgers` covers all three |
| `resultHeard` reads `cardSync.cardsOf(workerRow)` before the facts, returns on `cards.length === 0`, tests `isManagersWorker` with `real.workers`, and filters `closing` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 1710–1764 (1738–1740 `isManagersWorker`, 1745 `cardsOf`, 1746–1748 empty return, 1749 `resultPushed`, 1754–1758 `closing`) |
| `withinDeadline` and `TIMED_OUT` are what `resultPushed` uses; `RESULT_FACTS_DEADLINE_MS` is a module constant to place the new one beside | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 11, 178, 1686–1708; `src/shared/within-deadline.ts` 3, 7 |
| An unreadable fresh show settles `refresh` with that ledger dropped (no `ledger links not read` line); only a show that never settles plus 5 s of fake time logs `result of <title>: ledger links not read: timed out` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 415–420, 464–470 (exit 2 → `nothing`, ledger dropped, logged through `logOnce`), 492–505; `refresh` never rejects (file unchanged since 0862f9020); `src/plugins/managers/main/start.ts` 1627–1651 (`readDomainLedgers` gives no cards for a dropped ledger, `freshDomainCardsOf` resolves); `src/plugins/managers/main/start.test.ts` 990–1050 (`'unreadable'` exits 2, `'pending'` never settles). The watch's own `intake show … showing nothing` line must be filtered out, as the task says |
| `launchCheck_PendingManagerStartsNoWorker` rows gain `cards`: one card for `a bound manager` and `intake unread` (real managers, no role), `[]` for the rest | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.test.ts` 4560–4640: `a bound manager` (4603) and `intake unread` (4610) call as `m`, a real manager in `LINKED` (201–205), `role: null`, expected null; the other rows are a pending manager (`LAUNCH_REFUSAL` first), the managers role or default, or worker `w`; `part.launchRefusal` (873) builds the input at 4628 |
| `start-session-tool.test.ts`'s table rows carry `checked?: LaunchCheckInput` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/chat/main/start-session-tool.test.ts` 43, 524 (the one row setting it), 678 |
| `chat/main/start.test.ts` has an `addLaunchCheck` row that may build an input | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/chat/main/start.test.ts` 2209: the check is `() => 'no'` and builds no input, so nothing there gains `cards` |
| The five test files named exist | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/chat/main/start-session-tool.test.ts`, `src/plugins/chat/main/start.test.ts`, `src/plugins/managers/main/start.test.ts`, `src/plugins/managers/main/card-wants.test.ts`, `src/plugins/managers/main/card-sync.test.ts` present at d2afb1f2a |
| `boardWiring_*` harness can script a ledger showing a worker on an open card and emit a result receipt | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.test.ts` 1000–1068 (`scriptLedgers`, `scriptLedger`, `scriptDocsLedger`); 5249–5255 (`part.emit('mailbox.receipt', receiptOf('delivered', 5))`); `boardWiring_MovesCards` 5677 |
| Task 01 changes nothing task 04 reads (launch check, `resultHeard`, card wants, `LaunchCheckInput`) | plan | sibling | holds | `01-completion-check.md` Files and Produces: its `chat/contract.ts` edit adds `isMailOnlyTurn` to `ChatMainExports`; its `start.ts` edits wire the completion check |
| Task 02 leaves `resultHeard`'s `cardsOf` read, its guards and its `closing` filter in place | plan | sibling | holds | `02-card-closer.md` Decisions, `resultHeard`: keeps each guard in order, reads cards before facts, swaps `completionNotice.result` for `resultCards.result` |
| Task 02's close-rule return (`closesCards` false and `installNeededOf` null) sits after the cards read and before the facts | plan | sibling | holds | `02-card-closer.md` Produces (`closesCards`, `installNeededOf`) and Decisions (`resultHeard`: returns when `closesCards(message.body)` is false and `installNeededOf(message.body)` is null, after the cards read, before the facts) |

## Proof

Commit 6dd48ee6a · proof: diff read: LaunchCheckInput.cards, CARDS_REFUSAL, takeLedgerLinks, takeLinks, isWorkerOf, RESULT_LINKS_DEADLINE_MS present; wave 3 typecheck passed after one retry · concerns: existing boardWiring_MovesCards result rows now expect RELINK_W before their close, predicted not run; facts-never and fresh-show-never rows rely on one setImmediate flush before advance(5000); a partial result from a worker with no cards now logs cards left open; managers manifest.ts header says the launch check refuses only a domain-pending manager (stale, task 05); a hand unlink while the worker row is open is written back by a taken ledger link
