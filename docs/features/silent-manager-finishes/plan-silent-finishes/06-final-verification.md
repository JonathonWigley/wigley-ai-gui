# 06 — Final verification

Status: not started
Type: Task
Wave: 4 · Depends on: 05
Plan: [plan.md](plan.md)

Files:     none
Trees:     wigley-ai-gui@silent-finishes
Consumes:  the branch with 01–05 committed
Produces:  the run's proof

Steps, run by `wigley:make` in its live session:

1. `npm run typecheck` and `npm run lint` pass in the worktree.
2. The picked tests from each group's test gate, plus the README coverage test and `npm run selftest -- --plugin managers`, pass.
3. A drive run (`.agents/skills/drive/SKILL.md`) with a manager and a linked worker:
   - **The completion check sends a turn back once.** The worker sends a done, pushed result. The manager's turn takes it in and ends without `tell_user`. The Stop hook sends it back once with the reminder, and the next stop passes.
   - **A told turn passes.** The same, where the manager calls `tell_user`: no send-back.
   - **No chat line.** The manager's chat shows no "Finished" line, and the card closes.
   - **Owing more than an install keeps the card open.** A `partial` result, and a result whose `You need to:` names a push, leave the card open.
   - **A manager cannot start a worker without cards.** `start_session` from the manager with no `cards` is refused with the error naming them.
   - **A hand link counts.** A worker linked by hand with `intake link --row` gets its card closed by its result.
4. A worker whose worktree was removed after its commits were pushed: its result closes its cards. Use a scratch repo with a local bare remote under `/private/tmp/claude-502/`.

Done when: every step passes, or each failure is fixed and its step re-run.

## Premises

## Proof
