# 03 — Launch title on start_session

Status: not started
Type: Task
Rung: standard · default
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/main/start.ts` · modify `src/plugins/chat/main/start-session-tool.ts` · modify `src/plugins/chat/main/chat-sessions.ts` · test `src/plugins/chat/main/start-session-tool.test.ts` · test `src/plugins/chat/main/chat-sessions.test.ts`
Trees:     wigley-ai-gui@main
Consumes:  `titleProblem(title, maxLength)` in `src/plugins/sessions/session-title.ts` (exists)
Produces:  `title` argument on `start_session`; `title?: string` on `LaunchRequest`
Decisions: the manager names a short title on the start call, the worker naming itself when none is given (form 1, item 3) · the launch title takes the `agent` source (plan § Design Overview, settled)

What changes:

- `start_session` gains optional `title`: "A 2 to 4 word heading for the new session's row, under the session-title
  length setting. Given, the session starts with that title and is not told to name itself." A title the title rule
  refuses fails the call with that rule's text, before launch.
- `LaunchRequest.title`: the launch sets the row's title with source `agent` before the first process start.
- The global name-yourself text (`SESSION_TITLE_INSTRUCTION`, `chat/main/start.ts`) is left out of the instructions of
  a row titled at launch, at every process start of that row. A row whose title came from the user or the first
  message keeps it, as today.

GIVEN start_session with title "Worker Start Packet" WHEN the session launches THEN its row title is "Worker Start Packet" with source agent and its instructions hold no name-yourself text
GIVEN start_session with a title past the length setting WHEN called THEN it fails naming the limit and launches nothing
GIVEN start_session with no title WHEN the session launches THEN its instructions hold the name-yourself text as today

Tests:     `start-session-tool.test.ts` — rows: valid title passed through, over-long title refused, absent title
           `chat-sessions.test.ts` — a launch with title sets the agent title and omits the name-yourself text; without, it keeps it
Done when: `npm run typecheck` passes; the test gate runs the tests above
Commit:    one commit for the group
