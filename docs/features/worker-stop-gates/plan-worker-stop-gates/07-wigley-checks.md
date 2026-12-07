# 07 — The wigley plugin's checks

Status: done
Type: Task
Rung: standard · data only, in the shape `writing-auri-json` § checks gives
Wave: 2 · Depends on: 03
Plan: [plan.md](plan.md)

Files (ai): modify `wigley-ai-marketplace/plugins/wigley/auri.json` · modify `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json` and `wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json` · modify `wigley-ai-marketplace/AGENTS.md`
Consumes:  `ChecksContribution` ← 03 (its field rules)
Decisions:
- Work in an `ai` worktree per `~/wigley-agents/WigleyRepos.md` § Commit and push step 1: `git -C /Users/jonathonwigley/Documents/ai worktree add -b worker-stop-gates ../.worktrees/ai-worker-stop-gates main`.
- Add a top-level `checks` section after `labels`, scoped with `"repo": "wigley-ai-gui"`:
  - `{ "kind": "tests", "repo": "wigley-ai-gui", "paths": ["src/**", "scripts/**"], "program": "npm", "words": ["test"], "whole": true }`
  - `{ "kind": "pytests", "repo": "wigley-ai-gui", "paths": ["agent-plugin/scripts/**"], "program": "python3", "words": ["unittest"] }` (the hook scripts' tests, which `npm test` never runs; `-m` is skipped as a flag; not `whole`, since each run names its `discover -s` folder)
  - `{ "kind": "typecheck", "repo": "wigley-ai-gui", "paths": ["src/**", "scripts/**"], "program": "npm", "words": ["run", "typecheck"], "whole": true }`
  - `{ "kind": "lint", "repo": "wigley-ai-gui", "paths": ["src/**", "scripts/**"], "program": "npm", "words": ["run", "lint"], "whole": true }` (the layer, style and boundary checks)
  - `{ "kind": "selftest", "repo": "wigley-ai-gui", "program": "npm", "words": ["run", "selftest"] }` (no `paths`: only a failed run counts)
  - `live`: one entry per drive command that gives real input — `["run", "drive", "click"]`, `["run", "drive", "drag"]`, `["run", "drive", "key"]`, `["run", "drive", "type"]`, `["run", "drive", "do"]` — each `{ "kind": "live", "repo": "wigley-ai-gui", "paths": ["src/plugins/*/page/**", "src/plugins/*/layouts/**", "src/shared/page/**", "src/renderer/**", "src/preload/**", "src/**/*.css"], "program": "npm", "words": […], "valueFlags": ["--run"] }`. `start`, `help`, `quit`, `status` and `actions` drive no input, so they never count. Confirm each subcommand name in `.agents/skills/drive/SKILL.md` before writing, and where CSS lives with `find src -name '*.css'`.
  - `testFiles`: `{ "repo": "wigley-ai-gui", "files": ["**/*.test.ts", "**/*.test.mts", "agent-plugin/scripts/**/tests/test_*.py"], "skipMarkers": ["it.skip(", "test.skip(", "describe.skip(", "it.todo(", "test.todo(", "@unittest.skip"] }`
- Bump the wigley plugin's version MINOR in `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json` alike (read the number from `origin/main` after a fetch), per `wigley-ai-marketplace/AGENTS.md` § Changing a plugin (the pre-push check refuses a mismatch).
- `wigley-ai-marketplace/AGENTS.md`'s list of the sections an `auri.json` takes (near line 91) gains `checks`.
- Other repos (new-games-prototypes' Unity tests, the `ai` repo's own Python tests) get no entry in this run: their commands are a follow-up the close records.
GIVEN the edited file WHEN the dev app from this plan's branch loads it THEN the title bar shows no config problem naming `wigley` (checked in 09)
Tests:     none of its own: the file is data, validated by 03's reader in 09's live check. `python3 -c "import json; json.load(open('<path>'))"` passes.
Done when: the JSON parses; the commit is on the `ai` worktree's branch.
Commit:    one commit for the group, in the `ai` repo

## Proof

Commit ai c9782f572 · proof: diff read: checks section parses and matches the reader's shape; plugin 3.28.0 in both manifests · concerns: none
