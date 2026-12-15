# 06 — Agent-plugin scripts stop reading notices

Status: done
Type: Batch
Rung: standard · removes one list key from three stdlib Python scripts and their unittest fixtures, each following the shape of its neighbouring keys (`findings`, `memory_reviews` in `ITEM_FIELDS`, `agent-plugin/scripts/look-checks/looks.py`)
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

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `agent-plugin/scripts/relay/relay.py`, `relay/tests/test_relay.py`, `look-checks/looks.py`, `look-checks/tests/test_looks.py`, `look-critic/tests/test_record.py` exist | wigley-ai-gui@main | tree | holds | `git ls-tree` at 343c78b89 lists all five |
| `BUILT_IN_TOOLS` `ask_round` description reads "Open a form of questions, findings, memory reviews and notices in the wigley-ai-gui app. " | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/relay/relay.py` 55 |
| the not-started payload line `return {**payload, "answers": [], "memory_reviews": [], "findings": [], "notices": []}` sits about line 187 | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/relay/relay.py` 187 |
| the relay's own drop/open notice docstring sits about line 424, and `TOOLS_CHANGED` is the tool-list notice | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/relay/relay.py` 421–424 (`_drop` docstring); `agent-plugin/scripts/relay/tests/test_relay.py` 703 routes `TOOLS_CHANGED` to `self.notices` |
| `ITEM_FIELDS` holds `questions`, `findings`, `memory_reviews` and a `("notices", ("context",))` row | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/look-checks/looks.py` 44–49 |
| `_failures`' docstring lists "questions first, then findings, then memory reviews, then notices; images in field order" | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/look-checks/looks.py` 121–123 |
| a findings item's image field is `finding` (so a moved image is scanned the same, with no question-only gate) | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/look-checks/looks.py` 46 `("findings", ("finding",))`; the reference gate at 133 applies to `questions` only, as notices before |
| `record.py` reads no notice field (`grep -n notice` prints nothing) | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/look-critic/record.py`: no match; it reads only `body.answers` (71) |
| `ROUND_NOT_STARTED` holds `"notices": []`, about line 54 | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/relay/tests/test_relay.py` 54–56 |
| tests named `test_a_failed_write_and_the_read_ending_on_one_drop_send_one_notice`, `test_a_restart_under_a_waiting_call_sends_one_notice_for_the_drop_and_one_for_the_open`, `test_a_failed_call_write_and_the_read_ending_on_one_drop_send_one_notice` and a `self.notices` queue exist | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/relay/tests/test_relay.py` 641, 754, 764, 699 |
| `form` helper (about line 106) has a `notices` parameter and a `("notices", notices)` pair | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/look-checks/tests/test_looks.py` 106–109 |
| `ImageCheckTests.test_image_checks` puts each row's image in a notice's `context` | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/look-checks/tests/test_looks.py` 180–208, line 204 `self.form(notices=[{"title": "n", "context": context}])` |
| `test_deny_reason_shape` has a notice item with `notice.png` as `missing[3]`, asserts the paths in order, and its stale rows index `missing[0]` only | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/look-checks/tests/test_looks.py` 210–227 |
| `test_record.py`'s `saved_round` body holds `"notice_comments": []` | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/look-critic/tests/test_record.py` 29 |
| the relay README gives `python3 -m unittest discover`, and each folder's tests import its module flat, so discover runs from the folder | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/relay/README.md` 1074; `look-critic/tests/test_record.py` 10 `import record`, `look-checks/tests/test_looks.py` 12 `import looks`; each `tests/` has `__init__.py` |
| after the change, `grep -rn -i notice agent-plugin/scripts --include='*.py'` leaves only the relay tool-list notices and `agent-guard/hook.py` | wigley-ai-gui@main | tree | holds | remaining matches at 343c78b89 outside the task's edits: `agent-plugin/scripts/relay/relay.py` 424, `agent-plugin/scripts/relay/tests/test_relay.py` 3, 641, 699, 702, 703, 754, 762, 764, 772, 941, `agent-plugin/scripts/agent-guard/hook.py` 29 |
| the forms result shape has no `notices` (plan.md File Structure) and 02 makes the app match it | plan | sibling | holds | plan.md § File Structure, Forms result shape; 02-forms-main.md is the forms main-side task |
| saved round files after 02 hold no `notice_comments` | plan | sibling | holds | plan.md § File Structure, Saved round files |
| the script code at 343c78b89 matches origin/main 0ed38b1bf | wigley-ai-gui@main | tree | holds | `git diff --name-only 343c78b89 0ed38b1bf -- agent-plugin/scripts`: only `relay/README.md` and `look-checks/README.md` differ |

## Proof

Commit a87978200 · proof: diff read after fix; look-checks 14, look-critic 5, relay 121 unittests pass · concerns: none
