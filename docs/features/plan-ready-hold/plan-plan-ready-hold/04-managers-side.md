# 04 — Managers: stop report, reminder, Reviewing

Status: done
Type: Batch
Rung: deep · the stop report's wait crosses workflow's fold and chat's turn end with no fixed order (async, timers), and the reminder's seed crosses an app restart
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/managers/main/stop-reports.ts`
- modify `src/plugins/managers/main/review-reminder.ts`
- modify `src/plugins/managers/main/manager-flow.ts`
- modify `src/plugins/managers/main/start.ts`
- modify `src/plugins/managers/main/selftest-script.ts`
- test `src/plugins/managers/main/stop-reports.test.ts`
- test `src/plugins/managers/main/review-reminder.test.ts`
- test `src/plugins/managers/main/start.test.ts`

Consumes:
- `SessionFlow.review: StageReview | null` ← 01
- `StageReview` (its `state`, `reviewer`, `subject`, `heldAt`, `handOff.takenInTurn`) ← 01
- `isHeldForReview(flow: SessionFlow): boolean` ← 01
- the `review-reminder` data's `stages: readonly { workerRowId: string; stage: string; subject: string }[]` ← 01
- `review` on stage `planReady` of the sample Large in `src/plugins/workflow/declared/fixtures/sample-auri.json` ← 01
- `WorkflowSelfTestHooks.addSample(id: 'small' | 'medium' | 'large' | 'spike'): Disposable` ← 01. It adds the sample declaration `id` as `addDeclared` does, so managers' script reaches the sample Large without importing workflow internals (the layer check lets managers main import only workflow's `contract.ts`). The workflow plugin's own sample Large script enables the same declaration in the same app run; that is harmless, since `mergeDeclared` keeps the first entry of an id and each dispose removes only its own entry (01, Decisions, `addSample`).
- the workflow engine's hold at runtime (`reviewAfterFold`, the hand-off's `takenInTurn` from the mailbox receipt), built by 02 and read only through `workflow.flows`; no compile dependency, and the self-test group runs at the test gate after every group lands.

Produces:
- `export const STOP_REPORT_SETTLE_MS = 2_000;` in `src/plugins/managers/main/stop-reports.ts`
- `createStopReports(deps)` returns `{ finished(...); forget(sessionId: string): void; dispose(): void }` in `src/plugins/managers/main/stop-reports.ts` (`dispose` is new)
- `export function reviewReminderText(forms: readonly DueForm[], stages: readonly DueStage[]): string;` in `src/plugins/managers/main/review-reminder.ts`
- `export interface DueStage { workerRowId: string; workerTitle: string; stage: string; subject: string }` in `src/plugins/managers/main/review-reminder.ts` (`DueForm` is exported beside it)
- `ReviewReminderDeps` gains `flows: KeyedSlotReader<SessionFlow>` and `now(): number` in `src/plugins/managers/main/review-reminder.ts`
- `ManagersSelfTestDeps` gains `hooks: WorkflowSelfTestHooks`, and its `files` Pick gains `'trash'`, in `src/plugins/managers/main/selftest-script.ts`

Decisions:
- A held stop sends no `worker-stopped`; the stop report waits up to 2 s for the worker's turn-end fold to land, then skips if held (plan.md § Decisions, Hand-off to the manager).
- The manager flow reads Reviewing while it holds a worker's stage (plan.md § Decisions, Manager flow). Only `state: 'held'` counts; `revising` and `released` do not.
- The review reminder names held stages (plan.md § Decisions, Manager flow); the manager's actions are three commands run through `run_command`, never tools (plan.md § Decisions, Manager actions).
- managers names no workflow internals beyond `SessionFlow.review` and `isHeldForReview` (plan.md § Boundary rules).
- A held stop clears the worker's stall timer: the manager already has the `stage-held` hand-off and the reminder, so a stall event about a held worker is noise (agent's call: internal to the stop report).
- The reminder's restart seed keys on `heldAt`: the workflow plugin opens its flows only after its `ready`, which waits on managers' `firstBasesSet` (`holdFoldsUntil`), so `workflow.flows` is still empty when `seed()` runs. A held stage whose `heldAt` is earlier than the reminder's creation time (`deps.now()` read once at `createReviewReminder`) was held in an earlier app run; once `seed()` has run, such a stage held for a real manager is due as soon as `workflow.flows` holds it, whatever its `takenInTurn` (agent's call: the mechanism that makes plan.md's "seed names every held stage" true).
- The managers self-test drives the hold through the fake harness's feature turn on the sample Large, as `src/plugins/workflow/main/sample-large-selftest-script.ts` does.

## Stop report — `stop-reports.ts`

`finished({ sessionId, how })` today reports at once. After:

- `how: 'rested'` first drops the worker's pending wait (timer included), then reports at once, as today.
- `how: 'idle'` for a worker settles first. The worker's flow is settled when `deps.flows.get(workerId)` is undefined or its `turnRunning` is false. A settled flow at `finished` runs the decision synchronously, as today, so no timer is armed. An unsettled one is left pending, keyed by worker row id, with a fallback timer of `STOP_REPORT_SETTLE_MS` through `deps.timers`.
- One `deps.flows.on` listener, made at `createStopReports`, runs the decision for a pending worker whose flow settled, clearing its timer. The fallback timer runs the decision on the flow as it stands then.
- A second `finished` for a worker still pending drops the first wait, timer included, and waits again. `forget(workerId)` drops its wait. `dispose()` drops every wait and disposes the listener; managers' `start.ts` calls it in the part's stop beside `heldHeard.dispose()`.
- The decision re-reads `managerOf(workerId)` when it runs: a worker unlinked while it waited has none, so the decision clears the worker's stall timer and returns with nothing sent. It never uses a manager id read at `finished`.
- The decision: when `isHeldForReview(flow)` is true for the settled flow, nothing is sent. It logs `stop report skipped: <worker title> held for review`, clears the worker's stall timer, and sets `lastReported` to the key the report would have had (the same `sameAs` list, `needsManager` from `waitOf`), so the same stop is not reported once the hold ends. Otherwise the decision is today's `finished` body: `waitOf`, the stall timer, `report`.

GIVEN a worker whose turn ended idle and whose flow is held for review (`turnRunning` false) WHEN `finished` runs THEN no event is sent and the log reads `stop report skipped: Docs audit held for review`
GIVEN a worker whose flow still shows `turnRunning: true` WHEN `finished` runs, then the flow becomes `turnRunning: false` and held THEN nothing is sent and the skip is logged
GIVEN the same pending worker WHEN its flow becomes `turnRunning: false` and is not held THEN the `worker-stopped` that needs the manager is sent, as today
GIVEN a pending worker whose flow never settles WHEN `STOP_REPORT_SETTLE_MS` passes THEN the decision runs on the flow as it stands: held skips, not held sends
GIVEN a held stop was skipped WHEN the same stop finishes again unheld (no new reply, no new message) THEN it is dropped as a repeat with `stop report skipped: Docs audit wrote nothing new since its last report`
GIVEN a worker with no flow, or a flow already settled WHEN `finished` runs THEN the report goes at once, with no timer armed (every existing row of `finished_SendsTheStopEvent` keeps its `timers` count)

## Review reminder — `review-reminder.ts`

A **due stage** for manager `m` with last finished turn `t`: a flow in `deps.flows.all()` with `review.state === 'held'`, `review.reviewer === m`, no `reminded` entry for its key, and one of these:
- `review.handOff.takenInTurn !== null && review.handOff.takenInTurn <= t`, on every path
- `review.handOff === null`, only in `finished` (`m`'s own idle turn end) and in `seed()`, never in the `flows.on` path. A fresh hold also has `handOff: null` while its `stage-held` send is in flight, so only a turn end, after the hand-off had time to settle, can call a null hand-off lost (agent's call so a lost hand-off is still named at `m`'s next turn end)
- the earlier-run rule (Decisions), on the `flows.on` path once `seed()` has run

Its key is `${managerId}\nstage:${workerId}:${heldAt}`, so a stage held again (a new `heldAt`) or moved to another manager is named again. The `stage:` after the newline marks a stage key; a form key has a round id there. Due stages are listed in `flows.all()` order.

- `finished` and the existing `held.on` path remind due forms and due stages together, in one `review-reminder` event: `{ kind: 'review-reminder', rounds, stages }`. `stages` holds `{ workerRowId, stage, subject }` per due stage, and `rounds` is `[]` when only stages are due. Nothing is sent when neither is due.
- Each prune touches only its own kind of key. `forgetLeftRounds`, on the `held.on` path, forgets only form keys (no `stage:` after the newline) whose round is gone. A new `forgetLeftStages`, on the `flows.on` path, forgets only stage keys whose stage is no longer held for that manager with that `heldAt`. So a forms change never forgets a reminded stage, and a flows change never forgets a reminded form.
- A new `deps.flows.on` listener runs `forgetLeftStages`, then reminds each manager in `lastFinished` that is still a manager of its due stages and forms by the `flows.on` rules above. After `seed()` has run, it also reminds each real manager of its earlier-run stages (Decisions) not yet reminded. `dispose()` disposes it.
- `seed()` keeps naming every taken-in form, and also names, for each real manager, every stage held for it whose `heldAt` is earlier than the reminder's creation time, whatever `takenInTurn` holds.
- A failed send forgets the stage keys it set, as it does round ids.
- `remind` logs `review reminder: <n> forms → <manager title>` when no stage is due (today's line), and `review reminder: <n> forms, <m> stages → <manager title>` when one is.

**The text (pinned).** `reviewReminderText(forms, stages)` joins with `\n` the forms paragraph, present when `forms` is non-empty and worded exactly as today, and the stages paragraph, present when `stages` is non-empty:

```
Worker stages wait for your review: <entry>; <entry>. Act on each with run_command, session set to the worker's row: workflow.approveReview (arg: an action id, or '' for the default), workflow.sendBackReview (arg: your note) or workflow.handReviewToUser (then tell the user why in your form or with tell_user). This reminder comes once per hold.
```

`<entry>` is `"<workerTitle>" (row <workerRowId>) at <stage>, reading <subject>`, and `"<workerTitle>" (row <workerRowId>) at <stage>` when `subject` is `''`. With one form `r1` and one stage, the whole text is the forms paragraph, a `\n`, then the stages paragraph.

GIVEN a stage held for `m` whose hand-off turn 4 took in WHEN `m`'s turn 4 ends THEN one `review-reminder` names it, with `stages: [{ workerRowId: 'w', stage: 'planReady', subject: '/p/docs/features/x/plan-x/plan.md' }]` and `rounds: []`
GIVEN that stage already reminded WHEN turn 5 ends THEN nothing more is sent
GIVEN a held stage for `m` with `handOff: null` WHEN `m`'s turn 4 ends THEN the reminder names it
GIVEN `m` finished turn 4, and then a fresh held stage for `m` lands in `workflow.flows` with `handOff: null` WHEN the flows change THEN nothing is sent
GIVEN a reminded stage WHEN `forms.held` changes THEN the stage is not named again
GIVEN a reminder naming a stage whose send fails WHEN the next turn of `m` ends THEN the stage is named again
GIVEN a held stage whose hand-off has `takenInTurn: null`, one taken in by a later running turn, one held for `n`, or one in state `revising` WHEN `m`'s turn 4 ends THEN nothing is sent
GIVEN a held stage whose `takenInTurn` is written as 4 after `m`'s turn 4 ended WHEN `workflow.flows` changes THEN the reminder is sent at once
GIVEN a reminded stage that is released, then held again with a new `heldAt` WHEN the next turn ends THEN it is named again
GIVEN a form and a stage both due WHEN the turn ends THEN one message carries both paragraphs, with both `rounds` and `stages` filled
GIVEN `seed()` has run, and a flow held for real manager `m` with `heldAt` before the reminder's creation and `takenInTurn: null` WHEN `workflow.flows` gains it THEN it is reminded at once; GIVEN the same flow with `heldAt` after creation THEN it waits for a turn that took it in
GIVEN a held stage for a demo manager, or a manager's process end (`rested`) WHEN the turn or a flow change comes THEN nothing is sent

## Manager flow — `manager-flow.ts`, `start.ts`

- `manager-flow.ts`: only the `ManagerBaseInput.reviewing` comment changes, to: "`forms.held` holds a round this manager reviews, at either stop, or a worker's flow is held for its review (`isHeldForReview`, `review.reviewer` this row)." `managerBase` is unchanged.
- `start.ts` `reviews(rowId)` (today `reviewsHeldRound(held.all().values(), rowId)`) also returns true when any flow in `flows.all()` has `isHeldForReview(flow)` and `flow.review.reviewer === rowId`.
- `start.ts` adds one `flows.on` listener that keeps each flow's last `review` record by session id (compared with `isSameJson`, as `setBases` compares bases) and calls `setBases()` when one changed, the flow's deletion included. It is disposed in the part's stop beside `heldHeard.dispose()`, before the first await.
- `start.ts` passes `flows` and `now: () => services.clock.now()` into `createReviewReminder`, and calls `reports.dispose()` and `reminder.dispose()` in the part's stop, if the stop does not already dispose the reminder.

GIVEN a worker's flow held with `reviewer: 'm'` WHEN it lands in `workflow.flows` THEN manager `m`'s base moves from Managing to Reviewing
GIVEN a flow held for another row, or one in state `revising` WHEN it lands THEN `m`'s base does not move
GIVEN `m` on Reviewing through a held flow WHEN the flow's review ends (record `null`) THEN `m` goes back to Managing

## Self-test — `selftest-script.ts`, `start.ts`

- `start.ts` runs the managers script only when `workflow.selfTestHooks` is not null, passing it as `hooks`. Under the self-test it is never null.
- `open()`: before closing the worker folder's sessions, it trashes `<workerDir>/docs`, ignoring a missing file (`isMissingFile`), which is the fake's plan from an earlier run. After `chat.closeSessionsIn(workerDir)` it calls `hooks.forgetFlows(workerDir)`, so no held flow from an earlier run survives. On its first open it calls `hooks.addSample('large')` once for the app's run (`added ??= …`, as the sample Large script keeps its `addDeclared`).
- A new group, after `tag and attach` and before `fold, answers and untag`. The untag in the next group releases the hold, and that group's first step still starts from the worker's row.

```
name: 'plan approval hold'
why:  "A worker of a manager whose sample Large reaches plan ready is held for the manager's review: its row tag reads plan approval and its stop sends no worker-stopped."
step:
  keys:        ['i', ...`/${sampleQualified('feature')} ${FAKE_WORKFLOW_FEATURE_TEXT}`, 'Escape', 'Enter']
  expect:      '[workflow] managers-selftest-worker shows planReady'
  alsoExpect:  [/^\[managers\] stop report skipped: managers self-test worker held for review$/]
  screenshot:  'plan-approval-tag'
  why:         'The row tag reads plan approval in the idle tone; the screenshot shows it.'
```

`sampleQualified` comes from `src/shared/sample-plugin.ts` and `FAKE_WORKFLOW_FEATURE_TEXT` from `src/shared/fake-agent-harness.ts`, the same send the sample Large script's `FEATURE_SEND` makes. The keys start from the worker's shown Chat tab, where `tag and attach` leaves the pane. When `npm run selftest -- --plugin managers` shows the `i` does not reach the composer, the step gains the key the sample Large script's steps rely on before `i`, and the change is reported.

GIVEN the self-test's worker attached to the boss WHEN the sample feature turn writes a plan and ends THEN the worker shows `planReady`, the stop report logs the held skip, and the screenshot `managers-plan-approval-tag.png` shows the row tag "plan approval"

Tests:
- `stop-reports.test.ts` `finished_SendsTheStopEvent` gains the row `given: 'a stop held for review'`: the flow `{ workflow: 'p:large', stage: 'planReady', turnRunning: false, review: <held for row-m> }` gives `sends: []` and `log: ['stop report skipped: Docs audit held for review']`. The fixture's `flows` becomes a writable keyed store, with `on` firing, so the next tests can change a flow.
- `stop-reports.test.ts` new `finished_WhileTheTurnRuns_WaitsForTheFold` (it.each): a flow `turnRunning: true` at `finished`; then (a) set held and `turnRunning: false` → no send, the skip line, no timer left; (b) set not held and `turnRunning: false` → `needsManager(FLOW_REPORT)`; (c) fire the timer with the flow still running and held → the skip line; (d) fire the timer with it running and not held → the report. Breaks if the decision runs before the fold lands, waits forever, or arms the timer for a settled flow.
- `stop-reports.test.ts` new `finished_HeldThenAgainUnheld_DropsTheRepeat`: a held skip, then the same stop unheld → `NOTHING_NEW_LINE`, no send. Breaks if the held skip leaves `lastReported` unset.
- `stop-reports.test.ts` new `forget_WhileWaiting_DropsTheWait` (it.each): `finished` with a running flow, then `forget`, `finished` with `how: 'rested'`, or `dispose()`, then the flow settles → no idle decision, no timer left (the `rested` row sends only its `rested` report).
- `stop-reports.test.ts` new `finished_TwiceWhileWaiting_WaitsOnce`: two `finished` for a pending worker, then the flow settles → one decision, one timer armed at a time.
- `stop-reports.test.ts` new `finished_UnlinkedWhileWaiting_SendsNothing`: `finished` with a running flow, the worker unlinked (`managerOf` undefined), then the flow settles → no send, no throw, no timer.
- `stop-reports.test.ts` `finished_SendsTheStopEvent` gains `given: 'a held stop of a worker whose wait is own-work'`: its stall timer is cleared (`timers` ends at 0).
- `review-reminder.test.ts` `reviewReminderText` gains rows: one stage with a subject, one with `''`, and one form plus one stage. Each row asserts the full pinned text, since the manager rules read it.
- `review-reminder.test.ts` `createReviewReminder` gains rows, one per GIVEN of § Review reminder, plus: a flow held for real manager `m` with `heldAt` before creation that lands before `seed()` runs → not reminded until `seed()` runs, then reminded. `startReminder` publishes `workflowFlowsSlot` on its slot store, builds flows with `sampleFlow`, and takes `now` from the test.
- `start.test.ts` `managerBase_SetOnItsChanges` gains rows: `'a worker flow held for it moves it to reviewing'` → `[['m', MANAGING], ['m', REVIEWING]]`; `'a flow held for another row, or revising, does not move it'` → `[['m', MANAGING]]`; `'its held flow released returns it to managing'` → `[['m', MANAGING], ['m', REVIEWING], ['m', MANAGING]]`.
- `manager-flow.test.ts`: no row. `managerBase` is unchanged.

Done when: `npm run typecheck`, `npm run lint` (the layer check: managers imports only workflow's `contract.ts`) and the tests above pass; the self-test group `managers: plan approval hold` is run by the test gate (`npm run selftest -- --plugin managers`), and its screenshot is checked in the final verification task (07).

Commit: one commit for the group, in wigley-ai-gui.

## Proof

Commit 96bb3604e · proof: diff read: stop report settle and held skip, reminder stages, Reviewing in manager flow; wave compile passed after fixture typing 6b2bda8d0 · concerns: AGENTS.md managers entry and self-test group list (~l.1608) stale (for 06); self-test step i key unchecked; stall timers outlive dispose (pre-existing)
