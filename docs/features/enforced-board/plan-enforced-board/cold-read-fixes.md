# Cold-read fixes: plan-enforced-board

Plan folder: /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-enforced-board/docs/features/enforced-board/plan-enforced-board/
cold-04: all 7 gaps were already applied by the main session; not redone.

## cold-01-02
- cold-01-02#1 · 01 · fixed: the writing process takes a non-blocking flock on `.pusher.lock` before it returns and passes the locked descriptor to the child (`pass_fds`, `--lock-fd <n>`). A held lock starts no pusher. A spawn `OSError` closes the descriptor. Rows: `test_background_write_holds_the_pusher_lock_before_it_returns`, `wait_for_pusher` between multi-write rows.
- cold-01-02#2 · 01 · fixed: wigley-push takes no writer lock when `wigley-agents/domains` does not exist. Row added.
- cold-01-02#3 · 01 · fixed: renumbers are appended only after `commit -q --no-edit` returns 0 in `_merge_reconciling`. Row for an aborted merge that logs nothing.
- cold-01-02#4 · 01 · fixed: after round 5, a final step-1 check runs under the writer lock. When commits are still pending, the run ends with the reason `the push did not settle in 5 rounds`. Row `test_pusher_ends_with_its_reason`.
- cold-01-02#5 · 01 · fixed: rows for the crash status, a pusher that cannot start (commit left pending), and a foreground `LockHeld`. The coalescing row was reworded.
- cold-01-02#6 · 02 · fixed: `task start` prints `op["id"]`, the started task (pick (a)).
- cold-01-02#7 · 02, 03, 13, plan.md · fixed: `origin.id` is qualified `<from>/I<n>`, so `_renamed_id` rewrites it in every ledger. `InitiativeOrigin.id` is a `CardId`. 13 fixes the intake README lines.
- cold-01-02#8 · 02 · fixed: `SETTABLE_STATES` is the `--state` choices constant, so `offered` and `captured` cannot be set by hand. Rows added.
- cold-01-02#9 · 02 · fixed: `show --json` gets the ledger path from `git -C <root> rev-parse --show-prefix`, falling back to `<ledger>/intake.jsonl`. Row added.
- cold-01-02#10 · 02 · fixed: Files gain the retro `manager_checks/sources.py` and `tests/test_manager_checks_intake.py`. The fold follows the tool (`offered` is open, `captured` is not). The handoff tool stays as it is, since it reads `open` from `show --json`. Done when gains the retro tests.
- cold-01-02#11 · 02 · fixed: test rows for the capture trim and refusals, plus the other listed behaviours.

## cold-05-07
- cold-05-07#1 · 05, 09, plan.md · fixed: `Capture.settled(rowId)` added. The gate awaits `settled`, then `cards`, inside one `CARDS_DEADLINE_MS` race. Rows `settled` and `handler_WaitsForPendingCaptures` (pick (b)).
- cold-05-07#2 · 03, 05, 09, plan.md · fixed: `refresh(ledgers?)` per C3. The gate refreshes only the row's ledgers.
- cold-05-07#3 · 05 · fixed: every captured card in the row's ledgers blocks, because `ledgerByRow` gives each ledger to one manager row (pick (a)).
- cold-05-07#4 · 05 · fixed: the streak keeps the set of named cards, and the let-through marks only cards a block named. Row `handler_MarksOnlyNamedCards` (pick (b)).
- cold-05-07#5 · 05 · fixed: rung changed hard → deep.
- cold-05-07#6 · 05 · rejected: D21 settles the 05 → 04 edge (05 builds on chat/contract.ts as 04 leaves it); the edge stays.
- cold-05-07#7 · 05 · fixed: capture table rows, chat start rows, `handler_StreakRows`, and a timed-out read that marks nothing.
- cold-05-07#8 · 07 · fixed: the gate reads a plan hold through the peer's `reviewerAtTurnEnd` (captured at turn end), not through the folded flow. stop-reports reads `planHeld(workerId, runStartedAt)` by `isHeldForReview` and `heldAt >= runStartedAt`.
- cold-05-07#9 · 07, plan.md · fixed: `StopGateDeps` gains no `planHeld`; the one dep is `reviewerAtTurnEnd`. `StopReportsDeps.planHeld` is the stop-reports reader. plan.md § File Structure was updated.
- cold-05-07#10 · 07, plan.md · fixed: the silent line comes from the mail read alone (`MAIL_DEADLINE_MS = 2_000`, run beside the facts read), with the startedAt-null rule (pick (b)).
- cold-05-07#11 · 07 · fixed per D13: a ticked plan box does not suppress the silent line; it still suppresses the changed-root line (pick (b)).
- cold-05-07#12 · 07 · fixed: `worker-ended` wakes only while `running` (a turn heard and not finished) and the terminal is null (pick (b)).
- cold-05-07#13 · 07 · fixed: the body lines and fields of an own-work `worker-stopped` are pinned, and the wiring was updated.
- cold-05-07#14 · 07 · fixed: the rested path gets the same generation and `managerOf` check as the idle path. Row added.
- cold-05-07#15 · 07 · fixed: rows for `forget` clearing the run start, plus the other listed rules.
- cold-05-07#16 · 07 · fixed: the first step greps for `reviewerAtTurnEnd` and stops when it prints nothing.

## cold-06-10
- cold-06-10#1 · 06, 09 · fixed per R6-1: sets `answer` only on a card with no waits, or one waiting `answer` with a text this module applied. Clears with `clears: 'answer'` only when no tracked open round names the card. `initiative` dep added; `forget` clears only the row's cards. Rows added.
- cold-06-10#2 · 06 · fixed per R6-2: the returned-round builder in `forms/main/round.ts` copies `cards`. Files gain round.ts and its test; row added.
- cold-06-10#3 · 06, 09, plan.md · fixed per R6-3: post, mark and install are each guarded with their own log line, and the install card opens only for an open or undefined card. 09 calls `result` before the close. New signature `result(workerRow, { text, pushed, managerRow, cards })`; the deps drop `managerOf` and `cardsOf`.
- cold-06-10#4 · 06, 09 · fixed per R6-4: Files gain `completion-check.ts`, with `CompletionCheckEvent = StopGateEvent` as an alias; 09 deletes it with the file.
- cold-06-10#5 · 02, 03, 10, 13, plan.md · fixed per R6-5: the item and `show --json` v2 gain `closed` (the close `at`, cleared by `reopen`). `Initiative.closed: number | null`. Done today tests `closed >= since`. Row: a done card that gets an unlink stays out of Done today. 13 adds the README line.
- cold-06-10#6 · 10 · fixed per R6-6: `rearm()` runs at the end of each draw, on holder dispose and on dispose. Row added.
- cold-06-10#7 · 06, 10 · no gap: the reviewer listed only clean checks.

## cold-09-13-14
- cold-09-13-14#1 · 03, 04, 09, plan.md · fixed: new watch dep `ready: Promise<unknown>`, and the first `rescan()` waits for it. 09 wires `ready: firstBasesSet.then(() => cardLinks.restore(…))`. Row `ready_HoldsTheFirstList` (pick (b)).
- cold-09-13-14#2 · 08, 09 · fixed: the reset list is created once the watch snapshot is `listed` (pick (b)).
- cold-09-13-14#3 · 09 · fixed: the result handler acts only on a message's first receipt for `rowId`, and never on a `dropped` one (pick (b)).
- cold-09-13-14#4 · 09 · fixed: the handler reads the cards and the manager before its first await.
- cold-09-13-14#5 · 03, 06, 09 · fixed by the `clears` field (cold-04) and R6-1: a waits-null move clears only its own kind. Stage review gains the `revising →` released row (pick (b)).
- cold-09-13-14#6 · 09 · fixed: the stderr prefix becomes `hold-reminder hook:`, and the `turnFinished` comment in `start.ts` is rewritten.
- cold-09-13-14#7 · 09 · fixed: `replyOf` and `modeOf` move to `hold-note.ts`. A request with no reply passes (`{ remind: false }`). Row added.
- cold-09-13-14#8 · 09 · fixed: `markManager(rowId)` is extracted in `start.ts`, and both `tell_user` and the notice call it.
- cold-09-13-14#9 · 09 · fixed: rows for a second receipt handled once, a dropped receipt, and the other listed rules.
- cold-09-13-14#10 · 13 · fixed: Files gain `manager-handoff/SKILL.md` (the `--waits answer` line), the app `AGENTS.md` (managers lines ~718, ~741, ~749 and the new file list), the `manifest.ts` header comment, and `docs/features/agent-chat/design.md` (`start_session` `cards`). No forms feature doc exists; `forms/SKILL.md` (06) is checked.
- cold-09-13-14#11 · 13 · fixed: Done when names the app's typecheck and lint, plus `python3 -m unittest discover -s wigley-agents/tools/<tool>/tests` for intake, store-git, decision, research and wigley-push, plus the retro tests.
- cold-09-13-14#12 · 09, 14 · fixed: 09 adds the drive switch `MANAGERS_DRIVE_REAL_INTAKE=1` plus `DECISION_DOMAINS_ROOT`, which runs through the real `services.processes` and logs `drive: real intake on <root>`. 14's setup puts the ai worktree's intake first on `PATH`, points the root at a scratch clone with a bare remote, and stops when the log line is absent.
- cold-09-13-14#13 · 14 · fixed: the checks use a `managers.seed` manager (`managers seed boss`, profile `work`) and its worker. "demo" was replaced throughout, except the Initiatives demo samples in check 9. `usage.seed` is seeded with a plan named `work`.
- cold-09-13-14#14 · 14 · fixed: check 3 uses a scratch repo with a bare remote, one pushed and one unpushed commit, as the worker's cwd. Check 4's background case uses the fake harness's way to hold a task open; when there is none, the case is recorded as not checked, with the reason.

## cold-11-12
- cold-11-12#1 · 12 · fixed: Files and Tests gain `src/shared/agent-plugin.test.ts` with the `HOOK_ROWS` row `{ event: 'Stop', matcher: undefined, script: 'scripts/stale-list-gate/hook.py', mode: 'stop', timeout: 5 }`.
- cold-11-12#2 · 12, 13 · fixed: the all-pending rule records the `at` of the latest live main-agent write and holds while that `at` is at or after `flow.runStart?.carrySince`. The rule is read at the stop, so a claim after a write still counts it. GIVEN and rows changed to time; row added for write-then-claim. 13 fixes workflow design.md ~483–486.
- cold-11-12#3 · 12 · fixed: the all-pending rule requires `not deps.stageFinishes(flow)`. Row: done with every task pending and a write in the run → `{ remind: false }`.
- cold-11-12#4 · 12 · fixed: Decision 3 documents that a manager row is judged only while its claimed run is unfinished, because `decidingWorkflow` then hands tracking to the untracked Manager base flow. Row added.
- cold-11-12#5 · 11 · for main session: this changes the step tag the user sees. (a) Any main-agent Bash call counts as work, so a question answered with `git log` on a finished run starts a new run, tagged `No workflow`, with a fresh list. (b) A read-only Bash is not work. This needs a list of read-only commands, or a classifier over the command line, kept in the app, so a finished run stays finished across look-ups. 11 is unedited for it.
- cold-11-12#6 · 11 · fixed: Decision 10a. A stage entered from a `land`-slot stage keeps that stage's `enteredFrom`, so a reopen from `closed` returns to make, review or fix, not to land. Row added (pick (b)).
- cold-11-12#7 · 11 · fixed: rows for the resets of `stepReportedInTurn` and `turnFacts`, the `workResumed` field resets, answered and closed, and `sameFlow`. Files gain `declared/build-main.ts`.
- cold-11-12#8 · 11 · fixed: Decision 2 states that every path counts for `fileWritten`, and no filter is added (pick, below).

## Rulings (cold-03-08 C1–C10)
- C1 · 03, 05, 08, 10, plan.md · fixed: `Initiative.id` is a `CardId` set by `cardIdOf`, and `initiativeOf` matches by equality. Row in `readLedgerShow_ReadsVersionTwo`. 03 notes that no production code reads `Initiative.id` today (`intake-state.ts:189` sets it), and adds a grep step before the commit.
- C2 · 08, plan.md · fixed: `ResetsRecord` is profile → plan row `kind` → `{ ahead, sent }`. Every row's window passing is a reset that sends the list. Row: two rows at different times, app closed across the nearer one.
- C3 · 03, 05, 09, plan.md · fixed: `refresh(ledgers?)`. Every pending refresh settles with the last snapshot on a rescan, a failed list and dispose. Rows in `refresh_ShowsEveryLedgerAgain`.
- C4 · 03, plan.md · fixed: `moved` in `STATES` and `Initiative.state`, read with `open: false`. Row added.
- C5 · 03, 05, 06, plan.md · fixed: `UNROUTED_PREFIX = 'Unrouted'`, with `unrouted` derived as the ruling states. `UNROUTED_WAITS` is built from the prefix. Form-card-waits never sets on a card with waits.
- C6 · 03 · fixed: `installTitle` collapses whitespace, trims, prefixes `Install: ` and cuts by `cutToCodePoints` to 40 code points. Row for a long multi-line text.
- C7 · 04 · fixed: the `start_session` `cards` description names the ledger as `intake ledgers` lists it and says aliases are not read.
- C8 · 03 · fixed: `start` also writes on a `parked` card. Row added.
- C9 · 03 · fixed: calls queued before `dispose` resolve without a run. Row in `dispose_StopsWrites`.
- C10 · 08 · fixed: a rejected `saveResets` is logged and the list still sends. Rows for `usage: null` and `resetsAt: null`. New signature `resetListText(resetAt, now, cards)`; the body uses `resetTimeText` from `src/shared/clock-text.ts`, which shows the date when the reset is not today.

## Rulings (cold-06-10 R6-1 to R6-6)
- R6-1 · 06, 09 · fixed: see cold-06-10#1.
- R6-2 · 06 · fixed: see cold-06-10#2; waves re-run.
- R6-3 · 06, 09 · fixed: see cold-06-10#3.
- R6-4 · 06, 09 · fixed: see cold-06-10#4.
- R6-5 · 02, 03, 10, 13 · fixed: see cold-06-10#5. The ai intake README needs the field; 13 adds it.
- R6-6 · 10 · fixed: see cold-06-10#6.

## Picks
Each pick is written into the task's Decisions with its reason, plus a test row where it is testable.
- cold-01-02#6 (a): `task start` prints the started task's id. One line names the event the user asked for.
- cold-01-02#7: a qualified `origin.id`, so a renumber reaches it from every ledger (one truth).
- cold-01-02#10: edit the retro `sources.py`; the handoff tool stays, since it reads `open` from the tool.
- cold-05-07#1 (b): the gate awaits pending captures, so a card in flight is never missed.
- cold-05-07#3 (a): every captured card in the row's ledgers blocks; `ledgerByRow` makes a shared ledger impossible.
- cold-05-07#4 (b): the let-through marks only the cards a block named. A card captured after the nudges gets its own nudges.
- cold-05-07#10 (b): the silent line comes from the mail read alone, so a slow facts read cannot drop it.
- cold-05-07#11 (b), per D13: a ticked box does not suppress the silent line.
- cold-05-07#12 (b): `worker-ended` wakes only while a turn was running, so a death mid-turn is never lost.
- cold-09-13-14#1 (b): a `ready` dep that holds the watch's first list.
- cold-09-13-14#2 (b): the reset list is created after the snapshot is `listed`.
- cold-09-13-14#3 (b): act on a message's first receipt only.
- cold-09-13-14#5 (b): settled by `clears` plus R6-1. Residual risk: a worker form's `answer` and a manager form's `answer` share a kind, mitigated by the set-only-when-no-waits rule.
- cold-11-12#4: a manager row is judged only while its claimed run is unfinished (documented, not changed).
- cold-11-12#6 (b): a reopen returns to the working stage (make, review or fix), via 10a.
- cold-11-12#8: every path counts for `fileWritten`. A scratch write is still work the list should show; a path filter would hide real edits.

## Wave check (final)
`python3 .../plan.py waves <plan folder> --check` → exit 0. Waves are unchanged:
- Wave 1: 01, 03, 07, 11
- Wave 2: 02, 04, 06, 10
- Wave 3: 05, 08
- Wave 4: 09
- Wave 5: 12
- Wave 6: 13
- Final: 14

No edge was added or removed, so plan.md's wave table and critical path stand. Full output is in /var/folders/kg/3437fxqn5951fhgt26r2rpw80000gp/T/enforced-board/waves-final.txt.

Changed: 05's rung, hard → deep. No edges changed.
