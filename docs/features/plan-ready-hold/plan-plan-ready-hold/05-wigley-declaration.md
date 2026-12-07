# 05 — wigley plugin declaration

Status: done
Type: Task
Rung: standard · one data field in an existing `auri.json` stage plus the marketplace's version bump, the pattern the fixture copy `src/plugins/workflow/declared/fixtures/sample-auri.json` (01) already follows
Wave: 2 · Depends on: 01 (the app's reader must accept the field before this commit is pushed)
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/auri.json`
- modify `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json`
- modify `wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json`

Consumes:
- the declaration shape `ReviewDecl` (`heldActivity`, `revisingWord`, `subject?`, `approve`, `sendBacks`) and its reader checks in `src/plugins/workflow/declared/workflows-reader.ts` ← 01
- the `review` object 01 writes on stage `planReady` of the fixture copy `src/plugins/workflow/declared/fixtures/sample-auri.json`, which this task matches exactly ← 01

Produces: the `review` object on stage `planReady` of workflow `large` in `wigley-ai-marketplace/plugins/wigley/auri.json`

Decisions:
- The field, verbatim (plan.md § Declaration shape (pinned)):

  ```json
  "review": {
    "heldActivity": { "word": "plan approval", "tone": "idle" },
    "revisingWord": "revising",
    "subject": "{plan.file}",
    "approve": ["clearAndMake", "makeInNewSession"],
    "sendBacks": 2
  }
  ```

  It goes on the stage object whose `"id": "planReady"` in the workflow whose `"id": "large"`, after its `"auto": "clearAndMake"` line and before `"enter"`. Write it in the file's own layout, which puts each array element on its own line (`"approve": [` then one id per line). Leave the stage's other fields unchanged: `rowActivity` stays `"ready to make"` / `attention` / `raised`, `actions` stays `clearAndMake`, `makeInNewSession`, `openPlan`, and `auto` stays `clearAndMake`.
- The held tag tone is `idle` (plan.md § Decisions, Side bar row), the revising word is `revising` (plan.md § Decisions, Workflow strip), and the send-back cap is 2 (plan.md § Decisions, Manager actions).
- The marketplace rule (`wigley-ai-marketplace/AGENTS.md` § Changing a plugin): every plugin change bumps `version` in both manifests in the same commit. This is a MINOR bump, since the plugin gains a declared behaviour. Read the current number from `origin/main` after `git -C /Users/jonathonwigley/Documents/ai fetch origin`, not from this document, and write the new version into both `plugin.json` files. Leave the marketplace entry (`wigley-ai-marketplace/.claude-plugin/marketplace.json`) without a version. The marketplace keeps no changelog.
- The same rule makes the app's fixture copy (`sample-auri.json`, task 01) the copy and this file the source. The two `review` objects match key for key; 01 writes the app side and this task the `ai` side, one commit in each repo.
- Where the work happens: a worktree of the `ai` repo, made from origin's tip, never the shared clone:
  `git -C /Users/jonathonwigley/Documents/ai worktree add -b plan-ready-hold /Users/jonathonwigley/Documents/.worktrees/ai-plan-ready-hold origin/main`.
- **Push order.** The commit stays unpushed on branch `plan-ready-hold` of `ai` until the app's `main` on origin holds task 01's reader change: `git -C /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-plan-ready-hold fetch origin` and `git -C … merge-base --is-ancestor <01's commit> origin/main` succeeds. Only then does the run merge and push it (`wigley-push /Users/jonathonwigley/Documents/.worktrees/ai-plan-ready-hold`, `WigleyRepos.md` § Commit and push), so an app built from `main` knows the field before the plugin update ships it. The worker running this task commits and stops; the merge and push belong to the run's close, in the order plan.md § Close order names.

GIVEN the edited `auri.json` WHEN `python3 -m json.tool wigley-ai-marketplace/plugins/wigley/auri.json` runs THEN it parses, and `planReady` of `large` holds the `review` object above, with every other field of the stage as before
GIVEN both manifests WHEN `python3 scripts/check_manifests.py` and `python3 scripts/check_manifests.py --against origin/main` run from `wigley-ai-marketplace/` THEN both pass: the versions match each other and are one MINOR above origin's
GIVEN this file's `review` and the fixture copy's after 01 WHEN they are compared key by key THEN they are equal

Tests: none added. The data has no logic of its own; the reader's checks on it are 01's tests in `src/plugins/workflow/declared/workflows-reader.test.ts`. The marketplace's `unittest` lines test scripts this task does not touch.

Done when, from `/Users/jonathonwigley/Documents/.worktrees/ai-plan-ready-hold/wigley-ai-marketplace`, the five checks of `wigley-ai-marketplace/AGENTS.md` § Done pass:
- `python3 scripts/check_manifests.py`
- `python3 scripts/check_manifests.py --against origin/main`
- `python3 scripts/check_pointers.py`
- `python3 scripts/check_roles.py`
- `claude plugin validate .`

Plus the JSON parse above. That the running app reads the installed plugin's `review` with no config problem naming `wigley` is checked live in the final verification task (07), after the push.

Commit: one commit in the `ai` repo on branch `plan-ready-hold`, in the worktree above. It carries the `auri.json` field and the version bump in both manifests. The message names the plan-ready hold's `review` declaration on `planReady`. Pushed only as § Decisions, Push order says.

## Proof

Commit ai@73b4d4c32 · proof: diff read: review object matches the fixture key for key; json parse, check_manifests (both), check_roles, claude plugin validate pass; check_pointers fails on pre-existing ~/wigley-agents/learning/candidates pointers, not this change · concerns: worktree base 303af497f is behind origin/main; wigley-push's rebase may meet the manifest version lines (3.27.1 on origin): keep 3.28.0 or the next MINOR
