# 05 — Lookup nudge in the agent guard

Status: not started
Type: Task
Rung: hard · changes the agent guard's hook contract on both sides and adds per-turn state
Wave: 3 · Depends on: 04
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/agent-guard.ts` · test `src/plugins/managers/main/agent-guard.test.ts` ·
           modify `src/plugins/managers/main/start.ts` · modify `src/plugins/managers/manifest.ts` ·
           modify `agent-plugin/scripts/agent-guard/hook.py` · test `agent-plugin/scripts/agent-guard/tests/` (the
           existing test module there) · modify `agent-plugin/hooks/hooks.json`
Trees:     wigley-ai-gui@main
Consumes:  `matchAllCommands` in `src/shared/command-match.ts` (tree) · `CommandPattern` in
           `src/contracts/contributions.ts` (tree)
Produces:  `createAgentGuard(deps: AgentGuardDeps): { handler: HookHandler; turnStarted(rowId: string): void; forget(rowId: string): void }`
           in `agent-guard.ts` (today it returns a bare `HookHandler`)
           `export const LOOKUP_NUDGE: string` in `agent-guard.ts` (`{count}` placeholder)
           managers setting `lookupNudgeAfter` (number, default 6)
Decisions:
- A lookup is one main-agent call of `Read`, `Grep`, `Glob`, `WebSearch` or `WebFetch`, or one Bash call whose line
  runs at least one lookup program. A Bash call counts once, however many lookup programs it runs.
- Lookup programs (a `CommandPattern` list `LOOKUP_COMMANDS` in `agent-guard.ts`): `cat`, `head`, `tail`, `sed`,
  `grep`, `rg`, `find`, `ls`, `wc`, `jq`, `transcript-recall`, `transcript-search`; `git` with `log`, `show`, `diff`,
  `grep` or `blame`; `research` with `search`, `show` or `cards`; `decision` with `show`, `search` or `history`;
  `intake` with `show`, `history` or `due`.
- hook.py: a `Read|Grep|Glob|WebSearch|WebFetch` call of an app session's main agent asks with `{"mode": "lookup"}`.
  Extend `GUARDED_WORDS` with every lookup program above, so a lookup Bash call asks with the existing `{"mode":
  "bash", "command", "cwd"}` request. Keep the comment that ties the regex to the TS lists (both lists now).
- hook.py output: a reply `{"refuse": text}` still denies. A reply `{"nudge": text}` prints
  `{"hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": text}}` and sets no permission decision.
- Handler: `lookup` mode and a `bash` request with no refusal count for a real manager (`deps.isManager`). The count
  is per row and resets at `turnStarted`. When the count first exceeds `deps.lookupNudgeAfter()` in a turn, answer
  `{ nudge }` with `LOOKUP_NUDGE` where `{count}` is the count; later lookups in that turn answer `{}`. A setting of 0
  never nudges. A refusal answers `{ refuse }` and counts nothing. A non-manager answers `{}`.
- `LOOKUP_NUDGE`: `Lookup {count} this turn. A question that takes more than a lookup or two goes to the worker that
  owns its item, or to a background agent (Agent with run_in_background), rather than read further yourself: inline
  reads fill the context you route with. This reminder comes once per turn.`
- hooks.json: add a PreToolUse entry with matcher `Read|Grep|Glob|WebSearch|WebFetch` running the same agent-guard
  command, timeout 5. Update the file's `description` string to name the lookup reminder.
- manifest.ts: setting `lookupNudgeAfter: 6`, `settingInfo` label `Manager lookup nudge`, description: `How many
  lookups (reads, greps, searches) a manager's main agent makes in one turn before the agent guard reminds it, once,
  to hand the question to a worker or a background agent. 0 sends none.`
- start.ts: wire `lookupNudgeAfter: () => api.settings().lookupNudgeAfter`; register `agentGuard.handler`; call
  `agentGuard.turnStarted(sessionId)` from the `chat.turnStarted` listener and `forget` where the other per-session
  modules forget.
GIVEN a real manager's turn WHEN its 7th lookup arrives with the setting at 6 THEN the reply is `{ nudge }` naming 7,
and the 8th gets `{}`
GIVEN a new turn starts THEN the count is 0
GIVEN `git push` by a manager THEN the reply is the refusal and the count does not move
Tests:
- `agent-guard.test.ts`: `lookup_NudgesOnceAfterSetting` (table: Read-mode calls, Bash `grep`, Bash `git log`, Bash
  `intake update` not counted); `lookup_TurnStarted_ResetsCount`; `lookup_SettingZero_NeverNudges`;
  `lookup_RefusedCall_NotCounted`; `lookup_NonManager_Empty`.
- hook.py tests: `test_lookup_tool_asks_lookup_mode`; `test_nudge_reply_adds_context_without_decision`;
  `test_bash_lookup_word_asks_bash_mode`; `test_subagent_lookup_asks_nothing`.
Done when: typecheck passes; `python3 -m pytest agent-plugin/scripts/agent-guard -q` passes; the test gate runs the TS
tests above.
Commit:    one commit: "Managers: the agent guard reminds a manager once per turn past its lookup limit"

## Premises

## Proof
