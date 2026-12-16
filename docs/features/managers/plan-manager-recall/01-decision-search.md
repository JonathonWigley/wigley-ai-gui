# 01 — decision search and the shared word ranking

Status: done
Type: Batch
Rung: hard · adds the CLI contract that 04 consumes and moves a shared module out of `research`
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- create `wigley-agents/tools/word-search/word_search.py`
- create `wigley-agents/tools/word-search/README.md`
- test `wigley-agents/tools/word-search/tests/test_word_search.py`
- modify `wigley-agents/tools/research/research`
- modify `wigley-agents/tools/decision/decision`
- test `wigley-agents/tools/decision/tests/test_decision.py`
- modify `wigley-agents/tools/research/README.md` (§ Search gains one line: the ranking lives in the word-search module)
Trees:     ai@main
Consumes:  none
Produces:  CLI `decision search <domain> <words>… [--limit <n>] [--brief | --json]`, as `tools/decision/README.md`
           § Commands states it (commit `1e048f2c3`)
           `word_search.py`: `STOPWORDS`, `words_of`, `stem`, `query_words`, `query_stems`, `stem_hits`, `hit_indices`,
           `ranked_hits`, `matched_words`, `hit_json`, `SCORE_DECIMALS`, moved from `research/research` unchanged
Decisions:
- Move the word-search functions and their constants from `research/research` (search for `def query_words`,
  `def ranked_hits` and `def hit_json`; the constants `STOPWORDS`, `STEM_SUFFIXES`, `STEM_MIN_LETTERS`,
  `SCORE_DECIMALS`, `VOWELS`, `WORD_PATTERN` and `UNDOUBLED_CONSONANTS`, which `stem` reads) into `word_search.py`.
  `hit_json` moves too, so `decision` and `research` print one `matched`/`score` shape. Keep each function's
  behaviour byte for byte. `research search` output must not change.
- `research` puts `tools/word-search` on `sys.path`, as `load_store_git` in `research/research` does for
  `store-git`, and imports the moved names into its own namespace with `from word_search import …`. Its
  tests call `research.stem`, so the names must resolve on the `research` module. `research` keeps `id_order`, its
  `tie_order` closures and every other function that is not in the move list. `import math` goes with `ranked_hits`
  when `research` no longer uses it.
- `decision search` reads the same record set `show <domain>` prints (`shown_records`: passed-down records first, then
  own active and open). It ranks with `ranked_hits` over each record's texts, in this order: `record.key`,
  `record.decision` (the settle's decision when settled, else the decide's: the `Record.decision` property),
  `record.decide["why"]`. `record.words` is not searched. The raw key is searched, so `words_of` splits
  `forms.answer-in-form` into its words.
- The ranking set N is every record `shown_records` returns. `--limit` cuts after ranking, so a word's weight does not
  change with `--limit`. The tie order is the record's index in `shown_records` order.
- `--limit` default 10; 0 keeps all; a negative value is a usage error (exit 2). `--brief` and `--json` sit in one
  `add_mutually_exclusive_group`, as `show`'s do. Output forms: none = each record's `ACTIVE.md` block as `show`
  prints it; `--brief` = the `show --brief` line; `--json` = a JSON array, each element the record's `show --json`
  object merged with `hit_json`'s `matched` and `score`.
- No query word left after `query_words` drops stopwords: exit 2 through `InputError`. No hit: print nothing (`[]` for
  `--json`), exit 0. An unknown domain: the same refusal `show` gives (exit 2). An alias domain name resolves as for
  every command with a `domain` argument; a passed-down record prints under its qualified id (`managers/D1`).
- `search` is a read: it takes no lock, as `show` takes none.
- `word-search/README.md` states the module's purpose and its importers (research, decision), with a Contents list.
  No other doc lists the `tools/` modules (`store-git` is named only by the docs that use it), so no index gains a
  line.
GIVEN a fixture domain holding `forms.answer-in-form` and two unrelated records WHEN `decision search <domain> form
answer notes --brief --limit 3` runs THEN the first brief line holds `[forms.answer-in-form]`
Tests (all `unittest`, as the tools' suites are; pytest is not installed):
- `test_word_search.py`: one table test of `ranked_hits` and `hit_json` over 3 items (`"zebra memory store"`,
  `"memory store"`, `"memory"`) and the query `zebra memory`: the zebra item ranks first; the other two keep
  `tie_order`; the scores the implementer computes and writes into the table are asserted exactly.
- `test_decision.py`, over `DECISION_DOMAINS_ROOT` fixtures:
  - `test_search_ranks_records_by_rarer_word` (the GIVEN above, exact brief lines)
  - `test_search_limit_and_json_fields` (`--limit 1 --json` returns one object with `matched` and `score`)
  - `test_search_default_limit_and_zero` (12 matching records: 10 by default, 12 with `--limit 0`; `--limit -1`
    exits 2)
  - `test_search_output_forms` (no flag prints the `show` block; `--brief` the `show --brief` line)
  - `test_search_ties_keep_show_order`
  - `test_search_no_hit_prints_nothing_exit_0`
  - `test_search_only_stopwords_exits_2` (assert the exit code, not argparse's text)
  - `test_search_unknown_domain_exits_2`
  - `test_search_words_after_double_dash` (`search <domain> -- --force memory` searches both words; 04 passes `--`)
  - `test_search_finds_open_record`
  - `test_search_includes_passed_down_records` (ancestor record found under its qualified id)
- research's existing tests pass unchanged.
Done when: `python3 -m unittest discover -s wigley-agents/tools/word-search/tests`, `… -s
wigley-agents/tools/decision/tests` and `… -s wigley-agents/tools/research/tests` pass; `decision search --help` lists
the flags above.
Commit:    one commit in ai: "decision: search records by word, ranked as research search ranks (shared word_search
module)"

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `research/research` defines `words_of`, `stem`, `query_words`, `query_stems`, `stem_hits`, `hit_indices`, `ranked_hits`, `matched_words` | ai@main | tree | holds | `wigley-agents/tools/research/research` 1605–1671 |
| `research/research` defines the constants `STOPWORDS`, `STEM_SUFFIXES`, `STEM_MIN_LETTERS`, `SCORE_DECIMALS`, `VOWELS`, `WORD_PATTERN` | ai@main | tree | holds | `wigley-agents/tools/research/research` 33–45 |
| `stem` needs the constant `UNDOUBLED_CONSONANTS`, which moves with it (task corrected from "doubled-consonant helpers") | ai@main | tree | holds | `wigley-agents/tools/research/research` 46, 1619–1621 |
| `research` imports `store-git` through `sys.path` (the pattern to copy) | ai@main | tree | holds | `wigley-agents/tools/research/research` 928–936: `load_store_git` inserts `../store-git` into `sys.path` lazily, so `hook` runs without it (`wigley-agents/tools/research/README.md` 22, 144); `domain_tree` 939–945 does the same for `domains` |
| `research search` output depends only on the moved functions, so it can stay unchanged | ai@main | tree | holds | `wigley-agents/tools/research/research` 1720–1745: `ranked_findings`, `ranked_reports`, `run_search`, `hit_json` call the moved names; no other caller outside 1605–1745 |
| `decision show <domain>` prints passed-down ancestor records first, then own active and open | ai@main | tree | holds | `wigley-agents/tools/decision/decision` 838–846 `shown_records` |
| A record carries key, decision text and why | ai@main | tree | holds | `wigley-agents/tools/decision/decision` 75, 128, 412 (`record.key`, `record.decision`, `record.decide["why"]`) |
| `show` prints a record as its `ACTIVE.md` block, `--brief` as the brief line, `--json` as a JSON object per record | ai@main | tree | holds | `wigley-agents/tools/decision/decision` 864–880 (`record_block`, `brief_line`, `record_json` 444–454); `--brief`/`--json` are a mutually exclusive group 1247–1249 |
| An unknown domain gets the refusal `show` gives | ai@main | tree | holds | `wigley-agents/tools/decision/decision` 253–257, 1359–1370: `main` resolves any `args.domain` and exits 2, so a `search` subparser with a `domain` positional gets it for free |
| `show` takes no lock | ai@main | tree | holds | `wigley-agents/tools/decision/decision` 834–880: `read_records` and `run_show` take no lock; only writes call `locked_tree` |
| An ancestor's record shows under its qualified id `<domain>/<id>` | ai@main | tree | holds | `wigley-agents/tools/decision/decision` 371–372 `shown_id` |
| `tools/decision/README.md` § Commands states the `decision search` contract at `1e048f2c3` | ai@main | tree | holds | `wigley-agents/tools/decision/README.md` 87: flags, ranking, default 10, output forms and no-hit exit 0 match the task; the README omits the stopwords-only exit 2 |
| `tools/research/README.md` § Search describes the ranking and gains one line naming `tools/word-search` (task corrected: an added line, not a changed one) | ai@main | tree | holds | `wigley-agents/tools/research/README.md` 99–109 |
| research's tests hold a direct test of `ranked_hits` to move | ai@main | tree | holds | `wigley-agents/tools/research/tests/test_research.py` 734–869: search is tested only through the CLI, with no direct `ranked_hits` test. The task's "if one exists" condition is false, so `test_word_search.py` writes a new test |
| The store-git README shows the shared-module pattern | ai@main | tree | holds | `wigley-agents/tools/store-git/README.md` 1–20 and § Callers |
| `decision search managers form answer notes --brief --limit 3` puts `[forms.answer-in-form]` first | ai@main | tree | holds | `wigley-agents/domains/managers/decisions.jsonl` 55 (D45); the planned ranking was simulated over the live `managers` ledger with the committed functions (47 records, 29 hits): D45 first, score 3.733 |
| `python3 -m unittest discover -s <tool>/tests` runs each tool's tests (Done when, corrected from pytest) | ai@main | tree | holds | `wigley-agents/tools/research/README.md` 166, `wigley-agents/tools/decision/README.md` 472 |

## Proof

Commit ai 64b1e4b51 · proof: diff read: Produces present (search subcommand, word_search names); research --help and a live decision search over managers run; tests written, run at the test gate · concerns: research now imports word_search at module load, so hook fails if tools/word-search is missing (README lines 22/144 promise hook needs no shared module); verify-gates.py names still resolve
