# 07 — Worker stops wake only on silence

Status: done
Type: Task
Rung: deep · changes when a resting manager starts, across stop-reports' async settle and stall paths, the mailbox event contract and the delivery policy
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/mailbox/contract.ts`
- modify `src/plugins/mailbox/main/policy.ts`
- modify `src/plugins/managers/main/stop-reports.ts`
- modify `src/plugins/managers/main/stop-gate.ts`
- modify `src/plugins/managers/main/start.ts`
- modify `src/plugins/mailbox/page/demo-steps.ts`
- modify `src/plugins/mailbox/main/mail-store.test-support.ts`
- test `src/plugins/mailbox/main/policy.test.ts`
- test `src/plugins/managers/main/stop-reports.test.ts`
- test `src/plugins/managers/main/stop-gate.test.ts`

First step: run `git grep -n reviewerAtTurnEnd -- src/plugins/workflow/contract.ts src/plugins/managers/main/stop-gate.ts`
in the app worktree. When it prints no line in either file, the peer's commits are not rebased in (plan.md
§ Preconditions): stop and report that to the main agent before any edit.

Consumes: nothing from another task. Existing members: `MailboxMainExports.messagesOf`, `ownsOpenForm` (`owns-open-form.ts`),
`StopGate.outcomeOf` / `eventSent`. From the Worker Gaps Batch peer (branch `stop-gate-plan-hold`, commit 9df6888f3 on `worker-layer`, rebased in before
this task: plan.md § Preconditions): the workflow export `reviewerAtTurnEnd(sessionId)` (`src/plugins/workflow/contract.ts`,
`main/start.ts`), which folds a hypothetical `turnEnded` on the worker's flow and returns the reviewer only when this
turn end begins a hold (the flow enters planReady, or is held again after a send-back), else null. A hold left from an
earlier turn returns null, which is what a run's terminal action needs: an old hold is no news; and the peer's edit to `stop-gate.ts`, which counts a stop as accounted for when that reviewer is the
worker's manager. That edit lands first, and this task builds on `stop-gate.ts` as the peer left it.

Produces:
- `src/plugins/mailbox/contract.ts`:
  - `export type TerminalAction = { on: 'result' | 'blocker' | 'question'; message: number } | { on: 'open-form' } | { on: 'plan-hold' };`
  - `EventData` `worker-stopped` becomes `{ kind: 'worker-stopped'; worker: StoppedWorker; needsManager: boolean; terminal: TerminalAction | null; waitingOn: 'own-work' | null }`
  - `EventData` `worker-ended` becomes `{ kind: 'worker-ended'; worker: StoppedWorker; needsManager: boolean; terminal: TerminalAction | null }`
- `src/plugins/mailbox/main/policy.ts`: `DIRECT_DELIVERY['worker-stopped'] = 'next-turn'`, `DIRECT_DELIVERY['worker-ended'] = 'next-turn'`; the private `needsManager(message)` reads both kinds.
- `src/plugins/managers/main/stop-reports.ts`:
  - `createStopReports` returns `{ started(sessionId: string): void; finished(event: { sessionId: string; how: 'idle' | 'rested' }): void; forget(sessionId: string): void; dispose(): void }`
  - `StopReportsDeps.mailbox` becomes `Pick<MailboxMainExports, 'send' | 'messagesOf'>`
  - `StopReportsDeps` gains `planHeld(workerId: string, runStartedAt: number | null): boolean`
  - `stopReportText`'s argument gains `terminal?: TerminalAction | null` (null: the silent line; undefined: no line)
- `src/plugins/managers/main/stop-gate.ts`: `export function sentToManager(mail: readonly RowMail[], workerId: string, managerId: string, startedAt: number | null): MailMessage[]` (today's private function, exported unchanged); `export function terminalActionOf(facts: { sent: readonly MailMessage[]; ownsOpenForm: boolean; planHeld: boolean }): TerminalAction | null`; `export const SILENT_STOP_LINE` (text pinned below); `export const MAIL_DEADLINE_MS = 2_000`. `StopGateDeps` gains no member: the gate reads a plan hold through the peer's `reviewerAtTurnEnd` dep. `terminalActionOf` lives in `stop-gate.ts`, beside `sentToManager`, because both the gate and `stop-reports.ts` call it and `stop-reports.ts` already imports from `stop-gate.ts`: the other way round would make the two files import each other.

Decisions:
- **The wake rule** (plan.md Design Overview, Wakes Q6; `docs/features/managers/design.md` § Worker stop events). `needsManager` is true:
  - on `worker-stopped`: exactly when `terminal === null && waitingOn === null`;
  - on `worker-ended`: exactly when the process ended mid-turn (`running`: a `started` heard with no `finished`
    since) and `terminal === null`.
  Every other stop event is `next-turn`. `worker-stalled` is unchanged (`interrupt`, no `needsManager`).
  `running` is a per-worker flag: `started` sets it, `finished` (idle or rested) clears it after it reads it, and
  `forget` clears it. A rest after a finished turn, which an earlier `worker-stopped` already reported, and a rest
  with no turn heard in this app run (after a restart) carry `needsManager: false` and ride the next turn, so one
  silent turn never wakes the manager twice (managers design.md § The wake rule: a process that died mid-turn wakes,
  a clean rest is recorded).
- **"The stop gate let it through"** is true of every `finished` call: chat's `turnFinished` fires only once the Stop hooks
  answered without a block, and the gate blocks at most `MAX_NUDGES` (2) stops in a row. So the rule reads no gate state;
  the gate's outcome still rides the event as today.
- **The gate nudges every silent stop (D13).** Today `judge` in `stop-gate.ts` blocks only when the window changed a
  clone and reported nothing, or left a needed check not passing. It gains one more line: when
  `deps.background(workerId) === 0` and `terminalActionOf({ sent, ownsOpenForm: deps.ownsOpenForm(workerId),
  planHeld: deps.reviewerAtTurnEnd(workerId) !== null })` is null, `missing` gains `SILENT_STOP_LINE` first:
  `You ended your turn with no result, blocker, question, open form or plan hold. Send your manager a result, blocker or question, or ask the user in a form.`
  The changed-root and check lines stay as they are, after it. `reviewerAtTurnEnd` is the peer's existing
  `StopGateDeps` member: the gate adds no `planHeld` dep, so one dep answers both the peer's "accounted for" rule and
  the silent line.
- **The silent line needs only the mail read.** The gate's stop read splits in two, run side by side: the mail read
  (`sent`, the window's mail since the worker's last stop that went through, as today) under its own
  `MAIL_DEADLINE_MS` (2 s), and the facts read under `FACTS_DEADLINE_MS` as today. `ownsOpenForm`,
  `reviewerAtTurnEnd` and `background` are synchronous. When the facts read times out or fails, `judge` still runs
  with the mail read: it adds the silent line when it holds and no changed-root or check line, and logs the facts
  miss as today's `not judged` line does. When the mail read times out or fails, the gate adds no silent line (it
  cannot tell) and logs `stop gate: mail of <worker title> not read: <reason>`; the stop report's own mail read then
  decides the wake. A window whose start is unknown (`startedAt === null`) counts no message, as 07's run rule says,
  so only an open form or a plan hold suppresses the silent line.
- **A ticked plan box** (`tickedPlanBox`) keeps suppressing the changed-root line as today, but not the silent line:
  a ticked box is no terminal action (D13 nudges every run-ending stop with no terminal action), so a worker that
  ticks a box and ends its turn without a message is nudged, and a stop still silent after the nudges wakes the
  manager. The streak, the let-through after `MAX_NUDGES` and the
  kept outcome are unchanged, so a stop still silent after two nudges goes through and its `worker-stopped` (terminal
  null) wakes the manager. A stop while the worker's own subagents or background tasks run (`background > 0`, the old
  `own-work`) gets no silent line and, with `waitingOn: 'own-work'`, wakes no one.
- **A run** is the worker's turn that just ended: from the last `started(workerId)` (chat's `turnStarted`) to the
  `finished` call, and for a stall mark's report, the last turn's start. With no start heard since the row's creation or
  `forget`, no message counts, so only an open form or a plan hold can be the terminal action (a stop then wakes rather
  than be missed).
- **Terminal action** (`terminalActionOf`), the first that holds:
  1. the newest message in `sent` whose kind is `result`, `blocker` or `question` → `{ on: kind, message: id }`;
  2. `ownsOpenForm` → `{ on: 'open-form' }`;
  3. `planHeld` → `{ on: 'plan-hold' }`;
  4. else null.
  `sent` is `sentToManager(await mailbox.messagesOf(managerId, now()), workerId, managerId, runStartedAt)`: the worker's
  main agent's own mail to its manager, at or after the run's start (`message.at >= runStartedAt`).
  `planHeld` differs by caller, since the two read at different times:
  - the gate (before the turn end folds) passes `deps.reviewerAtTurnEnd(workerId) !== null`: this turn end begins a
    hold, for any reviewer;
  - `stop-reports.ts` decides once the flow has settled (`decideFinishedTurn` waits on `isTurnSettled`), when a hold
    this turn began is already folded in, so `reviewerAtTurnEnd` would answer null. It passes
    `deps.planHeld(workerId, runStartedAt)`, which `start.ts` wires to: the worker's flow is `isHeldForReview(flow)`
    and `flow.review.heldAt >= runStartedAt` (both epoch ms; `StageReview.heldAt` is "when the hold began, epoch
    ms"), for any reviewer; with `runStartedAt` null, `isHeldForReview(flow)` alone.
  A worker held for its own manager's review is already accounted for by the peer's `stop-gate.ts` edit and
  `stop-reports`' existing skip while held for this manager's review, so `plan-hold` is seen only on a hold for another
  reviewer.
- **The read**: the mail read runs beside the facts read in `report`, under the same `FACTS_WAIT_MS` (5 s) deadline via
  `withinDeadline`; a `rested` stop runs the mail read alone under that deadline. A mail read that rejects or times out
  logs `stop report: mail of <worker title> not read: <reason>` (`timed out` for the deadline) and counts no message, so
  the stop wakes the manager.
- **The rested path is async now**, so it checks, as the idle path does, that the worker is still current after the
  mail read: it reads `generations` and `managerOf` before the read and, when either changed (a `forget` or an unlink
  during the read), sends nothing and logs the idle path's "forgotten or unlinked while read" line.
- **`waitingOn`** drops `'open-form'`: an open form is now a terminal action. `waitOf` returns only the own-work wait;
  the stall timer arms and runs exactly as today, and `stallTimeReached` still leaves a worker that owns an open form be.
- **Facts advance on every run end**: `reported` (each root's HEAD and the flagged streak) moves, and `gate.eventSent`
  runs, on every sent `worker-stopped` whose `waitingOn` is null, woken or not, since a `next-turn` event reaches the
  manager too. Today they move only on one that needed the manager. A `worker-stopped` waiting on own work carries the
  streak unchanged, as today's event that needed nothing does.
- **The report key** replaces its `needsManager` element with `[terminal?.on ?? '', needsManager]`, so a stop that turns
  from silent to answered is not dropped as a repeat.
- **Body lines**, after the flow line and before the reply lines, replacing today's open-form `waitLine`:
  - `result`, `blocker`, `question`: `It sent you a <on> (#<message>) this turn.`
  - `open-form`: `It waits on an open form of its own.`
  - `plan-hold`: `Its plan is held for review.`
  - null (a silent `worker-stopped` whose `waitingOn` is null, or a silent `worker-ended`): `It ended its turn with no result, blocker, question, open form or plan hold.`
  - the own-work line stays `It still waits on <n> ….`. A `worker-stopped` with `waitingOn: 'own-work'` carries the
    terminal action it found, or null, and prints a terminal line only when it is not null: never the silent line,
    since the worker is still busy. A stall report carries no terminal line.
- **`worker-ended`** now carries `needsManager` and `terminal`; its `StoppedWorker` stays `facts: null, gate: null,
  flagged: 0`.
- **Wiring**: `start.ts`'s existing `chat.turnStarted` listener calls `reports.started(sessionId)` after the stop gate's
  note, and `createStopReports` gets `planHeld` (above). `forget` clears the worker's run start and `running`.
- **Delivery (D14).** A `worker-stopped` that needs nothing is `next-turn`, not record-only; `worker-stalled` stays
  `interrupt`.
- **Fixtures**: `mailbox/page/demo-steps.ts` and `mail-store.test-support.ts` build their `worker-stopped` records with
  `terminal: null` and keep `waitingOn: 'own-work'`, `needsManager: false`.

GIVEN a worker linked to a manager that sent the manager a `result` (#41) in this turn WHEN its turn finishes idle with nothing running THEN the manager gets a `worker-stopped` with `needsManager: false`, `terminal: { on: 'result', message: 41 }`, delivered `next-turn`.
GIVEN a worker that sent nothing, owns no form and is not held WHEN its turn finishes idle THEN the `worker-stopped` has `needsManager: true`, `terminal: null` and is delivered `interrupt`.
GIVEN a worker whose `result` was sent before this turn's `started` WHEN its turn finishes THEN that result is no terminal action and the stop needs the manager.
GIVEN a worker that owns an open form WHEN its turn finishes THEN `terminal` is `{ on: 'open-form' }`, `waitingOn` null, `needsManager` false.
GIVEN a worker still running 2 background tasks WHEN its turn finishes THEN `waitingOn` is `'own-work'`, `needsManager` false, the stall timer armed.
GIVEN a worker whose process died mid-turn after it sent a `blocker` WHEN `finished` runs with `how: 'rested'` THEN the `worker-ended` has `needsManager: false` and is `next-turn`; with no terminal action it has `needsManager: true` and is `interrupt`.
GIVEN a worker whose silent turn finished idle (its `worker-stopped` woke the manager) WHEN its process then ends with `how: 'rested'` THEN the `worker-ended` has `needsManager: false` and is `next-turn`.
GIVEN the manager's mail read rejects WHEN a turn finishes THEN the log holds `stop report: mail of <title> not read: <error>` and the stop needs the manager.
GIVEN a run-ending `worker-stopped` that needs no manager is sent WHEN the next stop's facts are read THEN they are read since that event's HEADs.
GIVEN a worker that changed no clone and sent nothing, with no form, hold or background task WHEN it stops three times in a row THEN the first two stops are blocked with `SILENT_STOP_LINE` and `Stop blocked <n> of 2 by the worker stop gate.`, the third goes through, and its `worker-stopped` wakes the manager.
GIVEN a worker with 2 background tasks running and nothing sent WHEN it stops THEN the gate does not block and the `worker-stopped` carries `waitingOn: 'own-work'`, `needsManager: false`.
GIVEN a worker that sent its manager a `question` this window WHEN it stops THEN the gate adds no silent line.

Tests:
- `policy.test.ts` `deliveryOf` table, rows added (copy false unless named):

  | message | delivery |
  |---|---|
  | `worker-stopped`, `needsManager: true` | `interrupt` |
  | `worker-stopped`, `needsManager: false`, `terminal` result | `next-turn` |
  | `worker-stopped`, `needsManager: false`, `waitingOn: 'own-work'` | `next-turn` |
  | `worker-ended`, `needsManager: true` | `interrupt` |
  | `worker-ended`, `needsManager: false` | `next-turn` |

  Replace any existing row that expects `worker-stopped` → `record` or `worker-ended` → `interrupt` without `needsManager`.
- `stop-reports.test.ts`:
  - `terminalActionOf` table (in `stop-gate.test.ts`, where it lives): result newest of result and question → result with its id; blocker only → blocker; no mail, open form → open-form; no mail, no form, plan held → plan-hold; mail of kind `progress` or `note` only → null; open form and a question → question; open form and a result → result.
  - `sentToManager` boundary row: a `result` whose `at` equals the run's start counts; one 1 ms before does not.
  - `finished_PlanHeldThisTurn_IsAPlanHold`: the flow already folded the turn end, held for another reviewer with `heldAt` after the run's start → `terminal` `plan-hold`, `needsManager` false; `heldAt` before the run's start → `terminal` null.
  - `finished_RestedRows` table: (rested after a finished idle turn: `needsManager` false, `next-turn`); (rested with no turn heard since the row's creation: `needsManager` false); (rested mid-turn, no terminal action: `needsManager` true); (`forget` during the rested mail read: nothing sent, the log line).
  - `forget_ClearsTheRun` table: (`forget`, then a stop with no `started` and a result in the mail: needs the manager); (`forget`, then `started`, then a stop with a result: `terminal` result).
  - `finished_ReportKeyHoldsTheTerminal`: a silent stop, then an answered stop with the same reply text → both sent.
  - `report_StallMark_ReadsTheLastTurnsStart`: with `running === 0`, a stall mark's report counts mail from the last turn's start.
  - `finished_OwnWorkRows` table: (`waitingOn: 'own-work'` and a result this turn: `terminal` result, `needsManager` false, body holds the result line and the own-work line, no silent line); (own work and nothing sent: `terminal` null, no silent line).
  - `finished_TerminalActionThisTurn_SendsANextTurnStop` table over result, blocker, question, open form, plan held for the user: `needsManager` false and `terminal` as above.
  - `finished_NoTerminalAction_SendsAStopThatNeedsTheManager`: `needsManager` true, `terminal` null, body holds the silent line.
  - `finished_MailBeforeTheTurnStarted_CountsNoTerminalAction`: a result at `now` before `started` → needs the manager.
  - `finished_NoTurnStartHeard_CountsNoMail`: no `started` call, a result in the mail → needs the manager.
  - `finished_RestedAfterATerminalAction_NeedsNoManager` table: rested with a blocker this turn → `needsManager` false, `terminal` blocker; rested with none → `needsManager` true.
  - `finished_MailNotRead_NeedsTheManager` table: `messagesOf` rejects → log line with the error; never settles → `timed out`.
  - `finished_AfterANextTurnStop_ReadsFactsSinceIt`: a result stop then a silent stop; the second `factsOf` call's heads are the first event's HEADs.
  - `stopReportText` table rows: one per body line above.
  - Update every existing `FinishedRow` and test that asserts `needsManager`, `waitingOn: 'open-form'` or an open-form `waitLine` to the new fields.
- `stop-gate.test.ts`, `handler_NudgesASilentStop` table: (no change, nothing sent, nothing open: blocks with
  `SILENT_STOP_LINE` 1 of 2, then 2 of 2, then lets through with the outcome kept); (a `result` sent: no silent
  line); (an open form: none); (`reviewerAtTurnEnd` names a reviewer: none); (background 2: none and no block); (a
  changed clone and nothing sent: `SILENT_STOP_LINE` first, then the unreported-root line); (only a `progress` mail
  sent: silent line); (the facts read never settles, nothing sent: blocks with the silent line only, after
  `FACTS_DEADLINE_MS`); (the mail read never settles: no silent line, the mail log line); (a ticked plan box, no
  change line, nothing sent: silent line). Existing cases whose worker stopped silent with no change now expect the
  silent line; update them.
Done when: `npm run typecheck` and `npm run lint` pass (its changelog step excepted until 13: plan.md § Tasks); the test gate runs `policy.test.ts`, `stop-reports.test.ts`, `stop-gate.test.ts` and `delivery.test.ts`. The live wake check is in 14 (Final verification).

Commit: one commit for the group.

## Proof

Commit 8dbca7301 · proof: Diff read: every Produces line present in contract.ts, policy.ts, stop-reports.ts and stop-gate.ts; start.ts wires reports.started and planHeld; typecheck passes · concerns: design.md 126-140 (worker-stop-gates) still counts a ticked plan box and only its own manager's hold, words the silent line differently; worker-ended records saved before this change carry no needsManager; multi-line comments (createStopReports, StoppedWorker/EventData, TerminalAction, terminalActionOf, missingOf, closeWindow); no start.test row pins reports.started or planHeld wiring; an open form while own work runs now arms the stall timer; facts and mail deadlines both 2000 ms
