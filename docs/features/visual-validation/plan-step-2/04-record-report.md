# 04 — record.py reads the look field

Status: done
Type: Task
Rung: standard · follows record.py's own `classify_answer` and `test_record.py` table; adds no seam another task consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `agent-plugin/scripts/look-critic/record.py` · test `agent-plugin/scripts/look-critic/tests/test_record.py`
Consumes:  none (the store line shape pinned in plan.md § Pinned values; task 03 writes it)
Produces:  `record.py` with one subcommand, `report`; `classify_answer(rounds, round_id, look) -> str` returning
           `open`, `rework`, `reviewer`, `approved` or `changes asked`
Decisions:
- The `verdict` subcommand, `record_verdict` and their test go: the app is the store's one writer (plan.md Decisions).
  `build_parser` keeps `report` as a required subcommand, so `record.py report` still runs as today.
- `classify_answer` runs its checks in this order; the first that matches gives the class:
  1. the round file is missing or is not JSON → `open`
  2. `outcome == "rework"` → `rework` (a new class: the manager sent the round back, and the user never saw it). This
     check comes before the submitted check, because a rework file has `answered_by: "reviewer"` and no answers.
  3. `outcome != "submitted"` or no `body` → `open`
  4. no question has the title `look`, no answer entry has that position, or the entry is `not_applicable` → `open`
  5. `answered_by == "reviewer"` or `auto_answered` → `reviewer` (as today: a reviewer answer says nothing of the user)
  6. the question has no `look` field (it is not a look sign-off) → `open`
  7. the entry's `choice` equals `look.sign_off` → `approved`
  8. any other `choice` of 1 or more → `changes asked`
  9. no choice (`choice` 0 or absent) and non-empty `notes` → `changes asked`
  10. otherwise (no choice and empty notes) → `open`, because the user picked nothing
  `SIGN_OFF_PREFIXES`, `SEND_BACK_PREFIXES` and the `rejected` class go.
- A `rework` line counts in neither agreed nor answered; the report shows each send-back round.
- `print_report` reads only `last_per_round_and_look` as today; a store line with no `action` reads as `pass`
  (plan.md Pinned values) — the report itself does not need `action`, so it only must not fail on lines with or
  without it.
- The last line becomes `agreed <n> of <m> answered · open <o> · reviewer <r> · rework <w> · skipped lines <s>`;
  agreement: critic `pass` and user `approved`, or critic `fail` and user `changes asked`.
- The module docstring says what the script is now: a report of the app-recorded verdicts against the user's answers.
GIVEN a saved round whose question has `look: {sign_off: 1}` and the user picked choice 1 WHEN `report` runs THEN that
line reads `user approved`
GIVEN the user picked choice 2 of that question WHEN `report` runs THEN it reads `user changes asked`
GIVEN a saved round with `outcome: "rework"` WHEN `report` runs THEN it reads `user rework` and the totals count it under `rework`
Tests:     The tests write store lines straight into the store file with a helper (`write_line`), since the `verdict`
           subcommand goes. `test_report_classifies_answers` — its table rows rewritten to look-field rounds,
           `sign_off: 1` unless named: choice 1 → approved; choice 2 → changes asked; no choice with notes → changes
           asked; choice 0 with empty notes → open; reviewer (`auto_answered`) → reviewer; no `look` field with a
           reviewer answer → reviewer; no `look` field with a user answer → open; outcome `rework` with
           `answered_by: "reviewer"` and no body → rework; `sign_off: 2` with choice 2 → approved; `sign_off: 2` with
           choice 1 → changes asked.
           `test_report_agreement_total` — rows (round id, user answer, critic verdict), every round `sign_off: 1`:
           `approved-pass` (choice 1, pass), `approved-fail` (choice 1, fail), `changes-fail` (choice 2, fail),
           `changes-pass` (choice 2, pass), `notes-fail` (no choice, notes, fail), `notes-pass` (no choice, notes,
           pass); `reviewer` (`auto_answered`, choice 1, pass); `open` (no round file, fail); `rework-fail` (outcome
           `rework`, `answered_by: "reviewer"`, fail). The last line is exactly
           `agreed 3 of 6 answered · open 1 · reviewer 1 · rework 1 · skipped lines 0`.
           `test_verdict_counts_attempts` and `test_verdict_rejects_other_values` removed; the other report tests
           kept, their expected last lines gaining `· rework 0`.
Done when: `python3 -m unittest discover -s /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-visual-validation-2/agent-plugin/scripts/look-critic -t /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-visual-validation-2/agent-plugin/scripts/look-critic` passes.
Commit:    one commit for the group

## Proof

Commit 8f65e163b · proof: diff read: every Produces present; wave 1 typecheck passed; tests at the gate · concerns: none
