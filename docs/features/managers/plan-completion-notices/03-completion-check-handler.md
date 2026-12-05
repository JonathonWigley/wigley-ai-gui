# 03 — Completion-check handler

Status: not started
Type: Task
Rung: deep · crosses chat turn lifecycle, mailbox receipts and the hook relay
Wave: 2 · Depends on: 01 (both list `src/plugins/chat/contract.ts`), 02
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/completion-check.ts` · test `src/plugins/managers/main/completion-check.test.ts` · modify `src/plugins/managers/main/start.ts` · modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/main/chat-sessions.ts` · modify chat main's exports builder (where `ChatMainExports` is assembled, beside `readTurnEnd`'s caller) · test `src/plugins/chat/main/chat-sessions.test.ts`
Consumes:  `TELL_USER` ← 02 · `tookInMailOnly(entries, sinceId)` (rebuild task 10) · `MailboxMainExports.messagesOf(rowId, until)` and `MailMessage.kind` (rebuild task 04) · chat events `mailTakenIn { sessionId, ids, turn }`, `agentEvent`, `turnFinished` · `sessions.addHookHandler(name, handler)`
Produces:  `isMailOnlyTurn(sessionId: string): boolean` on `ChatMainExports` in `src/plugins/chat/contract.ts`
           `export const COMPLETION_CHECK_HOOK = 'managers.completionCheck'` in `src/plugins/managers/main/completion-check.ts`
           `export function createCompletionCheck(deps: CompletionCheckDeps): { note(sessionId: string, event: CompletionCheckEvent): void; handler: HookHandler }`
Decisions:
- `isMailOnlyTurn(sessionId)` returns `tookInMailOnly(session.slots.entries(), session.lastFinishedEntryId)` for a held
  session, `false` for an unknown one — the same read `readTurnEnd` makes at turn end, made mid-turn.
- The tracker follows `src/plugins/workflow/main/turn-work.ts`: per session, from one `turnFinished` (idle) to the
  next, it keeps the mail ids taken in (`chat.mailTakenIn`) and whether the main agent started a `tell_user` or
  `ask_round` call (`chat.agentEvent`, not replayed, `toolStarted` with `agentId === MAIN_AGENT_ID` and `appTool` in
  `{TELL_USER, 'ask_round'}`). `turnFinished` with `how: 'idle'` clears the session.
- The handler, for request `{ mode: 'stop' }`, answers `{ remind: false }` unless all hold: the session is a real
  manager (`isRealManager`); `chat.isMailOnlyTurn(session.id)`; no `tell_user` or `ask_round` was started; and at least
  one taken-in id resolves (through `messagesOf(session.id)`) to a message whose `kind` is `result` or
  `worker-stopped`. Then it answers `{ remind: true, text: <the reminder text pinned in plan.md> }`. Any other `mode`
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
Tests:     `completion-check.test.ts`, one `it.each` table over the eight cases above with fakes for chat, mailbox and isManager; a `chat-sessions.test.ts` row for `isMailOnlyTurn` on a mail-only running turn and a user-started one
Done when: `npm test -- src/plugins/managers src/plugins/chat` passes; `npm run lint` passes
Commit:    one commit for the group

## Proof
