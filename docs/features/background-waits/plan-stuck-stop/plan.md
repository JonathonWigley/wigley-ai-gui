# Stop stuck commands — plan

Feature: Background waits · Implements: none · Ticket: none
Target: main · Written: 2026-12-23

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

The app stops a command that can never finish, within about a minute, and tells its session why. It never stops a healthy
one. This is the first of two releases and ships alone. The second, the stated length, gets its own plan once this one is
on `main`, so that plan names code that exists.

## Architecture

- **Contracts**: `agent.ts` gains the task fields and calls. `process-inspector.ts` is new.
- **Main**: a macOS `ProcessInspector` adapter, picked in `main.ts`; null on another OS.
- **claude-code**: the only code that knows how Claude names a task's output file and stops a task.
- **chat**: passes the two task calls to a row's process.
- **mailbox**: one new event kind.
- **waits**: a new plugin with a main part only. It samples, judges, stops and tells.

## Preconditions

- The worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-stuck-commands` is on the branch
  `stuck-commands`, built on `8a878ca62` (1.129.1), which is `origin/main`'s tip:
  `git -C <worktree> merge-base --is-ancestor 8a878ca62 HEAD`.
- `stop_task` ends a foreground and a background command, and the harness starts no turn for it: measured on Claude
  2.1.356, `docs/features/agent-chat/claude-stream.md` § Subagents, Probe 8.
- `lsof`, `sample`, `ps` and `find` answer as task 01 says: measured on macOS 26.7.3, 2026-12-23.
- Two peers hold uncommitted work on shared files. "Sign-in Frees Sessions" edits the chat contract, `chat-sessions.ts`,
  chat's `start.ts` and the mailbox contract. "Stop Gate Follow-ups" edits the mailbox contract and policy, `AGENTS.md`,
  `README.md` and `CHANGELOG.md`. Each addition sits on its own lines, and `wigley-push` rebases. Both were told.

## Docs written ahead

In the commit "Docs: background waits design, stop_task facts and planned entries": `docs/features/background-waits/design.md`,
`docs/features/agent-chat/claude-stream.md` (Probe 8), `docs/features/mailbox/design.md` (the kind), `AGENTS.md` (three
planned entries).

## Mandatory Reads

- `AGENTS.md`, whole: the plugin rules, the layer check, the injected services, the test rules.
- `docs/features/background-waits/design.md`, whole.

## Design Overview

```
Claude ─task_started/updated/notification─▶ claude-code ─taskStarted, taskBackgrounded, taskFinished─▶ chat ─▶ waits
                                                                                                          │
every 15 s while a task runs:  systemStats.sample() ─▶ chat.findTask ─▶ task tree ─▶ quiet for 3 intervals? │
                                                                                         │ yes
                                                 processInspector ─▶ stuck, and no process is "other"? ─no─▶ leave it
                                                                                         │ yes
                                              one more sample, still quiet and held? ─▶ chat.stopTask
                                                                                         │ taskFinished: failed
                                                                               mailbox: background-command
```

Decisions: `docs/features/background-waits/design.md` § Decisions. The design's `expectedMs` field waits for the second
release, since nothing reads it before.

Out of scope:

- the stated length, its timer, message, extension, setting and hook: the second release
- a worker that stalls with no task running: the follow-up "Stall watchdog for a working worker"
- Windows and Linux adapters: `processInspector` is null there and nothing is stopped
- foreground tasks counting as background work in chat's `trackBackground`: unchanged

## File Structure

New: `src/contracts/process-inspector.ts`; `src/main/process-inspector/` (adapter and parsers);
`src/plugins/claude-code/main/task-shell.ts` (the match, a pure function); `src/plugins/waits/` (`manifest.ts`, and in `main/`
`quiet.ts`, `stuck-test.ts`, `stopped-message.ts`, `stuck-watch.ts`, `start.ts`).

Boundary rules:

- The string `/tasks/` and the `stop_task` request stay inside `claude-code`.
- `lsof`, `sample`, `ps` and `find` stay inside `src/main/process-inspector/`.
- `quiet.ts`, `stopped-message.ts` and the test in `stuck-test.ts` hold every rule. `stuck-watch.ts` holds timing and
  lifecycle only.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 03 → 05 → 06 → 07 → 08

### Wave 1
- [x] [Process inspector](01-process-inspector.md)
- [x] [Mailbox kind](02-mailbox-kind.md)

### Wave 2
- [x] [Adapter tasks](03-adapter-tasks.md) — after 01
- [x] [Stuck test](04-stuck-test.md) — after 01

### Wave 3
- [x] [Chat exports](05-chat-exports.md) — after 03

### Wave 4
- [x] [Waits plugin](06-waits-plugin.md) — after 02, 04, 05

### Wave 5
- [x] [Doc re-read](07-doc-re-read.md) — after 01, 02, 03, 04, 05, 06
- [x] [Final verification](08-final-verification.md) — after 07

## Run log

Review base: 1274d1dec032afef6820b4097aec91e484799e47

### Groups
- 01 · standard · c400f4201 · diff read; typecheck and layer check pass; the parser reads real sample output of cat, sleep and grep · concerns: sample also saves a file in /tmp per probe (fixed with -file /dev/stdout); ps loses quoting, so a quoted path with spaces splits
- 02 · standard · 4907def2c · diff read; typecheck passes · concerns: docs/features/mailbox/design.md lists kinds and deliveries twice (lines 67 and 138): task 07 checks both
- 03 · hard · 1a4ac8b63 · diff read; typecheck passes · concerns: the Monitor start line in the test is a guess, not a captured line; docs/features/agent-tower/design.md lines 68-69 lack background and taskBackgrounded (task 07)
- 04 · standard · aa8353401 · diff read; typecheck passes · concerns: a task shell with no child compares its input with itself, so any socket there counts as the shell socket; lint fails until task 06 adds the waits manifest
- 05 · standard · 9fefc9e9a · diff read; typecheck passes · concerns: the attaching test row relies on the attach not settling within one microtask
- 06 · deep · 47b6158b5 · diff read, npm run typecheck passed · concerns: a stop pending when the app quits is never told; the last sample must match CPU times read before the probe, so a sample that charges CPU to its target would stop nothing (live check confirms)
- 07 · standard · 9bb387c77 · diff read against the code; the plan-stuck-stop grep prints nothing · concerns: none
- 08 · strong-low · none · live run on a90d4539f, Haiku 5.5: checks 1, 2, 4, 5, 6, 7, 8 passed; 3 passed on a rerun whose command can end by itself; every stuck command stopped 54 to 67 s after its start or the app restart; no healthy command stopped; a stopped session fixed its command and finished its task · concerns: none
### Contract changes
- taskShellOf(taskId, files): as planned → taskShellOf(taskId, files, processes) · why: picking the match whose parent does not match needs parent pids · consumers: none · group 03
- taskShellOf(taskId, files, processes) → taskShellOf(taskId, files, topDownPids) · why: the topmost process is the first in top-down order · consumers: none · review fix 1
### Rulings
- an absolute grep word goes to find as printed, a relative one is joined and normalized — posixPaths does it, so the layer row adds src/shared/paths — a dir-symlink/.. searches another folder than grep does · group 01
- ps, the cwd lsof and sample must exit 0 — any other answer is null, which means no stop — a usable answer from a failing run is lost · group 01
- findTask answers null after end rather than throwing — the plan gives the throw only to stopTask — a caller gets null in place of an error · group 03
- the opening case ends on its own advice and leaves out the reading advice — the design words it so — message text only · group 04
- the timer also stops once every held task has used its three lookups — never sampled further — nothing missed · group 06
- sessionEnded drops the row only when its host session id is the row's own — after a clear the old process's end can arrive late — other lifecycle events still drop it · group 06
- a subagent whose spawn was never seen is named by its id — null would name the main agent — a raw id shows · group 06
### Fixes in place
- src/main/main.ts — the comment above offscreenRunServices left out the new parameter — it names processInspector · group 01
- src/contracts/agent.ts above taskStarted — the comment said a task always runs apart from its turn, false for a foreground command — comment removed · group 03
- src/main/process-inspector/mac-process-inspector.ts — sample left a file in /tmp per probe — -file /dev/stdout, commit 012d057ba · main agent
### Review depth
- 01 · depth Full · shared contract (ProcessInspector, MainServices) · cites: +  processInspector: ProcessInspector | null;
- 02 · depth Full · shared contract and stored message format · cites: +  'background-command',
- 03 · depth Full · shared contract (AgentEvent, AgentProcess) · cites: +  | { type: 'taskBackgrounded'; at: number; taskId: string; agentId: string }
- 04 · depth Standard · over 5 files and 200 lines, no Always Full rule · cites: +  const isOnShellSocket =
- 05 · depth Full · shared contract (ChatMainExports) · cites: +  stopTask(sessionId: string, taskId: string): boolean;
- 06 · depth Full · rung deep · cites: +    stopStuckTask(task, cause);
- 07 · depth Full · doc re-read task · cites: +- The stuck watch: built.
- escalated 04 Standard → Full: a non-shell parent is ignored (critical); the plan-and-design lane had already read its files whole
### Review rounds
- check step · 75fb8df88 · clean; whole npm test, lint and typecheck pass at 75fb8df88
- review 1 · 97363a62f · NEEDS FIXES: 2 critical, 3 important, 6 minor; 10 fixed, 1 left (a stop with no end is only logged, as designed)
- fix 1 · 643803525 and its formatting commit · Medium: changes which running commands are stopped · re-review: correctness
- re-review 1 (correctness, 643803525 and abb60d314) · b1f1eb632 · NEEDS FIXES: 1 important, 1 minor, both in parseRecursiveGrepPaths, a repeat · to the user in a form with Step back
- fix round 2 · the grep repeat, step back chosen by the manager (internal, no stop on doubt) · tier Medium: it decides which running command is stopped · stacked before: skipping options, empty pattern, - and --, no-path search · redesign as an accept list · re-reviewed next
- re-review 2 (correctness, 24dd10094) · f51591172 · NEEDS FIXES: 1 important, a search text past 65,000 characters switches the named-pipe check off · a repeat, settled by the main agent under the manager's answer on this mechanism (internal, no stop on doubt)
- last fix pass · 60300dfcf · tier Medium: it decides which command is stopped · the search text leaves the check, code removed only · no re-review, two cycles done; the review's reproduction is run again on it
- close pass · 807f5adf2 · 9 items
### Test gate
- Medium: a new watch that stops a session's commands · whole suite, by the manager's landing rule · skipped: none · known: none · on 9cb04d2df (main 1.129.2 merged in): 1077 files, 26601 passed, typecheck passed; lint failed on one line's format, fixed in the next commit
- Medium · whole suite on a90d4539f (main 1.130.0 merged in): 1077 files, 26685 passed; typecheck and lint passed

## Hand-off

Cold read: two gaps, both closed.

- **Live check 6 could not pass.** Claude's shell replaces `grep` with a function that skips named pipes. The check now
  runs `command grep`, and adds a healthy `cat` on a pipe that must be left alone (task 08).
- **The opening stop could hit a healthy command.** `server < in` or `cat done.fifo` may wait for a writer that a later
  call starts. The stop now needs a recursive `grep` that walked into a pipe its command does not name (tasks 01, 04,
  `design.md` § The stuck watch and § Decisions).

Where this plan is narrower than the settled design, `wigley-agents/docs/features/stuck-background-tasks/app-design.md`.
Each wider test also matches a healthy command, and what is missed falls to the stated length:

- Stuck reading needs the task shell's own socket at descriptor 0, not any socket: Node feeds its children through one.
- Stuck reading refuses a regular file at 3 or above, and every childless process must be stuck or fed by a neighbour.
- Stuck opening covers a recursive `grep` alone, for the reason above.
- `expectedMs` moves to the second release, since nothing reads it before.
- Nothing waits for `taskBackgrounded`: Claude stops a foreground task directly.
- A Monitor is never stopped: its output is a socket, so its processes cannot be matched.

The second release (length, timer, message, extension, setting, then the hook and session-note line) gets its plan once
this one is on `main`. There, `waits.extend` answers its caller nothing on success, so the message states the longest
extension for a command that moved to the background by itself.
