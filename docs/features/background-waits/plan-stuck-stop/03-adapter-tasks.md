# 03 — Tasks in the harness contract and the Claude adapter

Status: done
Type: Task
Rung: hard · adds the task seam 05 and 06 consume, across the decoder, the harness process and every fake
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:     modify `src/contracts/agent.ts` · modify `src/plugins/claude-code/main/stream-decoder.ts` · modify `src/plugins/claude-code/main/claude-code-harness.ts` · create `src/plugins/claude-code/main/task-shell.ts` · modify `src/plugins/claude-code/main/start.ts` · modify `src/plugins/agents/roster.ts` · modify `src/shared/fake-agent-harness.ts` · modify `src/plugins/chat/main/preview/preview-agent-events.ts` · test `src/plugins/claude-code/main/stream-decoder.test.ts` · test `src/plugins/claude-code/main/claude-code-harness.test.ts` · test `src/plugins/claude-code/main/task-shell.test.ts` · test `src/plugins/agents/roster.test.ts` · test `src/plugins/agents/main/start.test.ts` · test `src/shared/fake-agent-harness.test.ts` · test `src/plugins/chat/main/chat-sessions.test.ts` · test `src/plugins/chat/main/start.test.ts` · test `src/plugins/chat/main/preview/chat-preview.test.ts`
Trees:     wigley-ai-gui@stuck-commands
Consumes:  `ProcessInspector`, `OpenFile` in `src/contracts/process-inspector.ts` ← 01 · `MainServices.processInspector` ← 01 · `ProcessSample` in `src/contracts/system-stats.ts`
Produces:  in `src/contracts/agent.ts`:
           on `taskStarted`: `background: boolean`
           a new `AgentEvent`: `{ type: 'taskBackgrounded'; at: number; taskId: string; agentId: string }`
           `export interface TaskProcesses { rootPid: number; outputPath: string }`
           on `AgentProcess`: `stopTask(taskId: string): void` and `findTask(taskId: string, processes: readonly ProcessSample[]): Promise<TaskProcesses | null>`
           in `src/plugins/claude-code/main/task-shell.ts`: `export function taskShellOf(taskId: string, files: readonly OpenFile[]): TaskProcesses | null` and `export function descendantsOf(rootPid: number, processes: readonly ProcessSample[]): number[]`
           on `FakeAgentCall`: `{ method: 'stopTask'; taskId: string }`
Decisions:
- **Background** is true when `is_backgrounded` is true, when the call's input holds `run_in_background: true`, or when the call's tool is `Monitor`. The call is the `toolEntries` entry its `tool_use_id` names, as `command` reads it today.
- `task_updated` with `patch.is_backgrounded` true gives `taskBackgrounded` for a started task that is not background yet, once. Any other gives nothing.
- `task_updated` with `patch.status` `completed`, `failed` or `killed` ends the task as `task_notification` does: `completed` is `done`, the others `failed`. The `task_notification` that follows finds no started task and gives nothing. Both paths release a subagent's held end the same way.
- `stopTask` throws after `end`, as `interrupt` does, and writes the same `stop_task` request `interrupt` writes. The two share one local function.
- `findTask` answers null when `deps.processInspector` is null, when the process has no pid yet, and when nothing matches. It asks `openFiles` for the descendants of its own pid with `lastFd` 1, and takes the row with `fd` 1, kind `regularFile` and a name that ends in `/tasks/<taskId>.output`. When several match, it takes the one whose parent does not match. It rejects when the inspector rejects.
- `ClaudeCodeHarnessDeps` gains `processInspector: ProcessInspector | null`, filled from `services.processInspector`.
- `roster.ts` returns the roster unchanged for `taskBackgrounded`.
- The fake harness: its main agent's task starts with `background: true`, the subagent's too. `stopTask` records its call, and ends a running fake task with `taskFinished` `failed`. `findTask` answers null.
- Every other fake of `AgentProcess` in the listed tests gains both methods. Every `taskStarted` literal gains `background`.
- The agent a hosted process belongs to can restart: `findTask` reads the pid at the call, never a stored one.
GIVEN a subagent's start with `is_backgrounded: false` whose call holds `run_in_background: true` WHEN decoded THEN `background` is true
GIVEN `task_updated` killed, then `task_notification` stopped WHEN decoded THEN one `taskFinished` `failed`
GIVEN the task's shell and a child that both hold the output file as descriptor 1 WHEN findTask runs THEN `rootPid` is the shell
Tests:     decoder table rows for `background`: main background start, subagent start as above, Monitor, foreground (false). Rows for `taskBackgrounded`: a foreground task, a task already background, an unknown task. Rows for the end: completed, killed, then the notification. `task-shell.test.ts`: the shell over its child, another task's file, a socket (null), descendants two levels down. Harness test: `stopTask` writes one `stop_task` request, and throws after `end`; `findTask` with no inspector is null; `findTask` asks only for its own descendants.
Done when: compiles; the tests above are written; `grep -rn "type: 'taskStarted'" src` shows no literal without `background`
Commit:    one commit for the group

## Proof

Commit 1a4ac8b63 · proof: diff read; typecheck passes · concerns: the Monitor start line in the test is a guess, not a captured line; docs/features/agent-tower/design.md lines 68-69 lack background and taskBackgrounded (task 07)
