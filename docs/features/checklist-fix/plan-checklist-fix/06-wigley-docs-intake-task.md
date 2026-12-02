# 06 — wigley skills and the workflow-gate test on `intake task`

Status: not started
Type: Batch
Rung: standard · doc-only rewrite of one reporting paragraph per skill, plus one test fixture row
Wave: 2 · Depends on: 03
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/skills/small/SKILL.md`
- modify `wigley-ai-marketplace/plugins/wigley/skills/medium/SKILL.md`
- modify `wigley-ai-marketplace/plugins/wigley/skills/spike/SKILL.md`
- modify `wigley-ai-marketplace/plugins/wigley/skills/feature/SKILL.md`
- modify `wigley-ai-marketplace/plugins/wigley/skills/feature-primer/SKILL.md`
- test `wigley-agents/tools/workflow-gate/tests/test_workflow_gate.py`

Consumes: the `intake task` commands ← 03 (`add`, `start`, `done`, `drop`, `batch`, `show`).

Produces: nothing another task consumes.

Decisions:
- Each skill's reporting paragraph (small ~25, medium ~27, spike ~29, feature § Reporting the step ~37,
  feature-primer ~51; line numbers measured at plan time, re-verify) stops naming `set_workflow_checklist` and its
  `items` shape. It says instead: write the run's list with `intake task` shell calls (the `auri:workflows-and-checklist`
  skill holds the commands): one `intake task batch` call with the run's items at the start, `intake task start <id>`
  on the item in hand, `intake task done <id>` as each finishes, in the same message as the call that finishes it.
  Keep each skill's own item lists (explore, interview, … for feature) as they are.
- feature/SKILL.md keeps "the agent's own list until `plan.md` is read"; after the plan is read the plan is the list
  (unchanged meaning).
- Write to `wigley:writing-for-agents`; follow `wigley-ai-marketplace/AGENTS.md` (version bump and changelog rules of
  that plugin: the bump level is the agent's per `deciding.md`, MINOR for a changed instruction).
- `test_workflow_gate.py` line ~347: the fixture call `forms_call("set_workflow_checklist", …)` becomes the Bash call an
  agent now makes (`intake task batch` with its stdin) if the gate's transcript reader keys on the tool; read
  `workflow-gate`'s source for what the test pins and change the fixture only as far as the test's claim (the table
  of reporting rules shown after compaction) needs. If the gate itself names `set_workflow_checklist` in its output,
  that text changes too, and its file joins this task's Files in the Run log.
- Leave records alone: `wigley-agents/research/**`, `wigley-agents/doc-trials/**`, `wigley-agents/learning/**`.
- These skills go live when the `ai` repo is pushed at the run's close, together with the app's release that reads the
  ledger (07). The close pushes both; note in the Run log if one push waits on the other.

GIVEN the five skills WHEN grepped for `set_workflow_checklist` THEN no line remains.

Tests: the existing `test_workflow_gate.py` passes with the fixture changed; no new test (doc change).

Done when: `git grep -n set_workflow_checklist -- wigley-ai-marketplace wigley-agents/tools` returns nothing; `python3
-m unittest discover -s wigley-agents/tools/workflow-gate/tests` passes.

Commit: one commit in `ai` (in the `ai` worktree; pushed at the run's close by `wigley-push`).

## Proof
