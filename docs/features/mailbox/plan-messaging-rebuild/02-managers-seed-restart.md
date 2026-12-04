# 02 — managers.seed survives a restart

Status: done
Type: Task
Rung: hard · adds a saved file to a drive fixture and reads it back across an app restart (save data)
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

`managers.seed` closes what the last seed made before it seeds again, but it remembers that only in closure memory
(`let held = emptyHeld()` in `addDriveActions`, `src/plugins/managers/main/drive-actions.ts` ~91), so after an app
restart the earlier seed's rows stay open and `closeHeld` has nothing to close.

Files:
- create `src/plugins/managers/main/seed-store.ts`
- modify `src/plugins/managers/main/drive-actions.ts`
- modify `src/plugins/managers/main/start.ts`
- test `src/plugins/managers/main/seed-store.test.ts`
- test `src/plugins/managers/main/drive-actions.test.ts`


Consumes:  none
Produces:
- `export const SEED_FILE = 'seed.json'` in `src/plugins/managers/main/seed-store.ts`
- `export interface SeedRecord { managerDir: string | null; workerDirs: string[] }` in `seed-store.ts`
- `export interface SeedStore { load(): Promise<SeedRecord>; save(record: SeedRecord): Promise<void>; settled(): Promise<void> }` in `seed-store.ts`
- `export function createSeedStore(data: Files, log: PluginLog): SeedStore` in `seed-store.ts`
- `ManagersDriveDeps.seeds: SeedStore` in `drive-actions.ts`

Decisions:
- **Where it lives.** `seed.json` in the managers plugin's data folder (`api.data`), beside `managers.json`, written
  the way `createManagersStore` writes `managers.json` (`src/plugins/managers/main/managers-store.ts`: `readIfPresent`
  to load, every write whole through one `createSerialQueue`, `settled()` for dispose). A drive `restart` keeps the
  run's temp home, so the file outlives the app process the way the restored rows do.
- **What it records.** The manager's folder and each owned worker's folder, the two things `closeHeld` closes with
  `closeSessionsIn`. Connected sessions are not saved: their handles end at the drive actions' `dispose`, so none
  outlives the app process. `SeedHeld` keeps its `connected` list in memory as today.
- **When it is read.** Once per app run, at the first `seed`, before `closeHeld`; the loaded folders join `held`.
- **When it is written.** After each folder is recorded (the manager's, then each worker's, as `held` is filled
  today), so a seed that fails midway still names what it made; and as the empty record once `closeHeld` has closed
  everything.
- **A file it cannot read** (not JSON, or not the shape) loads as the empty record, logged as
  `seed.json unreadable; the next seed closes nothing from earlier runs`. It is the drive fixture's own scratch, not
  the user's state, so the next save overwrites it.
- `start.ts` passes `seeds: createSeedStore(api.data, services.log)` in the `addDriveActions` call (~1080), and the
  part's `dispose` awaits `seeds.settled()` after `driveActions?.dispose()`.

GIVEN a seed made in one app run WHEN the app restarts and `managers.seed` runs THEN the earlier manager and worker
folders are closed with `closeSessionsIn` before any new folder is made
GIVEN no `seed.json` WHEN `load` runs THEN it returns `{ managerDir: null, workerDirs: [] }`

Tests:
- `seed-store.test.ts` over `createMemoryFiles` (`src/shared/memory-files.ts`), one table
  `load_ReadsWhatWasSaved`: rows a saved record → the same record; no file → the empty record; `'not json'` → the
  empty record and the log line above; `{"managerDir":7}` → the empty record and the log line.
- `drive-actions.test.ts` (fixture `driveOver`, ~19): `seed_AfterRestart_ClosesTheEarlierRunsSeed` — breaks if the
  record stays in memory only; seeds `{ owned: 2 }` over one memory `SeedStore`, disposes, builds a second
  `addDriveActions` over the same store, seeds `{}`, and asserts the first calls of the second run are
  `closeSessionsIn` for `/home/dev/managers-seed/boss`, `worker-1`, `worker-2`. The existing
  `seed_FailsMidway_NextRunClosesWhatWasMade` gains a row that runs the next seed in a fresh `addDriveActions` over
  the same store.

Done when: `npm run typecheck`, `npm run lint` pass; the test gate runs the tests above. The drive check (seed,
`restart`, seed again: the first run's rows close and the second seed succeeds, with 01's unique fake ids) is in
`17-final-verification.md`.

Commit:    one commit for the group

## Proof

Commit 480bc45f8 · proof: diff read: Produces present; wave 1 typecheck and lint pass (after cd31f953f, a46d8c079 oxfmt) · concerns: AGENTS.md managers entry does not name seed-store.ts / seed.json (for 16)
