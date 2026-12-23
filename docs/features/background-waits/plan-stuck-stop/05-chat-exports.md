# 05 — Chat passes the two task calls on

Status: done
Type: Task
Rung: standard · default
Wave: 3 · Depends on: 03
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/main/chat-sessions.ts` · modify `src/plugins/chat/main/start.ts` · test `src/plugins/chat/main/chat-sessions.test.ts`
Trees:     wigley-ai-gui@stuck-commands
Consumes:  `AgentProcess.stopTask`, `AgentProcess.findTask`, `TaskProcesses` ← 03 · `ProcessSample` in `src/contracts/system-stats.ts`
Produces:  on `ChatMainExports` in `src/plugins/chat/contract.ts`, and with the same signatures on `ChatSessions` in `chat-sessions.ts`:
           `stopTask(sessionId: string, taskId: string): boolean`
           `findTask(sessionId: string, taskId: string, processes: readonly ProcessSample[]): Promise<TaskProcesses | null>`
Decisions:
- `stopTask` answers true when the harness was asked. It answers false, logged, for a session chat does not hold, one that is not running, one still attaching, and a process that throws.
- `findTask` answers null for the same sessions. It passes a rejection of the process's own `findTask` on.
- Both read the session with `liveFor`, and treat `session.attaching !== null` and `session.process === null` as no process. Neither waits for the attach: the caller asks again at its next sample.
- `start.ts` passes both through beside `notice`.
- "Sign-in Frees Sessions" adds exports near the same lines. Keep the additions in one block.
GIVEN an attaching session WHEN stopTask runs THEN it answers false and the process gets no call
Tests:     one table for `stopTask`: running (true, and the fake records `{ method: 'stopTask', taskId }`), unknown, resting, attaching. One test that `findTask` hands the process list to the process and answers its value, and null for a resting session.
Done when: compiles; the tests above are written
Commit:    one commit for the group

## Proof

Commit 9fefc9e9a · proof: diff read; typecheck passes · concerns: the attaching test row relies on the attach not settling within one microtask
