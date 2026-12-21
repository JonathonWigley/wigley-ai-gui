# 02 — Role files and their check

Status: not started
Type: Batch
Rung: standard · default
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai): create `wigley-agents/roles/worker/role.json` · create `wigley-agents/roles/manager/role.json` · modify `wigley-agents/roles/README.md` · modify `wigley-ai-marketplace/scripts/check_roles.py` · test `wigley-ai-marketplace/scripts/tests/test_check_roles.py`
Trees:     ai@main · wigley-ai-gui@main
Consumes:  none (the `role.json` shape is pinned below; 01 reads the same shape)
Produces:  the two `role.json` files; `check_roles.py` validates `role.json`
Decisions: each role declares its preloaded tools in the roles folder (form 1, item 4) · starting lists settled in plan § Design Overview

Pinned values:

- `roles/worker/role.json`: `{ "preloadTools": ["ask_round", "collect_last_round", "send_message", "read_messages", "read_board", "set_session_title", "set_workflow_step", "set_workflow_plan"] }`
- `roles/manager/role.json`: the worker list plus `"start_session", "pass_round", "send_back_round", "answer_round", "release_round", "return_round", "run_command", "read_state"`
- `artifact-publisher` gets no `role.json`.

What changes:

- `roles/README.md` § What a role folder holds gains `role.json`: the app's own role settings, harness-neutral; today
  one key, `preloadTools`, the bare `auri` tool names a session of the role loads up front instead of on first use. §
  The roles names each role's list in one line.
- `check_roles.py` fails on a `role.json` that is not an object, holds a key other than `preloadTools`, or whose
  `preloadTools` is not a list of non-empty strings. Tool names are not checked against the app (the check runs
  without the app).

GIVEN a role folder whose `role.json` holds `{"preloadTools": ["ask_round"], "x": 1}` WHEN `check_roles.py` runs THEN it exits 1 naming the file and the key `x`
Tests:     `test_check_roles.py` — rows: valid file, unknown key, non-list value, empty name, no file (passes)
Done when: the marketplace `AGENTS.md` § Done checks pass, `(cd scripts && python3 -m unittest discover -s tests)` included; commit in the `ai` worktree by `WigleyRepos.md` § Commit and push
Commit:    one commit for the group, with the marketplace version bump if `check_roles.py` sits under a plugin (it does not today: re-check)
