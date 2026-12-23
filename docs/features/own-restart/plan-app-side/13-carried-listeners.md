# 13 — What each listener does once

Status: done
Type: Batch
Rung: standard · six small listeners, each settled below
Wave: 4 · Depends on: 04, 08
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/auto-retro/main/retro-queue.ts` · `src/plugins/auto-retro/main/start.ts`
- modify `src/plugins/session-log/main/session-event-log.ts` · `src/plugins/session-log/main/start.ts`
- modify `src/plugins/agents/main/start.ts`
- modify `src/plugins/scoped-agents/main/scoped-agent-service.ts` · `src/plugins/scoped-agents/main/start.ts`
- modify `src/plugins/auto-compact/main/agent-wait.ts` · `src/plugins/auto-compact/main/start.ts`
- modify `src/plugins/usage/main/usage-store.ts` · `src/plugins/usage/main/start.ts`
- test `src/plugins/auto-retro/main/retro-queue.test.ts` · `src/plugins/auto-retro/main/start.test.ts`
- test `src/plugins/session-log/main/start.test.ts` · `src/plugins/session-log/main/recently-closed.test.ts`
- test `src/plugins/agents/main/start.test.ts`
- test `src/plugins/scoped-agents/main/scoped-agent-service.test.ts` · `src/plugins/scoped-agents/main/start.test.ts`
- test `src/plugins/auto-compact/main/start.test.ts`
- test `src/plugins/usage/main/usage-store.test.ts` · `src/plugins/usage/main/start.test.ts`

Trees: wigley-ai-gui@main

Consumes:
- `ChatMainEvents.conversationCarried: ConversationCarried` ← 08
- `LatestUsage` in `src/shared/latest-usage.ts` ← 04

Produces: nothing another task consumes

## Decisions

- Each plugin hears `chat.conversationCarried` and nothing else for a swap. It comes once: at the agent's own turn start in
  the new conversation, or from 16's recovery when the app quit before that. An undone swap sends none.
- An app that quits between the event and the removal of the swap record sends it again at the next start. No listener guards
  against that: the worst is one repeated retro or log line.
- `waits`, the watch on stuck background commands, needs no change: it forgets a row at `chat.processStarted`, and a swap is
  refused while a background command runs.
- Below, `from` is `fromHostSessionId` and `to` is `toHostSessionId`.

**1. auto-retro**
- Today a `cleared` event goes to `afterClear`, and a manager's compaction to `afterStretch`. A swap has neither.
- After: `QueueEvent` gains the kind `carried`, with the row id, both ids, `at`, the profile, the titles, `sent` and
  `isManager`. `start.ts` reads `isManager` from `managersSlot` at the emit, as it does for a compaction, takes `at` from
  the event, skips a demo row with `skipsDemoSession`, and applies it with `applyLoggingQueued`.
- When `from` is in `launched`, the row is a retro's own, whatever its role: `from` becomes `to` in `launched` and in
  `running.hostSessionId`, and nothing is queued.
- Any other row queues the ended conversation. A worker or a row with no role follows the rules of a clear: trigger `clear`,
  a message was sent, no retro command. A manager follows those of a compaction: trigger `managerCompaction`, up to `at`. A
  queued stretch of `from` merges as it does today.
- Ids of past conversations stay: `hostIds` in queued and running items, and a `ManagerRef`'s `hostId`.
- Missed after a quit: wrong. The ended conversation gets no retro, and a running retro's row is not known at its close.

**2. session-log**
- Today `cleared` is the only line with two ids.
- After: `SessionLogEntry` and `EVENT_FIELDS` gain the design's `carried` line: `at`, `event: 'carried'`, `sessionId`,
  `oldHostSessionId` (`from`), `newHostSessionId` (`to`), `projectDir`, `profile`, `titles`, `sent`, and no other field. `at`
  is the event's, not the clock's, so a line written by recovery has the swap's time.
- An event with `ephemeral` writes no line.
- `recently-closed.ts` does not change: `candidateOf` takes `closed` and `cleared` only, so a carried conversation is not
  offered as a closed one.
- Missed after a quit: wrong for good. Scripts find a row's past ids by these lines.

**3. agents**
- Today `rosters` keeps one roster per host of a row, and a host's skills stay listed until the row ends.
- After: the roster of `from` is deleted, and the row's `agents.rosters` key is written from what is left, or deleted when
  nothing is. A row a demo step holds keeps its sample.
- Missed after a quit: harmless. The map is in memory and starts empty.

**4. scoped-agents**
- Today `cleared` moves the saved record's `hostSessionId`, and finds the record by the row id.
- After: the service gains `carried({ sessionId, fromHostSessionId, toHostSessionId })`, which writes `to` in the same
  per-scope order. It finds the record by the row id, or else by `hostSessionId === from`: after a quit chat can restore a
  conversation on a new row id. Its second read, inside the turn, checks the same match before it writes.
- Missed after a quit: wrong. The next ask would resume the ended conversation.

**5. auto-compact**
- Today `latest` keeps a usage per host, `hostIds` the row's host, and `waits` the row's wait on its agents. A compaction's
  end drops the usage and moves the wait on.
- After: `latest` loses `from`, `hostIds` gets `to`, and the row's wait is removed, so its next wait may compact.
  `agent-wait.ts` exports `withoutWait` for it.
- Missed after a quit: harmless. All three are in memory.

**6. usage**
- Today a row's spend is not the sum of its conversations. `withSessionUsage` keeps the row's newest `usage` event, and its
  `spendUsd` is the running process's, which starts at zero. The usage page shows it, and a manager's worker line hands it
  to layouts.
- After: `UsageState` keeps beside the snapshot, per row, a carried spend and each host's last spend that was not null. On
  the event, `from`'s last spend moves into the carried spend. The published `usage.spendUsd` is the carried spend plus the
  present process's, a null counting as zero once something was carried. So no reader changes. With nothing carried, the
  published event is the harness's own object, as now.
- The amount is kept per host because the new process's first `usage` can replace the old one before the event comes.
- `withSessionUsage` takes the host id, which both its callers in `start.ts` have. `withoutSession` drops the row's spend.
- The context meter needs nothing: the new process reports its own size. The compaction display needs nothing: a note turn
  forwards no `compactionStarted`.
- A plain `/restart` still shows the new process's spend alone, as today.
- Missed after a quit: harmless. The spend is in memory, and an app start already loses it.

## Behaviour

GIVEN a worker with a sent message WHEN its conversation is carried THEN one `clear` retro of the old id is queued, and
none of the new.

GIVEN a manager WHEN its conversation is carried THEN one `managerCompaction` retro of the old id is queued, up to `at`.

GIVEN a running retro's own row WHEN it is carried and then closes finished THEN the run ends as done and nothing is queued.

GIVEN a carried row WHEN the session log is read THEN its last line is the `carried` line with both ids.

GIVEN a row whose old conversation started a skill WHEN it is carried THEN the skill leaves the row's list.

GIVEN a scoped agent whose row was carried WHEN it is asked after an app restart THEN the new conversation is resumed.

GIVEN a row that spent its one wait on agents WHEN it is carried THEN its next wait compacts by the new conversation's size.

GIVEN a row whose old conversation spent 2 and whose new one reports 0.5 WHEN it is carried THEN its spend reads 2.5.

## Tests

- `auto-retro/main/retro-queue.test.ts`, rows in the first `nextQueue` table: a worker that sent; one that sent nothing; a
  manager; a manager with a queued stretch of the host; a launched row; a row that opens with a retro command
- `auto-retro/main/start.test.ts`: `conversationCarried_$role_QueuesByItsRules` (worker, manager);
  `conversationCarried_RunningRetroRow_StillClosesDone`; a row in `demoSession_$event_QueuesNoRetro`
- `session-log/main/start.test.ts`: a row in `chatEvents_EachEvent_WritesItsLine`, with an `at` unlike the clock's, and one
  in `chatEvents_Ephemeral_WritesNothing`
- `session-log/main/recently-closed.test.ts`: a row in `recentlyClosed_Excluded_NotListed`
- `agents/main/start.test.ts`: `conversationCarried_$name`: both hosts listed, only the new one's agents and skills stay;
  only the old one listed, the key goes; a held sample stays
- `scoped-agents/main/scoped-agent-service.test.ts`: `carried_$name_MovesTheStoredHostId`: by row id, by the old host id;
  another record stays
- `scoped-agents/main/start.test.ts`: `conversationCarried_ReachesTheService`
- `auto-compact/main/start.test.ts`: `conversationCarried_DropsTheOldUsageAndTheWait`: no compaction before the new host
  reports a usage, and one after, though the old wait was spent
- `usage/main/usage-store.test.ts`, rows in the session usage table: carried, then a new spend; a new null spend before the
  event; two swaps; a row that ended and came back
- `usage/main/start.test.ts`: `conversationCarried_SpendIsTheSumOfBoth`

Done when:
- `npm run typecheck` passes
- `npm test -- src/plugins/auto-retro/main src/plugins/session-log/main src/plugins/agents/main src/plugins/scoped-agents/main src/plugins/auto-compact/main src/plugins/usage/main`
  passes
- `npm run lint` passes, except its changelog line

Commit: one commit per listener, by pathspec

## Proof

Commit a5f734f6f 7ef623ce3 95e2737c1 49805f886 ec42c09c3 c63d41511 · proof: 342 tests of auto-retro, session-log and agents and 253 of scoped-agents, auto-compact and usage pass; typecheck and lint owed at the wave's end · concerns: a retro row restarted while processEnded fires before its host id moves is recorded in endedRows, read as harmless; an undone swap resumes the old host id with a process whose spend starts at zero, so it overwrites that host's kept spend, as a plain restart does; feature docs lack the carried event (21)
