# Task List Truth — plan

Feature: workflow (session task list) · Implements: none · Ticket: none (harness intake I69, research R21)
Target: app repo branch `task-list-truth` (worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-task-list-truth`)
and ai repo branch `task-list-truth` (worktree `/Users/jonathonwigley/Documents/.worktrees/ai-task-list-truth`) · Written: 2026-12-05

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

A session that runs several workflow runs one after another shows only the current run's tasks and step. When a new
run starts, the app closes the earlier run's unticked tasks in the task ledger, so the side pane, the turn-end
reminder and the compaction re-show all read one current list. The turn-end reminder fires only after a turn that ran
or changed something and left no form open, and it names every in-progress task.

## Architecture

Systems touched:

- **`intake task`** (ai repo, `wigley-agents/tools/intake/intake`): the session ledger gains runs. A new `run` command
  appends a run event, drops the earlier open tasks in the same locked write, and every task carries the run it
  belongs to. `show` prints the current run alone unless `--all`.
- **Workflow engine** (app repo, `src/plugins/workflow/`): the pure fold decides a run switch (`flow.ts`); the main
  part writes it through the shared intake adapter (`src/shared/intake/session-tasks.ts`) and reads the ledger again.
  `settledTaskIds` goes: the ledger's run is the one record of what the pane shows.
- **Turn work and the reminder** (`main/turn-work.ts`, `declared/checklist-hook.ts`, `agent-plugin/scripts/checklist/hook.py`):
  read-only tool calls stop counting as work; the form skip reads whether a form is open at the turn's end; the
  reminder and the compaction re-show name every in-progress task, plan tasks included.
- **Agent events** (`src/contracts/agent.ts`, `src/plugins/claude-code/main/stream-decoder.ts`, the fake harness):
  `toolStarted` gains `readsOnly`, set by the harness adapter that knows its own read-only tools.

## Preconditions

Measured at plan time (2026-12-05); `wigley:make` re-runs each before the first group.

- App `main` at `e201cec02` holds the R21 drawing fixes: `git -C <app> merge-base --is-ancestor 4a9df2e07 HEAD && git -C <app> merge-base --is-ancestor 2074256bd HEAD`
- The subagent ledger-write refusal is on main: `git -C <app> merge-base --is-ancestor 4059dd9e9 HEAD`
- D44 (no reminder on managers) is on main: `git -C <app> merge-base --is-ancestor ac17d9369 HEAD`
- `intake task` has no `run` command and no `run` field: `grep -c '"run"' <ai>/wigley-agents/tools/intake/intake` (expect no task `run` parser; `TASK_FIELDS` at `intake:66` is `("id", "text", "state", "note", "updated")`)
- Peer overlap: the `messaging-rebuild` branch (plan `docs/features/mailbox/plan-messaging-rebuild/`) edits
  `agent-plugin/hooks/hooks.json`, 2 lines of `docs/features/workflow/design.md`, and its task 12 renames chatroom
  tools in `src/plugins/workflow/main/turn-work.test.ts`. Whichever branch lands second rebases; re-check with
  `git -C <app> log --oneline origin/main -- src/plugins/workflow/main/turn-work.test.ts docs/features/workflow/design.md`.

## Docs written ahead

Written in the docs-ahead commits: app `49195cd6d`, `1c7787d3e`, `e6e2994c4`, `b9abf8271`; ai `3fafd7afc`, `dd17e2c2f` and the cold-read fix after
them. Details the
docs settled that the plan leaves open, which 01 and 05 hold the code to: `task run` prints `R<n> run`; `show --all`
adds a `Run` column; `--carry-since` carries every task added at or after that time, whatever its run, done tasks
included.

- `wigley-agents/tools/intake/README.md` § Session ledgers (ai repo): runs, `task run`, `show --all`, the `run` field
- `agent-plugin/skills/workflows-and-checklist/SKILL.md` (app repo): runs close, nothing carries over, same-turn tasks carry into the first run
- `docs/features/workflow/design.md` (app repo): the run switch rows, the reminder gate, the stale line 305-306 fixed

## Mandatory Reads

- `/Users/jonathonwigley/Documents/wigley-ai-gui/AGENTS.md` (the app repo; the worktree's copy) — Architecture (agent harness knowledge stays in its adapter; MCP tool turn roles), README and changelog rules, Running and testing
- `/Users/jonathonwigley/Documents/ai/AGENTS.md` and `/Users/jonathonwigley/wigley-agents/WigleyRepos.md` § Commit and push (the ai repo)
- `/Users/jonathonwigley/wigley-agents/tools/intake/README.md` § Session ledgers and § Tests
- `docs/features/workflow/design.md` (app repo)

## Design Overview

### After-state flow

```
claim / conversationCleared signal
        │
        ▼
flow.ts applyClaim / applyBookkeeping ── decides runSwitch (pure) ──► flow.runStart = {seq, label, carrySince, written:false}
        │                                                              (no switch: same workflow mid-run, or a base flow is set)
        ▼
main/start.ts sees runStart unwritten ──► sessionTasks.startRun(row, label, carrySince)
        │                                   └─ intake task run --session <row> --label <label> [--carry-since <iso>]
        │                                        appends run event R<n>; drops earlier open tasks (note "closed: <label> run started");
        │                                        carried ids (added at/after carry-since, before any run) join R<n>
        ▼
fold signal runWritten{seq} ──► runStart.written = true ──► ledger re-read (intake task show --json: current run only)
        │
        ▼
side pane / hook reply / compaction re-show all read flow.checklist = current run's tasks (dropped left out)
```

### Run switch rules (settled with the user, form "When a new run starts, the old run's unticked tasks close")

| Signal | Situation | Run switch | carrySince |
|---|---|---|---|
| claim | another workflow claims (a move-up included) | yes, label = new workflow's label | null |
| claim | the same workflow claims after its run finished (`stageFinishes(current)`) | yes | null |
| claim | the session is on the Checklist flow (no run claimed yet), or the last switch was a `clear` | yes | the current turn's start time |
| claim | the same workflow claims mid-run (a skill reload) | no | — |
| conversationCleared | `/clear`, Clear & make's clear | yes, label `clear` | null |
| any | the flow has a base (`flow.base` set: a manager row) | no, ever | — |
| cleared (`hostSessionChanged` alone) | process restart, no conversation clear | no | — |

- Tasks added in the same turn as the first workflow start carry into that run; older open tasks close (Q2). This
  holds after a `/clear` too: `--carry-since` carries by add time, whatever run (the `clear` run) the task was
  written in.
- A move-up closes the smaller run's tasks (Q1).
- Every run write passes `--carry-since`: the turn start for a first claim, else the switch's decision time, so the
  tasks the agent writes for the new run before the app's write lands (or while a failed write waits to retry)
  carry (cold read).
- The app writes the close, never the agent (Decided).
- A reopened task of an earlier run (`intake task reopen`) joins the current run.

### Ledger shape (Q3: runs go in the ledger)

- New event `run`: `{"event": "run", "run": "R<n>", "label": <text>, "carried": [<ids>], "at": <iso>}`; `R<n>` counts
  from R1 per ledger, never reused.
- The tool appends, under the one lock and in one write, the `run` event and one `state` event per earlier open task
  (pending or in progress, not carried) moving it to `dropped` with note `closed: <label> run started`.
- Every task's folded record gains `run`: the latest run event before its `add`, `null` before any run event; a
  carried id or a reopened task takes the run it joined.
- `TASK_FIELDS` gains `run`. `task show [--json]` prints the current run's tasks (the latest run, or every task when
  the ledger has no run event); `--all` prints every task with its run. `task show --json` keeps its version-1 object; each
  record in `items` gains `run`.
- `task run` is a ledger write: the checklist hook's subagent refusal (`TASK_WRITE` in `hook.py`) gains `run`.

### Reminder gate (Decided notices, same form)

- Work = a main-agent tool call that runs or changes something. A call the harness marks `readsOnly` (Claude Code:
  `Read`, `Grep`, `Glob`, `LS`, `NotebookRead`, `WebFetch`, `WebSearch`, `ToolSearch`, `Skill`, `TaskOutput`,
  `ListMcpResourcesTool`, `ReadMcpResourceTool`) counts as no work, like a `reports` app tool. An app tool keeps its
  contributed turn role. A Bash call always counts as work: the event carries the tool name and description, not the
  command, so a shell `intake task show` counts (a narrowing of the form's "task-list reads do not count", shown in
  the hand-off).
- The form skip is "a form is open in the session when the turn ends", read from the agent forms service, not "the
  last call was a form": work after an open form keeps the skip, and a form answered inside the turn no longer
  skips. `turn-work.ts` drops `endsOnUser`.
- The reminder names every in-progress task (ledger ids, or plan `Task <n>` numbers).
- A turn that ends on a plain-text question still gets the reminder (a test row pins it).
- The compaction re-show marks a running plan task `(in progress)`; the 10,000-character cut stays (R30.4).
- The edit-gate denial drops its "Open items carried over from before" list.

### Out of scope

- A per-run history view in the pane (the run stamp is its seam; nothing built behind it).
- Distinguishing a shell task-list read from other Bash calls.
- Whether `WIGLEY_SESSION_ROW` (the ledger's file name) survives an app relaunch (`flow-store.ts:18-19` says row ids
  are fresh per launch): unproven, not this plan's.
- The edit gate's Bash gap (R21.5).

### Design review (Decided)

- The ledger is the one record of a task's run and state; the app's `settledTaskIds` copy goes (one truth).
- The run switch is decided in the pure fold and written at the edge in main (`wigley:codebase-design`: return
  results, side effects at the edge); the write goes through the existing intake adapter, `session-tasks.ts`, which
  gains one function (deepens the seam the app already reads through).
- Which tools only read is harness knowledge, so the harness adapter marks it on the agent event (AGENTS.md: no
  harness knowledge outside its adapter); turn-work reads a neutral flag.
- The open-form read goes through the forms plugin's main export, not a slot another plugin writes.

## File Structure

Modified (app repo):

- `src/contracts/agent.ts` — `toolStarted` gains `readsOnly?: true`
- `src/plugins/claude-code/main/stream-decoder.ts` (+ its test) — marks Claude Code's read-only tools
- `src/shared/fake-agent-harness.ts` — lets a fake tool call carry `readsOnly`
- `src/plugins/workflow/main/turn-work.ts` (+ test) — `readsOnly` is no work; `endsOnUser` removed
- `src/plugins/workflow/declared/checklist-hook.ts` (+ test) — open-form skip, every running item
- `agent-plugin/scripts/checklist/hook.py` (+ `tests/test_hook.py`) — names every running item, plan running mark in the re-show, denial text, `TASK_WRITE` gains `run`
- `src/contracts/agent-forms.ts`, `src/shared/agent-forms/form-service.ts` (+ test) — `AgentFormOpenQuery.hasOpenForm(ownerId)`
- `src/plugins/forms/main/start.ts`, `src/plugins/forms/contract.ts` — main exports `hasOpenForm(sessionId)` and `addOpenFormSource`
- primer and audio-picker plugins (`manifest.ts`, `main/start.ts` + tests) — register their form services as open-form sources
- `src/plugins/workflow/manifest.ts` — `dependsOn.main` gains `forms`
- `src/shared/intake/session-tasks.ts` (+ test) — `SessionTask.run`, `startRun`
- `src/plugins/workflow/contract.ts`, `flow.ts` (+ `flow.test.ts`) — `runStart` and `turnStartedAt` replace `settledTaskIds`; run switch rules; `turnStarted` gains `at`, `runWritten` carries the re-read items
- `src/plugins/workflow/declared/build-main.ts`, `main/agent-signals.ts` (+ tests) — `MainWorkflow.label`; the turn start time reaches the fold
- `scripts/selftest.mts` — the self-test points `INTAKE_SESSIONS_ROOT` at a per-run temp folder
- `src/plugins/workflow/main/start.ts` (+ `start.test.ts`), `main/flow-store.ts` (+ test), `main/task-ledger-watch.ts` (+ test) — write the run, re-read, persist `runStart`
- `CHANGELOG.md` — one line per user-visible change, by each group (Bookkeeping)

Modified (ai repo):

- `wigley-agents/tools/intake/intake`, `wigley-agents/tools/intake/tests/test_intake.py`

Boundary rules: the app names no harness tool outside `claude-code` and the fake; `flow.ts` stays pure (no process
call); only `session-tasks.ts` runs `intake`.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 04 → 05 → 06

### Wave 1
- [x] [Ledger runs in `intake task`](01-intake-runs.md)
- [x] [Read-only tool calls are no work](02-read-only-calls.md)
- [x] [Reminder: open forms, every running task, re-show](03-reminder-text.md)

### Wave 2
- [x] [Run switch closes the earlier run](04-run-switch.md) — after 01, 03

### Wave 3
- [x] [Doc re-read](05-doc-re-read.md)
- [x] [Final verification](06-final-verification.md)

## Run log

Review base: 97e7a7414

### Groups
- 01 · deep · ai 1fe32b725 · diff read; Produces present (task run, show --all, run field, TASK_FIELDS); parse check · concerns: README omits date-alone refusal, run-event validation rules, carried task updated unchanged (for 05); a carried task may be one already closed when added after carry-since
- 02 · standard (compile fix on standard) · 5f5645590, 196381a2f · diff read; wave typecheck+lint clean after compile fix · concerns: other tests asserting exact toolStarted on Read/Grep/Skill not checked
- 03 · deep (layer fix on deep) · 841ef5102, e632cd728, b4e586d7d fmt · diff read; wave typecheck+lint clean after layer fix and oxfmt · concerns: workflow, primer, audio-picker now depend on forms (forms off takes them down); engine-fakes startEngineMainPart passes no forms fake; hasOpenForm still counts after detach
- 04 · deep · 9db0797f8 · diff read (Produces present: RunStart, runStart/turnStartedAt, at on signals, runWritten, MainWorkflow.label, SessionTask.run, startRun, TaskLedgerWatch.read); wave typecheck+lint clean after oxfmt · concerns: Done-when grep for settledTaskIds hits flow-store's load strip and its test (Decisions keep it); tests that claim without scripting a run now log a rejected intake run; sample self-test checklists after a run switch untested
- 05 · standard · f4bcad711 (app), 9d485e059 (ai) · diff read: every listed doc checked against code at d3ef1869e/d40366025; task grep hits left are unrelated or deliberate · concerns: design.md carrySince column now holds the deciding signal's time for non-first claims and clears
- 06 · opus-low · none · live: selftest --plugin workflow passed; drive runs tlt06b/tlt06c: run switch, same-turn carry, /clear, reminder all PASS (report 06-1.md) · concerns: drive runs have no sample auri.json; fake harness cannot write the ledger, so checks 2-5 ran on real Claude
### Contract changes
- RunStart: carrySince number|null + decidedAt -> kind ('clear'|'workflow') + carrySince number (review 12, 13). SessionTask gains required added; run required (review 3, 11). intake task show --json prints added. TaskLedgerWatch.read resolves {items, lastUpdated}. WorkflowMainExports.holdFoldsUntil. MainWorkflow.claims takes SkillStartedSignal.
### Rulings
- Two repos: app review base 97e7a7414 (above), ai review base e0a6a0abf (branch task-list-truth rebased on origin/main) — the plan targets both — main agent
- load_items split: domain fold vs load_tasks/TaskLedger with runs; run event leaves a carried task's updated unchanged; reopen joins current run on any closed->open state move · group 01 · group 01
- fakeForms kept in src/plugins/agent-form-fakes.test-support.ts; check-layers.mts admits forms contract there and the fakes in primer demo-steps test · group 03 · group 03
- oxfmt --write run by the main agent on three wave-1 files (formatting only, tooling carve-out) · main agent
- applyClaim answers only skillStarted (the only signal with at); conversationCleared.at is clock.now() in main; TaskLedgerWatch.read clears a pending debounce · group 04 · group 04
- settledTaskIds stays only in flow-store's loader strip of old files and its test; the Done-when grep is read as 'no live use' · main agent
- Review finding 2 fix departs from the finding: the run writer's re-read reports listChanged when a task's updated is at/after the turn start (floored to the second), since recording dropped reads would count the app's own task run as the agent's touch.
- Review finding 14: workflow exports holdFoldsUntil; managers holds every fold until managers.json and chat's restore have set its first bases.
### Review rounds
- Round 1 (pinned app 1d1ebf0f0, ai 1fe32b725): 5 lanes, NEEDS FIXES — 4 Important, 10 Minor, 1 pre-existing (left: cannot happen). Report: scratchpad review-1d1ebf0f0c8763423b9d05f5a92967674ff82c7b.md. Lead-applied 5ae645e98 (findings 1,5,6,7). Fix range app e8ba1f5ab, 41e67e57f, d3ef1869e + ai d40366025 (findings 2,3,4,8-14, BashOutput). Tier: High — run-write concurrency, startup fold ordering across plugins, ledger parse; re-review (correctness) runs.
- Round 2 (re-review of e8ba1f5ab..d3ef1869e + ai d40366025, correctness): NEEDS FIXES — 0 Important, 3 Minor. 3 (holdFoldsUntil comment) lead-applied 861f696a8; 2 (managers hold call untested) to a test worker; 1 (earlier-run task changed in the run-write window) is a repeat of R1#2 → Follow-up in docs/features/followups.md (Latent defects), per app AGENTS § Review taking the recommendation. Last cycle (2 of 2).
### Test gate
- Vitest picked (workflow, forms, primer, audio-picker, managers, claude-code, auto-compact, chatroom, shared/agent-forms, shared/intake, fake-agent-harness): 6202 tests; 1 failed (new managers hold test read the harness's first start's hold) → fixed in 66ef303c9 by its worker, managers suite 597/597 pass. Python: intake 40 OK, checklist hook 7 OK. typecheck + lint clean.
