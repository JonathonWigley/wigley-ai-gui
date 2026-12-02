# Checklist fix — plan

Feature: session task lists (the checklist) · Implements: none · Ticket: none
Target: `wigley-ai-gui` `main` (branch `checklist-fix`), and `ai` `main` for tasks 01, 03 and 06 · Written: 2026-12-02

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

Make the session task list tell the truth and nag only when it should, then move it onto the common `intake` method.

1. Five drawing defects (from the task-list study of 2026-12-02, 101 app sessions):
   - A1: an item in progress draws as pending on every stage that lacks `runsTasks`.
   - A2: an in-progress plan task outside the current wave draws as pending.
   - A3: a workflow claim empties the list but leaves `checklistReported` set, so the gate, the reminder and the
     re-show stay off for the new task.
   - A4: a `/clear` keeps the old list and its sent flag.
   - A5: in a plan run, the pane shows the plan while the reminder and re-show read the agent's own list.
2. The turn-end reminder fires only after a turn that did work and left the list untouched, and names the item in
   progress.
3. The session list becomes an `intake` ledger of kind `session`, written with `intake task …` shell calls and drawn
   by the app; `set_workflow_checklist` is removed.

## Architecture

Systems touched:

- **workflow plugin** (`src/plugins/workflow/`): `flow.ts` (the fold), `contract.ts`, the side pane's
  `page/workflow-view.ts`, `declared/checklist-hook.ts` (the hook's answer), `main/turn-work.ts`,
  `main/checklist-tool.ts` (removed in 07), `main/start.ts` (wiring).
- **sessions plugin**: `ContributeToolsOptions` gains `turnRoles`; sessions main answers `turnRoleOf`.
- **claude-code adapter**: `toolStarted` carries the bare app tool name.
- **Every tool contributor** marks its reporting and waiting tools.
- **auri agent plugin**: `scripts/checklist/hook.py` (edit, stop, compact), its tests, the `workflows-and-checklist`
  and `managing-workers` skills.
- **shared intake reader** (`src/shared/intake/`, new): runs `intake` and parses its JSON.
- **`ai` repo**: `wigley-agents/tools/intake/` gains the `session` kind and `intake task`; the wigley marketplace's
  `auri.json` drops `runsTasks`; its skills and the `workflow-gate` test switch from `set_workflow_checklist` to
  `intake task`.

## Preconditions

Re-run each by `wigley:make` before the first subagent starts.

| Claim | Command | At plan time |
|---|---|---|
| The `intake` command is on `ai` origin/main | `git -C ~/Documents/ai fetch -q && git -C ~/Documents/ai show origin/main:wigley-agents/tools/intake/intake \| grep -c '^LEDGER_KIND = "domain"'` | `1` |
| `intake` has no `session` kind yet | `git -C ~/Documents/ai show origin/main:wigley-agents/tools/intake/intake \| grep -c 'session'` (measured at plan time, re-verify) | only `--session` of `intake ledger` |
| `commit_write` is the one write path | `git -C ~/Documents/ai show origin/main:wigley-agents/tools/intake/intake \| grep -n '^def commit_write\|^def run_write'` | both present |
| `runsTasks` is read in these app files only | `git -C <app tree> grep -n runsTasks origin/main -- src agent-plugin` | `contract.ts`, `workflow-view.ts`(+test), `build-page.ts`(+test), `workflows-reader.ts`, `fixtures/sample-auri.json`, `contracts/contributions.ts`, `shared/contributions-schema.ts` |
| The marketplace `auri.json` sets `runsTasks` on 4 stages | `git -C ~/Documents/ai show origin/main:wigley-ai-marketplace/plugins/wigley/auri.json \| grep -c runsTasks` | `4` |
| Only the Claude adapter emits `toolStarted` | `git -C <app tree> grep -n "type: 'toolStarted'" origin/main -- src ':!*.test.ts'` | `stream-decoder.ts`, `preview-agent-events.ts`, `fake-agent-harness.ts` |
| Managers Gaps Plan's Manager flow and intake reader | `git -C <app tree> show origin/main:src/plugins/managers/main/intake-state.ts` and `git -C <app tree> grep -n 'MANAGER_WORKFLOW\|base:' origin/main -- src/plugins/workflow/contract.ts` | absent: not landed. Tasks 04 and 05 branch on this (see each) |

## Docs written ahead

Committed on `checklist-fix` in 180db8ee ("Docs ahead of checklist-fix plan"). Each marks what is not built yet as
"planned in `checklist-fix`, not built yet":

- `docs/features/workflow/design.md` — the conversation-cleared signal, a claim clearing `checklistReported`, the
  running state on every stage and group, the plan as the one list in a plan run, the checklist hook bullet (the
  list it reads, the base fallback and `tracksChecklist`, the reminder rule and its roles, naming the item in
  progress).
- `docs/features/feature-contributions/design.md` — the `runsTasks` row marked removed.
- `agent-plugin/skills/writing-auri-json/SKILL.md` — the `runsTasks` row marked removed.
- `agent-plugin/skills/workflows-and-checklist/SKILL.md` — a claim or `/clear` starts a new list, a plan run's one
  list, the manager bullet, the turn-end reminder.
- `docs/features/followups.md` — the edit gate's Bash gap.

Not written ahead, by decision: the `ai` repo's docs (the intake README, the wigley skills). That repo's `main` is
what every session reads, so they change in the tasks that build what they describe (03, 06). The wave-3 rewrite of
`workflows-and-checklist` and the README is task 07's, since it describes the removal of a tool sessions still call
until then.

## Mandatory Reads

- `wigley-ai-gui` `AGENTS.md`: § Architecture (plugin layout, contracts, layers), § README, changelog and boundary,
  § Running and testing (`npm test`, `npm run lint`, `npm run selftest -- --plugin <id>`), § Review.
- `~/wigley-agents/WigleyRepos.md` (both repos are wigley repos: worktree, then `wigley-push`).
- `~/Documents/ai/wigley-ai-marketplace/AGENTS.md` (tasks 01 and 06).
- `~/Documents/ai/wigley-agents/tools/intake/README.md` (tasks 03, 05, 06, 07).
- `docs/features/workflow/design.md` § the checklist and the checklist hook bullets (every app task).

## Design Overview

### After-state flow

```
agent ──Bash: intake task add|start|done|drop|batch──▶ ~/.local/state/intake/sessions/<row>.jsonl
                                                              │ (file watch, task 07)
                                                              ▼
            shared intake reader: `intake task show --session <row> --json`
                                                              │
                                                              ▼
 workflow main ── signal tasksRead / tasksChanged ──▶ foldFlow ──▶ SessionFlow.checklist (+ ids, notes)
       ▲                                                      │
       │ toolStarted{appTool} → turnRoleOf → TurnWork          ├──▶ page: side pane (running on every stage/group)
       │ chat.sessionCleared → conversationCleared             └──▶ workflow.checklist hook reply
       │ skillStarted → claim (resets checklistReported)              {reported, open, items, step,
                                                                        tracked, remind, running}
                                                                             │
                                                         hook.py edit / stop / compact prints it
```

In a plan run (a plan read), the hook's list is the plan's tasks, not the ledger.

### Decisions

Settled with Harness (form 1, #4402) and as Decided notices:

1. **Running draws on every stage and in every group** (A1, A2). An open item marked running, else the first open
   item not marked `running: false`, draws `busyStatus(flow)`: running while a turn or subagent runs, else paused.
   `runsTasks` is removed from the declared stage contract, the schema, the reader, the sample and the marketplace
   `auri.json` (no backwards compatibility: the user is the only user). A plan task reading `Status: in progress`
   draws the same state in any wave.
2. **A claim clears `checklistReported`** (A3), every claim, an own claim included. A read plan still counts as
   sent.
3. **`/clear` starts a new list** (A4): a new signal `conversationCleared`, from `chat.sessionCleared`, sets
   `checklist` to null and `checklistReported` to false. `cleared` (from `sessions.hostSessionChanged`) stays as it
   is, since it also fires on other host id moves.
4. **One list in a plan run** (A5, Q1): once a plan is read (`planIsList(flow)`: plan progress present, the check the
   pane already draws by), the pane, the hook and the tool all take the plan's tasks as the list. A
   `set_workflow_checklist` call answers that the plan is the list and folds nothing; a plan read that ticks a box or
   moves the running task touches the turn's list.
5. **Reminder only after a working turn that left the list untouched.** `remind` is true when the hook answers
   `stop` and the main agent's turn ran at least one tool call whose role is `work`, the turn changed no list, the
   turn does not end waiting on the user (a `waitsOnUser` call not followed by a `work` call; `reports` calls leave it),
   the list is tracked and has open items. A reply with no
   tool call is no work here (unlike `TurnWork.worked`, which still drives `unclaimedWork`).
6. **Tool roles come from the contributor.** `ContributeToolsOptions.turnRoles` maps a tool name to `reports` or
   `waitsOnUser`; left out is `work`. The Claude adapter adds `appTool` (the bare name) to `toolStarted` when the
   tool is one of the app's own MCP tools (`claudePluginToolName`'s prefix). Host tools (Bash, Edit, Agent, …) are
   always `work`.
7. **The reminder names the item in progress**: `item <n> "<text>" is in progress` when one is running, else the
   open count; a plan run gets texts that send the agent to the plan file. A ledger item is running only once
   `intake task start` set it in progress.
12. **The hook reads the ledger fresh.** The file watch lags a write, so the hook refreshes the session's ledger read
    before answering `stop`, and `edit` while the list is unreported (07).
13. **The marketplace `auri.json` change ships first.** The new schema rejects `runsTasks` and the app reads the
    installed wigley plugin, so 01 pushes that one `ai` commit at once through `wigley-push` (today's app treats
    the field as optional). The rest of the `ai` work (03, 06) is pushed at the close.
8. **The manager seam** (Managers Gaps Plan, #347): the workflow that decides tracking is the claimed run's
   (`flow.workflow` when it is not the Checklist flow), else `flow.base?.workflow`, else the Checklist flow.
   `MainWorkflow.tracksChecklist?: false` turns off the gate, the reminder and the re-show. Whichever plan lands
   second sets `tracksChecklist: false` on `MANAGER_WORKFLOW` and writes the base fallback (task 04's branch).
9. **The per-item method** (Q2): an `intake` ledger of kind `session` per app session, outside git, under
   `INTAKE_SESSIONS_ROOT` (default `~/.local/state/intake/sessions/`), file `<row id>.jsonl`. `intake task`
   subcommands change it, `batch` takes several ops on stdin. Domain ledgers and their JSON v1 output stay
   byte-identical. `set_workflow_checklist` is removed.
10. **The edit gate's Bash gap is a follow-up** (written ahead to `docs/features/followups.md`).
11. **The intake reader is shared** (`src/shared/intake/`), so the managers plugin and workflow parse one way. If
    Managers Gaps Plan's `intake-state.ts` is on main when task 05 runs, 05 lifts its parsers and runner there and
    points managers at them; otherwise 05 writes the module and Managers Gaps rebases onto it.

### Out of scope

- Gating Bash edits (follow-up, written ahead).
- Removing old session ledgers or any ledger cleanup (follow-up from task 07).
- The Initiatives section and the Manager flow (Managers Gaps Plan).
- `batch` for domain ledgers.

## File Structure

### Shared names

| Name | Where | Produced by | Used by |
|---|---|---|---|
| `type TurnRole = 'work' \| 'reports' \| 'waitsOnUser'` | `src/plugins/sessions/contract.ts` | 02 | 02, 04 |
| `ContributeToolsOptions.turnRoles?: Readonly<Record<string, Exclude<TurnRole, 'work'>>>` | same | 02 | 02, 07 |
| `SessionsMainExports.turnRoleOf(appTool: string): TurnRole` | same | 02 | 02 |
| `toolStarted.appTool?: string` | `src/contracts/agent.ts` | 02 | 02 |
| `TurnWork.reminderDue(sessionId): boolean`, `TurnWork.touchList(sessionId): void` | `src/plugins/workflow/main/turn-work.ts` | 02 | 04, 07 |
| `busyStatus(flow)` (exists) | workflow page | — | 01 |
| `MainWorkflow.tracksChecklist?: false` | `src/plugins/workflow/contract.ts` | 04 | 04 |
| `WorkflowSignal { type: 'conversationCleared' }` | same | 04 | 04, 07 |
| `ChecklistHookReply` gains `tracked: boolean`, `remind: boolean`, `plan: boolean`, `running: { number: number; text: string } \| null` | `declared/checklist-hook.ts` | 04 | 04, 07 |
| `runningItems` (moved), `planIsList(flow)`, `planItems(flow, format)` | `src/plugins/workflow/running-items.ts` | 04 | 04, 07 |
| `ChecklistItem` gains `id?: string`, `note?: string` | `src/plugins/workflow/contract.ts` | 07 | 07 |
| `intake task show --json` → `{"version":1,"ledger":<row>,"kind":"session","items":[{"id","text","state","note","updated"}]}` | `ai`: `wigley-agents/tools/intake/intake` | 03 | 05, 07 |
| `intake task path --session <row>` → the ledger's absolute path | same | 03 | 05, 07 |
| `readSessionTasks(run, rowId): Promise<SessionTask[]>`, `sessionLedgerPath(run, rowId): Promise<string>`, `interface SessionTask { id; text; state: 'pending'\|'in progress'\|'done'\|'dropped'; note: string \| null; updated: string }` | `src/shared/intake/session-tasks.ts` | 05 | 07 |
| `PlatformPrograms.intake` | `src/contracts/platform.ts` | 05 | 05, 07 |
| `WorkflowSignal { type: 'tasksChanged'; items: readonly ChecklistItem[]; live: boolean }` (replaces `checklistReported`) | `src/plugins/workflow/contract.ts` | 07 | 07 |
| `SessionFlow.taskLedger: readonly ChecklistItem[] \| null`, `SessionFlow.settledTaskIds: readonly string[]` | same | 07 | 07 |
| `ChecklistHookReply.running` gains `id: string \| null` | `declared/checklist-hook.ts` | 07 | 07 |
| `createTaskLedgerWatch(deps): { watch(sessionId), refresh(sessionId) }` | `src/plugins/workflow/main/task-ledger-watch.ts` | 07 | 07 |
| `WorkflowHooks.foldTasks(sessionId, items)` (replaces `callChecklistTool`) | `src/plugins/workflow/contract.ts` | 07 | 07 |

### Boundary rules

- `src/shared/intake` is a new shared layer: task 05 adds its rule line to `check-layers.mts` and allows it in the
  workflow plugin's `main/` (and managers' `main/` when 05 lifts managers' reader).
- workflow main reads tool roles only through sessions' exported `turnRoleOf`; no plugin imports another's tool
  list.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 02 → 04 → 07 → 08

### Wave 1
- [x] [Running state on every stage and group; runsTasks removed](01-running-everywhere.md)
- [x] [Tool turn roles and the reminder-due rule](02-turn-roles.md)
- [x] [intake: the session kind and `intake task`](03-intake-session-kind.md)

### Wave 2
- [x] [One list, the claim and clear resets, and the reminder](04-one-list-and-reminder.md) — after 01, 02
- [x] [Shared intake reader](05-shared-intake-reader.md) — after 03
- [x] [wigley skills and the workflow-gate test on `intake task`](06-wigley-docs-intake-task.md) — after 03

### Wave 3
- [x] [The session list from the ledger; set_workflow_checklist removed](07-ledger-list.md) — after 03, 04, 05

### Wave 4
- [x] [Doc re-read](08-doc-re-read.md) — after 01, 03, 07
- [x] [Final verification](09-final-verification.md)

## Run log

Review base: 6351c1e4

### Groups
- 01 · standard · 4a9df2e0 (app) · a8a381e9c (ai, pushed) · diff read: busyStatus on every stage, laterGroups draw openItemState, runsTasks gone from all 7 files + fixture + auri.json; wave 1 typecheck passed · concerns: SKILL writing-auri-json line 81 still names runsTasks (task 08's doc re-read)
- 02 · hard · cdf8cdfd · diff read: TurnRole, turnRoles, turnRoleOf, toolStarted.appTool, createTurnWork({roleOf}), reminderDue, touchList present; wave 1 typecheck passed · concerns: turnRoleOf literal only in sessions start, workflow start.test and engine-fakes (others are Picks/casts the compiler does not name); turnRoles test rows in agent-commands, chatroom, chat, forms, audio-picker, workflow start (2), plan-capability; design.md still marks roles planned (task 08)
- 03 · deep · 6b4b9aa83 (ai) · diff read: every intake task subcommand, sessions root, <row>.lock flock, show --json shape present; both files parse · concerns: a concurrent show can see part of a batch; a crashed partial append blocks later writes until fixed by hand; lock test assumes BlockingIOError on macOS; NUL in row unguarded
- 04 · deep · 2074256b · diff read: conversationCleared, tracksChecklist, running-items.ts (runningItems, planIsList, planItems), ChecklistHookReply fields, checklistHookHandler deps, hook.py pinned texts present; wave 2 typecheck passed, Python parses · concerns: touchList from a plan read outside a live turn creates a harmless turn entry; start.test plan-tick row relies on one settled() covering watch, re-read and fold; oxfmt not run; workflow design.md 'planned, not built yet' left for 08
- 05 · hard · f4f55536 · diff read: SessionTask, IntakeRun, parseSessionTasks, readSessionTasks, sessionLedgerPath, PlatformPrograms.intake with candidates present; wave 2 typecheck passed · concerns: node-processes.test.ts edited outside the file list (PlatformPrograms literal); parse does not check ledger; no CHANGELOG (internal until 07); oxfmt not run
- 06 · standard · 4efe08f31 (ai) · diff read: five skills name no set_workflow_checklist (git grep empty over marketplace and wigley-agents/tools), gate fixture changed, manifests 3.15.0; gate test parses · concerns: none
- 07 · deep · bc3207b5, d0d0d2f8 · diff read; wave 3 typecheck passed after the test-row type fix (d0d0d2f8) · concerns: plan-watch had no timer debounce to copy; WorkflowHooks does not exist, so foldTasks went on WorkflowSelfTestHooks; turn-work.test.ts and AGENTS.md edited outside the file list; README does not say the app needs intake on PATH
- 08 · standard · 32c02475 (app), 4452505e6 (ai) · diff read; the three Done-when greps are empty in both repos; doc-only, so the wave has nothing to compile · concerns: README.md (app) Requirements gained an intake bullet outside the file list; feature-contributions design.md ~818 SessionFlow sketch still lists only checklistReported; workflow/design.md role lists summarized from turnRoles sites; scheduled-tasks offline row removed without reading offline code
- 09 · wigley:opus-medium · pending (this commit) · Live drive run live09 on the real Claude CLI, worktree intake on PATH, worktree agent-plugin loaded: list in pane running→paused, claim keeps open item and gates the Write naming it, /clear resets the same way, chatroom_read-only turn no reminder, Edit turn reminder names the running item, sample-large plan's tasks in the compaction text (hook.py compact by hand). Defect found: plan list compaction footer named intake task; fixed with a test row. · concerns: Drive /clear set off a real auto-retro under the user's HOME and left a stale learning-ledger lock (asked through Harness); follow-up added. Not checked: a real Claude Code compaction.
### Contract changes
- 04 planIsList(flow): boolean → type predicate 'flow is PlanListFlow' (PlanListFlow exported) · why: the pane reads flow.plan.progress without a cast · consumers: 07
- 04 planItems as planned, plus exported planItemGroups(progress, format): PlanItemGroup[] (the pane's groups() mapping) that planItems flattens · why: the pane needs group numbers · consumers: 04 pane, 07
- 04 checklistHookReply(flow, workflow) → checklistHookReply(flow, context: ChecklistHookContext {workflow, tracking, planFormat, reminderDue}); checklistHookHandler deps as planned · consumers: 07
- 04 ChecklistReportResult = 'set'|'noFlow'|'planRun' exported from main/checklist-tool.ts; ChecklistToolDeps and WorkflowDriveDeps reportChecklist resolve it · consumers: 07
- 07: drive action reportChecklist → foldTasks {sessionId, items} returning {accepted}; WorkflowSelfTestHooks.foldTasks replaces callChecklistTool (no WorkflowHooks type exists)
- 07: createTaskLedgerWatch(deps {run, files, paths, timers, log, taskLedgerOf, fold}) → {watch, refresh}; also exports intakeRunOf and TASK_LEDGER_DEBOUNCE_MS = 200
- 07: hook.py gains denial_text, item_line, CHECKLIST_DENIAL_CARRIED and CHECKLIST_DENIAL_CARRIED_FOOTER
- TaskLedgerWatch gains readable(sessionId); checklist hook deps and ChecklistHookContext gain tasksReadable · fix cycle 1 (finding 4) · consumers: checklist hook, workflow start
- parseSessionTasks(json) → parseSessionTasks(json, rowId), rejecting another row's ledger · fix cycle 1 (finding 16) · consumers: task-ledger-watch
### Rulings
- Review base is the app's 6351c1e4; the ai repo's base is 1f199c7d8 (worktree ai-checklist-fix for 03/06/08, ai-checklist-fix-auri-json for 01's auri.json push) — two repos, two bases — main agent
- 01: auri.json drop of runsTasks pushed ahead of the app (ai main a8a381e9c, wigley 3.14.2). Ruling from the worker: SidePane_RunningItems_FollowTheMarks now runs with turnRunning true, since the stage no longer sets the open-item state.
- 02: reportChecklist calls touchList after checklistReported, so a drive report touches the list too · group 02
- 02: one requireListedTools helper checks offline and turnRoles keys · group 02
- 03: commit_write left unchanged; session writes go through a new locked_write (commit_write's folder/message have no meaning for a session ledger). Departs from the Decisions line's wording, not its behaviour · group 03
- 03: batch refuses an empty array, non-object ops, unknown fields, non-string fields and an add whose state is not open; empty --note/--why refused · group 03
- Preflight: src/plugins/managers/main/intake-state.ts, SessionFlow.base and MANAGER_WORKFLOW are absent on the branch, so 04 builds only the claimed-run and Checklist branches of trackingWorkflowOf and 05 writes only the session module (Managers Gaps Plan rebases onto both)
- ai worktree ai-checklist-fix rebased onto local main (a8a381e9c, 01's pushed 3.14.2) before 06, so 06 bumps 3.14.2 to 3.15.0
- 04: trackingWorkflowOf is workflowOf(flow) ?? null (no base on the branch: claimed-run and Checklist branches are one lookup) · group 04
- 04: a plan's first read counts as a list change; planTasksMoved compares count, done and running, not text · group 04
- 04: a session with no flow answers tracked true, reported false, so edit still denies there · group 04
- 04: fixed stale docs/features/feature-contributions/design.md:646 ('no claim resets') · group 04
- 05: main.ts unchanged (intake takes no setting); src/main layer entry does not list src/shared/intake since main.ts does not import it · group 05
- 06: nearby 'send the list' prose reworded to 'write'; gate row drops both checklist must-not-hold fragments (no other row read them) · group 06
- Ledger folds use origin observed · group 07
- The hook refreshes only for a session with a flow · group 07
- A running item with a null id falls back to the open count in the reminder · group 07
- A manager keeps no list, per managing-workers · group 07
- No follow-up removed: the headless-note follow-up reworded to name set_workflow_step/set_workflow_plan · group 08
- workflow/design.md hook bullet says no workflow sets tracksChecklist false yet; the Managers Gaps Plan updates the line when base and the Manager flow land · group 08
- workflows-and-checklist SKILL.md already matched (07 rewrote it), no edit · group 08
### Review rounds
- Round 1 · implementation review at app 8f0fac99 + ai a8a381e9c/ab5dcfeb3/4efe08f31/4452505e6 · 5 lanes (c1 ledger path, c2 engine, c3 turn roles, pd1 01/02/04, pd2 03/05-08) · Verdict: NEEDS FIXES · 7 Important, 21 Minor, 1 pre-existing; 0 lead-applied; 4 fix workers dispatched; findings 20 and 22 to Harness as questions · report scratchpad/review-8f0fac99.md
- Fix range 1 (app 4ca2c277, ac6f12e6, 6bb19771; ai 7c765f956) · risk Medium: changes edit-gate tracking, ledger-watch retry and turn-role behaviour · typecheck passed, Python parses · re-review: correctness on the fix commits
- Round 2 · re-review of fix range 1 (correctness) · NEEDS FIXES · every fixed finding closed; 1 Important (WigleyRepos research exemption), 5 Minor incl. 2 repeats (R1#6 watch-throw row, R1#9 comment length) sent to Harness; fix cycle 2 dispatched · report scratchpad/review-lane-rr1.md
- Fix range 2 (re-review findings 1-6 incl. repeats R1/R2 per Harness #4612) · risk Low: comments, docs, a per-kind logged-once key and one test row · typecheck passed, oxfmt applied to the touched files · closed on commit and compile; last cycle
### Test gate
- Full npm test: first run 3 failed (stale hook-test harness lacking a readable ledger; side-pane row expecting pending where task 01 draws paused) + 4 oxfmt files; fixed on the test side in 03114736; rerun 951 files / 22000 tests passed, lint clean
- Python: checklist hook 4 OK (run from agent-plugin/scripts/checklist), intake 27 OK, workflow-gate 23 OK · selftest --plugin workflow exit 0
