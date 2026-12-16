# 05 — A worker's result carries its stop and the unstarted follow-ups

Status: done
Type: Task
Rung: deep · crosses the mailbox and managers plugins through async delivery timing: a held message released by a later stop event, a cap timer, and the stop gate's block-and-continue
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/contract.ts` · modify `src/plugins/managers/main/intake-state.ts` · modify `src/plugins/managers/main/stop-reports.ts` · create `src/plugins/managers/main/result-hold.ts` · modify `src/plugins/managers/main/start.ts` · modify `src/plugins/mailbox/contract.ts` · modify `src/plugins/mailbox/main/mailbox-service.ts` · modify `src/plugins/mailbox/main/delivery.ts` · modify `src/plugins/mailbox/main/policy.ts` · test `src/plugins/managers/main/result-hold.test.ts` · test `src/plugins/managers/main/intake-state.test.ts` · test `src/plugins/managers/main/stop-reports.test.ts` · test `src/plugins/mailbox/main/mailbox-service.test.ts` · test `src/plugins/managers/main/start.test.ts` (or the file that tests `resultHeard`)
Trees:     wigley-ai-gui@mgr-retro-1216 (worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-mgr-retro-1216`) · ai@mgr-retro-1216 (the intake JSON shape, worktree `/Users/jonathonwigley/Documents/.worktrees/ai-intake-show-filters`)
Consumes:  intake item field `rank` (int ≥ 1 or null) in `intake show --json` ← 01
Produces:  `Initiative.rank: number | null` and `Initiative.route: string | null` in `src/plugins/managers/contract.ts`
           mailbox API: `holdResults(test: (message) => boolean): void` and `releaseMessage(id: string, suffix: string | null): void`
           `export function stopBlock(...)` in `src/plugins/managers/main/stop-reports.ts`: the stop block text from a report's values
           `export function unstartedFollowUps(cards: readonly Initiative[]): Initiative[]` in `src/plugins/managers/main/result-hold.ts`
           `export function createResultHold(deps): ResultHold` in `src/plugins/managers/main/result-hold.ts`
Decisions:
- Which results: a `result` message whose sender is a worker linked to a manager by a real link and whose recipient is
  that manager: kind `result` and no `agentId` (as `refusalFor` in `mailbox-service.ts` tests it), and
  `real.workers[workerRow] === managerRow` (`Object.hasOwn` first), as `resultHeard` tests the link. Demo links and every other message are delivered as today.
- Mailbox hold (the existing `delivery.hold(rowId)` holds all of a row's mail for the user's stop, so it does not fit):
  - `holdResults(test)`: managers registers the test at start. `sendNow` checks it before `delivery.owe`; a matching
    message is stored and logged exactly as the worker sent it, gets a `held` receipt, and is not owed.
  - `releaseMessage(id, suffix)`: owes the held message with `suffix` appended at delivery time (a field on
    `OwedMail` that `outgoing()` adds after a blank line). `messagesOf`, the Messages view and the log keep the
    worker's own body. Its receipt goes to `delivered` as usual.
  - On restart, `restore()` owes a still-held message with no suffix (the hold is not persisted).
  - A user stop hold on the manager's row still applies to a released message: it stays owed until that lifts.
- Completion notice: `resultHeard` fires on the manager's first receipt, which is the `held` receipt at send. Cards
  close at send as today, with the worker's own text as evidence, and `installNeededOf` reads only that text. Only
  delivery waits for the stop.
- Release trigger: `createStopReports` gains an optional `stopped(workerRow: string, block: string)` dep. It is called
  once for each turn end, at every point in `stop-reports.ts` that ends a turn's handling:
  - a report sent for a finished turn (`sendStop`'s `sent`): the block from `stopBlock`;
  - a report not sent, one line `Stop of this turn: not reported (<reason>)`: inside `sendStop`, a repeat of the last
    report or `notSent` after a refusal; outside it, at each early return before `report` or `sendStop` is reached:
    a worker held for its manager's review (`skipHeldStop`, from `decideFinishedTurn` and `stallTimeReached`), a
    worker owning an open form (the stall-mark skip), and a forgotten or unlinked worker (the returns in `report`,
    `finished`, `decideFinishedTurn` and `stallTimeReached`);
  - the stall and process-end paths: `Stop of this turn: worker-stalled` or `Stop of this turn: worker-ended`.
  A stop the gate blocks sends no report and calls no `stopped`: the gate's outcome rides the turn's final report.
- Block text, exactly. After a report:

  ```
  Stop of this turn:
  <the report's fact lines, as `factLines` builds them, the gate line and the `Facts unknown` and `Flagged stops in a row` lines included>
  Flagged: yes|no
  ```

  `Flagged: yes` when `isFlagged(facts, gate)` is true, `no` otherwise and when facts were not read. The single-line
  forms (cap, not reported, stalled, ended, closed) carry no fact lines and no `Flagged` line. `stopBlock` lives in
  `stop-reports.ts` and is the one place that builds it.
- Then, after a blank line:

  ```
  Follow-ups not started:
  - <ledger>/I<n> · rank <r>|unranked · <title, else request text>
  ```

  At most 10 lines, then `- and <n> more`. Each title is collapsed to one line and cut to 120 code points (as
  `cutToCodePoints` in `src/shared/cut-to-code-points.ts`, which `stop-reports.ts` already imports). `Follow-ups not started: none` when the list is empty;
  `Follow-ups not started: unavailable (<reason>)` when the read fails, so a failed read never strands the result.
- Release: on `stopped`, every result held for that worker is released in send order, the stop block and the
  follow-ups block appended to the last one only (`releaseMessage(id, null)` for the rest).
- Cap: 60 000 ms from the first held result of the turn; a second result does not move it. When it fires, every held
  result is released the same way with `Stop of this turn: not landed after 60 s`. The cap alone ends a long
  gate-blocked turn. Inject the clock and timer so the test drives the cap without waiting.
- Other releases, at once with a single-line stop block: the worker is unlinked or its row closes (`worker closed`),
  the manager's row closes (`manager closed`). `dispose` clears every cap timer and releases nothing (restart's
  `restore()` re-owes). Every release clears its cap timer.
- Follow-ups list: read fresh with `freshDomainCardsOf(managerRow)` (managers `start.ts`) at release time. A card is
  listed when its `route` is `follow-up`, its state is `new` or `routed`, and its `rows` is empty. Order: one sort
  across all the manager's ledgers by `rank` ascending (unranked last), then id number, then the ledger's root-first
  order. Pure function `unstartedFollowUps` owns the filter and order.
- `intake-state.ts` `readItem` reads `route` (string or null) and `rank` (null when missing or not a positive whole
  number) into the new `Initiative` fields. The board shows nothing new.
- Wiring in `start.ts`: build the result hold before `reports`, pass `reports` its `stopped` dep, and register
  `holdResults` with the hold's test.
GIVEN a linked worker sends a result and its stop report lands 2 s later WHEN the manager's mail is read THEN one result message arrives after the stop, ending with the stop block (flagged as the report was) and the follow-ups block, and the Messages view shows the worker's own text
GIVEN the stop gate blocks once and the worker sends a second result before its final stop WHEN the final stop lands THEN both results arrive in order and only the second carries the blocks
GIVEN no stop within 60 s WHEN the cap fires THEN the result arrives with `Stop of this turn: not landed after 60 s`
GIVEN a held result WHEN it is sent THEN its cards close once and one install card opens, before the stop
GIVEN cards I3 (follow-up, routed, rank 2), I5 (follow-up, new, unranked), I7 (follow-up, routed, rank 1, one row), I8 (follow-up, parked, rank 1), I9 (worker, routed) WHEN `unstartedFollowUps` runs THEN it returns I3, I5
GIVEN a result from a session with no manager, or a demo-linked worker WHEN sent THEN it is delivered at once as today
Tests:     `result-hold.test.ts`: release on stop; gate block with two results; cap at 59 999 ms (held) and 60 000 ms
           (released); a second result not moving the cap; `not reported` release; `worker-stalled` and
           `worker-ended` releases; worker closed; `dispose` releases nothing; no-manager and demo-link pass-through;
           follow-ups `none`, more than 10, and `unavailable`. `unstartedFollowUps` as one table test, with a
           two-ledger row (same rank, same id number). `intake-state.test.ts`: rows for `rank` and `route` parsed and
           a bad rank read as null. `stop-reports.test.ts`: the report still sends unchanged; `stopped` is called once
           per turn end with the pinned block on each path above. `mailbox-service.test.ts`: `holdResults` and
           `releaseMessage` (held receipt, suffix at delivery only, `restore()` re-owes with no suffix). The
           `resultHeard` test file: a held result closes its cards once and opens one install card.
Done when: compiles; the test gate runs the tests above
Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `src/plugins/managers/contract.ts`, `main/intake-state.ts`, `main/stop-reports.ts`, `main/start.ts` exist to modify | wigley-ai-gui@mgr-retro-1216 | tree | holds | each present at 8d9c62fa9 |
| `src/plugins/mailbox/contract.ts`, `main/mailbox-service.ts`, `main/delivery.ts`, `main/policy.ts` exist to modify | wigley-ai-gui@mgr-retro-1216 | tree | holds | each present at 8d9c62fa9 |
| `src/plugins/managers/main/result-hold.ts` and `result-hold.test.ts` do not exist yet (create) | wigley-ai-gui@mgr-retro-1216 | tree | holds | neither path exists at 8d9c62fa9 |
| test files `intake-state.test.ts`, `stop-reports.test.ts`, `mailbox-service.test.ts`, and `start.test.ts` holding the result and install-card tests | wigley-ai-gui@mgr-retro-1216 | tree | holds | all present; `src/plugins/managers/main/start.test.ts` 1421 (install card helper), 1529, 1546 (`kind: 'result'` cases) |
| `Initiative` in managers `contract.ts` has `id`, `text`, `title`, `state` (incl. `new`, `routed`, `parked`) and `rows`, and no `rank` or `route` yet | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/contract.ts` 146–169 |
| a card id is `<ledger>/I<n>`, so a line can print it and sort by id number | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/contract.ts` 44–57 (`CardId`, `cardIdOf`, `cardRefOf`) |
| `intake-state.ts` `readItem` builds an `Initiative` from each `intake show --json` item, and the reader takes version 3 only | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/intake-state.ts` 92–101 (version 3), 215–281 (`readItem`; reads no `route` or `rank` today) |
| `intake show --json` items carry `route` (with `follow-up` a route value), `request`, `title` and `rows` | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/intake/intake` 31 (`ROUTES` holds `follow-up`), 55–58 (`ITEM_FIELDS`), 1381–1383 (`item_json`) |
| intake item field `rank` (int ≥ 1 or null) in `intake show --json` | plan | sibling | holds | `01-intake-rank.md` Produces and Decisions (`--json` carries `"rank"` on every item; `JSON_VERSION` stays 3) |
| a worker's result is told apart as kind `result`, no `agentId`, and `Object.hasOwn(real.workers, workerRow) && real.workers[workerRow] === managerRow` as `resultHeard` tests it | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/start.ts` 1699–1701 (the link test); the `agentId === null` test lives in `src/plugins/mailbox/main/mailbox-service.ts` 257–260 (`refusalFor`), not in `resultHeard`, which tests only `senderRowOf` (start.ts 1695) |
| demo links are kept apart from the real state the hold reads | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/start.ts` 1216 (`isDemoRow`), 1750 (`state: () => real`); `src/plugins/managers/main/stop-reports.ts` 468 |
| the existing `delivery.hold(rowId)` holds all of a row's mail for the user's stop | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/mailbox/main/delivery.ts` 430–437, 284–287; `src/plugins/managers/main/start.ts` 1811–1815 |
| `sendNow` stores and logs the message, writes each recipient's first receipt, then calls `delivery.owe` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/mailbox/main/mailbox-service.ts` 307–343 (receipt 334, `owe` 337) |
| a `held` receipt state exists and is not final | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/mailbox/contract.ts` 264–282 |
| `OwedMail` can take a new field, and `outgoing()` builds every batch sent from it | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/mailbox/contract.ts` 320–330 (`OwedMail`, `OutgoingMail`); `src/plugins/mailbox/main/delivery.ts` 109–117, used at 304 and 358 |
| `messagesOf` and the Messages view read the stored body, so a delivery-time suffix leaves them unchanged | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/mailbox/main/mailbox-service.ts` 385–402, reading `messages` stored at 324 with `body: request.body` (293) |
| `restore()` re-owes a message whose last receipt is `held` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/mailbox/main/mailbox-service.ts` 412–426; `src/plugins/mailbox/main/owed.ts` 4 (`OWED_STATES` holds `held`), 39–64 |
| a user stop hold on the manager's row still blocks owed mail | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/mailbox/main/delivery.ts` 284–287 and 334–342 (`held.has(rowId)` closes the row to delivery and to a lead) |
| a delivered message's receipt goes to `delivered` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/mailbox/main/delivery.ts` 251–256 |
| the worker's send does not wait on its result's final receipts, so holding delivery does not hold the worker's turn | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/mailbox/main/mailbox-service.ts` 342 returns `receipts` as a promise; only `src/plugins/forms/main/review.ts` 501 and `src/plugins/workflow/main/stage-reviews.ts` 212 await one, for their own sends |
| `resultHeard` fires on the manager's first receipt of the result, at the send, and reads the stored body | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/start.ts` 230–246 (`firstReceiptsMail`), 1673–1728 (`message.body` at 1721); first receipt written at the send, `src/plugins/mailbox/main/mailbox-service.ts` 332–334 |
| the completion notice closes cards with the result text as evidence and `installNeededOf` reads only that text | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/completion-notice.ts` 84–93, 158–175 |
| `createStopReports` takes a deps object an optional `stopped` dep can join, and `sendStop` is where every report is sent | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/stop-reports.ts` 467–490 (`StopReportsDeps`), 605–723 (`sendStop`, both `sendEvent` calls) |
| a report skipped as a repeat of the last one, or refused (`notSent`), reaches `sendStop` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/stop-reports.ts` 630–637 (repeat skip inside `sendStop`), 672–675 (`notSent`); `src/plugins/managers/main/send-event.ts` 7–39 |
| a worker held for its manager's review (`skipHeldStop`), a worker owning an open form, and a forgotten or unlinked worker end the turn at early returns where `stopped` can be called (task text corrected) | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/stop-reports.ts`: `skipHeldStop` (791–806) is called from `decideFinishedTurn` 868–872 and `stallTimeReached` 822–825, which return without `report` or `sendStop`; the open-form skip exists only at a stall mark (818–821) and returns before `report`; a forgotten or unlinked worker returns in `report` 577–582 before `sendStop`, and in `finished` 895–899, `decideFinishedTurn` 862–866 and `stallTimeReached` 814–817. "Called once for each turn end that reaches `sendStop`" never covers these three: `stopped` must be called at those return points, or only the cap releases them |
| the stall and process-end paths go through `sendStop` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/stop-reports.ts` 559–561 (stall), 900–903 and 593–600 (rested), both reaching 680–688 |
| `worker-stalled` and `worker-ended` are the stall and process-end event kinds | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/mailbox/contract.ts` 20–23, 117–128; `src/plugins/managers/main/stop-reports.ts` 438–465 |
| a stop the gate blocks sends no report, and the gate's outcome rides the turn's final report | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/start.ts` 1804–1816 (a block continues the turn; `reports.finished` runs on `chat.turnFinished`); `src/plugins/managers/main/stop-reports.ts` 567 (`gate.outcomeOf` read at the report) |
| `factLines` builds the report's fact lines, the gate, `Facts unknown` and `Flagged stops in a row` lines included (task text corrected) | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/stop-reports.ts` 370–380: after the gate line `factLines` appends `Facts unknown for <root>: …` lines and `Flagged stops in a row: <n>.`, so the gate line is last only when neither follows |
| `isFlagged(facts, gate)` gives the flagged value, and needs read facts | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/stop-reports.ts` 389–400 (module-private), used at 693–697 |
| `cutToCodePoints` cuts a title to a code-point count, as forms uses it | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/shared/cut-to-code-points.ts` (shared, not in forms; forms imports it, `src/plugins/forms/main/kinds/finding/finding-format.ts` 28; stop-reports already imports it at 6); its last point becomes `…` when cut |
| `freshDomainCardsOf(managerRow)` in managers `start.ts` reads the manager's ledgers' cards fresh, root first | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/start.ts` 1605–1619 (a local const inside start, not exported) |
| `start.ts` builds `reports` with `createStopReports`, so the hold can be built before it and `holdResults` registered there | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/start.ts` 1749–1765 |
| a worker's unlink, a worker's row close and a manager's row close are heard in managers `start.ts` | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/start.ts` 1510–1550 (`closed` on `sessions.closed`, `sessions.ended`, `chat.sessionClosed`; worker and manager close told apart), 1363–1371 (`attach` with a null manager detaches), 1267–1276 (a worker tagged manager is detached); no single unlink event, each path goes through `applied` |
| a clock and timers can be injected | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/managers/main/stop-reports.ts` 480–482 (`now`, `timers: Timers`); `src/plugins/managers/main/start.ts` 1758–1759 |
| a result from a session with no manager is delivered at once today | wigley-ai-gui@mgr-retro-1216 | tree | holds | `src/plugins/mailbox/main/mailbox-service.ts` 331–339 (every recipient owed at the send); `src/plugins/mailbox/main/policy.ts` 8 (`result`: `interrupt`) |

## Proof

Commit 9af901309 · proof: diff read: Initiative.route/rank, holdResults/releaseMessage in mailbox contract, stopBlock exported, result-hold module wired in start.ts; tsc --noEmit clean at 9af901309 · concerns: a slow stop report can release a later turn's result with the earlier stop (no turn id); release to a row closing mid-release stays owed; quit owes held results unsuffixed; cap vs stop race ruled out by inspection only; resultHold const used in setReal declared ~600 lines later (TDZ if setReal runs before it); oxfmt not run; outside Files: mailbox/main/start.ts, agent-form-fakes.test-support.ts, demo-steps.ts and nine test builders (route/rank null); policy.ts unchanged
