# 05 — Doc re-read

Status: done
Type: Task
Rung: standard · doc-only re-read against committed code
Wave: 3 · Depends on: 03 (reads its committed code), 04 (reads its committed skill)
Plan: [plan.md](plan.md)

Files (wigley-ai-gui):
- modify `docs/features/auto-retro/design.md`
- modify `README.md`
- modify `AGENTS.md`
Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/skills/retro/SKILL.md`
- modify `wigley-ai-marketplace/plugins/wigley/skills/retro/daily.md` (only if a line names when `auto` runs start)
- modify `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json`
- modify `wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json`
Consumes:  none

Decisions:
- Read each doc written ahead (commit `03d9379d4`: `design.md`, `README.md`, `AGENTS.md`) line by line against the committed code of 01–03, and `SKILL.md` against 04's commit and the app's request file. Fix every stale line: held reasons, the log line text, the row title, the setting name and default, the `served` rule, the profile split.
- `design.md` § The Retro section still says the section shows only while a retro row is open and that a row's title is the session it analyzes: make it true for a batch row (`Retro: <n> sessions`).
- `design.md` § Flow and § The request file name several host ids per launch.
- Grep both trees for other lines naming when a retro starts: `grep -rn "for each conversation the user ends\|retro for each\|each close\|per close\|at each close\|soon after\|when the user closes\|each session the user closes" docs README.md AGENTS.md src/plugins/auto-retro agent-plugin/skills` in the app worktree, and the same patterns over `wigley-ai-marketplace/plugins/wigley/skills/retro` in the `ai` worktree. The patterns are a start, not the bound: read every line the hits sit near that names a retro start. Known hits: `start.ts`'s comment "queues a retro for each session the user closes", `daily.md` step 9's text about `auto` runs. Fix each that the batch made untrue (`auri:managing-workers` / managers skill lines about `retroNow` stay true: asks still run at once).
- Version: MINOR bump of the `wigley` plugin in both manifests, read from `origin/main` after a fetch, in this task's `ai` commit, the series' last commit that changes the plugin (`wigley-ai-marketplace/AGENTS.md` § Changing a plugin). It covers 04's changes too.
- No planned marks were written (the docs live on the branch until it lands), so none to drop.

Done when: each named doc matches the committed code; `grep -n "batchLeadMinutes\|Retro: " docs/features/auto-retro/design.md README.md AGENTS.md` shows the setting name and row title as 03's code spells them, and `grep -rn "running\.item\b" docs` finds nothing; `python3 wigley-ai-marketplace/scripts/check_manifests.py --against origin/main` passes in the `ai` worktree; the fixes committed per repo
Commit:    one commit per repo

## Proof

Commit 5558f5a3c (app) · 110a54468 (ai) · proof: diff read; batchLeadMinutes and Retro: names match the code; check_manifests --against origin/main passes; check_pointers fails only on two ~/wigley-agents/learning candidates, as on main (pre-existing) · concerns: the Retro section shows only while a retro row is open, so queued retros waiting for the batch (up to a day) show no count; design.md's 'header shows the queued count' now holds only while a row is open
