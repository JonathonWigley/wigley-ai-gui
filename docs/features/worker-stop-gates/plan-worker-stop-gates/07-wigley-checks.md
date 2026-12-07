# 07 — The wigley plugin's checks

Status: not started
Type: Task
Rung: standard · data only, in the shape `writing-auri-json` § checks gives
Wave: 2 · Depends on: 03
Plan: [plan.md](plan.md)

Files (ai): modify `wigley-ai-marketplace/plugins/wigley/auri.json` · modify `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json` (MINOR bump)
Consumes:  `ChecksContribution` ← 03 (its field rules)
Decisions:
- Work in an `ai` worktree per `~/wigley-agents/WigleyRepos.md` § Commit and push step 1: `git -C /Users/jonathonwigley/Documents/ai worktree add -b worker-stop-gates ../.worktrees/ai-worker-stop-gates main`.
- Add a top-level `checks` section after `labels`, scoped with `"repo": "wigley-ai-gui"`:
  - `{ "kind": "tests", "repo": "wigley-ai-gui", "paths": ["src/**", "agent-plugin/**", "scripts/**"], "program": "npm", "words": ["test"] }`
  - `{ "kind": "typecheck", "repo": "wigley-ai-gui", "paths": ["src/**", "scripts/**"], "program": "npm", "words": ["run", "typecheck"] }`
  - `{ "kind": "selftest", "repo": "wigley-ai-gui", "program": "npm", "words": ["run", "selftest"] }` (no `paths`: only a failed run counts)
  - `{ "kind": "live", "repo": "wigley-ai-gui", "paths": ["src/plugins/*/page/**", "src/renderer/**"], "program": "npm", "words": ["run", "drive"] }`
  - `testFiles`: `{ "repo": "wigley-ai-gui", "files": ["**/*.test.ts", "**/*.test.mts", "agent-plugin/scripts/**/tests/test_*.py"], "skipMarkers": ["it.skip(", "test.skip(", "describe.skip(", "it.todo(", "test.todo(", "@unittest.skip"] }`
- Bump the wigley plugin's version MINOR in `.claude-plugin/plugin.json` (read the number from `origin/main` after a fetch), per the `ai` repo's rule.
- Other repos (new-games-prototypes' Unity tests, the `ai` repo's own Python tests) get no entry in this run: their commands are a follow-up the close records.
GIVEN the edited file WHEN the dev app from this plan's branch loads it THEN the title bar shows no config problem naming `wigley` (checked in 09)
Tests:     none of its own: the file is data, validated by 03's reader in 09's live check. `python3 -c "import json; json.load(open('<path>'))"` passes.
Done when: the JSON parses; the commit is on the `ai` worktree's branch.
Commit:    one commit for the group, in the `ai` repo

## Proof

