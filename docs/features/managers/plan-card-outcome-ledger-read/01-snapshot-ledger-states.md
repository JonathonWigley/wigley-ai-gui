# 01 — Ledger states and aliases on the board snapshot

Status: not started
Type: Task
Rung: hard · adds snapshot fields 04 consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/intake-state.ts` · modify `src/plugins/managers/main/initiatives-watch.ts` · test `src/plugins/managers/main/intake-state.test.ts` · test `src/plugins/managers/main/initiatives-watch.test.ts`
Trees:     wigley-ai-gui@main
Consumes:  none
Produces:  `aliases: readonly string[]` on `IntakeLedger` in `src/plugins/managers/main/intake-state.ts`
           `unreadable: Readonly<Record<string, string>>` on `InitiativesSnapshot` in `src/plugins/managers/main/initiatives-watch.ts`
           `aliases: Readonly<Record<string, string>>` on `InitiativesSnapshot` in `src/plugins/managers/main/initiatives-watch.ts`
Decisions:
- `readLedgers` reads each entry's `aliases` as a list of strings; a missing or non-list `aliases` is `invalid` with
  the field path (`ledgers.<n>.aliases`), like the other fields (the intake README prints it on every entry).
- `unreadable` holds, for each listed domain ledger whose last `show` came back `nothing` (exit 2, or a version the
  app does not read), the line `applyShow` logs for it (`intake show <ledger> exited 2: …; showing nothing`, `intake
  show <ledger> has version <v>; showing nothing`). A good read removes the ledger from it. A `kept` outcome leaves it
  as it is. A ledger the list drops leaves it. A ledger in `unreadable` is never in `ledgers`.
- `aliases` maps each alias of each listed domain ledger to that ledger's folder name.
- A listed domain ledger in neither `ledgers` nor `unreadable` is not yet read; the snapshot adds no field for it
  (its key in `parents` already lists it).
- A change to `unreadable` publishes a snapshot, as a change to `shown` does now.
GIVEN `intake show harness` exits 2 WHEN the watch publishes THEN `unreadable.harness` is that logged line and `ledgers` lacks harness
GIVEN that ledger then reads WHEN the watch publishes THEN `unreadable` lacks it and `ledgers` holds its read
Tests:     `intake-state.test.ts` — rows added to the `readLedgers` table (line ~97): aliases read; aliases missing is `invalid` naming `ledgers.0.aliases`
           `initiatives-watch.test.ts` — the existing "exit 2 shows nothing" and "version 2 shows nothing" cases (line ~284) also assert `unreadable` holds the logged line; one new case: a good show after exit 2 clears it; one case asserts `aliases` maps `harness` to `auri-engine`
Done when: compiles (`npm run typecheck`); the test gate runs the tests above
Commit:    one commit for the group

## Premises

## Proof
