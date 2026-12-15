# 12 — Stale-list gate

Status: done
Type: Task
Rung: hard · a new Stop hook seam (app handler, hook script, relay wiring) whose streak reads live turn state
Wave: 5 · Depends on: 05 (both edit `agent-plugin/hooks/hooks.json`, the README hooks table and `agent-plugin/scripts/relay/README.md`), 09 (the same files and `AGENTS.md`; this task adds its rows after 09 renames the completion-check ones), 11 (both modify `src/plugins/workflow/main/start.ts`; it reads 11's `TurnWork.didWork` and `fileWritten.agentId`)
Plan: [plan.md](plan.md)

Files (app):
- create `src/plugins/workflow/main/stale-list-gate.ts`
- test `src/plugins/workflow/main/stale-list-gate.test.ts`
- modify `src/plugins/workflow/declared/checklist-hook.ts`
- modify `src/plugins/workflow/main/start.ts`
- create `agent-plugin/scripts/stale-list-gate/hook.py`
- create `agent-plugin/scripts/stale-list-gate/tests/__init__.py`
- test `agent-plugin/scripts/stale-list-gate/tests/test_hook.py`
- modify `agent-plugin/hooks/hooks.json`
- test `src/shared/agent-plugin.test.ts` (its `HOOK_ROWS` table: the shipped `hooks.json` must hold exactly its rows)
- modify `agent-plugin/scripts/relay/README.md` (the hook list beside the approval-stop hook, line ~858)
- modify `README.md` (the hooks table, a `Stop` row for `scripts/stale-list-gate/`)
- modify `AGENTS.md` (the `workflow/` line of the architecture tree, and the hook-route list naming
  `workflow.approvalStop`)

Consumes:
- `TurnWork.didWork(sessionId: string): boolean` ← 11
- `WorkflowSignal` `fileWritten` with `agentId` ← 11 (the gate reads the `AgentEvent` itself; 11 makes the main-agent
  rule the same one the stage rules use)
- `ChecklistHookReply`, `checklistHookHandler` (`declared/checklist-hook.ts`, in the tree)
- `HookHandler` (`src/plugins/sessions/contract.ts`), `AgentEvent`, `MAIN_AGENT_ID` (`src/contracts/agent.ts`)
- the relay hook client `agent-plugin/scripts/relay/hook_client.py` (`app_channel`, `session_hello`,
  `ask_app_reply`, `HOOK_DEADLINE_SECONDS`)

Produces:
- In `src/plugins/workflow/declared/checklist-hook.ts`:
  - `export interface ChecklistHookDeps` — the object `checklistHookHandler` takes today, unchanged in members
  - `export function checklistReplyOf(deps: ChecklistHookDeps, sessionId: string, mode: unknown): Promise<ChecklistHookReply>`
    — today's handler body (await `ready`, refresh when `readsTasksFirst`, build the context, `checklistHookReply`);
    `checklistHookHandler(deps)` becomes `(session, request) => checklistReplyOf(deps, session.id, modeOf(request))`
    spread into a plain object as now
- In `src/plugins/workflow/main/stale-list-gate.ts`:
  - `export const STALE_LIST_GATE_HOOK = 'workflow.staleListGate'`
  - `export interface StaleListGateDeps { checklist(sessionId: string): Promise<ChecklistHookReply>; flowOf(sessionId: string): SessionFlow | null; stageFinishes(flow: SessionFlow): boolean; didWork(sessionId: string): boolean; formOpen(sessionId: string): boolean; }`
  - `export interface StaleListGate { note(sessionId: string, event: AgentEvent): void; turnFinished(sessionId: string): void; forget(sessionId: string): void; handler: HookHandler; }`
  - `export function createStaleListGate(deps: StaleListGateDeps): StaleListGate`
- In `agent-plugin/scripts/stale-list-gate/hook.py`: `STALE_LIST_GATE_HOOK = "workflow.staleListGate"`,
  `MODES = ("stop",)`, `decide(reply) -> dict | None`, `is_gated(hook_input, env) -> bool`,
  `main(argv, stdin, stdout, env) -> int`

Decisions:
1. **One Stop check of its own, in the workflow plugin.** It sits beside `approval-stop.ts` (the sibling Stop check)
   and follows its shape: an app hook handler registered with `sessions.addHookHandler`, and a standard-library hook
   script asked on `Stop`. It is a free check: it reads the flow and the ledger and runs no model.
2. **The list it judges is the checklist hook's.** `start.ts` builds one `ChecklistHookDeps` object, passes it to
   `checklistHookHandler` as today, and wires the gate's `checklist` to `checklistReplyOf(deps, sessionId, 'stop')`,
   which refreshes the ledger first on a tracked list exactly as the checklist hook's stop does.
3. **What it skips** (returns `{ remind: false }`): a request whose `mode` is not `stop`; no flow; `reply.tracked`
   false (a manager on no claimed run, an unreadable ledger; a manager row's claimed run once it finishes, since
   `decidingWorkflow` then hands tracking to the Manager base flow, which does not track the list: a manager row is
   judged only while its claimed run is unfinished, so the close rule never fires for it); `reply.plan` true (a read plan is the list, its running
   task comes from task documents); no open item (`reply.open === 0`); `deps.formOpen(sessionId)`; any entry in
   `flow.runningSubagents`.
4. **When the list is stale**, the first rule that holds, one line each:
   - **close** — `deps.stageFinishes(flow)` and `reply.running.length > 0`
   - **all pending** — not `deps.stageFinishes(flow)`, no item of `reply.items` is done or running, and the main agent
     wrote a file in the current run: `note` records the `at` of the latest live main-agent file write (an
     `AgentEvent` that the stage rules read as `fileWritten` with `agentId` `MAIN_AGENT_ID`); the rule holds while that
     `at` is at or after `flow.runStart?.carrySince` (any recorded write when `runStart` is null). The run is read at
     the stop, not at the write: a claim right after the write starts a run whose `carrySince` is the turn's start, so
     the write still counts for it, and the gate's listener needs no order against the workflow fold. A finished stage
     is the close rule's, so this rule never tells a closed run to start a task.
   - **none running** — not `deps.stageFinishes(flow)`, `reply.running.length === 0` and `deps.didWork(sessionId)`
5. **Pinned copy.** The block's `text` is the rule's line, a newline, then `Stop blocked <n> of 2 by the stale-list
   gate.` (`<n>` the block's number in the streak). Lines (`<ids>`: each running entry's `id`, or `#<number>` when it
   has none, joined by `, `):
   - close: ``Your task list still shows <ids> running, but this run reached its close. Mark each finished task done (`intake task done <id>`) and drop the rest (`intake task drop <id> --why <reason>`).``
   - all pending: ``You wrote files in this run, and every task on your list is still pending. Start the task you are on (`intake task start <id>`) and mark each finished one done (`intake task done <id>`).``
   - none running: ``No task on your list is running while you work. Start the task you are on (`intake task start <id>`), mark finished ones done, and drop the ones no longer needed.``
6. **The streak**, on `stop-gate.ts`'s model (`MAX_NUDGES = 2`): a per-session count. A stale judgement with the count
   below 2 adds one and returns `{ remind: true, text }`. A stale judgement at 2 returns `{ remind: false }` and resets
   the count to 0. A judgement that finds nothing stale resets it to 0. `turnFinished(sessionId)` (wired to
   `chat.turnFinished`, every turn end: the stop went through, with or without the gate) resets it to 0. `forget`
   drops the session's count and its recorded write time, wired to `sessions.closed`, `sessions.ended`,
   `chat.sessionClosed` and `chat.sessionCleared`, as `approval-stop`'s forget is. No deadline wrapper: the checklist
   hook's read has none, and the hook script's own deadline lets the stop through when the app is slow.
7. **Registration in its own block in `start.ts`**, after the approval-stop block: create the gate, `addHookHandler`
   with `STALE_LIST_GATE_HOOK`, one `chat.agentEvent` listener calling `note` for events that are not `replayed`, one
   `chat.turnFinished` listener, and the four forget listeners. Its deps: `flowOf` and `stageFinishes` from the
   existing helpers, `didWork` from `turnWork`, `formOpen` from `forms.hasOpenForm`.
8. **The hook script** copies `approval-stop/hook.py`'s shape with `stop` as its only mode: one JSON line
   `{"decision": "block", "reason": <text>}` when the reply is `remind: true` with non-blank `text`, else nothing;
   always exit 0; asks nothing for a session without `WIGLEY_SESSION_ROW` or for a subagent (`agent_id` set); asks on
   a stop that continues a block (`stop_hook_active`), since the app keeps the streak. `hooks.json` adds
   `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/stale-list-gate/hook.py" stop || true` with `"timeout": 5` as the last entry
   of the `Stop` hooks list.
9. **Independent of the checklist reminder.** The `workflow.checklist` stop reminder (context, not a block) stays as
   it is; a turn may get both.
10. **Every app session's main agent**, workers, managers and plain sessions alike; the facts decide, not the role.

GIVEN a Small flow in build with three pending tasks and a main-agent write in this run WHEN the agent stops THEN the stop is blocked with the all-pending line and `Stop blocked 1 of 2 by the stale-list gate.`
GIVEN that stop blocked twice WHEN the agent stops a third time with the list unchanged THEN the stop goes through and the count is 0
GIVEN a Small flow in done with T2 running WHEN the agent stops THEN the close line names `T2`
GIVEN a flow in build whose list has one running task WHEN the agent stops THEN nothing is blocked
GIVEN a write recorded before the current run's `carrySince` WHEN the agent stops with all tasks pending and no work this turn THEN nothing is blocked
GIVEN a main-agent write and then a claim in the same turn WHEN the agent stops with all tasks pending THEN the stop is blocked with the all-pending line
GIVEN an open form WHEN the agent stops with all tasks pending after a write THEN nothing is blocked
GIVEN a read plan as the list WHEN the agent stops THEN nothing is blocked
GIVEN one block WHEN `chat.turnFinished` arrives and the next turn's stop is stale THEN that block reads `1 of 2`

Tests:
- `stale-list-gate.test.ts`, `describe('createStaleListGate')`, one `it.each` of steps → reply (the
  `approval-stop.test.ts` step-table pattern), with fake deps:

  | given | steps | reply |
  |---|---|---|
  | build, T1–T3 pending, main write noted in the run | stop | remind, all-pending line + `Stop blocked 1 of 2 …` |
  | same | stop, stop | second reply `… 2 of 2 …` |
  | same | stop, stop, stop | third `{ remind: false }`; a fourth stop → `1 of 2` |
  | done, T2 running | stop | remind, close line naming `T2` |
  | build, T1 done, T2 pending, `didWork` | stop | remind, none-running line |
  | build, T1 running | stop | `{ remind: false }` |
  | build, all pending, subagent write only | stop, `didWork` false | `{ remind: false }` |
  | write at 100, run `carrySince` 200, all pending, no work | stop | `{ remind: false }` |
  | write, then claim (new run, `carrySince` at the turn's start), all pending | stop | remind, all-pending line |
  | done (`stageFinishes` true), all pending, main write in the run | stop | `{ remind: false }` |
  | manager row whose claimed run finished (`tracked: false`), T1 running | stop | `{ remind: false }` |
  | form open | stop | `{ remind: false }` |
  | subagent running | stop | `{ remind: false }` |
  | `tracked: false` / `plan: true` / no open item | stop | `{ remind: false }` |
  | one block, then `turnFinished` | stop | `… 1 of 2 …` |
  | one block, then `forget` | stop | `… 1 of 2 …` |
  | `mode: 'denied'` | request | `{ remind: false }` |
  | a running entry with no id at number 3 | stop | close line naming `#3` |
- `checklist-hook.test.ts`: the existing handler tests pass unchanged through `checklistReplyOf`; no new row.
- `agent-plugin/scripts/stale-list-gate/tests/test_hook.py`, `MainTests` on `approval-stop`'s pattern:
  `test_stop_output_for_the_app_reply` (rows: remind with text → block line; remind false → nothing; blank text →
  nothing), `test_stop_asks_on_a_continued_stop`, `test_calls_that_ask_no_app` (no row env, a subagent, an unknown
  mode), `test_main_exits_zero`.
- `scripts/readme-coverage.test.mts` (existing) covers the README row.
- `src/shared/agent-plugin.test.ts`: add the row `{ event: 'Stop', matcher: undefined, script:
  'scripts/stale-list-gate/hook.py', mode: 'stop', timeout: 5 }` to `HOOK_ROWS`.

Done when: `npm run typecheck`, `npm run lint` (its changelog step excepted until 13: plan.md § Tasks) and the tests above pass, `python3 -m unittest` passes in
`agent-plugin/scripts/stale-list-gate/`, and the live check runs in task 14 (check 8, stale list nudge).

Commit: one commit for the group.

## Proof

Commit ec31fbcda · proof: Diff read: checklist-hook.ts exports ChecklistHookDeps and checklistReplyOf; stale-list-gate.ts exports STALE_LIST_GATE_HOOK, StaleListGateDeps, StaleListGate, createStaleListGate, wired in workflow start.ts; hook.py has STALE_LIST_GATE_HOOK, MODES, decide, is_gated, main; hooks.json Stop entry added; typecheck passes · concerns: a forget during an awaited checklist read can write a closed session's count back; README hooks table row wider than its padding; no start.test row pins the gate's wiring; docs/features/workflow/design.md not updated; hooks.json description lacks a space in 'stale,a manager's'
