# 08 — Doc re-read

Status: done
Type: Batch
Rung: standard · doc-only re-read against committed code
Wave: 4 · Depends on: 01 (drops the runsTasks rows once 01 removed the field), 03, 07
Plan: [plan.md](plan.md)

Files (wigley-ai-gui):
- modify `docs/features/workflow/design.md`
- modify `docs/features/feature-contributions/design.md`
- modify `agent-plugin/skills/writing-auri-json/SKILL.md`
- modify `agent-plugin/skills/workflows-and-checklist/SKILL.md`
- modify `docs/features/workflow-levels/design.md`
- modify `docs/features/scheduled-tasks/design.md`
- modify `docs/features/followups.md`

Files (ai):
- modify `wigley-agents/tools/intake/README.md`

Consumes: every task's committed code.
Produces: nothing.

Decisions:
- Read each doc written ahead (plan.md § Docs written ahead) line by line against the committed code; fix each stale
  line; drop every "planned in `checklist-fix`, not built yet" mark whose code is committed.
- `feature-contributions/design.md`: remove the `runsTasks` row and the `"runsTasks": true` keys from its example
  JSON (~lines 216, 332, 356, 378, 433, 701, measured at plan time).
- `writing-auri-json/SKILL.md`: remove the `runsTasks` row.
- `workflow/design.md`: the checklist text describes the ledger (`intake task`, `tasksChanged`, `taskLedger`,
  `settledTaskIds`) and no longer the tool; the signal table gains `tasksChanged` and loses `checklistReported`.
- `workflow-levels/design.md`, `scheduled-tasks/design.md`, `followups.md`: each line naming
  `set_workflow_checklist` is rewritten to the ledger or removed when it described the tool alone (a follow-up about
  the tool's shape that the ledger settles is removed and named in the Run log).
- Add one follow-up to `docs/features/followups.md`: old session ledgers under the intake sessions root are never
  removed — needs a decision on when a session's ledger goes.
- `intake/README.md`: check 03's "Session ledgers" section against the committed `intake` and its tests.

Done when: `git grep -n "planned in \`checklist-fix\`"` returns nothing in either repo; `git grep -n runsTasks --
. ':!CHANGELOG.md' ':!docs/features/checklist-fix'` returns nothing in either repo; `git grep -n
set_workflow_checklist -- docs agent-plugin README.md ':!docs/features/checklist-fix'` returns nothing.

Commit: one commit per repo.

## Proof

Commit 32c02475 (app), 4452505e6 (ai) · proof: diff read; the three Done-when greps are empty in both repos; doc-only, so the wave has nothing to compile · concerns: README.md (app) Requirements gained an intake bullet outside the file list; feature-contributions design.md ~818 SessionFlow sketch still lists only checklistReported; workflow/design.md role lists summarized from turnRoles sites; scheduled-tasks offline row removed without reading offline code
