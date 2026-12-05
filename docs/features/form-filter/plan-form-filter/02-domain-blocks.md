# 02 — Domain block seam and the research index

Status: not started
Type: Task
Rung: hard · adds the domain block seam two adapters plug into, over an async process runner
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/managers/main/domain-blocks.ts`
- create `src/plugins/managers/main/research-index.ts`
- modify `src/plugins/managers/main/standing-instructions.ts`
- modify `src/plugins/managers/main/worker-note.ts`
- modify `src/plugins/managers/main/start.ts`
- modify `src/contracts/platform.ts`
- modify `src/shared/platform.ts`
- modify `src/shared/program-lookup.ts`
- create `src/plugins/managers/main/domain-blocks.test.ts`
- create `src/plugins/managers/main/research-index.test.ts`
- test `src/plugins/managers/main/standing-instructions.test.ts`
- test `src/plugins/managers/main/worker-note.test.ts`
- test `src/plugins/managers/main/start.test.ts`
- test `src/shared/platform.test.ts`
- test `src/main/processes/node-processes.test.ts`

Bookkeeping: `CHANGELOG.md` — one line under `## Unreleased` › `### Added`: a worker of a manager with a domain
carries the domain's research index in its note.
Consumes:  `ProcessRunner` `run` and `resolveProgram` (tree) · `ledgerByRow` (tree, managers start.ts)
Produces:
- In `domain-blocks.ts`:
  - `export interface DomainBlockSource { program: ProgramName; runName(domain: string): string; args(domain: string): readonly string[]; unknownDomainExit: number | null; block(domain: string, output: string): string | null; changedLine(domain: string, block: string | null): string }`
  - `export interface DomainBlocks { refresh(domains: readonly string[]): void; ensure(domains: readonly string[]): void; textOf(domain: string): string | null; dispose(): void }`
  - `export function createDomainBlocks(deps: { processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>; log: PluginLog; source: DomainBlockSource }): DomainBlocks`
- In `standing-instructions.ts`: `standingBlock` unchanged and `export const STANDING_INSTRUCTIONS: DomainBlockSource`.
  `createStandingInstructions` and the `StandingInstructions` interface go: managers start.ts calls
  `createDomainBlocks({ ..., source: STANDING_INSTRUCTIONS })`.
- In `research-index.ts`: `export const RESEARCH_INDEX_MAX_CHARS = 16_000`,
  `export function researchIndexBlock(domain: string, output: string): string | null`, and
  `export const RESEARCH_INDEX: DomainBlockSource`.
- In `worker-note.ts`: `workerNote(manager: { title: string; rowId: string; rules: string }, pinnedRules: string | null, researchIndex: string | null): string`.
- `ProgramName` gains `research`: `PlatformPrograms.research`, candidates `research` then `~/.local/bin/research` on
  POSIX and `research` on Windows (the `decision` entries' shape), and the not-found message
  `research was not found on PATH or in ~/.local/bin`.
Decisions:
- The seam (`wigley:codebase-design`: two adapters make the seam real): `createDomainBlocks` is the runner body
  moved from `createStandingInstructions` unchanged in behaviour — one run per domain at a time, a request during a
  run runs once more after it, `refresh` forgets unlisted domains, `ensure` runs only unread or all-failed domains,
  failures logged once, `dispose` kills runs. Only the program, its args, the unknown-domain exit, the block builder
  and the two log texts come from the source.
- `STANDING_INSTRUCTIONS` keeps every current text: program `decision`, args `['show', domain, '--kind', 'process',
  '--brief']`, run name `decision show <domain>`, unknown-domain exit 2, block `standingBlock`, changed line
  `standing instructions <domain>: <n> records`.
- `RESEARCH_INDEX`: program `research`, args `['cards', '--domain', domain]`, run name `research cards <domain>`,
  unknown-domain exit `null` (`research` exits 0 with empty output for an unknown domain), changed line
  `research index <domain>: <n> reports`.
- `researchIndexBlock`: the output's trailing whitespace trimmed; empty → null. The block is the heading
  `Research index (<domain>)`, then the output's lines. When the block passes `RESEARCH_INDEX_MAX_CHARS` characters
  (code points), keep the heading and the leading lines (`research cards` prints newest first) while the block with
  the pointer line stays within the cap, then end with the pointer line
  `More reports: run research cards --domain <domain>.`
- Worker note order: the head line, the pinned worker rules (or the fallback lines), the research index block when it
  is not null, then the `Rules from "<title>":` lines.
- Fallback line 1 of `workerNote` (used only when the pinned rules were not read) reads:
  `- Your forms go to "${title}" first. It may answer them, settle single items from research as Decided notices and pass the rest to the user, or send a form back to you with send_back_round: your ask_round then returns outcome "rework" with a note naming what to research, settle or re-ask, or, for a look sign-off, a checklist and the reference paths. Put research { findings, searches, forked } on every question but a look sign-off and a question with an approves choice. A look sign-off carries look: { sign_off: <choice number> } and its reference beside each render.`
  The other fallback lines stay.
- Wiring in managers `start.ts`: a second `createDomainBlocks` for `RESEARCH_INDEX`, refreshed and ensured at the
  same three places as the standing instructions (the initiatives watch's `changed`, `rows.on`, `setReal`) over the
  same `realManagerDomains()`, and disposed beside it. The worker-note `addRowInstructions` callback reads the
  manager's domain with `ledgerByRow(initiatives, published, [...rows.all().values()])[managerId] ?? null` and passes
  `researchIndex.textOf(domain)` (null for no domain); then it calls `researchIndex.refresh(realManagerDomains())`, so
  a report filed since the last read reaches the next worker start. The read uses the last good block, since the
  reader stays synchronous.
- No `research` program: the source's run is `dropped` with `programNotFoundMessage('research')`, logged once, and the
  domain holds null: no block.
GIVEN `research cards` prints 3 lines for domain `harness` WHEN a worker of the `harness` manager starts THEN its
note holds `Research index (harness)` and the 3 lines, after the pinned rules and before the manager's rules.
GIVEN output of 20,000 characters WHEN `researchIndexBlock` builds the block THEN it is at most 16,000 characters,
keeps the first lines in order and ends with `More reports: run research cards --domain harness.`
GIVEN no `research` program WHEN two refreshes run THEN no block is held and the not-found line is logged once.
Tests:
- `domain-blocks.test.ts`: move the run-behaviour tests of `describe('createStandingInstructions')` from
  `standing-instructions.test.ts` (`refresh_ForgetsUnlistedDomains`, `ensure_RunsOnlyUnreadDomains`,
  `refresh_DuringARun_RunsOnceMoreAfter`, `dispose_DropsLateResults`, `refresh_LogsTheRecordCountOnChange` and the two
  `it.each` tables) under `describe('createDomainBlocks')`, run against `STANDING_INSTRUCTIONS`; add one row to the
  exit table for a source with `unknownDomainExit: null` (exit 0 with empty output holds null).
- `standing-instructions.test.ts` keeps `describe('standingBlock')`.
- `research-index.test.ts`: `researchIndexBlock_ $case` table — empty output → null; three lines → heading plus
  lines; output past the cap → newest lines kept, pointer last, length within 16,000.
- `worker-note.test.ts`: add rows to the `workerNote` table for a research index with and without pinned rules and
  manager rules; update `workerNote_FormLine` to the new fallback line 1.
- `start.test.ts` (managers): one test that a worker's note carries the research index block of its manager's domain
  from a fake `research` program, beside the existing standing-instructions test.
- `platform.test.ts` and `node-processes.test.ts`: add `research` where the tables list every program.
Done when: compiles; `grep -n "createStandingInstructions" src` finds nothing; the test gate runs the tests above.
Commit:    one commit for the group

## Proof

