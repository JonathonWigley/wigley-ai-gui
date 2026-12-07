# 03 — The checks section of auri.json

Status: not started
Type: Task
Rung: hard · adds the `ChecksContribution` type and reader that 04 and 07 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/contracts/contributions.ts` · modify `src/shared/contributions-schema.ts` · create `src/plugins/checks/main/checks-reader.ts` · test `src/plugins/checks/main/checks-reader.test.ts` · test the schema's existing test file if it lists every feature key (`grep -rln "FEATURE_KEYS" src --include=*.test.ts`)
Consumes:  `CommandPattern`, `FeatureReader`, `Strategy` (exist)
Produces:  `CheckCommand`, `TestFiles`, `ChecksContribution` in `src/contracts/contributions.ts` as plan.md § File Structure writes them; `'checks'` in `FeatureKey` and last in `FEATURE_KEYS`; `checks?: ChecksContribution` on the contributions record beside `liveView?`; `export const checksReader: FeatureReader<ChecksContribution>` and `export function mergedChecks(strategies: readonly Strategy<ChecksContribution>[]): ChecksContribution` in `src/plugins/checks/main/checks-reader.ts`
Decisions:
- Follow `src/plugins/live-view/main/live-view-reader.ts` exactly: the reader returns `{ ok: false, reasons }` naming each bad path (`commands[2].kind: not a non-empty string`), and fills `valueFlags` with `[]` when absent; `mergedChecks` concatenates every strategy's `commands` and `testFiles` in source order, as `playtestPatternsOf` does.
- Field rules, per `agent-plugin/skills/writing-auri-json/SKILL.md` § checks (written ahead): `commands` and `testFiles` are both optional arrays (absent reads as `[]`); `kind` a non-empty string; `repo` optional non-empty string; `paths` optional array of non-empty strings; `files` a non-empty array; `skipMarkers` an array (may be empty). An unknown field inside an entry is a reason, as liveView treats one.
- The JSON schema (`contributions-schema.ts`) gains `checks` beside `liveView`, so the written `auri.schema.json` checks editors' files.
- The reader is registered by 04's `start.ts`; this task adds no plugin manifest.
GIVEN `{ "commands": [{ "kind": "tests", "program": "npm", "words": ["test"] }] }` WHEN read THEN ok with `valueFlags: []` and `testFiles: []`
GIVEN a command with `kind: ""` and a testFiles entry with no `files` WHEN read THEN not ok, with one reason per bad field naming its path
Tests:     `checks-reader.test.ts` — a table over good and bad sections (the GIVENs above, a non-object section, a `paths` holding a number), asserting the exact reasons; one `mergedChecks` case over two strategies.
Done when: `npm run typecheck` passes; the tests above pass.
Commit:    one commit for the group

## Proof

