# 04 — `report.py`, its tests and the `auri.json` `factory` section

Status: done
Type: Batch
Rung: deep · writes contract A, the JSON the app reads, from ledger, measures, report and doc-trial files
Wave: 2 · Depends on: 01, 02, 03
Plan: [plan.md](plan.md)

Files (ai):
- create `wigley-ai-marketplace/plugins/wigley/scripts/factory/report.py`
- test `wigley-ai-marketplace/plugins/wigley/scripts/factory/tests/test_report.py`
- modify `wigley-ai-marketplace/plugins/wigley/auri.json`
- modify `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json`
- modify `wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json`

Consumes:
- `Factory.task` ← 01
- `ledger.EVIDENCE`, `ledger.TEST_NOTE`, `ledger.EVIDENCE_GRADES`, the measures row's `note` key ← 02
- `trial.summary(run_folder: Path, homes: Homes) -> dict` with `cells` ← 03
- in the tree today: `registry.factories(root)`, `registry.ManifestError`, `registry.DEFAULT_ROOT`,
  `ledger.read_reviewed(root)`, `ledger.queued(root, kinds, reviewed)`, `ledger.read_candidate(path)`,
  `ledger.status(candidate)`, `ledger.draft_status(candidate)`, `ledger.draft_edits_text(lines)`,
  `ledger.measure_rows(root)`, `ledger.DRAFT_TARGET`, `ledger.NO_TARGET`, `trial.load_homes()`, `trial.TrialError`,
  `trial.edits_problem(text)`
Produces (in `report.py`):
- CLI `python3 report.py report [--root DIR] [--today YYYY-MM-DD]`: contract A on stdout as one JSON document
- `SCHEMA = "factory.report/1"`
- `class ReportRefusal(Exception)`
- `def week_start(today: date) -> date`
- `def build_report(root: Path, today: date, now: datetime) -> dict`
- `def main(argv: list | None = None) -> int`
- `auri.json` key `factory`, contract D, verbatim below

Decisions:
- Contract A in `plan.md` is the shape. `README.md` beside the script, § Report, written ahead, pins every field's
  source, the `proposal`, `evidence` and `on_approve` rules with their exact copy, and the exit codes. Build to it, and
  do not edit it. Report a line the code cannot meet as a concern.
- The script is a sibling module like `ledger.py`: `import ledger`, `import registry`, `import trial`; standard library
  only; no shebang, run with `python3`, the same as the other factory scripts. The app runs it as
  `python3 <plugin>/scripts/factory/report.py report`.
- It writes nothing, takes no lock and never calls a `ledger.py` command that writes. It reads each ledger through
  `ledger`'s functions, each run folder only through `trial.summary`, and each manifest through `registry.factories`.
- `--root` defaults to `registry.DEFAULT_ROOT`; `--today` takes `ledger.iso_day` and defaults to `date.today()`
  (local time). `generated` is `now` in UTC as `YYYY-MM-DDTHH:MM:SSZ`.
- `week_start(today)` is `today - timedelta(days=today.weekday())`.
- Per factory, in `registry.factories` order:
  - `refusal, reviewed = ledger.read_reviewed(factory.ledger)`; a refusal raises `ReportRefusal(refusal)`.
  - `ledger.queued(factory.ledger, factory.kinds, reviewed)` gives the candidates and their order. Each item's `path`
    is read with `ledger.read_candidate`. The why paragraph is read from that file's lines: the non-blank lines after
    the frontmatter's closing `---` and before the first line starting with `## `, joined by one space.
  - `ledger.measure_rows(factory.ledger)` gives the runs; a line that is not a JSON object raises
    `ReportRefusal("<ledger>/measures.jsonl line <n> is not a JSON object")`. Keep the rows whose `date` is on or after
    `week_start` and on or before `today`.
  - The dated reports are the files in `factory.folder` whose names match `^(\d{4}-\d{2}-\d{2}).*\.md$`. The factory's
    `report` is the newest one dated in the week; the watch `proposal` match (README rule 3) searches all of them,
    newest first. Newest is by the name's date, then by modified time. A numbered item is a line matching
    `^\d+\. \*\*(.+?)\*\*`; its text is the line with `^\d+\. ` removed.
- A card's `trial` evidence calls `trial.summary(Path(fields["trial"]), trial.load_homes())` once per card. A
  `trial.TrialError` or `OSError` from either call gives the `untested` evidence README names, never a refusal.
- `main` prints `json.dumps(report, indent=2, ensure_ascii=False)` and returns 0. A `ReportRefusal` or
  `registry.ManifestError` prints `report.py: <message, whitespace collapsed to single spaces>` on stderr and returns 2
  with nothing on stdout: build the whole report before printing any of it.
- Every path in the output is absolute: `str(factory.ledger)`, `str(factory.folder)`, the report file, the
  draft target with `~` expanded. Do not resolve symlinks.
- **`auri.json`.** Add `factory` as the last key, after `liveView`, in the file's style (2-space indent, each object
  and list expanded one key or item per line). Leave every other line byte-identical. The value, contract D:

  ```
  "factory": {"strategies": [{"id": "wigley", "report": "scripts/factory/report.py",
              "apply": "/wigley:factory apply {decisions}", "folder": "~/Documents/ai"}]}
  ```

  The app's fixture copy, `src/plugins/workflow/declared/fixtures/sample-auri.json`, holds only `workflows` and
  `planFormat` (`wigley-ai-marketplace/AGENTS.md` § Changing a plugin), so this key has no copy to update.
- **Version.** Bump the wigley plugin's MINOR version once, in this group's commit, in both
  `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json`. Read the number from `origin/main` after
  `git -C <ai worktree> fetch origin`:
  `git -C <ai worktree> show origin/main:wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json`. The new
  version is that MINOR plus one, PATCH 0. When a later group of this plan changes the plugin again before the push,
  it does not bump again (`wigley-ai-marketplace/AGENTS.md` § Changing a plugin: one bump per pushed series).

GIVEN a retro ledger with one carded candidate whose `## Draft` is edits JSON with a target and whose `trial` folder
holds a met `summary.json` WHEN `report.py report` runs THEN its candidate has `proposal.type` `edits`, `evidence.kind`
`trial` with `met: true` and the cells from 03, and `on_approve` naming the target.
GIVEN a watch ledger with a carded `practice` candidate whose slug is the kebab of a bold item name in this week's
report and whose frontmatter holds `evidence: abstract` WHEN the report runs THEN its `proposal` is that item's line,
its `evidence` is `{"kind": "grade", "grade": "abstract", "source": <newest occurrence note>}`, and the factory's
`report` is that report's path.
GIVEN a notice rejected with `--tier notice` WHEN the report runs THEN it is listed after the cards with `queue`
`notice` and `evidence.kind` `notice`.
GIVEN two factories whose runs this week hold the note `doc-trial sign-in expired` WHEN the report runs THEN
`blockers` holds that text once, naming both factories.
GIVEN a manifest that `registry.py` refuses WHEN the report runs THEN it exits 2, prints one `report.py:` line on
stderr and nothing on stdout.

Tests (`test_report.py`, new; each test builds its own factories folder, ledgers and run folder in a temporary folder,
writes manifests with absolute `ledger` paths, sets `DOC_TRIAL_CONFIG` to a config naming a temporary suite and runs
home, and calls `report.main(["report", "--root", …, "--today", "2026-11-30"])` with stdout and stderr captured):
- `test_week_start_is_the_monday_on_or_before_today`: a table of Monday, Wednesday and Sunday dates.
- `test_each_factory_carries_its_task_kind_weeks_report_and_runs`: a retro (no `prompt`, `task` `Retro weekly`) and a
  watch; last week's measures row and report left out; `source` `review` kept; `note` `null` when absent.
- `test_candidates_follow_queued_order_with_title_finding_and_sessions`: the title cut at the first sentence, the why
  paragraph after a blank line, one session per occurrence line.
- `test_proposal_takes_the_draft_then_the_report_item_then_the_summary`: one row per README rule, `null` last.
- `test_evidence_takes_the_trial_then_the_grade_then_the_test_note_then_the_fallback`: one row per rule, a trial
  folder with no `summary.json` included, and a notice row for each of its three reasons.
- `test_on_approve_names_the_target_or_the_watchs_home`: one row per README table row.
- `test_blockers_group_run_notes_and_test_notes_by_text`.
- `test_report_refuses_an_invalid_manifest_a_bad_reviewed_file_or_a_bad_measures_line`: each exits 2 with nothing on
  stdout.

Done when: `(cd wigley-ai-marketplace/plugins/wigley/scripts/factory && python3 -m unittest discover)` passes; from
`wigley-ai-marketplace/`, `python3 scripts/check_manifests.py` and `python3 scripts/check_manifests.py --against
origin/main` pass; `python3 -c "import json; assert set(json.load(open('plugins/wigley/auri.json'))['factory']) == {'report', 'apply', 'folder'}"` exits 0;
`python3 plugins/wigley/scripts/factory/report.py report --root ../wigley-agents/factories` exits 0 and prints 8
factories, each with its `task`.
Commit:    one commit for the group

## Proof

Commit ai 79e0fe8ff · proof: diff read: report.py SCHEMA, ReportRefusal, week_start, build_report, main; test_report.py; auri.json factory section; plugin 3.5.0; py_compile passes · concerns: report.py uses ledger's private _frontmatter_end; wigley-ai-marketplace/AGENTS.md line 90 does not list factory among auri.json sections (task 13)
