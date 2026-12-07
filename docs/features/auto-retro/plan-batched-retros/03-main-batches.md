# 03 — Main part launches batches

Status: done
Type: Task
Rung: deep · async launch lifecycle, a timer and a cross-plugin slot read over persisted queue state
Wave: 2 · Depends on: 01, 02
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/auto-retro/main/start.ts` · modify `src/plugins/auto-retro/manifest.ts` · modify `CHANGELOG.md` · test `src/plugins/auto-retro/main/start.test.ts`
Consumes:  `findRetroTask`, `batchState`, `BatchState` ← 01 · `RetroQueue.running.items`, `RetroQueue.served`, `{ kind: 'launching'; batchDue }`, `{ kind: 'served'; at }`, `hasBatchable`, `retroRequest`/`RequestFiles.write(items, mail)`/`remove(items)`/`sweep(keep)`/`requestFilePath(items)` ← 02 (`begin`'s sweep passes `queue.running?.items ?? null`) · `schedulingStateSlot` from `src/plugins/scheduling/contract.ts` (in the tree)
Produces:  the setting `auto-retro.batchLeadMinutes` (number, default 60) in `manifest.ts`

Decisions:
- `manifest.ts`: `settings` gains `batchLeadMinutes: 60`; `settingInfo.batchLeadMinutes` = label `Batch lead minutes`, description `How many minutes before the scheduled retro task's run the queued retros run as one batch.`; `reads.main` becomes `['managers', 'scheduling']`; the `description` and the header comment say closes, clears and compactions run batched before the scheduled retro, asks at once. Read the setting as `settleMs` reads `settleSeconds` (a number at or above 0, else the default).
- Main reads `scheduling.state` through `api.state.read(schedulingStateSlot)`, as factory's `main/start.ts` does; no slot (scheduling off) reads as no tasks, so the batch is held.
- `commit(next)`: with a picked strategy, compute `state = batchState({ task: findRetroTask(tasks, strategy.value.command), command, served: Date.parse(next.served) or null, leadMs: batchLeadMinutes × 60 000, now: services.clock.now() })`. Persist `state.served` into the queue when it differs (through the `served` event). When `state.kind === 'due'` and `!hasBatchable(next)` and nothing runs, apply `{ kind: 'served', at: state.occurrence }` and compute again, so a due batch with nothing queued marks its occurrence served; 01's `due.occurrence` is the latest occurrence whose batch time has passed, so the second compute is `waits` or `held`, never `due` again. Then `launching` with `batchDue: state.kind === 'due'`. With no pick, nothing launches, as today.
- After a launch takes the last batchable item, `served` is not yet advanced: the next commit after that batch finishes finds the state still due with nothing batchable and marks it served. A second profile's items launch next while the batch stays due.
- Compute the state, persist `served` and set the timer on every commit with a pick, an empty queue included, since `served` must start even then. Log `retro batch held: <reason>` only while the queue holds a non-asked item, once per reason change (keep the last logged reason, as `loggedUnboundPick` does for the pick); a state that is not held, or a queue with no non-asked item, clears it. So an app start with an empty queue, before `scheduling.state` is published, logs nothing.
- One batch timer (`services.timers`): after each commit, clear it, and when the state is `waits`, set it for `state.at - now`, firing `serial(() => commit(queue))`. A commit with no pick clears it. Cleared on dispose. A timer that fires late after a machine sleep still runs the batch, since `batchState` recomputes from `now`; scheduling's own timers take the same route, so no wake hook is added.
- `schedulingSlot.on(...)` and the existing `api.onSettingsChanged(repick)` both run `repick`, so a resume, pause or schedule change applies at once. Dispose the slot watch with the others.
- `launch(items, strategy)`: host ids are every item's `hostIds`, in item order; the request write gets each item's `requestMessages(item)` in order; `launched` sets the row title to the one item's title when `items.length === 1` (and it has one), else `Retro: <n> sessions`, `<n>` the item count. The launch's `profile` is `items[0].profile` (02 keeps one profile per batch). Every `running.item` reader in `start.ts` moves to `running.items`; `hostIdsText` takes the items.
- `CHANGELOG.md`, under `## Unreleased` › `### Changed`: `Auto-retro batches closes, clears and manager compactions into one retro per profile an hour before the scheduled retro task (auto-retro.batchLeadMinutes), holds them while that task is paused or missing, and still runs asked retros at once.`

GIVEN a picked strategy, Retro daily active (daily 07:00), served yesterday 07:00, now 05:00 WHEN a close is queued THEN no launch, and a timer is set for 06:00
GIVEN the same queue WHEN the timer fires at 06:00 THEN one launch whose message holds every queued close's host id and whose request file holds one entry per item
GIVEN Retro daily paused WHEN a close is queued THEN no launch, and `retro batch held: the scheduled retro "Retro daily" is paused` is logged once across two closes
GIVEN Retro daily paused with queued closes WHEN scheduling.state shows it resumed after its batch time THEN the batch launches at once
GIVEN Retro daily paused WHEN `retroNow` runs THEN the asked retro launches at once, alone
GIVEN no scheduled task runs the command's first word WHEN a close is queued THEN no launch, logged `retro batch held: no scheduled task runs /wigley:retro`
GIVEN a due batch with closes of two profiles WHEN the first batch's row finishes THEN the second profile's batch launches, then `served` is the occurrence
GIVEN a batch of three items WHEN it launches THEN its row title is `Retro: 3 sessions`
GIVEN Retro daily active, served 3 days ago, nothing queued, now 15:00 WHEN a commit runs THEN `queue.json`'s `served` is today 07:00; WHEN a close is then queued THEN no launch, and the timer is set for tomorrow 06:00
GIVEN Retro daily paused, an empty `queue.json` WHEN the first commit runs THEN the saved `served` is the latest occurrence whose batch time passed
GIVEN a waits state with a timer set WHEN a second commit re-times it THEN the first timer never fires a launch
GIVEN paused, then resumed, then paused again (a close queued throughout) WHEN each commit runs THEN the held line is logged twice; GIVEN no task then paused THEN each reason is logged once
GIVEN no `scheduling.state` slot published WHEN a close is queued THEN held, `no scheduled task runs /wigley:retro`
GIVEN `batchLeadMinutes` -5 WHEN read THEN 60; GIVEN it changes to 120 through settings THEN the timer is re-set for 05:00
GIVEN a restart with a running batch [A, B] whose `hostSessionId` is null WHEN the part begins THEN queued starts [A, B] and the batch's request file is removed
GIVEN a launch rejection for a batch of two WHEN it fails THEN both items are dropped and `running` is null

Tests:     `start.test.ts` — the GIVEN rows above as cases in its existing harness (fake chat launch, fake timers and clock, fake slots); the scheduling slot faked with `ScheduledTaskView`s built as factory's `start.test.ts` builds them. The harness clock starts at 0, so a due batch is seeded, not reached: one shared helper (`withDueBatch`) publishes an active daily task whose time of day is 30 minutes after clock 0's local time, and writes a `queue.json` whose `served` is the occurrence one day before, so the state is `due` at clock 0 with no advance. Existing launch cases that expected a launch at each close use it, so they keep proving what they proved. The GIVEN rows' local times (05:00, 06:00) are reached by building the schedule's time of day relative to clock 0's local time and advancing the fake clock by the difference, so the rows hold in any timezone
Done when: `npm run typecheck` passes; the test gate runs the tests above
Commit:    one commit for the group

## Proof

Commit 7260dfcb4 · proof: diff read: batchLeadMinutes setting, reads.main scheduling, batch state per commit, held log once per reason, batch timer cleared per commit and on dispose, items launch, Retro: <n> sessions title, changelog line; npm run typecheck passes · concerns: README lacks auto-retro.batchLeadMinutes until 05 (lint/readme-coverage red till then); every scheduling.state change now rewrites queue.json; pre-existing sessionSlot.on subscription never disposed; tests assume whole-minute 1970 tz offset
