# 01 — Fake harness tells the truth about delivery and ids

Status: done
Type: Batch
Rung: deep · crosses chat's host-id lifecycle and its async `hostSessionIdSettled` waiters
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Three manager test-tooling follow-ups, fixed together because each breaks a drive run of the fake harness.

Files:
- modify `src/shared/fake-agent-harness.ts`
- modify `src/main/main.ts`
- modify `src/plugins/chat/main/chat-sessions.ts`
- modify `src/plugins/chat/main/selftest-script.ts` (~322: `HOST_ID` becomes `fake-session-([0-9a-f]+-)?[0-9]+`, since
  the composition root's `fakeAgents` passes a run tag; grep the other drive and self-test scripts for the old shape)
- test `src/shared/fake-agent-harness.test.ts`
- test `src/plugins/chat/main/chat-sessions.test.ts`

Consumes:  none
Produces:
- `createFakeAgentHarness(clock, files, timers, identity = FAKE_IDENTITY, runTag: string | null = null)` in
  `src/shared/fake-agent-harness.ts` (a fifth, optional parameter)
- `adoptHostId` in `src/plugins/chat/main/chat-sessions.ts` rejects the row's host-id waiters when the move fails

Decisions:
- **Delivery.** The fake's live user entry (`emitUserEntry`, today `delivery: null` at ~1891) follows the lifecycle
  `src/contracts/agent.ts` `UserDelivery` names, as the Claude adapter does (`src/plugins/claude-code/main/session-fold.ts`
  ~944 `sent`, ~999 `received`): a send that starts a turn emits the entry with `delivery: 'sent'`, then the same entry
  id again with `delivery: 'received'`, both in the microtask that takes the message in and before any reply entry of
  that turn. The `fake: end` send (`FAKE_END_TEXT`, the `startsTurn` false path) emits it once with
  `delivery: 'notReceived'`. Both steps are needed: `takeIn` (`chat-sessions.ts` ~2258) confirms on any non-null
  delivery, and `settleTitleCandidate` (~4900) waits on a `sent` entry for the next one, so an entry left at `sent`
  would never title a session started by its first message.
- The past-session history (`fakeHistory`, ~1245) keeps `delivery: null`: saved history tracks nothing, as the
  contract says.
- **Ids.** `mintedSessionIds` stays a per-harness counter; with `runTag` null the minted id stays
  `fake-session-<n>`, so every existing test that names `fake-session-1` keeps passing; with a tag it is
  `fake-session-<runTag>-<n>`. `fakeAgents` in `src/main/main.ts` (~418, the drive's and `--harness fake`'s harness)
  passes `randomHex()` (the composition root's `randomHex`, ~493), so ids minted in one app process never equal the
  ids of rows restored from an earlier one. The demo's harnesses (`src/plugins/demo/main/start.ts` ~46) and chat's
  return fixture (`src/plugins/chat/main/start.ts` ~711) pass none: neither restores rows across a restart.
- **Hang.** `adoptHostId`'s catch (~2950, `session.owned.setHostSessionId(id)` throwing on an id another session
  holds) still logs `session <id> not moved to host <host id>: <error>` and leaves the row as it was, and now also
  calls `rejectHostIdWaiters(session, <the same text>)` (~2453) before returning, so a drive `chat.start` waiting in
  `hostSessionIdSettled` (`chat/main/start.ts` ~215, ~803) rejects with that text instead of holding the drive queue.

GIVEN a fake session in a running turn WHEN chat `sendIntoTurn` writes a message the turn takes in THEN it resolves
true and the message is written once (no fallback `send`)
GIVEN a fake harness created with a run tag WHEN two starts with a null `sessionId` run THEN their ids are
`fake-session-<tag>-1` and `fake-session-<tag>-2`
GIVEN a row whose harness reports a host id another session already holds WHEN the report arrives THEN the row's
`hostSessionIdSettled` call rejects with the `not moved to host` text and the row keeps its old host id

Tests:
- `src/shared/fake-agent-harness.test.ts`: the rows that assert `delivery: null` on a live send's user entry (~518,
  ~900, ~1541, ~1644; ~377 is history and stays) change to the `sent` then `received` pair, and the `fake: end` row
  to `notReceived`. The minted-id test (~240-265) becomes a table over `runTag`: `null` → `fake-session-1`,
  `fake-session-2`, `s-9`; `'a1b2'` → `fake-session-a1b2-1`, `fake-session-a1b2-2`, `s-9`.
- `src/plugins/chat/main/chat-sessions.test.ts`: `sendIntoTurn_FakeTurnTakesItIn_ResolvesTrueAndWritesOnce` —
  breaks if the fake's entry carries no delivery again (today it resolves false); asserts the resolved value and the
  fake process's `send` call count.
- `src/plugins/chat/main/chat-sessions.test.ts`: `hostSessionIdSettled_ReportedIdHeldElsewhere_Rejects` — breaks if
  the catch returns without settling the waiters; arranges a second row whose process reports the first row's host
  id, asserts the rejection text names that id and the row's `hostSessionId` is unchanged.

Done when: `npm run typecheck`, `npm run lint` pass; the test gate runs the tests above plus every test that builds
the fake harness (`grep -rl "createFakeAgentHarness\|fakeAgents" src`), since `sent` then `received` changes when a
hand-off settles for each of them. The drive checks (a second
`chat.start` after a `restart`; a form hand-off sent once under the fake) are in `17-final-verification.md`.

Commit:    one commit for the group

## Proof

Commit da7dbd5c9 · proof: diff read: Produces present; wave 1 typecheck and lint pass (after cd31f953f, a46d8c079 oxfmt) · concerns: fake sends now confirm (sent then received), so other suites building the fake may change outcome at the gate; a refused host-id move leaves later hostSessionIdSettled calls waiting until close; followups.md auto-retro queue entry names the id collision this fixes
