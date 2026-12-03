# 05 — Doc re-read

Status: done
Type: Task
Rung: standard · doc-only, against settled code
Wave: 5 · Depends on: 01 (reads its committed code), 03 (reads its committed code), 04 (reads its committed code), 07 (reads its committed code), 08 (reads its committed code)
Plan: [plan.md](plan.md)

Files:     modify `docs/features/managers/design.md` · modify `docs/features/managers/mock.md` · modify
           `docs/features/workflow/design.md` · modify `docs/features/feature-contributions/design.md` · modify
           `agent-plugin/skills/managing-workers/SKILL.md` · modify `docs/features/chat-bar/design.md` · modify
           `docs/features/agent-chat/design.md` · modify `docs/features/usage/design.md` · modify `AGENTS.md` · modify
           `docs/features/session-groups/design.md` · modify `README.md` (only if a line is stale)
Files (ai): modify `wigley-agents/tools/intake/README.md`
Files (either repo): modify any other doc the leftovers grep names that describes this feature (added to the commit's
           pathspec by name)
Decisions:
- Check each doc written ahead (plan.md § Docs written ahead) line by line against the committed code: every flag,
  refusal wording, column, field name, summary text and group title. Fix every stale line in place.
- Grep both repos' docs for leftovers of the old surface: `N open`, `<n> open` (as the initiatives or card count),
  `base.open`, `stage, open`, `hidesNotices`, `addNoticeHiding`, `hides notices`, `briefBuild`, `context meter`, `usage context line`,
  `compacting line`, `not started`, `No initiatives`, `small-caps`, and fix each that describes this feature.
  The grep leaves out `plan-initiatives-needs-you/`, and for `not started` also every `Status:` line.
- `mock.md` § Initiatives section: its values match the built CSS.
- Commit the app docs in the app worktree and the intake README in the `ai` worktree, each by pathspec. Then run
  `wigley-push /Users/jonathonwigley/Documents/.worktrees/ai-initiatives-needs-you` (standing approval,
  `WigleyRepos.md` § Commit and push): it lands task 01 and this commit together.
Done when: no stale line remains; both commits made; the `ai` branch is pushed to `main`.
Commit:    one commit per repo.

## Proof

Commit 3252bc59c · proof: 19 stale doc lines fixed; leftovers grep (incl. Done fold) clean; ai intake README matched the tool, no ai commit needed; wigley-push landed ai main 91c90c33b (task 01 rebased) · concerns: none
