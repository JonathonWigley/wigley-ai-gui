# 04 — One list, the claim and clear resets, and the reminder

Status: done
Type: Task
Rung: deep · crosses the flow fold, the main wiring, the plan pane, the relay hook reply and the Python hook
Wave: 2 · Depends on: 01, 02
Plan: [plan.md](plan.md)

Files (wigley-ai-gui):
- modify `src/plugins/workflow/contract.ts`
- modify `src/plugins/workflow/flow.ts`
- test `src/plugins/workflow/flow.test.ts`
- create `src/plugins/workflow/running-items.ts` (`runningItems` moved out of the page's workflow view, plus
  `planIsList` and `planItems`)
- test `src/plugins/workflow/running-items.test.ts`
- modify `src/plugins/workflow/page/workflow-view.ts` (imports the moved `runningItems`)
- modify `src/plugins/workflow/plan/plan-pane.ts` (its `groups()` mapping moves to `planItems`; its plan-shown check
  becomes `planIsList`)
- modify `src/plugins/workflow/declared/checklist-hook.ts`
- test `src/plugins/workflow/declared/checklist-hook.test.ts`
- modify `src/plugins/workflow/main/checklist-tool.ts`
- test `src/plugins/workflow/main/checklist-tool.test.ts`
- modify `src/plugins/workflow/main/drive-actions.ts`
- test `src/plugins/workflow/main/drive-actions.test.ts`
- modify `src/plugins/workflow/main/start.ts`
- test `src/plugins/workflow/main/start.test.ts`
- modify `agent-plugin/scripts/checklist/hook.py`
- test `agent-plugin/scripts/checklist/tests/test_hook.py`
- modify `CHANGELOG.md`

Consumes:
- `TurnWork.reminderDue(sessionId: string): boolean`, `TurnWork.touchList(sessionId: string): void` ← 02
- `busyStatus(flow)` (exists)

Produces:
- `WorkflowSignal` member `{ type: 'conversationCleared' }` in `src/plugins/workflow/contract.ts`
- `MainWorkflow.tracksChecklist?: false` in the same file
- In `src/plugins/workflow/running-items.ts`: `runningItems` (moved, unchanged),
  `planIsList(flow: SessionFlow): boolean`, `planItems(flow: SessionFlow, format: PlanFormat | null): ChecklistItem[]`
- `ChecklistHookReply` in `declared/checklist-hook.ts`:
  `{ reported: boolean; open: number; items: ChecklistItem[]; step: string | null; tracked: boolean; remind: boolean; plan: boolean; running: { number: number; text: string } | null }`
- `checklistHookHandler(deps: { ready; flowOf; workflowOf; trackingWorkflowOf(flow: SessionFlow): MainWorkflow | null; planFormatOf(flow: SessionFlow): PlanFormat | null; reminderDue(sessionId: string): boolean })`

Decisions:
- **Claim** (`flow.ts` `applyClaim`): every claim, an own claim included, sets `checklistReported = false` beside
  `checklist = null`. Rewrite the `SessionFlow.checklistReported` comment in `contract.ts` ("no claim resets it" is
  now false).
- **Conversation cleared**: `applyBookkeeping` handles `conversationCleared`: `checklist = null`,
  `checklistReported = false`. Nothing else changes. `main/start.ts` applies it on `chat.sessionCleared` to the event's
  `sessionId` (the app row id, the flow's key; `store.rekey` moves only the host id) and calls `turnWork.forget`. In
  `chat/main/chat-sessions.ts` `adoptHostId` emits `hostSessionChanged` (folding `cleared`) before `sessionCleared`;
  either order gives the same flow. An ephemeral row has no flow, so the handler skips a session with none.
- **Tracking workflow**: `trackingWorkflowOf(flow)` is the registered `MainWorkflow` for `flow.workflow` when that is
  not the Checklist flow (a claimed run); else, when `SessionFlow` has a `base` field on the branch (Managers Gaps
  Plan landed first), the one for `flow.base?.workflow`; else the Checklist flow. `tracked` is false only when that
  workflow sets `tracksChecklist: false`; a null tracking workflow (a claimed workflow no plugin registers) is
  tracked. At plan time the tree has no `base` and no `MANAGER_WORKFLOW`: if both are still absent, build only the
  claimed-run and Checklist branches and leave the manager edit to Managers Gaps Plan's task 09 (agreed in #347);
  record which in the Run log.
- **One list**: `planIsList(flow)` is `flow.plan?.progress != null`, the check the plan pane draws by today. The pane,
  the hook and the tool all use it. `reported` is `checklistReported || planIsList(flow)`.
- **Items**: `planItems(flow, format)` is the plan pane's `groups()` mapping moved unchanged, flattened in group
  order: `done` from the box, `running` true for the task whose status is the format's `taskDocs.running` and false for
  every other. The pane draws from it. The hook's `items` are `planItems(flow, deps.planFormatOf(flow))` when
  `planIsList(flow)`, else the checklist, else none. `deps.planFormatOf` is built in `start.ts` from the declared
  workflow's plan format, the same source the pane reads.
- **running**: the 1-based number (position in `items`) and text of the first item `runningItems` picks; null when it
  picks none. Plan tasks carry an explicit `running` on every task, so a plan run with no task in progress has
  `running` null.
- **remind**: `tracked && reported && open > 0 && deps.reminderDue(session.id)`.
- **Plan progress touches the list**: where `start.ts` folds a plan read from the plan watch, it calls
  `turnWork.touchList(sessionId)` when the read changed the checked boxes or the running task against the flow's
  progress before the fold. Ticking the plan is the plan run's list change.
- **`set_workflow_checklist` in a plan run**: `reportChecklist` resolves `'set' | 'noFlow' | 'planRun'`
  (`planIsList(flow)` decides `planRun`); in a plan run it folds nothing and calls no `touchList`, and the tool answers
  the pinned text below. Otherwise it folds and calls `turnWork.touchList` (02 placed that call; keep it).
  `drive-actions.ts` sets `accepted: result === 'set'`.
- **hook.py**:
  - `_is_checklist_reply` also requires bools `tracked`, `remind` and `plan`, and `running` null or
    `{number: int, text: str}`.
  - `edit`: deny only when `tracked` and not `reported`.
  - `stop`: print a reminder only when `remind` (the app owns the open-count and tracked checks). The text: `plan` true
    → the plan texts, else the list texts; within each, `running` non-null → the running text, else the count text.
  - `compact`: print nothing when not `tracked`.

Pinned values (hook.py texts):
- `CHECKLIST_REMINDER_RUNNING = "auri: this turn did work and left the task list as it was. Item {number} \"{text}\" is in progress: if it finished, send the list again with set_workflow_checklist, that item done. If the work waits on the user or a later turn, leave the list as it is."`
- `CHECKLIST_REMINDER = "auri: this turn did work and left the task list as it was, with {open} open {noun}. If an item finished, send the list again with set_workflow_checklist, each finished item done. If the work waits on the user or a later turn, leave the list as it is."`
- `PLAN_REMINDER_RUNNING = "auri: this turn did work and left the plan's tasks as they were. Task {number} \"{text}\" is in progress: if it finished, set its Status and tick its box in the plan. If the work waits on the user or a later turn, leave the plan as it is."`
- `PLAN_REMINDER = "auri: this turn did work and left the plan's tasks as they were, with {open} open {noun}. Set the Status and tick the box of each finished task in the plan. If the work waits on the user or a later turn, leave the plan as it is."`
- The tool's plan-run answer: `"This session runs a plan: the plan's tasks are its task list, ticked in the plan file. The checklist was not changed."`

GIVEN a flow with a reported checklist WHEN a claim folds (own or another workflow's) THEN `checklistReported` is
false and `checklist` null.
GIVEN a reported list WHEN `conversationCleared` folds THEN both reset; `cleared` alone leaves them.
GIVEN plan progress (reported or not) and an agent checklist WHEN the hook answers THEN `items` are the plan's tasks
and `plan` is true.
GIVEN a tracked flow with 3 open items, item 2 running, and `reminderDue` true THEN `remind` true, `running`
`{number: 2, text}`.
GIVEN a plan run with open tasks and none in progress THEN `running` is null.
GIVEN `reminderDue` false THEN `remind` false.
GIVEN a tracking workflow with `tracksChecklist: false` THEN `tracked` false, `remind` false, and hook.py's edit
passes, stop and compact print nothing.
GIVEN a plan read that ticks a box during a turn with an Edit THEN `reminderDue` is false.

Tests:
- `flow.test.ts`: rows in the existing claim test (own claim, other claim, from the Checklist flow → reported false);
  a `conversationCleared` row and a `cleared` row in the bookkeeping test.
- `running-items.test.ts`: `planItems` rows (a running status, none running, the group order); `planIsList` with and
  without progress. The existing `runningItems` rows move with it from `workflow-view.test.ts`.
- `checklist-hook.test.ts`: one table of flows → reply (plan beats checklist; no plan; running numbering across
  groups; plan run with none running → null; `tracked` false; a null tracking workflow → tracked; `remind` each way).
- `checklist-tool.test.ts`: a plan-run row → the pinned text, nothing folded.
- `drive-actions.test.ts`: `accepted` for `'set'`, `'noFlow'` and `'planRun'`.
- `start.test.ts`: `chat.sessionCleared` resets the list (after `hostSessionChanged`, the real order); a plan-run
  `set_workflow_checklist` call leaves `reminderDue` true after an Edit; a plan watch read that ticks a box makes it
  false.
- `test_hook.py`: rows for edit (`tracked` false passes), stop (`remind` false prints nothing; list running text; list
  count text; plan running text; plan count text), compact (`tracked` false prints nothing), and a reply missing
  `remind` or `plan` → nothing.

Done when: `npm test` passes the files above; `python3 -m unittest discover -s agent-plugin/scripts/checklist/tests`
passes; `npm run lint` passes. CHANGELOG `### Fixed`: the list resets on a new task and on `/clear`; in a plan run the
reminder and re-show follow the plan; `### Changed`: the turn-end reminder comes only after a working turn that left
the list unchanged, and names the item in progress.

Commit: one commit.

## Proof

Commit 2074256b · proof: diff read: conversationCleared, tracksChecklist, running-items.ts (runningItems, planIsList, planItems), ChecklistHookReply fields, checklistHookHandler deps, hook.py pinned texts present; wave 2 typecheck passed, Python parses · concerns: touchList from a plan read outside a live turn creates a harmless turn entry; start.test plan-tick row relies on one settled() covering watch, re-read and fold; oxfmt not run; workflow design.md 'planned, not built yet' left for 08
