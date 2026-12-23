# 03 — Doc re-read

Status: done
Type: Task
Rung: standard · default
Wave: 3 · Depends on: 01 (it reads the finished command), 02 (it reads the finished board text)
Plan: [plan.md](plan.md)

Files (ai): modify `wigley-agents/tools/store-git/README.md` · modify `wigley-agents/tools/decision/README.md`
Files (wigley-ai-gui): modify `docs/features/board/design.md` · modify `README.md` · modify `AGENTS.md` · modify `agent-plugin/rules/manager.md` · modify `agent-plugin/skills/mailbox/SKILL.md`

Check each line that the docs-ahead commits added against the committed code. Fix every stale line. `wigley-push` makes
the app's version bump when it lands the branch, so this task makes none.

Done when: every added line matches the code, and `npm run lint` passes in the app worktree.
Commit:    one commit per repo, only when a line changed

## Proof

Commit 083dae51d (app), 36cf6c50f (ai) · proof: diff read; every added line checked against the code · concerns: none
