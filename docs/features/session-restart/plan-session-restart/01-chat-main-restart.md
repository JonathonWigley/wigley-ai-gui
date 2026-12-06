# 01 — Chat main restart: same conversation, fresh process, then compaction

Status: not started
Type: Task
Rung: deep · crosses process lifecycle, async waits and the forms hold through `running`
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/chat/main/chat-sessions.ts` · modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/main/start.ts` · test `src/plugins/chat/main/chat-sessions.test.ts`
Consumes:  `AgentProcess.end(): Promise<void>`, `AgentProcess.compact()` (`src/contracts/agent.ts`); chat-sessions' own `restingStartOf`/`startResting`, `startProcess`, `startAppCompaction`, `setCompaction`, `compactionEnded`, `addNotice`/`nextNotice`, `refuseWhileWaiting`
Produces:  `ChatSessions.restart(sessionId: string): Promise<void>`; `ChatChannel.restart(sessionId: string): Promise<void>` handled in chat main's `start.ts`

Decisions:
- `restart` lives beside `clear` and reads as its sibling. Its interface comment states every rule in
  `docs/features/agent-chat/design.md` § Restart. The `ChatChannel.restart` comment says it resolves once the
  restarted process is started and its compaction has begun, and rejects when the start throws or the row is not
  held.
- Busy means a turn running (`isTurnRunning`), a compaction running, an attach in progress (`session.attaching`),
  or a `restingStart` in flight. A busy row keeps one pending restart (a per-session field such as
  `restartPending`), shows the info notice `Restart waits for the turn to end` once, and runs the restart from the
  point where the row turns idle. That point is the same place the queue's next write is decided
  (`writeNextQueued` / the idle handling). The restart goes first, and the queue waits behind its compaction. The
  `restart` promise for a pending restart resolves when the deferred restart has started. `/restart` while one is
  pending or running logs and adds nothing.
- With `session.hostId === null`, add the info notice `Nothing to restart: this session's next start loads the
  current rules` and resolve. A row waiting on its harness refuses as `clear` does (`refuseWhileWaiting`). After
  `detachAll`, log `restart for session <id> ignored: chat is stopping`. For an unknown session, log
  `restart for unknown session <id> ignored`.
- The swap:
  1. Mark the old process not live before ending it, the way `letGoOfProcess` does for clear, so its `ended` and
     late events raise no `processEnded`, no exit notice and no turn-finished mark.
  2. `await process.end()`. A rejection is logged and the restart goes on.
  3. Do not call `slots.setInfo({ running: false })`. `pid` is set by the new start.
  4. Start the process through the resting start path with `resume` true, which reads the roles again and asks
     `addRowInstructions`. Do not use `endForClear`, which sets `running` false.
- The window between the old process's end and the new start must not let `writeNextQueued` or a send start a
  second process. The pending or in-flight restart counts as busy for sends: they queue, as during a compaction.
- After the start, start the app compaction through the same path `compact()` uses (`startAppCompaction` plus
  `setCompaction`, trigger `app`) with the reason `Restart: loading current rules`, once the new process accepts
  it. `AgentProcess.compact()` throws while not idle, so call it when the first idle after the start arrives. Do not
  catch the throw and retry on a timer.
- On that compaction's `compactionEnded`:
  - outcome `done`: info notice `Session restarted: current rules loaded`;
  - any other outcome, or `startAppCompaction` returning false: error notice `Restarted, but the compaction failed:
    the old rules are still loaded (<outcome or reason>)`.
  A field on the session marks the compaction as the restart's, so an unrelated compaction adds no notice.
- If the start throws: save, leave the row resting with the error notice `Restart failed: <reason>`, and rethrow.
  The old process is already gone, so the row now rests, as after any exit. `running` false is published in this
  case only, since the process really stopped. The `sessionRested` send matches `clear`'s failure path.
- Kept as they are: entries (no `replaceEntries`), queue, delivery hold, owner, role, headless, active time,
  controls, `sent`. `unheldProcessId` is untouched.
- Log `session <id> restarted` on start, and the outcome line on compaction end.

GIVEN an idle running row with a host id
WHEN `restart` is called
THEN the old process's `end` resolves before the new start, the new start passes `resume` with the same host id,
`chat.session.running` never publishes false, no `processEnded` fires, a compaction with reason
`Restart: loading current rules` runs, and on its `done` end the entries gain `Session restarted: current rules
loaded` with every earlier entry kept.

GIVEN a row mid-turn with a queued message
WHEN `restart` is called
THEN `Restart waits for the turn to end` shows once, a second `restart` adds nothing, and at the turn's end the
restart runs and the queued message is written only after the restart's compaction ends.

Tests (in `chat-sessions.test.ts`, over the fake harness; one test per behaviour, cases in a table where they share
a shape):
- the idle restart above, asserting the start order through the fake harness's recorded calls, `running` history on
  the `chat.session` slot, no `processEnded`, the compaction reason and the done notice;
- the mid-turn wait above;
- a resting row with a host id: starts with `resume`, then compacts;
- a row with no host id: the nothing-to-restart notice, no start;
- a start that throws: the `Restart failed:` notice, the row resting, the promise rejecting;
- a compaction that ends `interrupted`: the `Restarted, but the compaction failed` notice;
- the instructions reader (`addRowInstructions`) is asked again by the restart's start. This pins that the current
  pin is passed.
Name each test by the break it catches (`wigley:writing-tests`).

Done when: the tests above pass; `npm run typecheck`, `npm run lint` and `npm test -- src/plugins/chat` pass.
Commit:    one commit for the group
Bookkeeping: none

## Proof

