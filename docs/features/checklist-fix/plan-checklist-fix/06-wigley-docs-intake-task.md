# 06 — wigley skills and the workflow-gate test on `intake task`

Status: done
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
- modify `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json` and
  `wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json` (the version bump)

Consumes: the `intake task` commands ← 03 (`add`, `start`, `done`, `drop`, `batch`, `show`).

Produces: nothing another task consumes.

Decisions:
- Each skill's reporting paragraph (small ~25, medium ~27, spike ~29, feature § Reporting the step ~37,
  feature-primer ~51; line numbers measured at plan time, re-verify) stops naming `set_workflow_checklist` and its
  `items` shape. It says instead, standing alone (the `auri:workflows-and-checklist` skill is rewritten only in 07):
  write the run's list with `intake task` shell calls: one `intake task batch` call at the start, its stdin a JSON
  array of `{"op": "add", "text": "…"}` ops (it prints each new id), `intake task start <id>` on the item in hand,
  and `intake task done <id>` as each finishes, in the same message as the call that finishes it. The
  feature-primer paragraph's "the session's first edit waits on it" becomes "the session's first edit waits on the
  list", with no `running: true`. Point to `auri:workflows-and-checklist` only for the rest.
  Keep each skill's own item lists (explore, interview, … for feature) as they are.
- feature/SKILL.md keeps "the agent's own list until `plan.md` is read"; after the plan is read the plan is the list
  (unchanged meaning).
- Write to `wigley:writing-for-agents`; follow `wigley-ai-marketplace/AGENTS.md`: bump `version` MINOR in both
  manifests in this task's commit (01 pushed its `auri.json` change with its own bump; this commit starts the next
  pushed series).
- `test_workflow_gate.py` line ~347: delete the decoy `forms_call("set_workflow_checklist", …)` call; the gate holds no
  checklist logic, so the row keeps its `set_workflow_step` call. Drop `- [x] Build` and `No checklist reported`
  from its must-not-hold fragments only if no other row reads them.
- Leave records alone: `wigley-agents/research/**`, `wigley-agents/doc-trials/**`, `wigley-agents/learning/**`.
- These skills go live when the `ai` repo is pushed at the run's close, together with the app's release that reads the
  ledger (07). The close pushes both; note in the Run log if one push waits on the other.

GIVEN the five skills WHEN grepped for `set_workflow_checklist` THEN no line remains.

Tests: the existing `test_workflow_gate.py` passes with the fixture changed; no new test (doc change).

Done when: `git grep -n set_workflow_checklist -- wigley-ai-marketplace wigley-agents/tools` returns nothing; `python3
-m unittest discover -s wigley-agents/tools/workflow-gate/tests` passes.

Commit: one commit in `ai` (in the `ai` worktree; pushed at the run's close by `wigley-push`).

## Proof

Commit 4efe08f31 (ai) · proof: diff read: five skills name no set_workflow_checklist (git grep empty over marketplace and wigley-agents/tools), gate fixture changed, manifests 3.15.0; gate test parses · concerns: none
