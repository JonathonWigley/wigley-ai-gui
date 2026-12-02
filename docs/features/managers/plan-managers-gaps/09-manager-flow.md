# 09 — The workflow engine holds a base flow under a session's claimed run, and ships the built-in Manager flow

Status: done
Type: Task
Rung: deep · a new overlay through the pure fold, the store, templates, the chip and strip, and the layout contract
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/workflow/contract.ts`
- modify `src/plugins/workflow/flow.ts`
- modify `src/plugins/workflow/declared/templates.ts`
- modify `src/plugins/workflow/main/start.ts`
- modify `src/plugins/workflow/main/flow-store.ts`
- modify `src/plugins/workflow/page/workflow-view.ts`
- modify `src/plugins/workflow/page/start.ts`
- modify `src/plugins/workflow/page/demo-steps.ts`
- modify `src/plugins/workflow/layouts/layout.d.ts`
- modify `src/plugins/workflow/layouts/default/layout.js`
- modify `src/plugins/workflow/layouts/default/layout.css`
- test `src/plugins/workflow/flow.test.ts`
- test `src/plugins/workflow/declared/templates.test.ts`
- test `src/plugins/workflow/main/start.test.ts`
- test `src/plugins/workflow/main/flow-store.test.ts`
- test `src/plugins/workflow/page/workflow-view.test.ts`
- test `src/plugins/workflow/layouts/default/layout.test.ts`
- test `src/plugins/workflow/page/demo-steps.test.ts`
Bookkeeping: `CHANGELOG.md` — a line under `## Unreleased`: the Manager flow and its tag on a manager row. The main agent writes it when it commits the group, so groups of one wave never clash on the file.

Consumes: nothing from another task.

Produces (all in `src/plugins/workflow/contract.ts` unless named):
- `interface FlowBase { workflow: WorkflowId; stage: StageId; open: number }`
- `SessionFlow.base: FlowBase | null`
- `WorkflowSignal` member `{ type: 'baseSet'; base: FlowBase | null }`
- `WorkflowMainExports.setBase(sessionId: string, base: FlowBase | null): void`
- `MANAGER_WORKFLOW_ID: WorkflowId = 'manager'`, `MANAGER_WORKFLOW: WorkflowDecl`, `MANAGER_DECLARED: DeclaredWorkflow`,
  beside `CHECKLIST_WORKFLOW`
- the template variable `{base.open}` in `src/plugins/workflow/declared/templates.ts`
- `ChipInput.nested: { badge: string; workflowLabel: string; label: string; progress: string; status: string } | null`
  in `src/plugins/workflow/layouts/layout.d.ts`

The design is `docs/features/workflow/design.md` § Base flows and § Where it draws; the Manager flow's own facts are
`docs/features/managers/design.md` § The Manager flow.

## Decisions

**The base is an overlay, not a claim.**
- `setBase` folds a `{ type: 'baseSet', base }` signal with origin `observed` into the session's flow. Only that
  signal moves `flow.base`; a claim, a step, a checklist or a finish never touches it, and `setBase` never touches
  `flow.workflow`, its stage or its checklist.
- Main keeps a `bases: Map<string, FlowBase>` for the app run. A `setBase` on a session with no flow yet stores the
  base and applies it when the flow opens; `setBase(id, null)` deletes the entry and folds `base: null`.
- The map applies to every flow the session gets, including one loaded from `flows.json` (loaded with `base: null`):
  once flows load, main folds each stored base into the matching loaded flow, so a `setBase` at start lands whether it
  comes before or after the load. A `bases` entry is dropped when the session's flow goes (a closed row).
- `newFlow` and `sampleFlow` set `base: null`. `sameFlow` compares `base` by `JSON.stringify`.
- The flow store strips `base` on save and loads every flow with `base: null`. A flows.json that carries a `base` key
  still passes `isFileFlow`.
- `markUnclaimedWork` skips a flow whose `base` is not null, so a manager session never gets the `No workflow` tag.
- The base carries no items: `open` is the setter's count, and the engine draws no pane for a base.

**The Manager flow (pinned values).**
- id `manager`, label `Manager`, badge `Mg`, `badgeColor` left unset so it draws in the default `accent`
  (`docs/features/managers/mock.md` and `docs/features/workflow/design.md` name no other), `order: 1001` (the
  Checklist flow's is 1000; the lowest order wins a skill's claim, and the Manager flow claims none), claims none,
  never finishes, `inStepper: false` on every stage. The `waiting` tag's tone is neutral. The user signs the look off at
  the final verification's look sign-offs.
- Stages in this order, ids and labels: `managing` Managing (status busy), `reviewing` Reviewing (status busy),
  `waiting` Waiting on you (no status, a neutral tag).
- Every stage's `progress` and `chipProgress` are ` · {base.open} open`.
- `sidePane: { kind: 'checklist', title: 'Manager' }`. `WorkflowDecl.sidePane.kind` is only `checklist` or `plan`,
  and the side part a workflow adds draws only while it is the session's claimed workflow
  (`part.sideWorkflow === flow.workflow` in `workflow-view.ts`). No skill claims the Manager flow, so its side part
  never draws. Add no new pane kind.
- Main and page register it through `addWorkflow` exactly where they register the Checklist flow.
- **The Checklist Fix plan's `MainWorkflow.tracksChecklist`.** If that field is on `origin/main` when this task runs,
  set `tracksChecklist: false` on `MANAGER_WORKFLOW`. Then make the checklist hook decide by the claimed run when there
  is one, else by `flow.base?.workflow`, so a manager gets no checklist gate or reminder. If the field is not there,
  do nothing: that plan sets it when it lands (agreed with it in the room, #347).

**`{base.open}`.** Reads `base.open`. It renders `''` while the session has no base and when the count is 0 (the
templates' existing all-empty-or-0 rule), so the tag reads `Managing` alone.

**Chip.** With a base, the chip draws the base's badge and stage tag first, then the claimed run's badge and tag
smaller (`nested`), then the running and Headless tags. With a base and no claimed workflow, `nested` is null. A
session with no base draws as today, `nested` null. The top-level `countdown`, `mainAction` and `detail` stay the claimed
run's (null with no claim), so a Large run's auto-start countdown and button still draw on a manager row. The running
tag compares the claimed run's status, not the base's. Check that a two-letter badge fits the badge box at both chip
sizes; widen the box in `layout.css` only if `Mg` clips. This task draws `nested` wherever the chip draws in full. A
manager's card in the sessions side bar draws the chip's slim form instead (tasks 10 and 20), which has no nested tag.

**Strip.** The claimed run's strip when its current stage draws one; otherwise the base's status line.

**Side pane.** Unchanged. A base draws no section; the claimed run's own section draws as in any session, so a Small
run inside a manager session keeps its `Checklist`.

**Demo.** Add one beat to `src/plugins/workflow/page/demo-steps.ts`: a sample flow with a Manager base (`open: 2`) and
a claimed Small run, so the chip shows `Mg Managing · 2 open` and a smaller `S` tag, and the pane shows the Small
run's checklist alone.

## Tests

- `foldFlow_BaseSet_SetsAndClearsTheOverlay ($case)` in `flow.test.ts`, an `it.each`: `set on an idle flow`, `set
  under a claimed run`, `null clears it`, `a claim after it`, `a finish after it`. Breaks if a claim or finish moves or
  clears the base, or `baseSet` moves `workflow` or `stage`.
- `markUnclaimedWork_FlowWithABase_IsNotFlagged` in `flow.test.ts`. Breaks if a manager session gets `No workflow`.
- A `{base.open}` row in the templates table test: 3 → ` · 3 open`, 0 → `''`, no base → `''`. Breaks if a zero count
  draws `0 open`.
- `flowStore_SaveAndLoad_DropsTheBase` in `flow-store.test.ts`: save a flow with a base, load it, `base` is null; a
  file carrying `base` still loads. Breaks if the base persists or a stray key fails validation and empties the store.
- `setBase_BeforeTheFlowOpens_AppliesWhenItOpens`, `setBase_BeforeFlowsLoad_AppliesToTheLoadedFlow`,
  `setBase_Null_TakesItOff` and `setBase_ClosedRow_DropsTheEntry` in `main/start.test.ts`. Breaks if a base set at
  start, before the session's flow exists or before `flows.json` loads, is lost, or a closed row keeps its entry (a
  re-opened row would get a stale base).
- Chip and strip cases in `workflow-view.test.ts`: chip `nested` filled only with a base and a claim; strip falls back
  to the base's status; a session whose only flow is the base draws no side pane section. Breaks if the Manager flow's
  side part draws an empty section.
- `chip_BaseWithAClaimedRun_KeepsTheRunsCountdownAndTag` in `workflow-view.test.ts`: with a base and a claimed Large run
  in its auto-start countdown, the input's `countdown` and `mainAction` are the run's and the running tag follows the
  run's status; with a base and no claim they are null. Breaks if the base's status or absent countdown replaces them.
- A default-layout case in `layout.test.ts`: the nested tag draws after the base's tag. Breaks if the order flips.
- The demo-steps test covers the new beat.

Done when: compiles; `npm run typecheck` and `npm run lint` pass; the test gate runs the tests above.

Commit: one commit for the group.

## Proof

Commit 0524124e · proof: diff read: Produces present; wave 1 typecheck passed · concerns: DESIGN.md lacks the nested chip; base-only strip draws an all-pending stepper (look); nested badge uses the base workflow's draw options; addDemoHalf extracted in sample-demo-steps.ts outside Files
