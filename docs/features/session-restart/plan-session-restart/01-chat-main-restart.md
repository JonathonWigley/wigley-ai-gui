# 01 — Chat main restart: same conversation, fresh process, then compaction

Status: done
Type: Task
Rung: deep · crosses process lifecycle, async waits, the idle handler and the forms hold through `running`
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/chat/main/chat-sessions.ts` · modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/main/start.ts` · test `src/plugins/chat/main/chat-sessions.test.ts`
Consumes:  `AgentProcess.end(): Promise<void>`, `AgentProcess.compact()` (`src/contracts/agent.ts`); chat-sessions' own `startProcess`, `historyReadOf`, `deps.roles.refresh`, `settleUnheld`, `isLive`/`processStarts`, `endsTheSession`, `startAppCompaction`, `setCompaction`, `compactionEnded`, `updateActivity`, `writeNextQueued`, `writeFirstQueued`, `waits`, `forgetCompaction`, `clearBackground`, `showRestingIdle`, `addNotice`, `refuseWhileWaiting`
Produces:  `ChatSessions.restart(sessionId: string): Promise<void>`; `ChatChannel.restart(sessionId: string): Promise<void>` handled in chat main's `start.ts` with `ignoredInPreview('restart', …)`

Line numbers were measured at plan time (85bd88c70); re-verify them after the preflight rebase.

Decisions:
- `restart` lives beside `clear` and reads as its sibling. Its interface comment states every rule below and in
  `docs/features/agent-chat/design.md` § Restart. The `ChatChannel.restart` comment says it resolves once the
  restarted process has started and its compaction has begun, or once a pending restart is recorded. It rejects
  when the start throws or the row is not held.
- **Guards, in order**:
  1. An unknown session logs `restart for unknown session <id> ignored`.
  2. After `detachAll`, log `restart for session <id> ignored: chat is stopping`.
  3. `refuseWhileWaiting(session)` throws for a row waiting on its harness, as `clear` does.
  4. A row with `hostId === null`, `pendingClear !== null` or `sent === false` has no conversation to resume. It
     gets the info notice `Nothing to restart: this session's next start loads the current rules` and resolves.
- **Unheld process**: a resting row with `unheldProcessId !== null` first runs `settleUnheld`, as a send does
  (`writeAtIdle`, ~4220). If the process re-attaches, the row is running and takes the running path. If the
  re-attach is refused, the old process is gone and the resting path runs. Two processes never run on one
  transcript.
- **Busy and pending**:
  - Busy means any of: a turn running (`isTurnRunning`), a compaction running, `session.attaching !== null`, a
    `restingStart` in flight, or a restart already running.
  - A busy row records one pending restart (a session field, e.g. `restartPending`) and shows the info notice
    `Restart waits for the turn to end` once. `/restart` while a restart is pending or running logs and adds
    nothing.
  - The pending restart runs at the row's next idle point, checked in three places:
    1. The `activity` handler's idle branch (~2571–2598). With a restart pending, it skips `writeNextQueued` and
       does not take its early `return`, so `updateActivity` still runs and `turnFinished` and the turn-finished
       mark fire as usual (managers, factory and auto-compact listen to them). After that, if the row is still
       not busy, it runs the restart. A listener that started a compaction meanwhile leaves the restart pending.
    2. After `compactionEnded`, in place of `writeNextQueued`, when a restart is pending.
    3. After an attach settles.
- **Restart running**: a flag (e.g. `restartRunning`) is set from the moment the restart begins until
  `setCompaction` for its compaction, or until failure. `writeNextQueued`, `writeFirstQueued` and `waits` read it,
  so sends queue, as during a compaction, and nothing writes ahead of the restart's compaction.
- **The swap on a running row**:
  1. `letGoOfProcess(session)`. At idle it returns nothing written and settles any `sendForReview` waiters, as
     `clear` does; `session.pending.clear()`.
  2. Increment `session.processStarts` so `isLive` is false for the old process's events. Then its `ended` (~2700)
     raises no `processEnded`, no exit notice, no `running` false and no turn-finished mark.
  3. The old process's `sessionEnded` must not reach listeners either. The host id is unchanged, so workflow
     (agent-signals, `onMainTurnEnded`), the agents roster, auto-compact and the agent log would read it as the
     current host's end. Make `endsTheSession` (~2617–2639) report nothing for a process a restart superseded.
  4. `await process.end()`. A rejection is logged and the restart goes on. Set `session.process = null`.
  5. Do not set `running` false. `pid` goes null and then takes the new value through `startProcess`.
- **The start**: a restart-only helper, not `startResting`. `startResting` returns false while `running` is true
  (~4324) and calls `writeFirstQueued`. The helper:
  1. awaits `historyReadOf` and `deps.roles.refresh()`;
  2. re-checks `held.get(sessionId) === session && !isDetached`;
  3. calls `refuseWhileWaiting`;
  4. calls `startProcess(session, harness, profile, true)`, a resume of the same host id, which asks
     `addRowInstructions` as any start does;
  5. calls `save()`;
  6. writes no queued row.
  A resting row (no process) runs the same helper and skips the swap.
- **Compaction**: at the new process's first idle (`AgentProcess.compact()` throws until then; do not retry on a
  timer), start the app compaction through `startAppCompaction` and `setCompaction` (trigger `app`) with the reason
  `Restart: loading current rules`, then clear `restartRunning`. A session field marks the compaction as the
  restart's, so an unrelated compaction adds no notice. On its `compactionEnded`:
  - outcome `done` adds the info notice `Session restarted: current rules loaded`;
  - any other outcome, or `startAppCompaction` returning false, adds the error notice `Restarted, but the
    compaction failed: the old rules are still loaded (<outcome or reason>)`.
  Queued rows then go out as after any compaction. The compaction's working stretch emits `turnStarted` and
  `turnFinished` as any app compaction does (auto-compact's today); that is accepted.
- **Start failure**: the old process is already gone, so the row really stops. Tear down explicitly, since the
  non-live `ended` does none of it:
  - `slots.setInfo({ running: false, pid: null })`, `session.process = null`
  - `forgetCompaction`, `pending.clear()`, `clearBackground`, `showRestingIdle`
  - the error notice `Restart failed: <reason>`
  - `save()`, `send('sessionRested', { sessionId, error: null })` as `clear`'s failure path does
  - clear `restartRunning`, then rethrow.
- **Kept**: entries (no `replaceEntries`), queue, delivery hold, review holds, owner, role, headless, active time,
  controls, `sent`.
- **Logs**: `session <id> restarted` at the start, and the outcome line when the compaction ends.

GIVEN an idle running row with a host id
WHEN `restart` is called
THEN the old process's `end` resolves before the new start, the new start passes `resume` with the same host id,
`chat.session.running` never publishes false, no `processEnded` and no `sessionEnded` `agentEvent` is emitted, no
exit notice shows, a compaction with reason `Restart: loading current rules` runs, and on its `done` end the entries
gain `Session restarted: current rules loaded` with every earlier entry kept.

GIVEN a row mid-turn with a queued message
WHEN `restart` is called
THEN `Restart waits for the turn to end` shows once, a second `restart` adds nothing, `turnFinished` still fires at
the turn's end, the restart runs then, and the queued message is written only after the restart's compaction ends.

Tests (in `chat-sessions.test.ts`, over the fake harness: held ends through `isEndHeld`, start failures through
`throwStartFailure`). One test per behaviour, with cases in a table where they share a shape, each named by the
break it catches (`wigley:writing-tests`):
- the idle restart above: start order, `running` history on `chat.session`, no `processEnded` or `sessionEnded`, no
  exit notice, the compaction reason, the done notice;
- the mid-turn wait above, `turnFinished` included;
- a send during the restart, before its compaction starts, queues, and exactly one process start is recorded;
- waits as a table: while attaching, while a `restingStart` is in flight, while a compaction runs; each restarts at
  the following idle;
- a resting row with a host id starts with `resume`, then compacts; one with an unheld process settles it first;
- nothing-to-restart as a table: no host id, a pending clear, `sent` false;
- guards as a table: unknown row and detached are logged; a row waiting on its harness throws;
- a start that throws: the `Restart failed:` notice, `running` false, the row resting, the promise rejecting;
- a compaction that ends `interrupted`: the `Restarted, but the compaction failed` notice;
- kept state: owner, role, headless and the delivery hold are unchanged after a restart;
- the instructions reader (`addRowInstructions`) is asked again by the restart's start.

Done when: the tests above pass; `npm run typecheck`, `npm run lint` and `npm test -- src/plugins/chat` pass.
Commit:    one commit for the group

## Proof

Commit 7ee28b283 · proof: diff read: restart in ChatSessions, ChatChannel and start.ts handler present, ChatMainExports untouched; typecheck passes; lint's chat files clean after an oxfmt commit (73e012db9), pre-existing lint failures elsewhere (managers card-line test layer import, managers layout.css raw length, other files' format) untouched · concerns: interrupt hold cleared by beginProcess so held rows may write after the restart compaction; restartedProcessStart relies on end() resolving after ended; idle handling for a pending restart spread over three call sites; tests chain flushRestart (10 flushes)
