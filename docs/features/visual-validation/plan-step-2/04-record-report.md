# 04 — record.py reads the look field

Status: not started
Type: Task
Rung: standard · follows record.py's own `classify_answer` and `test_record.py` table; adds no seam another task consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `agent-plugin/scripts/look-critic/record.py` · test `agent-plugin/scripts/look-critic/tests/test_record.py`
Consumes:  none (the store line shape pinned in plan.md § Pinned values; task 03 writes it)
Produces:  `record.py` with one subcommand, `report`; `classify_answer(rounds, round_id, look) -> str` returning
           `open`, `reviewer`, `approved` or `changes asked`
Decisions:
- The `verdict` subcommand, `record_verdict` and their test go: the app is the store's one writer (plan.md Decisions).
  `build_parser` keeps `report` as a required subcommand, so `record.py report` still runs as today.
- `classify_answer` reads the item's `look.sign_off` from the saved round's `args.questions[n]`: the user's `choice`
  equal to it → `approved`; any other choice, or no choice with notes → `changes asked`. A question with no `look`
  field reads `open` (it is not a look sign-off). `SIGN_OFF_PREFIXES`, `SEND_BACK_PREFIXES` and the `rejected` class go.
- A round whose saved `outcome` is `rework` reads `rework` (a new class: the manager sent it back; the user never saw
  it), so the report shows each send-back round. It counts in neither agreed nor answered.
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
Tests:     `test_report_classifies_answers` — its table rows rewritten to look-field rounds: sign-off choice →
           approved, other choice → changes asked, notes only → changes asked, reviewer → reviewer, rework outcome →
           rework, no look field → open; `test_report_agreement_total` — the new last line verbatim;
           `test_verdict_counts_attempts` and `test_verdict_rejects_other_values` removed; the other report tests kept.
Done when: `python3 -m unittest discover -s /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-visual-validation-2/agent-plugin/scripts/look-critic -t /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-visual-validation-2/agent-plugin/scripts/look-critic` passes (or the way step 1's tests ran: check `git log -1 --format=%B 7736ebf42`).
Commit:    one commit for the group

## Proof
