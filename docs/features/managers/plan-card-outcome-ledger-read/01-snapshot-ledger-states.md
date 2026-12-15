# 01 — Ledger states and aliases on the board snapshot

Status: done
Type: Task
Rung: hard · adds snapshot fields 04 consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/intake-state.ts` · modify `src/plugins/managers/main/initiatives-watch.ts` · test `src/plugins/managers/main/intake-state.test.ts` · test `src/plugins/managers/main/initiatives-watch.test.ts` · modify `src/plugins/managers/main/start.ts` (the `InitiativesSnapshot` literal at line ~469 only)
Trees:     wigley-ai-gui@main
Consumes:  none
Produces:  `aliases: readonly string[]` on `IntakeLedger` in `src/plugins/managers/main/intake-state.ts`
           `unreadable: Readonly<Record<string, string>>` on `InitiativesSnapshot` in `src/plugins/managers/main/initiatives-watch.ts`
           `aliases: Readonly<Record<string, string>>` on `InitiativesSnapshot` in `src/plugins/managers/main/initiatives-watch.ts`
Decisions:
- `readLedgers` reads each entry's `aliases` as a list of strings. A missing `aliases` reads as `[]`, as a missing
  `parent` reads as null, so an `intake` that prints none never blanks the board and the existing fixtures (here and
  in `start.test.ts`) stay valid. A non-list `aliases` is `invalid` at `ledgers.<n>.aliases`; a non-string element is
  `invalid` at `ledgers.<n>.aliases.<m>`.
- `unreadable` holds, for each listed domain ledger whose last `show` came back `nothing` (exit 2, or a version the
  app does not read), the line `applyShow` logs for it (`intake show <ledger> exited 2: …; showing nothing`, `intake
  show <ledger> has version <v>; showing nothing`). A good read removes the ledger from it. A `kept` outcome leaves it
  as it is. A ledger the list drops leaves it, counted as dropped for the publish in `takeLedgers`'s drop loop.
  `showNothingAndRetry` clears it with `shown`, and its snapshot comparison includes it. A ledger in `unreadable` is
  never in `ledgers`.
- `aliases` maps each alias of each listed domain ledger to that ledger's name (its `ledger` field, the prefix of
  its card ids; not the path `folders` holds). Only domain ledgers contribute. An alias that is also a listed
  ledger's name, or its own ledger's name, is dropped: the real name wins. An alias two ledgers claim goes to the
  first in list order.
- `takeLedgers` publishes when `aliases` changes, compared before and after as `parents` is, so a relist that only
  adds an alias reaches `start.ts`.
- `start.ts`'s `InitiativesSnapshot` literal (line ~469) gains `unreadable: {}, aliases: {}`, so the wave compiles;
  the snapshot literals in `initiatives-watch.test.ts` (~567, 1001, 1033, 1054, 1064) gain the same.
- A listed domain ledger in neither `ledgers` nor `unreadable` is not yet read; the snapshot adds no field for it
  (its key in `parents` already lists it).
- A change to `unreadable` publishes a snapshot, as a change to `shown` does now.
GIVEN `intake show harness` exits 2 WHEN the watch publishes THEN `unreadable.harness` is that logged line and `ledgers` lacks harness
GIVEN that ledger then reads WHEN the watch publishes THEN `unreadable` lacks it and `ledgers` holds its read
Tests:     `intake-state.test.ts` — rows added to the `readLedgers` table (line ~97): aliases read; aliases missing reads `[]`; aliases not a list is `invalid` naming `ledgers.0.aliases`; a non-string element is `invalid` naming `ledgers.0.aliases.0`
           `initiatives-watch.test.ts` — the existing "exit 2 shows nothing" and "version 2 shows nothing" cases (line ~284) also assert `unreadable` holds the logged line; one new case: a good show after exit 2 clears it; an `aliases` table: `harness` maps to `auri-engine`; an alias equal to a listed ledger name is dropped; an alias two ledgers claim goes to the first; a relist that changes only an alias publishes. Rows for `unreadable`'s lifecycle: a `kept` after exit 2 keeps it; the list dropping the ledger removes it and publishes; a second identical exit 2 publishes nothing
Done when: compiles (`npm run typecheck`); the test gate runs the tests above
Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `src/plugins/managers/main/intake-state.ts` exists and declares `IntakeLedger` without an `aliases` field | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/intake-state.ts` 15–21: `ledger`, `kind`, `managerSession`, `path`, `parent` |
| `src/plugins/managers/main/initiatives-watch.ts` exists and declares `InitiativesSnapshot` without `unreadable` or `aliases` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 49–60: `ledgers`, `parents`, `managerSessions`, `folders`, `listed`, `scanned` |
| `readLedgers` reads each entry field by field and reports a bad field as `invalid` with its path (`ledgers.<n>.<field>`) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/intake-state.ts` 71–89, 161–189: `readLedger(entry, \`ledgers.${index}\`)`, `unread(...)` gives `<at> is missing` / `is not …`; note `parent` missing reads null rather than invalid, so "like the other fields" holds for `ledger`, `kind`, `path`, `manager_session` |
| the intake README says `ledgers --json` prints `aliases` on every entry | world | world | holds | `wigley-agents/tools/intake/README.md` 344–349: `"aliases": ["harness"]`, "`aliases` is the charter's list, `[]` when it names none"; README 63–65: `ledgers` lists only `domain` ledgers; the tool's `ledger_json` (`wigley-agents/tools/intake/intake` 1383–1389) emits `aliases` on every entry |
| an alias maps to the folder name (`harness` reaches `auri-engine`) | world | world | holds | `wigley-agents/tools/intake/README.md` 46–48 and 345 |
| `applyShow` has a `nothing` outcome for exit 2 and for an unknown version, and logs a line for it | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 402–408, 423–427 (`readShow`), 450–455 (`applyShow` logs `outcome.line` via `logOnce`) |
| the logged exit-2 line is `intake show <ledger> exited 2: …; showing nothing` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 405: `${name} ${exitText(result)}; showing nothing`; `src/shared/error-text.ts` 24–32: `exited 2: <last stderr line>`, or `exited 2` with no `: …` when stderr is empty |
| the logged version line is `intake show <ledger> has version <v>; showing nothing` | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 425 |
| a `kept` outcome leaves the ledger's state as it is | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 456–458: only `logOnce` |
| a ledger the list drops loses its read | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 303–325 (`takeLedgers` deletes from `shown` every ledger no longer a listed domain) |
| a `nothing` ledger is not in `ledgers` (the snapshot's `ledgers` comes from `shown`) | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 162–167, 452 (`shown.delete(ledger)`) |
| a listed domain ledger is keyed in `parents` whether read or not | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 168–170: `ledgers.filter(isDomain)` |
| a change to `shown` publishes a snapshot now | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/initiatives-watch.ts` 444–448 (`read` always publishes), 452–454 (`nothing` publishes when it deleted a read) |
| `src/plugins/managers/main/intake-state.test.ts` has the `readLedgers` `it.each` table at line ~97 | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/intake-state.test.ts` 94–97; its fixtures `HARNESS` (11–16) carry no `aliases` |
| `src/plugins/managers/main/initiatives-watch.test.ts` has "exit 2 shows nothing" and "version 2 shows nothing" cases at line ~284 that assert the logged line | wigley-ai-gui@main | tree | holds | `src/plugins/managers/main/initiatives-watch.test.ts` 284–311: cases `exit 2 shows nothing, logged once` and `version 2 shows nothing, logged once`, with `logs` and `shown` fields in the table type (215–225), which has no `unreadable` field yet; fixture `ledgerEntry` (33–45) carries no `aliases` |
| `npm run typecheck` is the compile check | wigley-ai-gui@main | tree | holds | `package.json` 22: `"typecheck": "tsc --noEmit"` |

## Proof

Commit 79a5dc478 · proof: diff read matches every Produces; wave 1 typecheck passed · concerns: the list-drop count in takeLedgers is not separately testable (parents always changes too)
