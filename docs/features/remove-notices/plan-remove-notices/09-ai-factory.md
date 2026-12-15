# 09 — ai factory: auto tier, no notice queue or counts

Status: not started
Type: Batch
Rung: hard · changes the ledger's stored tier, a CLI flag, the `queued` output, the measures row shape and report contract A that 05 consumes, with legacy ledger values read through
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
- **Report.** `report.py` drops `reviewed_keys`, `notice_reason`, the `is_notice` flag of `candidate_entry`/`candidate_card`/`queued_card` (a candidate's `memory_review` is always computed; `is_stale` always reads `draft_status`), and the `queue` and `notice_reason` keys of each candidate. `run_entry` prints `"offered": {"card": row["offered"]["card"]}`, so an old row's `notice` count never reaches the app. The schema string stays `factory.report/2` (05 reads a report with extra or missing notice keys either way). The module docstring loses "a `reviewed.md` that `queued` would refuse".
- **End lines.** A factory run's end line drops its `notices` count. No script in `scripts/factory/` builds or parses that end line (grep `notices` there finds none at plan time): the run's counts reach a script only as the `measures add --json` row above, whose `offered`/`approved` now refuse a `notice` key, and the end-line text itself lives in the factory prompts, which doc writers own. The tier name the docs give is `auto`; after this task a ledger's stored `notice` reads as `auto`, and a manifest saying `notice` is refused, since every manifest changes here. This task edits no `prompt.md`, `README.md` or skill file.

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
- `test_registry.py`: fixtures use `"auto"`; `test_a_bad_manifest_raises_naming_its_file_and_problem` gains a `"tier": "notice"` row expecting the refusal; `test_review_queue_read` drops `reviewed.md` from the colliding names.
- `test_doc_health.py`: `ALL_KINDS` uses `"auto"`; `test_each_failure_line_is_a_notice_on_an_openable_path` → `test_each_failure_line_is_an_auto_fact_fix_on_an_openable_path`, asserting `("fact-fix", "auto")`; `test_a_version_or_settings_change_asks_for_a_recheck` swaps its tier.
- `test_retro_manifest.py`: `PINNED_KINDS` reads `"auto"` for hook, lint, script, skill, fact-fix and stale.

Done when: from the ai repo root (the run's worktree of `/Users/jonathonwigley/Documents/ai`), `(cd wigley-ai-marketplace/plugins/wigley/scripts/factory && python3 -m unittest discover)` passes apart from failures in `test_tracks.py`, `test_cases.py`, `test_session_scrub.py` and `test_graders.py`, which 12 owns (07 may land first and break them until 12), and these print nothing:
- `grep -n '"notice"' wigley-agents/factories/*/factory.json`
- `grep -nI "notice\|NOTICE\|reviewed" wigley-ai-marketplace/plugins/wigley/scripts/factory/{ledger,registry,report,doc_health}.py` except the `LEGACY_AUTO = "notice"` line and its comment
- `grep -nI "notice\|reviewed" wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_{ledger,report,registry,doc_health,retro_manifest}.py` except the legacy-tier test's `tier: notice` fixture
The marketplace's five checks, run from `wigley-ai-marketplace/` (`python3 scripts/check_manifests.py`, `--against origin/main`, `check_pointers.py`, `check_roles.py`, `claude plugin validate .`) pass. Prompt and README text naming `--tier notice`, `review --clear` or `notices` counts is the doc writers'.
Commit:    one commit for the group: "factory: rename the notice tier to auto, drop the notice queue, reviewed.md and notice counts"

## Premises

## Proof
