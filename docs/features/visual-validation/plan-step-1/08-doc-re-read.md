# 08 — Doc re-read and changelog

Status: done
Type: Task
Rung: standard · doc-only
Wave: 3 · Depends on: 01 (re-reads the look checks), 02 (re-reads the PreCompact hook), 03 (re-reads record.py), 04 (re-reads the worker note), 05 (re-reads capture.py crop), 06, 07 (re-reads the rule id)
Plan: [plan.md](plan.md)

Files (wigley-ai-gui):  modify `agent-plugin/skills/managing-workers/SKILL.md` · modify `agent-plugin/skills/managing-workers/look-critic.md` · modify `agent-plugin/skills/forms/SKILL.md` · modify `agent-plugin/skills/visuals/SKILL.md` · modify `README.md` · modify `CHANGELOG.md` · modify `docs/features/visual-validation/step-2.md` · modify `docs/features/followups.md`
Files (ai):  modify `wigley-ai-marketplace/plugins/wigley/skills/unity-playtest/SKILL.md` · modify `wigley-ai-marketplace/plugins/wigley/skills/unity-playtest/capture.md` · modify `wigley-ai-marketplace/plugins/wigley/skills/make/SKILL.md` · modify `wigley-ai-marketplace/plugins/wigley/skills/feature/SKILL.md`
Consumes:  the committed code of 01–07
Produces:  nothing

## What it does

1. Read each doc written ahead (plan.md, Docs written ahead) line by line against the committed code. Fix each line
   that does not match: a check's name or threshold, a command's flags, a file path, the deny text, the rule id.
   Run `wigley:writing-for-agents` on each edit.
2. In `wigley:unity-playtest` § UI visual check, the rule id line names the rule id and the package version that
   brought it. Read both from the committed code in the clone task 07 used: the id from `UiLintRuleIds.cs`, the version
   from `PKG/package.json`. Write them into the line (`and from <version> \`<id>\``). The user's answer to question
   5043 can change both after plan time.
3. Add these `## Unreleased` entries to wigley-ai-gui `CHANGELOG.md`, one line each, in the file's voice (what
   changes for the user):
   - `### Added`: the look checks on `ask_round`; the PreCompact steering hook; `look-critic/record.py`; the manager's
     look critic and plan review in `auri:managing-workers`.
   - `### Changed`: a look sign-off shows its reference beside each render and carries a send-back choice
     (`auri:forms`); app element captures are cropped at the live window size (`auri:visuals`).
   - `### Fixed`: the worker note and `auri:managing-workers` no longer say a manager can send a form back.
4. Commit the fixes in each repo, by pathspec.

Done when: every doc in step 1 is read, every stale line is fixed, the `CHANGELOG.md` entries are in, in ai the
four checks of `wigley-ai-marketplace/AGENTS.md` § Done pass, and in wigley-ai-gui `npm run lint` and
`npm test -- scripts/readme-coverage.test.mts` pass (`npm run lint` holds the boundary and changelog lints, which bind
every edited file under `agent-plugin/`).
Commit: one commit per repo.

## Proof

Commit gui b9fa297bd, ai 602895a86 · proof: diff read: look-critic Recording matches record.py, send-back and recall-off lines fixed, CHANGELOG Unreleased entries in; gui npm run lint and readme-coverage pass; ai check_manifests and plugin validate pass · concerns: ai check_pointers fails on ~/wigley-agents/learning/candidates/stream-g-deciding-import.md:11, outside this branch; look-critic counts a manager's return_round as rejected (matches record.py)
