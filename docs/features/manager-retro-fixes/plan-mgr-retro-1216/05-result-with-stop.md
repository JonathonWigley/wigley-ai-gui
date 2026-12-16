# 05 — A worker's result carries its stop and the unstarted follow-ups

Status: not started
Type: Task
Rung: deep · crosses the mailbox and managers plugins through async delivery timing: a held message released by a later stop event, a cap timer, and the stop gate's block-and-continue
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/contract.ts` · modify `src/plugins/managers/main/intake-state.ts` · modify `src/plugins/managers/main/stop-reports.ts` · create `src/plugins/managers/main/result-hold.ts` · modify `src/plugins/managers/main/start.ts` · modify `src/plugins/mailbox/main/mailbox-service.ts` · modify `src/plugins/mailbox/main/policy.ts` · test `src/plugins/managers/main/result-hold.test.ts` · test `src/plugins/managers/main/intake-state.test.ts` · test `src/plugins/managers/main/stop-reports.test.ts` · test `src/plugins/mailbox/main/mailbox-service.test.ts`
Trees:     wigley-ai-gui@mgr-retro-1216 (worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-mgr-retro-1216`) · ai@mgr-retro-1216 (the intake JSON shape, worktree `/Users/jonathonwigley/Documents/.worktrees/ai-intake-show-filters`)
Consumes:  intake item field `rank` (int ≥ 1 or null) in `intake show --json` ← 01
Produces:  `Initiative.rank: number | null` in `src/plugins/managers/contract.ts`
           `export function unstartedFollowUps(cards: readonly Initiative[]): Initiative[]` in `src/plugins/managers/main/result-hold.ts`
           `export function createResultHold(deps): ResultHold` in `src/plugins/managers/main/result-hold.ts`, whose `ResultHold` takes a worker's held result and a stop report and releases the result once
Decisions:
- Which results: a `result` message whose sender is a worker linked to a manager and whose recipient is that manager
  (the same test `refusalFor` in `mailbox-service.ts` uses: kind `result`, no `agentId`, `managerOf(row) !== null`).
  Every other message is delivered as today.
- Hold: the mailbox stores the message as today, but does not deliver it to the manager. Use the mailbox's existing
  hold (`mailbox.hold` / `heldCount`, wired in managers `start.ts`) if it can hold one message and later release it
  with an amended body; otherwise add the smallest mailbox API that does (hold a stored message by id, release it
  with text appended to its body), with a test in `mailbox-service.test.ts`.
- Release: when `stop-reports.ts` sends the worker's next stop report (`sendStop`, the `sent` callback), the held
  result is released with two blocks appended after a blank line, in this order, exactly:

  ```
  Stop of this turn:
  <the stop report's fact lines and gate line, as `factLines` and `gateText` produce them>
  Flagged: yes|no

  Follow-ups not started:
  - <ledger>/I<n> · rank <r>|unranked · <title, else request>
  ```

  `Follow-ups not started: none` when the list is empty. Build the stop block from the same values the stop report
  sends; do not re-read git.
- The stop report itself is still sent and recorded as today (`needsManager` unchanged), so the manager's history
  keeps both.
- Gate block: when the stop gate blocks and the worker's turn continues, the hold waits for the turn's final stop
  report. A second `result` in that turn is held too; on release every held result is delivered in send order and
  the blocks are appended to the last one only.
- Cap: release a held result 60 000 ms after its send when no stop report came, with the stop block reading
  `Stop of this turn: not landed after 60 s` and the follow-ups block as above. Inject the clock and timer so the
  test drives the cap without waiting. A process end (`worker-ended`) or a stall (`worker-stalled`) releases the hold
  at once the same way, its first block line naming the event (`Stop of this turn: worker-ended`).
- Follow-ups list: read fresh with `freshDomainCardsOf(managerRow)` (managers `start.ts`) at release time. A card is
  listed when its route is `follow-up`, its state is `new` or `routed`, and its `rows` is empty. Order by `rank`
  ascending, unranked last, ties by id number, across the manager's domains in their root-first order. Pure function
  `unstartedFollowUps` owns the filter and order.
- `intake-state.ts` reads `rank` from each JSON item into `Initiative.rank` (null when missing or not a positive whole
  number). The board shows nothing new.
- The completion notice (`resultHeard`, `completionNotice.result`) keeps working on the delivered result: it reads the
  message the manager receives, now after the stop. Check its card-close and install-card paths still fire once.
GIVEN a linked worker sends a result and its stop report lands 2 s later WHEN the manager's mail is read THEN one result message arrives after the stop, ending with the stop block (flagged as the report was) and the follow-ups block
GIVEN the stop gate blocks once and the worker sends a second result before its final stop WHEN the final stop lands THEN both results arrive in order and only the second carries the blocks
GIVEN no stop within 60 s WHEN the cap fires THEN the result arrives with `Stop of this turn: not landed after 60 s`
GIVEN cards I3 (follow-up, routed, rank 2), I5 (follow-up, new, unranked), I7 (follow-up, routed, rank 1, one row), I8 (follow-up, parked, rank 1), I9 (worker, routed) WHEN `unstartedFollowUps` runs THEN it returns I3, I5
GIVEN a result from a session with no manager WHEN sent THEN it is delivered at once as today
Tests:     `result-hold.test.ts`: release on stop, gate block with two results, cap, worker-ended release, no-manager
           pass-through; `unstartedFollowUps` as one table test. `intake-state.test.ts`: a row for `rank` parsed and
           for a bad rank read as null. `stop-reports.test.ts`: the stop report still sends unchanged when a result is
           held. `mailbox-service.test.ts`: a case for the hold API if this task adds one.
Done when: compiles; the test gate runs the tests above
Commit:    one commit for the group

## Premises

## Proof
