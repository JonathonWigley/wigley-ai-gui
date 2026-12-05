# 02 — Read-only tool calls are no work

Status: done
Type: Task
Rung: standard · follows `appToolOf` in `src/plugins/claude-code/main/stream-decoder.ts` (a name-keyed mark spread onto `toolStarted`); no other task consumes the flag
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (app):
- modify `src/contracts/agent.ts`
- modify `src/plugins/claude-code/main/stream-decoder.ts` · test `src/plugins/claude-code/main/stream-decoder.test.ts`
- modify `src/shared/fake-agent-harness.ts` · test `src/shared/fake-agent-harness.test.ts`
- modify `src/plugins/workflow/main/turn-work.ts` · test `src/plugins/workflow/main/turn-work.test.ts`
- modify `src/plugins/sessions/contract.ts` (the `TurnRole` comment only)

Every path is in the app worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-task-list-truth`.

Bookkeeping: `CHANGELOG.md`, under `## Unreleased` › `### Changed`, this line:
- `The turn-end task reminder no longer fires after a turn that only read: Read, Grep, Glob, web fetches and searches, tool searches and skill loads count as no work.`

Consumes:  nothing

Produces:
- In `src/contracts/agent.ts`, the `toolStarted` member of `AgentEvent` gains `readsOnly?: true`. Its comment gains:
  "`readsOnly` is set by the harness adapter when the tool only reads, so the call runs and changes nothing; left out
  otherwise."
- In `src/plugins/claude-code/main/stream-decoder.ts`:
  - `const READ_ONLY_TOOLS: ReadonlySet<string>` holding exactly `Read`, `Grep`, `Glob`, `LS`, `NotebookRead`,
    `WebFetch`, `WebSearch`, `ToolSearch`, `Skill`, `TaskOutput`, `ListMcpResourcesTool`, `ReadMcpResourceTool`,
    beside `SUBAGENT_TOOLS` and `SKILL_TOOL`.
  - `function readsOnlyOf(name: string): { readsOnly?: true }`, beside `appToolOf`, spread into the `toolStarted`
    push in `startAgentOrTool` after `...appToolOf(name)`.
- In `src/shared/fake-agent-harness.ts`:
  - `toolStartedEvent(clock: Clock, call: ToolCall, readsOnly: boolean): AgentEvent`, which adds
    `readsOnly: true` only when `readsOnly` is true.
  - `startFakeTool(events, emitEntry, clock, call, tag, readsOnly: boolean)`.
  - Each entry of `FAKE_STEP_TOOLS`, and the `tool` of each `FAKE_SUBAGENTS` entry, may carry `readsOnly: true`.
- In `src/plugins/workflow/main/turn-work.ts`: `SessionTurn` without `endsOnUser`; `reminderDue` returns
  `turn.didWork && !turn.listTouched`.

Decisions:
- The reminder gate is settled in plan.md § Reminder gate: a main-agent call the harness marks `readsOnly` counts as
  no work, like a `reports` app tool; an app tool keeps its contributed role; a Bash call always counts as work.
  `turn-work.ts` drops `endsOnUser`, and task 03 moves the form skip to an open-form read in the checklist hook
  (03's Decisions read `reminderDue` as `didWork && !listTouched`).
- Which tools only read is harness knowledge, so the harness adapter marks it on the agent event, and turn-work reads
  a neutral flag (plan.md § Design review; AGENTS.md § Architecture: no harness knowledge outside its adapter). No
  file outside `claude-code` and the fake names a harness tool.
- Tool names: the decoder sees `block.name` of the `tool_use` block, Claude Code's own spelling, unprefixed and
  case-sensitive (the existing tests feed `toolUseLine('t1', 'Read', …)`, and `SKILL_TOOL` is `'Skill'`). The set
  holds the plan's twelve names verbatim; `LS` and `NotebookRead` may never arrive from a current Claude Code, and the
  set holds them anyway. An `mcp__…` name is never in the set, so an app tool keeps its role.
- `Agent` and `Task` calls take the spawn path in `startAgentOrTool` and emit no `toolStarted`: no change there.
- The mark is set on every agent's calls, a subagent's included: the event records what the call is, and turn-work
  already reads only `MAIN_AGENT_ID`'s calls.
- `turn-work.ts`, every reader of `endsOnUser` and `waitsOnUser`:
  - `SessionTurn.endsOnUser` and its `newTurn` value: removed.
  - `noteMainTool(turn, role)`: becomes `noteMainTool(turn, role, readsOnly)`. It sets `worked = true` for every
    main call, as now; it sets `didWork = true` only when `role === 'work'` and `readsOnly` is not true. The
    `waitsOnUser` branch goes: a `waitsOnUser` call is no work, the same as a `reports` call. The `note` case for
    `toolStarted` passes `event.readsOnly === true`.
  - `reminderDue`: `turn.didWork && !turn.listTouched`.
  - The `TurnWork.reminderDue` comment becomes "A `work` tool call (no `appTool` counts as `work`) the harness did
    not mark `readsOnly`, and no `touchList`."
  - What stays: `worked` (a tool call of any role or mark, or a reply) is unchanged, so a turn of only `Read` calls
    still counts for `applyUnclaimedWork` in `main/start.ts`; `touchList`, `forget` and the compaction rule are
    unchanged.
- `TurnRole` keeps its three values (`src/plugins/sessions/contract.ts`): forms, the primer and the audio picker
  still declare `waitsOnUser`, and sessions' `turnRoleOf` still returns it. Its comment loses "until a later `work`
  call", which turn-work no longer reads: "A main-agent call's role in its turn: `work`, bookkeeping that `reports`,
  or `waitsOnUser`, a form the user answers; only `work` counts as work."
- The fake harness stands in for Claude Code, so it marks the calls Claude Code's adapter marks: the three `Read`
  entries of `FAKE_STEP_TOOLS`, the `Read` and `Grep` tools of `FAKE_SUBAGENTS`, and `emitWorkflowSkill`'s `Skill`
  call pass `true`; every other call passes `false` (the Bash run, the permission call, `runWorkflowChange`'s
  writes, the Edit and Bash steps). `readsOnly` stays off `ToolCall`, which is a chat entry draft: the event
  carries it, the entry does not.
- `src/plugins/chat/main/preview/preview-agent-events.ts` builds sample `toolStarted` events of subagents only
  (`Read`, `Grep` of `preview-agent-map`), which turn-work never reads; it does not change.
- `turn-work.test.ts`: the peer branch `messaging-rebuild` (task 12) renames the chatroom tools in this file's
  `ROLES`. Keep this task's edits to new rows, one new helper, and the two `reminderDue` values below; leave
  `ROLES`, the existing helpers and every row's `name` and `steps` lines as they are, so a rebase merges cleanly.

GIVEN a main turn of only `Read`, `Grep` and `Glob` calls WHEN it ends THEN `reminderDue` is false and `worked` is true
GIVEN a main turn with a `Read` call and then a `Bash` call WHEN it ends THEN `reminderDue` is true
GIVEN a main turn with a `Bash` call and then `ask_round` WHEN it ends THEN `reminderDue` is true (the form skip is
03's hook read, not turn-work's)
GIVEN a main turn of only `ask_round` WHEN it ends THEN `reminderDue` is false
GIVEN a main turn with an `Edit` and then a plain-text reply WHEN it ends THEN `reminderDue` is true
GIVEN a Claude Code `tool_use` line for each of the twelve read-only names WHEN decoded THEN its `toolStarted` carries
`readsOnly: true`; for `Bash`, `Edit`, `Write`, an app tool and another plugin's MCP tool it carries no `readsOnly` key

Tests:
- `src/plugins/claude-code/main/stream-decoder.test.ts`:
  - New helper `readStarted(agentId, toolUseId, tool, summary)` = `{ ...started(…), readsOnly: true }`, beside
    `started`. In the `decode_AgentEvents_$case` table, every expected `started(…)` whose tool is `Read`, `Grep` or
    `Skill` becomes `readStarted(…)` (the rows near lines 1694, 1744, 1755, 1807, 1967-1968, 1989-1990, 2007-2037,
    2121, 2259-2262 and the revive rows; `tsc` does not find these, the test run does).
  - New table `decode_ToolUse_MarksReadOnlyTools_$tool`: one row per name of the twelve, each expecting
    `readsOnly: true` on the main agent's `toolStarted`; one row `Read` from a subagent (its `agentId`), expecting
    `readsOnly: true`; rows `Bash`, `Edit`, `Write`,
    `mcp__plugin_auri_auri__set_workflow_step` and `mcp__plugin_other_x__y`, each expecting no `readsOnly` key
    (`toEqual` against the event without the key, so a `readsOnly: undefined` fails).
- `src/shared/fake-agent-harness.test.ts`: the steps-turn assertion (near line 975, `stepTools`) expects
  `readsOnly: true` on the three `Read` starts and no key on `Bash` and `Edit`; the subagent rows (near lines
  1088-1143) expect `readsOnly: true` on the `Read` and `Grep` starts; any assertion on the workflow skill's
  `Skill` start expects `readsOnly: true`. Rows whose tool is `Bash` do not change.
- `src/plugins/workflow/main/turn-work.test.ts`:
  - New helper `readToolStarted(tool: string): AgentEvent`: `toolStarted(MAIN_AGENT_ID, tool)` with
    `readsOnly: true`.
  - `$name → $worked` table, new row: "the main agent's readsOnly tool" (`[TURN_STARTED, readToolStarted('Read')]`,
    `worked: true`).
  - `reminderDue: $name → $reminderDue` table, new rows: "Read, Grep and Glob calls only" (false); "a Read, then a
    Bash call" (true); "ask_round only" (false); "an Edit, then a reply" (`[TURN_STARTED, toolStarted(MAIN_AGENT_ID,
    'Edit'), usage(MAIN_AGENT_ID)]`, true). Changed values: "a Bash call, then ask_round" becomes `true`; "an Edit,
    then ask_round, then chatroom_post" becomes `true`. "ask_round, then an Edit" stays `true`.

Done when: `npm run typecheck` and `npm run lint` pass (`lint:changelog` sees the Bookkeeping line); the test gate
runs the three test files above. The live reminder check (a turn of only `Read` calls ends with no reminder) is task
06's (Final verification), check 5.

Commit: one commit in the app worktree, branch `task-list-truth`, with the `CHANGELOG.md` line.

## Proof

Commit 5f5645590, 196381a2f · proof: diff read; wave typecheck+lint clean after compile fix · concerns: other tests asserting exact toolStarted on Read/Grep/Skill not checked
