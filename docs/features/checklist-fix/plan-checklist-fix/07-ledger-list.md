# 07 — The session list from the ledger; `set_workflow_checklist` removed

Status: done
Type: Task
Rung: deep · crosses a file watch, an external CLI, the flow fold and the hook across the relay
Wave: 3 · Depends on: 03, 04, 05
Plan: [plan.md](plan.md)

Files (wigley-ai-gui):
- modify `src/plugins/workflow/contract.ts`
- modify `src/plugins/workflow/flow.ts`
- test `src/plugins/workflow/flow.test.ts`
- modify `src/plugins/workflow/main/flow-store.ts`
- test `src/plugins/workflow/main/flow-store.test.ts`
- create `src/plugins/workflow/main/task-ledger-watch.ts`
- test `src/plugins/workflow/main/task-ledger-watch.test.ts`
- modify `src/plugins/workflow/main/start.ts`
- test `src/plugins/workflow/main/start.test.ts`
- delete `src/plugins/workflow/main/checklist-tool.ts` and `src/plugins/workflow/main/checklist-tool.test.ts`
- modify `src/plugins/workflow/main/session-note.ts`
- modify `src/plugins/workflow/main/drive-actions.ts`
- test `src/plugins/workflow/main/drive-actions.test.ts`
- modify `src/plugins/workflow/main/level-selftest-script.ts`
- modify `src/plugins/workflow/declared/checklist-hook.ts`
- test `src/plugins/workflow/declared/checklist-hook.test.ts`
- modify `src/plugins/workflow/declared/preview.ts` (`SessionFlow` literal)
- test `src/plugins/auto-compact/main/start.test.ts` and `src/plugins/chatroom/main/board.test-support.ts`
  (`SessionFlow` literals)
- modify `agent-plugin/scripts/checklist/hook.py`
- test `agent-plugin/scripts/checklist/tests/test_hook.py`
- modify `agent-plugin/skills/workflows-and-checklist/SKILL.md`
- modify `agent-plugin/skills/managing-workers/SKILL.md`
- modify `README.md`
- test `scripts/readme-coverage.test.mts` (its tool-count pin)
- modify `CHANGELOG.md`

Consumes:
- `readSessionTasks(run, rowId)`, `sessionLedgerPath(run, rowId)`, `SessionTask`, `IntakeRun`, `PlatformPrograms.intake` ← 05
- `intake task` commands and JSON; the root folder exists after `task path` ← 03
- `WorkflowSignal { type: 'conversationCleared' }`, `ChecklistHookReply` with `tracked`, `remind`, `plan`, `running`,
  `planIsList`, the `PLAN_REMINDER*` texts ← 04
- `TurnWork.touchList(sessionId)` ← 02

Produces:
- `ChecklistItem` gains `id?: string` and `note?: string` (`src/plugins/workflow/contract.ts`)
- `WorkflowSignal` member `{ type: 'tasksChanged'; items: readonly ChecklistItem[]; live: boolean }`; the member
  `checklistReported` is removed
- `SessionFlow` gains `taskLedger: readonly ChecklistItem[] | null` (the last read, every item but dropped ones) and
  `settledTaskIds: readonly string[]`; `checklist` stays the shown list
- `ChecklistHookReply.running` becomes `{ id: string | null; number: number; text: string } | null`
- `createTaskLedgerWatch(deps): { watch(sessionId: string): Disposable; refresh(sessionId: string): Promise<void> }` in
  `main/task-ledger-watch.ts`
- `WorkflowHooks.callChecklistTool` is replaced by `WorkflowHooks.foldTasks(sessionId: string, items: readonly ChecklistItem[]): void`
  (`contract.ts` ~line 489), which folds a live `tasksChanged` and touches the turn

Decisions:
- **Mapping** a `SessionTask` to a `ChecklistItem`: `{ id, text, done: state === 'done', running: state === 'in progress', note: note ?? undefined }`;
  `dropped` items are left out. A pending item is `running: false`, so nothing draws running and `running` is null
  until the agent runs `intake task start`.
- **Fold** (`flow.ts`):
  - `tasksChanged` sets `taskLedger` to its items, drops from `settledTaskIds` every id whose item is no longer done
    (a reopened item shows again), and sets `checklist` to `taskLedger` minus the settled ids, `null` when that leaves
    nothing. A `live` one also sets `checklistReported = true`; the initial read (`live: false`) leaves it as it is.
  - A claim and `conversationCleared` set `settledTaskIds` to the ids of the `done` items in `taskLedger`, recompute
    `checklist` from it, and clear `checklistReported` (04's rule). Open items carry over and stay shown.
  - `newFlow`: `taskLedger: null`, `settledTaskIds: []`. `sameFlow` compares both.
- **Persistence** (`flow-store.ts`): `settledTaskIds` is saved and loaded, defaulting to `[]` for a flow an earlier
  build saved, so settled items stay hidden after a restart. `taskLedger` is not saved: the connect read fills it.
  Drop `checklistReported`'s validation only if the field goes (it stays).
- **Watch** (`task-ledger-watch.ts`), following `plan/plan-watch.ts`'s use of `files.watch` on a folder:
  - Keyed by the app session id, which is the row id (`WIGLEY_SESSION_ROW`) and survives a host-id rekey. `start.ts`'s
    `openFlow` calls `watch(sessionId)`; an ephemeral or demo session opens no flow and so no watch. `watch` disposes
    any earlier watch for that id first, so a second `openFlow` (restart adoption, then `chat.sessionOpened`) leaves one.
  - It resolves the ledger path once with `sessionLedgerPath`, watches its folder filtered to that file, reads once
    (`live: false`), and on each change reads again (`live: true`). Debounce bursts as plan-watch does.
  - A read folds `tasksChanged` only when its items differ from the flow's `taskLedger`; a live fold also calls
    `turnWork.touchList(sessionId)`.
  - `refresh(sessionId)` cancels an armed debounce and reads now (live), awaiting an in-flight read first.
  - `intake` missing or exiting non-zero: log once per session through the plugin log and fold nothing; the pane shows
    no list.
  - Dispose on `sessions.ended` and part stop.
- **The hook waits for the ledger**: the watch lags a write by a file event, a debounce and an `intake` run, and the
  agent's Edit or turn end can come first. `checklistHookHandler` gains `deps.refreshTasks(sessionId): Promise<void>`
  (the watch's `refresh`) and awaits it before answering `stop`, and before answering `edit` when the flow is tracked
  and not yet reported.
- **Removal**: `set_workflow_checklist`, its contribution and its `turnRoles` entry go. `level-selftest-script.ts` and
  the drive action that set a checklist call `hooks.foldTasks` (no `intake` run in a selftest or drive action);
  `drive-actions.ts`'s `reportChecklist` dep goes with the tool.
- **Session note** (`session-note.ts`), pinned:
  `"This app shows each session's task list, and its workflow step when a workflow runs. Before your first edit, write your list with intake task in the shell: intake task batch with a JSON array of {\"op\": \"add\", \"text\": \"…\"} ops on stdin, every step of the work in hand as a concrete item. Run intake task start <id> on the item in hand and intake task done <id> as each finishes; add or drop items as the work changes. Call set_workflow_step only where a running skill names it. The auri:workflows-and-checklist skill holds the rules."`
- **Hook** (`checklist-hook.ts`): items carry `id` and `note`; `running.id` is the item's id (null for plan tasks).
- **hook.py**: items may carry `id` (str) and `note` (str or null); `_is_item` accepts them, and `_is_checklist_reply`
  accepts `running` with `id` str or null. The stop text: `plan` true → 04's `PLAN_REMINDER_RUNNING` /
  `PLAN_REMINDER`, unchanged; else the texts below.

Pinned values (hook.py):
- `CHECKLIST_DENIAL = "auri: this app session has written no task list for this task yet. Before any edit, write the work's items with intake task (intake task batch, or intake task add --text …; the auri:workflows-and-checklist skill), then make this edit again."` followed, when the reply holds open items, by `"Open items carried over from before:"` and one line each `- [<id> <state>] <text>`, then `"Finish or drop what no longer applies."`
- `CHECKLIST_REMINDER_RUNNING = "auri: this turn did work and left the task list as it was. {id} \"{text}\" is in progress: if it finished, run intake task done {id}. If the work waits on the user or a later turn, leave the list as it is."`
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
GIVEN the agent runs `intake task add` and the Stop hook asks before the watch fires THEN the hook's refresh folds a
live `tasksChanged`, `checklistReported` is true, and `remind` is false.
GIVEN a ledger of pending items only THEN no item draws running and `running` is null.
GIVEN T1 settled by a claim WHEN the agent runs `intake task reopen T1` THEN T1 shows again.
GIVEN `intake` exits 2 THEN nothing folds and one log line is written.

Tests:
- `flow.test.ts`: rows for `tasksChanged` (live and not, unchanged items), claim and `conversationCleared` with
  settled ids, a reopened settled id, an emptied list → null, dropped items excluded, and a claim followed by a
  `live: false` read keeping `settledTaskIds`.
- `flow-store.test.ts`: `settledTaskIds` round trip; an older saved flow loads with `[]`.
- `task-ledger-watch.test.ts`: fake `files.watch` and fake `run` built in the test: initial read, a change → live
  read, an unchanged read → no fold, `refresh` with an armed debounce → one read now, a second `watch` for one id
  leaves one watcher, a failing run → one log and no fold, dispose stops reads.
- `checklist-hook.test.ts`: `running.id` rows; `stop` awaits `refreshTasks`; `edit` awaits it only when not reported.
- `start.test.ts`: the tool is no longer contributed; a live ledger change touches the turn; `openFlow` twice → one
  watch; `foldTasks` folds.
- `test_hook.py`: denial with carried items; reminder with id; a reply whose `running.id` is a string and one where it
  is null; compaction lines with state and note.
- `drive-actions.test.ts`: as far as the changed drive action needs.

Done when: `npm test` passes; `python3 -m unittest discover -s agent-plugin/scripts/checklist/tests` passes; `npm run
lint` passes; `git grep -n "set_workflow_checklist\|callChecklistTool" -- src agent-plugin README.md` returns nothing.
CHANGELOG `### Removed`: the `set_workflow_checklist` tool; `### Changed`: the session task list is an `intake` session
ledger the agent writes with `intake task`, and the app draws it.

Commit: one commit.

## Proof

Commit bc3207b5, d0d0d2f8 · proof: diff read; wave 3 typecheck passed after the test-row type fix (d0d0d2f8) · concerns: plan-watch had no timer debounce to copy; WorkflowHooks does not exist, so foldTasks went on WorkflowSelfTestHooks; turn-work.test.ts and AGENTS.md edited outside the file list; README does not say the app needs intake on PATH
