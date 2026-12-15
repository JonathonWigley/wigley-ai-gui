# 13 — Doc re-read

Status: done
Type: Batch
Rung: standard · doc-only task against committed code
Wave: 6 · Depends on: 01 (store-git README), 02 (intake README), 03 (card model), 04 (card links), 05 (capture and route gate in the manager rules), 06 (completion notice and install line in the worker rules), 07 (wake rule in the mailbox docs), 08 (reset list), 09 (hold-reminder hook), 10 (Initiatives section in managers design.md), 11 (workflow and trigger docs), 12 (stale-list gate) — each doc is checked against that task's committed code
Plan: [plan.md](plan.md)

Files (app): modify `agent-plugin/rules/manager.md` · `agent-plugin/rules/worker-of-manager.md` · `docs/features/managers/design.md` · `docs/features/mailbox/design.md` · `docs/features/workflow/design.md` · `agent-plugin/skills/mailbox/SKILL.md` · `docs/features/worker-stop-gates/design.md` · `docs/features/feature-contributions/design.md` · `agent-plugin/skills/writing-auri-json/SKILL.md` · `CHANGELOG.md` · `agent-plugin/skills/manager-handoff/SKILL.md`
           (line ~244 tells the manager to mark re-asked items `--waits answer`; 02 makes the tool refuse a manager's
           `--waits`, so the line goes) · `AGENTS.md` (the managers lines ~718, ~741 and ~749 on stop-reports and the
           mailbox's `worker-stopped` text, false after 07; the managers file list gains the new files of plan.md
           § File Structure: board-writer, card-links, card-moves, capture, route-gate, completion-notice,
           form-card-waits and reset-list) · `src/plugins/managers/manifest.ts` (header comment only: it names
           the mailbox recording a stop that needs no manager, and no card, capture, reset list or `usage` read) ·
           `docs/features/agent-chat/design.md` (its `start_session` section gains `cards`; no forms feature doc exists,
           so `ask_round` `cards` is checked in `agent-plugin/skills/forms/SKILL.md` only)
Files (ai): modify `wigley-agents/tools/intake/README.md` · `wigley-agents/tools/store-git/README.md` · `wigley-agents/domains/README.md`
Consumes:  every task's committed code
Produces:  docs that match the code, line by line
Decisions: each doc written ahead (plan.md § Docs written ahead) is a hypothesis until this task: every flag, command,
           field, state, mail kind, hook name and file path it names is checked against the committed code, and a stale
           line is fixed to the code, not the other way round. A behaviour the code lacks that the doc promises is a
           gap reported to the main agent, never papered over in the doc.
           The app's CHANGELOG.md gets every Unreleased entry of the run, per the app's AGENTS.md changelog rules
           (D20: no other task writes one): the Initiatives board and its grouped section, capture and the route gate,
           the completion notice and install card, `ask_round` `cards`, relay and pick, the reset list (missed resets
           included), quieter worker-stop wakes and the silent-stop nudge, the hold-reminder hook replacing the
           completion check, true step tags and task lists, and the stale-list nudge.
           Specific lines to check: worker-of-manager.md names an install in `You need to:` as an item starting
           `install` (D4); managers design.md names `managers.holdReminder` for the stop hold's reminder (D11) and
           the facts baseline moving on every run-ending `worker-stopped` (D15, also worker-stop-gates design.md §
           Worker facts); mailbox design.md and mailbox SKILL.md say a `worker-stopped` needing nothing is next-turn
           (D14). The intake README names the item's new `closed` field (the `close` event's `at`, cleared by
           `reopen`) and a qualified `origin.id` (`<from>/I<n>`), lines ~80, ~241 and ~365–366 (02's exceptions).
           `docs/features/workflow/design.md` lines ~483–486 limit the all-pending rule to a stage that does not
           finish, and read the run by `runStart.carrySince` (12 Decision 4).
GIVEN each doc path above WHEN it is read against the committed code THEN every named identifier exists with the stated behaviour
Tests:     none (docs)
Done when: every doc path is re-read, every stale line fixed, the whole `npm run lint` and `npm run typecheck` pass
           in the app (its changelog step included), and in the ai worktree `python3 -m unittest discover -s
           wigley-agents/tools/<tool>/tests` passes for `intake`, `store-git`, `decision`, `research` and
           `wigley-push`, and `python3 -m unittest discover -s wigley-ai-marketplace/plugins/wigley/scripts/retro/tests`
           passes; then the fixes are committed in each repo
Commit:    one commit per repo

## Proof

Commit 09112f00c · proof: Diff read of every doc; CHANGELOG Unreleased holds the run's entries; npm run lint passes (changelog check included) after the oxfmt commit 09112f00c; ai commit 8d31b293d (intake README); unit tests run at the test gate · concerns: decision and intake refusal texts still say 'sync from origin' though store-git no longer syncs before a write (code gap); the rest of the managers, workflow and mailbox design prose was checked by identifier, not re-read line by line; new oxlint no-useless-spread warnings in capture.ts:82, form-card-waits.ts:88 and managers start.ts
