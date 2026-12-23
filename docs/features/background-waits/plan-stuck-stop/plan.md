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
  `stuck-commands`, built on `f0a33e45e` (1.129.0), which is `origin/main`'s tip:
  `git -C <worktree> merge-base --is-ancestor f0a33e45e HEAD`.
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
- [ ] [Process inspector](01-process-inspector.md)
- [ ] [Mailbox kind](02-mailbox-kind.md)

### Wave 2
- [ ] [Adapter tasks](03-adapter-tasks.md) — after 01
- [ ] [Stuck test](04-stuck-test.md) — after 01

### Wave 3
- [ ] [Chat exports](05-chat-exports.md) — after 03

### Wave 4
- [ ] [Waits plugin](06-waits-plugin.md) — after 02, 04, 05

### Wave 5
- [ ] [Doc re-read](07-doc-re-read.md) — after 01, 02, 03, 04, 05, 06
- [ ] [Final verification](08-final-verification.md) — after 07

## Run log

Review base: <sha, written by wigley:make at preflight>

### Groups
### Contract changes
### Rulings
### Fixes in place
### Review depth
### Review rounds
### Test gate
