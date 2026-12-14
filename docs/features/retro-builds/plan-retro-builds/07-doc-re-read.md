# 07 — Changelog, README and doc re-read

Status: not started
Type: Batch
Rung: standard · doc-only, written against committed code
Wave: 7 · Depends on: 06 (it re-reads 06's committed ai-repo docs)
Plan: [plan.md](plan.md)

Files:     modify `CHANGELOG.md`
Bookkeeping: remove the five retro-build items from `docs/features/followups.md` (Per-item research entries on
           pass_round and answer_round; ask_round sends back a determined fix asked as a finding; agent-guard refuses a
           manager's repo work; ask_round sends back an approval question with no approves tag; Stop hook sends back a
           classifier-denied turn that ends with no form)
Consumes:  every committed change of 01–06
Produces:  none
Decisions:
- `CHANGELOG.md` gets one line per user-visible change under `## Unreleased`, in the sections the repo's
  `AGENTS.md` § README, changelog and boundary names, and passes `npm run lint:changelog`. There are five lines:
  - `### Added`: `ask_round` sends back an approval question with no `approves` choice.
  - `### Added`: a Stop check sends back a turn the auto-mode classifier denied that ends with no form open.
  - `### Changed`: the agent guard refuses a manager's git runs that write history or switch a branch, `wigley-push`,
    `transport`, and edits inside a repo outside its domain folders.
  - `### Added`: `ask_round` sends back a determined-fix finding unless it carries `kept_in_form`.
  - `### Changed`: `pass_round`, `answer_round` and `send_back_round` take a research entry per item, in place of the
    `Research check:` line.
  No version bump: `wigley-push` makes it at landing.
- `README.md` was updated by task 02; re-read its hook lines here.
- Re-read line by line against the committed code:
  - every doc the plan touched: `agent-plugin/scripts/relay/README.md`, `agent-plugin/skills/forms/SKILL.md`,
    `agent-plugin/rules/manager.md` and `docs/features/managers/design.md`
  - the workflow plugin's design doc, if task 02 changed one
  - the ai repo's `wigley-agents/ClaudeCode.md`, `triage.md` and the retro audit's docstring, as task 06 landed them
  Fix each stale line and commit the fixes (in the ai repo through task 06's route).
- Check that the deleted prose is gone and that nothing in either repo still points at it:
  `grep -rn "Research check:" agent-plugin src docs` finds no live rule, and `grep -n "write its check line"
  agent-plugin/rules/manager.md` finds nothing.
Done when: `npm run lint` passes; each re-read doc matches the code; the follow-ups items are removed.
Commit:    one commit for the group (app repo); any ai-repo fix rides task 06's worktree and push.

## Proof
