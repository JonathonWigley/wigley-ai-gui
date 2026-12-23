# 21 — Doc re-read

Status: done
Type: Task
Rung: standard · doc-only, written against settled code
Wave: 8 · Depends on: 18 (reads its finished code), 19 (reads its finished code), 20 (reads its finished code)
Plan: [plan.md](plan.md)

Files:
- modify `docs/features/own-restart/design.md`
- modify `AGENTS.md`
- modify `agent-plugin/scripts/relay/README.md`
- modify `docs/features/agent-chat/claude-stream.md`
- modify `docs/features/agent-chat/design.md`
- modify `docs/features/auto-compact/design.md`
- modify `docs/features/agent-tower/design.md`
- modify `docs/features/usage/design.md`
- modify `docs/features/forms-probes/design.md`
- modify `README.md`
- modify `DESIGN.md`

Consumes:  the committed code of tasks 01–20
Produces:  nothing code reads

Decisions:
- The first four docs were written ahead (plan.md § Docs written ahead). Check each line this feature added against the
  committed code: every name, path, setting, field, outcome, time limit and behaviour. Fix a stale line in place, to
  `wigley:writing-for-agents`. The design's Quit and recovery table is checked row by row against 16's tests.
- `agent-chat/design.md` and `auto-compact/design.md` got no text ahead. Each gets what became untrue in it, and one
  pointer to `docs/features/own-restart/design.md` where it describes what the feature changes: the send gate, the
  restart and the restore in the first, the usage fold's new home (`src/shared/latest-usage.ts`) and the order of the
  gates in the second.
- `AGENTS.md` § Architecture names each new file of plan.md's File Structure in its plugin's entry, and § Running
  and testing's list of self-test scripts names 19's.
- `DESIGN.md` gets the restart line, `Restarting…` and `sends after restart`, beside the compaction line and the dock.
- `agent-tower/design.md` and `usage/design.md` were edited by 05, `forms-probes/design.md` by 07, and `README.md` by
  05, 14 and 17: check their lines against the code; `scripts/readme-coverage.test.mts` is the
  repo's own check.
- The mark `planned in \`own-restart\`, not built yet` goes from every line. Measured at plan time, re-verify:
  three places in `AGENTS.md`, one in the relay README, and the head of `design.md`. Both commands print
  nothing when done; the second finds a mark wrapped over two lines:
  - `grep -rniE "planned in .own-restart|not built yet" AGENTS.md README.md docs/features/own-restart/design.md docs/features/agent-chat docs/features/auto-compact agent-plugin | grep -i "own-restart"`
  - `grep -rniE -A1 "planned in *$" AGENTS.md README.md docs/features agent-plugin --exclude-dir=plan-app-side | grep -i "own-restart"`
- No doc outside `docs/features/**`, `AGENTS.md` and `DESIGN.md` may name a path in the user's folders or a skill of
  the user's.

GIVEN the code of tasks 01–20 committed WHEN each listed doc is read against it THEN no line states a name, path or
behaviour the code does not have, and no line carries the planned mark.

Tests:     none new
Done when: both commands print nothing; `npm run lint` and `npm test -- scripts/readme-coverage.test.mts` exit 0
Commit:    one commit, by pathspec

## Proof

Commit 5edb0bb4b 2c6315515 · proof: both greps print nothing; lint passes; readme-coverage passes 292; both diffs read · concerns: claude-stream.md needed no edit; mailbox, workflow, scoped-agents and managers design docs changed though the task did not list them; that /clear in a gate wait drops the wait was read from code, not run
