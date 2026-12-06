# 02 — The tell_user tool

Status: done
Type: Task
Rung: standard · follows `src/plugins/managers/main/move-on-tool.ts` and `rules-tool.ts`; every choice is pinned
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/contract.ts` · create `src/plugins/managers/main/tell-user-tool.ts` · test `src/plugins/managers/main/tell-user-tool.test.ts` · modify `src/plugins/managers/main/start.ts` · modify `CHANGELOG.md` · modify `scripts/readme-coverage.test.mts`
Consumes:  `sessions.contributeTools`, `sessions.mark(sessionId, { text, action })`, `sessions.label(sessionId)`, `textResult`, `errorResult` (existing, `src/plugins/sessions/contract.ts`)
Produces:  `export const TELL_USER = 'tell_user'` in `src/plugins/managers/contract.ts` (the page imports it too, and
           the layer rules bar page→main; `tell-user-tool.ts` imports it and re-exports nothing)
           `export const TELL_USER_TOOLS: ToolDefinition[]` in `src/plugins/managers/main/tell-user-tool.ts`
           `export function createTellUserTool(deps: TellUserToolDeps): (session: AgentSession) => ToolSession` with `TellUserToolDeps { isManager(rowId: string): boolean; mark(rowId: string): void }`
Decisions:
- Input schema: `{ type: 'object', additionalProperties: false, required: ['text'], properties: { text: { type: 'string', description: 'Markdown the user reads in your chat as your own message: what finished, or the major update, and what the user owes next (an app install, a push, a review).' } } }`.
- Description (verbatim): `Tells the user, in your own chat, that work they asked for is finished or took a major turn (failed, stopped for good, scope changed), with what they owe next. The text draws as your own message even in a turn only worker messages started, and marks your row. Send one per item; no status or start notices. Only a manager session's main agent may call it.`
- A non-manager caller gets `errorResult('tell_user is for a manager session: this session is not one.')`; a blank
  `text` (missing, not a string, or whitespace) gets `errorResult('text must be non-blank markdown')`. On success it
  calls `deps.mark(session.id)` and returns `textResult('Shown in the user\'s chat.')`.
- Wiring in `start.ts` beside `MOVE_ON_TOOLS`: `sessions.contributeTools(TELL_USER_TOOLS, createTellUserTool({ isManager: isRealManager, mark: (rowId) => sessions.mark(rowId, { text: \`Message from ${sessions.label(rowId) ?? 'a manager'}\`, action: 'read it' }) }), { mainAgentOnly: true, turnRoles: { [TELL_USER]: 'reports' } })`. `sessions.mark` already does nothing for the selected row, which is the user's answer (dot and toast, no system notification). Its existing exception stands: with no row selected, or the manager's row released under 30 s ago (`RESELECT_WINDOW_MS`), the mark selects the manager's row, since the user is on no other row.
- `TELL_USER_TOOLS` names the tool with one `name: TELL_USER,` line, as `move-on-tool.ts` writes `name: MOVE_ON,`: the
  readme-coverage scan counts tools by that line.
- `CHANGELOG.md` under `## Unreleased` › `### Added`, one line (task 07 adds the hook's line):
  `- A manager tells you in its own chat when work you asked for is finished or takes a major turn, even when only a worker woke it, through the new \`tell_user\` tool; its row gets the dot and toast.`
- `scripts/readme-coverage.test.mts`: raise the contributed-tools count pin by one.
GIVEN a manager main agent WHEN it calls tell_user with text "Done" THEN the result is the success text and mark ran once with its row id
GIVEN a non-manager WHEN it calls tell_user THEN it gets the not-a-manager error and mark never runs
GIVEN a manager WHEN it calls tell_user with text "  " THEN it gets the blank-text error and mark never runs
GIVEN a manager row labelled "Work Harness" WHEN the contributed tool succeeds THEN `sessions.mark` got `{ text: 'Message from Work Harness', action: 'read it' }`
GIVEN a manager row with no label WHEN it succeeds THEN the mark text is `Message from a manager`
Tests:     `tell-user-tool.test.ts`, one `it.each` table over the first three cases, built like `move-on-tool.test.ts`; in `managers/main/start.test.ts` add `'tell_user'` to the existing `it.each(['set_worker_rules', 'move_on'])` table that pins `{ mainAgentOnly: true, turnRoles: { [name]: 'reports' } }`, and a two-row table for the mark text
Done when: `npm test -- src/plugins/managers scripts/readme-coverage` passes; `npm run lint` passes
Commit:    one commit for the group

## Proof

Commit 07042293f · proof: diff read: TELL_USER in managers contract, createTellUserTool contributed mainAgentOnly with turnRoles reports; wave typecheck passed · concerns: start.test.ts fake sessions gained mark/label stubs; nothing run by the worker
