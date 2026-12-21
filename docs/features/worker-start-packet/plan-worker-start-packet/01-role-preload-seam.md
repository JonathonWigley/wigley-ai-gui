# 01 — Role preload seam: role.json to the session's tools/list

Status: not started
Type: Task
Rung: hard · adds the harness method and the sessions registration other plugins consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/contracts/agent.ts` · modify `src/plugins/claude-code/main/claude-code-harness.ts` · modify `src/plugins/sessions/contract.ts` · modify `src/plugins/sessions/main/mcp/mcp-server.ts` · modify `src/plugins/sessions/main/start.ts` · modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/main/roles.ts` · modify `src/plugins/chat/main/start.ts` · test `src/plugins/sessions/main/mcp/mcp-server.test.ts` · test `src/plugins/chat/main/roles.test.ts` · test `src/plugins/claude-code/main/claude-code-harness.test.ts`
Trees:     wigley-ai-gui@main
Consumes:  none
Produces:  `preloadToolMeta?(): Readonly<Record<string, unknown>>` on `AgentHarness` in `src/contracts/agent.ts`
           `addToolPreload(source: (session: AgentSession) => readonly string[]): Disposable` on `SessionsMainExports` in `src/plugins/sessions/contract.ts`
           `preloadTools: readonly string[]` on `RoleEntry` in `src/plugins/chat/contract.ts`
Decisions: each role declares its preloaded tools in the roles folder (form 1, item 4) · harness-neutral `role.json`, the mark owned by the claude-code harness (plan § Design Overview, settled) · sessions learns the list through a registration chat makes, so sessions never reads chat (app `AGENTS.md` § Intent, everything is a registration)

What changes:

- `AgentHarness.preloadToolMeta` (optional): the `_meta` object a tool list entry carries to make the harness load
  that tool up front. The claude-code harness returns `{ "anthropic/alwaysLoad": true }`; the doc comment cites
  Claude Code's MCP docs ("Exempt a server from deferral"). No other harness implements it.
- `SessionsMainExports.addToolPreload`: a plugin registers a source that names, for one session, the bare tool names
  to preload. The MCP server's `tools/list` handler, per connection, unions every source's names for that
  connection's session and adds the session's harness's `preloadToolMeta()` as `_meta` on each listed tool it holds.
  A session whose harness has no `preloadToolMeta`, or no source names, gets today's list unchanged. A source that
  throws is logged and counts as none. The relay's offline `tools.json` stays unmarked: a worker start always has
  the app connected.
- `serveMcp` takes what it needs to resolve the session's harness and sources (the `session` it already gets carries
  `session.info`); `harnessToolUseId` in `sessions/main/start.ts` shows how the harness is reached from `info`.
- chat's roles reader reads `<role folder>/role.json` beside `rules.md`: `{ "preloadTools": string[] }`. A missing
  file means `[]`; malformed JSON or a wrong shape is logged once per read and means `[]`. chat registers a source
  with `addToolPreload` that returns the row's role's `preloadTools` (the row's current role, read from the roles
  catalog it already refreshes at launch). A name no contributed tool has is ignored by the MCP server and logged
  once per list.

GIVEN a session whose role's `role.json` lists `ask_round` and whose harness is claude-code WHEN `tools/list` runs THEN the `ask_round` entry carries `_meta: {"anthropic/alwaysLoad": true}` and no other entry carries `_meta`
GIVEN the same role WHEN the session's harness has no `preloadToolMeta` THEN no entry carries `_meta`
GIVEN a role folder with no `role.json` WHEN the catalog reads it THEN its `preloadTools` is `[]`
GIVEN a `role.json` holding `{"preloadTools": "ask_round"}` WHEN the catalog reads it THEN `preloadTools` is `[]` and one log line names the file

Tests:     `mcp-server.test.ts` — rows: preloaded tool marked · harness without the method leaves the list unchanged · unknown name ignored and logged · a throwing source counts as none
           `roles.test.ts` — rows: missing file, valid list, wrong shape, malformed JSON
           `claude-code-harness.test.ts` — `preloadToolMeta()` equals `{ "anthropic/alwaysLoad": true }`
Done when: `npm run typecheck` passes; the test gate runs the tests above
Commit:    one commit for the group
