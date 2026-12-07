# 05 — Doc re-read

Status: not started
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
Consumes:  none

Decisions:
- Read each doc written ahead (commit `03d9379d4`: `design.md`, `README.md`, `AGENTS.md`) line by line against the committed code of 01–03, and `SKILL.md` against 04's commit and the app's request file. Fix every stale line: held reasons, the log line text, the row title, the setting name and default, the `served` rule, the profile split.
- `design.md` § The Retro section still says the section shows only while a retro row is open and that a row's title is the session it analyzes: make it true for a batch row (`Retro: <n> sessions`).
- `design.md` § Flow and § The request file name several host ids per launch.
- Grep the app tree for other docs naming a retro per close: `grep -rn "for each conversation the user ends\|retro for each\|each close" docs README.md AGENTS.md src/plugins/auto-retro agent-plugin/skills` and fix each that the batch made untrue (`auri:managing-workers` / managers skill lines about `retroNow` stay true: asks still run at once).
- No planned marks were written (the docs live on the branch until it lands), so none to drop.

Done when: each named doc matches the committed code; the fixes committed per repo
Commit:    one commit per repo

## Proof
