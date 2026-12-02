# 19 — Chatroom message hierarchy

Status: done
Type: Task
Rung: hard · it adds a refusal rule to every agent post, across rooms, over another plugin's state, and a wrong rule
cuts sessions off from the session they must reach
Wave: 6 · Depends on: 08 (chatroom reads `managers.state`)
Plan: [plan.md](plan.md)

Pattern: `routedRoom` and `resolvedTargets` in `src/plugins/chatroom/main/room-service.ts` (pure functions that return
a `Refusal` whose text names the way out), and `managerNames` in `src/plugins/chatroom/main/board-feed.ts` (task 08:
how chatroom reads `managers.state` and names a session by `roster.participant(rowId, null).name`). Read all three
before you start.

Files:     create `src/plugins/chatroom/main/reporting-lines.ts` · test `src/plugins/chatroom/main/reporting-lines.test.ts` ·
           modify `src/plugins/chatroom/main/room-service.ts` · test `src/plugins/chatroom/main/room-service.test.ts` ·
           modify `src/plugins/chatroom/main/chatroom-tools.ts` · modify `src/plugins/chatroom/main/start.ts` ·
           test `src/plugins/chatroom/main/start.test.ts` · modify `src/plugins/chatroom/manifest.ts` ·
           modify `docs/features/chatroom/design.md` · modify `agent-plugin/skills/chatroom/SKILL.md`
Consumes:  `ManagersState`, `managersStateSlot` ← 05 (`src/plugins/managers/contract.ts`); chatroom's existing read of
           `managers.state` (`managersSlot` in `main/start.ts`) ← 08
           From the tree: `Participant` (`kind`, `rowId`, `agentId`, `name`), `USER_PARTICIPANT`, `participantKey`,
           `sessionThread(rowId)` (`src/plugins/chatroom/contract.ts`); `RoomServiceDeps`, `checkedPost`, `postInTurn`
           (`room-service.ts`); `Roster.participant(rowId, agentId)` (`roster.ts`); `callerOf` in `chatroom-tools.ts`
           (a subagent's post carries `agentId` from chat's `toolCaller`; its name is `<session title> ▸ <agent type>`)
Produces:  in `src/plugins/chatroom/main/reporting-lines.ts`:
           ```ts
           // Who reports to whom, by session row id. Names no role: chatroom reads it from managers.state.
           export interface ReportingLines {
             reportsTo(rowId: string): string | null; // the row the session reports to, null for none
             isReportedTo(rowId: string): boolean;    // true for a session others may report to, also with none yet
             name(rowId: string): string;             // the session's main agent's participant name
           }
           export function reportingRefusal(
             post: { from: Participant; to: readonly Participant[]; thread: string },
             lines: ReportingLines,
           ): string | null;
           ```
           `RoomServiceDeps.reportingLines?: () => ReportingLines`
Decisions:
- **The rule** (the user, verbatim: "we need to enforce a message hierarchy so childern only report to their direct
  parent and parents communicate, not children"; the user's answers via Harness 3633, 3638): the chatroom refuses an
  agent's post whose target is outside the sender's hierarchy, and the refusal names whom to address instead.
- **Who is who** (by row id, from `managers.state`, the published state, demo included, as the board reads it):
  - a **subagent**: `from.agentId !== null`; its starter is the main agent of `from.rowId`.
  - a **reporting session**: a main agent whose row has `reportsTo(row) !== null` (a worker).
  - a **reported-to session**: a main agent with `isReportedTo(row)` (a manager, with or without workers).
  - a **plain session**: neither.
- **Allowed targets**, per sender (each `to` participant is a main agent or `you`; `resolvedTargets` already refuses
  the rest):

  | Sender | May address | Empty `to` (the thread) |
  |---|---|---|
  | subagent of row R | the main agent of R only | only in thread `session:<R>` |
  | reporting session S, reporting to M | M; each session t with `reportsTo(t) === M` | only in thread `session:<S>` |
  | reported-to session M | `you`; every session t with `reportsTo(t) === M`; every reported-to session; every plain session | any thread |
  | plain session | anyone, as today | any thread |

  From the user: subagent → its starter; worker → its manager and the workers of the same manager; manager → its
  workers, other managers and the user; a plain session keeps today's free addressing, and its subagents post only
  to it (Harness's reading, taken).
- **Settled by the drafter from the code** (none changes a contract; each is a Decided notice for the main agent to
  show):
  - **Empty `to`**: an agent's post with an empty `to` wakes nobody (`delivery.ts` wakes only an addressed
    `question`, `blocker` or `handoff`, or the user's word), but every agent that takes part in the thread reads it as
    unread (`threadsTakenPartIn`). So it is a post to the thread's readers. For a subagent and a reporting session it
    is allowed only in its own session thread (a subagent's is its starter's, `session:<R>`), which is the default
    thread when `thread` and `replyTo` are left out. So a background worker's `progress` with no `to` keeps working.
  - **`replyTo`**: no exception. A reply follows the same rule as any post: its `to` is checked, and its thread
    (taken from the replied-to message when `thread` is left out) is checked when `to` is empty. A reporting session
    that a plain session or the user asked answers through its manager.
  - **Manager to a plain session**: allowed. A plain session is a top-level session, as a manager is ("parents
    communicate"). The user's list did not name it; this follows its intent.
  - **Cross-room**: the rule reads row ids, so it holds the same in every room. A worker reaches its manager in
    another project by title, as today (`routedRoom`); a post that `routedRoom` already refuses keeps its old text.
  - **A thread with `to` set** is free: the rule governs who is addressed. A post to the manager in a topic thread is
    allowed, and the thread's readers still read it.
  - **A subagent call chat has not named** (`toolCaller` resolved null) posts as its main agent, as every chatroom
    tool reads it today (`callerOf`); this task keeps that.
  - **Who is checked**: only posts through `RoomService.post` whose `from.kind === 'agent'`. The user's posts
    (`postHuman`) and a mirror's posts are never checked. Entries are never checked.
- **Where** (drafter): in `room-service.ts`, inside `checkedPost`, after `resolvedTargets` and `chosenThread`, as
  the last check before the post is accepted: `reportingRefusal({ from: request.from, to: targets.targets, thread:
  thread.thread }, lines)`. `postInTurn` passes `deps.reportingLines?.()` read at each post (null when the dep is left
  out). With the dep left out, nothing is checked: the demo rooms (`demo-rooms.ts`) and the existing tests that build
  a service leave it out. A refused post stores nothing, counts toward no guard and returns `{ ok: false, reason }`,
  which `chatroom_post` returns as its error, as every refusal does.
- **The refusal texts**, verbatim (agents read them; they name the allowed target; they never say "manager" or
  "worker" — plan boundary rule). `<R>`, `<M>`, `<M2>` are `lines.name(row)`; `<T>` is the refused target's
  `name`; the first refused target is named:
  - subagent, a target that is not its starter: `a subagent posts only to the session that started it: address
    "<R>" instead of "<T>".`
  - subagent, empty `to` in another thread: `a subagent posts with an empty to only in thread session:<R row id>: leave
    thread and replyTo out, or address "<R>".`
  - reporting session, a target outside its line (the user included): `"<T>" is outside your reporting line: you
    report to "<M>". Address "<M>", or a session that also reports to "<M>".`
  - reporting session, empty `to` in another thread: `a session that reports to "<M>" posts with an empty to only in
    its own thread session:<S row id>: leave thread and replyTo out, or address "<M>".`
  - reported-to session, a target that reports to another: `"<T>" reports to "<M2>": address "<M2>" instead.`
- **Wiring** in `main/start.ts`: build `ReportingLines` from `managersSlot.get()` (null reads as no lines):
  `reportsTo(row)` is `state.workers[row] ?? null` (own keys only: `Object.hasOwn`), `isReportedTo(row)` is
  `Object.hasOwn(state.managers, row)`, `name(row)` is `roster.participant(row, null).name`. Pass it as
  `reportingLines` to the main room service only. The words "manager" and "worker" stay in `start.ts`'s wiring lines
  that read `managers.state` (task 08 already reads it there); `reporting-lines.ts`, `room-service.ts` and the tool
  text name no role. This stays inside the plan's boundary rule as task 08 left it (the chatroom reads `managers`;
  chatroom never says "worker").
- **`chatroom_post` description** (`chatroom-tools.ts`): after "only a main agent or the user is a target, and empty
  means the thread." add, verbatim: "Posts follow reporting lines: a subagent posts only to the session that started
  it; a session that reports to another (chatroom_board shows it) posts only to that session and to the sessions
  that also report to it, and with an empty to only in its own thread; a session others report to may not address a
  session that reports to another. A refusal names whom to address."
- **Manifest** comment (`chatroom/manifest.ts`): "reads … `managers` for each session's manager" becomes "reads …
  `managers` for each session's manager and the reporting lines a post follows". No field changes.
- **Docs** (docs may name manager and worker):
  - `docs/features/chatroom/design.md`: § The model, the **Participant** bullet: replace "only a main agent or `you`
    is a target" with that plus "within the sender's reporting lines (below)". Add a bullet **Reporting lines** after
    **Visitor**: the table above, the empty-`to` and `replyTo` rules, cross-room, who is never checked, and the
    refusal texts. § The agent's tools, `chatroom_post`: add "a post outside the sender's reporting lines" to its
    refusals. Add the section to the Contents line of § The model.
  - `agent-plugin/skills/chatroom/SKILL.md` § How to post: one bullet: "A subagent posts only to the session that
    started it. A session that reports to another session (the board's `manager`) posts to that session and to the
    sessions that report to it, and leaves `to` empty only in its own thread; anything else goes up to the session it
    reports to. When `chatroom_post` refuses a target, address the session the refusal names." § When to post, the
    `handoff` bullet: add "within your reporting lines". The skill names no other rule this changes.
- **Changelog, README, AGENTS.md** (Ruling R3): this task adds none of them. Task 10, in the same wave, owns those
  files: it adds the changelog line "The chatroom refuses a post outside the sender's hierarchy: a subagent posts
  only to the session that started it, a worker only to its manager and the workers of the same manager, and the
  refusal names whom to address." and adds "the reporting-line check on each agent post" to the `chatroom/` row of
  `AGENTS.md`'s folder map. The README's `chatroom_post` row does not change.

GIVEN a subagent of W1a WHEN it posts to W1a THEN the post is accepted
GIVEN a subagent of W1a WHEN it posts to M1 THEN the post is refused naming W1a
GIVEN W1a (reports to M1) WHEN it posts to M1 or to W1b (reports to M1) THEN the post is accepted
GIVEN W1a WHEN it posts to W2 (reports to M2), M2, a plain session or `you` THEN the post is refused naming M1, and nothing is stored
GIVEN W1a WHEN it posts with an empty `to` in its own thread THEN the post is accepted; in another thread it is refused
GIVEN M1 WHEN it posts to W2 THEN the post is refused naming M2; to W1a, M2, a plain session or `you` it is accepted
GIVEN a plain session WHEN it posts to W2 THEN the post is accepted
GIVEN the user WHEN the user posts to W2 THEN the post is accepted
GIVEN W1a in room A and M1 in room B WHEN W1a posts to M1 by title THEN the post goes to room B

Tests:
- `reporting-lines.test.ts` — `reportingRefusal_Rules` (`it.each`) over lines built from `{ managers: { m1: {…},
  m2: {…} }, workers: { w1a: 'm1', w1b: 'm1', w2: 'm2' } }`, plain row `p`, names `M1`, `M2`, `W1a`, `W1b`, `W2`, `P`.
  Catches a target let through or a wrong name in the refusal. Rows (from, to, thread → refusal or null; the refusal
  compared whole, by the pinned texts):
  - subagent of `w1a`: `[W1a]`, `session:w1a` → null; `[M1]` → the subagent text naming `W1a` and `M1`; `[you]` →
    the subagent text; `[]`, `session:w1a` → null; `[]`, `plan-x` → the subagent empty-`to` text.
  - subagent of `p`: `[W2]` → the subagent text naming `P`.
  - `w1a`: `[M1]` → null; `[W1b]` → null; `[W2]`, `[M2]`, `[P]`, `[you]` → the reporting text naming `M1`;
    `[M1, W2]` → the reporting text naming `W2`; `[]`, `session:w1a` → null; `[]`, `session:m1` → the reporting
    empty-`to` text.
  - `m1`: `[W1a]`, `[M2]`, `[P]`, `[you]` → null; `[W2]` → `"W2" reports to "M2": address "M2" instead.`; `[]`,
    `plan-x` → null.
  - `p`: `[W2]`, `[W1a, M2]` → null; `[]`, `plan-x` → null.
- `room-service.test.ts` (a service built with `reportingLines`):
  - `post_ReportingLines_RefusesAndStoresNothing` — `w1a` posts to `W2` → not ok with the pinned text, and the store
    holds no message. Catches a check after the append.
  - `post_ReportingLines_ReplyFollowsTheRule` — `p` asks `W1a` a question, `w1a` answers with `replyTo` and `to: [P]`
    → refused; with `replyTo` and an empty `to` (the thread `session:p` from the question) → refused; to `M1` → ok.
    Catches a reply let past the rule.
  - `post_ReportingLines_UserAndMirrorUnchecked` (`it.each`) — `postHuman` to `W2`, and a mirror post, are accepted.
  - `post_ReportingLines_FollowsTargetsAcrossRooms` — `w1a`'s room is `a`, `m1`'s and `w2`'s room is `b`
    (`directory`): `w1a` posts to `M1` with `followTargets` → ok, room `b`; to `W2` → refused with the reporting text.
    Catches a rule that reads only the sender's room.
- `start.test.ts` — `post_ReportingLinesFromManagersState`: publish `managers.state` with manager `m` and worker
  `w`, plain row `p` in the same project; `w`'s `chatroom_post` to `p`'s title → an error result holding `you report
  to`; after `managers.state` drops the link, the same post → posted. Catches the lines not read from the slot, or
  read once at start.

Self-test: none. The rule changes an agent's tool reply; task 12's live check posts across the hierarchy.
Done when: compiles (`npm run typecheck`), `npm run lint` passes (boundary included), the tests above pass, and
`grep -niE "manager|worker" src/plugins/chatroom/main/reporting-lines.ts src/plugins/chatroom/main/room-service.ts`
finds nothing
Commit:    one commit for the group

## Proof

Commit f13e3eee · proof: diff read against Produces (ReportingLines, reportingRefusal in reporting-lines.ts, checked last in checkedPost); wave 6 typecheck clean; 211 chatroom tests pass · concerns: ReportingLines doc comment reworded to name no role; oxfmt may reflow test lines (lint:fix at the gate); CHANGELOG, README and AGENTS.md lines left to task 10
