# 09 — ai factory: auto tier, no notice queue or counts

Status: done
Type: Batch
Rung: deep · crosses ai to app through stored ledger and report data formats: the ledger's stored tier, a CLI flag, the `queued` output, the measures row shape and report contract A that 05 consumes, with legacy ledger values read through
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-agents/factories/agent-eval-watch/factory.json`
- modify `wigley-agents/factories/agent-learning-watch/factory.json`
- modify `wigley-agents/factories/agent-security-watch/factory.json`
- modify `wigley-agents/factories/always-on-architecture-watch/factory.json`
- modify `wigley-agents/factories/best-practices-watch/factory.json`
- modify `wigley-agents/factories/context-memory-watch/factory.json`
- modify `wigley-agents/factories/harness-watch/factory.json`
- modify `wigley-agents/factories/manager-practice-watch/factory.json`
- modify `wigley-agents/factories/planning-execution-watch/factory.json`
- modify `wigley-agents/factories/software-factory-watch/factory.json`
- modify `wigley-agents/factories/attention-track/factory.json`
- modify `wigley-agents/factories/content-track/factory.json`
- modify `wigley-agents/factories/format-track/factory.json`
- modify `wigley-agents/factories/recommendation-track/factory.json`
- modify `wigley-agents/factories/retro/factory.json`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/factory/registry.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/factory/report.py`
- modify `wigley-ai-marketplace/plugins/wigley/scripts/factory/doc_health.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_ledger.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_report.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_registry.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_doc_health.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_retro_manifest.py`

Trees:     ai@main
Consumes:  nothing from another task. 05 consumes this task's report shape; the two agree through this document and 05's Consumes line.
Produces:  in `ledger.py`: `AUTO = "auto"` (replaces `NOTICE = "notice"`), `LEGACY_AUTO = "notice"`;
           `def tier(candidate: dict, kinds: dict) -> str` returning `AUTO` for a stored `tier: notice`;
           `def queued(root: Path, kinds: dict) -> list` (the `reviewed` parameter goes), listing carded candidates only, each object without a `queue` key;
           `MEASURE_COUNTS = {"offered": (CARD,), "approved": (CARD,), "signals": SIGNAL_RESULTS}`;
           CLI `commit … --tier auto` and `reject … --tier auto` (`choices=(AUTO,)`).
           In `registry.py`: `TIERS = ("auto", "card")`.
           Report contract A (`report.py report`, schema string unchanged `factory.report/2`): each candidate object holds exactly `slug, title, kind, severity, status, sessions, draft, commit, card, memory_review`; each run's `offered` is `{"card": <int>}`.

Decisions:
- **Tier rename.** Every `"tier": "notice"` in the 15 manifests above becomes `"tier": "auto"` (20 kind lines; `decisions-review` and `message-hill-climb` hold none). `registry.TIERS` becomes `("auto", "card")`, so a manifest still saying `notice` is refused like any unknown tier; the refusal text reads `{"needs": <int 1 or more>, "tier": "auto" or "card"}`. `doc_health.CHECKS` maps `stale` and `pointer` to tier `"auto"`.
- **Ledger lines already written read as auto.** Candidate files stamped `tier: notice` stay on disk unchanged (ledgers are history, plan.md § Out of scope). `ledger.tier()` is the one reader of the stored field: it returns `AUTO` when the field is `LEGACY_AUTO`, so INDEX, `ripe`, `commit_refusal` and every printed `tier` show `auto`. New stamps write `tier: auto`. Nothing rewrites old files.
- **CLI flag.** `--tier notice` on `commit` and `reject` becomes `--tier auto`, same rules (`commit_refusal` refuses a watching candidate whose tier is not `AUTO`). Help and refusal texts say `auto-tier` / `--tier auto` where they said `notice-tier` / `--tier notice`. The `notice` parameter of `close`, `commit_refusal` and `commit` is renamed `unattended`.
- **The notice queue goes.** `queued()` lists the carded candidates only, as now, and drops the `"queue"` key from each object; the second loop listing stamped committed/promoted/rejected candidates goes. With it go `notice_key`, `read_reviewed`, `listed_keys`, `clear_reviewed`, `_NOTICE_KEY`, `REVIEWED`, the `review` subcommand (and `"review"` in `KINDS_COMMANDS`), the `reviewed.md` line in the module docstring's layout, and `"reviewed.md"` in `registry.LEDGER_WRITTEN_FILES`. `reviewed.md` files already on disk are left alone; nothing reads them. The last review date the report needs comes from measures rows with `source: review` (`report.last_review_date`), not from `reviewed.md`, so it is unaffected.
- **Measures.** `offered` and `approved` are objects of exactly `card`: `measures add` refuses `{"notice": …, "card": …}` with the existing message (`--json offered must be an object of exactly card, each an int of 0 or more`). Rows already in `measures.jsonl` keep their `notice` key; `read_measures` and `set_measure_note` never validate counts, so they read and rewrite old rows as they are.
- **Report.** `report.py` drops `reviewed_keys`, `notice_reason`, the `is_notice` flag of `candidate_entry`/`candidate_card`/`queued_card` (a candidate's `memory_review` is always computed; `is_stale` always reads `draft_status`), and the `queue` and `notice_reason` keys of each candidate. `run_entry` prints `"offered": {"card": row["offered"]["card"]}`, so an old row's `notice` count never reaches the app; a row whose `offered` is not an object with an int `card` raises `ReportRefusal` naming the measures file and the run, like every other bad ledger file, rather than a KeyError (all 15 shipped rows, the seven `*-watch` measures files and `wigley-agents/learning/measures.jsonl`, have it; `test_report`'s refusal test gains that row). The schema string stays `factory.report/2` (05 reads a report with extra or missing notice keys either way). The module docstring loses "a `reviewed.md` that `queued` would refuse".
- **End lines.** A factory run's end line drops its `notices` count. No script in `scripts/factory/` builds or parses that end line (at plan time the `notices` hits there are `queued`'s local list and help text in `ledger.py` ~1435-1443 and ~2123, removed here, and form notices in `tracks.py`, 12's): the run's counts reach a script only as the `measures add --json` row above, whose `offered`/`approved` now refuse a `notice` key, and the end-line text itself lives in the factory prompts, which doc writers own. The tier name the docs give is `auto`; after this task a ledger's stored `notice` reads as `auto`, and a manifest saying `notice` is refused, since every manifest changes here. This task edits no `prompt.md`, `README.md` or skill file.

Claims this task rests on (premise check reads each):
- `ledger.tier()` is the only reader of a candidate's stored `tier` field (grep `TIER` and `"tier"` in `scripts/factory/*.py`).
- `report.last_review_date` reads measures rows, not `reviewed.md`.
- No script outside `scripts/factory/{ledger,registry,report,doc_health}.py` reads `queued()`'s `queue` key, calls `ledger.queued` with a `reviewed` argument, or reads `reviewed.md` (grep `wigley-ai-marketplace/plugins/wigley/scripts` and `wigley-agents/tools`).
- `registry.LEDGER_WRITTEN_FILES` is read only by the `review_queue` name check at `registry.py` ~104.
- No script reads `measures.jsonl`'s `offered`/`approved` apart from `ledger.measure_row` and `report.run_entry`.

GIVEN a manifest kind `{"needs": 1, "tier": "notice"}` WHEN registry reads it THEN it raises naming `"tier": "auto" or "card"`
GIVEN a candidate file holding `tier: notice` WHEN `ledger.tier` reads it THEN it returns `auto`
GIVEN a ripe watching candidate of an `auto` kind WHEN `commit --tier auto` runs THEN it commits and stamps `tier: auto`
GIVEN a committed candidate stamped `tier: auto` WHEN `queued` runs THEN it is not listed
GIVEN `measures add` with `offered: {"notice": 1, "card": 2}` THEN it refuses; with `{"card": 2}` it writes `"offered":{"card":2}`
GIVEN a measures row written before with `offered: {"notice": 1, "card": 2}` WHEN `report` prints that run THEN its `offered` is `{"card": 2}`
GIVEN a factory with a card and a stamped committed candidate WHEN `report` prints THEN its candidates list holds only the card, with exactly the ten keys above

Tests:
- `test_ledger.py`: `KINDS` uses `"auto"`; module docstring drops "queued lists as notices only what an unattended commit or reject stamped tier notice" and "review"; `test_commit_records_the_sha_and_takes_a_watching_candidate_only_unattended` and `test_commit_tier_notice_needs_a_carded_candidate_with_its_trial` (rename `test_commit_tier_auto_needs_a_carded_candidate_with_its_trial`) pass `--tier auto` and assert `tier: auto`; `test_a_reopened_notice_cut_loses_its_tier` → `test_a_reopened_auto_cut_loses_its_tier`; delete `test_queued_lists_cards_then_unreviewed_notices_until_review_clear` and add `test_queued_lists_carded_candidates_only` (a carded, a committed `tier: auto` and an archived rejected `tier: auto` candidate: only the carded one is listed, its object has no `queue` key); add `test_a_stored_notice_tier_reads_as_auto` (a candidate file with `tier: notice` → `ledger.tier` returns `auto`, and `index` shows `auto`); `test_measures_add_fills_date_run_and_factory_and_refuses_a_bad_row` uses `{"card": …}` objects, expects the written line `'"offered":{"card":2},"approved":{"card":0}'`, and its bad rows include `{"offered": {"notice": 1, "card": 0}}`; `test_needs_and_tier_come_from_the_manifest_that_names_the_root`, `test_a_kind_the_manifest_lacks_is_refused_and_left_out_of_ripe`, `test_measures_refuses_a_file_it_cannot_read_and_writes_nothing` and `test_merge` swap `notice` for `auto` wherever they write or assert the tier. `test_every_command_refuses_to_run_without_root` drops `review` from its command list.
- `test_report.py`: `notice_fields()` helper goes or becomes an auto-tier committed candidate that must not be listed; `test_the_report_is_schema_2_and_lists_exactly_the_candidate_keys` expects one candidate and the ten keys; `test_candidates_follow_queued_order_with_title_headline_problem_and_sessions` drops its notice; delete `test_a_notice_carries_its_reason` and `test_a_notice_carries_no_memory_review_and_runs_no_decision_show`; `test_each_factory_carries_its_task_kind_weeks_report_and_runs` asserts `offered` `{"card": n}` and adds a row of an old `{notice, card}` measures line printed as `{"card": n}`; `test_card_command_renders_the_card_and_refuses_what_it_cannot_find` drops its notice cases; `test_report_refuses_an_invalid_manifest_a_bad_reviewed_file_or_a_bad_measures_file` → `test_report_refuses_an_invalid_manifest_or_a_bad_measures_file`, its `reviewed.md` case deleted.
- `test_registry.py`: fixtures use `"auto"`; `test_a_bad_manifest_raises_naming_its_file_and_problem` gains a `"tier": "notice"` row expecting the refusal. No collision row names `reviewed.md` today, so dropping it from `LEDGER_WRITTEN_FILES` needs no test change.
- `test_doc_health.py`: `ALL_KINDS` uses `"auto"`; `test_each_failure_line_is_a_notice_on_an_openable_path` → `test_each_failure_line_is_an_auto_fact_fix_on_an_openable_path`, asserting `("fact-fix", "auto")`; `test_a_version_or_settings_change_asks_for_a_recheck` swaps its tier.
- `test_retro_manifest.py`: `PINNED_KINDS` reads `"auto"` for hook, lint, script, skill, fact-fix and stale.
- Also caught by the Done-when greps: `test_doc_health.py`'s module docstring (~5, "become notices") names the auto
  tier; `test_report.py` `KINDS` (~28) reads `"tier": "auto"`; `test_report.py`'s "committed notice whose draft reads
  stale" case (~439) names an auto-tier candidate.

Done when: from the ai repo root (the run's worktree of `/Users/jonathonwigley/Documents/ai`), `(cd wigley-ai-marketplace/plugins/wigley/scripts/factory && python3 -m unittest discover)` passes apart from failures in `test_tracks.py`, `test_cases.py`, `test_session_scrub.py` and `test_graders.py`, which 12 owns (07 may land first and break them until 12), and these print nothing:
- `grep -n '"notice"' wigley-agents/factories/*/factory.json`
- `grep -nI "notice\|NOTICE\|reviewed" wigley-ai-marketplace/plugins/wigley/scripts/factory/{ledger,registry,report,doc_health}.py` except the `LEGACY_AUTO = "notice"` line and its comment
- `grep -nI "notice\|reviewed" wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_{ledger,report,registry,doc_health,retro_manifest}.py` except the legacy-tier test's `tier: notice` fixture
The marketplace's five checks, run from `wigley-ai-marketplace/` (`python3 scripts/check_manifests.py`, `--against origin/main`, `check_pointers.py`, `check_roles.py`, `claude plugin validate .`) pass. Prompt and README text naming `--tier notice`, `review --clear` or `notices` counts is the doc writers'.
Commit:    one commit for the group: "factory: rename the notice tier to auto, drop the notice queue, reviewed.md and notice counts"

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| The 15 named manifests hold every `"tier": "notice"`, 20 kind lines; `decisions-review` and `message-hill-climb` hold none | ai@main | tree | holds | `git grep '"notice"'` over `wigley-agents/factories/*/factory.json` at 7195a65a2: 20 lines in exactly the 15 listed manifests (10 watches and 4 tracks 1 each, `retro` 6); `review/` has no factory.json |
| `ledger.NOTICE = "notice"` and `CARD = "card"` exist | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py` 67–68 |
| `ledger.tier(candidate, kinds) -> str` exists and reads the stored `tier` field first | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py` 342–345 |
| `ledger.tier()` is the only reader of a candidate's stored `tier` field | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py` 1438: `queued`'s notice loop reads `fields.get(TIER)` directly, and this task deletes that loop; every other `TIER` use is `set_field`/`remove_field` (879, 941, 1006, 1270–1272, 1323–1325, 1349); no script outside `ledger.py` under `scripts/` or `wigley-agents/tools` reads a candidate's `tier` (`registry.py` 114 and `doc_health.py` 98 read manifest kinds and findings) |
| `queued(root, kinds, reviewed)` lists cards with `"queue": CARD`, then a second loop of stamped committed/promoted/rejected notices | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py` 1420–1451 |
| `notice_key`, `read_reviewed`, `listed_keys`, `clear_reviewed`, `_NOTICE_KEY`, `REVIEWED` exist | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py` 143, 144, 1394, 1399, 1454, 1476 |
| The `review` subcommand exists and `"review"` is in `KINDS_COMMANDS` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py` 158, 2126–2127, 2266–2268 |
| The module docstring's layout holds a `reviewed.md` line | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py` 21–22 |
| `MEASURE_COUNTS` has `offered`/`approved` of `(NOTICE, CARD)`, and `measure_row`'s refusal reads `--json offered must be an object of exactly card, each an int of 0 or more` once the parts are `(CARD,)` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py` 152, 1510–1513 (`' and '.join(parts)`) |
| `read_measures` and `set_measure_note` never validate counts | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py` 1528–1590: JSON-object checks only; `measure_note_refusal` likewise |
| `close`, `commit_refusal` and `commit` take a `notice` parameter; `commit_refusal` refuses a watching candidate whose tier is not `NOTICE` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py` 1261, 1275, 1297, 1308 |
| CLI `commit` and `reject` take `--tier` with `choices=(NOTICE,)`; help and refusals say `notice-tier` / `--tier notice` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py` 2095–2107, 1293–1301, 2263, 2342, 2345 |
| `registry.TIERS = ("notice", "card")` with refusal text `"tier": "notice" or "card"` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/registry.py` 27, 114–115 |
| `registry.LEDGER_WRITTEN_FILES` holds `"reviewed.md"` and is read only by the `review_queue` name check at ~104 | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/registry.py` 25, 104; no other reader under `scripts/` or `wigley-agents/tools` |
| `doc_health.CHECKS` maps `stale` and `pointer` to tier `"notice"` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/doc_health.py` 57–58 |
| `report.py` has `reviewed_keys`, `notice_reason`, an `is_notice` flag on `candidate_entry`/`candidate_card`/`queued_card`, `memory_review` computed only when not a notice, and `is_stale = not is_notice and …` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/report.py` 170–175, 234–249, 359–377, 743–751 |
| A report candidate today holds the ten keys plus `queue` and `notice_reason` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/report.py` 243–249 |
| The schema string is `factory.report/2` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/report.py` 38 |
| `run_entry` prints `row["offered"]` whole today | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/report.py` 220–223 |
| `ReportRefusal` is how the report refuses a bad ledger file, naming the file | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/report.py` 104–105, 170–175, 207–212 |
| All 15 shipped measures rows — the seven `*-watch` measures files and `wigley-agents/learning/measures.jsonl` — have an `offered` object with an int `card` | ai@main | tree | holds | at 7195a65a2: `wigley-agents/factories/agent-eval-watch/ledger/measures.jsonl` 2 rows, `agent-learning-watch` 2, `best-practices-watch` 2, `context-memory-watch` 2, `harness-watch` 3, `planning-execution-watch` 2, `software-factory-watch` 1, `wigley-agents/learning/measures.jsonl` 1 (the retro ledger, `wigley-agents/factories/retro/factory.json` 4): 15 rows, every `offered` a `{notice, card}` object with an int `card` |
| `report.last_review_date` reads measures rows with `source: review`, not `reviewed.md` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/report.py` 215–217, fed by `measure_rows` at 147 and 744 |
| The report module docstring holds "a `reviewed.md` that `queued` would refuse" | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/report.py` 6 |
| No script outside the four reads `queued()`'s `queue` key, calls `ledger.queued` with `reviewed`, or reads `reviewed.md` | ai@main | tree | holds | grep of `wigley-ai-marketplace/plugins/wigley/scripts` and `wigley-agents/tools` at 7195a65a2: hits only in `ledger.py`, `report.py`, `registry.py` and the factory `README.md`; other `"queue"` hits are unity-pool and doc-trial, unrelated |
| No script reads `measures.jsonl`'s `offered`/`approved` apart from `ledger.measure_row` and `report.run_entry` | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py` 1510–1524 and `wigley-ai-marketplace/plugins/wigley/scripts/factory/report.py` 223 only; `intake` and `manager_checks/sources.py` hits are their own "offered" state |
| At plan time the `notices` hits in `scripts/factory/` are `queued`'s local list (~1435–1443), its help text (~2123) and form notices in `tracks.py`; none builds or parses a factory end line | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/ledger.py` 1435, 1442, 1443, 2123; `wigley-ai-marketplace/plugins/wigley/scripts/factory/tracks.py` 7–293; one more hit, `wigley-ai-marketplace/plugins/wigley/scripts/factory/session_scrub.py` 246, is the verb in prompt text, not an end-line count |
| `reviewed.md` files exist on disk in ledgers and stay | ai@main | tree | holds | seven `wigley-agents/factories/*-watch/ledger/reviewed.md` files at 7195a65a2 |
| `test_ledger.py` holds `KINDS` with notice tiers and the named tests: the two commit tests, `test_a_reopened_notice_cut_loses_its_tier`, `test_queued_lists_cards_then_unreviewed_notices_until_review_clear`, the measures, needs/tier, kind-lacks and measures-refuses tests, `test_merge`, and `test_every_command_refuses_to_run_without_root` with `review` in its list | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_ledger.py` 38–46, 908, 921, 1280, 1310, 1329, 1403, 1578–1591, 1611, 1682, 1743 |
| `test_ledger.py` docstring holds "queued lists as notices only what an unattended commit or reject stamped tier notice" and "review" | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_ledger.py` 15, 19–20 |
| `test_report.py` holds `notice_fields()`, `KINDS` (~28) with a notice tier, the "committed notice whose draft reads stale" case (~439), and the named tests | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_report.py` 28, 81, 226, 257, 270, 439, 501, 656, 894, 959 |
| `test_report_refuses_…`'s rows include a `reviewed.md` case to delete | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_report.py` 963–965, 980 |
| `test_registry.py` fixtures use `notice`; `test_a_bad_manifest_raises_naming_its_file_and_problem` exists | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_registry.py` 16, 111 |
| No collision row in `test_registry.py` names `reviewed.md`, so dropping it from `LEDGER_WRITTEN_FILES` needs no test change | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_registry.py` 175–176 name only `INDEX.md` / `index.md`; no line in the file names `reviewed`; `wigley-ai-marketplace/plugins/wigley/scripts/factory/registry.py` 25 lists `reviewed.md` |
| `test_doc_health.py` holds `ALL_KINDS`, `test_each_failure_line_is_a_notice_on_an_openable_path`, `test_a_version_or_settings_change_asks_for_a_recheck`, and the docstring "become notices" (~5) | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_doc_health.py` 5, 26, 147, 193; the docstring also says "is a notice" at 4, which the Done-when grep catches too |
| `test_retro_manifest.py` `PINNED_KINDS` holds `notice` for hook, lint, script, skill, fact-fix and stale | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_retro_manifest.py` 12–24, matching `wigley-agents/factories/retro/factory.json` 6–16 |
| No factory test outside the five named and 12's four reads notice or `reviewed` | ai@main | tree | holds | `git grep -l 'notice\|reviewed\|NOTICE'` over `scripts/factory/tests` lists only those nine files |
| The factory suite runs as `(cd …/scripts/factory && python3 -m unittest discover)` | ai@main | tree | holds | `wigley-ai-marketplace/AGENTS.md` 112; `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/__init__.py` exists |
| Marketplace checks exist: `check_manifests.py` (with `--against`), `check_pointers.py`, `check_roles.py` | ai@main | tree | holds | `wigley-ai-marketplace/scripts/check_manifests.py` 5; `wigley-ai-marketplace/scripts/check_pointers.py`; `wigley-ai-marketplace/scripts/check_roles.py` |
| `claude plugin validate .` validates the marketplace | world | world | unverifiable | a Claude Code CLI command; its contract is not in the tree |
| Task 05 consumes report contract A (ten candidate keys, `offered` `{"card": n}`, schema `factory.report/2`) | plan | sibling | holds | `05-app-factory.md` Consumes (30) and `plan.md` File Structure "Factory report and measures (09 writes, 05 reads)" (125–128) state the same shape |
| Failures in `test_tracks.py`, `test_cases.py`, `test_session_scrub.py`, `test_graders.py` are 12's to fix | plan | sibling | holds | `12-ai-factory-tracks.md` Files list those four tests; `plan.md` 165 "Factory tracks stop reading notices — after 07" |

## Proof

Commit a64987076 · proof: diff read: AUTO/LEGACY_AUTO, queued, MEASURE_COUNTS, TIERS, contract A present; wave 1 compile passed: py_compile, factory 367 and retro 409 unittests, doc-trial test_claude/test_evidence 78, manifest/version/roles checks · concerns: LEGACY_AUTO comment names a past name; factory README and prompts still name the notice surface (for 10)
