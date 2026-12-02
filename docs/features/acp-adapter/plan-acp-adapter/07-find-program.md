# 07 — findProgram for an agent's command

Status: not started
Type: Task
Rung: hard · adds `ProcessRunner.findProgram`, an interface tasks 11 and 12 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Spec: `docs/features/acp-adapter/design.md` § The `acp` plugin, the `command` bullet: an `acp.agents` entry's
`command` is a program name or a path, resolved through `ProcessRunner.findProgram`, the same PATH and PATHEXT lookup
`resolveProgram` runs.

Files:
- modify `src/contracts/processes.ts` (`ProcessRunner`, about line 45)
- modify `src/main/processes/node-processes.ts` (`createNodeProcesses`, about line 103; beside `resolveProgram`, about
  line 119)
- modify `src/main/processes/limited-processes.ts` (`limitRuns`, about line 40)
- modify `src/shared/plugin-service-views.ts` (`abortableProcesses`, about line 94)
- modify `src/shared/fake-processes.ts` (`FakeProcesses`, about line 88)
- test `src/main/processes/node-processes.test.ts` (beside `describe('resolveProgram')`, about line 399)
- test `src/main/processes/limited-processes.test.ts` (its four literal `ProcessRunner`s, about lines 30, 49, 71, 112)
- test `src/shared/fake-processes.test.ts`
- test `src/plugins/claude-code/main/claude-code-harness.test.ts` (`childProcesses`, about line 166: add a throwing
  `findProgram` beside its throwing `resolveProgram`, the only change in that file)

No other file implements `ProcessRunner` (checked at plan time: `grep -rn "resolveProgram:" src` and
`implements ProcessRunner`); `Pick<ProcessRunner, …>` users need no change. This task does not touch
`src/shared/fake-agent-harness.ts`.

Bookkeeping: none. No user-visible change, so no CHANGELOG line (the branch's other tasks add entries).

Consumes: `findProgram(command, search, files): Promise<string | null>` (tree: `src/shared/program-lookup.ts`) ·
`searchIn(deps, env)` (tree: `node-processes.ts`, about line 133) · `ProgramCandidate` (tree:
`src/contracts/platform.ts`)

Produces:
- `findProgram(command: string): Promise<ProgramCandidate | null>` on `ProcessRunner` in `src/contracts/processes.ts`
  — tasks 11 and 12 consume it by this exact name and signature.
- `scriptFoundProgram(command: string, candidate: ProgramCandidate | null): void` on `FakeProcesses` in
  `src/shared/fake-processes.ts` — tests of tasks 11 and 12 may script it.

## What changes

1. `ProcessRunner.findProgram(command)` contract comment, under `resolveProgram`'s:
   The program `command` names, as the found file with no leading args: a path (holding a separator, or starting with
   `~/`, `~\` on Windows) with `~` expanded, when that file exists; a bare name looked up in each folder of the login shell's PATH in
   order, and on Windows over PATH × PATHEXT, as `resolveProgram` looks up a candidate. Null when nothing is found.
   Never rejects. `run` and `spawn` start a found `.cmd` or `.bat` through `cmd.exe /d /s /c`, as they start any
   command.
2. `node-processes.ts`: `findProgram: (command) => findCommand(deps, command)`, where `findCommand` calls the shared
   `findProgram(command, searchIn(deps, process.env), deps.files)` and maps a found file to `{ command: found, args: [] }`.
   It reads `process.env` at each call, as `resolveProgram` does, since main swaps in the login shell's PATH after
   start. The `createNodeProcesses` comment adds one clause: `findProgram` looks a command up the same way at each
   call.
3. `limitRuns` and `abortableProcesses` forward `findProgram` at once, unchanged, as they forward `resolveProgram`;
   their comments name both.
4. `FakeProcesses`: `findProgram(command)` answers what `scriptFoundProgram(command, …)` set; unscripted, it answers
   `{ command, args: [] }` (found as given). Its class comment says so.

## Decisions

- The shared lookup (`src/shared/program-lookup.ts` `findProgram`) already treats a path and a bare name exactly as
  the spec asks, PATHEXT and `~` included, so the runner only wires it; `program-lookup.ts` does not change.
- No core setting is read: an entry's `command` is its own setting (`acp.agents`).
- The session host's own spawn does not shim a `.cmd` on Windows. That is the existing follow-up "Session host starts a
  claude shim on Windows" (`docs/features/followups.md` § Platform and packaging); this task does not fix it, so an
  ACP agent that is only a `.cmd` starts its outside-session runs (`run`) but not a session, the same as Claude's.
- `AGENTS.md`'s `processes/` tree entry (about line 261) names only `resolveProgram`. Task 15 (doc re-read) adds
  `findProgram` to it, since `AGENTS.md` is a doc written ahead.

## GIVEN / WHEN / THEN

- GIVEN `command` is the absolute path of the running Node binary WHEN `findProgram` runs THEN it answers
  `{ command: <that path>, args: [] }`.
- GIVEN a path that does not exist WHEN `findProgram` runs THEN it answers null.
- GIVEN a bare name whose file sits in a PATH folder WHEN `findProgram` runs THEN it answers that file.
- GIVEN `~/<name>` and a home folder holding `<name>` WHEN `findProgram` runs THEN it answers the expanded path.

## Tests

`node-processes.test.ts`, `describe('findProgram')`, one table `finds $case` over `hostNodeProcesses` (Node's binary
is the program on disk; `exec = process.execPath`, `dir = path.dirname(exec)`, `base = path.basename(exec)`):

| case | overrides / env | command | expected |
|---|---|---|---|
| a path that exists | — | `exec` | `{ command: exec, args: [] }` |
| a path that is missing | — | `path.join(dir, 'wigley-no-such-agent')` | `null` |
| a bare name on PATH | `process.env.PATH = dir` for the case, restored after | `base` | `{ command: path.join(dir, base), args: [] }` |
| a bare name not on PATH | `process.env.PATH = dir` | `'wigley-no-such-agent'` | `null` |
| `~` with a home | `homeDir: dir` | `` `~/${base}` `` | `{ command: path.join(dir, base), args: [] }` |

On Windows `base` is `node.exe`, which PATHEXT `.EXE` covers; the table holds on every OS.

`limited-processes.test.ts`: add `findProgram_PastTheLimit_ForwardsAtOnce`, beside
`resolveProgram_PastTheLimit_ForwardsAtOnce`: with one run holding the only slot, `limited.findProgram('auri')`
resolves to the inner runner's `{ command: '/usr/bin/auri', args: [] }`. Add `findProgram` to the other literal
runners (rejecting `unused`).

`fake-processes.test.ts`: `findProgram_UnscriptedAndScripted` (table): unscripted `auri` → `{ command: 'auri', args: [] }`;
scripted `auri` → `{ command: '/opt/auri', args: [] }` → that; scripted null → null.

## Done when

`npm run typecheck`, `npm run lint` and the tests above pass. `grep -n "findProgram" src/contracts/processes.ts`
shows the member.

## Commit

One commit for the group.

## Proof
