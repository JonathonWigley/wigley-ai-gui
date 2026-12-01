# 03 — auri.json labels section

Status: done
Type: Task
Rung: standard · a data edit that follows the existing top-level sections of the same `auri.json` (`retro`, `backlog`), with its value pinned
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

All paths are in the ai worktree `~/Documents/.worktrees/ai-grader-labels`. Read
`wigley-ai-marketplace/AGENTS.md` first, § Changing a plugin and § Done.

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/auri.json`
- modify `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json`
- modify `wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json`

Consumes: none. The app reads the key once 04 adds `AuriFile.labels?: LabelsContribution`. Until
then the app ignores it: `auriFileSchema` in the app's `src/shared/contributions-schema.ts` allows a
top-level key it does not list. So this task does not wait on 04.

Produces: the top-level `auri.json` key, verbatim:

```json
"labels": { "script": "~/wigley-agents/tools/doc-trial/doc-trial" }
```

Decisions:
- Binding (Decision 14). The value is the string `~/wigley-agents/tools/doc-trial/doc-trial`, the tool's own Python entry file, which the app
  runs with Python. Keep the `~`: the app expands it. Add the key as the last top-level key, after `liveView`. Keep the file's two-space
  indent. Leave every other key unchanged.
- The app keeps a fixture copy of only the `workflows` and `planFormat` sections, at
  `src/plugins/workflow/declared/fixtures/sample-auri.json` in `wigley-ai-gui`. This task changes
  neither section, so the fixture needs no change.
- Version bump: yes. The marketplace `AGENTS.md` § Changing a plugin says that every change to a
  plugin bumps `version` in both manifests, in the same commit. `auri.json` is a file of the
  `wigley` plugin. No other task of this plan changes the plugin, so this task makes the run's one
  bump.
  - Part: no part rule in the marketplace `AGENTS.md` names one; MINOR is chosen, since a new
    `auri.json` key is a new feature. The sibling `retro` and `backlog` sections of
    `wigley-ai-marketplace/plugins/wigley/auri.json` are the shape to follow.
  - Run `git -C ~/Documents/.worktrees/ai-grader-labels fetch origin`. Then read the current version
    from `origin/main:wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json`.
  - Write the new version to both manifests. The two values must be equal.

GIVEN the edited `auri.json` WHEN it is parsed as JSON THEN `labels.script` is
`~/wigley-agents/tools/doc-trial/doc-trial` and every other top-level key equals its value before the edit

Tests: none. The change is data with no logic. The manifest checks below prove the bump and the
sync.

Done when, from `~/Documents/.worktrees/ai-grader-labels/wigley-ai-marketplace`:
- `python3 -c "import json; print(json.load(open('plugins/wigley/auri.json'))['labels'])"` prints
  `{'script': '~/wigley-agents/tools/doc-trial/doc-trial'}`
- `python3 scripts/check_manifests.py` passes
- `python3 scripts/check_manifests.py --against origin/main` passes
- `python3 scripts/check_pointers.py` passes
- `claude plugin validate .` passes

Commit: one commit for the group, in the ai worktree on `grader-labels`.

## Proof

Commit e38fdd0c3 · proof: diff read: labels key verbatim, both manifests 3.5.0; check_manifests (plain and --against origin/main) and check_pointers pass · concerns: none
