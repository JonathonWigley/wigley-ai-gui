# Workflow levels

Each level is a workflow declared in an `auri.json`: see `docs/features/feature-contributions/design.md`.

**Contents**

- **Vocabulary** — workflow, level, engine, trail, checklist.
- **Shape** — the engine and its declared workflows.
- **How the app learns** — the skill start, the two tools.
- **Where it draws** — the badge, the trail, the checklist, the No workflow tag.
- **The run log** — one line per finished workflow.
- **Decisions** — choices a future change would otherwise reopen.
- **Out of scope** — what waits.

Every session runs one of several workflows, and the app shows which one and where it stands. The user picks between
two: Build for work that is kept, and Spike for throwaway work. A good
outcome: a glance down the session list says what each run is doing, and a new workflow is one `auri.json` entry and a
new look one layout, with no engine edit. The rules for picking a level live in
`~/wigley-agents/workflows.md`; the steps of each live in the marketplace's `wigley:build` and `wigley:spike` skills.

Where each part lives:

- `docs/features/workflow/design.md` — the engine and every stage.
- `src/plugins/workflow/declared/` — turns each `auri.json` workflow into its main and page halves;
  `declared/fixtures/sample-auri.json` holds the sample two, and the wigley plugin's `auri.json` the real ones.
- `~/wigley-agents/tools/workflow-gate/README.md` — the edit gate.
- `~/wigley-agents/workflows.md` — the rules for picking a level.
- `wigley:build` and `wigley:spike` — the steps of the two workflows.

## Vocabulary

- **Workflow** — a named set of stages a session runs, declared in an agent plugin's `auri.json`. Build and Spike
  are the wigley plugin's two.
- **Level** — the user's word for a workflow. The app's **Effort** control is
  Claude's reasoning effort, a different thing, so nothing here is called effort.
- **Engine** — the `workflow` plugin: it keeps each session's flow and hosts the row, composer and
  side parts. It names no skill and no workflow's stages beyond idle.
- **Trail** — the composer's row of step words with the current step's progress.
- **Checklist** — the work items the side pane shows. Build's comes from `plan.md` once a plan is read,
  and from the agent until then; Spike's from the agent.

## Shape

```
workflow          engine: flows, the fold, the tools, part hosts, the run log, addWorkflow
├─ declared/      builds a workflow from each auri.json declaration (build, spike)
└─ plan/          plan reading, the plan watch, set_workflow_plan
```

The engine registers each declared workflow through `addWorkflow` in each process. Only the flow's current workflow
folds its stage rules, so two workflows may both have an `interview` stage. One layout, set by `workflow.layout`
(`layouts/workflow/<name>/`), draws every workflow, over a contract and kit the engine exports.

## How the app learns

- **The level** comes from the skill that started: each workflow claims its skills. Switching is
  loading the other workflow's skill. This is one source of truth, and the edit gate reads the same thing.
- **The stage** comes from the flow's current workflow's own rules, including `set_workflow_step`.
  The tool accepts the step words of every workflow, and the current workflow's rules answer it, so
  a word outside that workflow's stages is ignored.
- **The checklist** comes from the session's task ledger, which the agent writes with `intake task` and the app
  reads, so the list is a file the agent updates item by item. Only the item in progress takes the stage's state,
  and the other open items show pending. Once a plan is read, the plan's tasks are the checklist in any workflow, and
  the ledger's items are not shown.
- **Only the main agent** moves the stage and writes the list. A subagent's `set_workflow_step` call succeeds and
  changes nothing, so delegated work never overwrites the session's own step. A subagent writes no session items:
  only the main agent runs `intake task`, and the checklist hook refuses a subagent's write.
- **Build's checklist** reads the copy of the plan the run reported, through `plan.py` or `set_workflow_plan`, else
  the moved copy across the clone and its worktrees (`docs/features/workflow/design.md` § Build's stages), and shows
  a task as running while its task document reads `Status: in progress`.

## Where it draws

- **Badge** — one letter, B or X, in the level's colour, with the full word in its tooltip, beside
  the stage text on the session row.
- **Trail** — in the composer for the whole run, as the `workflow-trail` work built it.
- **Checklist** — in the side pane once a list or a plan exists.
- **No workflow** — a red tag on a row whose session finished a turn with no level skill started.

## The run log

The engine appends one line to its plugin data when a workflow finishes: the level, any level it
claimed the session from, active time since the first claim, spend through the last finished turn, and review
fix cycles. Nothing draws it. An agent reads it when the
user asks to tune `workflows.md`, and it is the evidence for judging Build's agent count.

## Decisions

- **Build, and Spike beside it.** Spike is throwaway work with no review, so it is its own workflow. Its badge is X,
  for experiment. Spike's stages loop — each ask goes back to
  `build`, and a round mid-loop back to `interview` — so its stages accept a step word earlier in the trail.
  Another workflow is one more entry in an `auri.json`: the gate reads each installed
  `auri.json`'s workflow claims, so it needs no gate edit, only its rule in `~/wigley-agents/workflows.md` for picking it.
- **The edit gate is a hook, not prose alone.** The rule has no exceptions, which is what a hook is
  for. It covers the main agent's edit tools, not edits through a shell, and only Claude Code.
- **No hook blocks finishing until tests pass.** The suites here run past fifteen minutes, and the
  project rules run them filtered to the change.
- **Build and Spike report on any host that has the tool.** `wigley:build` and `wigley:spike` call
  `set_workflow_step` as each step starts, so a terminal run can start a closed app.

## Out of scope

- Codex's adapter and a runtime plugin loader, both tracked elsewhere.
- A screen for the run log.
