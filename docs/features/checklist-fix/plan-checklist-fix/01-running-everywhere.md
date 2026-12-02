# 01 — Running state on every stage and group; `runsTasks` removed

Status: done
Type: Batch
Rung: standard · follows the existing `busyStatus` and `partitionedGroups` pattern in `page/workflow-view.ts`; adds no
seam another task consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (wigley-ai-gui):
- modify `src/plugins/workflow/page/workflow-view.ts`
- test `src/plugins/workflow/page/workflow-view.test.ts`
- modify `src/plugins/workflow/contract.ts`
- modify `src/plugins/workflow/declared/build-page.ts`
- test `src/plugins/workflow/declared/build-page.test.ts`
- modify `src/plugins/workflow/declared/workflows-reader.ts`
- modify `src/plugins/workflow/declared/fixtures/sample-auri.json`
- modify `src/contracts/contributions.ts`
- modify `src/shared/contributions-schema.ts`
- modify `CHANGELOG.md`

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/auri.json`
- modify `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json` and
  `wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json` (a PATCH bump in the same commit, per the
  marketplace AGENTS.md § Changing a plugin; its pre-push hook refuses without it)

Consumes: `busyStatus(flow: SessionFlow): StageStatus` in `src/plugins/workflow/contract.ts` (exists)
Produces: nothing another task consumes.

Decisions:
- `sidePaneInput` (workflow-view.ts): `openItemState` becomes `busyStatus(flow)` on every stage. Today it is
  `stage.runsTasks ? (stage.status(flow) ?? PENDING) : PENDING` (defect A1).
- `partitionedGroups`: the later groups pass `openItemState` to their items as the current group does (A2); finished
  groups keep `PENDING`, since a group is finished only when every item is done. Which item in a group takes the state stays as it is: the open item marked
  `running: true`, else the first open item not marked `running: false`; the rest pending. For plan tasks (the plan
  pane's groups), `plan/plan-pane.ts` line ~48 already marks `running` from the plan format's `taskDocs.running`
  status, and `runningItems` already picks across every group; the only change is that `laterGroups` are drawn with
  `openItemState` in `partitionedGroups`.
- `runsTasks` is removed everywhere it is read: `PageStage.runsTasks` and its comment (`contract.ts` ~line 427),
  `build-page.ts` line ~131, the boolean list in `workflows-reader.ts` (~line 367), `StageDecl.runsTasks`
  (`src/contracts/contributions.ts` ~105), `contributions-schema.ts` (~87), the four stages in
  `fixtures/sample-auri.json`, and the four in the marketplace `auri.json`.
- The schema's `record()` sets `additionalProperties: false`, so the new app rejects a stage that still carries
  `runsTasks`, and the app reads the installed wigley plugin's `auri.json`. Today's app treats `runsTasks` as optional,
  so dropping it from the marketplace file is safe for the stable app at once. Make the marketplace edit first, in an
  `ai` worktree of its own holding only that commit, and push it at once with `wigley-push <that worktree>` (the
  wigley route's standing approval; it also updates the installed plugin), so every later task's dev app and 09's
  live checks load a valid wigley plugin. 03 and 06 use their own `ai` worktree, pushed at the close.
- No backwards compatibility.

GIVEN a stage with no `runsTasks` and a turn running WHEN the side pane draws an open item marked running THEN it
draws running.
GIVEN no turn or subagent running WHEN the pane draws THEN that item draws paused.
GIVEN a plan whose wave-3 task reads `Status: in progress` while the current wave is 2 WHEN the pane draws THEN that
task draws running (turn running) or paused.

Tests (`workflow-view.test.ts`, the table around line 713–740 that today sets `runsTasks`): rewrite its rows to drive
`turnRunning` / `runningSubagents` instead of `runsTasks`, as rows of the one existing test:
- current group, item marked running, turn running → running
- current group, no turn, no subagent → paused
- later group, item marked running, subagent running → running
- an item marked `running: false` with others open → pending, and the next open item takes the state
`build-page.test.ts` line ~122: drop the `runsTasks` assertion.

Done when: `npm test` passes for the two test files above; `npm run lint` passes; `git grep runsTasks -- src
agent-plugin` returns only `agent-plugin/skills/writing-auri-json/SKILL.md` (its planned mark, and the
`feature-contributions` design doc's, stay until task 08). The CHANGELOG gets a
`### Fixed` line ("The task list shows the item in progress as running on every step and in every wave") and a
`### Removed` line (the `runsTasks` stage field).

Commit: one commit in `wigley-ai-gui`; one commit in `ai` for `auri.json`, in its own `ai` worktree, pushed at once by
`wigley-push` (above). Record the push in the Run log.

## Proof

Commit 4a9df2e0 (app) · a8a381e9c (ai, pushed) · proof: diff read: busyStatus on every stage, laterGroups draw openItemState, runsTasks gone from all 7 files + fixture + auri.json; wave 1 typecheck passed · concerns: SKILL writing-auri-json line 81 still names runsTasks (task 08's doc re-read)
