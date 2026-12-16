# 01 — decision search and the shared word ranking

Status: not started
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
- modify `wigley-agents/tools/research/README.md` (only where it states where the ranking lives)
Trees:     ai@main
Consumes:  none
Produces:  CLI `decision search <domain> <words>… [--limit <n>] [--brief | --json]`, as `tools/decision/README.md`
           § Commands states it (commit `1e048f2c3`)
           `word_search.py`: `STOPWORDS`, `words_of`, `stem`, `query_words`, `query_stems`, `stem_hits`, `hit_indices`,
           `ranked_hits`, `matched_words`, `SCORE_DECIMALS`, moved from `research/research` unchanged
Decisions:
- Move the word-search functions and their constants from `research/research` (search for `def query_words` and
  `def ranked_hits`; the constants `STOPWORDS`, `STEM_SUFFIXES`, `STEM_MIN_LETTERS`, `SCORE_DECIMALS`, `VOWELS`,
  `WORD_PATTERN` and the doubled-consonant helpers they need) into `word_search.py`. `research` imports them through
  `sys.path`, as it imports `store-git` (search `store-git` in `research/research`). Keep each function's behaviour
  byte for byte. `research search` output must not change.
- `decision search` reads the same record set `show <domain>` prints (passed-down records first, then own active and
  open). It ranks with `ranked_hits` over each record's texts: key, decision text, why. The tie order is the record's
  index in `show` order.
- `--limit` default 10; 0 keeps all. Output forms: none = each record's `ACTIVE.md` block as `show` prints it;
  `--brief` = the `show --brief` line; `--json` = a JSON array, each element the record's `show --json` object plus
  `matched` (list of query words hit, `matched_words`) and `score` (rounded to `SCORE_DECIMALS`).
- No query word left after `query_words` drops stopwords: exit 2 with a usage error on stderr. No hit: print nothing
  (`[]` for `--json`), exit 0. An unknown domain: the same refusal `show` gives.
- `search` is a read: it takes no lock, as `show` takes none.
- `word-search/README.md` states the module's purpose and its importers (research, decision), with a Contents list.
GIVEN the managers domain WHEN `decision search managers form answer notes --brief --limit 3` runs THEN it prints at
most 3 brief lines and the first holds `[forms.answer-in-form]` (measured at plan time, re-verify against the live
ledger in the test's own fixture instead)
Tests:
- `test_word_search.py`: one table test of `ranked_hits` order (a rare word outranks a common one; ties keep
  `tie_order`), moved from research's tests if a test of it exists there.
- `test_decision.py`: `test_search_ranks_records_by_rarer_word` (fixture ledger, 3 records); `test_search_limit_and_json_fields`
  (`--limit 1 --json` returns one object with `matched` and `score`); `test_search_no_hit_prints_nothing_exit_0`;
  `test_search_only_stopwords_exits_2`; `test_search_includes_passed_down_records` (ancestor record found under its
  qualified id).
- research's existing search tests pass unchanged.
Done when: `python3 -m pytest wigley-agents/tools/word-search wigley-agents/tools/decision wigley-agents/tools/research -q`
passes; `decision search --help` lists the flags above.
Commit:    one commit in ai: "decision: search records by word, ranked as research search ranks (shared word_search
module)"

## Premises

## Proof
