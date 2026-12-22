# 01 — decision show --not-kind

Status: done
Type: Task
Rung: standard · default
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):  modify `wigley-agents/tools/decision/decision` · test `wigley-agents/tools/decision/tests/test_decision.py`
Trees:     ai@dedupe-pinned-decisions
Consumes:  none
Produces:  `decision show <domain> --not-kind <kind>`: drops the records of that kind; `--kind` and `--not-kind` are a
           mutually exclusive argparse group, each with `choices=list(KIND_INTERVAL_DAYS)`
Decisions: the filter sits in `run_show` beside the `--kind` filter (`record.decide["kind"] != args.not_kind`), so
           it combines with `--own`, `--passed-down`, `--scope`, `--anchor`, `--qualified`, `--brief` and `--json`
           like every other flag · help text: "drop records of this kind"
GIVEN a domain with one process and one design record WHEN `show <d> --not-kind process --brief` runs THEN only the
design record prints
GIVEN both `--kind` and `--not-kind` WHEN `show` runs THEN argparse refuses with exit 2
Tests:     add rows to the existing `show` filter and refusal tests in `test_decision.py` (the refusal table at
           "show with an unknown kind" takes `--kind design --not-kind process` and `--not-kind vibe`); a show test
           asserts the design record's line prints and the process record's does not
Done when: `python3 -m unittest discover -s wigley-agents/tools/decision/tests` passes
Commit:    one commit for the group, in the ai worktree

## Proof

Commit 8d00e2e63 · proof: diff read; decision unittest suite OK · concerns: README line 88 planned mark now stale (task 05)
