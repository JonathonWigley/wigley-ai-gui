# 01 — Chat message-tool seam

Status: done
Type: Task
Rung: hard · adds the `addMessageTool` seam that 04 consumes and changes the hidden-turn rule
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/chat/mail-turns.ts` · modify `src/plugins/chat/page/entry-list.ts` · modify `src/plugins/chat/page/chat-view.ts` · modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/page/start.ts` · modify each full `ChatPageExports` fake `npm run typecheck` names · test `src/plugins/chat/mail-turns.test.ts` · test `src/plugins/chat/page/entry-list.test.ts` · test `src/plugins/chat/page/start.test.ts`
Consumes:  `mailTurnEntryIds(entries)` and `shownEntry` as `messaging-rebuild` task 10 leaves them
Produces:  `addMessageTool(toolName: string): Disposable` on `ChatPageExports` in `src/plugins/chat/contract.ts`
           `mailTurnEntryIds(entries: readonly ChatEntry[], shownAnyway?: (entry: ChatEntry) => boolean): ReadonlySet<string>` in `src/plugins/chat/mail-turns.ts`
           `shownEntry(entry: ChatEntry, chatOnly: boolean, isMessageTool: (entry: ChatEntry) => boolean): ChatEntry | null` (predicate required)
           `EntryListDeps.isMessageTool: (entry: ChatEntry) => boolean` and `EntryList.messageToolsChanged(): void` (rebuilds from the list's last entries) in `src/plugins/chat/page/entry-list.ts`
Decisions:
- A registered tool's call is a **message tool entry**: `kind === 'tool'`, `agentId === MAIN_AGENT_ID`, `name` in the
  registry, `input` an object whose `text` is a non-blank string, and `result` null or not `isError` (a refused call,
  such as `tell_user` from a non-manager, stays a step). Chat knows no tool by name: the registry is
  filled only through `addMessageTool` (AGENTS.md Intent: a closed list is a registration waiting to happen).
- `mailTurnEntryIds` skips (never hides) an entry for which `shownAnyway(entry)` is true, beside the existing
  error-notice skip. Main's callers (`tookInMailOnly`, `mailTurnReply`) are unchanged: a tool call after the turn's
  first message does not make the turn agent-started, and `mailTurnReply` reads assistant text only, so the Messages
  reply keeper (rebuild task 09) never shows the `tell_user` text.
- The registry in `chat/page/start.ts` counts registrations per name: a name stays registered until its last
  registration is disposed. `chat-view.ts` passes the registry's predicate as `EntryListDeps.isMessageTool` and, on a
  registry change, calls `messageToolsChanged()` on each open list.
- `entry-list.ts` passes `isMessageTool` into `leftOutTurnIdsOf` → `mailTurnEntryIds`, and `shownEntry` turns a
  message tool entry into `{ kind: 'assistant', id: entry.id, at: entry.at, agentId:
  entry.agentId, text: <input.text trimmed>, streaming: false, raw: entry.raw }`; while `input.text` is not yet a
  non-blank string the entry stays a step as today. Same id, so the slot is stable; the shown entry is an assistant
  entry, so `isInTranscript` keeps it in the transcript whatever the layout does with steps. This holds on every row,
  chat-only or not, so a `tell_user` in a user-started turn draws once as a message, not as a step.
- A registration or disposal rebuilds the open lists (the hidden set and shown entries change).
- The activity dock (`chat/page/working-turn.ts` `dockSteps`) leaves a message tool entry out of its steps through
  the same rule (`messageToolText`, in `chat/page/message-tools.ts`), so its steps match a result's step count: a
  message-tool call is a message, not a step, everywhere.
GIVEN a mail-only turn holding [user mail, assistant "x", tool tell_user {text:"Done"}, assistant "y"] WHEN `mailTurnEntryIds` runs with the message-tool predicate THEN every id but the tell_user entry's is hidden
GIVEN the same entries with no predicate WHEN it runs THEN all four ids are hidden (today's behaviour)
GIVEN a registered tell_user tool entry with text "Done" WHEN `shownEntry` runs THEN it returns an assistant entry with text "Done" and the tool entry's id
GIVEN a tell_user tool entry whose input has no text yet WHEN `shownEntry` runs THEN the entry is returned unchanged
GIVEN an unregistered tool entry WHEN `shownEntry` runs THEN it is returned unchanged
GIVEN a registered tell_user tool entry whose result has `isError: true` WHEN `shownEntry` runs THEN it is returned unchanged
GIVEN an open list drawing a tell_user entry as a step WHEN `addMessageTool` registers it and `messageToolsChanged` runs THEN that id's slot draws an assistant entry; WHEN the registration is disposed THEN it draws a step again
GIVEN a name registered twice WHEN one registration is disposed THEN the name is still registered
Tests:     rows added to the existing tables in `mail-turns.test.ts` (`mailTurnEntryIds`) and `entry-list.test.ts` (`shownEntry`, and the rebuild row through `createEntryList`), and a `chat/page/start.test.ts` row for the registry count
Done when: `npm test -- src/plugins/chat` passes; `npm run lint` passes
Commit:    one commit for the group

## Proof

Commit 83bf34248 · proof: diff read: addMessageTool on ChatPageExports, mailTurnEntryIds shownAnyway, EntryListDeps.isMessageTool present; wave typecheck passed, lint clean after oxfmt (e8e03f147) · concerns: chat-view.test.ts changed outside Files (deps fake needs messageTools); a converted tell_user no longer counts in a result entry's step count; nothing run by the worker
