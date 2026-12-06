# 04 — Managers page registration

Status: done
Type: Task
Rung: standard · one registration call following the page's other `chat` registrations
Wave: 3 · Depends on: 01, 02, 03 (both list `src/plugins/chat/main/start.ts`)
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/page/start.ts` · test `src/plugins/managers/page/start.test.ts` · modify `src/shared/fake-agent-harness.ts` · test `src/shared/fake-agent-harness.test.ts` · modify `src/plugins/chat/main/start.ts` (drive `start` description)
Consumes:  `ChatPageExports.addMessageTool(toolName)` ← 01 · `TELL_USER` from `src/plugins/managers/contract.ts` ← 02 · `claudePluginToolName` (`src/shared/agent-plugin.ts`)
Produces:  none
Decisions:
- managers page start registers `chat.addMessageTool(claudePluginToolName('auri', 'auri', TELL_USER))` and disposes it
  with the plugin, importing `TELL_USER` from `../contract`.
- No demo step: the managers demo sessions carry no chat entries and the page has no call that seeds one, so the drawn
  message is proved by task 08's drive run.
- The fake harness gains `FAKE_TELL_TEXT = 'fake: tell'`, beside `FAKE_TOOL_TEXT`: a turn whose message contains it
  (a mail turn's text carries the envelope line first, so match by `includes`, after checking how the fake reads a
  mail-started turn's text) emits one main-agent tool entry named `claudePluginToolName('auri', 'auri', 'tell_user')`
  with input `{ text: 'Done' }` and a non-error result, then ends the turn. The drive `start` description names it.
GIVEN the managers page started WHEN chat's message-tool registry is read THEN it holds `mcp__plugin_auri_auri__tell_user`
GIVEN the managers page stopped WHEN the registry is read THEN it no longer holds it
GIVEN a fake session WHEN it is sent a message containing `fake: tell` THEN it emits a tell_user tool entry with input text "Done" and ends the turn
Tests:     a `start.test.ts` row for register and dispose; a `fake-agent-harness.test.ts` row for `fake: tell` beside the `fake: tool` row
Done when: `npm test -- src/plugins/managers src/shared/fake-agent-harness` passes; `npm run lint` passes
Commit:    one commit for the group

## Proof

Commit 8f4461de8 · proof: diff read: managers page registers addMessageTool(mcp__plugin_auri_auri__tell_user), fake harness FAKE_TELL_TEXT turn; wave typecheck and lint passed · concerns: fake harness comment above FAKE_TELL_TEXT says it tells the manager (handed to 07); tell entry summary 'Done' assumes toolSummary's first-string fallback; drawn message proved only by 08
