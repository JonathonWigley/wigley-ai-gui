# Factory tab — plan

Feature: Factory tab · Implements: none · Ticket: none
Target: `main` of `wigley-ai-gui` and `main` of `ai` · Written: 2026-11-30

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

The user opens one place, the app's **Factory** tab, to see this week's factory work:

- which scheduled tasks ran, and which ran late, ran twice, were paused or were missed
- each task's proposals, and how many wait on the user
- each proposal in full: what was found, where it came from, the proposed change, its evidence, its
  signal, and what approving does

From there the user decides on each proposal, walking a task's findings one at a time the way a forms
popup works, and one **Apply** carries every decision out in a single session. The tab gets in front
of the user by itself once the morning's factory runs finish.

The plan's last code step backfills today's runs (Mon 30 Nov), so the board is live today and not from
next Monday.

## Architecture

Two repos. Each ships its own side of four small contracts (§ Design Overview, Contracts).

- **`ai` repo, the factory kit** (`wigley-ai-marketplace/plugins/wigley/scripts/factory/`):
  - a new `report.py` prints the whole report as one JSON document
  - `ledger.py` gains the `evidence` and `test_note` candidate fields and the measures `note`
  - `trial.py summary` gains per-case cells
  - `registry.py` gains the manifest's `task` field
  - the `wigley:factory` skill gains an `apply` mode, which carries out a decisions file with no form
  - the wigley plugin's `auri.json` gains a `factory` section binding the app's tab to `report.py`
    and the apply command
- **`wigley-ai-gui`, the app**: a new built-in plugin, `src/plugins/factory/`, shaped like Backlog
  (`src/plugins/backlog/`):
  - **main part:**
    - reads the `factory` section of `auri.json` through contributions' `registerFeature`
    - runs `report.py` through `services.processes`, and runs it again when a path the report names
      as `watch` changes
    - joins the report with scheduling's `schedulingStateSlot`
    - keeps the user's decisions in plugin data
    - starts the apply session through chat's `launch`
    - offers the `report_factory_step` MCP tool to that session
    - marks finished factory runs and brings the tab forward
  - **page part:** Factory mode, holding the overview, the task walk and the apply sheet, drawn
    through its own layout contract and `default` layout
  - plus its demo step, self-test, keys and design doc
  - **core:** the toast gains an optional action, a button that runs a command, so the batch toast offers Open

The app knows no factory rule. It draws what `report.py` prints and passes the user's decisions
back as a file. The wigley side knows nothing of the app's schedule files: the app joins the schedule
itself.

## Preconditions

Measured at plan time. `wigley:make` re-runs each before the first group:

- The app worktree is on `factory-tab`, rebased onto `wigley-ai-gui` `main` at `7d40d84d`:
  `git -C /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-factory-tab log -1 --format=%h main`.
- The `ai` worktree is on `factory-tab`, rebased onto local `main` at `e35383002`, level with
  `origin/main` (0 commits ahead when last checked):
  `git -C /Users/jonathonwigley/Documents/ai rev-list --count origin/main..main`.
- Scheduling publishes `schedulingStateSlot`: tasks with `history` (each entry's `occurrence`, `at`
  and `outcome`) and `unviewedRows`. Check with
  `grep -n "schedulingStateSlot\|interface RunHistoryEntry" src/plugins/scheduling/contract.ts`.
- Contributions offers `registerFeature`: `grep -n registerFeature src/plugins/contributions/contract.ts`.
- `<Leader>kf` is unbound: `grep -n "<Leader>kf" src/plugins/keymap.ts` prints nothing.
- The wigley `auri.json` has no `factory` key. Today its keys are `version`, `workflows`,
  `planFormat`, `retro`, `backlog`, `docs` and `liveView`.
- Every factory's `factory.json` has no `task` key:
  `grep -l '"task"' ~/wigley-agents/factories/*/factory.json` prints nothing.
- The scheduled task names, read from `~/.config/wigley-ai-gui/scheduled-tasks.json`:
  `Retro weekly`, `Agent-eval watch`, `Agent learning watch`, `Agent best-practices watch`,
  `Context & memory watch`, `Harness & editor feature watch`, `Planning & execution watch`,
  `Software-factory watch`, `Factory review`, `Weekly agent-retro review`, and
  `Harness & editor feature watch (first run)`.

## Docs written ahead

Written into each worktree before any task document and committed there. The commits are listed
here once made:

- **`ai`** (`wigley-ai-marketplace/plugins/wigley/`):
  - `scripts/factory/README.md`: `report.py`, the new fields and the commands
  - `skills/factory/SKILL.md`: the Factory tab, with a pointer to mode `apply`
  - `skills/factory/apply.md` (new): mode `apply`, kept apart to hold SKILL.md under its byte budget
  - `skills/factory/stages.md` § Test: the untested note
  - `skills/factory/manifest.md`: `task`
  - `skills/factory/prompt-template.md`: the evidence grade, the measures note and `test_note`
  - the retro skill's test stage: writes `test_note` and the run's measures note
- **`ai`** (`wigley-agents/factories/`): `README.md`, `review/prompt.md` (reads `task`), and each
  watch's `prompt.md`
- **app:**
  - `docs/features/factory/design.md`
  - `AGENTS.md` § Architecture: the `factory/` entry
  - `docs/keymap.md`: the Factory keys
  - `README.md`
  - `DESIGN.md` § Surfaces: the **Factory** entry, and the toast's action in the **Floating** entry
  - `docs/features/layouts/design.md` § Adopters: the `factory` row

## Mandatory Reads

- `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-factory-tab/AGENTS.md`. App groups read
  § Intent, § Architecture, the plugin, slot, channel, layout, key and demo sections, and § Running and
  testing. The file is past 100k, so read it in ranges.
- `DESIGN.md`: every page-part group reads all of it.
- `docs/keymap.md`, before any key is added.
- `docs/features/backlog/design.md`: the pattern the plugin copies.
- `docs/features/factory/design.md`, written ahead.
- `/Users/jonathonwigley/Documents/.worktrees/ai-factory-tab/wigley-ai-marketplace/AGENTS.md`: every
  `ai` group.
- `wigley-ai-marketplace/plugins/wigley/scripts/factory/README.md`.
- `~/wigley-agents/WigleyRepos.md` § Commit and push: the merge, push and plugin update of both repos.

## Design Overview

```
scheduled factory run ──► ledger.py (candidates, measures + note) ──┐
                                                                     ▼
                         report.py ── factory.report/1 JSON ──► app factory main ◄── schedulingStateSlot
                                                                     │  joins, keeps decisions
                                                                     ▼
                                                          factory.state slot ──► Factory mode (page)
                                                                                    │ overview → task walk
                                                                                    │ decide a / x / w
                                                                                    ▼ Apply (⌘↩)
                     decisions file factory.decisions/1 ◄── app main ── chat.launch("/wigley:factory apply <file>")
                                                                     ▲
                       apply session ── report_factory_step (each decision) ─┘
```

### Contracts

Both repos change together, with no compatibility shim (app `AGENTS.md` § Intent, One user).

**A. Report — `report.py report`, stdout, one JSON object.**

```
{
  "schema": "factory.report/1",
  "generated": "<ISO 8601 UTC>",
  "week_start": "<YYYY-MM-DD, the Monday on or before today, local time>",
  "watch": ["<absolute path the app watches: each ledger folder, each factory folder>"],
  "factories": [{
    "name": "<factory name>", "task": "<scheduled task name> | null", "kind": "retro | watch",
    "report": "<absolute path of the newest dated report this week> | null",
    "runs": [{"run": "<session id>", "date": "<YYYY-MM-DD>", "source": "run | review",
              "note": "<one line> | null", "offered": {"notice": n, "card": n}, "test_usd": x}],
    "candidates": [{
      "slug", "title": "<summary's first sentence>", "kind", "severity": "<high|medium|low> | null",
      "status": "carded | committed | promoted | rejected",
      "queue": "card | notice",
      "finding": "<summary, then the candidate's why paragraph when it has one>",
      "sessions": [{"id": "<session id>", "date": "<YYYY-MM-DD>", "note": "<occurrence line>"}],
      "proposal": {"type": "edits", "target": "<abs path>", "edits": [{"path", "old", "new"}]}
                | {"type": "text", "text": "<the item's text from the watch report>"} | null,
      "draft": "fresh | stale | missing",
      "evidence": {"kind": "trial", "met": bool, "line": "<decision line>", "cost_usd": x,
                   "cells": [{"model", "case", "role": "improve | hold | null",
                              "control": [k, n] | null, "treatment": [k, n] | null}]}
                | {"kind": "grade", "grade": "measured | abstract | practice", "source": "<the last occurrence line's note, file order>"}
                | {"kind": "untested", "reason": "<test_note>"}
                | {"kind": "notice", "reason": "<why no review: a fact fix, a passed cut>"},
      "signal": "<signal line> | null",
      "on_approve": "<one sentence: what approving does>",
      "commit": "<sha> | null"
    }]
  }],
  "blockers": [{"text": "<one line>", "factories": ["<name>"]}]
}
```

- `candidates` holds exactly what `ledger.py queued` lists: the cards, then the uncleared notices.
- `blockers` groups the week's run `note`s and candidates' `test_note`s that share one text.
- Every path is absolute.
- Exit codes: 0 prints the report. 2 is a refusal: one stderr line, and nothing on stdout.

**B. Decisions — written by the app, read by `/wigley:factory apply <file>`.**

```
{"schema": "factory.decisions/1", "created": "<ISO 8601 UTC>",
 "decisions": [{"factory": "<name>", "slug": "<slug>",
                "decision": "approve | reject | keep | revert", "reason": "<text> | null"}]}
```

`revert` applies only to a notice. On a notice, `keep` means "seen, leave it applied": the app writes
`keep` for every notice the user passed in the walk without reverting it, so Apply clears it from the
queue. A notice the user never opened is left out and stays queued.

**C. Apply progress — the app's `auri` tool `report_factory_step`.** It answers only the apply
session the app launched.

```
{"factory": "<name>", "slug": "<slug>", "result": "done | failed", "detail": "<sha, place or error, one line>"}
```

The apply session ends its turn after the last step. A turn can end while the session's subagents still run, so the
app finishes the apply on the first turn end after every decision has reported a step, or else when the session
closes. A decision with no step reported at the finish reads as failed: "no result reported".

**D. `auri.json` `factory` section.** It is read by the app's contributions feature `factory`.

```
"factory": {"report": "scripts/factory/report.py",
            "apply": "/wigley:factory apply {decisions}", "folder": "~/Documents/ai"}
```

- A flat object, the shape of the `retro` section (`{command, folder, on}`, read by
  `src/plugins/auto-retro/main/retro-reader.ts`).
- `report` resolves against the plugin's install path. The app runs it as
  `python3 <path> report`: the factory scripts carry no shebang or exec bit.
- `{decisions}` is replaced with the decisions file's absolute path.
- `folder` is the apply session's working folder.

**E. Field additions.**

- `factory.json` gains `task`, the scheduled task's name (`Retro weekly` for the retro). It is
  optional, and `registry.py` refuses a blank one.
- A candidate gains `evidence` (`measured | abstract | practice`). A watch writes it through
  `ledger.py add --evidence`.
- A candidate gains `test_note`, one line on why its trial didn't run. The retro writes it through
  `ledger.py note <slug> --test <text>`, and the next `card --trial` removes it.
- `ledger.py note <slug>` takes `--evidence <grade>`, `--test <text>` or both, so the backfill and a
  later watch can set either on an existing candidate.
- A measures row gains an optional `note`, the run's last-line `reason`, written by
  `measures add --note <text>`, a flag beside `--json` and not a key inside its JSON.
  `measures note --run <id> --note` amends an existing row's note, for a
  stop that comes after the row and for the backfill.

### Decisions

- The interview's forms of 2026-11-30 decided these:
  - **Where the report lives.** The report is the app's Factory tab, a built-in mode. It is not a
    wiki page, an artifact or an html file.
  - **How the tab gets in front of the user.** Each finished factory run puts a dot on the tab's
    icon. When the last factory run of the morning finishes, a toast offers Open. If the user was
    away, the tab opens itself the next time the app comes to the front, once per batch.
  - **The overview.**
    - One sentence on what the tab is.
    - "Needs your attention": the undecided count, the blockers, paused tasks and missed runs.
    - Four counts (scheduled, ran, paused, missed) and one plain line on late or twice-started runs.
    - One table of every scheduled task due this week, with Scheduled, Result, To decide and a
      **Review ›** button.
    - Every scheduled task shows, not only factories: a task with no factory gets no To decide
      count.
  - **Review.** Review (Enter on a row) walks the task's findings one at a time, like a form:
    - It opens on the first undecided finding.
    - It shows "N of M", with ⌃H / ⌃L for previous and next.
    - A mini-list of the findings sits on the left.
    - The card's sections are: What was found, Where it came from, Proposed change (a diff),
      Evidence, How we'll know it worked, If you approve. Each is plain prose.
    - Approve `a`, Reject `x` and Keep watching `w` save the decision and open the next finding.
      `i` types an optional reason.
    - After the last finding comes a summary with **Next task ›** and **Apply**.
  - **Notices.** An item committed without the user opens the same card, with **Revert this change**
    in place of the three decisions. A notice closed without a change (status `rejected`, such as
    an already-have) shows no Revert: passing it records `keep` only.
  - **Apply.** Apply (⌘↩) runs in three steps: a confirm sheet grouped by effect, then a running
    sheet that ticks each decision with a link to the session, then a done sheet with each result.
    A failed decision goes back to undecided with its error on its card. Decisions not yet applied
    survive a restart.
  - **Keys.** The app's standard keys: `j`/`k` and arrows, `gg`/`G`, Enter, `h`/`l`, Esc back,
    `<Leader>kf` opens the tab. Every action is a command, and every key shows as a hint beside
    what it acts on.
  - **Evidence grades.** Watch items carry an evidence grade, shown as a chip.
- **The look.** `mock-overview.html` in this folder (the form-4 mock) is the spec for the overview,
  and `mock-walk.html` (the form-6 mock) for the walk. Open each by reading its source; its CSS
  values map onto DESIGN.md tokens, and where a mock value and a token differ, the token wins. The plain overview is 13px body text in a sheet with 16–20px padding, tabular
  numbers in the table, no stage dots, no pipeline funnel and no jargon.
- **Decided by the agent:**
  - The app joins the schedule. `report.py` reads only the factories' own files.
  - The tab is a generic app feature bound through `auri.json`, like Retro and Backlog.
  - The apply session runs `wigley:factory` mode `apply`. That mode runs the review's Apply and
    Close steps on the decisions file, with no form and no lock beyond the review's own.
  - The attended **Factory review** scheduled task is left paused, and the `review` form mode stays
    for a host without the app.
  - The NGP `Weekly agent-retro review` shows as a scheduled task with no factory data. Its row
    links its run session, where its own questions wait.

### Out of scope

- The doc-trial sign-in, the $40 trial cap and the paused review. These are this week's blockers;
  the tab shows them.
- History beyond the current week. Measures rows already keep it.
- A Factory view for Codex or the terminal. The `review` form stays as their route.
- A fix for the scheduled run that started twice. Another branch, `sched-double-fire` in the app
  repo's worktrees, is working on it.

## File Structure

The task documents name every path. The new files:

- **`ai`:**
  - `wigley-ai-marketplace/plugins/wigley/scripts/factory/report.py`: the report's one writer.
  - `…/scripts/factory/tests/test_report.py`: its tests, on ledgers the tests build themselves.
  - `…/skills/factory/apply.md`: mode `apply` (written ahead).
- **app:**
  - `src/plugins/factory/`: `manifest.ts`, `contract.ts`, `main/`, `page/`, `layouts/`.
  - `docs/features/factory/design.md`.

### App names shared across task documents

Task 05 writes these in `src/plugins/factory/contract.ts` and `src/plugins/factory/manifest.ts`, and every app task
uses them as named here:

- `FactoryReport`: contract A as TypeScript types (`FactoryReportFactory`, `FactoryCandidate`,
  `FactoryEvidence`, `FactoryRun`, `FactoryBlocker`).
- `FactoryDecision = 'approve' | 'reject' | 'keep' | 'revert'`, and `DecisionKey`, the string
  `` `${factory}/${slug}` ``.
- `factoryStateSlot` holds `FactoryState`, which main publishes and the page reads:

  ```
  FactoryState {
    status: 'unbound' | 'loading' | 'ready' | 'error'; error: string | null
    unseen: number                // finished factory runs since Factory mode last showed; the tab's count
    week: { start: string; counts: {scheduled, ran, paused, missed}; notes: string[] }
    tasks: FactoryTaskRow[]       // every scheduled task due this week, schedule order
    report: FactoryReport | null
    decisions: Record<DecisionKey, {decision: FactoryDecision; reason: string | null}>
    failures: Record<DecisionKey, string>      // last apply's error per failed decision
    apply: { phase: 'idle' | 'running' | 'done'; sessionRow: string | null;
             steps: {key: DecisionKey; decision: FactoryDecision; result: 'pending' | 'done' | 'failed'; detail: string | null}[] }
  }
  FactoryTaskRow {
    taskId: string; name: string; due: string /* ISO */; factory: string | null
    result: 'upcoming' | 'running' | 'ran' | 'ran-late' | 'ran-twice' | 'failed' | 'skipped' | 'paused' | 'missed'
    runs: {at: string; outcome: string; rowId: string | null}[]
    toDecide: number | null       // null when no factory backs the task
  }
  ```

- `unseen`: main (07) adds one for each factory run that finishes while Factory mode is not showing, and sets it to
  0 when `core.mode` becomes `FACTORY_MODE_QUALIFIED_ID`. The page (08) shows it with `ModeHandle.setCount`. No
  command marks runs seen.
- `FACTORY_MODE_ID = 'main'` (the page adds its mode under it) and `FACTORY_MODE_QUALIFIED_ID = 'factory.main'`
  (main compares `core.mode` against it).
- `FactoryChannel`: one message, `toast: FactoryToast { text; tone: 'info' | 'error'; offersOpen }`, main to page.
  The page shows it with `services.toast`, adding the action `{label: 'Open', command: 'factory.open'}` when
  `offersOpen` is true (the core toast action, task 14). The batch toast reads `Today's factory runs are done.`.
- **Main commands** (05 declares them, 06 and 07 handle them, `runsIn: 'main'`): `factory.refresh`,
  `factory.decide {factory, slug, decision, reason}`, `factory.undecide {factory, slug}`, `factory.apply`.
  A command arg field is a string or a number, so `reason: ''` means no reason, and main stores it as null.
- **Page commands** (08 adds them to `manifest.ts` and handles them, `runsIn: 'page'`): `factory.open` (bound to
  `<Leader>kf`), `factory.openReport {factory}`, `factory.openSession {rowId}`, the movement and scroll commands,
  `factory.review` (Enter), `factory.back` (Esc), `factory.nextFinding` (⌃L), `factory.prevFinding` (⌃H),
  `factory.nextTask`, `factory.focusList` (h), `factory.focusCard` (l), `factory.approve` (a), `factory.reject` (x),
  `factory.keep` (w), `factory.reason` (i), `factory.confirmApply` (⌘↩), the key-bound wrappers `factory.rescan` (R,
  runs `refresh`), `factory.showReport` (o, runs `openReport`) and `factory.showSession` (gs, runs `openSession`),
  `factory.boxAccept`, `factory.boxCancel`, `factory.selectTask` and `factory.selectFinding`. No command is in both
  lists. 08's table holds every page command's arg and label; 09 binds the keys.
- **Notices:** on a notice, `keep` means "seen, leave it applied". The page records `keep` for each notice the user
  passes in the walk without reverting it, and Apply clears it from the queue.
- The Apply button reads `Apply <N> decisions` (`Apply 1 decision`) everywhere it shows.
- The apply confirm sheet is page state. Main's `apply.phase` starts at `running`.
- Main registers the Factory layout types (`api.layouts.register`) in task 09, and no other task.

Boundary rules:

- Only `report.py` assembles the report.
- Only `trial.py` reads doc-trial files.
- Only `ledger.py` writes a ledger.
- The app reads the report only through contract A, and the apply session only through contracts B
  and C.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 05 → 06 → 07 → 09 → 13 → 10 → 11 → 12

The doc re-read (13) runs before the ship (10), not last: a doc fix after the push would change the
plugin again and need a second version bump.

### Wave 1
- [x] [Registry `task` field](01-registry-task.md)
- [x] [Ledger evidence, test note and run note](02-ledger-fields.md)
- [x] [Trial summary cells](03-trial-cells.md)
- [x] [App factory contract](05-app-contract.md)
- [x] [Core toast action](14-toast-action.md)

### Wave 2
- [x] [report.py and the auri.json section](04-report.md) — after 01, 02, 03
- [x] [App main: report, schedule join, state](06-app-main-data.md) — after 05
- [x] [App page: overview, walk, apply sheets](08-app-page.md) — after 05, 14

### Wave 3
- [x] [App main: decisions, apply, surfacing](07-app-main-actions.md) — after 06

### Wave 4
- [x] [App keys, demo step, self-test](09-app-keys-demo.md) — after 07, 08

### Wave 5
- [x] [Doc re-read](13-doc-re-read.md) — after 04, 09, 14

### Wave 6
- [x] [Ship both repos and install](10-ship.md) — after 13

### Wave 7
- [x] [Backfill today's runs](11-backfill.md) — after 10

### Wave 8
- [ ] [Final verification](12-final-check.md) — after 11

## Run log

Review base: 6ef61880

### Groups
- 01 · hard · ai 8423c0a02 · diff read: OPTIONAL_KEYS task, Factory.task, listing task, eight factory.json task lines, both tests present; wave 1 py_compile clean · concerns: none
- 02 · hard · ai f9730dafa · diff read: EVIDENCE, TEST_NOTE, EVIDENCE_GRADES, note/note_refusal, measure_note_refusal/set_measure_note, CLI note, add --evidence, measures add --note, measures note, queued evidence/test_note all present; wave 1 py_compile clean · concerns: tests written, not run (test gate)
- 03 · hard · ai fdbb4fa17 · diff read: summary(run_folder, homes) returns met, line, cost_usd, partial_reason, cells; cells built from the experiment toml [decision]; wave 1 py_compile clean · concerns: skills/factory/stages.md line 57 still lists summary's old four fields (stale doc, for the review fix pass); summary now exits 2 on an unparsable doc-trial config
- 05 · hard · app 39f336a7, format a58cbfce · diff read: every contract.ts name plan.md § App names lists, factoryManifest, FeatureKey/FEATURE_KEYS/AuriFile factory, schema FACTORY; typecheck passes; oxfmt fixed by a formatter-only commit · concerns: plan.md contract D says python3 <path> report, factory/design.md § The binding says <python> -X utf8 <script> report (06 follows the design doc); README coverage for factory id and settings lands with 09
- 14 · hard · app 6390bb63 · diff read: ToastAction in both declarations, PageServices.toast action?, TOAST_ACTION_MS, click dismiss once, default layout .toast-action button, CSS, CHANGELOG line, only the services toast line passes action; typecheck passes · concerns: each plugin's own deps.toast type still takes two parameters, so 08 widens factory's deps to pass the Open action
- 04 · deep · ai 79e0fe8ff · diff read: report.py SCHEMA, ReportRefusal, week_start, build_report, main; test_report.py; auri.json factory section; plugin 3.5.0; py_compile passes · concerns: report.py uses ledger's private _frontmatter_end; wigley-ai-marketplace/AGENTS.md line 90 does not list factory among auri.json sections (task 13)
- 06 · deep · app ba819d8a · diff read: factory-reader, report-run (runReport, readReport, REPORT_TIMEOUT_MS), schedule-join (joinSchedule, weekStartOf, nextLocalMidnight), start.ts factoryMainPart with stub decide/undecide/apply; error-text isStoppedRun, lastNonEmptyLine; typecheck passes · concerns: applyReasons duplicates retro's commandReasons; lastLine copies remain in other plugins; joinTimer not cleared on dispose; scheduling.on disposable not disposed explicitly
- 08 · hard; typecheck errors in factory-view.test.ts went back on hard · app 7617b8a6, 0696e51b, format d26d5c6d · diff read: manifest page commands and scopes, factory-state reducer, model, view, page start, layout kit and read-layout, default layout; typecheck passes after 0696e51b · concerns: openConfirm stays on the done sheet until main resets apply; no empty state for unbound/loading
- 07 · deep; typecheck errors went back on deep · app bc19db16, fix b73d1243, format b7ed3add · diff read: factory-store (STORE_FILE, createFactoryStore, StoredApply), decisions (decide, undecide, pruneDecisions, decisionsFile, startApply, recordStep, finishApply), step-tool (REPORT_FACTORY_STEP_TOOL, startStepTool), surfacing (finishedFactoryRuns, isBatchDone, localDay), start.ts handlers, finish triggers, restart, toast, open on focus, joinTimer and subscriptions disposed; typecheck and oxfmt pass · concerns: task doc's GIVEN line on a turn end with watch/b pending contradicts § The finish and contract C; built § The finish. No test for runFor skipped keeping the open mark (harness answers ran). design.md § Seams lacks processEnded and the new seams (task 13). A batch toast before any page started reaches no page. decisions and start tests each build a report fixture
- 09 · hard · app d8bfe642 · diff read: keymap Factory section and <Leader>kf, C-n scopes; manifest, main and page parts registered after Backlog; holdSample in main start.ts; toDecideOf exported; fixture, self-test script, both demo halves; AGENTS.md self-test list; CHANGELOG line; typecheck and npm run lint pass · concerns: a self-test re-run after a page reload may not log the shown line (status and row count unchanged) and starts with the cursor on Harness watch; first run unaffected
- 13 · standard (three workers: ai scripts and skills, factory prompts, app docs) · ai afc344739, app 51ecb493 · diff read of both repos' doc edits; factory prompts matched the code unchanged; check_pointers passes; SKILL.md 19,484 bytes; the 8 factory.json task names and the Factory review Monday 09:30 schedule checked against list_scheduled_tasks · concerns: design.md's schedule-join and overview sections were not re-read by 13c; review/prompt.md does not mention queued items' evidence and test_note
- 10 · standard · 5e61d465 · ai main 212b2a761 and app main 5e61d465 pushed; wigley 3.8.0 in both profiles and Codex; the user installed the app (1.21.0, which holds 5e61d465); factory.refresh then factory.state status ready, 10 tasks, unseen 8 · concerns: both pushes met merge conflicts with main (hill-climb card shape; Labels mode), resolved by workers keeping both sides; main's card shape won and the untested line moved into its Performance section
- 11 · standard · 85674765e · ai 85674765e pushed; 48 watch cards graded, 16 retro cards carry a test_note, 11 of 12 measures rows noted (best-practices has no T note); report.py exit 0 factory.report/1 with every 5.2 check; factory.state toDecide equals queued cards for all 8 (16,3,3,5,17,4,6,10); week 10 scheduled, 9 ran, 1 paused, 0 missed matches scheduled-tasks.json · concerns: 12 watch cards absent from backfill-grades.js graded from reports (practice; subagents-by-need abstract); gui-split-keeps-cursor-in-view now reads draft stale but kept the plan-time $53.12 reason; factory.state unseen read 0 before task 12, so the tab was opened after install
### Contract changes
- 06: ReportRunDeps adds signal and files; error-text exports isStoppedRun, lastNonEmptyLine
- 08: review takes no arg and a new reviewTask {taskId} opens a task; 09's demo and self-test use factory.reviewTask
- 08: overview slots top, rows, bottom; walk slots header, split, bottom; card gains evidence slot; DecisionInput.failure holds the failure line; FactoryViewDeps.toast takes action? (consumers 09, 12, 13)
- 07: StoredApply is FactoryState['apply'] & {file} (an interface cannot extend an indexed access type)
- 07: createFactoryStore(data, log) takes log; open on focus uses api.commands.runFor for its ran/skipped outcome; extra exports EMPTY_FACTORY_STORE, BATCH_TOAST, DecideRequest, UndecideRequest, StepToolDeps
- 09: contract.ts exports factoryReviewTaskCommand; start.ts exports SAMPLE_APPLY_DETAIL; toDecideOf(report, factory, decisions) exported from schedule-join
### Rulings
- Two repos, two review bases: the app's is 6ef61880 (the Review base line), the ai worktree's is a1896dfd8 — main agent
- Waves 6 (ship) and 7 (backfill) run after the review, the fix cycles and the test gate (make steps 5–8.2), not straight after wave 5: a push and install before the review would ship unreviewed code and need a second version bump for each fix. Order: waves 1–5, review, fixes, test gate, 10, 11, then 12 as the live session — main agent
- 01: bad-manifest rows take an optional third element, the expected message (for case, content, *expected) — worker · group 01
- 02: note takes an unused --today, as README § Commands says every command does; one evidence_refusal helper shared by add and note — worker · group 02
- 03: summary.json without an experiment field is refused (TrialError), and a non-string [decision] control/treatment gives cells [] — worker · group 03
- 05: FactoryReport.schema and FactoryDecisionsFile.schema typed as their literal constants, so 06 narrows before casting; FactoryCandidate.kind is string; refresh in group report, decide/undecide/apply in group decisions — worker · group 05
- 05: npm run lint's layer check fails ('builtInManifests misses ./factory/manifest') until task 09 registers the manifest; the other lint checks pass, so the wave counts as compiled — main agent · group 05
- 14: shell-chrome test uses docs.openDoc, the fake kit's registered command, in place of factory.open — worker · group 14
- 04's auri.json block (a strategies list with an id) is stale: plan.md contract D, 05's decision and 04's own Done-when assert the flat object {report, apply, folder}; 04 builds the flat object — main agent
- 04's version bump: origin/main holds wigley 3.4.3 (fetched in the ai worktree), so 04 sets 3.5.0 in both manifests — main agent
- Contract D's 'python3 <path> report' line is the run's meaning, not its exact argv: 06 runs <resolved python> -X utf8 <script> report through resolveProgram('python'), as its task document and factory/design.md § The binding say — main agent
- 04: a notice checks rejected before trial_line · group 04
- 04: the grade source is the last occurrence line; NO_HOME names the fallback home; the measures refusal names the bad line · group 04
- 04: blockers follow the factories' order; an edit's path is copied verbatim; a blank summary gives no proposal · group 04
- 06: isStoppedRun and lastNonEmptyLine move to shared/error-text, docs' index-sources uses them · group 06
- 06: readReport names the first missing field; a passed-over task gets no row; the watch set is keyed by existing folders; pick identity is the pick's JSON; a midnight with no report of the week reruns; decide/undecide/apply are stubs task 07 replaces · group 06
- 06: check-layers PLUGIN_EXTRAS lets factory main read src/plugins/scheduling · group 06
- 08: scripts/check-layers.mts edit lies outside the group's file list; kept · group 08
- 08: move passes a notice; the attention box shows the error first; the running text counts steps; header arrow rules; review and nextTask on the listed screens; padding tokens; split widths; runs[0] is a row's newest run; opening a finding never undecides it · group 08
- 07: the finish follows § The finish (turn end with a step pending keeps running) over the contradicting GIVEN line · group 07
- 07: apply before contributions are ready refuses 'Factory is still loading.' · group 07
- 09: the demo order is 37, since work-board.mode holds 36 · group 09
- 09: each demo beat shows the mode first; the overview beat runs factory.back, the walk beat runs factory.reviewTask through a factoryReviewTaskCommand key in contract.ts · group 09
- 13: design.md drops 'and arrows' from Keys: no mode in keymap.ts binds arrows, so the app's standard keys never held them · group 13
- 13: wigley-ai-marketplace/AGENTS.md lists factory among the auri.json sections (outside 13's file list) · group 13
- 10: main's settled card shape wins over the branch's Test line; the untested fallback lives in card.md § Card item 3's Performance section · group 10
### Review rounds
- Round 1: implementation review of app 6ef61880..7a5b8098 and ai a1896dfd8..afc344739, 5 lanes — NEEDS FIXES: 1 critical, 6 important, 32 minor, 1 pre-existing (scratchpad review-7a5b8098.md). Lead-applied doc fixes app b58533d3, ai 265adcb29. Open app items took their recommendations (AGENTS.md § Review): 8 toast, 9 late step, 17 empty states, 18 arrows, 24 › labels fixed; 13 self-test shown line left (a re-run in one page load with the real state already ready/4 tasks). ai form sent for 7 (evidence grade) and 39 (review card evidence); 38 version bump decided kept.
- Fix range 1 risk: High — app ab741362 11311efb 07dbd6c2 6a6c334c 1ce435a2 change the apply sheets, surfacing, the toast contract (factory.state.batchToastDay, batchToastShown invoke) and core key notation; ai eee171f35 Medium — new ledger reader used by four commands. Re-review: correctness lane on those commits.
- Round 2 (re-review of fix range 1): app NEEDS FIXES — 1 important (page-keys tests expect plain arrows uncaptured), 4 minor (toast over a focused Factory, empty-line hints, a comment, import order), 1 pre-existing (claude-ask lastLine); ai NEEDS FIXES — 1 minor (non-UTF-8 measures refusal untested) and 1 pre-existing doc line, lead-applied in ai c3e7e91e2. Every round-1 finding verified closed.
- Fix range 2 risk: Low — app 3a2eb4e1 (+ format 307aa394) is a page-local toast condition, an optional empty-line hint, test-row updates and a helper swap; closes on its commit and compile (typecheck, lint pass).
- Fix range 3 (ai a506e5e5e, user's picks on the evidence ratchet and card Test line, plus non-UTF-8 measures test rows): Low — one guarded compare in add_occurrence pinned by a table test, the rest docs and tests; closed on commit and py_compile
### Test gate
- Tier High (fix range 1). ai: factory unittest 163 pass, check_manifests pass. app: filtered vitest (factory, page-keys, key-notation, vim-keys, keymap, layouts, retro-reader, teamcity/pool/claude-ask, placeholder-reasons, harness, scheduling, plugin-manifests, plugin-catalog) 2198 + 68 pass, typecheck and lint pass; selftest --plugin factory and --plugin demo pass twice each. Gate fixes: 24836c92 three test fixtures, eef2b367 result text clips in the Factory fit check, 82e7a753 a replayed FSEvents save no longer reloads an unchanged user plugin (pre-existing core bug that dropped the first leader key after startup; root cause in scratchpad reports/selftest-debug.md).
