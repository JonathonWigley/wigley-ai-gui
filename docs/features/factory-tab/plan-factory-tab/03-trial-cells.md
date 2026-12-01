# 03 — `trial.py summary` per-case cells

Status: done
Type: Task
Rung: hard · adds the `cells` list that 04 passes into contract A
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-ai-marketplace/plugins/wigley/scripts/factory/trial.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_trial.py`

Consumes:  nothing
Produces (in `trial.py`):
- `def summary(run_folder: Path, homes: Homes) -> dict`, returning
  `{"met", "line", "cost_usd", "partial_reason", "cells"}`
- each cell `{"case": str, "model": str, "role": "improve" | "hold", "control": [k, n] | None, "treatment": [k, n] | None}`

Decisions:
- The format reference is `README.md` beside the script, § Trial adapter, `summary`, written ahead. Do not edit it.
- doc-trial's `summary.json` (`~/wigley-agents/tools/doc-trial/README.md`, the `summary.json` block) holds one cell
  per model, harness, case and arm, with `k` and `n`. It does not hold the decision's `improve` and `hold` lists, and
  neither does the run folder's `manifest.resolved.json`. The lists are in the experiment file `trial.py build` and
  `recheck` write: `<homes.suite>/experiments/<experiment>.toml`, `[decision]` `improve` and `hold`. `<experiment>` is
  `summary.json`'s `experiment` string.
- Build `cells` this way:
  1. Read the experiment file with `tomllib`. When it is missing, unreadable, does not parse, or its `[decision]`
     `improve` or `hold` is not a list of strings, `cells` is `[]`. The rest of the summary is still returned.
  2. For each case in `improve`, then each case in `hold`, in the file's order: for each model among `summary.json`
     cells of that case, sorted, write one cell. Its `role` is `improve` or `hold` as listed.
  3. `control` is `[k, n]` of the `summary.json` cell with that case, that model and `arm` equal to the decision's
     `control` (`"control"` in every experiment `trial.py` writes; read it from `[decision] control`, default
     `"control"`); `treatment` likewise with `[decision] treatment`, default `"treatment"`. An arm with no cell is `None`.
     The harness is always `claude` (`harnesses = ["claude"]`), so the harness is not a key.
  4. A case listed in the decision with no `summary.json` cell gets no row.
- `summary.json` with no `cells` key, or a `cells` value that is not a list of objects, is a `TrialError`
  (`<path>: no 'cells' field`), the same way a missing `decision` is refused today. A cell without a string `case`,
  `model` and `arm` and int `k` and `n` is a `TrialError` naming the path.
- `main` loads the homes before the `summary` branch (`homes = load_homes(config_path)` moves above it), so a config
  that does not parse makes `summary` exit 2, as it does for `build` and `recheck`.
- The module docstring's `summary` line gains `cells`.
- Only `trial.py` reads doc-trial files (plan.md, Boundary rules). `report.py` (04) calls `summary` in process.

GIVEN a run whose experiment lists `improve = ["git-push-ask"]` and `hold = ["git-push-ask-twin"]`, and whose
`summary.json` holds control 1/8 and treatment 8/8 for `git-push-ask` on two models WHEN `summary` runs THEN `cells`
holds two `improve` rows for `git-push-ask`, models sorted, then the `hold` rows for the twin.
GIVEN the experiment file is gone WHEN `summary` runs THEN it exits 0 with `"cells": []`.
GIVEN a `summary.json` with no `cells` WHEN `summary` runs THEN it exits 2 with nothing on stdout.

Tests (in `test_trial.py`, `SummaryTests`):
- `write_summary` gains a default `cells` list and the test writes `experiments/trim-git-section.toml` into
  `self.homes.suite` (the fixture's config already names that suite).
- `test_summary_prints_the_cards_fields_as_one_json_line`: each expected object gains its `cells`.
- `test_summary_cells_follow_the_decisions_cases_and_sorted_models`: one table, rows for an improve case on two
  models, a hold case, an arm with no cell (`None`), a decision case with no cell (no row), and a missing experiment
  file (`[]`).
- `test_summary_refuses_a_missing_file_or_another_schema`: add rows for no `cells` key and a malformed cell.

Done when: `(cd wigley-ai-marketplace/plugins/wigley/scripts/factory && python3 -m unittest discover)` passes.
Commit:    one commit for the group

## Proof

Commit ai fdbb4fa17 · proof: diff read: summary(run_folder, homes) returns met, line, cost_usd, partial_reason, cells; cells built from the experiment toml [decision]; wave 1 py_compile clean · concerns: skills/factory/stages.md line 57 still lists summary's old four fields (stale doc, for the review fix pass); summary now exits 2 on an unparsable doc-trial config
