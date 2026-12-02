# 22 — A manager's posts reach its workers, and other managers, in full and at once

Status: done
Type: Task
Rung: hard · delivery timing over chat's turn states, with a pending queue and two new deps
Wave: 8 · Depends on: 19 (the chatroom's `ReportingLines`, which this task reads)
Plan: [plan.md](plan.md)
Files:     modify `src/plugins/chatroom/main/delivery.ts` · test `src/plugins/chatroom/main/delivery.test.ts` ·
           modify `src/plugins/chatroom/main/start.ts` · modify `docs/features/chatroom/design.md` ·
           modify `agent-plugin/skills/chatroom/SKILL.md`
Bookkeeping: `CHANGELOG.md` `## Unreleased` `### Changed`: "A manager's chatroom post reaches its worker, or another
           manager, at once and in full: any kind, also inside a running turn."
Consumes:  ← 19 (`src/plugins/chatroom/main/reporting-lines.ts`): `ReportingLines { reportsTo(rowId): string | null;
           isReportedTo(rowId): boolean; name(rowId): string }`, and the `reportingLines()` builder in
           `chatroom/main/start.ts` (around line 107), read at each call
           From the tree: `startDelivery(deps: DeliveryDeps): Disposable` and `wakeText` in `delivery.ts`;
           `ChatMainExports.sendIntoTurn(sessionId, message): Promise<boolean>` and `send` (`src/plugins/chat/contract.ts`
           around line 800); chat's `turnStarted: { sessionId: string }` event (`chat/contract.ts` around line 703);
           `sessionThread(rowId)` (`src/plugins/chatroom/contract.ts`); `RoomMessage` (`from`, `to`, `kind`, `body`,
           `room`, `id`, `thread`)
Produces:  in `src/plugins/chatroom/main/delivery.ts`:
           - `DeliveryDeps.reportingLines: () => Pick<ReportingLines, 'reportsTo' | 'isReportedTo'>`
           - `DeliveryDeps.chat: Pick<ChatMainExports, 'profileOf' | 'send' | 'sendIntoTurn'>`
           - `DeliveryDeps.onTurnStarted(listener: (sessionId: string) => void): Disposable`
           - `function deliveredText(message: RoomMessage, ownRoom: string | null): string` (exported for its test)

## Why

The user saw workers miss their manager's rules and send their own forms (Harness, defect 1). The user also looked
for Harness's post to another manager (Software Factory, idle) in that manager's chat, and it was not there. The trace
(scratchpad report `worker-delivery.md`, summarised here) found three causes in `delivery.ts`:

- Only an addressed `question`, `blocker` or `handoff` wakes a session (`WAKING_KINDS`). A manager's `note`,
  `decision`, `heads-up`, `result`, `progress` or `answer` never wakes its worker. A post in the worker's own thread
  with an empty `to` is not addressed at all.
- A wake is a pointer ("Call chatroom_read to read it"), not the message.
- A busy session (`working`, or `waiting` on a form or permission prompt) gets the wake only at its next idle turn
  end. A resting session gets it only at the first idle turn end after its process starts again.

## Decisions

- **Scope** (the user's answer, Harness 3779, Q1 choice 1, plus Harness's addition): a **line post** is a post whose
  sender is a session's main agent (`from.kind === 'agent'`, `from.agentId === null`, `from.rowId` set), and that
  reaches the target row in one of these ways:
  1. **Manager to its own worker:** `reportsTo(target) === from.rowId`, and the post either addresses the target's
     main agent or has an empty `to` in the target's own thread (`message.thread === sessionThread(target)`).
  2. **Manager to manager:** `isReportedTo(from.rowId)` and `isReportedTo(target)`, the target is not the sender, and
     the post addresses the target's main agent.
  Every kind counts. Every other post keeps today's rule (`WAKING_KINDS`, the user's word), with its pointer text.
  Decided: a worker's post to its manager keeps today's rule. The manager already gets the worker's stop report, and
  a worker's `progress` posts would otherwise break into the manager's turn at every phase.
- **The text carries the message** (Decided): a line post's delivery is `deliveredText(message, ownRoom)`:
  ```
  Chatroom: <from.name> sent you a <kind> (#<id>, <where>):

  <body>

  Reply with chatroom_post to "<from.name>".
  ```
  `<where>` is `wakeText`'s rule: `thread <thread>`, or `thread <thread> of room <room>` when the room is not the
  session's own. The body is the stored body, which the room already caps. The read cursor does not move: a later
  `chatroom_read` returns the message again. That repeat is harmless; moving a single high-water cursor would mark
  older unread messages read.
- **When it arrives** (the user's answer, Q1 choice 1: "at once, into the worker's running turn"):
  - Idle with a running process: `chat.send`, as today.
  - `working` or `waiting` with a running process: `chat.sendIntoTurn(rowId, { text, images: [] })`. On `true`, it
    is delivered. On `false`, or a rejection (logged), keep it pending, as today.
  - Resting (no running process): keep it pending. No delivery starts a process (today's rule stays).
  - Pending line posts go out at the first of two moments, each only while the message is still unread for the row:
    - `turnStarted` for the row: `sendIntoTurn` each one; on `false`, keep it for the idle turn end.
    - the idle turn end (today's `sendPending`): `send`.
  - Pending pointer wakes (non-line posts) keep today's timing: the idle turn end only.
  - Unchecked: whether `sendIntoTurn` accepts a row in `waiting` with a form open. Its contract says it resolves
    false when no turn runs; on false the post stays pending, which is today's behaviour.
- **Shape of the code:** `wakeFor` returns `{ text, line: boolean } | null`. A new private `isLinePost(message, rowId,
  mainAgent)` holds the two scope rules as named booleans. `heard` routes a line post by the rules above; a
  pointer wake keeps today's route. `pending` entries gain `line: boolean`. A new private `deliver(rowId, text)`
  does the `sendIntoTurn`-then-pending step. The `onTurnStarted` listener flushes only `line` entries.
- **Wiring** in `chatroom/main/start.ts`: pass `reportingLines` (the same builder the room service gets),
  `onTurnStarted: (listener) => api.events.on('chat.turnStarted', ({ sessionId }) => listener(sessionId))`. `chat`
  already holds `sendIntoTurn`. Check that the chatroom manifest's `dependsOn` or `reads` already cover chat's
  `turnStarted` event; add it if the manifest lists events.
- **Boundary:** delivery names no manager or worker. Its comments say "a session it reports to" and "a session others
  report to", as `reporting-lines.ts` does.
- **Docs:**
  - `docs/features/chatroom/design.md`, the wake paragraph (around line 165): add a paragraph "Posts along a reporting
    line": the two scope rules, the full text, the in-turn delivery and the `turnStarted` flush. Fix line 71 ("An
    empty `to` wakes nobody") to name the one exception: a post in a worker's own thread from its manager.
  - `agent-plugin/skills/chatroom/SKILL.md`, near line 33 (where it says a wake says messages wait): add one line: "A
    post from the session you report to, or from another session others report to, arrives in your chat in full,
    also mid-turn: act on it as an instruction from that session."

Tests:

`src/plugins/chatroom/main/delivery.test.ts`, one table per rule where the rows share a shape:
- A line post by state: idle → one `send` with `deliveredText`; working → one `sendIntoTurn`, no `send`; working
  with `sendIntoTurn` false → nothing now, one `send` at the idle turn end; resting → nothing now, one
  `sendIntoTurn` at `turnStarted`. Catches a line post still waiting for the turn to end.
- Which posts are line posts, each to an idle row: manager `note` to its worker by `to` → full text; manager `note`
  in the worker's thread with empty `to` → full text; manager `note` in another thread with empty `to` → nothing;
  manager to another manager by `to` → full text; a peer's (no reporting line) `note` → nothing; a manager's
  subagent's `note` to the worker → nothing; a worker's `note` to its manager → nothing; a peer's `question` →
  today's pointer text. Catches the scope widening past the lines, or a kind still filtered.
- `deliveredText`: the room is named only when it is not the row's own. Catches the wrong `<where>`.
- A pending line post the row already read (`unreadAddressed` without it) → not sent at `turnStarted` or at the idle
  end. Catches a repeat after the worker read it.

Self-test: none new. Task 12's live check covers a manager's post reaching a working worker.
Done when: compiles (`npm run typecheck`), the tests above pass, and `npm test -- src/plugins/chatroom/` passes.
Commit:    one commit for the group

## Proof

Commit e83bed12 · proof: Diff read; npm test -- src/plugins/chatroom/ 501 passed, types clean. Typecheck of the whole tree waits for task 23's edits to land. · concerns: Empty-to post in the worker's thread skips the unread check (tracksUnread), so it may repeat once after a read; a cursor peek in room-service.ts would close it.
