# 01 — Shared command matching

Status: done
Type: Task
Rung: hard · moves live-view's command parser behind a new shared signature that 04 consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `src/shared/command-match.ts` · test `src/shared/command-match.test.ts` · modify `src/plugins/live-view/playtest-command.ts` · test `src/plugins/live-view/playtest-command.test.ts`
Consumes:  `CommandPattern` in `src/contracts/contributions.ts` (exists)
Produces:  `export interface CommandMatch`, `export function matchCommand(command: string, patterns: readonly CommandPattern[]): CommandMatch | null` and `export function matchAllCommands(command: string, patterns: readonly CommandPattern[]): CommandMatch[]` in `src/shared/command-match.ts`, shapes as in plan.md § File Structure
Decisions:
- Move, don't copy: `segmentsOf`, the heredoc and quote handling, the variable tracking (`noteVariables`, `$NAME`/`${NAME}` expansion from plain assignments and `cd`s) and the per-segment pattern match leave `playtest-command.ts` for `command-match.ts`. `parsePlaytestCommand` keeps its signature and doc and becomes a thin reader over `matchCommand` run once over `[...open, ...close]` with open before close, mapping the matched pattern back to `start` or `stop`.
- The rules are today's, written once in `matchCommand`'s doc comment: a segment matches a pattern when its program word (or for a `.py` program, the script Python runs) has the pattern's program as base name and its positionals start with the pattern's words, flags and `valueFlags` values skipped; within a segment the first pattern in list order wins; the last matching segment of the line wins.
- `cdFolder` is the folder the line's last `cd` before the matching segment names, variables expanded, as written: a relative `cd` (`cd src`, `cd ..`, `cd ~/x`) stays relative, chained onto an earlier `cd` on the line when there is one; the caller resolves it. A `cd` naming an unset variable or a command substitution gives null. `projectPath` keeps today's rule exactly: the `projectPathFlag` value; else, only for a pattern with `projectPathVariable`, that variable as the line sets it, else the `cd` folder (today's `PWD` fallback); else null. A flag-only pattern after a `cd` still gives `projectPath: null`.
- `matchAllCommands` returns one match per matching segment, in line order (the first pattern in list order per segment). `matchCommand` is its last element. Each match carries `exit`, how far the line's exit code speaks for that segment: `own` when it is the line's last segment; `chain` when only `&&` joins follow it; `hidden` when a `|`, `;`, `||` or `&` follows it.
GIVEN `cd /a/b && npm test -- --run` WHEN matched against `{program: "npm", words: ["test"]}` THEN the match's `cdFolder` is `/a/b` and `words` start `npm test`
GIVEN `npm run drive -- key a` and patterns `[tests: npm test, live: npm run drive]` WHEN matched THEN the live pattern matches
GIVEN a heredoc whose body holds `npm test` WHEN matched THEN null
GIVEN `npm run typecheck && npm test 2>&1 | tail -5` and patterns `[typecheck, tests]` WHEN `matchAllCommands` runs THEN two matches: typecheck with `exit: chain`, tests with `exit: hidden`
Tests:     `command-match.test.ts` — one table test of `matchCommand` and `matchAllCommands` over the cases above plus: `python3 x/unity.py command editor.playmode start` against `program: "unity.py"` (matches) and against `program: "unity"` (no match); `python3 -u x/unity.py command …` against `program: "unity.py"` (matches, `-u` skipped); `npm run drive -- click x` against `words: ["run", "drive", "click"]` (matches); a `cd "$DIR"` with `DIR=/x` set earlier (cdFolder `/x`); `cd a && cd b && npm test` (cdFolder `a/b`); a `cd $(pwd)` (cdFolder null); a flag-only pattern (`projectPathFlag`, no `projectPathVariable`) after `cd /a` with no flag given (`projectPath` null); `npm test; echo done` (`exit: hidden`). `playtest-command.test.ts` passes unchanged — it is the move's regression guard; confirm it holds a flag-only-after-`cd` row, and add one if not.
Done when: `npm run typecheck` passes; the tests above pass; `playtest-command.ts` holds no parser code of its own.
Commit:    one commit for the group

## Proof

Commit 34ff54ff6 · proof: diff read: CommandMatch, matchCommand, matchAllCommands present; wave typecheck passed · concerns: PWD and the projectPathVariable fallback now follow the chained cd folder (cd a && cd b gives a/b); AGENTS.md src/shared entry lacks command-match.ts (task 08)
