# 02 — Stop check on a classifier-denied turn

Status: done
Type: Task
Rung: deep · crosses a new Claude Code hook event, the app's hook relay and chat's turn lifecycle (Stop runs before `chat.turnFinished`)
Wave: 2 · Depends on: 01 (both edit `agent-plugin/scripts/relay/README.md`)
Plan: [plan.md](plan.md)

Files:
- create `agent-plugin/scripts/approval-stop/hook.py`
- create `agent-plugin/scripts/approval-stop/tests/__init__.py` (empty, as `completion-check/tests/__init__.py`)
- test `agent-plugin/scripts/approval-stop/tests/test_hook.py`
- modify `agent-plugin/hooks/hooks.json`
- test `src/shared/agent-plugin.test.ts`
- create `src/plugins/workflow/main/approval-stop.ts`
- test `src/plugins/workflow/main/approval-stop.test.ts`
- modify `src/plugins/workflow/main/start.ts`
- test `src/plugins/workflow/main/start.test.ts`
- modify `agent-plugin/scripts/relay/README.md`
- modify `docs/features/workflow/design.md`
- modify `README.md`
- modify `CHANGELOG.md` (this build's `### Added` line under `## Unreleased`, pinned in 07's Decisions)

Consumes:
- `FormsMainExports.hasOpenForm(sessionId)` (exists; `src/plugins/forms/contract.ts`, read in workflow `start.ts` as `forms.hasOpenForm`)
- `HookHandler` (exists; `src/plugins/sessions/contract.ts`), `sessions.addHookHandler` (exists)
- `hook_client.app_channel`, `session_hello`, `ask_app_reply`, `HOOK_DEADLINE_SECONDS` (exist; `agent-plugin/scripts/relay/hook_client.py`)
- chat events `chat.turnStarted`, `chat.turnFinished`, `chat.sessionClosed`, `chat.sessionCleared`, and `sessions.closed`, `sessions.ended` (exist; the managers plugin hears all six in `src/plugins/managers/main/start.ts` near L1347–1385)

Produces:
- In `src/plugins/workflow/main/approval-stop.ts`:
  - `export const APPROVAL_STOP_HOOK = 'workflow.approvalStop'`
  - `export interface ApprovalStopDeps { formOpen(sessionId: string): boolean }`
  - `export type ApprovalStopEvent = { type: 'turnStarted' } | { type: 'turnFinished' }`
  - `export interface ApprovalStop { note(sessionId: string, event: ApprovalStopEvent): void; forget(sessionId: string): void; handler: HookHandler }`
  - `export function createApprovalStop(deps: ApprovalStopDeps): ApprovalStop`
  - `export function approvalReminderText(tools: readonly string[]): string`
- Wire: requests `{ "mode": "denied", "tool"?: string }` and `{ "mode": "stop" }` on hook `workflow.approvalStop`; replies `{}` or `{ "remind": true, "text": string }` (as `plan.md` § File Structure names them).
- `agent-plugin/scripts/approval-stop/hook.py` with modes `denied` and `stop`, `APPROVAL_STOP_HOOK = "workflow.approvalStop"`, `MODES = ("denied", "stop")`.

Decisions:
- **One app handler, one mark per session** (plan.md Design Overview). The handler keeps, per session id (the row id the
  hook handler's `session.id` and chat's events share), the turn's denied tool names in first-seen order (each name
  once) and whether this turn was already sent back. `denied` adds the tool name (a request with no string `tool`
  adds nothing but still marks the turn denied, named as `a tool` in the text). It answers `{}`.
- **Clearing the mark.** `chat.turnStarted` and `chat.turnFinished` drop the session's mark; `sessions.closed`,
  `sessions.ended`, `chat.sessionClosed` and `chat.sessionCleared` call `forget`. Claude Code runs Stop hooks before
  the turn's result line (comment at managers `start.ts` near L1359), so the stop is answered before `turnFinished`
  drops the mark, and a send-back continues the same turn: no `turnStarted` fires between the block and the
  continued stop, so the sent-back flag holds until the turn really ends. `agentEvent` is not heard.
- **The stop answer.** `stop` answers `{ remind: true, text: approvalReminderText(tools) }` when the session's turn
  holds a denial, `deps.formOpen(session.id)` is false, and the turn was not sent back yet; it then sets the
  sent-back flag. Every other case, an unknown `mode` and a non-object request included, answers `{}`.
- **`stop_hook_active` is not read.** The Python `stop` mode asks the app even on a stop that continues a block. The
  app's per-turn sent-back flag is the one limit: at most one send-back per turn. Reason: Claude Code runs the Stop
  group's hooks in parallel (hooks docs, "matching hooks run in parallel"), so when the checklist or completion check
  blocks the first stop, this check would never see the turn if it skipped continued stops. (The stop-gate hook asks
  on continued stops for the same reason.)
- **Main agent of an app session only.** Both modes ask the app only when `WIGLEY_SESSION_ROW` is set and the input
  has no `agent_id` (the hooks docs list `agent_id` among the common input fields when the hook fires inside an
  agent; task 08 checks this live and is low-confidence until then). A subagent's denial is not marked: its report reaches the main agent, which then decides what
  to ask, and a background subagent's denial can land outside the turn. Every app session, not only managers (plan.md
  Decisions: "The Stop check covers the main agent of every session the app started").
- **Every PermissionDenied counts.** The event fires for auto-mode denials only, including ones the classifier gave no
  verdict on (hooks docs, read 2026-12-14). `reason` is not sent or read: the reminder text lets the agent end the
  turn when no approval is needed.
- **The `denied` mode prints nothing.** PermissionDenied cannot block (its exit code and output are ignored but for
  `hookSpecificOutput.retry`, which the hook never sets).
- **Pinned reminder text** (`approvalReminderText`, each name in backticks, joined by `, `):
  `` The auto-mode classifier denied your `{tools}` call this turn, and the turn is ending with no form open. The classifier takes an approval only from the user's own message, so ask for it in a form: call ask_round with a question whose choice that approves the action carries `approves`, and end the turn on that form. If the call ran after all, or the work no longer needs it, end the turn. ``
  where `` `{tools}` `` is the joined list, for example `` `Bash` `` or `` `Bash`, `Edit` ``; with no named tool it reads
  `` your call `` in place of `` your `{tools}` call ``.
- **Python block shape** copies `completion-check/hook.py` `decide`: a reply `remind: true` with non-blank `text`
  prints `{"decision": "block", "reason": text}`; anything else prints nothing.
- **hooks.json.** A new top-level `"PermissionDenied"` key with one entry, no matcher, command
  `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/approval-stop/hook.py" denied || true`, timeout 5. In `"Stop"`, a fourth hook
  after `stop-gate`: `python3 "${CLAUDE_PLUGIN_ROOT}/scripts/approval-stop/hook.py" stop || true`, timeout 5. The file's
  `description` gains, after "a worker's stop gate,": " a turn that ends in chat after a classifier-denied call sent
  back once,".
- **Wiring in its own block.** In workflow `start.ts`, the `createApprovalStop` call, its `addHookHandler`, and its six
  event subscriptions sit together in one new block right after the `CHECKLIST_HOOK` registration (near L724–746),
  opened by a one-line comment. A peer session ("Enforced Board") may also edit the workflow plugin; one
  self-contained block keeps a rebase clean. It edits no existing statement.
- **Deletes nothing.** The ClaudeCode.md sentence this check replaces is task 06's to delete.

GIVEN a main agent's call denied by the auto-mode classifier this turn, and no form open WHEN the turn stops THEN the
stop is blocked once with the reminder naming the denied tool.
GIVEN that send-back WHEN the continued turn stops again with still no form THEN it passes.
GIVEN a denied call and a form open at the stop WHEN the turn stops THEN it passes.
GIVEN a denial in one turn WHEN `chat.turnFinished` fires and a later turn stops with no denial THEN it passes.
GIVEN a subagent's denied call, or a session with no `WIGLEY_SESSION_ROW` WHEN the hook runs THEN it asks no app.

Tests:
- `src/plugins/workflow/main/approval-stop.test.ts` (new), one table test
  `approvalStop_SendsBackADeniedTurnOnce` over `createApprovalStop` with a fake `formOpen`, each row a list of steps
  (`denied` with a tool, `stop`, `note` event, `forget`, form open) and the expected last reply:
  1. denied `Bash`, stop → `{ remind: true, text: <pinned text with `` `Bash` ``> }`
  2. stop with no denial → `{}`
  3. denied `Bash`, form open, stop → `{}`
  4. denied `Bash`, stop, stop → second reply `{}`
  5. denied `Bash`, `turnFinished`, stop → `{}`
  6. denied `Bash`, `turnStarted`, stop → `{}`
  7. denied `Bash`, `forget`, stop → `{}`
  8. denied `Bash`, denied `Edit`, denied `Bash`, stop → text names `` `Bash`, `Edit` ``
  9. denied with no `tool`, stop → text with `your call`
  10. denied `Bash` in session `a`, stop in session `b` → `{}`
  11. request `{ mode: 'other' }` → `{}`
  12. denied `Bash`, stop, denied `Edit`, stop → second reply `{}` (a turn is sent back at most once, a later denial
      included)
  The rows 1, 8 and 9 assert the whole text, so `approvalReminderText` needs no test of its own.
- `src/plugins/workflow/main/start.test.ts`, new table test `approvalStop_HearsTheTurnEvents` on
  `startWorkflowPart` (its `hooks` map, `emit` and `openForms`): rows "a denied turn" → `remind: true`, "a form open"
  → `{}`, "after `chat.turnFinished`" → `{}`, and one row per forget event the task wires (`sessions.ended`,
  `sessions.closed`, `chat.sessionClosed`, `chat.sessionCleared`) → `{}`.
- `src/shared/agent-plugin.test.ts`: add two rows to `HOOK_ROWS` (`agentPluginHooks_CommandsNameExistingScripts`):
  `{ event: 'PermissionDenied', matcher: undefined, script: 'scripts/approval-stop/hook.py', mode: 'denied', timeout: 5 }`
  and `{ event: 'Stop', matcher: undefined, script: 'scripts/approval-stop/hook.py', mode: 'stop', timeout: 5 }`.
- `agent-plugin/scripts/approval-stop/tests/test_hook.py` (new), following `completion-check/tests/test_hook.py`'s fake
  app:
  - `test_denied_request_names_the_tool` — a main-agent PermissionDenied input with `tool_name: "Bash"` sends
    `{"mode": "denied", "tool": "Bash"}` and prints nothing, whatever the app replies.
  - `test_stop_output_for_the_app_reply` — table: `{remind: true, text: "x"}` → block with reason `x`; `remind`
    false, blank text, `{}`, no reply → nothing.
  - `test_stop_asks_on_a_continued_stop` — `stop_hook_active: true` still sends `{"mode": "stop"}`.
  - `test_calls_that_ask_no_app` — table over both modes: no `WIGLEY_SESSION_ROW`, an `agent_id`, an unknown mode,
    no mode, input that is not JSON.
  - `test_main_exits_zero` — a raising app call still exits 0 with nothing on stdout.

Done when: the files above compile and lint; the test gate runs the tests above. The live check that a real auto-mode
denial reaches `denied` and the stop is sent back is deferred to "08 Final verification". `scripts/readme-coverage.test.mts`
passes: this task names the new `PermissionDenied` event and `scripts/approval-stop/` in `README.md`, beside the
existing hook lines, in the same commit.

Docs (same commit):
- `agent-plugin/scripts/relay/README.md` § The relay, Hook calls, the clients list: a new bullet after the stop-gate
  bullet for the approval-stop hook (`scripts/approval-stop/hook.py denied|stop`, hook `workflow.approvalStop`,
  requests `{ "mode": "denied", "tool"?: str }` and `{ "mode": "stop" }`, reply `{ "remind": bool, "text"?: str }`),
  saying `denied` runs on Claude Code's `PermissionDenied` event and prints nothing, `stop` prints the same block as the
  completion-check hook, both ask only for an app session's main agent, and `stop` asks even when `stop_hook_active`
  is true since the app keeps the once-per-turn limit.
- `docs/features/workflow/design.md`: a new bullet after **The checklist hook** bullet, **The approval stop check**,
  saying what the handler marks, what clears it, the three conditions of a send-back, the once-per-turn limit, and
  that it covers every app session's main agent.

Commit: one commit for the group.

## Proof

Commit 0af9deff8 · proof: diff read: approval-stop.ts (APPROVAL_STOP_HOOK, createApprovalStop, approvalReminderText, note/forget/handler), hook.py denied/stop, hooks.json PermissionDenied + 4th Stop hook, start.ts wiring after CHECKLIST_HOOK; typecheck and lint pass · concerns: PermissionDenied tool_name field unchecked live (08 checks); note ignores event type (both clear the mark); README hooks table re-padded
