# 06 — Retro readers in the ai repo

Status: done
Type: Task
Rung: standard · follows the `_kind_items` pattern in `picks.py` for one more item kind; every count rule is pinned below
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

All paths are in the `ai` repo (`/Users/jonathonwigley/Documents/ai`), under
`wigley-ai-marketplace/plugins/wigley/scripts/`.

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/turns.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/answers.py` (module docstring only)
- modify `wigley-ai-marketplace/plugins/wigley/scripts/factory/session_scrub.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/forms.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_forms.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_picks.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/manager_fakes.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_core.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_session_scrub.py`

Consumes: the saved round's wire from task 02, as plan.md § File Structure › Kind wire pins it. Items in
`args.memory_reviews`; answer entries in `body.memory_review_answers`, each the shared answer entry
`{index, choice, not_applicable, notes, dont_ask, dont_ask_reason}` (`readAnswerEntry` in
`src/plugins/forms/main/kinds/answer-results.ts` of the app); a manager's answer in `review.answers` with `kind`
`memory_review` (the kind id, as `review-tools.ts:497` writes `kind.spec.id`).

Produces:
- `MEMORY_REVIEW = "memory_review"` and `MEMORY_REVIEW_CHOICES = ("Keep", "Discard", "Replace")` in `picks.py`.
- `Pick.kind_of_item` takes `"memory_review"` beside `"question"` and `"finding"`.

## Decisions

- A Memory Review answer counts like a question answer. It is an `Answer` in `answers_of`, a `Pick` in
  `load_picks`, a text unit for engagement when it has notes, and a manager's item when the manager answered it. The
  kind is a fixed-choice item with `recommend`, `notes` and a Don't-ask press, the same as a question (plan D-h).
- Readers that look only at questions stay as they are. `tracks.py` `_questions` and `cases.py` `pick_source` keep
  their `kind_of_item == picks.QUESTION` filters: a Memory Review is no question replay case.
- `session_scrub.py` `pick_key` marks a non-question pick `f` today. A Memory Review pick at index 1 would get the
  same key as finding 1. Give it its own mark, `m`. Existing keys do not change.
- The order of `_items` follows the form's rail: findings, then memory reviews, then questions (railOrder 10, 15, 20).
- No probe, repeat card or settle audit applies to a Memory Review. Those stay question-only.

- `retro/manager_checks/forms.py` `ITEM_LISTS` (~:31) feeds the "forms kept small" check (`MAX_ITEMS` 25). It becomes `("questions", "findings", "memory_reviews", "notices")`. Add one row to `test_manager_checks_forms.py` where memory reviews push a round past 25 items.
- The pick-key format is written in the `_pick_round` docstring (`session_scrub.py` ~:1338) too: change `<q|f>` to `<q|f|m>` there. `factory/README.md` ~:774 is task 10's edit, since task 03 edits that README in the same wave.

## picks.py

- `_items`: return `_kind_items(FINDING, …)`, then `_kind_items(MEMORY_REVIEW, args.get("memory_reviews"),
  body.get("memory_review_answers"))`, then the question items.
- A Memory Review item carries no `choices` list. Its choice labels are `MEMORY_REVIEW_CHOICES`: choice 1 `Keep`,
  2 `Discard`, 3 `Replace`. A choice outside 1 to 3 reads `choice <n>`, as `_choice_label` does now. Pass the labels
  to the choice path for this kind; do not write them into the saved item.
- The `Answer.title` of a Memory Review is `Memory Review: <title>`, cut to `ACTION_CHARS`. A missing item is
  titled `memory_review <index>`, as `_kind_items` titles any missing item.
- `_chosen`: a Memory Review takes the question rule (no pick when not applicable, else a choice of 1 or more).
- `_record_picks`: `kind` is `None` and `probe`, `arm`, `propensity`, `first_pick` and `settle_audit` are `None` for
  a Memory Review, as for a finding. `recommended` is `_positive(item["recommend"])`.
- `_manager_pairs`: accept `review.answers` entries whose `kind` is `FINDING`, `QUESTION` or `MEMORY_REVIEW`.
- Update the module docstring, the `_Item` and `Pick.kind_of_item` comments, and the `answers_of`, `manager_items`
  and `_items` docstrings: they name findings and questions only today.

## turns.py

`round_notes`: after the finding answers, add for each `body.memory_review_answers` entry the pairs
`(f"memory review {index} notes", notes)` and `(f"memory review {index} dont_ask_reason", dont_ask_reason)`.
Update its docstring. `user_texts` reads through `picks.answers_with_giver`, so it needs no change.

## answers.py

Docstring only: "findings first" becomes "findings first, then memory reviews, then questions"; "a finding or
question that recommends a choice" names memory reviews too. The code reads `Answer` objects and needs no change.

## session_scrub.py

`pick_key`: the mark is `q` for `QUESTION`, `m` for `MEMORY_REVIEW`, else `f`. Update its docstring to
`r<round id>-<q|f|m><item index>`.

## Behaviour

- GIVEN a submitted form with one finding, one Memory Review and one question, each answered WHEN `load_picks` runs
  THEN it gives three picks with `kind_of_item` `finding`, `memory_review`, `question`, in that order.
- GIVEN a Memory Review with `recommend` 1, answered with choice 2 WHEN `answers_of` runs THEN the answer reads
  chosen `Discard`, recommended `Keep`, `is_override` true.
- GIVEN a `review.answers` entry `{kind: "memory_review", index: 1}` that the user left as it was WHEN `load_picks`
  runs THEN no pick is given for that item.
- GIVEN a Memory Review answer with notes WHEN `round_notes` runs THEN it holds `("memory review 1 notes", <notes>)`.
- GIVEN a Memory Review pick at index 1 WHEN `pick_key` runs THEN it ends in `-m1`.

## Tests

- `test_picks.py`, one new case `test_memory_review_answers_count_like_questions`: two memory-review answers with notes and one with none give `engaged` true or false at `ENGAGED_MIN_OTHERS`; an answer at an index past the items sent gets the title `memory_review 2`; the pick's `kind` and `probe` are None.

`retro/tests/test_picks.py`:
- Give `saved_round` the keyword arguments `memory_reviews=None` and `memory_review_answers=None`, written to
  `args.memory_reviews` and `body.memory_review_answers` the way `findings` and `finding_answers` are.
- `test_memory_review_answers_read_between_findings_and_questions`: the first Behaviour line, through `load_picks`,
  and the titles through `answers_of` (`Memory Review: Manager speaks for its workers`).
- `test_memory_review_choice_labels`: a table of `(choice, not_applicable, chosen label, Pick.chosen)`:
  `(1, False, "Keep", 1)`, `(2, False, "Discard", 2)`, `(3, False, "Replace", 3)`, `(4, False, "choice 4", 4)`,
  `(1, True, "", None)`. Each row recommends 1.
- Add a row to `test_the_managers_answers_are_not_the_users_picks`: `"the manager answered memory review 1, not
  question 1"`; the expected picks are `[("question", 1)]`.

`retro/tests/manager_fakes.py`: give `round_rec` a `memory_review_answers=()` argument, saved at
`body.memory_review_answers`.

`retro/tests/test_manager_checks_core.py`: in `test_round_notes_read_every_text_a_user_writes`, add
`memory_review_answers=[{"index": 1, "choice": 2, "notes": "review note", "dont_ask_reason": "stale often"}]`. The
sorted texts gain `"review note"` and `"stale often"`.

`factory/tests/test_session_scrub.py`: `test_pick_key_marks_each_item_kind`: a table of `kind_of_item` →
key suffix: `question` → `-q2`, `finding` → `-f2`, `memory_review` → `-m2`, each at index 2.

Done when: `(cd plugins/wigley/scripts/retro && python3 -m unittest discover -s tests -t .)` and
`(cd plugins/wigley/scripts/factory && python3 -m unittest discover)`, run from `wigley-ai-marketplace/`, pass
(`wigley-ai-marketplace/AGENTS.md` § Done); the test gate runs them. This task has no runtime check. The live form
round trip is "11-final-verification.md" check 1.

Commit: one commit for the group: "retro: read Memory Review answers from saved forms".

## Proof

Commit e8ebdf983 · proof: diff read: MEMORY_REVIEW, MEMORY_REVIEW_CHOICES and kind_of_item memory_review present in picks.py; pick_key m mark; Python, no compile; tests wait for the gate · concerns: fixed labels passed as a labels parameter to _choice_pick/_choice_label; extra test test_memory_reviews_count_toward_the_item_cap
