# 05 — Doc re-read

Status: done
Type: Task
Rung: standard · a doc-only task that edits existing docs against settled code
Wave: 4 · Depends on: 01, 02, 03 (its CHANGELOG and design lines are this task's), 04 (its CHANGELOG and design lines are this task's)
Plan: [plan.md](plan.md)

Files:     modify `CHANGELOG.md` · modify `agent-plugin/rules/manager.md` · modify `docs/features/managers/design.md` · modify `docs/features/worker-stop-gates/design.md` · modify `AGENTS.md` · modify `README.md` (only when its hook or tool coverage names the changed hooks or tools)
Consumes:  the code of 01–04 as committed
Produces:  nothing another task consumes
Decisions:
- `CHANGELOG.md` `## Unreleased`: tasks 01 and 02 already wrote their lines (the send-back, the gone "Finished" line and the close rule). Add the two lines 03 and 04 left to this task, each opening with what the user gets, and check all four read as one set:
  - a removed worktree no longer blocks a close
  - a manager cannot start a worker without its cards, and hand links count
- `docs/features/managers/design.md` and `AGENTS.md` also take 03's and 04's lines, which those tasks left here: the removed-worktree read in session facts (`check-runs.ts` `SessionRoot`) wherever pushed state is described, and the cards refusal and ledger link read-back. In `AGENTS.md`: the `checks/` folder-map line describing `check-runs.ts` and `session-facts.ts` (03), and the lines on `addLaunchCheck` refusing a domain-pending manager's launch, `domain-status.ts` `LAUNCH_REFUSAL`, and card wants (04) (`grep -n "addLaunchCheck\|LAUNCH_REFUSAL\|card wants\|session-facts"`).
- `docs/features/worker-stop-gates/design.md`: the line saying a root that fails to read ("a root deleted") shows as `Facts unknown` gains that a removed linked worktree with a record reads from its main clone instead (`grep -n "Facts unknown"`).
- `agent-plugin/rules/manager.md`: drop every "(planned in `silent-finishes`, not built yet)" mark (`grep -n silent-finishes`), and check each marked line against the built behaviour. Leave the wording as committed in `f89bb229b`: the Managers manager owns it (managers/D54). A line the code contradicts is reported to the main agent, not rewritten.
- `docs/features/managers/design.md`: rewrite each passage on the completion notice and completion line (`grep -n -i "completion"`) to the result-cards closer and the completion check. Add the `start_session` cards refusal and the ledger link read-back where card links are described. Every changed claim names the module that now owns it.
- Grep the repo's docs for every stale name: `completion-notice`, `completionNotice`, `completion line`, `isMailOnlyTurn`, `src/plugins/mailbox/main/final-result`. Fix each doc hit. A code hit is a defect in 01–04: report it.
GIVEN the docs after this task WHEN grepped for `silent-finishes` and the stale names above THEN no doc hit remains outside CHANGELOG history and this plan folder
Tests:     none: docs only. The README coverage test runs in 06.
Done when: the greps above come back clean, and the CHANGELOG entries are in
Commit:    one commit for the group

## Premises

## Proof

Commit 232d8094e · proof: diff read: stale-name greps clean outside history and the plan; CHANGELOG Unreleased holds the four lines · concerns: the edited lines in agent-plugin/rules/manager.md (~119, ~708) and the managers manifest.ts comment are no longer wrapped at the files' width; followups.md item kept and reworded to the install card
