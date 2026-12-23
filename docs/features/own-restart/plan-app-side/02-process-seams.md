# 02 — Input, a private file and the program name

Status: done
Type: Task
Rung: hard · adds two members to seams that 14 and 17 consume, and handles a stream that can close early
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- modify `src/contracts/processes.ts`
- modify `src/contracts/files.ts`
- modify `src/contracts/platform.ts`
- modify `src/main/processes/node-processes.ts`
- modify `src/main/files/node-files.ts`
- modify `src/shared/fake-processes.ts`
- modify `src/shared/memory-files.ts`
- modify `src/shared/scoped-files.ts`
- modify `src/shared/platform.ts`
- modify `src/shared/program-lookup.ts`
- modify `src/shared/plugin-part-harness.test-support.ts` (`countingWatches` lists every member of `Files`)
- test `src/shared/files-contract.test-support.ts`
- test `src/main/processes/node-processes.test.ts`
- test `src/main/files/node-files.test.ts`
- test `src/shared/fake-processes.test.ts`
- test `src/shared/scoped-files.test.ts`
- test `src/shared/platform.test.ts`

Trees: wigley-ai-gui@main

Consumes: nothing

Produces:
- `ProcessRunOptions.input?: string` in `src/contracts/processes.ts`
- `Files.writePrivate(path: string, text: string): Promise<void>` in `src/contracts/files.ts`
- `'carry-over'` in `PlatformPrograms`, so in `ProgramName`, in `src/contracts/platform.ts`
- `FakeRun.input: string | undefined` in `src/shared/fake-processes.ts`

Decisions:

Input
- `runToEnd` opens stdin as a pipe only when `input` is given, an empty string included. It writes the text as UTF-8 and
  closes stdin. With no `input`, stdin is `ignore`, as now.
- A program that closes stdin early, or ends without reading it, is not a failure. The write error on stdin is dropped, and
  the run resolves with the program's own exit code and output.
- A timeout or an abort destroys stdin with the other two streams, so a large input nobody reads does not hold the run
  open.
- A missing program rejects with the same message as now, with or without `input`.
- `limitedProcesses` and `abortableProcesses` hand the options on whole and do not change.
- The fake records `input` on each run, `undefined` when none was given, and knows the program `carry-over`.

The private file
- `writePrivate` is the atomic write `write` does, with one difference: the temporary file is created with mode 0600, so no
  other account can read the text at any moment, and the rename keeps the mode. Setting the mode after the write would
  leave the text readable until then.
- Writing over a file with a wider mode leaves it 0600. Missing parent folders are made with the default mode, as `write`
  makes them.
- On Windows a mode has no effect. The file takes its folder's access list, and the user's temporary folder is inside the
  user's profile. Nothing more is done there.
- The scoped view checks the path as it does for `write`, before any I/O. Memory files store the text as `write` does and
  keep no mode.
- The live file (the last pairs, which can hold secrets) goes in the first of `services.tempFolders`, in a folder of its
  own that the plugin deletes after each call, as `askClaude` in `src/plugins/claude-code/main/claude-ask.ts` does. It
  survives least there: the OS clears it if the app dies between the write and the delete, while a file in the plugin's
  data folder stays until someone deletes it. On macOS that folder is also closed to other accounts.
- `tempFolders` is empty in the self-test. There the caller uses its own data folder. 14 and 17 build on both facts; this
  task writes no live file.

The program
- `carry-over` is looked up as `intake` is: the bare name on Windows; elsewhere the bare name, then
  `~/.local/bin/carry-over`.
- `NOT_FOUND_MESSAGES` in `program-lookup.ts` needs a row for it: `carry-over was not found on PATH or in ~/.local/bin`.

GIVEN a program that prints its stdin WHEN it runs with `input` THEN its output is that text, letters outside ASCII included
GIVEN a program that exits 3 without reading WHEN its input is larger than a pipe holds THEN the run resolves with code 3
GIVEN a program that never reads and never ends WHEN it runs with a large input and a timeout THEN it ends at the timeout as a run with no input does
GIVEN no `input` WHEN a program reads stdin THEN it reads the end at once, as now
GIVEN no file at the path WHEN `writePrivate` runs THEN the file is 0600, and so was its temporary file before the rename
GIVEN a file with mode 0644 WHEN `writePrivate` runs over it THEN it holds the new text with mode 0600
GIVEN a scoped view WHEN `writePrivate` gets a path outside it THEN it rejects before any I/O

Tests:
- `node-processes.test.ts`: the four input cases through `runScript`; its literal of every program gains `'carry-over'`.
- `fake-processes.test.ts`: a run records its `input`; one without records `undefined`.
- `files-contract.test-support.ts`: for `writePrivate`, the text reads back, missing parents are made, an existing file is
  replaced. This runs for the real and the memory files alike.
- `node-files.test.ts`: the two mode cases, skipped on Windows, the temporary file's mode read through the rename stand-in;
  a `writePrivate` row in the table of renames that are tried again.
- `scoped-files.test.ts`: a row in the table of paths rejected before any I/O.
- `platform.test.ts`: `carry-over` in the POSIX and the Windows table.

Done when: `npm run typecheck` exits 0; `npm test -- src/main/processes src/main/files src/main/system-stats src/main/screen-capture src/shared` passes; `npm run lint` is clean but for its changelog line, which 01 settles
Commit: one commit, by pathspec

## Proof

Commit 2dbb93e11 · proof: typecheck clean; tests of src/main/processes, files, system-stats, screen-capture pass · concerns: comment lines extended in memory-files.ts, fake-processes.ts and scoped-files.ts run longer than their neighbours; the closed-stdin test waits 200 ms and is unseen on Windows; input through a Windows .cmd shim is untested
