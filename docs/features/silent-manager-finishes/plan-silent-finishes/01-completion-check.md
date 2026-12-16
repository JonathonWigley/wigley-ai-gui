# 01 — Completion check: send back a manager turn that took in a finished result and told the user nothing

Status: done
Type: Task
Rung: deep · crosses the Stop hook timing of chat (turn numbers, mail-only turns), mailbox (delivered receipts of held results) and managers
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/managers/main/completion-check.ts`
- test `src/plugins/managers/main/completion-check.test.ts` (create)
- modify `src/plugins/managers/main/start.ts`
- test `src/plugins/managers/main/start.test.ts`
- modify `src/plugins/chat/contract.ts`
- modify `src/plugins/chat/main/chat-sessions.ts`
- test `src/plugins/chat/main/chat-sessions.test.ts`
- modify `src/plugins/chat/main/start.ts`
- test `src/plugins/chat/main/start.test.ts`
- create `agent-plugin/scripts/completion-check/hook.py`
- create `agent-plugin/scripts/completion-check/tests/__init__.py`
- test `agent-plugin/scripts/completion-check/tests/test_hook.py` (create)
- modify `agent-plugin/hooks/hooks.json`
- test `src/shared/agent-plugin.test.ts`
- modify `agent-plugin/scripts/relay/README.md`
- modify `README.md`
- modify `AGENTS.md`
- modify `docs/features/managers/design.md`
- modify `CHANGELOG.md`

Trees:     wigley-ai-gui@silent-finishes · wigley-ai-gui@a23009c4f~1 (the old module, read with `git -C /Users/jonathonwigley/Documents/wigley-ai-gui show`)

Consumes:
- `tookInMailOnly(entries, sinceId)` in `src/plugins/chat/mail-turns.ts` (the tree holds it)
- `modeOf(request)` in `src/plugins/sessions/contract.ts` (the tree holds it)
- `sessions.reachesUser(appTool)` and `sessions.addHookHandler(name, handler)` on the sessions main exports (the tree holds them)
- `mailbox.messagesOf(rowId, until)` and the `Receipt` record (`state`, `rowId`, `turn`) in `src/plugins/mailbox/contract.ts` (the tree holds them)
- the `chat.turnStarted` event `{ sessionId: string; turn: number }` in `src/plugins/chat/contract.ts` (the tree holds it)

Produces:
- `export const COMPLETION_CHECK_HOOK = 'managers.completionCheck'` in `src/plugins/managers/main/completion-check.ts`
- `export function createCompletionCheck(deps: CompletionCheckDeps): CompletionCheck` in `src/plugins/managers/main/completion-check.ts`
- `export interface CompletionCheck { note(sessionId: string, event: CompletionCheckEvent): void; forget(sessionId: string): void; handler: HookHandler }` in `src/plugins/managers/main/completion-check.ts`
- `export type CompletionCheckEvent = { type: 'turnStarted'; turn: number } | { type: 'agentEvent'; event: AgentEvent } | { type: 'turnFinished' }` in `src/plugins/managers/main/completion-check.ts`
- `isMailOnlyTurn(sessionId: string): boolean` on `ChatMainExports` in `src/plugins/chat/contract.ts`, and on `ChatSessions` in `src/plugins/chat/main/chat-sessions.ts`
- `agent-plugin/scripts/completion-check/hook.py`, constant `COMPLETION_CHECK_HOOK = "managers.completionCheck"`, mode `stop`

Decisions:
- Restore the module from `a23009c4f~1:src/plugins/managers/main/completion-check.ts` (7380 bytes). Remove its hold-reminder half: `holdReminderText`, `holdReminderOf`, `NAMES_THE_HOLD`, the `heldCount` dep and the `replyOf` helper. The hold reminder stays its own handler, `createHoldReminder` in `hold-note.ts`, registered as `HOLD_REMINDER_HOOK`, with no change. The handler answers the completion reminder alone: `{ remind: true, text: REMINDER_TEXT }` or `{ remind: false }`. (plan.md, Design Overview; the task prompt)
- Use `modeOf` from `src/plugins/sessions/contract.ts`. Do not copy the old local `modeOf`.
- `CompletionCheckEvent` is its own type. The old module aliased `StopGateEvent`. Today `StopGateEvent`'s `turnStarted` carries no `turn`, and the check needs the turn number.
- `CompletionCheckDeps`: `isManager(rowId)`, `isMailOnlyTurn(sessionId)`, `messagesOf(rowId, until)`, `now()`, `reachesUser(appTool)`, `log`. Each has the meaning it had in the old module.
- Due rule, each part from the old `isReminderDue`. The check reminds on a Stop request when all of these hold:
  - the request's mode is `stop`
  - the row is a real manager (`isRealManager` in `start.ts`; a demo manager is out)
  - the row has a tracked turn with at least one turn number since its last `turnFinished`
  - no main-agent call of an app tool that `reachesUser` marks has finished with `ok` true in those turns
  - `chat.isMailOnlyTurn(row)` is true
  - `messagesOf(row, now())` holds a message of kind `result` or `worker-stopped` with a receipt whose `rowId` is the row, whose `state` is `delivered`, and whose `turn` is one of the tracked turn numbers. A `copy` receipt counts as the old module counted it: it is filtered by `rowId` alone
- The check keys on the `delivered` receipt, never on the send time. Since `mgr-retro-1216`, `src/plugins/managers/main/result-hold.ts` holds a worker's `result` until the worker's stop: the manager gets a `held` receipt at the send, and a `delivered` receipt with the taking turn when `releaseMessage` owes it and a turn takes it in. A `held` receipt never counts. (plan.md, Architecture)
- A `messagesOf` that rejects is logged as `completion check: mail of <rowId> not read: <error text>` and reminds of nothing.
- Wiring in `src/plugins/managers/main/start.ts`, as at `a23009c4f~1`:
  - create the check next to the hold reminder's `addHookHandler`, with `isManager: isRealManager`, `isMailOnlyTurn` from `chat.isMailOnlyTurn`, `messagesOf` from `mailbox.messagesOf`, `now` from `services.clock.now`, `reachesUser` from `sessions.reachesUser`, and `log`
  - register `completionCheck.handler` under `COMPLETION_CHECK_HOOK`
  - `chat.turnStarted`: `note(sessionId, { type: 'turnStarted', turn })`; today's managers handler already takes `({ sessionId, turn })` for the result hold, so add only the `note` call
  - `chat.agentEvent`, only when `replayed` is false: `note(sessionId, { type: 'agentEvent', event })`
  - `chat.turnFinished`: `note(event.sessionId, { type: 'turnFinished' })`
  - `forgetTurns` (closed, ended, chat closed, chat cleared): `completionCheck.forget(sessionId)`
  - update the comment above `chat.turnFinished` to name the completion check among the Stop hooks that answer before that event
- Chat: restore `isMailOnlyTurn` as `0181fb12f` removed it. `ChatSessions.isMailOnlyTurn(sessionId)` is true when chat holds the session and `tookInMailOnly(session.slots.entries(), session.lastFinishedEntryId)` is true; false for a row chat does not hold. `ChatMainExports.isMailOnlyTurn` passes through to it in `src/plugins/chat/main/start.ts`. Restore the contract comment from the removed hunk: "Whether mail alone started the turns of a session chat owns since its last turn end, read mid-turn as `turnFinished`'s `mailOnly` reads them at the end; false for any other session id."
- Hook script: restore `a23009c4f~1:agent-plugin/scripts/completion-check/hook.py` as it was. It is gated as `hold-reminder/hook.py` is: an app session (`WIGLEY_SESSION_ROW` set), the main agent (no `agent_id`), and `stop_hook_active` not true. So it blocks once per stop chain. It posts `{"mode": "stop"}` (drop the old `reply` field: only the hold reminder read it, and nothing reads it now), and prints `{"decision": "block", "reason": <text>}` on `remind: true` with a non-blank `text`. Its docstring says it asks whether a manager's turn that took in a finished result should be sent back once to tell the user; drop the old docstring's "or to name a stop hold".
- `hooks.json`: add the `completion-check` Stop command right after the `hold-reminder` one, in the same shape (`python3 "${CLAUDE_PLUGIN_ROOT}/scripts/completion-check/hook.py" stop || true`, `timeout: 5`). Add "a manager's reminder to tell the user when it took in a finished result" to the `description` string.
- Docs in this group:
  - `README.md`: a hook table row, event `Stop`, matcher `—`, script `scripts/completion-check/`, after the `scripts/hold-reminder/` row. `scripts/readme-coverage.test.mts` fails without it.
  - `agent-plugin/scripts/relay/README.md`: a `completion-check` entry after the hold-reminder entry, from the old text at `a23009c4f~1` (hook `managers.completionCheck`, request `{ "mode": "stop" }`, reply `{ "remind": bool, "text"?: str }`, the block it prints, and its gate).
  - `AGENTS.md`: add `completion-check/` (managers' completion check) to the Stop hook scripts list in the folder map, and a `completion-check.ts` clause beside the hold reminder clause in the managers paragraph.
  - `docs/features/managers/design.md`: a short section on the completion check (the due rule above and the reminder text's purpose).
  - `CHANGELOG.md`, `## Unreleased` › `### Changed`: one line saying a manager's turn that took in a worker's finished result and told you nothing is sent back once at its stop to tell you.

Pinned values:
- `REMINDER_TEXT`, verbatim from the old module: "This turn took in a worker's result or stop and told the user nothing. If it finished work the user asked for, or the work failed, stopped for good or changed scope, call tell_user now with what finished and what the user owes next. If the work was not the user's, end the turn."
- Completion kinds: `result`, `worker-stopped`.

GIVEN a real manager's mail-only turn that took in a released `result` (receipt `delivered`, `turn` = this turn) and called no tool that reaches the user WHEN its Stop hook asks THEN the reply is `{ remind: true, text: REMINDER_TEXT }`
GIVEN the same turn after a main-agent `tell_user` finished ok WHEN the Stop hook asks THEN the reply is `{ remind: false }`
GIVEN a result with only a `held` receipt for the manager WHEN the Stop hook asks THEN the reply is `{ remind: false }`

Tests:
- `completion-check.test.ts`, one table `createCompletionCheck_RemindsOnceAFinishedResultWentUntold ($given)`, rows (restored from the old table, hold-reminder rows removed, a held row added):
  - a manager's mail-only turn that took in a result → remind
  - the same turn after a tell_user finished ok → none
  - the same turn after a tell_user finished not ok → remind
  - the same turn after another tool reaching the user finished ok → none
  - the same turn after a form read-back finished ok → remind (the read-back tool is not marked `reachesUser`)
  - the same turn after another app tool finished ok → remind
  - the same turn after a subagent's tell_user finished ok → remind
  - a mail-only turn that took in only a progress message → none
  - a turn the user's message started that took in a result → none
  - a row that is no manager → none
  - a turn that took in a worker-stopped event → remind
  - a result whose manager receipt is `held` only, not yet delivered → none
  - a result held, then delivered with this turn's number → remind
  - the next turn, which took in nothing, after a turn end → none
  - the next turn, which took in only a progress message → none
  - a turn whose mailbox read rejects → none, and the log line above
  - ids that match no message or only a worker-ended one → none
  - a request whose mode is not stop → none
  - a forgotten session → none
- `start.test.ts`: restore `completionCheck_HearsChatsTurn: $given` from `a23009c4f~1` (rows: a result taken in → remind; a live tell_user call → none; a live call of another plugin's tool reaching the user (`ask_round`) → none; a replayed tell_user call → remind; the turn end → none; a clear → none). The fake chat gains `isMailOnlyTurn`. The existing hold-reminder test at `askHook(HOLD_REMINDER_HOOK, …)` stays unchanged.
- `chat-sessions.test.ts`: restore `isMailOnlyTurn_ReadsTheRunningTurn ($given)` from `0181fb12f~1` (rows: a running mail turn with an entry after its message → true; a running turn the user's message started → false; a running mail turn after a turn the user's message started → true; a row chat does not hold → false).
- `chat/main/start.test.ts`: restore the `isMailOnlyTurn` pass-through assertion that `0181fb12f` removed (`chat.exports.isMailOnlyTurn('row-1')` is true for a mail turn).
- `agent-plugin/scripts/completion-check/tests/test_hook.py`: three of the four tests of `hold-reminder/tests/test_hook.py` with the completion hook name: `test_stop_output_for_the_app_reply`, `test_stops_that_ask_no_app` (a session with no row, a subagent, `stop_hook_active` true), `test_main_exits_zero`. `test_request_carries_the_last_assistant_text` is not copied: it tests the `reply` field this hook drops; a test may instead pin that the request is `{"mode": "stop"}` alone.
- `src/shared/agent-plugin.test.ts`: a row `{ event: 'Stop', matcher: undefined, script: 'scripts/completion-check/hook.py', mode: 'stop', timeout: 5 }` after the hold-reminder row.
- `scripts/readme-coverage.test.mts` covers the README row with no edit.

Premises the check reads:
- `a23009c4f~1:src/plugins/managers/main/completion-check.ts` and `a23009c4f~1:agent-plugin/scripts/completion-check/hook.py` exist as described.
- A released held result reaches the manager through `delivery.owe`, and its manager receipt becomes `delivered` with the taking turn's number (`releaseMessage` in `src/plugins/mailbox/main/mailbox-service.ts`; `settle` and `onTakenLate` in `src/plugins/mailbox/main/delivery.ts`).
- The `delivered` receipt is written before the manager's Stop hook runs, and its `turn` uses the same numbers as `chat.turnStarted`'s `turn`.
- `session.lastFinishedEntryId` in `chat-sessions.ts` still moves only in `readTurnEnd`, so a mid-turn `tookInMailOnly` read covers the turns since the last turn end.
- `forms` marks `ask_round` and `pass_round` with `reachesUser`; `managers` marks `tell_user` (`src/plugins/forms/main/start.ts`, `src/plugins/managers/main/start.ts`).
- `scripts/readme-coverage.test.mts` reads the hook's event and `scripts/<folder>/` from `hooks.json`.

Done when: `npm run typecheck` passes; the test gate runs the tests above; `grep -c "completion-check" agent-plugin/hooks/hooks.json` prints 1. Live checks defer to [Final verification](06-final-verification.md).
Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `a23009c4f~1:src/plugins/managers/main/completion-check.ts` exists, 7380 bytes | wigley-ai-gui@a23009c4f~1 | tree | holds | `src/plugins/managers/main/completion-check.ts`: `git show` prints 7380 bytes |
| the old module holds `holdReminderText`, `holdReminderOf`, `NAMES_THE_HOLD`, a `heldCount` dep, `replyOf` and a local `modeOf` | wigley-ai-gui@a23009c4f~1 | tree | holds | `src/plugins/managers/main/completion-check.ts` 23, 26, 42, 130, 200, 207 |
| the old `CompletionCheckEvent` aliases `StopGateEvent` | wigley-ai-gui@a23009c4f~1 | tree | holds | `src/plugins/managers/main/completion-check.ts` 49: `export type CompletionCheckEvent = StopGateEvent;` |
| old `CompletionCheckDeps` holds `isManager`, `isMailOnlyTurn`, `messagesOf`, `heldCount`, `now`, `reachesUser`, `log` | wigley-ai-gui@a23009c4f~1 | tree | holds | `src/plugins/managers/main/completion-check.ts` 36–48 interface `CompletionCheckDeps` |
| old `isReminderDue` holds each part of the due rule (stop mode, manager, tracked turn numbers, no ok main-agent reaching call, mail-only, `result`/`worker-stopped` with a `delivered` receipt for the row whose `turn` is tracked) | wigley-ai-gui@a23009c4f~1 | tree | holds | `src/plugins/managers/main/completion-check.ts` 12 `COMPLETION_KINDS`, 162–198 `isReminderDue` |
| old log line `completion check: mail of <rowId> not read: <error text>` | wigley-ai-gui@a23009c4f~1 | tree | holds | `src/plugins/managers/main/completion-check.ts` 183 |
| `REMINDER_TEXT` verbatim as pinned | wigley-ai-gui@a23009c4f~1 | tree | holds | `src/plugins/managers/main/completion-check.ts` 17–20 match the pinned string word for word |
| `a23009c4f~1:agent-plugin/scripts/completion-check/hook.py` exists, gated on `WIGLEY_SESSION_ROW`, no `agent_id`, `stop_hook_active` not true; posts `reply` from `last_assistant_message`; prints the block on `remind: true` with non-blank `text` | wigley-ai-gui@a23009c4f~1 | tree | holds | `agent-plugin/scripts/completion-check/hook.py` 22–23 (`COMPLETION_CHECK_HOOK = "managers.completionCheck"`, `MODES = ("stop",)`), 26–33 `decide`, 38–41 gate, 76–78 `request_of` |
| old hook docstring says "or to name a stop hold" | wigley-ai-gui@a23009c4f~1 | tree | holds | `agent-plugin/scripts/completion-check/hook.py` 3 |
| `hold-reminder/hook.py` is gated the same way | wigley-ai-gui@silent-finishes | tree | holds | `agent-plugin/scripts/hold-reminder/hook.py` 38–41 |
| `completion-check.ts` and `scripts/completion-check/` do not exist yet | wigley-ai-gui@silent-finishes | tree | holds | `git cat-file -e` fails for both at `d2afb1f2a`; `agent-plugin/hooks/hooks.json` has 0 `completion-check` |
| `tookInMailOnly(entries, sinceId)` in `src/plugins/chat/mail-turns.ts` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/chat/mail-turns.ts` 113 |
| `modeOf(request)` in `src/plugins/sessions/contract.ts` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/sessions/contract.ts` 164–168, same body as the old local copy |
| `sessions.reachesUser(appTool)` and `sessions.addHookHandler(name, handler)` on the sessions main exports | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/sessions/contract.ts` 346, 448; `src/plugins/sessions/main/start.ts` 363, 368 |
| `HookHandler` is `(session, request)` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/sessions/contract.ts` 158–161 |
| `mailbox.messagesOf(rowId, until)` and `Receipt` with `state`, `rowId`, `turn` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/mailbox/contract.ts` 284–293 (`turn` set on `delivered`), 404 |
| mail kinds `result` and `worker-stopped` exist | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/mailbox/contract.ts` 12, 21 |
| `AgentEvent` `toolStarted` carries `agentId`, `toolUseId`, `appTool?`; `toolFinished` carries `toolUseId`, `ok`; `MAIN_AGENT_ID` exists | wigley-ai-gui@silent-finishes | tree | holds | `src/contracts/agent.ts` 323, 425–441 |
| `chat.turnStarted` event is `{ sessionId: string; turn: number }` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/chat/contract.ts` 895 |
| today's `StopGateEvent` `turnStarted` carries no `turn` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/stop-gate.ts` 79–82 |
| `createHoldReminder` in `hold-note.ts`, registered as `HOLD_REMINDER_HOOK` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/hold-note.ts` 5, 76; `src/plugins/managers/main/start.ts` 1600–1606 |
| `isRealManager` in managers `start.ts`, demo managers out | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 351–353 (`Object.hasOwn(real.managers, rowId)`) |
| managers `start.ts` has `chat`, `mailbox`, `sessions` deps and `services.clock.now` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 313–316, 1597 |
| `chat.turnStarted`, `chat.agentEvent` (with `replayed`), `chat.turnFinished` handlers and `forgetTurns` on closed, ended, chat closed, chat cleared | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 1829, 1840–1841, 1852, 1866–1874 |
| today's managers `chat.turnStarted` handler already takes `({ sessionId, turn })`, so the task adds only the `note` call (Decisions fixed by a make ruling) | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 1829–1830: the handler already destructures `({ sessionId, turn })` and passes `turn` to `resultHold.turnStarted`; the task only adds the `note` call |
| a comment above `chat.turnFinished` names the Stop hooks that answer before it | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.ts` 1849–1851 (stop gate, route gate, hold reminder) |
| `result-hold.ts` holds a worker's `result` until its stop and releases it through `releaseMessage` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/result-hold.ts` 88, 153–175 |
| a held-back message gives the manager a `held` receipt at the send | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/mailbox/main/mailbox-service.ts` 258–272, 356–364 |
| a released held result reaches the manager through `delivery.owe` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/mailbox/main/mailbox-service.ts` 377–392 |
| its receipt becomes `delivered` with the taking turn (`settle`, `onTakenLate`) | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/mailbox/main/delivery.ts` 251–268, 395–404; late takes in `returnBatch` 227–239 |
| the `delivered` receipt's `turn` uses `chat.turnStarted`'s numbers, written before the Stop hook | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/chat/main/chat-sessions.ts` 1935–1942 (`turnCount` emitted, `settleReviewsAwaitingTurn` at turn start); `src/plugins/mailbox/main/chat-transport.ts` 83, 88–89 |
| `session.lastFinishedEntryId` moves only in `readTurnEnd` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/chat/main/chat-sessions.ts` 1890–1898; only other write is the initial `null` at 3183 |
| `0181fb12f` removed `isMailOnlyTurn` (contract with the quoted comment, `ChatSessions`, chat `start.ts` pass-through, `start.test.ts` assertion) | wigley-ai-gui@silent-finishes | tree | holds | `0181fb12f` diff of `src/plugins/chat/contract.ts` (removed comment "Whether mail alone started the turns…" and `isMailOnlyTurn`), `src/plugins/chat/main/chat-sessions.ts`, `src/plugins/chat/main/start.ts`, `src/plugins/chat/main/start.test.ts`; absent from `src/plugins/chat/contract.ts` at `d2afb1f2a` |
| `isMailOnlyTurn_ReadsTheRunningTurn ($given)` at `0181fb12f~1` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/chat/main/chat-sessions.test.ts` at `0181fb12f~1` 2820 |
| `chat.exports.isMailOnlyTurn('row-1')` assertion at `0181fb12f~1` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/chat/main/start.test.ts` at `0181fb12f~1` 1267 |
| `forms` marks `ask_round` and `pass_round` with `reachesUser`; managers mark `tell_user` | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/forms/main/start.ts` 655, 680; `src/plugins/forms/main/mcp-wording.ts` 19, 21; `src/plugins/managers/main/start.ts` 1437; `src/plugins/managers/contract.ts` 34 |
| `completionCheck_HearsChatsTurn: $given` at `a23009c4f~1` with the six named rows | wigley-ai-gui@a23009c4f~1 | tree | holds | `src/plugins/managers/main/start.test.ts` 4151–4183 (all six rows); old fake chat `isMailOnlyTurn: () => true` at 540 |
| today's managers `start.test.ts` fake sessions answers `reachesUser` from contributions, with `ask_round` as another plugin's tool; the hold-reminder `askHook(HOLD_REMINDER_HOOK, …)` test exists | wigley-ai-gui@silent-finishes | tree | holds | `src/plugins/managers/main/start.test.ts` 261, 553–557, 4804 |
| old `completion-check.test.ts` table holds the restored rows (hold-reminder rows in a second table) | wigley-ai-gui@a23009c4f~1 | tree | holds | `src/plugins/managers/main/completion-check.test.ts` 81–183, second table 227–281 |
| `hold-reminder/tests/test_hook.py` holds the named tests, beside a `tests/__init__.py` | wigley-ai-gui@silent-finishes | tree | holds | `agent-plugin/scripts/hold-reminder/tests/test_hook.py` 46, 63, 75, 88; the fourth (63) is `test_request_carries_the_last_assistant_text`, which the task does not name and which tests the `reply` field the task drops |
| `hooks.json` hold-reminder Stop command in the named shape, `timeout: 5`, and a `description` string | wigley-ai-gui@silent-finishes | tree | holds | `agent-plugin/hooks/hooks.json` 2, 119–120 |
| `src/shared/agent-plugin.test.ts` has a hold-reminder Stop row of the named shape | wigley-ai-gui@silent-finishes | tree | holds | `src/shared/agent-plugin.test.ts` 176–182 |
| `scripts/readme-coverage.test.mts` reads the hook events and `scripts/<folder>/` from `hooks.json` | wigley-ai-gui@silent-finishes | tree | holds | `scripts/readme-coverage.test.mts` 125–134, 168–169 |
| `README.md` hook table has a `scripts/hold-reminder/` Stop row | wigley-ai-gui@silent-finishes | tree | holds | `README.md` 393 |
| old relay README completion-check entry gives request `{ "mode": "stop" }`, reply, block and gate | wigley-ai-gui@a23009c4f~1 | tree | holds | `agent-plugin/scripts/relay/README.md` 850–854 at `a23009c4f~1`; today `reply` is read only by the hold reminder (`src/plugins/managers/main/hold-note.ts` 94 `replyOf`; `agent-plugin/scripts/hold-reminder/hook.py` 77) |
| relay README has a hold-reminder entry to follow | wigley-ai-gui@silent-finishes | tree | holds | `agent-plugin/scripts/relay/README.md` 838 |
| `AGENTS.md` folder map lists the Stop hook scripts; the managers paragraph has a hold reminder clause | wigley-ai-gui@silent-finishes | tree | holds | `AGENTS.md` 98, 752 |
| `docs/features/managers/design.md` exists for a new section | wigley-ai-gui@silent-finishes | tree | holds | `docs/features/managers/design.md` (§ The stop hold at 900) |
| `CHANGELOG.md` has `## Unreleased` › `### Changed` | wigley-ai-gui@silent-finishes | tree | holds | `CHANGELOG.md` 7, 14 |
| `chat.isMailOnlyTurn` on `ChatMainExports` / `ChatSessions` | plan | sibling | holds | `01-completion-check.md` Produces (this task makes it); absent at `d2afb1f2a` |
| the branch sits on `mgr-retro-1216`'s code (`9fb08c427`); its later docs-only tip commit is rebased in by the main agent at a clean tree | wigley-ai-gui@silent-finishes | tree | holds | `docs/features/silent-manager-finishes/plan-silent-finishes/plan.md` 51–53; `git merge-base --is-ancestor mgr-retro-1216 d2afb1f2a` exits 1: `mgr-retro-1216` is at `201436e94`, merge-base `9fb08c427`; the one missing commit adds a line to `docs/features/manager-retro-fixes/plan-mgr-retro-1216/plan.md` only, and plan.md 52–53 says to rebase onto the moved tip first |

## Proof

Commit b503fd3db · proof: diff read: every Produces present; wave 1 typecheck passed · concerns: managers manifest.ts header comment does not name the completion check; hook.py duplicates hook_client logic (a once option on run_stop_hook would remove it); the held receipt's state clause has no isolating test; CHANGELOG line 126 in an old release section still says the completion check was replaced (left as history)
