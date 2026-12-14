# 07 — Changelog, README and doc re-read

Status: done
Type: Batch
Rung: standard · doc-only, written against committed code
Wave: 7 · Depends on: 06 (it re-reads 06's committed ai-repo docs)
Plan: [plan.md](plan.md)

Files:     check `CHANGELOG.md` · modify on a stale line only: `agent-plugin/scripts/relay/README.md`,
           `agent-plugin/skills/forms/SKILL.md`, `agent-plugin/rules/manager.md`, `docs/features/managers/design.md`,
           `docs/features/workflow/design.md`, `AGENTS.md`, `README.md`
Files (ai): modify on a stale line only, in 06's unpushed worktree: `wigley-agents/ClaudeCode.md`,
           `wigley-ai-marketplace/plugins/wigley/skills/review/triage.md`, the docstring of
           `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/research.py`
Bookkeeping: remove the five retro-build items from `docs/features/followups.md` (Per-item research entries on
           pass_round and answer_round; ask_round sends back a determined fix asked as a finding; agent-guard refuses a
           manager's repo work; ask_round sends back an approval question with no approves tag; Stop hook sends back a
           classifier-denied turn that ends with no form)
Consumes:  every committed change of 01–06
Produces:  none
Decisions:
- `CHANGELOG.md` holds one line per user-visible change under `## Unreleased`, in the sections the repo's
  `AGENTS.md` § README, changelog and boundary names. Each line is written by its own task (01–05) in that task's
  commit; this task checks all five are there as pinned and fixes any that drifted. The five lines, the one truth of
  their text:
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
    `agent-plugin/rules/manager.md` and `docs/features/managers/design.md` (its review-call lines near L384 and
    L401 at plan time, "per item a changed recommendation or rationale, or a settle" and "an optional note per
    item", which 05 makes untrue)
  - the app `AGENTS.md` `review-tools.ts` paragraph and the `README.md` tool table rows for the three review tools
  - the workflow plugin's design doc, if task 02 changed one
  - the ai repo's `wigley-agents/ClaudeCode.md`, `triage.md` and the retro audit's docstring, as task 06 landed them
  Fix each stale line and commit the fixes. An ai-repo fix is a new commit in 06's still-unpushed worktree
  (`/Users/jonathonwigley/Documents/.worktrees/ai-retro-builds-06`); 06's PATCH bump covers it, since the series is
  pushed once, in 08.
- Check that the deleted prose is gone and that nothing in either repo still points at it. After the follow-ups
  bookkeeping edit, `grep -rn "Research check:" agent-plugin src docs --exclude-dir=plan-retro-builds` prints
  nothing, and `grep -n "write its check line" agent-plugin/rules/manager.md` prints nothing.
Done when: `npm run lint` passes; each re-read doc matches the code; the follow-ups items are removed.
Commit:    one commit for the group (app repo); any ai-repo fix is its own commit in 06's unpushed ai worktree.

## Proof

Commit 62f90cea3 · proof: diff read: five pinned CHANGELOG lines, managers design research bullets; bookkeeping removed five follow-ups; lint passes · concerns: review.ts hand-off Next line names research only on the pass_round branch (outside files)
