# 12 — Managers main reads each manager's initiatives from the intake tool's ledger, read only

Status: done
Type: Task
Rung: deep · a watch over a CLI's output with rescans, stale reads, retries and version checks, keyed to rows by title
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/managers/main/intake-state.ts`
- create `src/plugins/managers/main/initiatives-watch.ts`
- modify `src/plugins/managers/contract.ts`
- modify `src/plugins/managers/main/start.ts` (the wiring block only; tasks 06 and 14 edit this file later)
- modify `src/contracts/platform.ts`
- modify `src/shared/platform.ts`
- modify `src/shared/program-lookup.ts`
- modify `src/shared/fake-processes.ts`
- test `src/plugins/managers/main/intake-state.test.ts`
- test `src/plugins/managers/main/initiatives-watch.test.ts`
- test `src/plugins/managers/main/start.test.ts`
- test `src/shared/platform.test.ts`
- test `src/shared/program-lookup.test.ts`
Bookkeeping: `CHANGELOG.md` — a line under `## Unreleased`: the app reads each manager's initiatives from the `intake` tool. The main agent writes it when it commits the group, so groups of one wave never clash on the file.

Consumes: nothing from another task. The intake ledger contract: `intake ledgers --json` →
`{"version":1,"ledgers":[{"ledger","kind":"domain","manager_session","path"}]}`; `intake show <ledger> --json` →
`{"version":1,"ledger","manager_session","items":[{id,received,source,request,route,owner,state,evidence[],corrects,updated}]}`,
items ordered by id, closed ones included; exit 0 ok, exit 2 an unknown or unreadable ledger.

Produces:
- `interface Initiative { id: string; text: string; state: 'new' | 'routed' | 'in progress' | 'done' | 'parked' |
  'dropped'; owner: string | null; updated: string }` in `src/plugins/managers/contract.ts`.
- `isOpenInitiative(initiative: Initiative): boolean` in `src/plugins/managers/contract.ts`: `new`, `routed` or
  `in progress`.
- `managersInitiativesSlot: KeyedSlotKey<readonly Initiative[], 'main', 'managers'>`, id `managers.initiatives`,
  keyed by manager row id, in `src/plugins/managers/contract.ts`.
- `readLedgers(stdout: string): LedgersRead` and `readLedgerShow(stdout: string): LedgerShowRead` in
  `intake-state.ts`, each a union `{ kind: 'ok'; … } | { kind: 'unknownVersion'; version: unknown } | { kind:
  'invalid'; reason: string }`.
- `createInitiativesWatch(deps): InitiativesWatch` (`snapshot()`, `rescan()`, `dispose()`) in
  `initiatives-watch.ts`, and the pure `initiativesByRow(snapshot, managers, rows): Record<string, readonly
  Initiative[]>` beside it.
- `intake` in `PlatformPrograms` and `ProgramName`.

The design is `docs/features/managers/design.md` § Initiatives. Model the parse on
`src/plugins/unity-pool/main/state-file.ts`, the watch on `src/plugins/unity-pool/main/pool-watch.ts`, and the run on
`src/plugins/unity-pool/main/pool-cli.ts`.

## Decisions

**Parse.**
- `text` is the item's `request`. `owner` is the item's `owner`, null when absent or empty. Other item fields are
  ignored.
- An item whose `state` is none of the six words, whose `request` is missing or not a string, or whose `owner` is
  neither null nor a string is skipped and logged once per ledger and reason; the rest of the ledger reads.
- A `version` other than 1 is `unknownVersion`.
- `readLedgers` keeps every ledger with its `kind` string, whatever the kind. Only `initiativesByRow` keeps `domain`
  ledgers. The Checklist Fix plan reuses the parse and run for `session` ledgers, so neither one filters by kind.

**Program.** `intake` candidates: `intake` then `~/.local/bin/intake`, on POSIX and Windows alike. Not-found message:
`intake was not found on PATH or in ~/.local/bin`. The fake processes map `intake` to `intake`. The watch finds it
through `processes.resolveProgram('intake')`, as live-view's probe finds `unity`, and runs it through
`processes.run`.

**Watch.**
- At start, run `intake ledgers --json`, then `intake show <ledger> --json` for each ledger, replacing that ledger's
  items whole.
- Watch, recursively, each distinct parent of the ledgers' folders (the domains root), with `onError` rescanning and
  `onMissed` reading every ledger again, as pool-watch does.
- A change under a ledger's folder runs `show` for that ledger. A change naming a folder directly under the root that
  no ledger has, or a ledger folder that is gone, runs `ledgers` again.
- A `show` that settles after a newer `show` of the same ledger started is dropped.
- No program, a `ledgers` run that exits non-zero, or no root to watch: log, show nothing, try again once a minute.
- `show` exiting 2: that ledger shows nothing, logged once. An unknown version: that ledger shows nothing, logged once
  per ledger and version.
- A transient failure of a `show` (`run` rejects, a non-2 non-zero exit, output `readLedgerShow` reads as `invalid`)
  keeps that ledger's last good items, logged once per ledger and reason, so a half-written read never blanks a
  manager's initiatives and count. With no last good items, it shows nothing.
- Every `run` passes `timeoutMs: 30000` and a `signal` from one abort controller; `dispose` aborts it, so in-flight
  runs are killed (`src/contracts/processes.ts` takes both), and a run that settles after `dispose` is ignored.
- The watch runs `ledgers` and `show` for `domain` ledgers only (the `kind` filter sits in the watch as well as in
  `initiativesByRow`). One `show` runs per ledger at a time; a change during a run queues one rerun after it. The
  parse and run helpers stay exported and take any kind, for the Checklist Fix plan's `session` ledgers.
- `dispose` stops the watch and the retry timer; a rescan after it does nothing.
- The app never writes the ledger and never reads its files: it only runs the two commands.

**Keying.** A ledger belongs to the tagged manager row whose title (`editableTitle`, else `label`) equals the ledger's
`manager_session`; when two manager rows share it, the first in row order. `managers.initiatives` holds one key per
tagged manager row, `[]` when no ledger matches, and drops a row's key when it is untagged. It republishes when the
snapshot, the managers state or the rows change, and only when the value changed.

## Tests

- `readLedgers ($case)` and `readLedgerShow ($case)` in `intake-state.test.ts`, `it.each` over JSON fixtures: `ok`,
  `version 2`, `not JSON`, `items missing`, `an unknown state word is skipped`, `empty owner is null`, `a missing or
  non-string request is skipped`, `a non-string owner is skipped`. Breaks if a bad item drops the whole ledger, or
  `request` is not the text.
- `initiativesWatch ($case)` in `initiatives-watch.test.ts`, with fake files, timers and processes: `start reads every
  ledger`, `a ledger file change reruns show for it only`, `a new ledger folder reruns ledgers`, `onError rescans`,
  `onMissed rereads`, `a stale show is dropped`, `exit 2 shows nothing`, `no program retries in a minute`, `dispose
  stops the retry`, `a ledger folder that is gone reruns ledgers and drops its initiatives`, `the first ledger
  appearing with no root to watch reruns ledgers`, `a transient failure keeps the last good items`, `a session ledger
  runs no show`, `a burst of changes runs one show with one rerun`, `dispose aborts in-flight runs`. Breaks if a change reruns every ledger, a slow old read overwrites a newer one, or a missing tool
  is never tried again.
- `initiativesByRow ($case)`: `title match`, `editableTitle wins over label`, `two managers share the title: first in
  row order`, `untagged row gets no key`, `no ledger: empty list`. Breaks if a worker row with the manager's title
  takes the ledger, or the order is not the rows'.
- A `start.test.ts` case: the slot publishes for a tagged manager and drops the key on untag.

Done when: compiles; `npm run typecheck` and `npm run lint` pass; `grep -rn "writeFile\|write(" src/plugins/managers/main/initiatives-watch.ts` finds nothing; the test gate runs the tests above.

Commit: one commit for the group.

## Proof

Commit b0f213a7 · proof: diff read: Produces present; wave 1 typecheck passed · concerns: oxfmt not run; managers/manifest.ts comment and README prerequisites do not name intake; start.test lines() filters intake lines
