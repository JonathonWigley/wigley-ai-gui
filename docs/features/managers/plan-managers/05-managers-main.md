# 05 — Managers main: roles, links, route

Status: done
Type: Task
Rung: deep · a new plugin's main part with a save file, a load that races chat's events, restore pruning and the
presenter route other plugins read
Wave: 2 · Depends on: 01, 02
Plan: [plan.md](plan.md)

Pattern: `src/plugins/unity-pool/` (a main slot written by the main part, read by its page part and by chatroom) and
`src/plugins/session-stash/main/stash-store.ts` (a plugin data file with one queued writer that never overwrites a
file it cannot read). Read both before you start.

Files:     create `src/plugins/managers/manifest.ts` · create `src/plugins/managers/contract.ts` ·
           create `src/plugins/managers/main/managers-state.ts` · create `src/plugins/managers/main/managers-store.ts` ·
           create `src/plugins/managers/main/start.ts` · create `src/plugins/managers/main/review-note.ts` ·
           modify `src/plugins/manifests.ts` · modify `src/plugins/main.ts` ·
           test `src/plugins/managers/main/managers-state.test.ts` · test `src/plugins/managers/main/managers-store.test.ts` ·
           test `src/plugins/managers/main/start.test.ts`
Consumes:  `ChatMainEvents.sessionOpened.startedBy?: string` ← 01 (`src/plugins/chat/contract.ts`)
           `SessionsMainExports.addPresenterRoute(route: (ownerSessionId: string) => PresenterRoute | null): PresenterRouteHandle`,
           `interface PresenterRoute { presentIn: string; reviews: boolean; answers: boolean; reviewNote: string }`,
           `interface PresenterRouteHandle extends Disposable { changed(): void }` ← 02 (`src/plugins/sessions/contract.ts`)
           From the tree: `ChatMainExports.restored(): Promise<void>` and `ChatMainEvents.sessionClosed`
           (`src/plugins/chat/contract.ts`); `SessionsMainEvents.closed: { sessionId: string }`, `sessionsRowsSlot`,
           `editableTitle(titles)` (`src/plugins/sessions/contract.ts`); `readIfPresent` (`src/contracts/files.ts`);
           `isJsonObject` (`src/shared/json.ts`); `errorText` (`src/shared/error-text.ts`); `createSerialQueue`
           (`src/shared/serial-queue.ts`)
Produces:  in `src/plugins/managers/contract.ts`:
           `interface ManagersState { managers: Record<string, { answersForms: boolean }>; workers: Record<string, string> }`
           `const EMPTY_MANAGERS_STATE: ManagersState` (`{ managers: {}, workers: {} }`)
           `const managersStateSlot: SlotKey<ManagersState, 'main', 'managers'>` = `{ id: 'managers.state', process: 'main', kind: 'value' }`
           `interface ManagersReleased { managerId: string; managerTitle: string; workers: number }`
           `interface ManagersMainEvents extends EventShape { released: ManagersReleased }`
           `interface ManagersChannel extends ChannelShape { invoke: { toggleManager(rowId: string): Promise<void>;
             attach(rowId: string, managerId: string | null): Promise<void>; toggleAnswers(rowId: string): Promise<void> };
             messages: { released: ManagersReleased } }`
           in `src/plugins/managers/manifest.ts`: `managersManifest` (id `managers`)
           in `src/plugins/managers/main/start.ts`: `managersMainPart: MainPart<typeof managersManifest>`
           in `src/plugins/managers/main/review-note.ts`: `const MANAGER_REVIEW_NOTE = 'Load auri:managing-workers first.'`
Decisions: see § Decisions below.
Tests:     see § Tests below.
Self-test: none in this task. Task 07 adds the managers self-test script and registers it from this part.
Done when: compiles (`npm run typecheck`), `npm run lint` passes, the tests above pass
Commit:    one commit for the group

## Decisions

1. **Plugin shape** (plan § File Structure, AGENTS.md "A plugin"). `managersManifest`: id `managers`, label `Managers`,
   description `Manager sessions: each holds worker sessions, and a worker's forms go to its manager first.`,
   `dependsOn: { main: ['sessions', 'chat'], page: [] }`, `reads: { main: [], page: [] }`, `commands: {}`,
   `scopes: {}`, `settings: {}`, `themeTokens: {}`. Task 07 adds the commands, the picker scope, the layout setting
   and the page part. A comment above the manifest says what the plugin does, as unity-pool's does.
   Add `managersManifest` to `builtInManifests` in `src/plugins/manifests.ts` directly after `unityPoolManifest`.
   Add `managersMainPart` to `mainParts` in `src/plugins/main.ts` directly after `unityPoolMainPart`.
2. **The state** is `ManagersState`: `managers` keys are manager row ids; `workers` maps a worker row id to its
   manager's row id. Rules the reducer keeps (design.md § Roles and links): a manager is never a worker; a worker has
   one manager; every `workers` value is a key of `managers`.
3. **Pure reducer** in `main/managers-state.ts`. It knows no rows, titles or files. Exact exports:
   ```ts
   type ManagersRefusal = 'self' | 'is-a-manager' | 'not-a-manager';
   type ManagersOutcome =
     | { kind: 'changed'; state: ManagersState; released: { managerId: string; workers: number } | null }
     | { kind: 'same' }
     | { kind: 'refused'; refusal: ManagersRefusal };
   function toggleManager(state: ManagersState, rowId: string): ManagersOutcome;
   function attach(state: ManagersState, rowId: string, managerId: string | null): ManagersOutcome;
   function toggleAnswers(state: ManagersState, rowId: string): ManagersOutcome;
   function launched(state: ManagersState, rowId: string, startedBy: string): ManagersOutcome;
   function rowClosed(state: ManagersState, rowId: string): ManagersOutcome;
   function keepRows(state: ManagersState, isLive: (rowId: string) => boolean): { state: ManagersState; dropped: number };
   function mergedState(real: ManagersState, demo: ManagersState | null): ManagersState;
   ```
   Every function returns a new object and never changes its input.
   - `toggleManager`, row not a manager: removes the row's `workers` entry when it has one (a worker is detached
     first, then tagged; drafter, from "a manager is never a worker"), then adds `managers[rowId] = { answersForms:
     false }`; `released: null`. Row a manager: removes it and every `workers` entry whose value is `rowId`;
     `released: { managerId: rowId, workers: <entries removed> }`.
   - `attach`: checks in this order: `rowId === managerId` → refused `self`; `rowId` is a manager → refused
     `is-a-manager`; `managerId !== null` and not a manager → refused `not-a-manager`. `managerId === null`: removes
     the row's link (`changed`), or `same` when it has none. Else sets `workers[rowId] = managerId` (`changed`), or
     `same` when it already holds that value.
   - `toggleAnswers`: row not a manager → refused `not-a-manager`; else flips `answersForms`.
   - `launched`: `startedBy` is a manager and `rowId` is not a manager → `workers[rowId] = startedBy`; else `same`.
   - `rowClosed`: a manager → as the untag branch of `toggleManager` (with `released`); a worker → removes its link,
     `released: null`; any other row → `same`.
   - `keepRows`: drops each manager whose row `isLive` refuses, with its workers' links, and each worker link whose
     worker row `isLive` refuses. `dropped` counts the removed `managers` keys plus the removed `workers` keys.
   - `mergedState`: `demo === null` returns `real`; else `{ managers: { ...real.managers, ...demo.managers }, workers:
     { ...real.workers, ...demo.workers } }`.
4. **Plugin data file** `managers.json` in the plugin's data folder (`api.data`), in `main/managers-store.ts`, the
   `stash-store.ts` pattern. Exact exports: `MANAGERS_FILE = 'managers.json'`; `createManagersStore(data: Files):
   ManagersStore` with `load(): Promise<ManagersState>`, `save(state: ManagersState): Promise<void>`, `settled():
   Promise<void>`. The file holds `ManagersState` as JSON, written with `JSON.stringify(state, null, 2)`.
   - `load`: a missing file → `EMPTY_MANAGERS_STATE`. A file that is not a JSON object with a `managers` object of
     `{ answersForms: boolean }` values and a `workers` object of string values rejects with
     `managers.json is not a managers state`. A readable file loses, without error, each `workers` entry whose value
     is not a `managers` key and each `workers` key that is also a `managers` key.
   - `save`: queued after every earlier write, as `stash-store.ts`'s `queued` does; one writer, the main part.
5. **Load and order** (drafter, from the race between the load and chat's restore events). At start the part
   publishes `EMPTY_MANAGERS_STATE` to `managers.state`, then calls `store.load()`. Every change — a channel handler,
   an event — runs on one promise chain that starts after the load settles, in arrival order, so no change lands on
   the empty state and is then lost to the load. The chain is one `createSerialQueue()` (`src/shared/serial-queue.ts`,
   as chatroom's main part queues its room rebuilds); the load is its first step. A load that succeeds, as that
   step: sets the real state to the loaded state, publishes `mergedState(real, demo)` to `managers.state`, and calls
   the presenter route handle's `changed()`, so forms re-route the forms of links that came back from the file. It
   saves nothing and emits no `released`. A load that rejects logs
   `managers.json not read: <reason>; this run saves no change` and the part keeps running on the empty state and
   never calls `save` in this run: the file is the user's state (stash-store rule). A failed `save` logs
   `managers.json not written: <reason>`.
6. **After each `changed` outcome**, in this order: set the real state; publish `mergedState(real, demo)` to
   `managers.state` (`demo` is task 07's; in this task it is always `null`, kept as a `let` the demo can set); call the
   presenter route handle's `changed()`; call `store.save(real)` unless the load failed; when `released` is not null,
   emit `released` on the main bus (`api.events.emit('released', payload)`) and send it to the page
   (`api.channel.send('released', payload)`), with `managerTitle` from decision 9. A `same` outcome changes nothing
   and writes nothing.
7. **Links at launch** (plan decision for 05). On `chat.sessionOpened` whose `startedBy` is set and has no
   `ephemeral` key, apply `launched(state, sessionId, startedBy)`. An `ephemeral` event links nothing.
8. **Ends** (design.md § Roles and links; drafter addition, see the report). Hear both:
   - `sessions.closed` — every user close of a row, chat-held or connected (a terminal session's row fires no chat
     event);
   - `chat.sessionClosed` — chat's own closes too (`project-closed`, `finished`, `start-failed`).
   Each applies `rowClosed(state, sessionId)`. The second event for one row finds nothing and gives `same`, so one
   close emits `released` once. A quit fires neither, so links outlive a relaunch.
9. **Titles** for log lines and `managerTitle`: `editableTitle(row.titles)` of the row in `sessionsRowsSlot`, else the
   row's `label`. The part keeps the last title it read for each row in its state (refreshed on each
   `sessionsRowsSlot` change of a row the state holds), so a manager's title is known after its row left the slot
   (`sessions.closed` fires after the row is removed). A row never read uses its row id.
10. **Prune after restore** (plan decision for 05). Once both the load and `chat.restored()` settle, run
    `keepRows(state, rowId => sessionsRowsSlot holds rowId)` on the chain. When `dropped > 0`: apply it as a change
    (publish, route `changed()`, save) with no `released` event, and log `dropped <n> links of rows gone since the
    last run`.
11. **The presenter route** (plan § Flow). At start: `sessions.addPresenterRoute(owner => …)` returning, for an owner
    that is a key of the published state's `workers`, `{ presentIn: <its manager>, reviews: true, answers:
    managers[<its manager>].answersForms, reviewNote: 'Load auri:managing-workers first.' }`, else `null`. The
    `reviewNote` text is verbatim (plan decision, Ruling R2): forms puts it in the hand-off message and names no skill
    itself. Keep it in one exported constant, `MANAGER_REVIEW_NOTE`, in its own module `main/review-note.ts`, which
    `main/start.ts` imports; task 13's stop report ends on the same text and imports it from there (in
    `main/start.ts` it would make a circular import, since `main/start.ts` imports 13's `createStopReports`). It
    reads the published (merged) state at each call, so a worker whose manager's row closed (decision 8: `rowClosed`
    removes its link) gets `null`, and task 03's route change moves its shown form to its own popup (ruling C4). Keep the
    handle; its `changed()` runs per decision 6. The handle is a registration made through the dependency, so the
    host disposes it at stop.
12. **Channel handlers** (`api.channel.handle`). Each first checks, on the chain, that `rowId` is a row in
    `sessionsRowsSlot`, else refuses with `no session row <rowId>`. Then it applies the reducer:
    - `toggleManager(rowId)` → `toggleManager`; `attach(rowId, managerId)` → `attach`; `toggleAnswers(rowId)` →
      `toggleAnswers`.
    - A refusal text, with titles from decision 9: `self` → `<title> cannot be its own manager`; `is-a-manager` →
      `<title> is a manager, and a manager cannot be a worker`; `not-a-manager` → `<manager title> is not a manager`
      (for `attach`, the title of `managerId`; for `toggleAnswers`, of `rowId`).
    - A refused call logs `<method> refused: <text>` (`attach refused: Docs is not a manager`) and rejects with
      `new Error(<text>)`, so the page can toast it and an agent's `run_command` reports it. A `same` outcome resolves
      and logs nothing.
13. **Log lines** (pinned; task 07's self-test expects them; titles per decision 9):
    - `manager tagged: <title>` · `manager untagged: <title>, released <n>`
    - `worker attached: <worker title> → <manager title>` · `worker detached: <title>`
    - `worker linked at launch: <worker title> → <manager title>`
    - `answers forms on: <title>` · `answers forms off: <title>`
    - `manager closed: <title>, released <n>` · `worker closed: <title>`
    - a `toggleManager` on a worker logs `worker detached: <title>` before `manager tagged: <title>`
14. **Stop** (ruling C11; the stop pattern of `src/plugins/chatroom/main/start.ts` and `unity-pool/main/start.ts`):
    the part keeps `let isStopped = false`. Each chain step, the load's included, first checks `isStopped` and, when
    set, does nothing: no state change, no publish, no `changed()`, no save, no `released`, no log. A channel invoke
    whose step is dropped this way resolves. The prune after restore (decision 10) is a chain step too. `dispose` sets
    `isStopped = true`, then awaits the chain's `settled()`, then `store.settled()`, so a stop waits for the last
    write and no step runs after it. No `exports`.
15. **Changelog and README** (plan decision "Changelog and README per task", Ruling R3): this task adds no changelog
    line (task 01 added the branch's entry) and no README row. Task 07, the task that finishes the plugin, adds the
    README rows for `managers` and `managers.layout`. Until 07 lands, the README coverage test
    (`scripts/readme-coverage.test.mts`) row `names the built-in plugin managers` fails; `npm run lint` does not run
    it, and this task's Done when does not name it.

## Behaviours

GIVEN a row that is neither WHEN `toggleManager` THEN it is a manager with `answersForms: false`
GIVEN a worker of M WHEN `toggleManager` on it THEN its link is gone and it is a manager
GIVEN manager M with two workers WHEN `toggleManager` on M THEN M and both links are gone and `released` carries `workers: 2` and M's title
GIVEN a manager WHEN `attach(rowId, managerId)` names itself, names a non-manager, or the row is a manager THEN the call rejects with the pinned text and the state is unchanged
GIVEN worker W of M WHEN `attach(W, null)` THEN W has no manager
GIVEN manager M WHEN `chat.sessionOpened` fires for row N with `startedBy: M` THEN N is M's worker
GIVEN manager M WHEN `chat.sessionOpened` fires with `startedBy: M` and `ephemeral: true` THEN nothing links
GIVEN manager M with a worker WHEN `sessions.closed` fires for M, then `chat.sessionClosed` for M THEN `released` fires once with `workers: 1`
GIVEN worker W WHEN `sessions.closed` fires for W THEN W's link is gone and no `released` fires
GIVEN `managers.json` naming a row `sessions.rows` does not hold WHEN `chat.restored()` resolves THEN that entry is gone from the slot and the file
GIVEN `managers.json` that is not a managers state WHEN the part starts and a change lands THEN the file is unchanged
GIVEN `managers.json` holding a link WHEN the load resolves THEN the slot holds the link and the route's `changed()` ran once
GIVEN the load still pending WHEN `chat.sessionOpened` names a manager from the file as `startedBy` THEN after the load the new row is that manager's worker in the slot and the file
GIVEN the load still pending and a `toggleManager` invoke queued WHEN the part stops THEN the file is unchanged and nothing is published or emitted
GIVEN a `save` that rejects WHEN a change lands THEN the log holds `managers.json not written: <reason>` once and the next change still applies and saves
GIVEN worker W of M with `answersForms: true` WHEN the route runs for W THEN it returns `{ presentIn: M, reviews: true, answers: true, reviewNote: 'Load auri:managing-workers first.' }`; for any other row `null`
GIVEN any `changed` outcome WHEN it applies THEN the route handle's `changed()` ran once
GIVEN a non-manager WHEN `toggleAnswers` THEN the call rejects with `<title> is not a manager`

## Tests

- `managers-state.test.ts` — one `it.each` table per function, each row naming the break it catches:
  - `toggleManager_TagsUntagsOrDetachesFirst`: rows for a plain row, a worker, a manager with 0 and with 2 workers;
    asserts the whole outcome (`kind`, `state`, `released`).
  - `attach_RefusesOrLinks`: rows for `self`, `is-a-manager`, `not-a-manager` (in the decision-3 order: a row that is
    a manager attaching to itself gives `self`), link, move to another manager, same manager (`same`), detach, detach
    with no link (`same`).
  - `launched_LinksOnlyUnderAManager`: starter a manager; starter a worker; starter unknown; new row already a manager.
  - `rowClosed_ReleasesOrUnlinks`: a manager with 1 worker (`released.workers: 1`), a worker, an unknown row.
  - `keepRows_DropsGoneRows`: a gone manager with a live worker (`dropped: 2`), a gone worker (`dropped: 1`), all live
    (`dropped: 0`, same state).
  - `toggleAnswers_FlipsOrRefuses` and `mergedState_DemoOverReal` (null demo returns `real`; demo keys win).
- `managers-store.test.ts` — over a memory `Files`, as `stash-store.test.ts` does:
  - `load_FileStates`: `it.each` rows: missing → `EMPTY_MANAGERS_STATE`; valid → the state; a worker naming no manager
    and a worker that is a manager → dropped; `[]`, `{"managers":1}` and `not json` → rejects with
    `managers.json is not a managers state`.
  - `save_QueuesWrites`: two saves without awaiting; after `settled()` the file holds the second state.
- `start.test.ts` — `startMainPart(managersMainPart, …)` with `fakeDependency(sessionsMainKey, …)` recording each
  route and counting `changed()` calls, `fakeDependency(chatMainKey, …)` whose `restored()` returns a promise the test
  resolves, and a `SlotStore` (`options.state`) holding `sessions.rows`:
  - `stop_LeavesNoLiveRegistration` → `counts()` equals `noCounts`.
  - `links_EventOutcome` (`it.each`): the launch, ephemeral launch, manager close via `sessions.closed` then
    `chat.sessionClosed`, worker close rows from § Behaviours; each asserts `managers.state`, the emitted `released`
    payloads (main bus and channel message) and the file after `stop()`. The manager close row publishes the
    manager's row with a title first, then deletes the row from `sessions.rows` before it emits `sessions.closed`, as
    sessions does, and asserts `released.managerTitle` is that title (decision 9).
  - `load_PublishesAndRoutes`: file `{ "managers": { "m": { "answersForms": false } }, "workers": { "w": "m" } }`,
    rows `m` and `w` in `sessions.rows`, `restored()` left unresolved → once the load settles the slot holds the
    file's state and the `changed()` count is 1; no `released` was emitted and the file is unchanged. Catches a load
    that publishes nothing until an unrelated change.
  - `load_RaceWithEvents`: the test holds the load (a `services.files` memory files whose `read` of
    `managers.json` the test resolves, through a `vi.spyOn(files, 'read')` set before the start, as
    `src/plugins/builds/main/link-store.test.ts` holds a read); file holds manager `m`; emit `chat.sessionOpened` for
    `n` with `startedBy: 'm'`; then release the read → the slot and, after `stop()`, the file hold
    `workers: { n: 'm' }`. Catches a change that lands on the empty state and is lost to the load.
  - `stop_DropsPendingSteps`: the load held as above; invoke `toggleManager('r1')` (row `r1` in `sessions.rows`);
    call `stop()`, then release the read → the invoke resolves, the file is unchanged, the slot holds
    `EMPTY_MANAGERS_STATE`, the `changed()` count is 0 and nothing is emitted. Catches a step that runs after
    teardown.
  - `save_FailureLogged`: a `vi.spyOn(files, 'write')` rejects once with `disk full`; invoke `toggleManager('r1')`,
    then `toggleManager('r2')` → the log holds `managers.json not written: disk full` once, the slot holds both
    managers, and after `stop()` the file holds both. Catches a failed write that stops the part or is never told.
  - `channel_Success` (`it.each` over decision 13's lines), each row a sequence of invokes and events and the exact
    log lines in order: `toggleManager` on a plain row → `manager tagged: <title>`; `toggleManager` on that manager
    with one worker → `manager untagged: <title>, released 1`; `attach(w, m)` → `worker attached: <w title> →
    <m title>`; `attach(w, null)` → `worker detached: <w title>`; `toggleAnswers` twice → `answers forms on:
    <title>` then `answers forms off: <title>`; a launch with `startedBy` → `worker linked at launch: <worker title>
    → <manager title>`; `sessions.closed` of a manager with one worker → `manager closed: <title>, released 1`; of a
    worker → `worker closed: <title>`; `toggleManager` on a worker → `worker detached: <title>` then
    `manager tagged: <title>`. Catches a missing or reworded line task 07's self-test reads.
  - `restore_DropsGoneRows`: file `{ "managers": { "gone": { "answersForms": false } }, "workers": {} }` → after
    `restored()` resolves, the slot and the file hold `EMPTY_MANAGERS_STATE` and the log holds
    `dropped 1 links of rows gone since the last run`.
  - `unreadableFile_NeverOverwritten`: file text `not json`; a `toggleManager` invoke lands; after `stop()` the file
    is still `not json` and the log holds `managers.json not read: managers.json is not a managers state; this run saves no change`.
  - `route_PresentsAWorkerInItsManager`: the route returns the decision-11 value for a worker and `null` for the
    manager and a plain row; each `changed` outcome raises the `changed()` count by 1.
  - `channel_Refusals` (`it.each`): `no session row x`, `self`, `is-a-manager`, `not-a-manager` texts → the invoke
    rejects with that text and the log holds `<method> refused: <text>`.

## Proof

Commit df162397 · proof: diff read: contract (ManagersState, slot, ManagersReleased, events, channel with released), manifest, main part, MANAGER_REVIEW_NOTE present; registered in main.ts and manifests.ts; compile with wave 2 · concerns: manifest gains settingInfo {} (definePlugin needs it); start tests seed managers.json through harness.restart; released fires with workers 0 (07 toasts only when >0); no demo step until 07; title map duplicates sessions' titles()
