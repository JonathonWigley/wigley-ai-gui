# 01 — The process inspector and its macOS adapter

Status: done
Type: Task
Rung: standard · default
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `src/contracts/process-inspector.ts` · create `src/main/process-inspector/mac-process-inspector.ts` · create `src/main/process-inspector/mac-inspector-parsers.ts` · test `src/main/process-inspector/mac-process-inspector.test.ts` · test `src/main/process-inspector/mac-inspector-parsers.test.ts` · modify `src/contracts/plugin.ts` · modify `src/main/main.ts` · modify `scripts/check-layers.mts` · modify `src/shared/plugin-part-harness.test-support.ts`
Trees:     wigley-ai-gui@stuck-commands
Consumes:  `requiredStdout(processes, program, args, { timeoutMs, anyExitCode })` in `src/main/processes/required-stdout.ts` · `ProcessRunner.run` in `src/contracts/processes.ts` · `FakeProcesses` in `src/shared/fake-processes.ts`
Produces:  in `src/contracts/process-inspector.ts`:
           `export type OpenFileKind = 'unixSocket' | 'pipe' | 'regularFile' | 'folder' | 'nullDevice' | 'other'`
           `export interface OpenFile { pid: number; fd: number; kind: OpenFileKind; name: string }`
           `export interface ProcessInspector { openFiles(pids: readonly number[], lastFd: number): Promise<OpenFile[]>; mainThreadCall(pid: number): Promise<string | null>; pipeMetByGrep(pid: number): Promise<string | null> }`
           in `src/contracts/plugin.ts`, on `MainServices`: `processInspector: ProcessInspector | null`
           in `src/main/process-inspector/mac-process-inspector.ts`: `export function createMacProcessInspector(processes: ProcessRunner): ProcessInspector`
Decisions:
- `openFiles` runs `/usr/sbin/lsof -a -p <pids joined by ,> -d 0-<lastFd> -Fftn` with a 5000 ms limit. It accepts any exit code: lsof exits 1 when one pid has no match. An empty `pids` answers `[]` and runs nothing.
- lsof prints one field a line: `p<pid>`, then for each file `f<fd>`, `t<type>`, `n<name>`. Kinds: `unix` is `unixSocket`; `PIPE` and `FIFO` are `pipe`; `REG` is `regularFile`; `DIR` is `folder`; `CHR` with the name `/dev/null` is `nullDevice`; every other type is `other`.
- `name` holds lsof's name as printed. Two descriptors that share one socket print the same name (`->0xa787aca0dcc4df2b`), which the stuck test compares.
- `mainThreadCall` runs `/usr/bin/sample <pid> 1 100 -mayDie` with a 10000 ms limit. It reads the `Call graph:` block's first thread, whose line holds `com.apple.main-thread`. It answers the deepest frame's function name when every line of that thread carries the thread's own sample count, else null. It strips the leading underscores and a `_nocancel` suffix: `__open` is `open`, `__read_nocancel` is `read`. A run that fails or times out answers null.
- `pipeMetByGrep` answers the named pipe a recursive `grep` walked into, else null. Its steps, in order:
  1. Read the command line: `/bin/ps -ww -o args= -p <pid>`. Split it at whitespace. Answer null unless the first word's base name is `grep`, `egrep` or `fgrep`, and one other word is `--recursive`, `--dereference-recursive` or matches `/^-[A-Za-z]*[rR]/`.
  2. Read the working folder: `/usr/sbin/lsof -a -p <pid> -d cwd -Fn`. Drop the first word and each word that starts with `-`. Resolve each other word against the working folder. With no word left, answer null.
  3. Run `/usr/bin/find -x <paths> -maxdepth 0 -type p -print`. Answer null when it prints anything: the command names a pipe itself, so a writer may come later.
  4. Run `/usr/bin/find -x <paths> -type p -print -quit`. Answer the first printed line, or null when nothing printed.
- Both `find` runs have a 10000 ms limit and accept any exit code, since one word is the search pattern and names no file. A timeout or a failure at any step answers null.
- Every method of the adapter that says null on failure never rejects. `openFiles` rejects when lsof times out or cannot run.
- `main.ts` picks the adapter with the same switch as `systemStatsFor`: `createMacProcessInspector(processes)` on macOS, null elsewhere. A live run and a drive run with live system stats get it. The self-test and a drive run with fake system stats get null, since the fake's pids name no real process.
- `scripts/check-layers.mts` gains `src/main/process-inspector` and its two test files, with the layers of the `src/main/system-stats` rows. The composition root's list gains the folder.
- The part harness serves `processInspector: null`.
GIVEN lsof exits 1 with rows for one of two pids WHEN openFiles runs THEN it answers those rows
GIVEN a call graph whose main thread splits into two branches WHEN mainThreadCall runs THEN it answers null
GIVEN `grep -r x .` in a folder that holds a named pipe WHEN pipeMetByGrep runs THEN find gets that folder's path and the pipe's path is the answer
GIVEN `grep -r ready status.fifo`, where `status.fifo` is a named pipe, WHEN pipeMetByGrep runs THEN it answers null and the second find never runs
Tests:     in the parsers test, tables with literal text: each lsof type to its kind, two pids in one output; the call graph of a `cat` on a socket (`read`), a `cat` on a named pipe (`__open` → `open`), `sleep` (`__semwait_signal` → `semwait_signal`), a split graph (null), an empty text (null). In the adapter test, over `FakeProcesses`: the exact argument lists, a timeout per method, `pipeMetByGrep` as a table: `/usr/bin/grep -rn x .` and `egrep --recursive x sub` answer the pipe; `grep x .` (not recursive), `cat p`, `python3 serve.py -r .`, a zsh whose text holds `grep -r`, a command that names a pipe, and a search with no pipe under it answer null.
Done when: compiles; the layer check passes; the tests above are written
Commit:    one commit for the group

Sample text for the call graph rows, from `cat` on a named pipe:

```
Call graph:
    10 Thread_178205322   DispatchQueue_1: com.apple.main-thread  (serial)
      10 start  (in dyld) + 6992  [0x18c6754e4]
        10 ???  (in cat)  load address 0x102ae8000 + 0x738  [0x102ae8738]
          10 open  (in libsystem_kernel.dylib) + 64  [0x18ca088f0]
            10 __open  (in libsystem_kernel.dylib) + 8  [0x18c9fd694]

Total number in stack (recursive counted multiple, when >=5):
```

`sample` marks a branch with `+`, `!`, `:` and `|` between the indent and the count, so the parser skips those characters.

## Proof

Commit c400f4201 · proof: diff read; typecheck and layer check pass; the parser reads real sample output of cat, sleep and grep · concerns: sample also saves a file in /tmp per probe (fixed with -file /dev/stdout); ps loses quoting, so a quoted path with spaces splits
