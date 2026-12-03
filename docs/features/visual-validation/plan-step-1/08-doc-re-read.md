# 08 — Doc re-read and changelog

Status: not started
Type: Task
Rung: standard · doc-only
Wave: 3 · Depends on: 01 (re-reads the look checks), 02 (re-reads the PreCompact hook), 03 (re-reads record.py), 04 (re-reads the worker note), 05 (re-reads capture.py crop), 06, 07 (re-reads the rule id)
Plan: [plan.md](plan.md)

Files (wigley-ai-gui):  modify `agent-plugin/skills/managing-workers/SKILL.md` · modify `agent-plugin/skills/managing-workers/look-critic.md` · modify `agent-plugin/skills/forms/SKILL.md` · modify `agent-plugin/skills/visuals/SKILL.md` · modify `README.md` · modify `CHANGELOG.md` · modify `docs/features/visual-validation/step-2.md`
Files (ai):  modify `wigley-ai-marketplace/plugins/wigley/skills/unity-playtest/SKILL.md` · modify `wigley-ai-marketplace/plugins/wigley/skills/unity-playtest/capture.md` · modify `wigley-ai-marketplace/plugins/wigley/skills/make/SKILL.md` · modify `wigley-ai-marketplace/plugins/wigley/skills/feature/SKILL.md`
Consumes:  the committed code of 01–07
Produces:  nothing

## What it does

1. Read each doc written ahead (plan.md, Docs written ahead) line by line against the committed code. Fix each line
   that does not match: a check's name or threshold, a command's flags, a file path, the deny text, the rule id.
   Run `wigley:writing-for-agents` on each edit.
2. In `wigley:unity-playtest` § UI visual check, the rule id line must match task 07's committed id and version.
3. Add these `## Unreleased` entries to wigley-ai-gui `CHANGELOG.md`, one line each, in the file's voice (what
   changes for the user):
   - `### Added`: the look checks on `ask_round`; the PreCompact steering hook; `look-critic/record.py`; the manager's
     look critic and plan review in `auri:managing-workers`.
   - `### Changed`: a look sign-off shows its reference beside each render and carries a send-back choice
     (`auri:forms`); app element captures are cropped at the live window size (`auri:visuals`).
   - `### Fixed`: the worker note and `auri:managing-workers` no longer say a manager can send a form back.
4. Commit the fixes in each repo, by pathspec.

Done when: every doc in step 1 is read, every stale line is fixed, the `CHANGELOG.md` entries are in, and in ai the
four checks of `wigley-ai-marketplace/AGENTS.md` § Done pass.
Commit: one commit per repo.

## Proof

