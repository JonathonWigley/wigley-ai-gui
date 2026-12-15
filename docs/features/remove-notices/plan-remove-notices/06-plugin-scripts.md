# 06 — Agent-plugin scripts stop reading notices

Status: not started
Type: Batch
Rung: standard · removes one list key from three stdlib Python scripts and their unittest fixtures, each following the shape of its neighbouring keys (`findings`, `memory_reviews`)
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `agent-plugin/scripts/relay/relay.py`
- test `agent-plugin/scripts/relay/tests/test_relay.py`
- modify `agent-plugin/scripts/look-checks/looks.py`
- test `agent-plugin/scripts/look-checks/tests/test_looks.py`
- test `agent-plugin/scripts/look-critic/tests/test_record.py`

Trees:     wigley-ai-gui@main
Consumes:  nothing (the forms result shape with no `notices` is plan.md § File Structure's shared name; 02 makes the
           app match it, and the relay's stand-in payload matches it here)
Produces:  `ITEM_FIELDS` in `agent-plugin/scripts/look-checks/looks.py` holds `questions`, `findings`, `memory_reviews` only ·
           the needs-manual-open round payload in `agent-plugin/scripts/relay/relay.py` holds `answers`, `memory_reviews`,
           `findings` and no `notices`

Decisions:
- relay.py:
  - `BUILT_IN_TOOLS` `ask_round` description: `"Open a form of questions, findings, memory reviews and notices in the wigley-ai-gui app. "`
    becomes `"Open a form of questions, findings and memory reviews in the wigley-ai-gui app. "`; the rest of the
    description is unchanged.
  - The round's not-started payload (the `return {**payload, "answers": [], "memory_reviews": [], "findings": [], "notices": []}`
    line, about line 187) drops `"notices": []`.
  - The relay's own drop/open notices (`relay.py` docstring about line 424, `TOOLS_CHANGED`) are another mechanism and
    stay (plan.md § Out of scope).
- looks.py: the `("notices", ("context",))` row of `ITEM_FIELDS` goes, and `_failures`' docstring ends "questions
  first, then findings, then memory reviews; images in field order." An `ask_round` input that still holds `notices`
  is no longer scanned (the schema refuses it after 02).
- look-critic: `record.py` reads no notice field (claim: `grep -n notice agent-plugin/scripts/look-critic/record.py`
  prints nothing); only the test fixture's saved body drops `"notice_comments": []`, matching saved round files after
  02 (plan.md § File Structure, Saved round files).
- The READMEs beside these scripts (`relay/README.md`, `look-checks/README.md`) are docs and not this task's.

GIVEN the app cannot be started WHEN `ask_round` goes through the relay THEN the result holds `answers`,
`memory_reviews` and `findings` lists and no `notices` key.
GIVEN an `ask_round` input whose findings carry a missing image WHEN the look-checks hook runs THEN it denies with the
image's line, as it did when that image sat in a notice.
GIVEN an `ask_round` input with questions, findings and memory reviews each holding a missing image WHEN the hook
denies THEN its lines list the three images in that order.

Tests:
- `test_relay.py`: `ROUND_NOT_STARTED` (about line 54) drops `"notices": []`. Every test that compares against it keeps
  passing. The tool-list notice tests (`test_a_failed_write_and_the_read_ending_on_one_drop_send_one_notice`,
  `test_a_restart_under_a_waiting_call_sends_one_notice_for_the_drop_and_one_for_the_open`,
  `test_a_failed_call_write_and_the_read_ending_on_one_drop_send_one_notice`, the `self.notices` queue) are the
  relay's own notices and stay.
- `test_looks.py`:
  - the `form` helper (about line 106) loses its `notices` parameter and the `("notices", notices)` pair.
  - `ImageCheckTests.test_image_checks`: each row's image moves from a notice's `context` to a finding's `finding`:
    `self.form(findings=[{"title": "n", "finding": context}])`. Every row's expected check is unchanged.
  - `test_deny_reason_shape`: the notice item and its `notice.png` go; `missing` holds the question, finding and
    memory-review paths, and the asserted first fields are those three paths in that order. The stale rows below
    index `missing[0]` only and stay.
- `test_record.py`: `saved_round`'s body drops `"notice_comments": []`.
- No test is added or deleted.

Done when (each from the folder named, stdlib `unittest`, as the relay README's `python3 -m unittest discover` line
gives):
- `agent-plugin/scripts/relay`: `python3 -m unittest discover` passes.
- `agent-plugin/scripts/look-checks`: `python3 -m unittest discover` passes.
- `agent-plugin/scripts/look-critic`: `python3 -m unittest discover` passes.
- `grep -rn -i notice agent-plugin/scripts --include='*.py'` prints only the relay's tool-list notices
  (`relay/relay.py` drop/open docstring, `relay/tests/test_relay.py` lines naming the tool-list notice and the
  `self.notices` queue) and `agent-guard/hook.py` (a background task's completion notice).
- Live checks: none of its own; 11 (Final verification) covers the run.

Commit:    one commit for the group

## Premises

## Proof
