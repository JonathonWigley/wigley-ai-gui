# 07 — The session list from the ledger; `set_workflow_checklist` removed

Status: not started
Type: Task
Rung: deep · crosses a file watch, an external CLI, the flow fold and the hook across the relay
Wave: 3 · Depends on: 03, 04, 05
Plan: [plan.md](plan.md)

Files (wigley-ai-gui):
- modify `src/plugins/workflow/contract.ts`
- modify `src/plugins/workflow/flow.ts`
- test `src/plugins/workflow/flow.test.ts`
- create `src/plugins/workflow/main/task-ledger-watch.ts`
- test `src/plugins/workflow/main/task-ledger-watch.test.ts`
- modify `src/plugins/workflow/main/start.ts`
- test `src/plugins/workflow/main/start.test.ts`
- delete `src/plugins/workflow/main/checklist-tool.ts` and `src/plugins/workflow/main/checklist-tool.test.ts`
- modify `src/plugins/workflow/main/session-note.ts`
- modify `src/plugins/workflow/main/drive-actions.ts`
- test `src/plugins/workflow/main/drive-actions.test.ts`
- modify `src/plugins/workflow/declared/checklist-hook.ts`
- test `src/plugins/workflow/declared/checklist-hook.test.ts`
- modify `agent-plugin/scripts/checklist/hook.py`
- test `agent-plugin/scripts/checklist/tests/test_hook.py`
- modify `agent-plugin/skills/workflows-and-checklist/SKILL.md`
- modify `agent-plugin/skills/managing-workers/SKILL.md`
- modify `README.md`
- test `scripts/readme-coverage.test.mts` (its tool-count pin)
- modify `CHANGELOG.md`

Consumes:
- `readSessionTasks(run, rowId)`, `sessionLedgerPath(run, rowId)`, `SessionTask`, `IntakeRun`, `PlatformPrograms.intake` ← 05
- `intake task` commands and JSON ← 03
- `WorkflowSignal { type: 'conversationCleared' }`, `ChecklistHookReply` with `tracked`, `remind`, `running` ← 04
- `TurnWork.touchList(sessionId)` ← 02

Produces:
- `ChecklistItem` gains `id?: string` and `note?: string` (`src/plugins/workflow/contract.ts`)
- `WorkflowSignal` member `{ type: 'tasksChanged'; items: readonly ChecklistItem[]; live: boolean }`; the member
  `checklistReported` is removed
- `SessionFlow` gains `taskLedger: readonly ChecklistItem[] | null` (the last read, every item but dropped ones) and
  `settledTaskIds: readonly string[]`; `checklist` stays the shown list
- `ChecklistHookReply.running` becomes `{ id: string | null; number: number; text: string } | null`
- `createTaskLedgerWatch(deps): { watch(sessionId: string, rowId: string): Disposable }` in
  `main/task-ledger-watch.ts`

Decisions:
- **Mapping** a `SessionTask` to a `ChecklistItem`: `{ id, text, done: state === 'done', running: state === 'in progress' ? true : undefined, note: note ?? undefined }`; `dropped` items are left out.
- **Fold** (`flow.ts`):
  - `tasksChanged` sets `taskLedger` to its items and `checklist` to `taskLedger` minus ids in `settledTaskIds`
    (null when that leaves nothing and no item was ever shown — keep `null` meaning "no list"); a `live` one also sets
    `checklistReported = true`. The initial read (`live: false`) leaves `checklistReported` as it is.
  - A claim and `conversationCleared` set `settledTaskIds` to the ids of the `done` items in `taskLedger`, recompute
    `checklist` from it, and clear `checklistReported` (04's rule). Open items carry over and stay shown.
  - `newFlow`: `taskLedger: null`, `settledTaskIds: []`. `sameFlow` compares both.
  - Flows saved by an earlier build load with the two fields defaulted (read `flow-store.ts` for how a saved flow is
    parsed; add the defaults there).
- **Watch** (`task-ledger-watch.ts`), following `plan/plan-watch.ts`'s use of `files.watch` on a folder:
  - On a session's connect (where `start.ts` creates its flow), resolve the ledger path once with `sessionLedgerPath`,
    watch its folder filtered to that file, read once (`live: false`), and on each change read again (`live: true`).
    Debounce bursts as plan-watch does.
  - A live `tasksChanged` also calls `turnWork.touchList(sessionId)`.
  - `intake` missing or exiting non-zero: log once per session through the plugin log and fold nothing; the pane shows
    no list.
  - Dispose on session end and part stop.
- **Removal**: `set_workflow_checklist`, its contribution and its `turnRoles` entry go; `session-note.ts` and
  `drive-actions.ts` stop naming it (drive actions that set a checklist write it through a fake ledger root in the
  drive's own temp folder via `INTAKE_SESSIONS_ROOT`, or fold `tasksChanged` directly if the drive action only needs
  state: read the action's purpose and pick the one that keeps its check meaningful).
- **Hook** (`checklist-hook.ts`): items carry `id` and `note`; `running.id` is the item's id (null for plan tasks).
- **hook.py**: items may carry `id` (str) and `note` (str or null); `_is_item` accepts them. Texts:

Pinned values (hook.py):
- `CHECKLIST_DENIAL = "auri: this app session has written no task list for this task yet. Before any edit, write the work's items with intake task (intake task batch, or intake task add --text …; the auri:workflows-and-checklist skill), then make this edit again."` followed, when the reply holds open items, by `"Open items carried over from before:"` and one line each `- [<id> <state>] <text>`, then `"Finish or drop what no longer applies."`
- `CHECKLIST_REMINDER_RUNNING = "auri: this turn did work and left the task list as it was. {id} \"{text}\" is in progress: if it finished, run intake task done {id}. If the work waits on the user or a later turn, leave the list as it is."` (for a plan task, with no id, 04's plan text stays: `Item {number} "{text}" is in progress: if it finished, tick it in the plan.`)
- `CHECKLIST_REMINDER = "auri: this turn did work and left the task list as it was, with {open} open {noun}. Mark what finished with intake task done <id>. If the work waits on the user or a later turn, leave the list as it is."`
- Compaction lines: a ledger item `- [<id> <state>] <text>` (state `pending`, `in progress` or `done`), with `  note: <note>` on the next line when it has one; a plan task keeps `- [x] text` / `- [ ] text`.
- `COMPACT_LIST_FOOTER = "Run intake task show when the list no longer matches the work in hand, and change it with intake task."`
- `COMPACT_STEP_FOOTER = "Report the step that matches the work in hand with set_workflow_step, and change the task list with intake task, in the same message as the next call."`
- `COMPACT_NONE = "auri: this session has written no task list yet. Write it with intake task before your first edit."`

- **Skills**: `workflows-and-checklist` § The checklist is rewritten for `intake task` (the commands, ids, states,
  batch, the gate, the reminder, the re-show, a plan run, a claim or `/clear` starting a new list, carried-over open
  items), and its frontmatter description and § Tool result lines stop naming the tool; drop the "planned in
  `checklist-fix`" marks this task makes true. `managing-workers`: its line naming `set_workflow_checklist` (the
  manager's standing list) says a manager keeps no task list; its initiatives are its list.
- **README**: remove the tool's row (~line 320), update the Stop hook row (~line 372) to the new reminder rule, and
  lower the tool-count pin in `scripts/readme-coverage.test.mts` by one.

GIVEN a ledger with T1 done, T2 in progress WHEN the session connects THEN the pane shows both, T2 running, and
`checklistReported` is unchanged.
GIVEN that flow WHEN a claim folds THEN the pane shows T2 only and the gate denies, listing T2.
GIVEN the agent runs `intake task add` THEN a live `tasksChanged` folds, `checklistReported` is true, and the turn's
`reminderDue` is false.
GIVEN `intake` exits 2 THEN nothing folds and one log line is written.

Tests:
- `flow.test.ts`: rows for `tasksChanged` (live and not), claim and `conversationCleared` with settled ids, dropped
  items excluded.
- `task-ledger-watch.test.ts`: fake `files.watch` and fake `run` built in the test: initial read, a change → live
  read, a failing run → one log and no fold, dispose stops reads.
- `checklist-hook.test.ts`: `running.id` rows.
- `start.test.ts`: the tool is no longer contributed; a live ledger change touches the turn.
- `test_hook.py`: denial with carried items; reminder with id; compaction lines with state and note.
- `drive-actions.test.ts`: as far as the changed drive action needs.

Done when: `npm test` passes; `python3 -m unittest discover -s agent-plugin/scripts/checklist/tests` passes; `npm run
lint` passes; `git grep -n set_workflow_checklist -- src agent-plugin README.md` returns nothing. CHANGELOG
`### Removed`: the `set_workflow_checklist` tool; `### Changed`: the session task list is an `intake` session ledger
the agent writes with `intake task`, and the app draws it.

Commit: one commit.

## Proof
