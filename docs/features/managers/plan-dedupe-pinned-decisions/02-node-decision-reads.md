# 02 — Node-keyed decision reads and the manager pin

Status: done
Type: Batch
Rung: hard · adds the two node-keyed sources and the per-node pin shape 03 consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/main/standing-instructions.ts` · modify `src/plugins/managers/main/decision-pins.ts` · modify `src/plugins/managers/main/start.ts` · test `src/plugins/managers/main/standing-instructions.test.ts` · test `src/plugins/managers/main/decision-pins.test.ts` · modify `CHANGELOG.md`
Trees:     wigley-ai-gui@dedupe-pinned-decisions
Consumes:  none (the `--not-kind` flag task 01 adds is read only at runtime; tests run the sources' `args` against fakes)
Produces:  `export const BEYOND_STANDING: DomainBlockSource` and `export const PASSED_DOWN_BEYOND_STANDING: DomainBlockSource` in `decision-pins.ts`
           `DecisionPinsDeps.nodesOf(rowId: string): readonly RowNode[]` and `DecisionPinsDeps.blockOf(node: RowNode): string | null`, `isEmpty(node: RowNode): boolean` in `decision-pins.ts` (replace the domain-keyed `domainsOf`, `blockOf`, `isEmpty`)
Decisions:
- `STANDING_INSTRUCTIONS.args` → `['show', d, '--own', '--kind', 'process', '--brief', '--qualified']`;
  `PASSED_DOWN_INSTRUCTIONS.args` → `[... '--own', '--passed-down', '--kind', 'process', '--brief', '--qualified']`.
  Headings, `runName` and changed lines stay.
- `BEYOND_STANDING`: args `['show', d, '--own', '--not-kind', 'process', '--brief', '--qualified']`, `runName`
  `decision show ${d} --not-kind process`, block `headedBlock('Decisions in force')`, changed line
  `decisions in force ${d}: <n> records`. `PASSED_DOWN_BEYOND_STANDING`: the same with `--passed-down` after `--own`,
  `runName` `decision show ${d} --passed-down --not-kind process`, changed line `decisions in force ${d} passed down:
  <n> records`. `DECISIONS_IN_FORCE` is removed.
- `start.ts`: `decisionsInForce` becomes two stores, `beyondStanding` (BEYOND_STANDING) and `passedDownBeyond`
  (PASSED_DOWN_BEYOND_STANDING), ensured and refreshed beside `standing` and `passedDown` with the same node lists
  (`nodes.owned`, `nodes.passedDown`); a `beyondOf(node: RowNode)` picks the store as `blocksOf` does. Both stores'
  `changed` request `rulesCheck` (03's worker notes read them); dispose both where `decisionsInForce` was disposed.
- `createDecisionPins` sends one section per node of `nodesOf(rowId)` (start.ts passes
  `nodesOfDomains(listedInitiatives.parents, realDomainsOf(rowId))`), root first: the node's block; `Decisions in
  force (<node>): none.` when its read found none; `Decisions in force (<node>): not read; run decision show <node>
  --not-kind process.` before a read. A row with no nodes sends nothing, as a row with no domains does now. The
  event's `data.domains` keeps the row's domains.
- `leadLine(after)` → `Decisions in force after the ${after}, beyond the standing instructions your system prompt
  pins, as \`decision show <node> --not-kind process --brief\` prints them now:`.
- CHANGELOG `## Unreleased` › `### Changed`: one line: a manager's after-compaction decisions and a worker's note now
  hold each decision record once, one block per domain node.
GIVEN a manager owning `child` under `root`, with `root`'s other-kind read empty and `child`'s holding one line WHEN a
compaction ends THEN the event body is the lead line, `Decisions in force (root): none.`, then `child`'s block, in that order
GIVEN the standing source WHEN its args are read THEN they end in `--brief`, `--qualified`
Tests:     rows added to `decision-pins.test.ts`'s existing pin tests for the per-node body (owned, ancestor, none,
           not read); `standing-instructions.test.ts` asserts the four sources' args (one table)
Done when: `npm run typecheck` and `npx vitest run src/plugins/managers` pass (make's test gate runs the rest)
Commit:    one commit for the group

## Proof

Commit dd7255c81 · proof: diff read; wave typecheck passed · concerns: new stores request rulesCheck before 03 reads them (harmless)
