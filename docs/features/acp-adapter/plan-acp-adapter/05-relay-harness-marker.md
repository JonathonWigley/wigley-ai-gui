# 05 — Relay harness marker

Status: not started
Type: Task
Rung: deep · crosses the relay (Python) and the app through the hello and the offline calls file, a data format both sides read
Wave: 2 · Depends on: 01 (both modify `claude-launch.ts`), 02 (both edit `src/plugins/claude-code/main/claude-code-harness.ts`)
Plan: [plan.md](plan.md)

Spec: `docs/features/acp-adapter/design.md` § The app's tools in an ACP session and § Claude assumptions outside the
adapters. Read `agent-plugin/scripts/relay/README.md` § Hello and § Calls file first (Mandatory Reads). The README and
the app's side change in the same commit (`AGENTS.md`, the relay paragraph).

Files:
- modify `agent-plugin/scripts/relay/relay.py` (`hello_from_env`, about line 134; `_log_offline_call`, about line 594)
- modify `agent-plugin/scripts/relay/README.md` (§ Hello, about line 636; § Calls file, about line 801; the
  `tool_use_id` paragraph, about line 436)
- test `agent-plugin/scripts/relay/tests/test_relay.py` (`HelloTests`, about line 241; the offline tests, about line
  1110 and 1213)
- modify `src/shared/session-env.ts`
- modify `src/plugins/claude-code/main/claude-launch.ts`
- modify `src/plugins/claude-code/main/claude-code-harness.ts` (the `CLAUDE_HARNESS_ID` line only, about line 114)
- test `src/plugins/claude-code/main/claude-launch.test.ts`
- modify `src/plugins/sessions/main/offline-calls.ts`
- modify `src/plugins/sessions/main/session-list.ts` (`SessionListDeps`, `replayCall`, about line 1158)
- modify `src/plugins/sessions/main/start.ts` (the `createSessionList` deps)
- test `src/plugins/sessions/main/offline-calls.test.ts`
- test `src/plugins/sessions/main/session-list.test.ts`

Bookkeeping:
- `CHANGELOG.md` under `## Unreleased`, `### Changed`: `- The \`auri\` relay names a session's agent from \`WIGLEY_AGENT_HARNESS\`, which every app-started session sets, and its offline calls file keeps each call's whole \`_meta\`, so a replayed call finds its tool-use id under any agent.`

Consumes: `harnessToolUseId(harnesses, info, meta)` (tree: `src/plugins/sessions/main/start.ts`, about line 104) ·
`AgentHarness.toolUseIdOf` (tree: `src/contracts/agent.ts`, about line 622) · `SESSION_ROW_ENV`, `NESTED_SESSION_ENV`,
`SESSION_IDENTITY_ENV` (tree: `src/shared/session-env.ts`) · `CLAUDE_HARNESS_ID` (tree:
`claude-code-harness.ts`, about line 114; this task moves it)

Produces:
- `export const AGENT_HARNESS_ENV = 'WIGLEY_AGENT_HARNESS';` in `src/shared/session-env.ts` — task 12's ACP launch
  sets it in the relay's env array.
- `export const CLAUDE_HARNESS_ID = 'claude';` in `src/plugins/claude-code/main/claude-launch.ts` (moved from
  `claude-code-harness.ts`, which imports it from there).
- `export interface OfflineCall { tool: string; arguments: unknown; meta: Readonly<Record<string, unknown>> | null; at: number; replay: boolean; }` in `src/plugins/sessions/main/offline-calls.ts` (`toolUseId` replaced by `meta`).
- `SessionListDeps.toolUseIdOf(info: SessionInfo, meta: Readonly<Record<string, unknown>> | null): string | null` in
  `src/plugins/sessions/main/session-list.ts`.
- The calls-file line `{"tool", "arguments", "meta", "at", "replay"}` (README § Calls file) — the relay writes it, the
  app reads it.

## What changes

1. **Relay hello** (`hello_from_env`): `harness` is `env.get("WIGLEY_AGENT_HARNESS")` when it is a non-empty string,
   else `"claude"` when `CLAUDECODE` is `"1"`, else `"codex"`. The rest of the hello is unchanged; in particular
   `is_codex_outside_the_app` still compares the result with `"codex"`. Update the docstring to name the new first
   check.
2. **Offline calls file** (`_log_offline_call`): the line holds `"meta"` in place of `"toolUseId"`: the call's
   `params["_meta"]` as received when it is a dict, else `null`. The relay reads no key inside it. Key order:
   `tool`, `arguments`, `meta`, `at`, `replay`.
3. **App reads the line** (`offline-calls.ts` `parseCallLine`): `meta` is read when it is a JSON object; a line whose
   `meta` is absent or `null` reads as `meta: null`; any other `meta` makes the line unread with the reason
   `meta is not an object or null`. The `toolUseId` check and field go. `OfflineCall`'s comment names `meta` as the
   call's `_meta` as the host sent it.
4. **Replay** (`session-list.ts` `replayCall`): the route's `ToolCallContext.toolUseId` is
   `deps.toolUseIdOf(entry.session.info, call.meta)`. `sessions/main/start.ts` passes
   `toolUseIdOf: (info, meta) => harnessToolUseId(api.services.agentHarnesses, info, meta)`, the same lookup a live
   call makes.
5. **Session env** (`session-env.ts`): add `AGENT_HARNESS_ENV` with a comment: the harness id an app-started session's
   relay names in its hello. Add it to `SESSION_IDENTITY_ENV` (a run without it acts as the user).
6. **Claude launch** (`claude-launch.ts`): move `CLAUDE_HARNESS_ID` here; `claude-code-harness.ts` imports it and
   keeps exporting nothing new (no other file imports it today). Add `AGENT_HARNESS_ENV` to `APP_LAUNCH_ENV`, so
   `claudeUnsetEnv` drops an inherited value from every `claude` run. `claudeLaunch` sets
   `launchEnv[AGENT_HARNESS_ENV] = CLAUDE_HARNESS_ID` beside `SESSION_ROW_ENV`. `claudeSpawn` builds a live start and a
   prepared run from `claudeLaunch`, so both carry it. Update `claudeLaunch`'s comment to name the variable.
7. **README**:
   - § Hello: `harness` is `WIGLEY_AGENT_HARNESS` when set, else `claude` when `CLAUDECODE` is `1`, else `codex`; the
     app sets `WIGLEY_AGENT_HARNESS` for every session it starts.
   - § Calls file: the line shape `{"tool": "<name>", "arguments": {…}, "meta": {…} | null, "at": <epoch ms>, "replay": <bool>}`;
     `meta` is the call's `params._meta` as received, `null` when it is absent or not an object; the app reads the
     tool-use id from it through the session's harness (`claudecode/toolUseId` for Claude, the key a dialect names for
     an ACP agent, `auri/toolCallId` for Auri).
   - The `tool_use_id` paragraph (about line 436): the id is the one the session's harness reads from the request's
     `_meta` (Claude's `claudecode/toolUseId`), or `null`.

## Decisions

- The calls file keeps the whole `_meta`, and the app reads the id through the harness: the relay stays free of any
  harness's key, and an ACP harness's `toolUseIdOf` (`auri/toolCallId`) works with no relay change.
- No compatibility with the old `toolUseId` line: the relay and the app ship together, and a line without `meta`
  still replays (with no tool-use id).
- `CLAUDE_HARNESS_ID` moves to `claude-launch.ts` so the launch reads it without an import cycle
  (`claude-code-harness.ts` already imports `claude-launch.ts`). That one-line edit of `claude-code-harness.ts` is why
  this task waits for 02, which rewrites that file.
- The fake harness (`src/shared/fake-agent-harness.ts`) does not set the variable: it starts no relay.

## GIVEN / WHEN / THEN

- GIVEN `WIGLEY_AGENT_HARNESS=auri` and `CLAUDECODE=1` WHEN the relay builds its hello THEN `harness` is `auri`.
- GIVEN offline mode and a call whose `_meta` is `{"auri/toolCallId": "tc-1"}` WHEN the relay answers it THEN the line's
  `meta` is `{"auri/toolCallId": "tc-1"}`.
- GIVEN a replayed line with `meta` `{"claudecode/toolUseId": "toolu_sub"}` on a Claude row WHEN `replayCall` routes it
  THEN the guards see `toolUseId: 'toolu_sub'`.
- GIVEN any Claude session launch, live or prepared WHEN the spec is built THEN its env holds
  `WIGLEY_AGENT_HARNESS: 'claude'`.

## Tests

`test_relay.py`:

- `HelloTests.test_hello_harness_by_environment` (rows, `subTest`): `{"WIGLEY_AGENT_HARNESS": "auri"}` → `auri`;
  `{"WIGLEY_AGENT_HARNESS": "auri", "CLAUDECODE": "1"}` → `auri`; `{"WIGLEY_AGENT_HARNESS": "", "CLAUDECODE": "1"}` →
  `claude`; `{"CLAUDECODE": "1"}` → `claude`; `{}` → `codex`.
- `test_hello_session_id_by_host`: add the row `({"WIGLEY_AGENT_HARNESS": "auri", "WIGLEY_SESSION_ROW": "row-4"},
  "codex-dd", None)`.
- `test_a_call_with_no_app_gets_the_tables_answer_and_a_calls_line_without_a_start`: each expected line holds `meta`
  in place of `toolUseId`: `{"claudecode/toolUseId": "toolu_1"}` for the first row, `None` where the call sends no
  `_meta`, `{"claudecode/toolUseId": 5}` for the row that sends a number (kept as sent). Add a row whose `_meta` is
  `{"auri/toolCallId": "tc-1"}` → `meta` `{"auri/toolCallId": "tc-1"}`, and one whose `_meta` is `"x"` → `meta` `None`.
- `test_a_call_waiting_when_the_app_goes_gets_the_tables_answer_after_the_wait`: the logged line holds
  `"meta": {"claudecode/toolUseId": "toolu_7"}`.

`offline-calls.test.ts`: the `line` helper writes `meta: { 'claudecode/toolUseId': 'toolu_<tool>' }` in place of
`toolUseId`. Add to the `routes each replayable line …` table: `a line whose meta is a string` → that line not read
(log `offline call line 1 of <ID> not read`). Rename `routes a line with no arguments with {} …` to
`routes a line with no arguments or meta with {} and null`: `line('a', { arguments: undefined, meta: undefined, at: 7 })`
routes `{ tool: 'a', arguments: {}, meta: null, at: 7, replay: true }`.

`session-list.test.ts`: `replayCall routes through every guard with the line's toolUseId` keeps its name; its `call`
holds `meta: { 'claudecode/toolUseId': 'toolu_sub' }`, and `setUp` gives `toolUseIdOf: (info, meta) =>` the
`claudecode/toolUseId` string of `meta` when `info.harness === 'claude'`, else null. Assertions stay. Add
`replayCall_HarnessReadsNoId_RoutesWithNullToolUseId`: a row whose harness is `auri` → the guard sees `toolUseId: null`.

`claude-launch.test.ts`:

- `claudeLaunch_NewSession_PinnedArgsAndProfileEnv` and `claudeLaunch_NestedSessionEnv_StripsListedNamesOnly`: the
  expected `env` gains `WIGLEY_AGENT_HARNESS: 'claude'`.
- `claudeLaunch_InheritedAgentHarness_IsReplaced`: env `{ WIGLEY_AGENT_HARNESS: 'auri' }` → `launch.env.WIGLEY_AGENT_HARNESS`
  is `claude`, and `launch.unsetEnv` holds `WIGLEY_AGENT_HARNESS`.
- `claudeSpawn_Request_IsTheLaunchUnderTheProcessId`: `spawn.env` is
  `{ HOME: '/h', WIGLEY_SESSION_ROW: 'row-1', WIGLEY_AGENT_HARNESS: 'claude' }`.
- The unset-names test (about line 421) lists `WIGLEY_AGENT_HARNESS` beside `WIGLEY_SESSION_ROW`.

## Done when

`npm run typecheck`, `npm run lint`, the Vitest tests above and `python3 -m unittest discover` run in
`agent-plugin/scripts/relay/` (README § the test suite) pass. `grep -n "claudecode/toolUseId" agent-plugin/scripts/relay/relay.py` finds nothing.

## Deferred to 16

- None that a run can show: no ACP agent launches the relay yet (the fake agent never reads `mcpServers`, and Auri
  ignores them until its MCP stage). Task 16 names it in one `Not checked:` line; the tests above are the proof.

## Commit

One commit for the group: relay, README, app side, tests and the CHANGELOG line together.

## Proof
