# Workflow

Workflows are declared in an agent plugin's `auri.json`, which the `workflow` plugin reads (`docs/features/feature-contributions/design.md`). Before shareable-app each level was a plugin of its own (`workflow-small`, `workflow-medium`, `workflow-large`, `workflow-spike`); those are gone, and this doc describes the declared engine.

**Contents**

- **Status** — what is built now and where each workflow is declared.
- **Vocabulary** — workflow, level, flow, stage, status, signal, checklist, run log, main action.
- **Large's stages** — each Large stage: when a session enters it, what it shows, and its actions.
- **Small's stages**, **Medium's stages** and **Spike's stages** — the same columns for the other three workflows.
- **Base flows** — a flow another plugin sets on a session over its claimed run, and the built-in Manager flow.
- **Declared workflows** — how an `auri.json` entry becomes a workflow, and how to change or add one.
- **Signals** — the agent events, session events and reported steps the flow folds, the two tools, the claim rule,
  inferred steps, the run switch, the reminder gate, the stale-list gate and the run log.
- **Where it draws** — the row chip, the composer strip with its trail, and the side pane.
- **Auto-start** — the `workflow.autoStart` setting that runs a stage's `auto` action by itself, and its countdown.
- **Review hold** — a stage a worker is held at for its manager's review: the record, saving, the commands and their refusals, the override and what shows.
- **Keys** — the `<Leader>w` group.
- **Decisions** — choices a future change would otherwise reopen.
- **Out of scope** — what waits for a later workflow or adapter.

The `workflow` plugin is the engine for the user's wigley workflows. It shows each Chat-tab session's place in the
workflow that session runs, with the next step one press away. The wigley plugin's `auri.json` declares four workflows:
Small (Explore › Make › Review › Close), Medium (Interview › Make › Review › Fix › Close), Large
(Primer or Explore › Interview › Plan › Cold read › Make › Review › Fix › Close) and Spike (Interview › Make ›
Review › Close, looping per ask). The level skill a session starts picks
its workflow. The app moves the stage on the facts it sees — skill starts, the main agent's file writes and forms, and
plan folders — and a step the agent reports wins over an inferred one for the rest of that turn. A good
outcome: every session row says where its run stands, and a new workflow or a changed stage is one `auri.json` edit,
with no engine edit. This doc holds the engine and every stage; `docs/features/workflow-levels/design.md` is
the short why of the levels.

## Status

Built. The engine is `src/plugins/workflow/`: `declared/` turns each `auri.json` workflow into its main and page halves,
`plan/` is the plan capability, the built-in Checklist flow is the fallback, and the built-in Manager flow is the one base
flow (§ Base flows). It builds on the clear, the agent events
and the row parts that earlier plans landed (`chat.agentEvent`, `sessions.hostSessionChanged`, `addRowPart`). The fake
agent harness runs the sample workflows from `main/sample-large-selftest-script.ts` and `main/sample-selftest-scripts.ts`,
and the level-skill checks from `main/level-selftest-script.ts`.

## Vocabulary

- **Workflow** — a named set of stages a session runs, declared in an agent plugin's `auri.json`. Spike, Small, Medium and
  Large are the wigley plugin's four; the built-in Checklist flow (§ Declared workflows) is the one every session starts on.
- **Level** — the user's word for a workflow: Small, Medium and Large in their size order, and Spike outside it. The app's **Effort** control is Claude's reasoning
  effort, a different thing, so nothing here is called effort.
- **Flow** — one session's place in its workflow: the workflow, its stage, its checklist and the fields a declared
  workflow keeps (`flow.plan`: the plan folder and its progress; `flow.counters`; `flow.countdownEndsAt`). Main holds one flow per
  session and keeps it in the plugin data. A session starts on the Checklist flow, and a flow stays there until a workflow
  claims a skill.
- **Base** — a flow another plugin sets on a session (`setBase`), drawn over the session's claimed run, which then
  runs nested under it: the Manager flow on a manager row (§ Base flows).
- **Stage** — one step of a workflow, one entry of a workflow's `stages` (§ Declared workflows). Chat's **step** (a tool, thinking or raw
  entry) and the tower's **plan step** are different things.
- **Status** — what a stage is doing now: running, paused, ready or done. A step not reached is pending.
- **Signal** — one input the flow folds: an agent event, a clear, a reported step or checklist, or a workflow's own event
  (§ Signals).
- **Trail** — the stepper's row of step words, each workflow's own steps: Explore to Close for Small, Interview to Close for
  Medium and Spike, Primer or Explore to Close for Large.
- **Checklist** — the work items the side pane shows. Once a plan is read, the plan's tasks are the list in any
  workflow; otherwise it is the current run's tasks in the session's task ledger, which the agent writes with
  `intake task` and the app reads (§ Signals, `tasksChanged` and The run switch).
- **Run log** — `runs.jsonl`, one line per finished workflow (§ Signals).
- **Main action** — the one action of a stage that `ww` runs, the strip's one button and the first of the side pane's buttons. A stage with no button has none.
- **Key-only action** — an action that runs from its own `Space w` key and draws no button (`keyOnly`).

## Large's stages

| Stage | A session enters it when | Label and status | Status line | Button actions (main action first) | Key-only actions |
|---|---|---|---|---|---|
| idle | a plan is handed away (Make in new session), or Dismiss on closed | none: nothing draws | none | none: a feature starts from its skill call | none |
| primer | `wigley:feature-primer` starts | Primer, running or paused | `Primer · running` | none | none |
| explore | `wigley:feature` starts in primer, idle or closed (or claims the flow from another workflow), which forgets any earlier plan; the agent reports `explore` in a feature run | Explore, running or paused | `Explore · paused` | none | Open plan, once a plan is written |
| interview | the agent reports `interview` in a feature run, or the main agent opens a form (`ask_round`) in explore | Interview, running or paused | `Interview · running` | none | Open plan, once a plan is written |
| plan | the agent reports `plan` in a feature run | Plan, running or paused | `Plan · running` | none | Open plan, once a plan is written |
| cold read | the agent reports `cold_read` in a feature run | Cold read, running or paused | `Cold read · running` | none | Open plan, once a plan is written |
| plan ready | in explore, interview, plan or cold read, a turn ends or the plan changes while the session's `plan-*/plan.md` holds a box under Tasks and no turn or subagent runs | Make, ready; held for the manager's review while a manager presents the worker (§ Review hold) | `Make · ready`, `Make · plan approval` or `Make · revising` | Clear & make (Cancel during the countdown), Make in new session | Open plan |
| make | `wigley:make` starts in primer, idle, a feature run, make or closed (or claims the flow from another workflow); the agent reports `make` in review or fix | Make, running or paused | `Make · running 3/8`, counting every box but the final verification task, which make runs after its review | none | Resume make, Open plan |
| review | `wigley:review` starts in make or fix; the agent reports `review` in make or fix; or, in make, the plan's Run log gains a review round logged after make started (Resume make from review, fix or land keeps the stage until make reports its step) | Review, running or paused | `Review · running · round 2` | none | Resume make, Open plan |
| fix | the agent reports `fix` in make or review | Fix, running or paused | `Fix · running · cycle 2` | none | Resume make, Open plan |
| land | `wigley:wrap-up` starts, or the agent reports `close`, in make, review or fix: the run's test gate, live checks and wrap-up before the plan folder goes | Close, running or paused | `Close · running` | none | Open plan |
| closed | in make, review, fix or land, a plan folder that was read goes missing (`wigley:make` naming a folder not written yet waits in make for its `plan.md`) | Close, running while a turn or subagent runs, then done | `Close · done · 9/9` | Retro | Dismiss |

A **feature run** is the stages explore, interview, plan, cold read and plan ready. A report moves the flow only from
one of them. A session in no workflow starts at no stage: Large's flow enters idle only through a handed-off plan or
Dismiss. `wigley:make` starting claims the flow for Large when another workflow or none holds it, and moves a Large flow
to make from primer, idle, a feature run, make or closed; a reload in review, fix or land keeps the stage, so Resume
make from review, fix or land keeps the stage until make reports its step. `land` shares
its trail slot with closed, so the trail ends at one Close. A standalone `wigley:explore` or `wigley:review` shows its level and trail through the level
skill that started the run.

Running means the flow is busy: a turn or a subagent at any depth runs. A permission prompt or an open round waits inside a running turn, so it reads as running, and chat or forms puts Needs you on the row. Paused means nothing runs. A paused run sets no Needs you: a turn that waits on the user ends on a round, which sets it, so a paused run is an agent that replied, and the row keeps chat's Done or Error (Row label, below).

- **Clear & make** clears the session (the row and its tabs stay, a new conversation starts) and sends
  `/wigley:make <plan folder>`. It is disabled while the session is busy: a turn or a subagent runs.
- **Make in new session** starts a background session in the same folder with `/wigley:make <plan folder>` through
  chat's `launch`, hands the plan to it, and returns this session to idle. One plan shows in one session. A plugin
  that ties a session to others adds a reader with `addLaunchLink`: the launch carries the starter and cards the reader
  gives for the plan session, and the reader hears the new row's id as soon as the row exists.
- **Resume make** shows when the plan has open boxes, and is enabled only when the session is not busy, as after a
  relaunch or a crash. It clears and sends make again; make reads its own Run log back.
- **Open plan** opens `plan.md` in Docs mode (`openDoc`).
- **Retro** sends `/wigley:retro` in the same session, which holds the run's context.
- **Dismiss** returns a closed session to idle. A closed session also leaves on its next flow skill, and goes back to
  the stage it closed from (make, review or fix) when its plan folder is read again while its turn or a subagent
  runs: the folder left with a branch switch or checkout and came back, so the run never ended. A closed session reads
  its plan folder again at each turn or subagent start or end and each file write.

The last `plan.md` written in a session is its plan. `wigley:make`'s argument names the plan when it is a plan
folder. Only the main agent moves the stage, with one exception: a subagent's write of a `plan-*/plan.md` names the
plan, since `wigley:feature` drafts the plan in a subagent. Any other skill or write by a subagent is not a signal, and
a subagent's `set_workflow_step` call succeeds and changes nothing (§ Signals).

A plan folder has a copy in each checkout of its repo: the same repo-relative folder in the main clone and in each git
worktree of that clone. A `wigley:make` run in a worktree ticks the worktree's copy, often through a shell, so the app
must learn which copy the run writes. The run reports it two ways, and the latest report wins:

- **`plan.py`** — every progress write (`base`, `start`, `land`, `strike`, `log`) in a session the app started writes
  `{"planDir": <absolute folder>}` to `plan-runs/<row id>.json` in the app's endpoint folder, read
  from `WIGLEY_AI_GUI_ENDPOINT_DIR` and `WIGLEY_SESSION_ROW`. It writes the file directly, with no temp file and
  rename, since the macOS watcher can miss a rename's target name. A failed write warns and never fails the command, and
  `close` writes nothing.
- **`set_workflow_plan`** — the agent's tool, which the plan capability (`src/plugins/workflow/plan/`) contributes while an enabled workflow keeps a plan. It takes `folder`, refuses one with no
  `plan.md`, and a subagent's call changes nothing. `wigley:make` calls it once it knows the folder it works in.

A reported folder is read alone. With no report, or once the reported folder holds no `plan.md`, the plan capability reads the
**moved copy**: a copy whose progress differs from the main tree's copy and is not behind it (no fewer ticked boxes, and no task's `Status` ranked before main's for the same task document; the order is not started, in progress, done, and a status outside that order is never behind), the most recently
modified of them when several differ, else the main tree's copy. A fresh worktree checks out the main tree's progress,
and an idle worktree left behind main has fewer ticked boxes or an earlier `Status`, so neither wins, however new its files' modified times
are. A report that moves the flow off an unreported folder with the same plan folder name under the same feature folder keeps that folder in the flow's state, saved with it, and a report of any other folder keeps none; once a reported folder lists no copies, as a worktree removed after its merge does, the watch lists the copies, and decides whether the plan is gone, from the main tree's copy it last listed, else from that kept folder, so an app restart still finds the main tree's copy. A plan outside a git clone (`~/wigley-features/`) has one copy. A report
applies when its file changes; a row's file stays after the row ends, since the live `Files.trash` would fill the
user's Trash, and a new row never reuses an old row's id.

## Small's stages

The first claim of `wigley:small` puts the flow in scope. A report moves the flow from any Small stage, since the agent
reports each step as it reaches it, and the facts below move it when the agent reports nothing (Inferred steps, § Signals).
A reload of `wigley:small` mid-run keeps the stage. The status line is the label, the status and the progress, as for
Large's rows.

| Stage | A session enters it when | Label and status | Status line | Button actions | Key-only actions |
|---|---|---|---|---|---|
| scope | `wigley:small` claims the flow, or starts again in scope, done or answered | Explore, running or paused | `Explore · running` | none | none |
| build | the agent reports `make`, or the main agent writes a file in scope | Make, running or paused | `Make · running 2/5`, the checklist's `<checked>/<total>` once a checklist holds items | none | none |
| check | the agent reports `review`, or `wigley:review` starts in scope or build | Review, running or paused | `Review · running` | none | none |
| land | the agent reports `close`, or `wigley:wrap-up` starts in scope, build or check | Close, running or paused | `Close · running` | none | none |
| done | the agent reports `done`, which writes the run log line | Close, running while a turn or subagent runs, then done | `Close · done` | none | none |
| answered | the agent reports `answered` for a session that only answered and built nothing, which writes the run log line | Answered, no status: a neutral tag with no check, off the trail, so every step reads pending; a turn ending here while another session is viewed reads `answered` on the row until the user views it (Row label, below) | `Answered` | none | none |

## Medium's stages

The first claim of `wigley:medium` puts the flow in interview, and a second ask after done returns it there and resets
the fix count. A reload mid-run keeps the stage.

| Stage | A session enters it when | Label and status | Status line | Button actions | Key-only actions |
|---|---|---|---|---|---|
| interview | `wigley:medium` claims the flow, or starts again in interview or done; the agent reports `interview` | Interview, running or paused | `Interview · running` | none | none |
| build | the agent reports `make`, or the main agent writes a file in interview | Make, running or paused | `Make · running 2/5`, the checklist's `<checked>/<total>` once a checklist holds items | none | none |
| review | the agent reports `review`, or `wigley:review` starts in interview, build or fix | Review, running or paused | `Review · running` | none | none |
| fix | the agent reports `fix`; entering fix from another stage counts one fix cycle | Fix, running or paused | `Fix · running · cycle 2` after the first cycle | none | none |
| land | the agent reports `close`, or `wigley:wrap-up` starts in interview, build, review or fix | Close, running or paused | `Close · running` | none | none |
| done | the agent reports `done`, which writes the run log line | Close, running while a turn or subagent runs, then done | `Close · done` | none | none |

## Spike's stages

The first claim of `wigley:spike` puts the flow in interview. Each stage answers its own reported step from any stage,
so the flow loops: make and review repeat for each ask, and a round in the middle of the loop goes back to interview,
as does a form the main agent opens in make or review. A claim after done returns the flow to interview; a reload
mid-run keeps the stage.

| Stage | A session enters it when | Label and status | Status line | Button actions | Key-only actions |
|---|---|---|---|---|---|
| interview | `wigley:spike` claims the flow, or starts again in interview or done; the agent reports `interview`; or the main agent opens a form (`ask_round`) in build or check | Interview, running or paused | `Interview · running` | none | none |
| build | the agent reports `make`, or the main agent writes a file in interview | Make, running or paused | `Make · running 2/5`, the checklist's `<checked>/<total>` once a checklist holds items | none | none |
| check | the agent reports `review`, or `wigley:review` starts in interview or build | Review, running or paused | `Review · running` | none | none |
| land | the agent reports `close`, or `wigley:wrap-up` starts in interview, build or check | Close, running or paused | `Close · running` | none | none |
| done | the agent reports `done`, which writes the run log line | Close, running while a turn or subagent runs, then done | `Close · done` | none | none |

Small's, Medium's and Spike's entries declare no actions, so `Space w w` logs `nothing to run` there. `done` shares its trail slot with `land`, so the trail still ends at Close.

A session on the Checklist flow draws nothing but the `No workflow` tag, after a live turn with agent work ends while
no level skill has started (`flow.unclaimedWork`). A finished run whose session does new work with no level skill
returns to the Checklist flow, so it tags the same way (The run switch, § Signals). The tag is the wigley plugin's choice: each of its four declarations
sets `flagsUnclaimedWork`, and a plugin that leaves it out never tags a session.

## Base flows

A **base** is a flow another plugin puts a session on, over whatever run the session's skills claim:
`setBase(sessionId, base)` on the engine's main exports, with `base` a `FlowBase` — `{ workflow, stage, needYou }`,
`needYou` being a count the setter keeps — or null to take it off. The engine's one base workflow is the built-in **Manager flow**, beside the Checklist flow in
`src/plugins/workflow/contract.ts`; the `managers` plugin sets it on each manager row
(`docs/features/managers/design.md` § The Manager flow). The engine names no plugin that sets a base.

- **The base holds the row; claims still run.** A skill the session loads is claimed and folded as in any session.
  That claimed run is the session's flow proper (`flow.workflow`, its stage, checklist, plan, counters and run log
  line), and it runs nested under the base. A claim never moves the row off its base. A claim and work resumed after
  a finished run switch a base row's run as they do any session's, so a manager's own runs each get a fresh list;
  a `/clear` on a base row starts no run.
- **The setter owns the base.** No agent event, report or claim moves the base's stage or count; only `setBase` does,
  folded as a `baseSet` signal. The engine holds each session's base for the app run, gives it to a flow that opens
  later, and never saves it in `flows.json`, so the setter sets it again at each start. The engine's
  `holdFoldsUntil(until)` export holds every chat and sessions fold until `until` settles: the managers plugin holds
  it until its first bases are set, so no event folds on a manager row before its base.
- **No `No workflow` tag.** A session with a base never marks unclaimed work.
- **No pane of its own.** A base draws its tag and, with no claimed stage, the strip's status line; it draws no side
  pane section. What the setter lists draws through the setter's own hub section (the managers plugin's Initiatives,
  `docs/features/managers/design.md` § The manager's side pane).

The Manager flow (`manager`, badge `Mg`) claims no skill and never finishes. The `managers`
plugin picks its stage, the first that applies:

| Stage | Set when | Label and status | Chip |
|---|---|---|---|
| waiting | the manager's row shows Needs you: its own form, a worker's form it passed, a primer or a permission prompt waits on the user | Waiting on you, no status: a neutral tag | `Waiting on you · 2 need you` |
| reviewing | a worker's round is held for this manager's review, before the user sees it or after the user answered | Reviewing, running or paused | `Reviewing · 2 need you` |
| managing | neither | Managing, running or paused | `Managing · 2 need you` |

Its `needYou` is the count of the manager's open initiatives that wait on the user (`docs/features/managers/design.md`
§ Initiatives). Each stage's progress, ` · {base.needYou} need you`, reads it, so with none the tag reads the label
alone. Its stages sit outside the stepper. Its declaration's `sidePane`
(`checklist`, titled `Manager`) never draws, since the pane draws only for a session's claimed workflow and no skill
claims this one.

## Declared workflows

A workflow is one entry of the `workflows` array in an agent plugin's `auri.json`: its claims, stages, triggers,
actions and templates. The schema, and every field a stage takes, are in `docs/features/feature-contributions/design.md`
§ Section: workflows. The stage tables above are the wigley plugin's own entries, in
`wigley-ai-marketplace/plugins/wigley/auri.json`, the truth for the four. The app holds a fixture copy of them, for the
self-test and demo, in `src/plugins/workflow/declared/fixtures/sample-auri.json`; a change to the plugin's file is made to
the copy in the same commit.

The engine reads the enabled declared workflows and builds two halves from each, through `src/plugins/workflow/declared/`:

- `build-main.ts` — the main half (`MainWorkflow`): its claims, first stage, and one entry rule per stage, a pure
  function of the flow and a signal, built from the stage's `enter` triggers.
- `build-page.ts` — the page half (`PageWorkflow`): its label, badge, `PageStage`s and draw, with the stage's label,
  status, progress templates, actions and row activity.

The engine names no skill and no workflow's stages beyond idle (`IDLE_STAGE`) and the built-in Checklist flow
(`CHECKLIST_WORKFLOW_ID`). It folds each signal through the flow's current workflow alone (`foldFlow(flow, signal,
workflows)`): the running state, the claim, the checklist, the counters and plan bookkeeping, then the stage triggers in
stage order, the first match winning; the flow keeps its stage when none matches. Two workflows may hold a stage with one
id or one `step`. A stage's `step` is the value `set_workflow_step` takes for it (§ Signals); its triggers still decide
whether a report moves the flow. A stage with `finishes` writes the run log line when a flow enters it.

Each declared action becomes an app command, `workflow.<plugin>-<workflow id>-<action id>` (`workflow.wigley-large-clearAndMake`),
and its `key` binds it. A button, a fold and a key all run the engine's `workflow.stageAction` with the session and the
action (`{ sessionId, action }`: the action's short id, `mainAction`, `toggleFinishedWaves` or `toggleHeadless`), so one
intercept on it sees every stage action of every workflow. The engine's gate (`runFor`) checks the action, and the
declared action runs by its `kind` (`send`, `clearAndSend`, `launch`, `openPlan`, `event`) in `declared/actions.ts`.
Small, Medium and Spike declare none.

To change a workflow, edit its entry in `auri.json`; the app reloads it within a second:

- a renamed skill, a new trigger or a new reported step — edit the stage's `enter` triggers, and `claims`
- a new stage — a new stage entry in its place in `stages`
- a stage dropped — delete its entry and every `from` that names it
- a renamed stage id — edit every `from`, group and `records` that names it; the app shows a config problem naming the path
  to one left behind (`"from" names no stage or group`)

To add a workflow, add an entry to the `workflows` array of a plugin's `auri.json`: no app edit. Its claims join the
level skills `~/wigley-agents/tools/workflow-gate/workflow-gate` reads from the installed `auri.json` files, so the gate
needs no edit, and `~/wigley-agents/workflows.md` gets a row so sessions pick the level.

## Signals

Main folds these, for owned sessions only:

| Signal | From | Carries |
|---|---|---|
| skill started | `chat.agentEvent` `skillStarted` (a Skill call, or a slash command the user typed) | skill (`wigley:make`), args |
| file written | `chat.agentEvent` `fileWritten` (a Write or Edit) | the full path and the writing agent's id |
| app tool called | `chat.agentEvent` `toolStarted` of the main agent, for one of the app's own tools (`appTool` set) | `appToolCalled` with the tool's bare name (`ask_round`) |
| work resumed | main, at the first work of a live turn that started on a stage that `finishes` (The run switch) | `workResumed` with the turn's start time `at` |
| turn ended | `chat.agentEvent` `turnEnded` | — |
| turn started | `chat.agentEvent` `turnStarted` (every turn, a subagent's result turn included) | `turnStarted` with the turn's start time `at`, kept as `turnStartedAt` |
| subagent started, finished | `chat.agentEvent` `agentSpawned` of any agent, a subagent's own included, and `agentFinished` | the agent id |
| cleared | `sessions.hostSessionChanged` | — (the flow is rekeyed to the new host session id; a process restart with no conversation clear starts no run) |
| carried | `sessions.hostSessionChanged` with `carried: true` | — (the flow is rekeyed and keeps its run and stage, and starts no run; each claimed skill may load once more as a reload, none after an undo) |
| conversation cleared | `chat.sessionCleared` (a `/clear`, and Clear & make's clear) | — (`conversationCleared`: a run switch labelled `clear` unless the flow has a base (The run switch, below), and `checklistReported` unsets: the new conversation never saw the old list) |
| run written | main, once its `intake task run` write for `flow.runStart` succeeds | `runWritten` with the run's `seq`, which marks `runStart.written` (The run switch) |
| step reported | the `set_workflow_step` tool | the stage the step names |
| tasks changed | the task ledger watch (`main/task-ledger-watch.ts`) | `tasksChanged`: the ledger's items as `ChecklistItem`s (`id`, `text`, `done`, `running`, `note`), dropped items left out, and `live`, false for the read a watch makes when it opens |
| plan | the plan capability | `planChanged` with the plan's progress, `planGone`, and `planReported` with a reported folder |
| event | a declared `event` action, or a `launch` action's `then` | the event name, which a stage's `event` trigger reads (Large's `handedOff` and `dismissed`) |
| base set | `setBase` | the session's `FlowBase`, or null (§ Base flows) |

`skillStarted`, `fileWritten`, `turnStarted` and `turnEnded` are members of `AgentEvent` (`src/contracts/agent.ts`) that
the Claude adapter and the fake harness emit, so the fold never reads a harness's JSON. A subagent's `skillStarted` is
no signal. Every agent's `fileWritten` is a signal: the plan capability reads only a path its `planFormat` names (Large's `plan-*/plan.md`) from it, and the stage rules read only the main agent's. A `sessionEnded` of the flow's current host session (a process that exits
mid-turn) gives a subagent-finished signal for each running subagent, then a turn-ended signal. A cleared session keeps
its stage: Clear & make's own clear must not reset plan ready. `sessions.ended` (main's event for a closed row) drops
the session's flow.

Large's plan rows come from the plan capability's plan watch (`src/plugins/workflow/plan/plan-watch.ts`): it watches every copy of the flow's plan folder, reads the
reported copy or else the moved copy, and signals `planChanged` with the plan's progress (title, ticked, total, current wave, review rounds, the
task lines, each with the `Status:` line of its task document) and `planGone` when no copy is left. It lists the repo's
worktrees again at each plan check and when git's worktree list changes, so a worktree made during the run joins. A live turn end of a flow that follows a plan folds only after the
watch lists the copies again and reads the plan (one pass; the turn end runs no second check), so a plan written in the turn is in the flow
the turn end folds into. The wait lasts at most `PLAN_READ_WAIT_MS` (5 s): then it logs and folds without the plan, and the late
read folds when it lands. The same session's later agent events and clears fold after it, in arrival order. A
replayed turn end folds at once. A report from `plan.py` or `set_workflow_plan` signals `planReported` with the folder, which sets the flow's plan
folder and marks it reported. Make in new session and Dismiss signal `handedOff` and `dismissed` as declared events.

**The claim.** A workflow claims the skills that start it: Small `wigley:small`, Medium `wigley:medium`, Large
`wigley:feature`, `wigley:feature-primer` and `wigley:make`, Spike `wigley:spike`. `wigley:review` and every other skill claim nothing, so they
run inside the level. A claim by a workflow other than the flow's current one sets `movedUpFrom` to the current workflow
(null for a session in none), sets the new workflow, its first stage, a null plan, empty counters and no countdown, and clears
`unclaimedWork`, then folds the turn's facts into the new workflow (Inferred steps, below). Every claim, an own claim included, also clears `checklistReported`, so the edit gate asks for the new
task's list and the reminder and re-show follow it. A claim may also start a new run (The run switch, below). The
engine does not check that the move is upward: moving down is the user's word, by the same skill load. A claim by the current workflow (an own claim) changes nothing
else on the flow's identity (`movedUpFrom` stays), and its stage rules may restart it. A claim from a stage with
`finishes` starts a new run, so `movedUpFrom` is null for it, whichever workflow claims. When two workflows claim one
skill, the lowest `order` wins (Small 10, Medium 20, Large 30, Spike 40).

A claimed skill's trigger takes no `when`, and a `from` only when it lists the workflow's first stage (the first stage
holding a `skill` trigger, where a claim from another workflow lands) and each stage that `finishes`, so a claim always
enters the first stage and a new ask after a finished run starts over. A reload mid-run (after a compaction, or a
brief that tells the agent to read the skill again) from a stage the `from` leaves out keeps the stage and its
`resetOn: claim` counters: those reset only when the claimed skill's trigger enters its stage.

**Inferred steps.** Agents often leave steps unreported, so the app also moves the stage on facts it already sees.
Each is a trigger in `auri.json`, read by `declared/triggers.ts`:

- `{ "event": "fileWritten" }` matches the main agent's file write inside one of the session's work folders (its project folder, its clone's
  linked worktrees, and every clone of the pool that holds the project folder), so a brief written to a scratchpad
  outside them moves nothing. Small, Medium and Spike enter Make on the first write from their
  first stage.
- `{ "tool": "<app tool>" }` matches the main agent's call of one of the app's own tools, by its bare name. A form
  (`ask_round`) enters Interview: Spike's from make or review, a new ask's interview, and Large's from explore.
- `wigley:review` and `wigley:wrap-up` are `skill` triggers: review enters Review, and wrap-up enters Close (`land`),
  in Small, Medium and Spike from every stage before them, and in Large from make, review or fix, so a Large run
  shows Close through its test gate, live checks and wrap-up until its plan folder goes.
- Large's plan hold needs no new fact: plan ready is already entered from the plan folder (Large's stages).

**The agent's report wins.** `flow.stepReportedInTurn` is set when a reported step moves or keeps the flow in the
stage it names, and cleared at each turn start, clear, claim from another workflow and resumed work. While it is set, a
`fileWritten` or `tool` trigger does not match, so the stage the agent reported holds for the rest of the turn: a form
after a reported `make` leaves Make. A `skill`, `step` or other `event` trigger still matches, since a skill load or a
plan change is the agent's own move.

**The turn's facts.** `flow.turnFacts` keeps the current turn's inferred facts in order: the main agent's first file
write and each app tool it called, once each, emptied at each turn start and clear. A claim that moves the flow to
another workflow folds them through the new workflow's stage rules after the claim's own, so work begun before the
level skill loaded still shows (a Medium claimed after a file write shows Make). Neither field is saved: a loaded flow
starts with `false` and `[]`.

**The run switch.** A session runs several workflow runs one after another, and the side pane, the turn-end reminder
and the compaction re-show all read one list: the current run's tasks. When a new run starts, the app closes the
earlier run's unticked tasks in the task ledger.

- The fold decides the switch (`flow.ts`, pure) and sets
  `flow.runStart = {seq, label, kind: 'clear' | 'workflow', carrySince, written: false}`. `carrySince` is the time
  from which the ledger's tasks carry into the run: the deciding signal's time, or the current turn's start time
  (`turnStartedAt`) for a first claim (the table below). `kind` is `clear` for a run a `/clear` started.
- The run writer (`main/run-writer.ts`) writes an unwritten `runStart` through the intake adapter,
  `startRun(row, label, carrySince)` in `src/shared/intake/session-tasks.ts`, which runs
  `intake task run --session <row> --label <label> --carry-since <iso>`: the agent writes the new run's first tasks
  right after a claim, often before the write lands or while a failed write waits to retry, and those tasks carry. It
  writes a switch as the fold decides it, and again at each turn start and turn end while the switch is unwritten, so
  a failed write retries there and not on every agent event. It then reads the ledger again and folds `runWritten`
  with the items it read, so a ledger read taken during the write cannot show the earlier run's tasks. `runStart` is
  saved with the flow, so a switch not yet written is written after a restart.
- While a switch is unwritten, a ledger read shows only the tasks the switch would carry (added at or after
  `carrySince`), so the earlier run's tasks never show under the new run.
- The ledger appends the run `R<n>` and drops each earlier open task with the note `closed: <label> run started`, in
  one write; `intake task show --json` then prints only the new run's tasks (`wigley-agents/tools/intake/README.md`
  § Session ledgers, Runs). The ledger is the one record of a task's run and state: the flow keeps no list of
  settled ids.

| Signal | Situation | Run switch | `carrySince` |
|---|---|---|---|
| claim | another workflow claims, a move-up included | yes, labelled with the new workflow's label | the claim's time |
| claim | the same workflow claims after its run finished (its stage `finishes`) | yes | the claim's time |
| claim | the session is on the Checklist flow (no run claimed yet), or its current run is a `clear` run: any claiming workflow, an own claim included | yes, labelled with the claiming workflow's label (Clear & make's run carries its workflow's label) | the current turn's start time |
| claim | the same workflow claims mid-run: a skill reload | no | — |
| work resumed | a live turn that started on a stage that `finishes` does its first work with no claim first: the flow returns to the Checklist flow | yes, labelled `new work` | the current turn's start time |
| conversation cleared | a `/clear`, or Clear & make's clear, with no base | yes, labelled `clear` | the clear's time |
| conversation cleared | the flow has a base (`flow.base` set: a manager row) | no | — |
| cleared | `hostSessionChanged` alone: a process restart with no conversation clear | no | — |
| carried | `hostSessionChanged` with `carried: true`: the same work in a fresh conversation | no | — |

A claim and resumed work switch a base row's run as any session's: only a `/clear` leaves a base row's run as it is.

**Resumed work.** Main notes, at each live turn start, whether the flow's stage `finishes`. At the turn's first work
(`TurnWork.didResumeWork`: a main-agent `work` tool call the harness did not mark `readsOnly`, other than `Bash`; or a
main-agent file write in `flow.turnFacts`), when that holds and the stage still finishes, it folds `workResumed` with
the turn's start time. On a stage that `reopens`, the fold waits for the plan watch's read after the turn's first
main-agent file write, or for the turn's end (after its plan read): work that restores the plan folder reopens the run
to the stage it closed from rather than starting new work. The fold returns the flow to the Checklist flow
(its stage, no plan, empty counters, `movedUpFrom` null, `checklistReported` false) and switches the run, so the new
work gets a fresh list carrying the tasks added since the turn began, and the turn's end tags it `No workflow` as any
unclaimed work. A turn that only reads (a question answered, a subagent's result read) keeps the finished run. A level
skill loaded before any work claims from the finishing stage as above; one loaded after the work claims from the
Checklist flow, carrying from the turn's start, and its run follows the `new work` run in the ledger.

- Tasks added in the same turn as the first workflow start after the session starts or after a `/clear` carry into
  that run (`carrySince`), whatever run they were written in; older open
  tasks close. A move-up closes the smaller run's tasks.
- The app writes the close, never the agent: the checklist hook refuses a subagent's `intake task run`, and no skill
  tells the main agent to run it.
- A task of an earlier run that the agent reopens (`intake task reopen`) joins the current run.

The engine contributes `set_workflow_step` through sessions' `contributeTools`, so every
session's agent can call it. A wigley skill calls the step tool at each step boundary; a step it leaves unreported
moves only on the facts above (Inferred steps).

- `set_workflow_step`'s one required string `step` takes a `reportedAs` value of any registered workflow: Large's are
  `explore`, `interview`, `plan`, `cold_read`, `make`, `review`, `fix` and `close`, Small's `make`, `review`, `close`,
  `done` and `answered`, Medium's `interview`, `make`, `review`, `fix`, `close` and `done`, Spike's `interview`, `make`,
  `review`, `close` and `done`. Small, Medium and Spike all report `review`; each session's own workflow resolves it. The flow's current
  workflow's stage rules answer the report, so a value outside that workflow's stages is ignored.
- **The task ledger** is the session's list. The agent writes it with `intake task` in the shell
  (`wigley-agents/tools/intake/README.md` § Session ledgers), under `WIGLEY_SESSION_ROW`, and no tool call reports it.
  A subagent writes no session items: only the main agent runs `intake task`. A subagent's shell inherits the main
  agent's `WIGLEY_SESSION_ROW`, so the checklist hook (`scripts/checklist/hook.py`) denies a subagent's Bash call that
  writes with `intake task`, `run` included; `show` and `path` pass. The workflow plugin's ledger watch (`main/task-ledger-watch.ts`)
  resolves the session's ledger path, watches its folder, and runs `intake task show --session <row> --json`, which
  prints the current run's tasks, once when it opens and again 200 ms after the last change of a burst. A read whose items differ from `SessionFlow.taskLedger` folds as `tasksChanged`; the app needs `intake`
  on `PATH` or in `~/.local/bin`, and a missing or failing one folds nothing and is logged once, again only after a
  read succeeds. While the watch holds no folder watch (the path read failed, or the watch failed), each refresh
  resolves the path and watches again before it reads. A live read sets `checklistReported`; the opening read does not. `taskLedger` is every item of the read but the
  dropped ones and is not saved; `checklist`, the shown list, holds the same items: the current run's open and done
  tasks. A ledger item in progress is
  marked `running: true`, a pending one `running: false`, so only `intake task start` makes an item run. In every group
  and on every stage, an open item marked `running: true` takes the flow's state: running while a turn or subagent
  runs, else paused; with none marked, the first open item not marked `running: false` takes it. Every other open item
  shows pending. Once a plan is read, the plan's tasks are the session's one list: the pane, the edit gate, the
  turn-end reminder and the compaction re-show all read them, and the ledger's items are not shown.
- **The checklist hook** (`workflow.checklist`, asked by the `auri` plugin's `scripts/checklist/hook.py`) answers from
  the flow, and reads the ledger again first when its `mode` is `stop` on a tracked list, or `edit` while the tracked
  list is not reported (`declared/checklist-hook.ts`):
  - The list it reads is the read plan's tasks once a plan is read, else the shown checklist.
  - The workflow that decides whether the list is tracked is the claimed run's while it runs (a run in a stage that
    finishes it counts as none), else the base's (`SessionFlow.base`), else the flow's own. One that sets `tracksChecklist: false` gets no edit gate, reminder or re-show. The Manager
    flow sets it, since a manager's list is its intake ledger: a manager on no claimed run gets none of the three, and
    a manager under a claimed run keeps the gate and re-show of that run's list.
  - A base whose workflow tracks no list turns the reminder off under a claimed run too, so a manager never gets a
    turn-end reminder (managers/D6: the reminder cost about 9% of a manager's spend for no work).
  - While the app cannot read the session's ledger (`intake` missing or failing, from the failed read until one
    succeeds), a list that is not a read plan answers `tracked: false`, so the edit gate fails open rather than deny
    every edit.
  - The turn-end reminder is due only when the main agent's current turn did work and did not change the list
    (`touchList`: a ledger read that changed the list while no plan is the list, a plan read that changed its tasks,
    and a run write's re-read whose latest `updated` is at or after the turn's start, since an agent list change
    during the run write counts as touching the list;
    `reminderDue`, from `main/turn-work.ts`), only when the turn ends with none of the main agent's subagents still
    running (`runningSubagents` empty), and only when no form is open in the session at the turn's end. A turn that
    ends waiting on its own subagents gets none, and the next turn that does work gets it.
  - **The open-form skip** reads whether a form is open when the turn ends, from the forms plugin's main export, not
    whether the turn's last call was a form: work after an open form keeps the skip, and a form answered inside the
    turn does not skip. A turn that ends on a plain-text question still gets the reminder.
  - **Work** is a main-agent tool call that runs or changes something: one whose contributed `TurnRole` is `work` (the
    default, and any tool with no app tool name, such as Bash), unless its `toolStarted` event carries `readsOnly`.
    Which tools only read is harness knowledge, so the harness adapter sets the flag: Claude Code's
    (`src/plugins/claude-code/main/stream-decoder.ts`) marks `Read`, `Grep`, `Glob`, `LS`, `NotebookRead`, `WebFetch`,
    `WebSearch`, `ToolSearch`, `Skill`, `TaskOutput`, `BashOutput`, `ListMcpResourcesTool` and `ReadMcpResourceTool`, and the fake
    harness lets a test call carry it. A `readsOnly` call is no work, like a `reports` app tool; an app tool keeps
    its contributed role. A Bash call always counts as work: the event carries the tool's name and description, not
    the command, so a shell `intake task show` counts. The app's reporting tools (step, plan, title, the mailbox's sends
    and reads, the board's reads and claims, state reads) are `reports`, and the tools that open or collect what the user answers (forms, the
    primer, the audio picker, their `collect_last_*` tools included) are `waitsOnUser`, set through
    `contributeTools(…, { turnRoles })` and read by `turnRoleOf`. A turn started by a subagent's or a worker's result
    that only read it is no work.
  - The reply carries every item in progress, which the reminder names: each ledger item's id, number and text, or a
    read plan's running tasks by `Task <n>`. With none in progress it carries the open count.
  - The compaction re-show marks a read plan's running task `(in progress)`, and the edit gate's denial lists no
    earlier items: a new run's list starts empty but for carried tasks.
- **The approval stop check** (`workflow.approvalStop`, asked by the `auri` plugin's `scripts/approval-stop/hook.py`,
  `main/approval-stop.ts`) sends back a turn whose call the auto-mode classifier denied, so the agent asks for the
  approval in a form rather than in chat:
  - Each `denied` request (Claude Code's `PermissionDenied` event) marks the session's turn with the denied tool's
    name, each name once in first-seen order. A request naming no tool still marks the turn.
  - The harness's own turn start (a live, not replayed, `turnStarted` on `chat.agentEvent`) drops the mark, so a
    queued turn that follows with no idle between starts unmarked; a send-back continues the same turn with no
    `turnStarted` between. A row closing, ending or cleared (`sessions.closed`, `sessions.ended`,
    `chat.sessionClosed`, `chat.sessionCleared`) forgets the session.
  - A form answered after the denial drops the mark too: a main-agent call of an app tool whose turn role is
    `waitsOnUser` (sessions' `turnRoleOf`: the agents' forms, the primer, the audio picker), started after the denial
    and finished ok. A form sent at once and still open at the stop counts through the open-form check below.
  - A `stop` is sent back with the reminder naming the denied tools when three things hold: the turn holds a denial,
    no form is open in the session, and the turn was not sent back yet. A turn is sent back at most once, a later
    denial in it included; the hook asks on a stop that continues a block too, so this is the one limit.
  - It covers the main agent of every session the app started, managers and workers alike. A subagent's denial is
    not marked: its report reaches the main agent, which decides what to ask.
- **The stale-list gate** (`workflow.staleListGate`, asked by the `auri` plugin's `scripts/stale-list-gate/hook.py`,
  `main/stale-list-gate.ts`) sends a stop back while the session's task list contradicts what the session did. It is a
  free check: it reads the flow and the ledger and runs no model.
  - It judges the list the checklist hook reads, after the same ledger refresh, and only a tracked list that is the
    ledger's (no read plan) and holds an open task. It skips a stop with a form open or a subagent of the main agent
    still running.
  - In a stage that `finishes`, the list is stale when a task still runs: the run reached its close. In any other
    stage, first rule that holds: every task is pending (none done, none running) after the main agent wrote a file in
    the current run (the write is at or after the flow's `runStart.carrySince`, or the flow records no run switch);
    or no task runs while the turn did work (`TurnWork.didWork`). The block names what to run: `intake task start`,
    `done` or `drop`.
  - It blocks at most two stops in a row, each ending `Stop blocked <n> of 2 by the stale-list gate.`, then lets the
    next through. A stop judged fresh, the stop after the second block, and every turn end (`chat.turnFinished`)
    reset the count; a row closing, ending or cleared forgets the session. The hook asks on a stop that continues a
    block too, since the app keeps the count.
  - It covers the main agent of every session the app started; a subagent's stop asks nothing.
- Only the main agent's call counts. The engine contributes `set_workflow_step` as main-agent-only. Sessions asks its tool-call
  guards before it runs a contributed tool, and chat's guard names the agent behind the call's tool-use id from the
  stream's tool events. A subagent's call succeeds with a
  text saying that only the main agent's report changes the session, and changes nothing. The same guard covers
  sessions' `set_session_title`. A call whose agent chat has not seen yet waits up to 2 s for the stream, then counts as
  the main agent's. A session with no stream (a terminal session) counts every call as the main agent's.
- An unknown step answers with a tool error naming the accepted values.
- A report the stage rules ignore, or one for a session with no flow, succeeds and says it was ignored, so a skill run
  outside the app's workflow carries on.
- A plan survives a report: only `wigley:feature` or `wigley:feature-primer` starting (`clearsPlan`) and a return to idle
  forget one, so a report back to explore keeps the plan the run wrote.

**The run log.** When a fold enters a stage with `finishes`, main appends one JSON line to `runs.jsonl` in the engine's
plugin data. The keys are pinned: `at`, `sessionId`, `projectDir`, `workflow`, `movedUpFrom`, `activeMs`, `costUsd` and
`fixCycles`. `activeMs` is active time since the run began (the session's first claim, or the last finished run), `costUsd` is
spend since then (null when no spend arrived since the run began; a process figure that falls counts as a new process
and carries), and `fixCycles` is the workflow's own review fix count. Nothing draws the log.

`costUsd` runs one turn behind. Spend updates at a turn's result and a finishing stage lands mid-turn, so a run's last turn
is not in the figure, and a one-turn run logs null. The user accepted this at landing, after the real Small check logged null
ahead of $0.36 of spend: the log compares levels. A level whose runs are often one turn, as Small's can be, needs the line
written at the turn's end before its cost can be compared.

A re-attach replays its process's whole log, each event flagged `replayed`, over the saved flow. `flows.json` holds each
flow's save time, stamped by a change from a live event or from Make in new session, Dismiss or a review send-back, not
by a plan read, a replay or a countdown's Cancel or firing. A replayed event
at or before that time is already in the flow, so it updates only the running turn and subagents; a later one, from a
turn that ended while the app was closed, folds as usual. A flow saved without the time counts as saved when it loaded.

**Cut turns.** A cut turn holds stage moves, never the user's or the manager's actions. A flow loads with no turn and no
subagent running, so `turnCut` records that it was saved with either one, or that chat lost its turn as cut, and that
what the turn left, such as a plan half written, is unfinished. It is saved with the flow, and a turn start, a turn end
or a clear ends it. While it is set, no stage trigger whose `when` lists `idle` matches: the flow keeps its stage, so it
starts no countdown and no review hold. The actions gated on `idle` (Resume make, Clear & make, Retro, a manager's
approve) read the running turn and subagents alone, so a cut flow offers them as an idle one does.

Chat's `turnLost` names a turn that ended with its process while chat did not hold that process. When its `finished` is
true, the turn came to its own end unseen: the flow's running subagents and turn end as replayed events, so a finished
plan reaches plan ready and is held for its reviewer. A cut turn ends them too but leaves the flow cut until a later
turn, except under a `revising` review record (§ Review hold). A flow saved with only background subagents running gets
no `turnLost` when its process dies, so it stays cut until its next turn.

A flow opens when chat opens its row (`chat.sessionOpened`, paired with the host id `sessions.connected` gave). The
engine restarting on its own while chat and sessions run hears neither for the rows already open, so its `ready()`
opens each row in `chat.session` whose profile is in chat's settings, under the host id and folder its
`sessions.rows` entry holds, after `flows.json` loads; an open event for a row already opened under the same host id
opens nothing more. A cut flow `ready()` opens on a row whose process chat holds idle, with no background work and a turn
ended in it, ends its turn as a replayed event, since chat replays nothing for it; a process started since the cut has
ended none, so the flow stays cut. Every change writes the whole file, and the part's stop waits for the last write, so
the flow a restart opens is the one the stopped engine held.

## Where it draws

Every workflow draws through one layout, over the engine's contract and kit: the built-in `default` of the `workflow`
plugin, or a user's override in `layouts/workflow/<name>/`, set by the plugin's `workflow.layout` setting. The layout preview is on `Space z l w`. One exception to Intent's layout rule: the
`No workflow` tag is drawn by the engine with no layout, since no workflow owns such a flow, so a layout cannot restyle it.

- **Row label** — a stage that waits on the user declares a `rowActivity`, set through sessions' `setActivity` while
  the flow is not busy: plan ready's `Ready to make` in `attention` and closed's `Closed` in `success`. Each is
  `raised`, so the built-in sessions layout draws it as a tinted Tag in place of a finished turn's `Done`, with a status
  edge on the card, one step under the solid Tag of an `urgent` Needs you. Its rank sits above chat's done and below chat's working, so a running turn, an error and a waiting round still
  take the label.
- **Unseen word** — a stage that declares an `unseenActivity` sets it when a turn ends there while another session is
  the active one, as chat's `Done` does, and clears it when the user views the session or the flow is busy again:
  Small's answered reads `answered` in `success`, untagged as `Done` is, at the stage rank, so it replaces `Done` and
  the chip keeps its neutral `Answered` tag. A page reload drops it, as it drops chat's `Done`. Unlike `Done`, it also
  marks a turn that ended with background tasks still running once the flow goes idle, since the flow sees only the
  turn and its subagents; those tasks' Working outranks it while they run.
- **Review hold** — a stage that declares `review` replaces the row label and the strip's status word while a record exists (§ Review hold): `plan approval` and `Make · plan approval` while held, `revising` and `Make · revising` after a send-back, and a released record reads the stage as usual.
- **Paused run** — sets nothing of its own. Needs you comes only from what blocks on the user: an open round or primer,
  and a permission prompt.
- **Row chip** — a row part (sessions' `addRowPart`): the built-in layouts draw the workflow's badge (a short code, such as S, M, L or Mg,
  in the workflow's `badgeColor`, default `accent`, with the full word in its tooltip), then the stage's label and
  the progress its stage gives the chip (`chipProgress`: make's build count, `Make 3/8`) as one tag toned by its status (`running`, pulsing, while running; `success` with a check when done; neutral while
  paused or ready), unless the row label says it, and the countdown. The row's own label shows no Working: this tag
  says it. On a row too narrow for it, usage's
  bar shrinks away first, then the tag ellipsizes. A user layout can also draw the
  progress and the main action's button, which the chip's input carries. Idle draws no stage. A session in no workflow
  draws the **`No workflow`** tag, an error Tag in `--wg-status-error`, once a live turn with agent work has ended with no
  level skill started, and nothing before. While the session's row holds a running activity (chat's
  working, which counts background tasks too, or builds' building while a linked build runs), the chip ends on a
  running tag reading the highest-ranked running activity's word (`Working`, `Building`), pulsing, unless its stage tag
  is already running: so a busy session with no stage, or at a done or ready stage, still says what it does.
  A session with a base draws the base's badge and stage tag first, then the claimed run's badge, in that run's own workflow's `badgeColor`, and stage tag as a
  second, smaller tag while that run draws a stage (`Mg Managing · 2 need you  S Make 2/5`), then the running and
  Headless tags.
- **Slim row chip** — on a row a section draws slim (a manager's worker), the chip part draws on the title line, after
  the tags: the badge and the stage tag with its chip progress (`S Make 2/5`), and nothing else: no second tag,
  countdown, `No workflow`, running or Headless tag. A flow with no stage to draw draws nothing there. It is the chip
  part's `slimBuild` (sessions' `SessionPart`).
  A row a section draws brief (a manager's card) draws no chip: the card stays high level, and the Manager flow and a
  size run show only in the session's hub and strip.
- **Composer strip** — a part above the Chat composer (chat's `addComposerPart`): the trail, the countdown, the main
  action and last the Headless chip, a toggle Tag reading `Headless` (accent while on, muted while off) that runs
  `workflow.toggleHeadless` (`Space w h`) on its session. While the session is headless its row's chip ends on an accent
  `Headless` tag in every stage, idle and no workflow included. A stage outside the stepper keeps the status mark and line, since the trail does not show it. A session with a base draws its claimed run's strip while that run draws a stage, and otherwise the base's status mark and line (`Managing · 2 need you`), with no stepper. Once a plan is
  read the side pane holds the detail and the other actions, so a hidden pane leaves the trail, the main action and the
  `Space w` keys. Idle draws nothing.
- **Side pane** — one section of the session hub beside the Chat tab's transcript (chat's `addSidePart`,
  `docs/features/chat-bar/design.md` § The session hub) for each workflow, drawn only while a session's flow is of that
  workflow. The section's title is the workflow's `sidePane.title`: `Plan` for Large and `Checklist` for Small, Medium, Spike and the Checklist flow.
  - Large's pane shows once the session's ledger holds a list or a plan is read, until Dismiss, and a new plan swaps the ledger's list back in until that plan is read: the status line, the detail, a progress bar, the checklist and every button of the stage. Until a plan is read the
    checklist is the session's task ledger, as Small's is. A read plan's checklist shows every wave in full: the finished waves
    under a fold row that starts open, then the current wave, then each later wave.
    A task in any wave whose task document reads `Status: in progress` shows the flow's state — running while a turn or subagent runs, paused otherwise; every other open task shows pending.
  - Small's, Medium's and Spike's pane shows once the session's ledger holds a list: the status line, a `<checked>/<total>` line, a
    progress bar and the list as one flat list.
  - A flow with a base draws no section, its claimed run's included, so a manager's hub holds no `Checklist` or
    `Plan`: the user reads a manager's work in its Initiatives.
  - Each checklist row leads with its number, counted from 1 down the whole list across every group, then its mark, so
    an agent's "task 3" names one row. A plan's tasks, numbered `01`, `02`… in plan order, keep the same numbers.
  - The trail stays on the strip alone.

  `<Leader>ws` shows or hides the pane in every session, and the choice survives a relaunch. The pane also hides with
  the hub: while the Chat tab is narrower than 640 px, set in the chat layout's CSS, so the transcript keeps a readable
  width in a split, and on `<Leader>bh`. The pane takes no keyboard focus, so `Alt+h/j/k/l` still moves between chat panes, and its list scrolls with
  the mouse and keeps its scroll while the pane is out of view or hidden.

Primer and explore share the first step: the one the session is in, otherwise Explore. Plan ready and make share the
Make step, and Small's, Medium's and Spike's `done` and `land` share Close. Spike's trail can go back: a report of an earlier step makes it the current one, and every later step reads pending again. The trail is words alone: a step's weight and colour show its status (`DESIGN.md` § Workflow), and the
current step also carries what follows the status in its status line (`Make 3/7`, `Fix · cycle 1`). On a narrow pane the
trail wraps.

## Auto-start

A workflow's stage may name an `auto` action. With the workflow listed in the `workflow.autoStart` setting (a list of
`{ "workflow": "wigley:large", "seconds": 10 }`, off by default), a live fold that enters that stage from another starts a
countdown of `seconds` on the strip and the row chip. During it the main action is Cancel. At zero, the stage's `auto`
action runs: for Large's plan ready, Clear & make. A turn that starts, a clear, a Cancel or a replayed event stops it. A
replayed event starts none, and neither does the plan read a replayed turn end causes, until a live turn starts or ends.
None starts while the flow holds a review record (§ Review hold), so a held plan never counts down.

## Review hold

A stage may declare a `review` (`docs/features/feature-contributions/design.md` § Stage fields). A worker that enters such a
stage while its manager can review it is held there until the manager decides: the app tracks the review as state, as it
holds a worker's forms. The engine names no stage and no plan; Large's plan ready declares it, and the wigley plugin's
`auri.json` is the truth.

- **What is held.** A flow whose stage declares `review`, and only while the worker has a reviewing presenter route:
  `sessions.presenterOf(worker)` answers a route with `reviews: true`, and the route's `presentIn` is the reviewer (the
  managers plugin fills the route). A worker with no manager is never held: it reads `Make · ready` and counts down as
  before.
- **The record.** `SessionFlow.review` holds `{ stage, state, reviewer, subject, heldAt, handOff }`, and
  `SessionFlow.reviewSendBacks` counts send-backs per rendered subject. `state` is one of:
  - `held` — the reviewer decides
  - `revising` — the manager sent it back, and the worker revises
  - `released` — the user holds it again; the manager tells the user why in its own form or chat

  `subject` is the stage's `review.subject` rendered when the hold starts (Large: the plan file, `{plan.file}`), `''` for
  none. While `held`, `handOff` is the `stage-held` mail's id and the reviewer's turn that took it. While `revising`, it
  names the `stage-sent-back` note the worker has not taken in, and is null once the worker takes it in, once it drops,
  or when none is on its way. `reviewSendBacks` counts per subject, capped by the declared `sendBacks`: a claim never resets it, and a new plan folder is a new subject.
- **When it starts and ends.**
  - A fold that enters the stage writes `held`, in `apply` before the observers hear the fold, so no countdown starts. A turn
    that ended while the app was closed holds on restart, as a replayed fold. A live turn end of a flow that follows a
    plan folds after the plan watch reads the plan again (§ Signals), so a plan written in the turn enters the stage
    held in the turn-end write itself, unless the read passes `PLAN_READ_WAIT_MS` (5 s): the turn end then folds without it.
  - A `revising` record whose `handOff` is null holds again when the worker's turn ends idle in the stage, with a new
    `heldAt` and a re-rendered subject, so a turn end before the worker reads the note (an app compaction's) holds
    nothing. The note's receipt folds in order with the worker's turn events, and each re-check of the flow (The hand-off)
    reads the mailbox for one written while the workflow plugin was stopped. With no reviewer route the record is held for the reviewer it names, its mail waiting for the next re-check that
    finds a reviewer. While its workflow is turned off or not yet declared it holds with its subject unchanged, its mail
    waiting for the workflow.
  - A `revising` record whose turn ended with its process unheld also holds on `chat.turnLost`, cut or finished, which
    ends the flow's running subagents and turn as replayed events, so no countdown starts; one still awaiting its note
    stays `revising`.
  - Leaving the stage, a workflow change or a stage that no longer declares `review` clears the record. `reviewSendBacks`
    stays.
- **Saving.** `review` and `reviewSendBacks` are saved in `flows.json` with the flow, so a hold outlasts a stopped manager
  process and an app restart: it ends only through the manager's commands, the user's override, or leaving the stage. Held
  forms differ: they release when the manager stops (managers/R36.3), and stay as they are. A file written before the fields
  lacks them and loads `null` and `{}`; a field of the wrong shape makes the file unreadable, as every other field does.
- **Takeover and unlink.** When the worker's presenter route changes, a `held` record moves to the new reviewer with a fresh
  `heldAt` and a fresh `stage-held` mail; a `revising` record changes its reviewer only. A route that no longer reviews
  (an unlink) releases the record with no countdown. A route's removal (the managers plugin stopping: quit, reload or
  switch-off) is not an unlink and changes no record, so a hold survives a restart; the next open, route change or
  demo end re-checks it. A declared-workflow sync re-checks only the flows that have a reviewer, so it releases none.
- **Demo guard.** While the managers demo runs (`demo.run` reads `running`), the workflow ignores presenter-route changes, so
  the demo cannot release a real hold, and a `revising` record keeps its reviewer. A revision that ends during the demo is
  held for the record's own reviewer, and its `stage-held` is sent. A worker that enters a reviewed stage
  during the demo waits with no record, because `presenterOf` answers with the demo's links and the real
  reviewer is unknown. Its countdown shows during the demo but does not fire: a timer that ends then leaves the countdown
  set and runs nothing, and the demo's end arms it again. When the demo ends, the workflow re-checks every record, and
  every such idle worker is held when it has a reviewer, or counts down when it has none.
- **The hand-off.** `stage-held` is a mailbox event that interrupts the manager and names the worker's row, the subject and
  the three commands; `stage-sent-back` interrupts the worker with the note; `stage-released` is only recorded
  (managers/D20: the user's override never interrupts the manager). A held record's `handOff.takenInTurn` is set from
  the reviewer's receipt, and a held record whose mail the mailbox refused or dropped sends it again on every re-check of
  the flow: when it opens, when its presenter changes, when the declared workflows sync with a reviewer there, when the
  demo ends, and after a put-back or a rolled-back send-back. One send is under way at a time. The review reminder names it (`docs/features/managers/design.md`). A held stop sends no `worker-stopped`.
- **Commands.** Three main commands, `workflow.approveReview`, `workflow.sendBackReview` and `workflow.handReviewToUser`,
  each risky with `targets: true`, so the manager exemption runs them with no Allow. The target is the worker's row id and
  the caller is the manager's session. `approveReview` takes the action id as `arg` (`""` for the first declared
  `approve`, Large: Clear & make), `sendBackReview` takes the note, and `handReviewToUser` takes no arg. Every refusal names its reason:

  | Case | Refusal |
  |---|---|
  | no flow, no record or no spec | `"<worker>" is not held for review: it has no review at its stage.` |
  | state `revising` | `"<worker>" is not held for review: it is being revised after a send-back.` |
  | state `released` | `"<worker>" is not held for review: it was handed to the user.` |
  | the reviewer is not the caller | `"<worker>" is held for another manager's review, not yours.` |
  | approve: an action the review does not approve | `"<arg>" is not an action this review approves: use "" or one of <ids>.` |
  | approve: the worker is busy | `"<worker>" is busy: approve once its turn ends.` |
  | send back: an empty note | `The note is empty: write what the worker should change.` |
  | send back: the cap reached | `2 of 2 used: approve it or hand it to the user` |
  | send back: the worker is busy | `"<worker>" is busy: send it back once its turn ends.` |
  | the workflow plugin has stopped | thrown, not a refusal: `The workflow plugin stopped: nothing was decided.` |

  - **Approve** ends the hold, then runs the action with the caller. An action that does not run, or throws, refuses: a
    failed approval is no decision. The refusal reads `<label> did not run for "<worker>": the workflow log says why.`
    or `<label> failed for "<worker>": <error>.`, then an ending. The record goes back as it was only while the flow
    still sits idle in its stage with no record, and a re-check then reads it again: the ending is `It is still held
    for your review.` when it is still held for the caller, and `Its review changed meanwhile.` when the re-check moved
    or released it. When the record cannot go back, the review stays ended and the ending is `Its review ended: it left
    <stage> or started a turn.`
  - **Send back** writes `revising` and counts one for the subject first, then sends the note (the worker gets
    `stage-sent-back`). A mailbox refusal rolls both back, so the hold stands as it was, but only while the record is still
    that `revising` one; if the review changed meanwhile, the refusal ends `Its review changed meanwhile.` and nothing is
    rolled back. After a rollback, a re-check reads the record again, and the refusal ends `It stays held for your
    review.` or, when the re-check moved or released it, `Its review changed meanwhile.`
  - **Hand to the user** writes `released`. Its ok text tells the manager to tell the user why: in the form it sends
    the user now, or with `tell_user`. Nothing shows on the worker.
  - The manager's old `workflow.<wf>-clearAndMake` run on a held worker counts as an approval with that action.
- **The user's override.** Every stage action stays on the strip. A run of a main-run action by the user (a click or a key)
  or by another session ends the record after the action's `enabled` and plan checks pass and before it runs, and sends
  the old reviewer a record-only `stage-released`. `cancelCountdown` and `openPlan` never end a hold. A record
  already `released` ends with no mail.
- **Countdown.** No countdown starts while a review record exists (§ Auto-start).
- **What shows.** While a record exists in its own stage (a record naming another stage reads as none):

  | State | Row tag | Strip |
  |---|---|---|
  | none, idle | `Ready to make` | `Make · ready` (statusLine text) |
  | `held` | the declared `heldActivity` (Large: `plan approval`, tone `idle`, no emphasis) | `Make · plan approval` |
  | `revising` | the declared `revisingWord`, tone `idle` (Large: `revising`) | `Make · revising` |
  | `released` | the stage's own `rowActivity` | `Make · ready` (statusLine text) |

  The Strip column is the strip's `statusLine` text. The stepper in the strip draws a stage as the step `Make` with the stage's word
  as the step's progress, so the none and released rows show the step with the ready mark.

  A running turn takes the tag as for any stage, and the strip keeps its word. The row tag is logged,
  `[workflow] <row name> tag <word>`, when it changes, for the self-test. The managers plugin
  skips a held stop in its stop report, names held stages in its review reminder, and reads the manager flow as Reviewing
  while a stage is held for it (`docs/features/managers/design.md`).

## Keys

The `<Leader>w` group (which-key: workflow), each button action's key anchored on its button. `ww`, `ws`, `wf` and `wh` are
engine commands (`workflow.*`, in `keymap.ts`), and `wn`, `wr`, `wo`, `wt` and `wd` are Large's declared actions, bound by the
`key` of each in the wigley plugin's `auri.json` (`workflow.wigley-large-<action>`).

| Keys | Command |
|---|---|
| `<Leader>ww` | the current stage's main action (Cancel during the countdown); with no button, log `nothing to run` |
| `<Leader>wn` | Make in new session |
| `<Leader>wr` | Resume make |
| `<Leader>wo` | Open plan |
| `<Leader>wt` | Retro |
| `<Leader>wd` | Dismiss |
| `<Leader>ws` | Show or hide the side pane, in every session |
| `<Leader>wh` | Turn headless on or off for the session |
| `<Leader>wf` | Fold or open the selected session's finished waves, which start open; with no finished group, log `nothing to run`; on a Small, Medium or Spike flat list the key flips the fold and nothing shows |

The layout preview opens on `<Leader>zlw`.

## Decisions

- **Build on what landed.** The clear, the agent events and the row parts have their own plans and docs; the flow
  reads their exports and events and keeps no second copy.
- **The engine owns one command for every stage action; the workflow's declaration owns the actions.** Every stage button, fold and key
  runs `workflow.stageAction`, so one intercept or listener sees every stage action, and each declared action is a command
  of its own with its `key` bind. The flow's workflow runs the action by its declared `kind`,
  so the engine holds no closed switch of stage actions, names no stage or skill, and a new workflow adds its
  actions without an engine edit.
- **The user presses, unless the setting is on.** Clear throws away the interview's conversation, so the default
  waits for the user, and the auto-start counts down with a Cancel.
- **Cancel is `ww`, not Esc.** The strip is a part inside the Chat tab and holds no key scope, and Esc already leaves
  the chat box.
- **Inferred steps, with the agent's report first.** Agents left steps unreported in most level runs (24 of 54 sized
  sessions over four days reported none but `done`), so rows read Explore or Interview through make, review and
  wrap-up. The user chose to infer the step from facts the app already sees — the main agent's writes and forms, and
  the review and wrap-up skills — while a step the agent reports wins for the rest of its turn (managers/I48, Q7).
  Interview, plan, cold read and fix still leave no fact of their own and move only on a report or a form.
- **A finished run ends at the next work.** A session that did new work after `done` or `answered` kept the old tag and
  list for days. Work, not a turn, ends it: a read-only turn keeps the finished run, so a question about it changes
  nothing. The switch applies to base rows too, since a manager's own runs piled into one list.
- **A bounded nudge on a stale list.** A list left all pending, or left running after close, misleads the user and the
  manager. The stale-list gate blocks twice at most, then lets the stop through, the worker stop gate's streak, so a
  wrong judgement never traps a turn.
- **Agent events, not chat entries.** Detection reads `AgentEvent` so an ACP harness adapter drives the
  flow unchanged; `toolStarted` carries the tool's name and the adapter's `readsOnly` mark, no input, so skills and
  writes get members of their own.
- **Buttons only for the moves between runs.** Only plan ready to make and closed to retro earn a button. Open plan, Resume
  make and Dismiss keep their keys, so a stage with nothing to move to draws no button and `ww` runs nothing there.
- **One checklist.** The side pane replaced a Flow tab that drew the same stepper, checklist and actions; a second copy
  added upkeep and showed nothing new. Open plan shows the whole plan.
- **Review rounds stay a count.** The Run log gives the number of logged rounds, so the status line names the round and
  the checklist draws no row per round.
- **One plan reader.** `src/plugins/workflow/plan/read-plan.ts` reads a plan's boxes, waves, Run log and task
  statuses by the workflow's `planFormat`, and `plan-copies.ts` beside it finds a plan's copies and picks the moved one, so every Large run shows the
  same copy. The docs index's counts take every checkbox in the file and carry no waves or Run log.
- **A reported copy, not a guessed one.** A run in a worktree ticks that worktree's copy, often through a shell that
  sends no write event, so following the session's own path or its agents' write paths would miss it. Picking the
  copy with the newest modified time failed too: every new worktree checks the plan out with fresh times. `plan.py`
  is the one writer of a run's progress, so its report rides on writes that already happen; the agent's tool covers a
  resumed run before its first write. The moved-copy rule is the fallback for terminal sessions.
- **Only the main agent reports.** A subagent's step or checklist describes its own task, not the session's, and the
  user asked for no per-agent surface: its call changes nothing.
- **Only scroll events move the side list's kept scroll.** A draw writes the kept value and never reads the list. A
  list with no box drops the write and reads 0, so a draw that read it back jumped the list to the top. A list that
  shrinks until it stops overflowing keeps its old value and returns there when it grows.
- **A base over the run, not a sticky workflow.** A manager loads size skills for its own edits, and a claim empties
  the checklist and moves the flow; a declared manager workflow would need an engine rule that holds against claims.
  A base leaves the claim fold as it is: the run behaves as in any session, the run log and the plan capability read
  it unchanged, and the manager's list lives apart from it. The setter, not an `auri.json` claim, puts a row on it,
  so the engine names no manager and the workflow gate counts no manager claim.
- **The ledger holds the run.** A run switch closes the earlier run's unticked tasks in the ledger, not in an app
  copy of settled ids, so the pane, the reminder and the re-show read one list and cannot disagree. The fold decides
  the switch and main writes it at the edge, through the one intake adapter (`session-tasks.ts`).
- **The pane's width follows the theme, the 640 px rule does not.** The width is a spacing token times a number, because
  the style check rejects a raw length. Only a theme that rescales spacing can make them disagree, and none ships.

## Out of scope

- Terminal sessions: they reach the app only through the forms relay and carry no agent events.
- Inferring a step from subagents, or from writes or forms beyond the triggers above: a subagent's work describes its
  own task (§ Decisions).
- Migrating a saved flow from an older shape: a `flows.json` that fails validation starts the app with no flows.
- Codex and wigley-harness: their adapters emit the same events when they land.
- Stages for `wigley:debug`, `wigley:explore` and the rest: they run inside a level and claim nothing.
- A timer per task, and which agent works a task: the task document names neither.
- A record or surface per subagent: the agent strip shows what runs, and the user asked only that the existing views
  stay correct.
- Keyboard scroll of the side list: the pane takes no keyboard focus.
- A screen for the run log.
