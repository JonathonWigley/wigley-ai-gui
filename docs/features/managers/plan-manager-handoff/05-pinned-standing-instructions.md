# 05 — Pinned standing instructions

Status: done
Type: Task
Rung: hard · adds async `decision` runs on the initiatives watch's change pattern and joins them into a synchronous instructions reader
Wave: 2 · Depends on: 01, 03
Plan: [plan.md](plan.md)

Files (app):
- create `src/plugins/managers/main/standing-instructions.ts`
- test `src/plugins/managers/main/standing-instructions.test.ts`
- modify `src/plugins/managers/main/initiatives-watch.ts` (export `ledgerByRow`; `initiativesByRow` uses it)
- test `src/plugins/managers/main/initiatives-watch.test.ts`
- modify `src/plugins/managers/main/start.ts` (create the reader, refresh it, append its block)
- test `src/plugins/managers/main/start.test.ts`
- modify `src/plugins/managers/manifest.ts` (manifest comment names the `decision` run)
- modify `CHANGELOG.md` (`## Unreleased`)

Consumes:
- `decision show <domain> --kind process --brief` ← 01 (plan.md § File Structure). Output: one line per record,
  `<id> [<key>] <decision> — why: <why> — <decider> <date>`, ending ` (until <text>)` when the record has `until`;
  no line when the domain has no active `process` record. Exit 2 for an unknown domain.
- `main/start.ts` and `manifest.ts` after 03's edits ← 03 (shared files).

Produces:
- `export function ledgerByRow(snapshot: InitiativesSnapshot, managers: ManagersState, rows: readonly SessionRow[]): Record<string, string | null>` in `src/plugins/managers/main/initiatives-watch.ts` — each manager row's domain ledger name by the rule `initiativesByRow` uses today (the first domain ledger whose manager session is the row's title, taken by the first manager row in row order with that title), null when none
- `export function standingBlock(domain: string, output: string): string | null` in `src/plugins/managers/main/standing-instructions.ts`
- `export interface StandingInstructions { refresh(domains: readonly string[]): void; ensure(domains: readonly string[]): void; textOf(domain: string): string | null; dispose(): void }`
- `export function createStandingInstructions(deps: { processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>; log: PluginLog }): StandingInstructions`

Decisions:
- **Block text.** `standingBlock` returns `Standing instructions (<domain>)` then a newline, then `output` with its
  trailing whitespace trimmed, verbatim; null when the trimmed output is empty. plan.md pins the heading.
- **Where it goes.** The managers row reader (`managerRulesInstructions` in `start.ts`) returns, for a manager-role
  row, `pinned.manager` and the row's block joined by a blank line; the block alone when `pinned.manager` is null;
  `pinned.manager` alone when the row has no block. The row's domain is `ledgerByRow(initiatives, published, rows)`
  for that row. A row not yet in `managers.state` (a launch's first start) has no domain and gets no block: its
  first-message title matches no ledger anyway, and the successor reads the standing instructions from the
  `handoff` brief.
- **One rule for title → domain.** `initiativesByRow` is rewritten on `ledgerByRow`, so the Initiatives section and
  the pinned block can never pick different ledgers. Behaviour of `initiativesByRow` is unchanged.
- **Runs.** The program is `decision`, found with `processes.resolveProgram('decision')`; each run is
  `decision show <domain> --kind process --brief` with a 30 s timeout and the dispose's abort signal, as
  `initiatives-watch.ts` runs `intake`. One run per domain at a time; a request during a run runs it once more
  after it (the `requestShow` pattern).
- **Outcomes.** Exit 0: store `standingBlock(domain, stdout)` (null included). Exit 2: drop the domain's text. Any
  other exit, a timeout or a throw: keep the last good text. No `decision` program: no text for any domain. Each
  failure line is logged once (`logOnce` pattern), naming the domain and the exit (`decision show <domain> exited
  <code>: <last stderr line>`, or `decision not found on PATH` from `programNotFoundMessage('decision')`).
- **Refresh.** `refresh(domains)` re-runs every listed domain and forgets the text of each domain not listed. `ensure(domains)` runs only listed
  domains with no read yet. `start.ts` calls `refresh` with the domains `ledgerByRow` gives the real managers in the
  initiatives watch's `changed` callback (the watch fires on any change under a domain folder, which holds
  `decisions.jsonl`), and `ensure` in the `rows.on` listener and after the load commits, so a renamed manager gets
  its block without waiting for a file change. Nothing pushes text to a running session: a process start reads the
  last good text.
- **Run budget (Decided).** The watch's `changed` fires after every `intake show` read, so any intake write by any
  manager re-runs `decision show` once per real manager's domain. That is the trigger and the only gate: one run
  plus at most one rerun per domain, each with the 30 s timeout. No debounce is added.
- **Rename before a snapshot.** A retitle (the takeover's `setTitle`) fires `rows.on`; when the last initiatives
  snapshot does not yet hold the row's ledger, `ensure` gets no domain for it, and the next `changed` callback reads
  it. The cost is a later first read, never a lost one, and the successor has the `handoff` brief meanwhile.
- **Log line for the live check.** Each read whose block differs from the last logs
  `standing instructions <domain>: <n> records`, `<n>` being the block's line count less the heading (0 for null).
  Task 07 reads it.
- **Dispose.** `dispose()` aborts every run, and a result settling after it stores nothing; `start.ts` disposes it
  with the other parts.
- **Changelog** under `## Unreleased`, `### Added`:
  `- A manager session with a domain carries the domain's standing instructions (its process decisions) pinned at each start, under "Standing instructions (<domain>)".`

GIVEN manager row "Work Harness" whose title matches the domain ledger `harness`, and `decision show harness --kind process --brief` prints two lines
WHEN the row's process starts
THEN its instructions hold the manager rules, a blank line, `Standing instructions (harness)` and the two lines verbatim

GIVEN a manager row whose title matches no ledger
WHEN its process starts
THEN its instructions hold the manager rules alone

Tests:
- `standing-instructions.test.ts` over `FakeProcesses` (as `initiatives-watch.test.ts` uses it):
  - `standingBlock_HeadingThenOutput` (it.each): two lines → heading + both lines; output with trailing newline → trimmed; empty or whitespace output → null; a line ending ` (until 2026-12-31)` kept verbatim.
  - `refresh_Outcomes` (it.each): exit 0 with lines → `textOf` is the block; exit 0 empty → null; exit 2 after a good read → null; exit 1 after a good read → the last good block, one log line; timeout → last good block; no `decision` program → null, log `decision` not found once.
  - `refresh_ForgetsUnlistedDomains` — refresh([a,b]) then refresh([a]) → `textOf('b')` null.
  - `ensure_RunsOnlyUnreadDomains` — after refresh([a]), ensure([a,b]) runs `show` for b only.
  - `refresh_DuringARun_RunsOnceMoreAfter` — two refreshes while a's run is pending → exactly one more run after it.
  - `dispose_DropsLateResults` — a run settling after dispose stores nothing.
  - `refresh_LogsTheRecordCountOnChange` — two lines → `standing instructions harness: 2 records`, once; the same output again logs nothing.
- `initiatives-watch.test.ts`: `ledgerByRow` rows added to the `initiativesByRow` table's cases (title match, second row with the same title → null, no match → null, non-manager row → no key); the existing `initiativesByRow` cases stay green.
- `start.test.ts` `managerRules_AppendTheStandingInstructions` (it.each): domain with records → rules, blank line, block; domain with none → rules alone; unreadable `manager.md` → block alone; worker row → no block. The fake processes answer `decision show harness --kind process --brief`.
- `start.test.ts` `ensure_RunsAfterRename` — with a snapshot holding ledger `harness`, renaming a manager row to `Work Harness` runs `decision show harness --kind process --brief` once.

Done when: `npm test` passes the tests above; `npm run lint` passes; the manifest comment names the `decision show` run beside the `intake` runs.
Commit: one commit for the group.

## Proof

Commit app 0e3a969cd · proof: diff read: ledgerByRow, standingBlock, createStandingInstructions, the rules reader join; tsc passes; oxfmt applied by the main agent to three files (tooling only); tests deferred to the test gate · concerns: files outside the list: decision added to PlatformPrograms, platform candidates, program-lookup, fake-processes, node-processes test; README requirements and AGENTS.md lines; ensure skips a domain whose first read failed until the next watch change; no ensure on tag
