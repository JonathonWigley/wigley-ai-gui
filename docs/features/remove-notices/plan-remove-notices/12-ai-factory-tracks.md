# 12 — ai factory tracks, cases and session scrub stop reading notices

Status: not started
Type: Batch
Rung: standard · removes one signal and one record source under 07's picks.py change, following tracks.py's own `_grouped` rows; every choice is pinned below
Wave: 2 · Depends on: 07 (its tests read 07's picks.py, which no longer has load_notices, Notice or notice-comment engagement)
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/scripts/factory/tracks.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/factory/session_scrub.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_tracks.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_cases.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_session_scrub.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_graders.py`

Trees:     ai@main
Consumes:  `retro/picks.py` without `DECIDED_BADGE`, `NoticeComment`, `Notice`, `load_notices`, `notice_comments` and `_record_notices`, where a notice comment no longer counts toward a form's engagement ← 07. `picks.load_picks`, `picks.Pick`, `picks.SETTLE_AUDIT`, `picks.BLIND`, `picks.QUESTION`, `picks.FINDING` stay.
Produces:  `def signals(track: str, loaded: list, *, since: float | None = None, criteria: Sequence[str] = (), suite: Path | None = None) -> list[dict]` in `tracks.py` (the `notices` parameter goes);
           `SIGNALS["attention"] == ("settle_should_have_asked", "settle_correct", "settle_weak_correct", "false_ask", "untouched")`.

Decisions:
- **Attention track.** The `decided_overruled` signal goes (plan.md § Decisions: the attention track's Decided-notice overrule rate goes): drop it from `SIGNALS["attention"]`, drop the `decided` population and its `_grouped` row from `_attention_rows`, which takes `counted` only, and drop `_no_kind`. The settle-audit rows (`settle_should_have_asked`, `settle_correct`, `settle_weak_correct`), `false_ask` and `untouched` stay as they are.
- **Format track.** `later_override` reads question picks only: `_later_records(loaded)` drops the commented-notice records `(created, None)`, and `_has_later_override` compares `chosen != pick.final_pick` only (no `chosen is None` arm). Its docstring drops "or a commented notice of that title (chosen None)".
- `signals` drops its `notices` parameter and `counted_notices`; `main` calls `signals(args.track, picks.load_picks(rounds), since=…, criteria=…, suite=…)`. The module docstring drops "notices" from the `kind` line ("null for findings and untagged questions"), "Every pick and notice row" becomes "Every row", and "every loaded pick and notice" becomes "every loaded pick".
- **cases.py needs no edit:** its only notice-adjacent reads are `settle_audit` probes, which stay (plan.md § File Structure: settle-audit fields stay). Only its test fixture changes.
- **session_scrub.py.** A wider pass is one only the user asks for (the factory doc writer's wording). `FIRST_PASS_DONE` becomes `"first pass done: a wider pass is one only the user asks for"`; the `--wider` help becomes `f"lift the general selection's {FIRST_PASS_MAX}-window cap, which only the user asks for"`. `DONT_ASK_KIND` and every `dont_ask` mark stay (the Don't-ask press is not a notice).
- **Engagement fixtures.** Fixtures that reached a form's second engagement text unit through a notice comment get it from an answer's `notes` instead, and drop `args.notices` and `body.notice_comments` keys entirely (saved round files after 02 hold neither): `test_cases.py` `engagement_round` (~100-106) sends one question and one answer to it with `notes: "Fine."` beside its form note (its `saved_round` drops the two keys); `test_session_scrub.py`'s engagement round at ~376-382 likewise gains one question and an answer to it with notes (its `saved_round` drops the two keys). Both rounds send no question today, and `picks._items` (~384-385) reads an answer whose index is past the questions sent as the repeat card, whose notes count toward nothing, so the answer needs its question; `test_graders.py` `form(engaged=True)` keeps `note: "Read these."` and puts its second unit in a second answered question's `notes` (notes on the first answer would count as that pick's own text and leave it unengaged): only when `engaged`, `args.questions` gains `{"summary": "Other", "choices": ["a", "b"], "recommend": 1, "kind": "scope"}` and `body.answers` gains `{"index": 2, "choice": 1, "not_applicable": False, "notes": "Fine by me.", "dont_ask": False, "dont_ask_reason": ""}`. Its docstring reads "Engaged, it carries a form note and a second question's answer note, the two other text units …". If 07's engagement rule counts units differently than one per form note and one per answer note, follow 07's `picks.py` and record the deviation in Proof.

Claims this task rests on (premise check reads each, against 07's planned picks.py and today's tree):
- `picks.Pick` keeps `engaged`, `created`, `session_id`, `title`, `chosen`, `final_pick`, `kind_of_item`, `probe`, `settle_audit`, `dont_ask`, `notes`, `not_applicable`, `arm`, `kind` (`retro/picks.py` `class Pick`).
- An answer's non-empty `notes` counts as one engagement text unit in `picks.py` (find the engagement count in `retro/picks.py`).
- `cases.py` reads no `notices`, `notice_comments` or `Notice` (grep).
- No other script calls `tracks.signals` with a third positional argument (grep `signals(` under `wigley-ai-marketplace/plugins/wigley/scripts` and `wigley-agents/tools`).

GIVEN attention picks and no notices WHEN `signals("attention", loaded)` runs THEN no row has signal `decided_overruled`
GIVEN a format-probed pick and, in the same session later, only a saved form with a commented notice WHEN `signals("format", …)` runs THEN `later_override` counts 0 for it
GIVEN the engagement fixtures rewritten WHEN the case, scrub and grader tests run THEN their picks are engaged as before

Tests:
- `test_tracks.py`: delete the `notice()` helper; `saved_round` drops its `notices` and `notice_comments` parameters and keys; `test_attention_rows` drops its `notices` list and the expected `("decided_overruled", None, None)` row, calling `tracks.signals("attention", built)`; `test_later_override` keeps the row `a later commented Decided notice` as "a later old saved file's commented notice", its later form built by hand as a record dict carrying `args.notices` and `body.notice_comments`, expecting `later_override` 0 (the format GIVEN's test), and drops the `notice` branch of the helper; `test_later_override` and `test_later_override_skips_unanswered_questions` call `tracks.signals("format", picks.load_picks(folder))`; every other `tracks.signals(…, [])`-style call drops its notices argument; the module docstring drops "decided_overruled counts only Decided notices" and "and notice". The CLI tests stay.
- `test_cases.py`: `saved_round` and `engagement_round` per Decisions; every case that relied on `engagement_round` still passes unchanged.
- `test_session_scrub.py`: `saved_round` and the engagement round in `test_filter_skips_picks_task_08_cuts_and_appends_new_marks_only` per Decisions; the engagement round's answered question, which has notes, becomes a second `note` mark, so `"note: 1 new, 1 total"` and `"note: 0 new, 1 total"` read 2 and the engagement pick's key (`r1790000000-eeee0000-q1`) is asserted as the second `note` mark id (read from `pick_marks`, unrun); any assertion on the old `FIRST_PASS_DONE` text reads the constant (`session_scrub.FIRST_PASS_DONE`), not the literal.
- `test_graders.py`: `form` per Decisions.

Done when: from the ai repo root (the run's worktree), `(cd wigley-ai-marketplace/plugins/wigley/scripts/factory && python3 -m unittest discover)` passes whole (09 and 07 have landed), and these print nothing:
- `grep -nI "notice\|decided_overruled" wigley-ai-marketplace/plugins/wigley/scripts/factory/{tracks,session_scrub,cases}.py` except `session_scrub.py`'s prompt text "attention for what it notices" (the verb) at ~246
- `grep -nI "notice\|Notice\|decided_overruled" wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_{tracks,cases,session_scrub,graders}.py` except the old-saved-file row in `test_later_override`
Commit:    one commit for the group: "factory tracks: drop the Decided-notice overrule signal and notice records; engagement fixtures use answer notes"

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| 07 removes `DECIDED_BADGE`, `NoticeComment`, `Notice`, `load_notices`, `notice_comments`, `_record_notices` from `retro/picks.py` | plan | sibling | holds | `07-retro-scripts.md` Produces names all six |
| 07 stops counting a notice comment toward engagement; units are one per answer with notes plus the form note once per form, `ENGAGED_MIN_OTHERS` stays 2 | plan | sibling | holds | `07-retro-scripts.md` Decisions, Engagement bullet |
| `picks.load_picks`, `picks.Pick`, `picks.SETTLE_AUDIT`, `picks.BLIND`, `picks.QUESTION`, `picks.FINDING` exist and stay | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 49–54, 79, 147; 07 removes none of them |
| `picks.Pick` carries `engaged`, `created`, `session_id`, `title`, `chosen`, `final_pick`, `kind_of_item`, `probe`, `settle_audit`, `dont_ask`, `notes`, `not_applicable`, `arm`, `kind` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 79–101 |
| An answer's non-empty `notes` counts as one engagement unit | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 281–284: one unit per user item with notes, but only for an answer whose index is within the questions sent (`_items` 378–388) |
| `test_cases.py` `engagement_round` gets its second unit from "one answer with `notes: \"Fine.\"`" beside its form note | ai@main | tree | false | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_cases.py` 100–106: `engagement_round` calls `saved_round` with no questions, and `wigley-ai-marketplace/plugins/wigley/scripts/retro/picks.py` 384–385 drops an answer whose index is past the questions sent (the repeat card), so the note counts 0, the ENGAGED session holds 1 unit, and every case pick loses engagement. The round needs a question for that answer, or a second noted form |
| `test_session_scrub.py`'s engagement round (~376–382) gets its unit from an answer's `notes` "likewise" | ai@main | tree | false | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_session_scrub.py` 378–382: `saved_round("1790000000-eeee0000", SESSION_D, epoch(-60))` has no questions, so an added answer note is dropped (`retro/picks.py` 384–385); session D falls from 3 units to 2 and the noted pick `q2` is no longer engaged. Whether the test's assertions still pass was not run |
| `test_graders.py` `form(engaged=True)` can take a second question answered with `notes` and keep question 1 "answered on its recommendation and no notes" | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_graders.py` 42–58; the second answer's index 2 is within two questions, so it counts (`retro/picks.py` 384); question 2's own pick has 1 other unit and is not engaged; `wigley-ai-marketplace/plugins/wigley/scripts/factory/graders.py` 187 marks the form engaged on any engaged pick |
| `cases.py` reads no `notices`, `notice_comments` or `Notice`; its only notice-adjacent reads are `settle_audit` | ai@main | tree | holds | `git grep -i notice` on `wigley-ai-marketplace/plugins/wigley/scripts/factory/cases.py` is empty; settle reads at 60, 234 |
| No other script calls `tracks.signals` with a third positional argument | ai@main | tree | holds | `signals(` callers under `wigley-ai-marketplace/plugins/wigley/scripts` and `wigley-agents/tools`: only `wigley-ai-marketplace/plugins/wigley/scripts/factory/tracks.py` 293 and `factory/tests/test_tracks.py` 115, 130, 150, 187, 197, 223 |
| `signals(track, loaded, notices, *, since, criteria, suite)` and `counted_notices` exist; `main` passes `picks.load_notices(rounds)` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tracks.py` 61–82, 293–294 |
| `SIGNALS["attention"]` is the Produces tuple plus `decided_overruled` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tracks.py` 39–40 |
| `_attention_rows(counted, counted_notices)` holds the `decided` population and a `_grouped` row using `_no_kind`, which nothing else uses | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tracks.py` 101–116, 235–236 |
| `_later_records(loaded, loaded_notices)` adds `(created, None)` per commented notice; `_has_later_override` has a `chosen is None` arm and the docstring phrase "or a commented notice of that title (chosen None)" | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tracks.py` 188–207 |
| Module docstring holds "null for findings, notices and untagged questions", "Every pick and notice row", "every loaded pick and notice" | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tracks.py` 7, 12, 13–14 (the last phrase spans a line break) |
| `session_scrub.py` holds `FIRST_PASS_DONE` with the Decided-notice wording, the `--wider` help naming the weekly review's notice, `FIRST_PASS_MAX`, `DONT_ASK_KIND`, and the verb "notices" at ~246 | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/session_scrub.py` 105, 144, 217, 246, 1558–1560; no other "notice" hit, so the Done-when grep leaves only 246 |
| Tests read `session_scrub.FIRST_PASS_DONE` as the constant, not the literal | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_session_scrub.py` 435, 437, 647 |
| `test_tracks.py` has the `notice()` helper, `saved_round`'s `notices`/`notice_comments` params, `test_attention_rows`' notices list and `decided_overruled` row, the `a later commented Decided notice` row with its notice branch, `load_notices` calls, `[]`-style calls and the docstring phrases | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_tracks.py` 3, 8, 54–56, 73–78, 115, 130, 148–154, 170, 183–187, 197, 223 |
| `test_cases.py` and `test_session_scrub.py` `saved_round` write `args.notices` and `body.notice_comments` keys | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_cases.py` 90–91; `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_session_scrub.py` 155–156 |
| `test_graders.py` `form` holds the notices list, `notice_comments` key and engaged-branch notice comment, with the docstring naming "a notice comment" | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_graders.py` 43–58 |
| The factory suite runs as `(cd …/scripts/factory && python3 -m unittest discover)` | ai@main | tree | holds | `wigley-ai-marketplace/AGENTS.md` 112; `factory/tests/__init__.py` exists |
| 09 leaves `test_tracks.py`, `test_cases.py`, `test_session_scrub.py`, `test_graders.py` to this task | plan | sibling | holds | `09-ai-factory.md` Done when: "which 12 owns"; `07-retro-scripts.md` Decisions still names them "task 09's files" (stale wording in 07, not in 12) |

## Proof
