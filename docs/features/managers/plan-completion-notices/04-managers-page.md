# 04 — Managers page registration and demo step

Status: not started
Type: Task
Rung: standard · one registration call and a demo step following the existing managers demo steps
Wave: 2 · Depends on: 01, 02
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/page/start.ts` · modify `src/plugins/managers/page/demo-steps.ts` · test `src/plugins/managers/page/start.test.ts` · test `src/plugins/managers/page/demo-steps.test.ts`
Consumes:  `ChatPageExports.addMessageTool(toolName)` ← 01 · `TELL_USER` ← 02 · `claudePluginToolName` (`src/shared/agent-plugin.ts`)
Produces:  none
Decisions:
- managers page start registers `chat.addMessageTool(claudePluginToolName('auri', 'auri', TELL_USER))` and disposes it
  with the plugin. Import `TELL_USER` from `../main/tell-user-tool` only if the layer check allows a page→main import of
  a constant; otherwise move `TELL_USER` to `src/plugins/managers/contract.ts` and import it from there in both parts
  (the layer check, `npm run lint`, decides).
- The managers demo step that shows a manager's chat gains one `tell_user` tool entry after a hidden worker message,
  with text `Manager handoff is done and merged to main. **Your move:** install the app.`, so the demo shows a plain
  message in the manager's chat. Follow the existing step's sample-entry shape; add no new step unless none shows a
  manager's chat, in which case add one named `manager tells you`.
GIVEN the managers page started WHEN chat's message-tool registry is read THEN it holds `mcp__plugin_auri_auri__tell_user`
GIVEN the managers page stopped WHEN the registry is read THEN it no longer holds it
Tests:     a `start.test.ts` row for register and dispose; the demo-steps test row that its steps build without throwing
Done when: `npm test -- src/plugins/managers` passes; `npm run selftest -- --plugin demo` passes; `npm run lint` passes
Commit:    one commit for the group

## Proof
