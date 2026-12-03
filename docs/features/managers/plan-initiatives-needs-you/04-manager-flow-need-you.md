# 04 — Manager flow need-you count

Status: done
Type: Task
Rung: standard · a rename tsc checks end to end, following `FlowBase.open`'s existing path
Wave: 2 · Depends on: 02
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/workflow/contract.ts` · modify `src/plugins/workflow/declared/templates.ts` · test
           `src/plugins/workflow/declared/templates.test.ts` · modify `src/plugins/workflow/page/demo-steps.ts` · test
           `src/plugins/workflow/page/demo-steps.test.ts` · test `src/plugins/workflow/flow.test.ts` · test
           `src/plugins/workflow/page/workflow-view.test.ts` · test `src/plugins/workflow/declared/checklist-hook.test.ts`
           · test `src/plugins/workflow/main/start.test.ts` · test `src/plugins/workflow/main/flow-store.test.ts` ·
           modify `src/plugins/managers/main/manager-flow.ts` · test `src/plugins/managers/main/manager-flow.test.ts` ·
           test `src/plugins/managers/main/start.test.ts` · modify `src/plugins/workflow/page/start.ts`
Consumes:  `needYouCount(initiatives)` ← 02 (`src/plugins/managers/contract.ts`)
Produces:  `export interface FlowBase { workflow: WorkflowId; stage: StageId; needYou: number; }` in
           `src/plugins/workflow/contract.ts`; template variable `base.needYou`
Decisions:
- `FlowBase.open` → `needYou`, everywhere tsc names. `MANAGER_PROGRESS = ' · {base.needYou} need you'`.
- `templates.ts`: `NAMED_VARIABLES` holds `base.needYou` in place of `base.open`; `variableValue` reads
  `flow.base?.needYou`; the comment on `renderTemplate` names `{base.needYou}`. The all-empty-or-0 rule is unchanged,
  so 0 renders the label alone.
- `manager-flow.ts` `managerBase`: `needYou: needYouCount(input.initiatives)`; its comment says "with `needYou` the
  count of its initiatives that need the user". Drop the `isOpenInitiative` import if unused.
- A `checklist-hook` reply's own `open` count is a different field: leave it; only the `base:` literal in its test
  changes.
- `workflow/page/demo-steps.ts` sample base: `needYou: 2`.
- `workflow/page/start.ts` `managerPreviewFlows`: `PREVIEW_OPEN_COUNT` becomes `PREVIEW_NEED_YOU_COUNT`, value 4,
  set as `needYou`.
- `workflow-view.test.ts`'s `chipProgress` stub (line ~904) reads `` ` · ${flow.base?.needYou} need you` ``.
- Any `sample-auri.json` fixture or wigley `auri.json` naming `{base.open}`: none at plan time
  (`grep -rn "base.open" src/plugins/workflow/declared/fixtures` empty, measured at plan time, re-verify).
GIVEN a base with `needYou: 3` WHEN the progress template renders THEN ` · 3 need you`; with 0 THEN `''`
GIVEN a manager with initiatives [open+waits, open, parked+waits] WHEN `managerBase` runs THEN `needYou` is 1
Tests:
- `templates.test.ts`: the three `{base.open}` rows become `{base.needYou}` with `need you` text.
- `manager-flow.test.ts`: the `open` expectations become `needYou`, with initiatives that carry waits so the count is
  the needs-you count; one row with an open item without waits counting 0.
- `manager-flow.test.ts` holds a row with exactly the GIVEN's three initiatives giving `needYou: 1`.
- `managers/main/start.test.ts` `managerBase_SetOnItsChanges`, "an initiatives change resets it" (line ~1912): its
  `ledgerItem` helper takes an optional waits; `I1` (in progress) carries `{"kind": "answer", "text": null}`; the
  expectations read `MANAGING` (now `needYou: 0`) then `{ ...MANAGING, needYou: 1 }`, so the case still proves a ledger
  change reaches `setBase`.
- the other listed tests: the field rename only.
Done when: `npm run typecheck` passes once 03 has landed too; the test gate runs the tests above.
Commit:    one commit for the group.

## Proof

Commit 7f0f16816 · proof: diff read: FlowBase.needYou, base.needYou template, managerBase needYouCount present; wave 2 tsc passed · concerns: workflow/layouts/default/layout.test.ts keeps opaque ' · 2 open' progress strings
