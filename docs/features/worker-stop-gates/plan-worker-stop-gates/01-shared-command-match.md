# 01 — Shared command matching

Status: not started
Type: Task
Rung: hard · moves live-view's command parser behind a new shared signature that 04 consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `src/shared/command-match.ts` · test `src/shared/command-match.test.ts` · modify `src/plugins/live-view/playtest-command.ts` · test `src/plugins/live-view/playtest-command.test.ts`
Consumes:  `CommandPattern` in `src/contracts/contributions.ts` (exists)
Produces:  `export interface CommandMatch` and `export function matchCommand(command: string, patterns: readonly CommandPattern[]): CommandMatch | null` in `src/shared/command-match.ts`, shapes as in plan.md § File Structure
Decisions:
- Move, don't copy: `segmentsOf`, the heredoc and quote handling, the variable tracking (`noteVariables`, `$NAME`/`${NAME}` expansion from plain assignments and `cd`s) and the per-segment pattern match leave `playtest-command.ts` for `command-match.ts`. `parsePlaytestCommand` keeps its signature and doc and becomes a thin reader over `matchCommand` run once over `[...open, ...close]` with open before close, mapping the matched pattern back to `start` or `stop`.
- The rules are today's, written once in `matchCommand`'s doc comment: a segment matches a pattern when its program word (or for a `.py` program, the script Python runs) has the pattern's program as base name and its positionals start with the pattern's words, flags and `valueFlags` values skipped; within a segment the first pattern in list order wins; the last matching segment of the line wins.
- `cdFolder` is the folder the line's last `cd` before the matching segment names, expanded; a `cd` naming another variable or a command substitution gives null. `projectPath` keeps today's order: `projectPathFlag` value, else `projectPathVariable` as the line sets it, else `cdFolder`.
GIVEN `cd /a/b && npm test -- --run` WHEN matched against `{program: "npm", words: ["test"]}` THEN the match's `cdFolder` is `/a/b` and `words` start `npm test`
GIVEN `npm run drive -- key a` and patterns `[tests: npm test, live: npm run drive]` WHEN matched THEN the live pattern matches
GIVEN a heredoc whose body holds `npm test` WHEN matched THEN null
Tests:     `command-match.test.ts` — one table test of `matchCommand` over the cases above plus: a `python3 x/unity.py command editor.playmode start` against a `unity.py`-less program pattern (no match) and against `program: "unity"` with the `.py` rule; a `cd "$DIR"` with `DIR=/x` set earlier (cdFolder `/x`); a `cd $(pwd)` (cdFolder null). `playtest-command.test.ts` passes unchanged — it is the move's regression guard.
Done when: `npm run typecheck` passes; the tests above pass; `playtest-command.ts` holds no parser code of its own.
Commit:    one commit for the group

## Proof

