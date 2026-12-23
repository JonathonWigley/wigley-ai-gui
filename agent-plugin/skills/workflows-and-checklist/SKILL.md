---
name: workflows-and-checklist
description: "Reporting a session's task list, workflow step and plan to the Auri app: the session task list written with `intake task`, the `auri` server's `set_workflow_step`, `set_workflow_plan` and `set_session_title` tools, the built-in Checklist flow, the edit gate that waits on the first list, and workflows a plugin declares. Use at the start of every task in a session the app started, when the work moves to another step, when a run knows its plan folder, or when an edit is denied for want of a task list."
---

**Contents**

- **Intent** — the user follows each session's work in the app.
- **Session title** — naming the session in the side bar.
- **The checklist** — writing the task list with `intake task`, keeping it current, a new list, a plan run, a manager,
  the edit gate, the turn-end reminder and the re-show after a compaction.
- **The Checklist flow** — the workflow every session starts on.
- **Declared workflows** — workflows a plugin's `auri.json` declares, and how a session enters one.
- **Steps** — `set_workflow_step` and the values it takes.
- **Plans** — `set_workflow_plan` and the plan side pane.
- **Tool result lines** — the headless lines that ride on these results.

## Intent

The user runs several sessions at once and follows each one from the Auri app: its title in the side bar, its
workflow and step on its row, and its task list in a side pane. Only the agent knows when a task starts, which items
it holds, and when the work moves on, so the agent reports each of these as it happens. A good session's row and
pane always match the work in hand.

## Session title

Call the `auri` server's `set_session_title` tool as the first thing in the first turn, with a title of 2 to 4 words
and at most 30 characters that names the topic like a heading ("Forms Crash on Resume"). Call it again only when the
work's focus clearly changes. A session its launcher titled (`start_session`'s `title`) keeps that title: the tool
changes nothing and says so.

That tool sets the agent's own title, which a title the user typed hides. When the user asks you to rename the
session, run the `auri` server's `run_command` with command `sessions.setTitle` and the new title as `arg`: it
replaces the title the row shows, the user's included, within the same limit. Run it only on the user's word.

## The checklist

The session's task list is its **session ledger**, written with `intake task` in the shell. The app watches the
ledger and draws it in the side pane. Every `intake task` command finds the session from `WIGLEY_SESSION_ROW`, which
the app sets.

- **Before the first edit of a task**, write its list: every step of the work in hand as a concrete item. Write it in
  one call with `intake task batch` and a JSON array of ops on stdin, such as
  `[{"op": "add", "text": "Read the relay"}, {"op": "add", "text": "Write the hook"}]`, or one item at a time with
  `intake task add --text "…"`. Each write prints the item's id (`T1`, `T2`, …).
- **Keep it current.** Run `intake task start <id>` on the item in hand and `intake task done <id>` as each finishes.
  Add items as new steps appear. `intake task drop <id> --why "…"` drops an item that no longer applies, and
  `intake task reopen <id>` reopens one that needs more work. `intake task note <id> --note "…"` sets an item's one
  note, and `intake task reword <id> --text "…"` changes its text. `intake task show` prints the list.
- **States.** An item is `pending`, `in progress`, `done` or `dropped`. The pane shows every item but the dropped ones,
  and draws only an `in progress` item as running.
- **A new list.** A separate ask from the user is a new task: add its items. A new run starts a new list: another
  workflow's claim (a move-up included), the same workflow's claim after its run finished, or a `/clear`. At a new
  run the app closes the earlier run's unticked items (dropped, noted `closed: <label> run started`), so the pane, the
  reminder and the re-show hold only the new run's list, and the edit gate asks for the list again: write the new
  run's items. Nothing carries over, with one exception: items written in the same turn as the first workflow
  start after the session starts or after a `/clear` carry into that run. Loading the running workflow's skill again mid-run (a skill reload) keeps the
  list. Run no `intake task run` yourself: the app writes the run switch.
- **A plan run.** Once a plan is read, the plan's tasks are the session's one list: the side pane, the edit gate, the
  turn-end reminder and the compaction re-show read them, and the plan's runner ticks them in `plan.md`. Write no session
  items then; the pane does not show them.
- **A manager session with a domain** keeps no task list of its own: its intake ledger's initiatives are its list
  (§ Intake in the manager rules the app pins on manager sessions, `agent-plugin/rules/manager.md`). A manager gets no
  turn-end reminder, and no edit gate or re-show after a compaction unless it runs a workflow such as Build; then that
  run's list is gated and re-shown as in any session. A manager's list never closes: no claim or `/clear` starts a new
  run on a manager session.
- **Only the main agent writes the list.** A subagent writes no session items: only the main agent runs `intake task`.
  A subagent's shell inherits the main agent's `WIGLEY_SESSION_ROW`, so the checklist hook denies a subagent's Bash
  call that writes with `intake task`; `intake task show` and `path` still pass.
- **The edit gate.** In a session the app started, the `auri` plugin's checklist hook denies the main agent's Edit,
  Write, MultiEdit and NotebookEdit calls until the session has written its list for the task. The denial says so.
  Write the list, then make the edit again. A subagent's edits pass, and so does every edit when the app is not
  reachable.
- **Turn end.** After a turn that did work and left the list as it was, while the list holds open items, the hook
  reminds the agent once, naming every item in progress and what to do; the reminder's own text, in
  [`../../scripts/checklist/hook.py`](../../scripts/checklist/hook.py), is the one home of that instruction. Work is a call that ran or
  changed something: reads, searches and skill loads are not work, and a shell call always is, `intake task show`
  included. A turn that did no work, ended while a form is open, or ended while its own subagents still run gets no
  reminder; the next turn that does work gets it. A turn that ends on a plain-text question still gets it.
- **After a compaction**, the hook shows the last step and list again: the step when the session is on a stage
  `set_workflow_step` names, then each item as `- [<id> <state>] <text>` with its note on the next line (or the plan's
  tasks, a running one marked `(in progress)`). Report the step that matches the work in hand, and change the list with `intake task`, in the same message
  as the next call.

The hook recognises an app session by the `WIGLEY_SESSION_ROW` environment variable the app sets. A terminal session
has no gate.

## The Checklist flow

Every app session starts on the built-in Checklist flow: one stage, labelled Checklist, whose progress is the
list's `<checked>/<total>`. It takes no step reports. It stays the session's workflow until a declared workflow
claims the session (Declared workflows).

## Declared workflows

An agent plugin may declare workflows in its `auri.json` (the `writing-auri-json` skill). Each declared workflow
names the skills that start it (`claims`) and its stages. When a session loads a claimed skill, the app moves the
session onto that workflow, at the stage whose trigger names the skill, and starts a new run with a new list (The
checklist). Loading the skill again after its run finished starts a new run the same way, so a new ask shows a fresh
step and list rather than the last run's. Loading it again mid-run may re-enter its stage and keeps the list.

The user switches each declared workflow on or off in Settings. A switched-off workflow claims no session.

## Steps

- Call the `auri` server's `set_workflow_step` tool each time the work moves to another step that the running skill
  names, in the same message as the step's first call.
- The tool's `step` values are the union of the steps every enabled declared workflow names. With no such workflow,
  the tool is not offered.
- A step no enabled workflow names is an error listing the accepted steps. A step the session's own workflow does not
  take at its place succeeds with text saying it was ignored, and changes nothing.

## Plans

A declared workflow may track a plan folder. While one is enabled, the `auri` server's `set_workflow_plan` tool is
offered: call it with the plan folder's absolute path once the run knows its folder, and again when the run moves to
another copy, such as a git worktree's. The app also finds the plan from a write of the plan file or the skill's
argument, as the workflow's `planFormat` defines them, and reads its progress into the plan side pane.

## Tool result lines

A `set_workflow_step` result may carry a line about headless mode: `This session is headless` or `This session is no
longer headless`. Act on it per the `forms` skill's Headless.
