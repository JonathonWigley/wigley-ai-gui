# 05 — Doc re-read

Status: not started
Type: Task
Rung: standard · doc-only, against settled code
Wave: 3 · Depends on: 01 (reads its committed code), 03 (reads its committed code), 04 (reads its committed code)
Plan: [plan.md](plan.md)

Files:     modify `docs/features/managers/design.md` · modify `docs/features/managers/mock.md` · modify
           `docs/features/workflow/design.md` · modify `docs/features/feature-contributions/design.md` · modify
           `agent-plugin/skills/managing-workers/SKILL.md` · modify `README.md` (only if a line is stale)
Files (ai): modify `wigley-agents/tools/intake/README.md`
Decisions:
- Check each doc written ahead (plan.md § Docs written ahead) line by line against the committed code: every flag,
  refusal wording, column, field name, summary text and group title. Fix every stale line in place.
- Grep both repos' docs for leftovers of the old surface: `N open`, `<n> open` (as the initiatives or card count),
  `base.open`, `not started`, `No initiatives`, `small-caps`, and fix each that describes this feature.
- `mock.md` § Initiatives section: drop "pending the user's pick" once Q1's pick is the one built.
- Commit the app docs in the app worktree and the intake README in the `ai` worktree, each by pathspec.
Done when: no stale line remains; both commits made.
Commit:    one commit per repo.

## Proof
