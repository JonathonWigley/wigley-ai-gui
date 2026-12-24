# Background waits — settled design

**Contents**

- **Intent** — what a session never does again, and the three cases.
- **Status** — which parts are built.
- **Vocabulary** — task, task tree, quiet, candidate, certainly stuck, stated length.
- **Records** — the harness-neutral events and calls, and the process inspector.
- **Finding a task's processes** — the match, and what happens with none.
- **The stuck watch** — sampling, the quiet rule, the two proofs, the stop and its message.
- **The stated length** — the timer, the message, the one extension and the hook.
- **Decisions** — what the user settled, and what the build narrowed with its reason.
- **Rejected** — tests that would stop a healthy command.

## Intent

A session never sits on a command that has gone wrong. This holds for every session the app runs and for its subagents'
commands, on any harness. No model polls: timers and process reads are app code, and a model runs only when a message
goes out. A stop never hits a healthy command, so every doubt ends in no stop.

| Case | How it is known | What happens |
|---|---|---|
| Certainly stuck | about a minute with no progress, and blocked on an input nothing feeds | the app stops it and tells the session why |
| Past its length | it ran longer than its agent stated | one message; the agent stops it or extends it once |
| Backstop | a worker waited 30 minutes | `managers.stallMinutes` and its `worker-stalled` event |

## Status

- The stuck watch: built.
- The stated length: planned, not built yet. It is the second release; its plan is written once the stuck watch is on
  `main`.

## Vocabulary

- **Task** — one command the harness reports with `taskStarted`. A foreground command becomes a task only once it has
  run a few seconds (2 to 5 s on Claude).
- **Task tree** — the shell the harness started for the task, and every process below it.
- **Quiet** — an interval with the same set of processes, no CPU time used by any, and no write to the output file.
- **Candidate** — a task quiet for 45 s, three intervals in a row.
- **Certainly stuck** — a candidate that passes the proofs below.
- **Stated length** — `~30s` or `~4m` at the end of a command's description.

## Records

- `taskStarted` carries `background: boolean`. `taskBackgrounded { at, taskId, agentId }` says a foreground task moved
  to the background.
- `AgentProcess.stopTask(taskId)` asks the harness to stop one task. The task's end arrives as `taskFinished`.
- `AgentProcess.findTask(taskId, processes)` answers `{ rootPid, outputPath }`, or null when no process matches.
- `ProcessInspector` (`src/contracts/process-inspector.ts`) answers what one process waits on: its open files, the
  system call its main thread sits in, and the named pipe a recursive `grep` walked into. `services.processInspector` is
  null on an OS with no adapter, in the self-test and in a drive run with fake system stats, and there the watch
  never starts.

## Finding a task's processes

Claude's events carry no pid. Claude Code sends a command's output to `…/tasks/<taskId>.output`, so the task's shell is
the topmost descendant of the session's process whose descriptor 1 is that file.

A Monitor's descriptor 1 is a socket, so a Monitor never matches. The watch looks a task up on three passes at most, and
a task with no match is never tested or stopped.

## The stuck watch

While a session holds a running task, foreground or background, that is matched or has a lookup left, the `waits`
plugin reads the process list every 15 s (`SystemStats.processes()`). An output file whose time cannot be read gives no
reading, so the quiet spell starts over. The watch tests a candidate once per quiet spell. The test puts each process of
the tree that has no child in one class:

| Class | Proof |
|---|---|
| Stuck reading | main thread in `read`; descriptor 0 is the same socket as the task shell's descriptor 0; nothing open at 3 or above but folders and `/dev/null` |
| Stuck opening | main thread in `open`; the program is a recursive `grep`; a named pipe is found under a folder it searches, and its command line names no pipe itself |
| Waiting on a neighbour | main thread in `read`; descriptor 0 is a pipe; nothing open at 3 or above but folders and `/dev/null` |
| Other | everything else, a probe that failed included |

The main thread's call counts only when the process has one thread. A process with more threads is `other`, and so is a
childless shell other than `zsh`. A recursive `grep` is read only when every word of its command line is understood:
known flags that take no value, plain printable words, and searched paths that exist. With no path it searches the
working folder. Any other command line makes it `other`.

The task is certainly stuck when at least one process is stuck, none is `other`, and every process with children is a
shell (`sh`, `bash`, `zsh`, `dash`, `ksh`). The app then reads the processes once more, and stops the task only if it is still
running and still quiet.

The watch drops a session's tasks when its process starts or ends, when the session closes or is cleared, at the
`sessionEnded` of the host session they run under, and when the app quits. A stop still waiting for its task's end then
sends nothing.

The message goes out once the task's `taskFinished` arrives with outcome `failed`. A stop with no such end within 10 s
is logged and sends nothing. The message goes through the mailbox as app text (kind `background-command`): into the
running turn, else it starts one. The harness itself starts no turn for a stopped task, so the session wakes once.

> I stopped background command "List the folder" (task b1x2): it was stuck. `eza` was waiting to read standard input,
> and nothing feeds it. Give that program a file or path to read, or add `</dev/null` to it, and run the command again.

- The opening case's reason: `` `grep` was opening the named pipe `<path>`, and nothing writes to it. Leave that folder
  or file out. ``
- A foreground command reads "I stopped command …" and adds "Its exit code 137 is this stop."
- A subagent's command adds: Subagent "<name>" started it and was told only that it was stopped, so pass the reason on
  if it still works.

Claude Code's own notice of the stop reaches the session at the same time and says "When told to continue, leave this
one off". In a live run (one task, Haiku 5.5) the session followed the app's message: it fixed the command and finished
the task.

## The stated length

Planned, not built yet. The grammar, texts and numbers:

- **Length**: `/~(\d+)(s|m)$/` on the trimmed description, from `~1s` to `~30m`. The adapter puts it on `taskStarted` as
  `expectedMs`, null when none is stated.
- **Timer**: one per background task, at the length plus 10%, at least 5 s and at most 60 s more. A background task with
  no length gets the setting `waits.selfMovedMinutes` (default 2, held between 1 and 20), counted from
  `taskBackgrounded`, or from its start when it started in the background. The task's end, the session's end and
  `/clear` cancel it. What was sent and extended is kept across an app restart; a deadline that passed meanwhile sends
  once.
- **Message**: how long it ran against the estimate, the last output line and its age, then: read the output, stop it,
  or extend it once with `waits.extend`. Tasks due within 2 s share one message. A subagent's task goes to the main
  agent and names the subagent. A task with no matched process leaves the output sentence out.
- **`waits.extend`** `{ "task", "length" }`: the same grammar without `~`, counted from the call, no Allow. Refused with
  its reason for a second extension, a finished task and another session's task. A command answers its caller nothing on
  success, so the message for a self-moved command states the longest extension the harness leaves, and a longer one is
  cut to it.
- **Last message**: when the extension runs out, once. Then the app says no more about that task.
- **Hook**: `agent-plugin/scripts/wait-length/hook.py` refuses a background Bash call or a Monitor call with no valid
  length. It ships with the timer or after it: alone it would refuse commands for nothing.

## Decisions

The user settled, 2026-12-23:

- The app stops a certainly stuck command and tells the session why.
- Agents state an honest length of at most 30 minutes, and a hook refuses a background command without one. Short
  estimates matter most.
- The timer, the message and the extension are app code, so they hold on any harness.

The build narrowed the stop, since each wider test also matches a healthy command:

- **The same socket, not any socket.** Node feeds a child through a socket too, so a worker idle between requests looks
  like an unfed `cat`. Only the socket the task's own shell holds is the one the harness never feeds.
- **A recursive `grep` that walked into a pipe.** A thread also sits in `open` while a cloud or network file loads, so
  the stop needs a pipe that was found. A command that names a pipe (`server < in`, `cat done.fifo`), or a program that
  opens its own, may wait for a writer that comes later, so only a search that met a pipe by accident is stopped.
- **No regular file at 3 or above.** A `read` of a cloud or network file blocks the same way.
- **No `other` process in the tree.** A sleeping sibling may be about to feed the pipe.
- **Only a shell may have children.** Another parent may be working, or may end its child itself, as `timeout` does.
- **A childless shell must be `zsh`.** `bash` 3.2 runs `read -t` in a plain `read`, so a timed wait looks endless.
  `zsh` runs a timed read in `select`.
- **One thread.** Another thread may be working while the main one waits.
- **Only a fully understood `grep`.** An unread option may skip the pipe or name it, an argument holding a space
  cannot be told from two, and `..` after a linked folder leads somewhere else than it reads. Any doubt ends in no
  stop.

What the narrower test misses falls to the stated length and the backstop.

Two known limits:

- A time limit set before `exec`, as in `perl -e 'alarm 90; exec @ARGV' cat`, cannot be seen from outside, so such a
  command waiting on the unfed socket can be stopped before its limit.
- `ps` joins arguments with spaces, so a search text holding a space whose later words all name existing paths is read
  as searching those paths too.

## Rejected

- Quiet alone: a server and a `sleep` are quiet.
- The kernel wait channel (`ps -o wchan`): macOS prints `-` for every process.
- Holding a foreground stop until the command moves to the background: Claude stops a foreground task too.
