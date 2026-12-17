# 05 — Lookup nudge in the agent guard

Status: done
Type: Task
Rung: hard · changes the agent guard's hook contract on both sides and adds per-turn state
Wave: 3 · Depends on: 04 (shares `start.ts` and `manifest.ts`)
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/agent-guard.ts` · test `src/plugins/managers/main/agent-guard.test.ts` ·
           modify `src/plugins/managers/main/start.ts` · modify `src/plugins/managers/manifest.ts` ·
           modify `agent-plugin/scripts/agent-guard/hook.py` · test `agent-plugin/scripts/agent-guard/tests/` (the
           existing test module there) · modify `agent-plugin/hooks/hooks.json` · test `src/shared/agent-plugin.test.ts`
Trees:     wigley-ai-gui@main · ai@main (the `research`, `decision` and `intake` subcommands)
Consumes:  `matchAllCommands` in `src/shared/command-match.ts` (tree) · `CommandPattern` in
           `src/contracts/contributions.ts` (tree) · `GIT_VALUE_FLAGS` in `agent-guard.ts` (tree)
Produces:  `createAgentGuard(deps: AgentGuardDeps): { handler: HookHandler; turnStarted(rowId: string): void; forget(rowId: string): void }`
           in `agent-guard.ts` (today it returns a bare `HookHandler`)
           `export const LOOKUP_NUDGE: string` in `agent-guard.ts` (`{count}` placeholder)
           managers setting `lookupNudgeAfter` (number, default 6)
Decisions:
- A lookup is one main-agent call of `Read`, `Grep`, `Glob`, `WebSearch` or `WebFetch` (Claude Code's tool names, as
  the PreToolUse matcher sees them), or one Bash call whose line runs at least one lookup program. A Bash call counts
  once, however many lookup programs it runs. A lookup counts when it is asked, whatever its result.
- Lookup programs (a `CommandPattern` list `LOOKUP_COMMANDS` in `agent-guard.ts`): `cat`, `head`, `tail`, `sed`,
  `grep`, `rg`, `find`, `ls`, `wc`, `jq`, `transcript-recall`, `transcript-search`; `git` with `log`, `show`, `diff`,
  `grep` or `blame`, each with `valueFlags: GIT_VALUE_FLAGS` as `GUARDED_COMMANDS` has, so `git -C <dir> log`
  matches; `research` with `search`, `show` or `cards`; `decision` with `show`, `search` or `history`; `intake` with
  `show`, `history` or `due`.
- hook.py: a `Read|Grep|Glob|WebSearch|WebFetch` call of an app session's main agent asks with `{"mode": "lookup"}`.
  Extend `GUARDED_WORDS` with every lookup program above, so a lookup Bash call asks with the existing `{"mode":
  "bash", "command", "cwd"}` request and its refusal check still runs. Keep the comment that ties the regex to the TS
  lists (both lists now). Update the module docstring to name the new tools and the nudge.
- hook.py output: a reply `{"refuse": text}` still denies. A reply `{"nudge": text}` with a non-empty string prints
  `{"hookSpecificOutput": {"hookEventName": "PreToolUse", "additionalContext": text}}` and sets no permission
  decision. Any other `nudge` value prints nothing.
- Cost, accepted: every Read-family call and every Bash call naming a lookup program, in every app session, now starts
  hook.py and asks the app over the local channel. The hook cannot tell a manager from a worker (a row's role can
  change mid-process), so it asks; the hook's own deadline bounds the wait.
- Handler state: one per-row record `{ count, nudged }`, cleared by `turnStarted` and deleted by `forget`.
  - `lookup` mode: handle it before the `other` branch (which answers `{ background: false }`). A non-manager
    (`deps.isManager` false) answers `{}`.
  - A real manager's `lookup` request counts one. A real manager's `bash` request counts one only when
    `matchAllCommands(command, LOOKUP_COMMANDS)` finds a lookup program and the refusal check gives no refusal. A
    refusal answers `{ refuse }` and counts nothing. When the refusal check throws, or `domains` is null, the reply is
    `{}` as today and nothing counts.
  - After counting: when `!nudged && limit > 0 && count > limit`, with `limit = deps.lookupNudgeAfter()` read at call
    time, set `nudged` and answer `{ nudge }` with `LOOKUP_NUDGE` where `{count}` is the count. Otherwise answer `{}`
    (or the existing bash reply).
- `LOOKUP_NUDGE`: `Lookup {count} this turn. A question that takes more than a lookup or two goes to the worker that
  owns its item, or to a background agent (Agent with run_in_background), rather than read further yourself: inline
  reads fill the context you route with. This reminder comes once per turn.`
- Update the header comment of `agent-guard.ts` and the handler's comments to name `lookup` mode and the nudge.
- hooks.json: add a PreToolUse entry with matcher `Read|Grep|Glob|WebSearch|WebFetch` running the same agent-guard
  command, timeout 5. Update the file's `description` string to name the lookup reminder. Add the matching row to
  `HOOK_ROWS` in `src/shared/agent-plugin.test.ts` (PreToolUse, that matcher, `scripts/agent-guard/hook.py`, timeout
  5), which pins every hooks.json entry.
- manifest.ts: setting `lookupNudgeAfter: 6`, `settingInfo` label `Manager lookup nudge`, description: `How many
  lookups (reads, greps, searches) a manager's main agent makes in one turn before the agent guard reminds it, once,
  to hand the question to a worker or a background agent. 0 sends none.`
- start.ts: wire `lookupNudgeAfter: () => api.settings().lookupNudgeAfter`; register `agentGuard.handler`; call
  `agentGuard.turnStarted(sessionId)` from the `chat.turnStarted` listener and `forget` where the other per-session
  modules forget. Every existing call site that uses the bare handler (`agent-guard.test.ts`, `start.ts`) moves to
  `.handler`; the compiler names each.
GIVEN a real manager's turn WHEN its 7th lookup arrives with the setting at 6 THEN the reply is `{ nudge }` naming 7,
and the 8th gets `{}`
GIVEN a new turn starts THEN the count is 0 and the nudge can fire again
GIVEN `git push` by a manager THEN the reply is the refusal and the count does not move
Tests:
- `agent-guard.test.ts`:
  - `lookup_NudgesOnceAfterSetting` (table of counted calls: Read-mode, Bash `grep`, Bash `git log`, Bash `git -C x
    log`; not counted: Bash `intake update`, Bash `git status`); the nudge text holds the count
  - `lookup_BashLineWithSeveralLookups_CountsOnce`
  - `lookup_TurnStarted_ResetsCountAndNudged`
  - `lookup_SettingZero_NeverNudges`
  - `lookup_RefusedCall_NotCounted` (a manager with a domain and a `git push` line, set up as the existing refusal
    tests do)
  - `lookup_NonManager_Empty`
- hook.py tests (unittest): `test_lookup_tools_ask_lookup_mode` (one case per tool: Read, Grep, Glob, WebSearch,
  WebFetch); `test_nudge_reply_adds_context_without_decision`; `test_empty_or_non_string_nudge_prints_nothing`;
  `test_bash_lookup_word_asks_bash_mode`; `test_subagent_lookup_asks_nothing`.
- `agent-plugin.test.ts`: the new `HOOK_ROWS` row.
Done when: typecheck passes; `cd agent-plugin/scripts/agent-guard && python3 -m unittest discover` passes; the test
gate runs the TS tests above.
Commit:    one commit: "Managers: the agent guard reminds a manager once per turn past its lookup limit"

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `createAgentGuard(deps: AgentGuardDeps)` in `agent-guard.ts` returns a bare `HookHandler` today | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/agent-guard.ts` 109–130 |
| `AgentGuardDeps.isManager(rowId)` exists | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/agent-guard.ts` 15–24 |
| `createAgentGuard`'s only callers are start.ts and the guard's own test | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 1900; `src/plugins/managers/main/agent-guard.test.ts` 377; `src/plugins/managers/main/start.test.ts` 6872 uses only `AGENT_GUARD_HOOK` |
| `HookHandler` returns `Record<string, unknown>`, so `{ nudge }` fits it | wigley-ai-gui@main | tree | holds | `src/plugins/sessions/contract.ts` 158–161 |
| the guard answers `{ refuse }` on a refusal and `{}` on a pass | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/agent-guard.ts` 125 |
| an unknown request mode (today's `lookup`) falls to `other` and answers `{ background: false }`, not `{}` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/agent-guard.ts` 113–115, 153–155: the task must add the `lookup` mode before that branch to answer `{}` for a non-manager |
| `matchAllCommands` exported from `src/shared/command-match.ts` | wigley-ai-gui@main | tree | holds | `src/shared/command-match.ts` 643–646 |
| `CommandPattern` in `src/contracts/contributions.ts` is `{ program, words, valueFlags? … }` | wigley-ai-gui@main | tree | holds | `src/contracts/contributions.ts` 249–255 |
| a pattern's `words` match the leading positionals, flags in `valueFlags` skipped with their value (so `git -C x log` matches `git` + `log`) | wigley-ai-gui@main | tree | holds | `src/shared/command-match.ts` 611–621; the git lookup patterns need `valueFlags: GIT_VALUE_FLAGS` as `GUARDED_COMMANDS` gives (`src/plugins/managers/main/agent-guard.ts` 85–93) |
| the comment tying hook.py's regex to the TS list exists on both sides | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/agent-guard/hook.py` 32–34; `src/plugins/managers/main/agent-guard.ts` 84 |
| hook.py's `GUARDED_WORDS` regex and the `{"mode": "bash", "command", "cwd"}` request exist | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/agent-guard/hook.py` 34, 76–80 |
| hook.py denies on a reply `{"refuse": text}` | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/agent-guard/hook.py` 130–131 |
| hook.py tells a subagent call by `agent_id` and asks nothing for it | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/agent-guard/hook.py` 104–107 |
| a PreToolUse output of `additionalContext` alone, no permission decision, is an existing pattern | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/board/hook.py` 129–132; `agent-plugin/scripts/agent-guard/hook.py` 42–48 |
| the agent-guard test module exists | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/agent-guard/tests/test_hook.py` (unittest, `MainTests`) |
| hooks.json runs agent-guard as one PreToolUse entry per matcher, timeout 5, and has a `description` string | wigley-ai-gui@main | tree | holds | `agent-plugin/hooks/hooks.json` 2, 45–74 |
| `Grep`, `Glob` and `WebSearch` are Claude Code's tool names for a PreToolUse matcher | world | world | holds | the running Claude Code session's own tool list names `Grep`, `Glob` and `WebSearch` (agent type tool lists, checked 2026-12-16); the tree names `Read` and `WebFetch` |
| start.ts registers the guard with `sessions.addHookHandler(AGENT_GUARD_HOOK, createAgentGuard({...}))` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 1898–1916 (created inline; the task hoists it) |
| start.ts has a `chat.turnStarted` listener carrying `sessionId` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 1917–1925 |
| start.ts has places where per-session modules forget | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 1555–1561 (row close) and 1610–1615 (process end) |
| a managers setting is read as `api.settings().<name>` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.ts` 1890 (`stallMinutes`) |
| manifest.ts has `settings` and `settingInfo` with `label` and `description` per setting | wigley-ai-gui@main | tree | holds | `src/plugins/managers/manifest.ts` 181–216 |
| TS test names follow `Subject_Behaviour` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/start.test.ts` 6888 `agentGuard_OpensOnlyBeforeTheFirstScan` |
| `decision search` is a subcommand | plan | sibling | holds | `01-decision-search.md` Produces |
| `research` has `search`, `show`, `cards`; `decision` has `show`, `history`; `intake` has `show`, `history`, `due`; `transcript-recall` and `transcript-search` exist | ai@main | tree | holds | `wigley-agents/tools/research/research` 1871, 1884, 1892; `wigley-agents/tools/decision/decision` 1239, 1252; `wigley-agents/tools/intake/intake` 1682, 1692, 1698; Trees line now names ai@main |
| `cd agent-plugin/scripts/agent-guard && python3 -m unittest discover` runs the hook tests (Done when, corrected from pytest) | wigley-ai-gui@main | tree | holds | `agent-plugin/scripts/relay/README.md` 1084–1089; `agent-plugin/scripts/docs-index/README.md` 684; `test_hook.py` does `import hook` |

## Proof

Commit app 82606860d · proof: diff read: AgentGuard {handler, turnStarted, forget}, LOOKUP_NUDGE, lookupNudgeAfter setting present; wave 3 typecheck passed; agent-guard unittest passed (10); TS tests at the test gate · concerns: relay/README.md agent-guard section, managers design.md ~1014 and README.md hook table now stale (task 07); GUARDED_WORDS now matches common words anywhere in a Bash line, a round trip each (accepted cost)
