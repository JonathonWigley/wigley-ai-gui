# 14 — A managers.seed drive action and a connected-row attach check

Status: done
Type: Batch
Rung: deep · lifecycle and async across chat, sessions and managers state: connected-session handles, awaited row waits with a 10 s timeout, and a new `sessions.ended` listener that edits the saved links
Wave: 3 · Depends on: 06 (both list `src/plugins/managers/main/start.ts`)
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/managers/main/drive-actions.ts`
- test `src/plugins/managers/main/drive-actions.test.ts`
- modify `src/plugins/managers/main/start.ts` (the channel handler block and the wiring block only: task 06 edits
  this file first)
- modify `src/plugins/managers/main/selftest-script.ts`
- test `src/plugins/managers/main/start.test.ts`

Bookkeeping: remove the follow-up "A `managers.seed` drive action" from `docs/features/followups.md`

Consumes:  `ChatMainExports.launch(request: LaunchRequest): Promise<string>` and
           `ChatMainExports.closeSessionsIn(projectDir: string): Promise<void>` (tree) ·
           `SessionsMainExports.connect(info: SessionInfo): ConnectedSession` and `activate(sessionId: string): void`
           (tree) · `DRIVE_SESSION_DEFAULTS` in `src/plugins/sessions/contract.ts` (tree) · `SessionRow.hostSessionId`
           through `sessionsRowsSlot` (tree) · `argsObject`, `optionalNumber` in `src/shared/drive-args.ts` (tree) ·
           `fakeDriveHost` in `src/shared/fake-drive-host.ts` (tree)
Produces:  in `src/plugins/managers/main/drive-actions.ts`:
           `export interface ManagersDriveDeps`
           `export function addDriveActions(drive: DriveHost, deps: ManagersDriveDeps): Disposable`
           `export interface ManagersSeeded { manager: SeededRow; workers: SeededWorker[] }`
           `export interface SeededRow { rowId: string; hostSessionId: string }`
           `export interface SeededWorker extends SeededRow { kind: 'owned' | 'connected' }`
           in `src/plugins/managers/main/selftest-script.ts`:
           `ManagersSelfTestDeps.sessions: Pick<SessionsMainExports, 'activate' | 'connect'>`

## Decisions

**The action.** `managers.seed`, added in `drive-actions.ts` the way `src/plugins/labels/main/drive-actions.ts` adds
`labels.seed`: the file parses the args and composes the fixture over `ManagersDriveDeps`; `start.ts` supplies the
deps. `ManagersDriveDeps` holds only primitives, so the test drives the whole composition over fakes:

- `homeDir: string`, `paths: Paths`, `files: Pick<Files, 'makeFolder'>`
- `launch(projectDir: string, title: string): Promise<string>`: `chat.launch` with `profile: 'work'` (the profile
  the managers self-test launches on) and `message: { text: title, images: [] }`; resolves to the row id. No
  `startedBy`, so no launch link: every link comes from the attach path.
- `closeSessionsIn(projectDir: string): Promise<void>`: chat's.
- `connect(info: SessionInfo): ConnectedSession` and `activate(rowId: string): void`: sessions'.
- `hostSessionIdOf(rowId: string): Promise<string>`: resolves once `sessions.rows` holds the row with a non-null
  `hostSessionId`, read at once and then through `rows.on`; rejects after 10 s with
  `row <rowId> has no host session id`. Every tag and attach waits on it first, since `invoked` refuses a row
  `sessions.rows` does not hold yet.
- `setRules(managerId: string, rules: string): Promise<number | null>`: the `rulesSet` function in `start.ts` that
  `createRulesTool` takes as its `setRules`, so the action sets rules through the path `set_worker_rules` uses
  (`src/plugins/managers/main/rules-tool.ts`). Lift nothing: pass the existing const.
- `tagManager(rowId: string): Promise<void>` and `attach(rowId: string, managerId: string): Promise<void>`: the same
  functions `api.channel.handle('toggleManager', …)` and `api.channel.handle('attach', …)` register, so the seed
  runs the page's path: `invoked`, its refusals, `applied`, the log lines and `managerControls.tagged`. In
  `start.ts`, lift the two handler bodies into named consts in the handler block and register those; nothing else
  in the block changes.

**Args.** `{ owned?: number, connected?: number }`, args text `'{ owned?: number, connected?: number }'`. Defaults
`owned: 1`, `connected: 0`. Each must be a whole number from 0 to 8, else the action rejects with
`<name> must be a whole number from 0 to 8` and calls no dep.

**What a run does, in this order:**

1. Removes what the last `managers.seed` of this app run made: `closeSessionsIn` on the manager's folder first (its
   close releases every worker's link, `manager closed: … released <n>`), then each owned worker's folder, then
   `end()` on each `ConnectedSession` it holds. The action keeps these in its own closure; a run with nothing held
   skips the step.
2. Makes the folders under `<homeDir>/dev/managers-seed/`: `boss`, `worker-<n>` and `connected-<n>` (n from 1).
3. Launches the manager in `boss`, titled `managers seed boss`, waits on `hostSessionIdOf`, then `tagManager`.
4. For each owned worker n: launches it in `worker-<n>`, titled `managers seed worker <n>`, waits, then `attach`.
5. For each connected worker n: `connect({ sessionId: 'managers-seed-connected-<n>', projectDir: <connected-<n>
   folder>, harness: DRIVE_SESSION_DEFAULTS.harness, rowId: null })`, then `activate(handle.session.id)` to give it
   its row (a connected session has none until a mark or an activate), waits, then `attach`. Its `hostSessionId` is
   `managers-seed-connected-<n>`. Its title is its label, the folder name `connected-<n>`.
6. `activate` on the manager's row, so its pane shows.
7. Returns `ManagersSeeded`: the manager, then the owned workers in order, then the connected ones.

Steps run one at a time, each awaited: a tag must land before an attach names its manager.

**Handles are recorded as they are made.** Each folder, launched row and `ConnectedSession` goes into the action's
closure the moment it exists, before the next awaited step, so a failure midway (a `hostSessionIdOf` rejection, a
`tagManager` or `attach` throw) leaves the closure holding everything made so far: the next run's step 1 closes it,
and `dispose` ends the connected sessions.

**`managers.setRules`.** A second action in `drive-actions.ts`, args `{ manager: string, text: string }` (`manager` a
row id, as `managers.seed` returns it; `text` the rules, an empty string clears them), args text `'{ manager: string,
text: string }'`. Both must be strings, else it rejects with `<name> must be a string` and calls no dep. It calls
`deps.setRules(manager, text)` and returns `{ workers: <count> }`; a null count (the row is no manager) rejects with
`row <manager> is not a manager`. Description, verbatim: `Sets a manager's worker rules as the set_worker_rules tool does. Args: manager is the manager's row id (managers.seed returns it), text the rules; an empty text clears them. Returns { workers } with the manager's worker count.` The final verification's link-note step uses it.

**Dispose.** `addDriveActions` returns a `Disposable` that ends every `ConnectedSession` the action holds; `start.ts`
disposes it in the part's `dispose`. The wiring: `if (api.drive !== null)` after the existing `services.selfTest`
call, as `work.seed` does in `src/plugins/work/main/start.ts`.

**Description, verbatim:**

`Seeds a manager and its workers: closes what an earlier managers.seed made, launches a manager chat session on profile work titled managers seed boss and tags it as Space b m does, launches owned workers (default 1) titled managers seed worker <n> and connects connected ones (default 0) as a relay would, named managers-seed-connected-<n> and each given its row, attaches each worker as Space b a does, then selects the manager. Returns { manager: { rowId, hostSessionId }, workers: [{ kind, rowId, hostSessionId }] }, owned workers first. A held round is composed after it: forms.openRound with an owned worker's hostSessionId as its sessionId, and chat.holdCompactions.`

**Self-test.** Add `connect` to `ManagersSelfTestDeps.sessions`; `start.ts` already passes the whole sessions export.
In `open()`, after the two launches and before `sessions.activate(bossId)`: `end()` the connected session an earlier
page load left (the script keeps its handle), make the folder `managers-selftest-connected` under the home, connect
`{ sessionId: 'managers-selftest-connected', projectDir: <that folder>, harness: DRIVE_SESSION_DEFAULTS.harness,
rowId: null }` and `activate` its row. The boss's activate stays last, so the boss is still the shown row when the
groups start; the connected row is added at the end of the list, so group 1's `<A-S-o>` still reaches the worker.

Add a third group, `attach a connected session`, after `fold, answers and untag` (which leaves no manager): show
the boss row and tag it again (`manager tagged: managers self-test boss`), step to the connected row (its line is
`[sessions] activated managers-selftest-connected`), then `Space b a` (`picker shown: Pick a manager`) and `Enter`.
The keys that reach each row are the worker's to settle by running the group; the expected lines are pinned below.

**A connected session that ends drops its link.** When a connected session ends (`ConnectedSession.end()`, a relay
disconnect), sessions removes its row and emits `ended`, not `closed`. Today managers listens only to `closed`, so
the link stays in `managers.state` until the next relaunch, against `design.md` ("a link ends when either row
closes"). Managers also hears `sessions.ended` and treats it as `closed` for that row (`rowClosed`): a worker's link
is dropped, and a manager is untagged with its workers released. The wiring goes beside the existing `closed`
listener in `start.ts`.

**Docs.** The drive skill's action list is not a file: `.agents/skills/drive/SKILL.md` points at
`npm run drive -- actions`, which lists every registered action with its description, so the skill needs no edit.
The `AGENTS.md` lines naming `drive-actions.ts` and the self-test's connected-row group were written ahead. No
`CHANGELOG.md` line: a drive action is a fixture for drive runs, which no earlier changelog entry lists, and the
self-test group changes nothing the user sees.

## Pinned values

- Action name `seed` (listed as `managers.seed`); folder root `<homeDir>/dev/managers-seed/`; folders `boss`,
  `worker-<n>`, `connected-<n>`; titles `managers seed boss`, `managers seed worker <n>`; connected session ids
  `managers-seed-connected-<n>`; bounds 0 to 8; host id wait 10 s.
- Self-test connected folder and session id `managers-selftest-connected`.
- Group 3's lines: `[managers] manager tagged: managers self-test boss`;
  `[sessions] activated managers-selftest-connected`; `[managers] picker shown: Pick a manager`;
  `[managers] worker attached: managers-selftest-connected → managers self-test boss` with also
  `/^\[managers\] section: managers 1, workers 1$/`.

## Behaviour

- GIVEN `{}` WHEN `managers.seed` runs THEN it launches and tags the manager, launches and attaches one owned
  worker, selects the manager, and returns the manager and one `owned` worker with their host ids.
- GIVEN `{ owned: 0, connected: 1 }` WHEN it runs THEN it connects `managers-seed-connected-1` with `rowId: null`,
  activates that row before attaching it, and returns it as `connected` with host id `managers-seed-connected-1`.
- GIVEN an earlier seed WHEN it runs again THEN it closes the manager's folder, then the workers' folders, then ends
  the connected sessions, before its first launch.
- GIVEN `owned: -1`, `owned: 1.5` or `connected: 9` WHEN it runs THEN it rejects with the bound message and calls no
  dep.
- GIVEN a held connected session WHEN the returned `Disposable` disposes THEN that session's `end()` runs.
- GIVEN a saved link from a connected worker to a manager, and restored rows holding the manager but not the worker
  WHEN chat's restore settles THEN the link is dropped and `dropped 1 links of rows gone since the last run` is
  logged.
- GIVEN a connected worker attached to a manager WHEN its session ends (sessions emits `ended`) THEN its link is
  dropped and the manager's worker count falls by one.

## Tests

- `drive-actions.test.ts`, over `fakeDriveHost` and deps that record each call in order, as
  `src/plugins/labels/main/drive-actions.test.ts` does:
  - `seed_RunsTheFixtureInOrder`, a table over `{}` and `{ owned: 0, connected: 1 }`: the recorded calls and the
    returned `ManagersSeeded` are exactly as above. Breaks if an attach runs before its row's wait or the manager's
    tag, the connected row is attached without an activate, or the return order changes.
  - `seed_AgainClosesTheLastSeedFirst`: a second run's first calls are the manager's folder close, the worker
    folders' closes and the connected `end()`, in that order. Breaks if a rerun leaves the last seed's links or
    rows behind.
  - `seed_CountOutOfBounds_RejectsAndCallsNothing`, a table over the three bad args. Breaks if a bad count reaches
    a launch.
  - `seed_FailsMidway_NextRunClosesWhatWasMade`: `hostSessionIdOf` rejects at owned worker 2; the run rejects, then
    the next run's first calls close the manager's folder, both worker folders and any connected `end()`. Breaks if a
    handle is recorded only after the whole run, so a failed run leaks rows or a joined session.
  - `dispose_EndsHeldConnectedSessions`. Breaks if a drive run's quit leaves a seeded connected session joined.
  - `setRules_CallsTheRulesPath` and `setRules_BadArgsOrNoManager_Rejects`, a table over a non-string `manager`, a
    non-string `text` and a null count from `deps.setRules`: the dep gets `manager` and `text` as given and the result
    is `{ workers }`; a bad arg or a null count rejects with its message and changes nothing. Breaks if a drive run
    cannot change a manager's rules or a non-manager row is told it worked.
- `start.test.ts`: make `restore_DropsGoneRows` a table and add the row "a connected worker's link, its row gone":
  file `{ managers: { m: { answersForms: false, workerRules: '' } }, workers: { c: 'm' } }`, rows `['m']`; the slot
  and the file end as the manager alone with no workers, and the lines are
  `['dropped 1 links of rows gone since the last run']`. Breaks if a link to a connected row from an earlier run
  survives the restore.
- `start.test.ts`: add `connectedWorkerEnds_LinkDropped`. Raise `sessions.ended` for a linked worker's row; the
  slot no longer holds its link. Breaks if an ended connected session keeps its link until relaunch. If an existing
  `closed` test is a table, add this as an `ended` row to it instead.
- The self-test group above, run with `npm run selftest -- --plugin managers`.

## Done when

`npm run typecheck` and `npm run lint` pass; the tests above pass; `npm run selftest -- --plugin managers` passes
with the new group. Live checks belong to the final verification task.

Commit: one commit for the group.

## Proof

Commit 8388ea52 · proof: diff read: addDriveActions seed and setRules, lifted page handlers, hostSessionIdOf, sessions.ended drops links; wave 3 typecheck clean · concerns: design.md The link ends lacks sessions.ended; AGENTS.md drive-actions entry lacks setRules; sessions.ended on any other owned end() path would drop links; pending host-id wait leaves a rows listener after stop; self-test group 3 keys unrun
