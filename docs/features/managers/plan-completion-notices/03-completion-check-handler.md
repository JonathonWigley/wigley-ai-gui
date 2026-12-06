# 03 — Completion-check handler

Status: done
Type: Task
Rung: deep · crosses chat turn lifecycle, mailbox receipts and the hook relay
Wave: 2 · Depends on: 01 (both list `src/plugins/chat/contract.ts`), 02
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/completion-check.ts` · test `src/plugins/managers/main/completion-check.test.ts` · modify `src/plugins/managers/main/start.ts` · modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/main/chat-sessions.ts` · modify `src/plugins/chat/main/start.ts` (assembles `ChatMainExports`) · modify each full `ChatMainExports` fake `npm run typecheck` names · test `src/plugins/chat/main/chat-sessions.test.ts` · test `src/plugins/chat/main/start.test.ts`
Consumes:  `TELL_USER` from `src/plugins/managers/contract.ts` ← 02 · `tookInMailOnly(entries, sinceId)` (rebuild task 10) · `MailboxMainExports.messagesOf(rowId: string, until: number): Promise<readonly RowMail[]>`, `RowMail.message.id` and `.kind` (rebuild task 04) · chat events `mailTakenIn { sessionId, ids, turn }`, `agentEvent`, `turnFinished` · `sessions.addHookHandler(name, handler)`
Produces:  `isMailOnlyTurn(sessionId: string): boolean` on `ChatMainExports` in `src/plugins/chat/contract.ts`
           `export const COMPLETION_CHECK_HOOK = 'managers.completionCheck'` in `src/plugins/managers/main/completion-check.ts`
           `export function createCompletionCheck(deps: CompletionCheckDeps): { note(sessionId: string, event: CompletionCheckEvent): void; forget(sessionId: string): void; handler: HookHandler }` with `CompletionCheckDeps { isManager(rowId: string): boolean; isMailOnlyTurn(sessionId: string): boolean; messagesOf(rowId: string, until: number): Promise<readonly RowMail[]>; now(): number }`
Decisions:
- `isMailOnlyTurn(sessionId)` returns `tookInMailOnly(session.slots.entries(), session.lastFinishedEntryId)` for a held
  session, `false` for an unknown one — the same read `readTurnEnd` makes at turn end, made mid-turn.
- The tracker follows `src/plugins/workflow/main/turn-work.ts`: per session, from one `turnFinished` (idle) to the
  next, it keeps the mail ids taken in (`chat.mailTakenIn`) and whether the main agent started a `tell_user` or
  `ask_round` call (`chat.agentEvent`, not replayed, `toolStarted` with `agentId === MAIN_AGENT_ID` and `appTool` in
  `{TELL_USER, 'ask_round'}`). `turnFinished` clears the session whatever its `how` (`'idle'` or `'rested'`), and
  `forget` drops it on `sessions.closed`, `sessions.ended`, `chat.sessionClosed` and `chat.sessionCleared`, wired beside
  `reportsForget` in `start.ts`.
- The handler, for request `{ mode: 'stop' }`, answers `{ remind: false }` unless all hold: the session is a real
  manager (`isRealManager`); `chat.isMailOnlyTurn(session.id)`; no `tell_user` or `ask_round` was started; and at least
  one taken-in id matches a `row.message.id` from `messagesOf(session.id, deps.now())` whose `row.message.kind` is
  `result` or `worker-stopped`. Other turn-starting kinds stay out on purpose: `worker-ended` follows every close the
  manager makes itself, so it would remind after each one; `blocker`, `question`, `handoff`, `worker-stalled` and
  `build-finished` ask the manager to act, and the manager rule covers telling the user then. Then it answers `{ remind: true, text: <the reminder text pinned in plan.md> }`. Any other `mode`
  answers `{ remind: false }`. A rejected `messagesOf` answers `{ remind: false }`: a missed reminder costs less than a
  stray one.
- Registered in `start.ts` with `sessions.addHookHandler(COMPLETION_CHECK_HOOK, check.handler)`, the tracker fed from
  the chat events there, both disposed with the plugin.
GIVEN a manager's mail-only turn that took in a `result` and started no tell_user or ask_round WHEN the handler gets `{mode:'stop'}` THEN it answers remind true with the pinned text
GIVEN the same turn after a tell_user started WHEN the handler runs THEN remind false
GIVEN the same turn after an ask_round started WHEN the handler runs THEN remind false
GIVEN a mail-only turn that took in only a `progress` message WHEN the handler runs THEN remind false
GIVEN a turn the user's message started (not mail-only) that took in a `result` WHEN the handler runs THEN remind false
GIVEN a non-manager row WHEN the handler runs THEN remind false
GIVEN a manager turn that took in a `worker-stopped` event WHEN the handler runs THEN remind true
GIVEN `turnFinished` idle after a reminded turn WHEN the next turn's handler runs with nothing taken in THEN remind false
GIVEN `turnFinished` rested after a turn that took in a `result` WHEN the next mail-only turn takes in only a `progress` message THEN remind false
GIVEN a manager turn that took in a `result` WHEN `messagesOf` rejects THEN remind false
GIVEN taken-in ids that match no message, or only a `worker-ended` one, WHEN the handler runs THEN remind false
GIVEN a request with `mode: 'other'` WHEN the handler runs THEN remind false
Tests:     `completion-check.test.ts`, one `it.each` table over the twelve cases above with fakes for the deps; `chat-sessions.test.ts` rows for `isMailOnlyTurn` on a mail-only running turn with an entry after its first message (true), a user-started one (false) and an unknown session (false); a `chat/main/start.test.ts` row that the exports carry `isMailOnlyTurn`
Done when: `npm test -- src/plugins/managers src/plugins/chat` passes; `npm run lint` passes
Commit:    one commit for the group

## Proof

Commit a37ea7a8f · proof: diff read: COMPLETION_CHECK_HOOK, createCompletionCheck with the four pinned deps, isMailOnlyTurn on ChatMainExports; wave typecheck and lint passed · concerns: managers start.test.ts changed outside Files (fakes needed addHookHandler); 'ask_round' literal where AGENTS.md prefers turnRoleOf (forms constant not importable from managers); rejected messagesOf logs nothing (deps carry no log); assumes the Stop hook is answered before chat's turnFinished clears the turn — unproved until the live session; AGENTS.md chat main exports list lacks isMailOnlyTurn (task 07)
