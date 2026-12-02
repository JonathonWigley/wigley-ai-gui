# 04 — One list, the claim and clear resets, and the reminder

Status: not started
Type: Task
Rung: deep · crosses the flow fold, the main wiring, the relay hook reply and the Python hook, with a host-id rekey
ordering question on `/clear`
Wave: 2 · Depends on: 01, 02
Plan: [plan.md](plan.md)

Files (wigley-ai-gui):
- modify `src/plugins/workflow/contract.ts`
- modify `src/plugins/workflow/flow.ts`
- test `src/plugins/workflow/flow.test.ts`
- create `src/plugins/workflow/running-items.ts` (moved out of the page's workflow view)
- modify `src/plugins/workflow/page/workflow-view.ts` (imports the moved `runningItems`)
- modify `src/plugins/workflow/declared/checklist-hook.ts`
- test `src/plugins/workflow/declared/checklist-hook.test.ts`
- modify `src/plugins/workflow/main/checklist-tool.ts`
- test `src/plugins/workflow/main/checklist-tool.test.ts`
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
- `ChecklistHookReply` in `declared/checklist-hook.ts`:
  `{ reported: boolean; open: number; items: ChecklistItem[]; step: string | null; tracked: boolean; remind: boolean; running: { number: number; text: string } | null }`
- `checklistHookHandler(deps: { ready; flowOf; workflowOf; trackingWorkflowOf(flow: SessionFlow): MainWorkflow | null; reminderDue(sessionId: string): boolean })`

Decisions:
- **Claim** (`flow.ts` `applyClaim`): every claim, an own claim included, sets `checklistReported = false` beside
  `checklist = null`. Rewrite the `SessionFlow.checklistReported` comment in `contract.ts` ("no claim resets it" is
  now false).
- **Conversation cleared**: `applyBookkeeping` handles `conversationCleared`: `checklist = null`,
  `checklistReported = false`. Nothing else changes. `main/start.ts` applies it on `chat.sessionCleared`, keyed the
  way the `sessions.hostSessionChanged` handler (~line 559) keys the flow, and calls `turnWork.forget`. Check in
  `chat/main/chat-sessions.ts` (~line 373) whether `sessionCleared` fires after `hostSessionChanged` has rekeyed the
  flow; apply the signal to whichever key holds the flow at that moment, and write a `start.test.ts` row for the
  order you find.
- **Tracking workflow**: `trackingWorkflowOf(flow)` is the registered `MainWorkflow` for `flow.workflow` when that is
  not the Checklist flow (a claimed run); else, when `SessionFlow` has a `base` field on the branch (Managers Gaps
  Plan landed first), the one for `flow.base?.workflow`; else the Checklist flow. `tracked` is false only when that
  workflow sets `tracksChecklist: false`. If `MANAGER_WORKFLOW` exists on the branch, set `tracksChecklist: false` on
  it in this task; if not, Managers Gaps Plan's task 09 sets it (agreed in #347) — record which in the Run log.
- **One list** (`itemsOf`): once a plan is read (`flow.plan?.reported === true` and progress present), the plan's
  tasks are the items, whatever `flow.checklist` holds; else the checklist; else none. `reported` is
  `checklistReported || plan read`, as today.
- **running**: the 1-based number and text of the first item that runs by the same rule the pane uses (marked
  `running: true`, else the first open item not marked false; for plan tasks the task marked running from its
  status); null when no item is open. Reuse the pane's rule by moving `runningItems` (workflow-view.ts) into a module
  both main and page may import (`src/plugins/workflow/` root, beside `flow.ts`), unchanged.
- **remind**: `tracked && reported && open > 0 && deps.reminderDue(session.id)`.
- **`set_workflow_checklist` in a plan run**: `reportChecklist` resolves `'set' | 'noFlow' | 'planRun'`; in a plan
  run it folds nothing and calls no `touchList`, and the tool answers the pinned text below. Otherwise it folds and
  calls `turnWork.touchList` (02 placed that call; keep it).
- **hook.py**:
  - `_is_checklist_reply` also requires a bool `tracked`, a bool `remind` and `running` null or `{number: int, text: str}`.
  - `edit`: deny only when `tracked` and not `reported`.
  - `stop`: print the reminder only when `remind` (the app now owns the open-count and tracked checks).
  - `compact`: print nothing when not `tracked`.

Pinned values (hook.py texts):
- `CHECKLIST_REMINDER_RUNNING = "auri: this turn did work and left the task list as it was. Item {number} \"{text}\" is in progress: if it finished, send the list again with set_workflow_checklist, that item done. If the work waits on the user or a later turn, leave the list as it is."`
- `CHECKLIST_REMINDER = "auri: this turn did work and left the task list as it was, with {open} open {noun}. If an item finished, send the list again with set_workflow_checklist, each finished item done. If the work waits on the user or a later turn, leave the list as it is."`
- The tool's plan-run answer: `"This session runs a plan: the plan's tasks are its task list, ticked in the plan file. The checklist was not changed."`

GIVEN a flow with a reported checklist WHEN a claim folds (own or another workflow's) THEN `checklistReported` is
false and `checklist` null.
GIVEN a reported list WHEN `conversationCleared` folds THEN both reset; `cleared` alone leaves them.
GIVEN a read plan and an agent checklist WHEN the hook answers THEN `items` are the plan's tasks.
GIVEN a tracked flow with 3 open items, item 2 running, and `reminderDue` true THEN `remind` true, `running`
`{number: 2, text}`.
GIVEN `reminderDue` false THEN `remind` false.
GIVEN a tracking workflow with `tracksChecklist: false` THEN `tracked` false, `remind` false, and hook.py's edit
passes, stop and compact print nothing.

Tests:
- `flow.test.ts`: rows in the existing claim test (own claim, other claim, from the Checklist flow → reported false);
  a `conversationCleared` row and a `cleared` row in the bookkeeping test.
- `checklist-hook.test.ts`: one table of flows → reply (plan read beats checklist; no plan; running numbering across
  groups; `tracked` false; `remind` each way).
- `checklist-tool.test.ts`: a plan-run row → the pinned text, nothing folded.
- `start.test.ts`: `chat.sessionCleared` resets the list (the order row above).
- `test_hook.py`: rows for edit (`tracked` false passes), stop (`remind` false prints nothing; running text; count
  text), compact (`tracked` false prints nothing), and a reply missing `remind` → nothing.

Done when: `npm test` passes the files above; `python3 -m unittest discover -s agent-plugin/scripts/checklist/tests`
passes; `npm run lint` passes. CHANGELOG `### Fixed`: the list resets on a new task and on `/clear`; in a plan run the
reminder and re-show follow the plan; `### Changed`: the turn-end reminder comes only after a working turn that left
the list unchanged, and names the item in progress.

Commit: one commit.

## Proof
