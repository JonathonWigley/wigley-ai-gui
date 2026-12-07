# 03 — Main part launches batches

Status: not started
Type: Task
Rung: deep · async launch lifecycle, a timer and a cross-plugin slot read over persisted queue state
Wave: 2 · Depends on: 01, 02
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/auto-retro/main/start.ts` · modify `src/plugins/auto-retro/manifest.ts` · modify `CHANGELOG.md` · test `src/plugins/auto-retro/main/start.test.ts`
Consumes:  `findRetroTask`, `batchState`, `BatchState` ← 01 · `RetroQueue.running.items`, `RetroQueue.served`, `{ kind: 'launching'; batchDue }`, `{ kind: 'served'; at }`, `hasBatchable`, `retroRequest`/`RequestFiles.write(items, mail)`/`remove(items)`/`requestFilePath(items)` ← 02 · `schedulingStateSlot` from `src/plugins/scheduling/contract.ts` (in the tree)
Produces:  the setting `auto-retro.batchLeadMinutes` (number, default 60) in `manifest.ts`

Decisions:
- `manifest.ts`: `settings` gains `batchLeadMinutes: 60`; `settingInfo.batchLeadMinutes` = label `Batch lead minutes`, description `How many minutes before the scheduled retro task's run the queued retros run as one batch.`; `reads.main` becomes `['managers', 'scheduling']`; the `description` and the header comment say closes, clears and compactions run batched before the scheduled retro, asks at once. Read the setting as `settleMs` reads `settleSeconds` (a number at or above 0, else the default).
- Main reads `scheduling.state` through `api.state.read(schedulingStateSlot)`, as factory's `main/start.ts` does; no slot (scheduling off) reads as no tasks, so the batch is held.
- `commit(next)`: with a picked strategy, compute `state = batchState({ task: findRetroTask(tasks, strategy.value.command), command, served: Date.parse(next.served) or null, leadMs: batchLeadMinutes × 60 000, now: services.clock.now() })`. Persist `state.served` into the queue when it differs (through the `served` event). When `state.kind === 'due'` and `!hasBatchable(next)` and nothing runs, apply `{ kind: 'served', at: state.occurrence }` and compute again, so a due batch with nothing queued marks its occurrence served. Then `launching` with `batchDue: state.kind === 'due'`. With no pick, nothing launches, as today.
- After a launch takes the last batchable item, `served` is not yet advanced: the next commit after that batch finishes finds the state still due with nothing batchable and marks it served. A second profile's items launch next while the batch stays due.
- Log `retro batch held: <reason>` once per reason change (keep the last logged reason, as `loggedUnboundPick` does for the pick); a state that is not held clears it.
- One batch timer (`services.timers`): after each commit, clear it, and when the state is `waits`, set it for `state.at - now`, firing `serial(() => commit(queue))`. Cleared on dispose.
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

Tests:     `start.test.ts` — the GIVEN rows above as cases in its existing harness (fake chat launch, fake timers and clock, fake slots); the scheduling slot faked with `ScheduledTaskView`s built as factory's `start.test.ts` builds them. Existing launch cases that expected a launch at each close now set a due batch (an active retro task whose batch time has passed) in their setup, so they keep proving what they proved
Done when: `npm run typecheck` passes; the test gate runs the tests above
Commit:    one commit for the group

## Proof
