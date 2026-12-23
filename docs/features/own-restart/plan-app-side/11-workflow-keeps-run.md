# 11 — Workflow keeps its run

Status: done
Type: Task
Rung: hard · changes the saved flow, and a skill load must be told from a reload
Wave: 2 · Depends on: 03
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/workflow/contract.ts`
- modify `src/plugins/workflow/flow.ts`
- modify `src/plugins/workflow/main/start.ts`
- modify `src/plugins/workflow/main/flow-store.ts`
- modify `src/plugins/workflow/main/run-meter.ts`
- test `src/plugins/workflow/flow.test.ts`
- test `src/plugins/workflow/main/start.test.ts`
- test `src/plugins/workflow/main/flow-store.test.ts`
- test `src/plugins/workflow/main/run-meter.test.ts`
- test `src/plugins/workflow/main/headless-line.test.ts`
- test `src/plugins/workflow/declared/build-main.test.ts` (full `SessionFlow` literal)
- test `src/plugins/board/main/board-rows.test.ts` (full `SessionFlow` literal)
- test `src/plugins/auto-compact/main/start.test.ts` (full `SessionFlow` literal)

Trees: wigley-ai-gui@main

Consumes:
- `HostSessionChangedEvent { …; carried?: true }`, on `sessions.hostSessionChanged` ← 03

Produces (all inside the workflow plugin):
- `SessionFlow.claimedSkills: readonly string[]`, `SessionFlow.reloadsDue: readonly string[]` — `workflow/contract.ts`
- `WorkflowSignal |= { type: 'carried'; isUndo: boolean }` — `workflow/contract.ts`
- `FlowStore.carry(sessionId: string, hostSessionId: string): { isUndo: boolean }` and
  `FlowStore.dropCopies(sessionId: string): void` — `workflow/main/flow-store.ts`
- `RunMeter.carried(sessionId: string): void` — `workflow/main/run-meter.ts`

## Decisions

**The host change**

- The `sessions.hostSessionChanged` listener in `start.ts` today rekeys the store, forgets the turn work and the turns
  started on a finished stage, calls `runMeter.cleared`, and folds `{ type: 'cleared' }`. For an event with
  `carried: true` it does three things, in this order, inside the same `whenReady` and `foldInOrder`: `store.carry`,
  `runMeter.carried`, fold `{ type: 'carried', isUndo }`. It does none of the rest. Without `carried` it stays as it is.
- The approval stop and the stale-list gate need no change: they forget a row at a close, an end and `sessionCleared`,
  none of which a swap has. A test holds this.
- An undo sends a second carried change, back to the old id. Both changes go through the same path.

**The saved flow over a quit**

- `flows.json` is written at the change of id, and the row's own save comes later. An app that quits between the two opens
  the row under the old id, or, after a recovery, sets the old id back. So `carry` holds the flow under the new id and
  leaves the entry under the old id in the file, where `rekey` deletes it.
- A copy is a saved entry whose flow has this row's `sessionId` and which is not the entry the row is held under now.
  `open` already writes the row id into the flow it holds, so no other record is needed.
- `carry` to an id that already has a copy of this row is an undo: it holds the live flow there, deletes the entry it
  leaves, and returns `isUndo: true`. Otherwise it returns `false`.
- `dropCopies` runs when a live `turnStarted` from the row's present host is folded. It writes the file only when it
  deleted something. `drop` deletes the row's copies too.

**Spend**

- The run meter's sum does not hold today. `note` carries the old process's spend only when the new figure is lower than
  the stored one, so a new process whose first figure is equal or higher loses the old spend. `cleared` cannot be used: it
  also carries the active time, and chat resets its clock at `/clear` only, so the time would count twice.
- `carried` adds the process's spend to the carried spend and sets the process's spend to null. It leaves every time
  field. A second call in a row adds nothing. After an undo the resumed process also counts from zero, so the same call is
  right there.
- The note turn's `usage` reaches the meter, and its cost counts in the run.

**A reloaded skill**

The new conversation loads again the skill of the flow the row already runs. Today that load clears `checklistReported`,
switches the run when the run is a clear one, resets counters that reset on a claim, and can enter a stage or clear the
plan through a skill trigger with no `from`.

- `claimedSkills` holds the names of the claiming skills loaded in this run. `applyClaim` adds the name on an own claim;
  a claim that switches the run or the workflow sets the list to that one name. Resumed work and `conversationCleared`
  empty both lists.
- The `carried` signal sets `reloadsDue` to a copy of `claimedSkills`, or to `[]` for an undo, since the old conversation
  still holds its skills. It changes no other field.
- A `skillStarted` is a reload when all four hold: the flow's own workflow claims it; the present stage is not a finishing
  one; `reloadsDue` holds the name, in full or by its bare name on either side; and folding its arguments leaves
  `plan.dir` as it was. Its name then leaves `reloadsDue`.
- A reload keeps the run, `checklistReported`, the counters, the stage, `enteredFrom` and the plan's snapshots. The plan
  fold still runs. `foldFlow` does this itself: it skips `applyClaim`, the stage rules and `afterStage`, and keeps the
  counters over `foldFields`. `workflow/declared/build-main.ts` does not change.
- These stay ordinary, on a carried row too:
  - a first load of another claimed skill of the same workflow, such as the one that builds a plan that is ready
  - a load on a finished stage, which is new work
  - a load that names another plan
  - a claim by another workflow, and any claim on the Checklist flow
- Each name is let through once. A second load of the same skill after a swap acts as today.
- Both lists are saved in `flows.json`, so a quit after a swap does not lose them. `isFileFlow` accepts them missing or as
  string arrays; a file without them loads `[]`. `newFlow` starts both at `[]`, and `sameFlow` compares both.

**The headless line**

- `headless-line.ts` does not change. It starts over when the host id moves, from whether the process was launched
  headless, and chat sets that at each process start. So the first turn after a swap of a headless row gets the note once
  more, which the new conversation needs, and an attended row gets no false note. A test row holds it.

## Behaviour

GIVEN a row on a claimed workflow at its second stage, with a plan, tasks and counters WHEN its id changes with `carried`
THEN the flow is the same but for `reloadsDue`, no run is started, and it is saved under the new id.

GIVEN the same row WHEN its id changes without `carried` THEN it is cleared as today.

GIVEN a carried change WHEN a second one goes back to the first id THEN the flow is unchanged, `reloadsDue` is empty, and
the file holds one entry for the row.

GIVEN a carried change and an app that quits before a turn starts WHEN the row opens under the old id, or under the new
one THEN it has its flow both times.

GIVEN a process that spent 2 WHEN the row is carried and the new process first reports 3 THEN the run's cost is 5.

GIVEN a carried row WHEN its workflow's skill loads again, on a clear run or not THEN no run starts, no step moves and
`checklistReported` stays true.

GIVEN a carried row whose plan is ready WHEN the skill that builds plans loads for the first time THEN the stage moves as
it does today.

## Tests

- `workflow/main/start.test.ts`
  - `hostSessionChanged_Carried_KeepsTheFlow`: stage, plan, checklist, counters, `runStart`; no new run is written
  - `hostSessionChanged_CarriedThenUndone_KeepsTheFlow`
  - `hostSessionChanged_Carried_KeepsApprovalStopAndStaleListGate`: each hook answers as before the change
  - `RunLog_CarriedRun_SumsBothProcesses`: a run finished after a swap logs the two spends and one active time
  - `turnStarted_AfterCarried_DropsTheOldEntry`: a live start from the new host drops it; a replayed one does not
- `workflow/flow.test.ts`, one table `skillStarted_AfterCarried_$name`: a reload in full and by bare name; on a run with
  `claimedSkills` and a skill trigger with no `from`; a second load of one name; a first load of another claimed skill;
  another plan in the arguments; a finished stage; another workflow's skill; after an undo; after a `/clear`
- `workflow/main/flow-store.test.ts`
  - `carry_ThenLoad_OpensUnderEitherId`
  - `carry_BackToTheOldId_LeavesOneEntry`
  - `drop_AfterCarry_RemovesTheCopy`
  - rows for a file with no lists and for a list of a wrong type, in the tables that own those rules
- `workflow/main/run-meter.test.ts`, rows in the `createRunMeter` table with a new `'carried'` step: a higher first spend
  still sums; two `carried` in a row; active time is not counted twice
- `workflow/main/headless-line.test.ts`, rows in its table: a host change of a headless row gives the note once; of an
  attended row, nothing

Done when: `npm run typecheck` exits 0; `npm test -- src/plugins/workflow src/plugins/board/main/board-rows.test.ts
src/plugins/auto-compact/main/start.test.ts` passes; `npm run lint` passes, except its changelog line while 01 is not
committed
Commit:    one commit, by pathspec

## Proof

Commit 772b1161c · proof: diff read against the document: every Produces present; the tree typechecks with it in · concerns: docs/features/workflow/design.md does not describe the carried change (Signals table, run-switch table, flows.json): 21 owns it; an undo empties reloadsDue even when an earlier swap still owed reloads; the headless row asserts the note on the first result, not that it shows once
