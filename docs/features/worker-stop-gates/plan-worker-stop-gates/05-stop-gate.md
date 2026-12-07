# 05 — The stop gate

Status: not started
Type: Task
Rung: deep · crosses Claude Code's Stop-hook chain, the hook relay's deadline, per-worker state across turns, and the mailbox
Wave: 3 · Depends on: 04
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/stop-gate.ts` · test `src/plugins/managers/main/stop-gate.test.ts` · modify `src/plugins/managers/main/start.ts` · modify `src/plugins/managers/manifest.ts` · create `agent-plugin/scripts/stop-gate/hook.py` · create `agent-plugin/scripts/stop-gate/tests/__init__.py` · test `agent-plugin/scripts/stop-gate/tests/test_hook.py` · modify `agent-plugin/hooks/hooks.json`
Bookkeeping: remove the "**A worker's stop as a decision gate**" bullet from `docs/features/followups.md`
Consumes:  `ChecksMainExports.factsOf`, `SessionFacts`, `CheckState`, `checksMainKey` ← 04 · `ownsOpenForm` (`src/plugins/managers/main/owns-open-form.ts`), `mailbox.messagesOf`, `chatSessions.get(id)?.background`, the flows reader's `plan.progress.checked` (exist)
Produces:  in `src/plugins/managers/main/stop-gate.ts`: `export const STOP_GATE_HOOK = 'managers.stopGate'`, `export interface GateOutcome { nudges: number; letThrough: boolean; missing: string[] }`, and `export function createStopGate(deps: StopGateDeps): StopGate` where `interface StopGate { note(sessionId: string, event: CompletionCheckEvent): void; handler: HookHandler; outcomeOf(workerId: string): GateOutcome | null; headsOf(workerId: string): ReadonlyMap<string, string>; eventSent(workerId: string): void; forget(sessionId: string): void }`
Decisions:
- **Pattern.** Follow `src/plugins/managers/main/completion-check.ts` and its hook `agent-plugin/scripts/completion-check/hook.py` (+ its tests) for the handler, the per-turn tracker fed from `chat.turnStarted`, `chat.agentEvent` (not replayed) and `chat.turnFinished`, and the hook script's shape (`session_hello`, `ask_app_reply`, `{"decision":"block","reason":…}`, exit 0 always, 5 s hook timeout in `hooks.json`). Register the hook as a third `Stop` command in `hooks.json` after completion-check. The manifest's dependencies gain `checks` on main.
- **Who is gated.** The hook script requires `WIGLEY_SESSION_ROW` and no `agent_id` (a subagent's stop is never gated). Unlike completion-check, it does **not** skip when `stop_hook_active` is true: the second nudge comes on that stop. The handler answers `{ remind: false }` for any session that is not a worker of a live manager (`managers-state`'s worker-to-manager link, as `stop-reports.ts` finds `managerId`), and for a request whose `mode` is not `stop`.
- **Turn tracker.** Per session, from turn start to turn end: whether any agent wrote a file (`fileWritten`); the main agent's `send_message` calls that finished ok are not trusted from events — instead read `mailbox.messagesOf(managerId, now)` and look for a message from this worker with `at` at or after the turn's start, its `kind` noted (`result`, `question`, `blocker`, or other); `plan.progress.checked` at turn start and at the stop.
- **Changed.** The turn changed a root when it wrote a file, or a root's `head` in `factsOf` differs from `headsOf(workerId)` (the heads recorded at the last stop that went through; empty at first).
- **Missing items**, in this order, each one line in the exact wording of `docs/features/worker-stop-gates/design.md` § The stop gate (times as local `HH:MM`, `<root>` as the root's folder name, `<path> and more` naming the first changed path matching the kind's `paths`):
  1. unreported: changed, and none of — a message to the manager this turn, `ownsOpenForm`, `background > 0`, `checked` rose.
  2. per `CheckState` that is `failed`, `stale` or `none` in a root the session changed, when no `blocker` or `question` went to the manager this turn.
- **Nudges.** Per worker, `nudges` counts blocks since the last stop that went through. Nothing missing: answer `{ remind: false }`, set `nudges = 0`, record heads. Something missing and `nudges < 2`: `nudges += 1`, answer `{ remind: true, text }` where `text` is the missing lines joined by newlines, then the line `Stop blocked <n> of 2 by the worker stop gate.`. Something missing and `nudges === 2`: answer `{ remind: false }`, record the outcome `{ nudges: 2, letThrough: true, missing }`, reset `nudges`, record heads. A blocked stop records `{ nudges, letThrough: false, missing }` too, so `outcomeOf` returns the last outcome; `eventSent(workerId)` (called by 06 after a `worker-stopped` event goes out) clears it.
- **Deadline.** The handler races `factsOf` against 3 s (`services.timers`); on timeout it answers `{ remind: false }` and logs `stop gate: facts of <title> timed out`, recording nothing. A `factsOf` root with `unknown` set adds no check lines for that root.
- **Lifecycle.** `forget` on the same four events completion-check forgets on; `chat.sessionCleared` also clears `nudges` and heads.
GIVEN a worker turn that wrote a file and sent nothing WHEN it stops THEN blocked with the unreported line and `Stop blocked 1 of 2…`; on the next stop, still nothing sent, blocked `2 of 2`; on the third, through with `letThrough: true`
GIVEN a turn that wrote a file and sent a `result` and whose `tests` state is `passed` WHEN it stops THEN through, `nudges` 0
GIVEN `tests` is `failed` and the turn sent a `blocker` WHEN it stops THEN through
GIVEN `live` is `none` after a page change and the turn sent a `result` WHEN it stops THEN blocked with the `live never ran` line
GIVEN a manager's own stop, or a session with no manager WHEN it stops THEN `{ remind: false }` and `factsOf` is never called
GIVEN `factsOf` never settles WHEN it stops THEN through after 3 s, nothing recorded
Tests:     `stop-gate.test.ts` — one table test over the GIVENs above (fake `factsOf`, fake mailbox, fake timers), asserting the exact reason text; `test_hook.py` — the script blocks on `remind: true`, passes on false, on a missing row, on a subagent (`agent_id`), and does not skip on `stop_hook_active: true`; the README hook coverage test passes with the row written ahead.
Done when: `npm run typecheck` passes; the tests above pass; `python3 -m unittest discover -s agent-plugin/scripts/stop-gate/tests` passes.
Commit:    one commit for the group, with the followups bullet removed

## Proof

