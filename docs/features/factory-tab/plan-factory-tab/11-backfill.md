# 11 — Backfill today's runs onto the Factory board

Status: not started
Type: Batch
Rung: standard · ledger writes through commands 02 adds, one shape repeated per factory; no code
Wave: 7 · Depends on: 10 (the installed plugin must hold 02's `note` and `measures note` commands, and the app must hold the Factory tab)
Plan: [plan.md](plan.md)

Files (ai):
- modify `~/Documents/ai/wigley-agents/learning/candidates/` (today's untested retro candidates)
- modify `~/Documents/ai/wigley-agents/learning/measures.jsonl`
- modify `~/Documents/ai/wigley-agents/factories/<watch>/ledger/candidates/` (each watch's candidates added today)
- modify `~/Documents/ai/wigley-agents/factories/<watch>/ledger/measures.jsonl`

Consumes:
- `ledger.py note <slug> --root <L> --evidence <grade>` and `--test <text>` ← 02
- `ledger.py measures note --root <L> --run <id> --note <text>` ← 02
- `report.py report` ← 04
- the app command `factory.open` ← 07, 09

Produces: every factory run of Mon 30 Nov 2026 shows on the Factory tab with its evidence grades, untested notes and run notes.

## Why

The 8 factory runs of Mon 30 Nov 2026 (the retro and 7 watches) ran before the new fields existed. So the
watch candidates have no `evidence`, the retro's untested cards have no `test_note`, and the measures
rows have no `note`. This task writes those fields, so the board is complete today.

## Setup

1. Work in the `ai` clone, `~/Documents/ai`, on `main`. Task 10 merged and pushed the plan's work there.
2. Run the installed plugin's scripts, not the clone's. Find them as `~/wigley-agents/factories/review/prompt.md` § Scripts does:

   ```
   W=$(python3 -c 'import json,os;print(next(e["installPath"] for e in json.load(open(os.path.expanduser("~/.claude/plugins/installed_plugins.json")))["plugins"]["wigley@wigley-ai-marketplace"] if e["scope"]=="user"))')
   ```

   `ledger.py` below is `python3 "$W/scripts/factory/ledger.py"`. `report.py` is `python3 "$W/scripts/factory/report.py"`.
3. Run `ledger.py note --help` and `ledger.py measures note --help`. When either command is missing, stop: the plugin update of task 10 did not land. Report it.
4. Take each ledger's lock before its writes, and release it after: `ledger.py lock acquire --root <L> --owner ${CLAUDE_SESSION_ID}` and `ledger.py lock release --root <L> --owner ${CLAUDE_SESSION_ID}`. An acquire that exits 1 names the holder. Wait 30 seconds and try again, five tries in all.

## The runs

Each row below is a measures row dated `2026-11-30`, read at plan time. Six watches started twice, so they have two rows. Run `ledger.py measures --root <L>` first and use the rows it prints: a row added since plan time also gets a note.

| Factory | `<L>` | Run ids |
|---|---|---|
| `retro` | `~/wigley-agents/learning` | `07049ce6-8125-4cd1-9496-a97e5aad6144` |
| `agent-eval-watch` | `~/wigley-agents/factories/agent-eval-watch/ledger` | `3e3d5ff8-e996-4e33-aa1e-413871bada1f`, `0542a600-60b6-4746-a124-30c3bce69cd6` |
| `agent-learning-watch` | `~/wigley-agents/factories/agent-learning-watch/ledger` | `69739664-86cd-425a-948c-79bf8fa6ee34`, `fd04c5db-1338-40a4-9c53-a1ba9268ab2d` |
| `best-practices-watch` | `~/wigley-agents/factories/best-practices-watch/ledger` | `aacb4b5a-c660-4af5-b6dc-cf639c03b913`, `3da2ad59-8a9c-47e8-8f1b-634f46296a95` |
| `context-memory-watch` | `~/wigley-agents/factories/context-memory-watch/ledger` | `3b43855c-cf0e-49bd-8165-7d7b0d5361ab`, `9421a2c1-d155-4fb4-86a1-33f935e9a8b8` |
| `harness-watch` | `~/wigley-agents/factories/harness-watch/ledger` | `174188e5-f8f6-4e7e-8bc3-f63e84c2396d`, `1e247359-130e-4326-aca2-cc3bfc802067` |
| `planning-execution-watch` | `~/wigley-agents/factories/planning-execution-watch/ledger` | `a89f1e74-7979-45cb-8049-fd450c66e612`, `a85db902-1f04-4902-a9db-95170296f394` |
| `software-factory-watch` | `~/wigley-agents/factories/software-factory-watch/ledger` | `0ab965d7-c250-40c3-932e-d37a6cdc938b` |

## Steps

### 1. Evidence grades on each watch's candidates

For each of the 7 watches:

1. List the candidates added today: run `ledger.py queued --root <L>`, and keep each candidate whose occurrence lines include the date `2026-11-30`. Also read `<L>/INDEX.md` for candidates added today that are not queued.
2. Read the watch's report of today, `~/Documents/ai/wigley-agents/factories/<watch>/2026-11-30.md`. Find the item for each candidate by its summary.
3. Grade each candidate from the sources the item cites:
   - `measured`: a source reports a measured result (a number from a run, a benchmark or an experiment).
   - `abstract`: the result was read from a paper's abstract only.
   - `practice`: a practitioner's practice with no number.
4. Write the grade: `ledger.py note <slug> --root <L> --evidence <grade>`.

A first-pass grading made on 2026-11-30 is in `backfill-grades.js` in this plan folder, in the `WATCH` array. Each entry is `[watch, item title, grade]`, with `m` = measured, `a` = abstract, `p` = practice. The watch keys are `eval`, `learn`, `bp`, `ctx`, `har`, `plan` and `sf`. Use it as a starting point only. Check each grade against the report. When the report disagrees, the report wins. When an item is missing from it, grade from the report alone.

### 2. Untested notes on today's retro candidates

The retro's run of today trial-tested no candidate. The causes, read at plan time:

- doc-trial's headless sessions were signed out, so the trial preflight failed (`trial.py run` exit 3, stdout `preflight`).
- doc-trial refused trials over the `budget_usd = 40.0` cap: 49 trials projected $53.12 a case (exit 4, stdout `refused`).
- a draft read `stale` (its target changed after the draft was written, or the draft is not edits JSON).

1. Read today's retro run: its reply and end line (run `07049ce6-8125-4cd1-9496-a97e5aad6144`, the steps in § 3 below), and `ledger.py queued --root ~/wigley-agents/learning`.
2. For each retro candidate that the run left untested, find its cause in the end line's `reason` and the reply's list of candidates left untested. This includes each queued card with no trial and each candidate the end line names as still `watching`.
3. Write one line for each: `ledger.py note <slug> --root ~/wigley-agents/learning --test "<reason>"`. Use the cause in plain words, for example `preflight failed: doc-trial is signed out`, `refused: $53.12 a case, over the $40 cap`, or `draft stale: target changed since the draft`.
4. A card carded untested by design (a `load-miss`, a cut with no hold case, a one-off directive) gets the reason from `~/Documents/ai/wigley-ai-marketplace/plugins/wigley/skills/retro/weekly.md` step 11, the bullet that fits.

### 3. Notes on today's measures rows

For each run id in § The runs:

1. Read the run's last line. It is the final line of the run's last reply, the JSON object `wigley:factory` § Unattended runs names. Find the session with `transcript-search --text '<run id>' --days 2`, then read its final reply in the app's session view. A shell search or ad hoc parse of a session `.jsonl` is denied by `bash-lint` (`~/wigley-agents/ClaudeCode.md` § Bash tool), so it is not a route.
2. Take its `reason`. When the reason is empty, write no note for that row.
3. Write the note: `ledger.py measures note --root <L> --run <run id> --note "<reason>"`.

The `T` array in `backfill-grades.js` holds a one-line note per task, written on 2026-11-30 (`note:`). Use it to check what you read. The run's own `reason` wins. Each of a watch's two runs gets its own run's reason, not the task's note.

### 4. Commit and push

1. Run `ledger.py index --root <L>` for each ledger this task changed.
2. Commit the changed ledgers in `~/Documents/ai` on `main` by pathspec, as clone-relative paths (`wigley-agents/learning`, `wigley-agents/factories/<watch>/ledger`). Subject: `factory: backfill 2026-11-30 evidence, untested and run notes`.
3. Push with `wigley-push --resume ~/Documents/ai` (`~/wigley-agents/WigleyRepos.md` § Commit and push gives the standing approval). Exit 3 means `main` is busy: wait two minutes and run it again, five runs in all.

### 5. Check the board

1. Run `report.py report`. It must exit 0 and print one JSON object with `schema` `factory.report/1`.
2. In that output, check each of these:
   - `factories` holds all 8 factories, and each has one entry in `runs` per measures row dated `2026-11-30`.
   - Each run has a `note` when its last line had a `reason`.
   - Each watch candidate added today has `evidence.kind` `grade`, with the grade from step 1.
   - Each retro card left untested today has `evidence.kind` `untested`, with the reason from step 2.
   - `blockers` groups the shared causes (the doc-trial sign-in, the $40 cap) with the factories they stopped.
3. Run the app command `factory.open` (`<Leader>kf`). It shows the Factory tab.
4. For each factory, check that the tab's **To decide** count equals the number of entries `ledger.py queued --root <L>` prints. Check that the four week counts (scheduled, ran, paused, missed) match the schedule in `~/.config/wigley-ai-gui/scheduled-tasks.json` for the week of Mon 30 Nov 2026.

A mismatch is a defect of task 04 or 06. Report it with the factory, the field, the expected value and the shown value. Do not edit the ledger to make the tab match.

## Done when

- Every watch candidate added on 2026-11-30 has an `evidence` grade.
- Every retro candidate that the 2026-11-30 run left untested has a `test_note`.
- Every measures row dated 2026-11-30 whose run's last line had a `reason` has a `note`.
- The ledger commit is pushed.
- `report.py report` and the Factory tab show all of it, with the counts of step 5 equal.

Commit: one commit for the group, in the `ai` clone (the ledgers). This task changes no file in either worktree.

## Proof

