# 07 — Retro scripts stop reading notices

Status: done
Type: Batch
Rung: standard · removes readers against settled decisions, following the finding and memory-review readers beside them in `picks.py`; no lifecycle, async or new interface
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/answers.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/digest.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/forms.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/turns.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_picks.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_answers.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_digest.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_core.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_outcomes.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_forms.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/manager_fakes.py`

Trees:     ai@main

Consumes:  nothing from another task. Saved round files after 02 hold no `args.notices` or `body.notice_comments`
           (plan.md § File Structure, Saved round files); files written before still may, and every reader here ignores both.

Produces:  removals only, in `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py`: no `DECIDED_BADGE`, no
           `NoticeComment`, no `Notice`, no `load_notices`, no `notice_comments`, no `_record_notices`. Kept unchanged:
           `SETTLE_AUDIT`, `Pick.settle_audit`, `Pick.dont_ask`, `Pick.dont_ask_reason`, `_settle_audit`, `REVIEWER`,
           `user_seen`, `answers_with_giver`, `manager_items`.

Decisions:
- Remove the notice as a medium (plan.md § Decisions): every read of `args.notices` and `body.notice_comments` in the
  retro scripts goes. Old saved files that still hold them are read as if the fields were absent; nothing is migrated.
- The settle audit stays (plan.md § Decisions): `SETTLE_AUDIT`, the question-level `settle_audit` read into `Pick`, and
  the `settle_audit_due` / `settle_audit_posted` lines of `tests/fixtures/saved_round_fields.txt` are untouched. That
  fixture names only top-level fields and holds no notice field, so it is not edited.
- The Don't-ask press stays: `Pick.dont_ask`, `Answer.pressed`, the `[DONT-ASK]` and `dont-ask ·` lines, and
  `manager_checks/outcomes.py`'s `dont_ask` outcome key (`OUTCOME_KEYS`, line 34) are untouched. `outcomes.py` itself
  reads no notice field: its X4 over-asking check reads form text through `turns.user_texts`, so it changes only through
  `turns.py`, and `outcomes.py` is not edited.
- Engagement (`picks._record_units`): a session's text units become each answer with notes plus the form note; a notice
  comment no longer counts. `ENGAGED_MIN_OTHERS` stays 2. Rewrite the module docstring sentence at `picks.py` lines 17-19
  ("`load_picks`, `load_notices` and `repeat_pairs` …"; "an answer with notes, a notice comment, or a form note") to name
  only `load_picks` and `repeat_pairs`, and only answers with notes and the form note. Same for `_session_units`'
  docstring.
- `answers.round_lines`: drop the `[NOTE]` line per notice comment, the `Decided notice` part, and the
  `[MANAGER-REVIEW] note: <notice title>: <comment>` line for a notice on a reviewer-answered form. The form's own note
  keeps its `[NOTE]` / `[MANAGER-REVIEW] note:` line. Its docstring loses the notice sentence.
- `answers.accepted_listing` and `_listing_block`: drop the notice lines (`- note · <title> | <comment>`,
  `- override · <title> | Decided notice | <comment>`) and delete `_notice_listing_line`. The module docstring drops
  `picks.notice_comments` from its reader list (line 9) and the sentence "A comment on a Decided notice is an
  `override` (criteria.md § Questions that need not be asked)" (lines 19-20).
- `digest.py`: only its module docstring (around line 57) changes: drop "; a comment on a Decided notice lists as an
  override", ending the sentence at "for the analyst to judge against the note (`answers.accepted_listing`)."
- `manager_checks/forms.py` line 31: `ITEM_LISTS = ("questions", "findings", "memory_reviews")`. Its one reader (line
  157) counts items per form against `MAX_ITEMS`; a notice no longer counts.
- `manager_checks/turns.py`: `round_notes` drops the `notice <i> comment` pairs and its docstring's
  "and each `body.notice_comments[].comment`"; `user_texts` drops the notice comments and its docstring's "and the notice
  comments". The app-notice text in lines 7-9 and `APP_PREFIXES` at line 27 are another mechanism and stay.
- `manager_fakes.round_rec` drops its `notice_comments` parameter and the `"notice_comments"` body key. The
  `fakes.app` docstring at line 62 ("An app notice …") is another mechanism and stays.
- Excluded and unrelated, not edited: `manager_checks/intake.py` `WORKER_NOTICE`, `manager_checks/messages.py` M11/M12,
  `manager_checks/retro_cost.py` "noticed", `transcript.py:534` "interrupt notice".
- Consumers outside this task (claims for the premise check): `factory/tracks.py:293` calls `picks.load_notices`;
  `factory/tests/test_tracks.py:55` builds `picks.Notice` and lines 187, 197 call `picks.load_notices`; and
  `factory/tests/test_cases.py` (`engagement_round`, lines 100-106), `factory/tests/test_session_scrub.py` (lines
  381-382) and `factory/tests/test_graders.py` (`form(engaged=True)`, lines 44-58) rely on a notice comment counting as
  an engagement unit. All are task 12's files; 12 drops the `load_notices` call and gives those fixtures their second
  text unit another way. The factory suite fails between this group's commit and 12's; the run ends green once 12 lands.

GIVEN a submitted form holding `args.notices` and `body.notice_comments` WHEN `answers.round_lines` reads it THEN no
line names a notice title or comment, and the form note's `[NOTE]` line is still last.
GIVEN that form WHEN `answers.accepted_listing` lists it THEN no `note ·` or `override ·` line carries a notice title.
GIVEN one answer with notes in one form and a notice comment in a second form of the same session WHEN `load_picks`
reads them THEN the blank-notes pick is not engaged (one unit, below `ENGAGED_MIN_OTHERS`).
GIVEN a form whose body holds a notice comment saying "decide that yourself" and no other text WHEN X4 runs THEN it
finds no over-asking from that comment.
GIVEN a form with one question and three saved notices WHEN `manager_checks/forms.py` counts its items THEN it counts 1.

Tests:
- `tests/test_picks.py`
  - delete `LoadNoticesTests.test_load_notices`, the `load_notices` helper and the `notice` helper.
  - `saved_round` helper: drop the `notices` and `notice_comments` parameters and both keys from the record.
  - `test_engaged_counts_other_items_in_the_session`, row "one other note plus a notice comment in a second form of the
    session": rename to "a notice comment in an old saved file counts nothing", build the second form's notices and
    notice comment directly into the record dict (the helper no longer takes them), expected `{"Target": False}`;
    drop the unused `decided_comment`.
  - `test_a_reviewer_answered_forms_text_does_not_make_the_user_engaged`: drop the `notices` and `notice_comments`
    arguments; the expected result is unchanged.
  - module docstring: drop "notices are listed,".
  - the `manager_items` row "an answers entry of no known kind or index" keeps its `{"kind": "notice", …}` entry: an old
    file's review answer of that kind must still be ignored.
- `tests/test_answers.py`
  - delete `test_each_notice_comment_is_a_note_between_the_answers_and_the_round_note`,
    `test_a_comment_on_a_decided_notice_names_the_badge`,
    `AcceptedListingTests.test_a_comment_on_a_decided_notice_is_an_override`, and the `notice` helper.
  - `saved_round` helper: drop `notices` and `notice_comments`. `RoundLinesTests.lines`: drop its `notice_comments`
    parameter and the `notices` list.
  - `test_each_line_of_a_cancelled_round_is_tagged_after_its_marker`: drop `comments`; drop the expected line
    `"[NOTE] cancelled · Stale doc fixed | good catch"`.
  - `test_a_reviewer_answered_rounds_notes_are_the_managers_not_the_users`: drop the notice arguments; assert
    `lines[-1:] == ["[MANAGER-REVIEW] note: Doc drift: all fine"]`.
  - `test_each_answered_question_is_listed_by_kind`: drop the notice arguments and the expected line
    `"- note · Stale doc fixed | good catch\n"`.
  - add `test_saved_notices_give_no_line` — catches a reader that still lists notices from an old saved file: a
    record built with `args.notices` `[{"title": "Kept the flag local", "badge": "Decided", "context": ""}]` and
    `body.notice_comments` `[{"index": 1, "comment": "make it a setting"}]` and note `"batch these"`; `round_lines`
    gives `["[NOTE] Doc drift | batch these"]` and `accepted_listing(…, 0)` gives
    `["## 2026-10-08 · s1 · proj · Doc drift\n\n- note · batch these"]`.
- `tests/test_digest.py`: `saved_round` helper (lines 85-87) drops `"notices": []` and `"notice_comments": []`.
- `tests/test_manager_checks_core.py`
  - `test_round_notes_read_every_text_a_user_writes`: drop the `notice_comments` argument and `"notice comment"` from
    the expected list.
  - `test_user_texts_leave_out_what_the_manager_gave`: drop the `notice_comments` argument; the `None` row expects
    `["body note", "user note", "why"]`.
- `tests/test_manager_checks_outcomes.py` `test_x4_flags_a_press_and_a_note_saying_the_agent_should_decide`: the row
  "notice comment says decide it" becomes "an old saved notice comment says decide it": the record built by
  `fakes.round_rec` with one question and answer and no note, then `record["body"]["notice_comments"] = [{"index": 1,
  "comment": "decide that yourself"}]` set directly; expected status `pass` with count 0 (the total is what the check
  gives one answered question with no user text, as the "a plain note" row's shape shows) — catches a `user_texts` that
  still reads notice comments.
- `tests/test_manager_checks_forms.py` `FormsKeptSmallTest`: add `test_saved_notices_do_not_count_toward_the_item_cap`
  — catches an `ITEM_LISTS` that still counts notices: a record of 24 questions with `record["args"]["notices"] =
  [{"title": "n"}] * 3` gives `(found.count, found.total) == (0, 1)`, the shape of
  `test_memory_reviews_count_toward_the_item_cap` beside it.
- `tests/manager_fakes.py`: `round_rec` as in Decisions.

Done when: from the ai worktree root,
`(cd wigley-ai-marketplace/plugins/wigley/scripts/retro && python3 -m unittest discover -s tests -t .)` passes (the
runner `wigley-ai-marketplace/AGENTS.md` names for retro; the scripts are standard library only). Then these greps,
run from the ai worktree root, print nothing (both skip `tests/`, whose old-saved-file rows build `notices` and
`notice_comments` on purpose):
- `grep -rn --exclude-dir=tests 'load_notices\|notice_comments\|NoticeComment\|DECIDED_BADGE\|_record_notices\|Decided notice\|"notices"' wigley-ai-marketplace/plugins/wigley/scripts/retro`
- `grep -rni --exclude-dir=tests 'notice' wigley-ai-marketplace/plugins/wigley/scripts/retro --include='*.py' --include='*.txt' | grep -v 'transcript.py:534\|WORKER_NOTICE\|manager_checks/messages.py\|manager_checks/retro_cost.py\|manager_checks/turns.py:\(7\|8\|9\|27\):\|manager_fakes.py:.*app notice\|test_manager_checks_replies.py\|Reworded notice\|"kind": "notice"'`
  (the exclusions are the unrelated uses named in Decisions; line numbers in `turns.py` may shift by a line or two, so
  read any `turns.py` hit and keep it only when it is the app-notice text)
The factory suite (`factory/` runner) is expected to fail in `test_tracks`, `test_cases`, `test_session_scrub` and
`test_graders` until 12 lands; that is 12's to restore. No live check; task 11 (Final verification) holds the runtime
checks.

Commit:    one commit in ai for the group: "retro: stop reading form notices (picks, answers, manager checks)", listing
           the removed picks members and the engagement change.

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `picks.DECIDED_BADGE` exists | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 43 |
| `picks.NoticeComment` exists | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 71-75 |
| `picks.Notice` exists | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 104-112 |
| `picks.load_notices` exists | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 156-161 |
| `picks.notice_comments` exists | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 234-247 |
| `picks._record_notices` exists | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 325-341 |
| Kept members exist: `SETTLE_AUDIT`, `Pick.settle_audit`, `Pick.dont_ask`, `Pick.dont_ask_reason`, `_settle_audit`, `REVIEWER`, `user_seen`, `answers_with_giver`, `manager_items` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 54, 100, 92-93, 368, 56, 164, 226, 218 |
| No other script uses the removed picks members but the factory files named in Decisions | ai@main | tree | holds | `git grep` over `*.py`: only `wigley-ai-marketplace/plugins/wigley/scripts/factory/tracks.py` 293, `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_tracks.py` 55, 187, 197, and retro's own `answers.py` and tests |
| Module docstring lines 17-19 name `load_notices` and "a notice comment" as a text unit | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 17-19 |
| `_session_units` docstring names "each notice comment" | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 272-273 |
| `_record_units` adds `len(notice_comments(record))`; `ENGAGED_MIN_OTHERS` is 2 | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 281-284, 48 |
| Saved round files after 02 hold no `args.notices` or `body.notice_comments` | plan | sibling | holds | `02-forms-main.md` Produces (38-40); `plan.md` File Structure, Saved round files (119-121) |
| `tests/fixtures/saved_round_fields.txt` names only top-level fields, no notice field, and holds `settle_audit_due` / `settle_audit_posted` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/fixtures/saved_round_fields.txt` 4-19 |
| `Answer.pressed` exists | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 67 |
| `[DONT-ASK]` line and `dont-ask ·` listing line exist | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/answers.py` 86-87, 275 |
| `outcomes.py` `OUTCOME_KEYS` at line 34 holds `dont_ask` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/outcomes.py` 34 |
| `outcomes.py` reads no notice field; X4 reads form text through `turns.user_texts` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/outcomes.py` 27, 83, 266; no "notice" in the file |
| `answers.round_lines` writes a `[NOTE]` per notice comment, a `Decided notice` part, and `[MANAGER-REVIEW] note: <title>: <comment>` on a reviewer form; the form's own note line follows | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/answers.py` 88-103 |
| `round_lines` docstring holds a notice sentence | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/answers.py` 63 |
| `_listing_block` adds notice lines through `_notice_listing_line` (`- note ·` / `- override · … Decided notice …`) | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/answers.py` 248, 279-284; `accepted_listing` docstring 155 |
| answers module docstring names `picks.notice_comments` (line 9) and the Decided-notice override sentence (lines 19-20) | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/answers.py` 9, 19-20 |
| `digest.py` docstring around line 57 holds "; a comment on a Decided notice lists as an override", and that is digest's only notice text | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/digest.py` 56-58 |
| `forms.py` line 31 `ITEM_LISTS` holds `"notices"`; its one reader at line 157 counts against `MAX_ITEMS` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/forms.py` 29-31, 157-160 |
| `turns.round_notes` adds `notice <i> comment` pairs and its docstring names `body.notice_comments[].comment` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/turns.py` 121, 133-134 |
| `turns.user_texts` adds notice comments and its docstring says "and the notice comments" | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/turns.py` 140-141, 147 |
| App-notice text at `turns.py` 7-9 and `APP_PREFIXES` at 27 are another mechanism | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/turns.py` 7-9; 27 is the comment naming the app's form notice, the tuple itself is 28 |
| `manager_fakes.round_rec` takes `notice_comments` and writes the body key; its keyword callers are only the core and outcomes tests the task names | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/manager_fakes.py` 104-115; `tests/test_manager_checks_core.py` 235, 251; `tests/test_manager_checks_outcomes.py` 210 |
| `fakes.app` docstring at line 62 is the app-notice mechanism | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/manager_fakes.py` 62 |
| Unrelated uses: `intake.py` `WORKER_NOTICE`, `messages.py` M11/M12, `retro_cost.py` "noticed", `transcript.py:534` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/intake.py` 52, 303; `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/messages.py` 445, 447; `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/retro_cost.py` 1, 4; `wigley-ai-marketplace/plugins/wigley/scripts/retro/transcript.py` 534 |
| `factory/tracks.py:293` calls `picks.load_notices` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tracks.py` 293 |
| `factory/tests/test_tracks.py:55` builds `picks.Notice`; 187, 197 call `picks.load_notices` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_tracks.py` 55, 187, 197 |
| `test_cases.engagement_round` (100-106), `test_session_scrub` (381-382) and `test_graders.form(engaged=True)` (44-58) get an engagement unit from a notice comment | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_cases.py` 100-106; `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_session_scrub.py` 379-382; `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_graders.py` 42-58 |
| Those factory files are task 12's; 12 drops the `load_notices` call and gives the fixtures their second unit another way | plan | sibling | holds | `12-ai-factory-tracks.md` Files (10-15), Consumes (18), Decisions (signals drops `notices`; Engagement fixtures), Depends on 07 |
| `test_picks.py` holds `LoadNoticesTests.test_load_notices`, a `load_notices` helper and a `notice` helper | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_picks.py` 363-375, 125-128, 42 |
| `test_picks.saved_round` takes `notices` / `notice_comments` and writes both keys | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_picks.py` 57-64 |
| Engagement row "one other note plus a notice comment in a second form of the session" and `decided_comment` exist, expecting `{"Target": True}` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_picks.py` 140, 149-153 |
| GIVEN (engagement): one other answer note plus a notice comment leaves the blank pick one unit, below 2 | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 281-290 (`others >= ENGAGED_MIN_OTHERS`) |
| `test_a_reviewer_answered_forms_text_does_not_make_the_user_engaged` passes `notices` and `notice_comments` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_picks.py` 322-327 |
| `test_picks.py` docstring says "notices are listed," | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_picks.py` 2 |
| `manager_items` row "an answers entry of no known kind or index" holds `{"kind": "notice", …}` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_picks.py` 273-274 |
| `test_answers.py` holds the three tests to delete and a `notice` helper | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_answers.py` 140, 150, 461, 62 |
| `test_answers.saved_round` takes `notices` / `notice_comments`; `RoundLinesTests.lines` takes `notice_comments` and builds a `notices` list | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_answers.py` 37-43, 90-94 |
| Cancelled-round test passes `comments` and expects `[NOTE] cancelled · Stale doc fixed \| good catch` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_answers.py` 126-134 |
| Reviewer-answered notes test passes notice args and asserts `lines[-2:]` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_answers.py` 239-246 |
| `test_each_answered_question_is_listed_by_kind` passes notice args and expects `- note · Stale doc fixed \| good catch` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_answers.py` 366-389 |
| New test's expected output: `round_lines` gives `[NOTE] Doc drift \| batch these`; `accepted_listing(…, 0)` gives the `## 2026-10-08 · s1 · proj · Doc drift` header and `- note · batch these` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_answers.py` 12, 37-43 (defaults), 134-138 (note line shape), 436 (`- note · {note}` listing shape) |
| `test_digest.saved_round` (85-87) writes `"notices": []` and `"notice_comments": []` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_digest.py` 85, 87 |
| `test_round_notes_read_every_text_a_user_writes` passes `notice_comments` and expects `"notice comment"` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_core.py` 228-238 |
| `test_user_texts_leave_out_what_the_manager_gave`: its `None` row less the notice gives `["body note", "user note", "why"]` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_core.py` 240-253 |
| X4 test holds the row "notice comment says decide it" | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_outcomes.py` 208-210 |
| New X4 row expects `pass`, count 0: one answered question with no user text gives total 1 | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/outcomes.py` 257-271 (one case per answer, a form-text case only when `user_texts` adds text) |
| New forms test: 24 questions plus 3 saved notices gives `(0, 1)`, the shape of `test_memory_reviews_count_toward_the_item_cap` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/forms.py` 30 (`MAX_ITEMS = 25`), 157-160; `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_forms.py` 181-185 |
| The retro runner is `(cd …/retro && python3 -m unittest discover -s tests -t .)`; the scripts are standard library only | ai@main | tree | holds | `wigley-ai-marketplace/AGENTS.md` 111; `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 28 |
| Done when: both greps (tests excluded) print nothing once the edits land | ai@main | tree | holds | every non-test `notice` hit under retro at 7195a65a2 is in a part the Decisions remove (`picks.py`, `answers.py`, `digest.py` 57, `manager_checks/forms.py` 31, `manager_checks/turns.py` 121-147) or matches an exclusion (`intake.py` 52/303 `WORKER_NOTICE`, `messages.py`, `retro_cost.py`, `turns.py` 7-9/27, `transcript.py` 534); retro holds no non-`.py` file outside `tests/` |
| The factory suite fails in `test_tracks`, `test_cases`, `test_session_scrub`, `test_graders` until 12 lands | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_tracks.py` 55, 187, 197 call removed members; the other three fixtures reach engagement through a notice comment (rows above) |

## Proof

Commit cc1799a24 · proof: diff read; wave 1 compile passed: py_compile, factory 367 and retro 409 unittests, doc-trial test_claude/test_evidence 78, manifest/version/roles checks · concerns: none
