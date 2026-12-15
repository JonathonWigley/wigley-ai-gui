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
- **Engagement fixtures.** Fixtures that reached a form's second engagement text unit through a notice comment get it from an answer's `notes` instead, and drop `args.notices` and `body.notice_comments` keys entirely (saved round files after 02 hold neither): `test_cases.py` `engagement_round` sets one answer with `notes: "Fine."` beside its form note (its `saved_round` drops the two keys); `test_session_scrub.py`'s engagement round at ~376-382 likewise (its `saved_round` drops the two keys); `test_graders.py` `form(engaged=True)` keeps `note: "Read these."` and puts its second unit in a second answered question's `notes` or the answer's own `notes` — whichever keeps the question "answered on its recommendation and no notes" that the helper's docstring promises: add a second question `{"summary": "Other", "choices": ["a", "b"], "recommend": 1, "kind": "scope"}` answered `{"index": 2, "choice": 1, …, "notes": "Fine by me."}` only when `engaged`. Its docstring reads "Engaged, it carries a form note and a second question's answer note, the two other text units …". If 07's engagement rule counts units differently than one per form note and one per answer note, follow 07's `picks.py` and record the deviation in Proof.

Claims this task rests on (premise check reads each, against 07's planned picks.py and today's tree):
- `picks.Pick` keeps `engaged`, `created`, `session_id`, `title`, `chosen`, `final_pick`, `kind_of_item`, `probe`, `settle_audit`, `dont_ask`, `notes`, `not_applicable`, `arm`, `kind` (`retro/picks.py` `class Pick`).
- An answer's non-empty `notes` counts as one engagement text unit in `picks.py` (find the engagement count in `retro/picks.py`).
- `cases.py` reads no `notices`, `notice_comments` or `Notice` (grep).
- No other script calls `tracks.signals` with a third positional argument (grep `signals(` under `wigley-ai-marketplace/plugins/wigley/scripts` and `wigley-agents/tools`).

GIVEN attention picks and no notices WHEN `signals("attention", loaded)` runs THEN no row has signal `decided_overruled`
GIVEN a format-probed pick and, in the same session later, only a saved form with a commented notice WHEN `signals("format", …)` runs THEN `later_override` counts 0 for it
GIVEN the engagement fixtures rewritten WHEN the case, scrub and grader tests run THEN their picks are engaged as before

Tests:
- `test_tracks.py`: delete the `notice()` helper; `saved_round` drops its `notices` and `notice_comments` parameters and keys; `test_attention_rows` drops its `notices` list and the expected `("decided_overruled", None, None)` row, calling `tracks.signals("attention", built)`; `test_later_override` deletes the row `a later commented Decided notice` and the `notice` branch; `test_later_override` and `test_later_override_skips_unanswered_questions` call `tracks.signals("format", picks.load_picks(folder))`; every other `tracks.signals(…, [])`-style call drops its notices argument; the module docstring drops "decided_overruled counts only Decided notices" and "and notice". The CLI tests stay.
- `test_cases.py`: `saved_round` and `engagement_round` per Decisions; every case that relied on `engagement_round` still passes unchanged.
- `test_session_scrub.py`: `saved_round` and the engagement round in `test_filter_skips_picks_task_08_cuts_and_appends_new_marks_only` per Decisions; any assertion on the old `FIRST_PASS_DONE` text reads the constant (`session_scrub.FIRST_PASS_DONE`), not the literal.
- `test_graders.py`: `form` per Decisions.

Done when: from the ai repo root (the run's worktree), `(cd wigley-ai-marketplace/plugins/wigley/scripts/factory && python3 -m unittest discover)` passes whole (09 and 07 have landed), and these print nothing:
- `grep -nI "notice\|decided_overruled" wigley-ai-marketplace/plugins/wigley/scripts/factory/{tracks,session_scrub,cases}.py` except `session_scrub.py`'s prompt text "attention for what it notices" (the verb) at ~246
- `grep -nI "notice\|Notice\|decided_overruled" wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_{tracks,cases,session_scrub,graders}.py`
Commit:    one commit for the group: "factory tracks: drop the Decided-notice overrule signal and notice records; engagement fixtures use answer notes"

## Premises

## Proof
