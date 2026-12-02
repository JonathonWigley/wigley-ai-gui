# 02 — Tool turn roles and the reminder-due rule

Status: not started
Type: Task
Rung: hard · adds the `TurnRole` contract and `TurnWork.reminderDue` that 04 and 07 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (wigley-ai-gui):
- modify `src/contracts/agent.ts`
- modify `src/plugins/claude-code/main/stream-decoder.ts`
- test `src/plugins/claude-code/main/stream-decoder.test.ts`
- modify `src/plugins/sessions/contract.ts`
- modify `src/plugins/sessions/main/session-list.ts`
- modify `src/plugins/sessions/main/start.ts`
- test `src/plugins/sessions/main/session-list.test.ts`
- modify `src/plugins/workflow/main/turn-work.ts`
- test `src/plugins/workflow/main/turn-work.test.ts`
- modify `src/plugins/workflow/main/start.ts`
- modify `src/plugins/workflow/plan/plan-capability.ts`
- modify `src/plugins/chatroom/main/start.ts`
- modify `src/plugins/forms/main/tool-contribution.ts`
- modify `src/plugins/forms/main/start.ts`
- modify `src/plugins/primer/main/start.ts`
- modify `src/plugins/audio-picker/main/start.ts`
- modify `src/plugins/chat/main/start.ts`
- modify `src/plugins/managers/main/start.ts`
- modify `src/plugins/backlog/main/start.ts`
- modify `src/plugins/agent-commands/main/start.ts`
- modify `src/plugins/factory/main/start.ts`
- modify `src/plugins/work/main/start.ts`
- modify `src/plugins/practice/main/start.ts`

Consumes: `claudePluginToolName` / `AGENT_PLUGIN_NAME` / `AGENT_SERVER_NAME` in `src/shared/agent-plugin.ts` (exist).

Produces:
- `export type TurnRole = 'work' | 'reports' | 'waitsOnUser';` in `src/plugins/sessions/contract.ts`
- `ContributeToolsOptions.turnRoles?: Readonly<Record<string, Exclude<TurnRole, 'work'>>>` in the same file
- `SessionsMainExports.turnRoleOf(appTool: string): TurnRole` in the same file (`'work'` for a name no live
  contribution marks)
- `toolStarted` gains `appTool?: string` in `src/contracts/agent.ts`: the bare tool name when the host tool is one of
  the app's own (`mcp__plugin_auri_auri__<name>`), absent otherwise
- In `src/plugins/workflow/main/turn-work.ts`:
  - `createTurnWork(deps: { roleOf(appTool: string): TurnRole }): TurnWork`
  - `TurnWork.reminderDue(sessionId: string): boolean`
  - `TurnWork.touchList(sessionId: string): void`

Decisions:
- The Claude adapter builds the prefix once from `claudePluginToolName(AGENT_PLUGIN_NAME, AGENT_SERVER_NAME, '')`
  (or the module's own prefix helper if it has one) and sets `appTool` to the rest of the name. The preview events
  (`chat/main/preview/preview-agent-events.ts`) and `src/shared/fake-agent-harness.ts` set nothing new.
- `turnRoleOf` reads the roles of the contributions live now; a disposed contribution's roles go with it. Two
  contributions naming one tool cannot happen (tool names are already unique per contribution; keep that check).
- Roles per contributor. Every tool not listed stays `work`:

  | Contributor | `reports` | `waitsOnUser` |
  |---|---|---|
  | workflow (`main/start.ts`, `plan/plan-capability.ts`) | `set_workflow_step`, `set_workflow_checklist`, `set_workflow_plan` | — |
  | sessions (`main/start.ts`) | `set_session_title` | — |
  | agent-commands (`main/start.ts`, names in `main/tools.ts`) | `read_state`, `list_commands` | — |
  | factory | `report_factory_step` | — |
  | chatroom | `chatroom_read`, `chatroom_post`, `chatroom_board`, `chatroom_claim`, `chatroom_release` | — |
  | forms | — | `ask_round`, `collect_last_round` |
  | primer | — | `open_primer`, `collect_last_primer` |
  | audio-picker | — | `open_audio_picker`, `collect_last_audio_picker` |
  | chat | `set_headless` | — |
  | managers | `set_worker_rules` | — |
  | backlog | `read_backlog_state` | — |
  | work | `read_work_state`, `report_work_job` | — |
  | practice | `read_practice_state` | — |

  Read each contributor's tool-name constants and use them, never a string literal copy.
- `TurnWork` per session, per turn (reset on `turnStarted`, as today):
  - `didWork`: set by a main-agent `toolStarted` whose role is `work` (no `appTool` → `work`; `appTool` →
    `deps.roleOf(appTool)`).
  - `listTouched`: set by `touchList`.
  - `endsOnUser`: after each main-agent `toolStarted` with a role, true when that role is `waitsOnUser`, else false
    (the last such call decides).
  - `reminderDue = didWork && !listTouched && !endsOnUser`.
  - `worked` keeps its meaning (any main tool call or a main `usage` not right after a compaction): it still drives
    `unclaimedWork` and must not change.
- workflow `main/start.ts` builds `createTurnWork({ roleOf: (tool) => sessions.turnRoleOf(tool) })` and calls
  `turnWork.touchList(sessionId)` where it applies a `checklistReported` signal from the tool (~line 353). Nothing
  reads `reminderDue` yet: 04 wires it into the hook.

GIVEN a turn whose only main tool calls are `chatroom_read` and `set_workflow_step` WHEN it ends THEN `reminderDue`
is false.
GIVEN a turn with a Bash call and then `ask_round` THEN `reminderDue` is false.
GIVEN a turn with `ask_round` and then an Edit THEN `reminderDue` is true.
GIVEN a turn with an Edit and a `set_workflow_checklist` call THEN `reminderDue` is false.
GIVEN a subagent's Bash call only THEN `reminderDue` is false.

Tests:
- `turn-work.test.ts`: one table over event sequences → `reminderDue`, with the five GIVEN rows above plus "a reply
  only (main `usage`)" → false and "a new `turnStarted` after a working turn" → false. A fake `roleOf` built in the
  test maps the names.
- `stream-decoder.test.ts`: rows added to the existing `toolStarted` test: an app tool name gives `appTool`
  `set_workflow_step`; `Bash` and another plugin's MCP tool (`mcp__plugin_other_x__y`) give none.
- `session-list.test.ts`: `turnRoleOf` returns the contributed role, `work` for an unmarked tool, and `work` after the
  contribution is disposed.

Done when: `npm test` passes the three test files; `npm run lint` passes (no layer break: workflow main reads sessions
through its contract). No CHANGELOG line (no user-visible change until 04).

Commit: one commit.

## Proof
