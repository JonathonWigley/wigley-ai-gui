# 24 — A worker's question, blocker or handoff reaches its manager in full and at once

Status: done
Type: Task
Rung: standard · one more case in task 22's line-post rule, with table rows; the delivery timing is task 22's, unchanged
Wave: 10 · Depends on: 22 (`isLinePost` and the line delivery in `delivery.ts`, which this task extends)
Plan: [plan.md](plan.md)
Files:     modify `src/plugins/chatroom/main/delivery.ts` · test `src/plugins/chatroom/main/delivery.test.ts` ·
           modify `docs/features/chatroom/design.md` · modify `agent-plugin/skills/chatroom/SKILL.md`
Bookkeeping: `CHANGELOG.md` `## Unreleased` `### Changed`: extend task 22's line to: "A manager's chatroom post
           reaches its worker, or another manager, at once and in full: any kind, also inside a running turn; a
           worker's question, blocker or handoff to its manager arrives the same way."
           `docs/features/followups.md`: two items (below, Decisions).
Consumes:  ← 22, from the tree: `isLinePost(message, rowId, mainAgent, lines)`, `WAKING_KINDS`, `addresses`,
           `deliveredText`, and the `wakeFor` and `heard` flow in `src/plugins/chatroom/main/delivery.ts`; the
           `linePost_Scope` table in `delivery.test.ts` (its row "worker's note to its manager" expects nothing)
Produces:  no new export. `isLinePost` stays private; its rule gains one case.
Decisions:
- **Scope** (Harness 3876, the user's item 3 of Harness 3850): a worker's `question`, `blocker` or `handoff` to its
  manager arrives whole and into a running turn, as task 22's posts do. `progress`, `result`, `note` and every other
  kind keep the old rule: a `progress` post would break into the manager's turn at every phase, and the manager
  already gets the worker's stop report at each turn end.
- **The new case** (drafter): a post is also a line post to row R when all hold:
  1. The sender is a main agent (`agentId === null`) of row S, and S is not R (as today).
  2. `lines.reportsTo(S) === R`: the sender reports to R.
  3. The post addresses R's main agent (`addresses(message, mainAgent)`). An empty `to` does not count: a worker's
     empty-`to` post in its own thread wakes nobody today, and stays so.
  4. `message.kind` is in `WAKING_KINDS` (`question`, `blocker`, `handoff`).
  `tracksUnread` follows from `addresses` (true here), so a post the manager reads before delivery is not sent.
  Update the comment above `isLinePost` and the comment above `startDelivery` to name the new case.
- **Follow-ups** (Harness 3876; the main agent writes them, in `docs/features/followups.md`):
  - A row mark for an unread chatroom message addressed to the session, so a waiting message shows in the side bar.
  - Waking a resting manager: a worker's question, blocker or handoff to a manager with no process running starts
    nothing today; it waits for the manager's next turn.
- **Docs**: `docs/features/chatroom/design.md` § Delivery, "Posts along a reporting line": add case 3 to the numbered
  list, and rewrite the paragraph "A worker's post to its manager is not one" to say only the waking kinds are, and
  why the rest are not. `agent-plugin/skills/chatroom/SKILL.md` line 35: add that a question, blocker or handoff from
  a session that reports to you arrives in full too. `agent-plugin/skills/managing-workers/SKILL.md` is task 20's
  file in this wave: task 11 adds the line there.

GIVEN worker W reporting to manager M WHEN W's main agent posts a `question` to M THEN M gets the whole message, into a running turn
GIVEN the same WHEN W posts a `note`, a `progress` or a `result` to M THEN M gets nothing new (the old rule)
GIVEN the same WHEN W's subagent, or a peer that does not report to M, posts a `question` to M THEN M gets the pointer wake

Tests (`delivery.test.ts`, rows in the existing tables, no new test):
- `linePost_Scope`: keep the row "worker's note to its manager" (expects nothing). Add rows: worker's `question` to
  its manager by `to` → `rM` gets `Chatroom: Worker sent you a question (#1, thread plan-x):\n\n<body>\n\nReply with
  chatroom_post to "Worker".` (match the table's existing names); worker's `blocker` → the same shape; worker's
  `progress` to its manager → nothing; worker's `question` with empty `to` in its own thread → nothing.
- The table that pins `sendIntoTurn` for a working row (the `it.each` after `linePost_Scope`): add one row where the
  worker's `question` reaches a working manager through `sendIntoTurn`.

Self-test: none. Task 12 step 24 gains the live check (the main agent edits step 24).
Done when: compiles (`npm run typecheck`), `npm test -- src/plugins/chatroom/` passes, `npm run lint` passes.
Commit:    one commit for the group

## Proof

Commit afc937a2 · proof: Diff read: isLinePost gains the worker-ask case (reportsTo(sender) === row, addressed, WAKING_KINDS); npm test -- delivery.test.ts 36 passed; typecheck clean (vitest typecheck). · concerns: none beyond: delivery.test linePost_ByState gained an isWorkerAsk field on every row
