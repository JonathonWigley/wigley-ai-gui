# 04 — The quiet rule and the stuck test

Status: done
Type: Task
Rung: standard · default
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:     create `src/plugins/waits/main/quiet.ts` · create `src/plugins/waits/main/stuck-test.ts` · create `src/plugins/waits/main/stopped-message.ts` · test `src/plugins/waits/main/quiet.test.ts` · test `src/plugins/waits/main/stuck-test.test.ts` · test `src/plugins/waits/main/stopped-message.test.ts`
Trees:     wigley-ai-gui@stuck-commands
Consumes:  `ProcessInspector`, `OpenFile` ← 01 · `ProcessSample` in `src/contracts/system-stats.ts`
Produces:  in `quiet.ts`:
           `export interface QuietSpell { reading: string; intervals: number; isTested: boolean }`
           `export function readingOf(tree: readonly ProcessSample[], outputAt: number | null): string`
           `export function withReading(spell: QuietSpell | null, reading: string): QuietSpell`
           `export function isCandidate(spell: QuietSpell): boolean`
           in `stuck-test.ts`:
           `export type StuckCause = { how: 'reading'; program: string } | { how: 'opening'; program: string; pipe: string }`
           `export function treeOf(rootPid: number, processes: readonly ProcessSample[]): ProcessSample[]`
           `export async function stuckCauseOf(rootPid: number, tree: readonly ProcessSample[], inspector: ProcessInspector): Promise<StuckCause | null>`
           in `stopped-message.ts`:
           `export function stoppedMessage(stop: { taskId: string; description: string; isBackground: boolean; subagentName: string | null; cause: StuckCause }): string`
Decisions:
- `readingOf` joins each process's pid and `cpuTimeMs`, in pid order, and `outputAt`. Two equal readings are one quiet interval.
- `withReading`: an equal reading adds one to `intervals` and keeps `isTested`. A different one starts a spell with `intervals` 0 and `isTested` false.
- `isCandidate`: `intervals` is at least 3 and `isTested` is false. It counts intervals, never elapsed time: a Mac that slept makes a long gap out of one interval.
- `treeOf` answers the root and every process below it, `[]` when the root is not in the list.
- The classes and their proofs are `docs/features/background-waits/design.md` § The stuck watch. Only processes with no child in the tree are classed.
- "The same socket as the task shell's" compares `name` and needs both kinds to be `unixSocket`.
- Descriptors 1 and 2 are never judged.
- One `openFiles` call covers the root and every childless process, with `lastFd` 999. `mainThreadCall` runs one process after another. The function returns null at the first `other`, so no later process is probed.
- A rejected call, a null `mainThreadCall`, a null `pipeMetByGrep`, an empty tree, and a process with no descriptor 0 row are `other`.
- The cause named is the first stuck process in tree order. `program` is its `name`.
- `stoppedMessage` gives the texts of § The stuck watch, with that section's additions for a foreground command and a subagent's command. The parts join with one space into one paragraph.
GIVEN a childless `cat` in `read` whose descriptor 0 is a socket with another name than the shell's WHEN tested THEN null
GIVEN a stuck `cat` beside a childless `sleep` WHEN tested THEN null
GIVEN `cat | grep x` with `cat` on the shell's socket and `grep` on a pipe WHEN tested THEN the cause names `cat`
Tests:     `stuckCauseOf`, one table over a fake inspector built in the test. Stuck: `cat`, `eza` and `python3` in `read` on the shell's socket; `zsh` with `/dev/null` at 10; `grep` in `open` with a pipe found; the pipeline above. Null: `open` with a null `pipeMetByGrep`; `read` with a network socket at 3; `read` with a regular file at 3; a Node child on its own socket; a Node server in `kevent`; `nc` in `accept`; `sleep`; `tail` in `kevent`; the sleeping sibling; every process waiting on a neighbour; a rejected `openFiles`; a null `mainThreadCall`; an empty tree. `quiet`: three equal readings after the first are a candidate and two are not; a changed CPU time, a new pid and a new output time each start over; a tested spell is no candidate. `stoppedMessage`: the pipe path is named; the exit code shows for a foreground command only; the subagent's name shows for a subagent's command only.
Done when: compiles; the tests above are written
Commit:    one commit for the group

## Proof

Commit aa8353401 · proof: diff read; typecheck passes · concerns: a task shell with no child compares its input with itself, so any socket there counts as the shell socket; lint fails until task 06 adds the waits manifest
