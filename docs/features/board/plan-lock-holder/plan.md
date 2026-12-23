# Lock holder on the board — plan

Feature: board · Implements: none · Ticket: none (card auri-engine/I147)
Target: main · Written: 2026-12-23

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

`read_board` shows which session holds the ledger writer lock, for how long, and the command it runs. A worker that
waits on the lock can then name its holder.

## Architecture

The `ai` repo gains `store_git.live_lock_holder` and the command `decision lock-holder`, which prints the live holder's
record as JSON. The app's `board` plugin runs that command at each `refresh`, maps the record to a live session, and
shows it in the text of `read_board` and in the export `locks()`.

## Preconditions

- The app branch `lock-holder-board` starts at `b8b11a23e`: `git merge-base lock-holder-board origin/main`.
- The `ai` branch `lock-holder-command` starts at `d83ce720e`: `git merge-base lock-holder-command main`.
- No app code reads the lock: `git grep -n -F -e "lock-holder" -e ".decisions.lock" origin/main -- src` prints nothing.
- The app resolves `decision` as a program: `git grep -n "decision: \[" origin/main -- src/shared/platform.ts` prints two lines.
- One `decision` start takes about 0.09 s of its own work, so the board holds no cache.

## Docs written ahead

One commit per branch, titled `Docs ahead: …`:

- App: `docs/features/board/design.md`, `README.md`, `AGENTS.md`, `agent-plugin/rules/manager.md`,
  `agent-plugin/skills/mailbox/SKILL.md`
- `ai`: `wigley-agents/tools/store-git/README.md`, `wigley-agents/tools/decision/README.md`

Both commits stay on their branches until the code lands with them, so they carry no planned marks.

## Mandatory Reads

- App worktree `AGENTS.md`: § Intent; § Architecture, its `board/` entry and "An ambient service"; § README, changelog
  and boundary; § Running and testing
- App worktree `docs/features/board/design.md` § Locks: the behaviour to build
- `ai` worktree `wigley-agents/tools/store-git/README.md` § Interface and § Lock

Worktrees: `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-lock-holder-board` and
`/Users/jonathonwigley/Documents/.worktrees/ai-lock-holder-command`.

## Design Overview

```
read_board → feed.refresh → git reads
                          → claims read
                          → lock read → decision lock-holder → store_git.live_lock_holder → .decisions.lock
           → boardText(rows, locks) → top line + line on the holder's row
```

Decisions:

- What the board shows (decided by Managers, the design's owner, message 6108): the holder's title, or a session outside
  the app with its session id; the time held; the command. Nothing for a free lock or a dead holder. A top line and a
  line on the holder's row. The top line stays on a board narrowed to one project. A general `locks()` list. No flag for
  a long hold.
- The app reuses store-git's reader (decided by Managers, relayed in message 11189). The app never reads the lock file.
- `decision` carries the command because the app already resolves and runs it.
- `lock-holder` runs before the charter tree loads, so a charter fault cannot hide the holder.
- A record that names an app row with no live session reads `an ended session`, the board's word for a file's writer.

Out of scope: the pusher lock and the factory ledger locks; a flag for a long hold; any view in the app.

## File Structure

`ai` repo, modified: `store_git.py`, the `decision` script, and each tool's test file.

App repo, modified in `src/plugins/board/`: the contract, the manifest's comment, the feed, the tools, the start, and
their tests. `CHANGELOG.md` gains one entry. New: `main/lock-reads.ts` and its test. It runs the program and parses the
record, so the feed holds no process handling.

Boundary: no app file names `~/wigley-agents`.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 02 → 03

### Wave 1
- [x] [decision lock-holder](01-decision-lock-holder.md)

### Wave 2
- [x] [The lock on the board](02-lock-on-the-board.md) — after 01

### Wave 3
- [x] [Doc re-read](03-doc-re-read.md) — after 01, 02
- [x] [Final verification](04-final-verification.md)

## Run log

Review base: caa4667756c9952f434c81a6dab6975e5a7f77a1

### Groups
- 01 · standard · 3f08ea247 (ai) · diff read; both files parse; the _live_holder grep prints nothing; suites wait for the test gate · concerns: the held-lock test relies on the holder command being exactly "-c ."
- 02 · hard → hard: compile, a test double in conflicts.test.ts lacked locks · 2d49b750c (app) · diff read; typecheck and lint pass; 211 board tests pass · concerns: read_board waits up to 5 s on a hung decision; a command holding a backtick prints unescaped
- 03 · standard · 083dae51d (app), 36cf6c50f (ai) · diff read; every added line checked against the code · concerns: none
- 04 · main agent · none · real held lock in a temp root: lock-holder prints the record, nothing after the holder is killed; drive run: board.locks returns the holder while held, [] after release. Dropped: line wording, holder match, failed read (pinned by tests) · concerns: none
### Contract changes
- BoardLock: the interface with a comment above it → the same fields with no comment · why: writing-code allows no comments · consumers: none · group 02
### Rulings
- The ai repo's review base is 6e0563e24d0b1cb35c0090b69a84c1041277f9e3, the branch rebased onto origin/main before the first group; the app's is caa4667756c9952f434c81a6dab6975e5a7f77a1 — two repos, one Run log base line — nothing · main agent
- main() sets tree to None for lock-holder and still dispatches through args.run — the plan only said it runs before loaded_tree — a few lines to restructure; a malformed DECISION_NOW still exits 2 · group 01 · group 01
- The time formatter is private in board-tools.ts — src/shared has none in this format and one caller needs it — a move when a second caller appears · group 02 · group 02
- A whole hour prints 1 h 0 min — follows 2 h 5 min — one line and one test row · group 02 · group 02
- An ended row whose owner matches a tracked session names that session — the match order as written — one feed test row · group 02 · group 02
- start.ts owns the lock reads and stops them after feed.stop(); the feed gets lockRecord() — keeps the feed free of process handling — none known · group 02 · group 02
- The domains README line on bad charters is in scope — the new command made it untrue — nothing · main agent · group 03
### Fixes in place
### Review depth
- 01 · depth Full · shared contract: a JSON output other programs read · cites: +        print(json.dumps(holder, ensure_ascii=False))
- 02 · depth Full · an attempt failed (compile) and a shared contract · cites: +  locks(): readonly BoardLock[];
- 03 · depth Full · design signal: docs written ahead · cites: +`managers.state`, git through the app's git service and the ledger writer lock through `decision lock-holder` (Locks).
### Review rounds
- check step · app and ai · clean, nothing fixed
- implementation review · app 1c99d86d2, ai 36cf6c50f · NEEDS FIXES: 2 minor, both determined and behaviour-preserving
- fix range 1c99d86d2..ee76a36ac · tier None (one constant shared, one untrue comment removed) · typecheck and check step clean · no re-review
- close pass · 0ee838a0d · 1
### Test gate
- Medium — a contract and a tool agents read, in local tools · whole app suite (the worker stop gate asks for it), store-git and decision suites (the changed tools) · skipped: none · known: none · app 26,071 passed with typecheck and lint, store-git 42 passed, decision 96 passed

## Hand-off

- Cold read: one reader, four tasks, no gaps, so no fixes. The wave check exits 0.
- The app's `origin/main` holds no commit past the branch base. The `ai` repo's `origin/main` changed neither
  `store-git` nor `decision` since its branch base.
- No question is open for the user. Managers decided what the board shows (message 6108) and how the app reads the
  lock (message 11189).
- The change reaches two repos. The `ai` branch lands first, since the app runs the new `decision lock-holder`.
- No code is written and no test has run.
