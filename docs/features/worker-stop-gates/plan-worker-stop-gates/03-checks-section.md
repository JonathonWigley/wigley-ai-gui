# 03 — The checks section of auri.json

Status: done
Type: Task
Rung: hard · adds the `ChecksContribution` type and reader that 04 and 07 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/contracts/contributions.ts` · modify `src/shared/contributions-schema.ts` · create `src/plugins/checks/main/checks-reader.ts` · test `src/plugins/checks/main/checks-reader.test.ts` · test the schema's existing test file if it lists every feature key (`grep -rln "FEATURE_KEYS" src --include=*.test.ts`)
Consumes:  `CommandPattern`, `FeatureReader`, `Strategy` (exist)
Produces:  `CheckCommand`, `TestFiles`, `ChecksContribution` in `src/contracts/contributions.ts` as plan.md § File Structure writes them; `'checks'` in `FeatureKey` and last in `FEATURE_KEYS`; `checks?: ChecksContribution` on the contributions record beside `liveView?`; `export const checksReader: FeatureReader<ChecksContribution>` and `export function mergedChecks(strategies: readonly Strategy<ChecksContribution>[]): ChecksContribution` in `src/plugins/checks/main/checks-reader.ts`
Decisions:
- Follow `src/plugins/live-view/main/live-view-reader.ts` exactly: the reader returns `{ ok: false, reasons }` naming each bad path (`commands[2].kind: not a non-empty string`), and fills `valueFlags` with `[]` when absent; `mergedChecks` concatenates every strategy's `commands` and `testFiles` in source order, as `playtestPatternsOf` does.
- Field rules, per `agent-plugin/skills/writing-auri-json/SKILL.md` § checks (written ahead): `commands` and `testFiles` are both optional arrays (absent reads as `[]`); `kind` a non-empty string; `repo` optional non-empty string; `paths` optional array of non-empty strings; `whole` optional boolean (absent reads as `false`); `program` and `words` as liveView requires them (`words` non-empty); `files` a non-empty array of non-empty strings; `skipMarkers` an array of non-empty strings (may be empty). Unknown fields pass unread, as liveView's reader lets them; `projectPathFlag` and `projectPathVariable`, which `CheckCommand` inherits from `CommandPattern`, are ignored by checks.
- Reason strings: a non-object section is `checks: not an object`; every field fault uses the wording liveView's reader uses for the same fault, prefixed with the field's path (`commands[2].kind: not a non-empty string`, `testFiles[0].files: not a non-empty array`, `commands[0].paths[1]: not a non-empty string`, `commands[0].whole: not a boolean`). Read liveView's strings before writing and reuse them word for word.
- `CheckCommand` gains `whole?: boolean` beside `kind`, `repo` and `paths` (plan.md § File Structure): when true, a matching segment with positionals past the pattern's words is a filtered run (`npm test -- src/a.test.ts`) and records nothing.
- The JSON schema (`contributions-schema.ts`) gains `checks` beside `liveView`, so the written `auri.schema.json` checks editors' files.
- The reader is registered by 04's `start.ts`; this task adds no plugin manifest.
GIVEN `{ "commands": [{ "kind": "tests", "program": "npm", "words": ["test"] }] }` WHEN read THEN ok with `valueFlags: []` and `testFiles: []`
GIVEN a command with `kind: ""` and a testFiles entry with no `files` WHEN read THEN not ok, with one reason per bad field naming its path
Tests:     `checks-reader.test.ts` — a table over good and bad sections (the GIVENs above, a non-object section, a `paths` holding a number, `words: []`, `whole: "yes"`, an unknown field that passes), asserting the exact reasons; one `mergedChecks` case over two strategies.
Done when: `npm run typecheck` passes; the tests above pass.
Commit:    one commit for the group

## Proof

Commit 80a392ba4 · proof: diff read: CheckCommand, TestFiles, ChecksContribution, checks key, checksReader, mergedChecks present; wave typecheck passed · concerns: program/words/valueFlags checks copied from liveView's private patternOf; docs/features/feature-contributions/design.md FeatureKey listing now stale
