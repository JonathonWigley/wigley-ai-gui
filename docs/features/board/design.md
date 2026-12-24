# Board

**Contents**

- **What it is** — the live state of every session, kept by the app, and advisory claims.
- **Why** — the research that keeps a board and claims.
- **The board** — what each row shows, its order, and where it comes from.
- **Locks** — who holds the ledger writer lock, and where the board shows it.
- **Claims** — advisory holds with a time limit.
- **Touches** — which session wrote each uncommitted file.
- **The edit warning** — the hook before an edit or a commit.
- **The agent's tools** — `read_board`, `claim` and `release_claim`.
- **Store and settings**
- **Rejected**

## What it is

The `board` plugin keeps a live **board** of every session: its state, folder, branch, pool clone, uncommitted and
unpushed files with the session that wrote each, its claims, and its manager. It also shows who holds the ledger writer lock. Agents read it with a tool before
asking a peer anything it already shows. Sessions **claim** paths, branches and named resources for a time, and an
agent about to edit or commit a file another session claims or has changed is warned. The board is the state ledger;
messages between sessions are the `mailbox` plugin's (`docs/features/mailbox/design.md`). The user sees sessions in
the side bar, which the board does not replace.

## Why

State in a ledger kept by the app, not in messages, is where the field converges (R15 § Where the field is
converging: Claude Code's task list, Hermes Kanban, Gas Town hooks), and the research keeps the board and advisory,
time-limited claims warned by a hook (R15 § Recommendation, Keep; R15.19: MCP Agent Mail's advisory file
reservations). A board kept by the app cannot go stale through a forgotten post. The ledger can lag, so an agent
checks what it relies on (R6.6).

## The board

One row per live session, in attention order: sessions that need the user first (the side bar's own needs-you
rule), then waiting, working, idle, connected, done and gone, each state's sessions by project, then title. A wait on a peer shows in the mailbox
(an unanswered question), not on the board, which does not read the mailbox (R15.5: Claude Code's agent view sorts by what needs the user). Each row:

- title, project, state (`needs you`, `waiting`, `working`, `idle`, `done`, `connected`, `gone`), and the workflow step
- folder, branch, pool clone and its holder
- uncommitted files, each with the session that wrote it; unpushed paths

The branch, files and pool clone are those of the session's clone: the pool clone its unity-pool lease names, else the
clone holding its folder.
- live claims
- its manager, when it has one

Inputs are read, never written: chat's session state, sessions' activity, workflow flows, the unity pool snapshot,
`managers.everyRow`, git through the app's git service and the ledger writer lock through `decision lock-holder` (Locks).
A `refresh` (`read_board` and the drive reads) reads git fresh. Otherwise a clone is read only while it holds an
uncommitted write of a session: after a write there, and after a session in it, or one that wrote there, is opened,
starts or ends a turn, finishes a background task or finishes a tool call that may change git (not a read-only tool or
one of the app's own), and before an edit warning names a file in it. So the board's last reads may lack, or hold old,
git facts of a clone nobody wrote in. At most one read starts per two seconds per root. At most 200 paths are listed per
row, with a count of the rest.

## Locks

The ledger tools (`decision`, `intake`, `research`) share one **writer lock**, and a worker that waits on it must name
its holder. While a live process holds the lock, `read_board` shows it in two places:

- a line at the top of the board, on a board narrowed to one project and on a board with no session too:
  ``Ledger writer lock: held by "<title>" for <time>, running `<command>` ``
- a line on the holder's own row: ``holds the ledger writer lock for <time>, running `<command>` ``

The holder is the live session the record's app row names, else the live session whose agent session id is the record's
owner. A record that names an app row with no live session reads `an ended session`; any other reads `a session outside
the app`. Both carry the agent session id when the record holds one, and neither has a row line. A free lock and a
record whose process is gone show nothing, and a long hold carries no flag.

The board reads the lock by running `decision lock-holder`, which prints the holder's record as one JSON object, or
nothing. The ledger tools own the record and the rule that a gone process holds nothing, so the app never reads the lock
file. Each `refresh` runs it beside the git reads, and calls that overlap share one run. No program shows no lock; a
failed run, a run past 5 seconds or an unreadable record shows none and is logged. `locks()` in the board's exports
lists every lock held as of the last read, as `BoardLock`; the ledger writer lock is the only one.

## Claims

A session claims a path glob, a branch or a named resource for a number of minutes (the `board.claimMinutes`
setting, 30 by default) with a reason. A claim is advisory: it warns, it never blocks. Paths are stored relative to
the top folder of the clone holding them, and a claim holds in every clone of its project, so a claim made in clone 1
of a pool covers the same file in clone 2. A folder name claims everything under it, as `folder/**`. The project of a
clone is the project of a live session in it, else of a live session in a clone of the same origin repo. A claim
ends when its time runs out, when its session releases it, or when its session ends. An
expired claim is gone from every read at once, not at the next rebuild. Unity clone holds stay the unity pool's and
show on the board read-only.

## Touches

The board attributes each uncommitted file to the session whose agent wrote it: from chat's file-written agent events
for app-run sessions, and from the edit hook for terminal sessions. Each touch is kept in the clone holding the file,
whichever clone, worktree or submodule that is, not the clone the session started in, and that clone's git is read
after the write and again as The board says, until a read drops its last touch. A touch whose file git no longer
reports as changed is dropped.

## The edit warning

Before an Edit, Write, MultiEdit or NotebookEdit, and before a Bash `git commit` (following `cd`, `-C`, `git add -A`/`-u`
and pathspecs), the `auri` plugin's PreToolUse hook (`agent-plugin/scripts/board/hook.py pre`) asks the app's
`board.pre` hook handler whether the paths touch another session's claim or uncommitted files, and adds up to five
warning lines to the agent's context. A commit in a folder the command line does not tell, such as after `cd -` or
`cd "$(…)"`, is not checked. Each path is checked in the clone holding it, symlinks resolved: that clone's uncommitted
files, and the claims of that clone's project. Before a warning names another session's uncommitted file, that clone's
git is read again, unless its last read started within two seconds or one is still running, which the hook waits for. So
a file committed by hand before that read is not named. The hook waits one second at most and then warns from the last
read. A commit's glob pathspec is matched by the claim glob rules against
both. It never blocks. After an edit, `board.post` records the touch for a terminal
session. When a claim overlaps another session's live claim, or a warning names another session's claim or
uncommitted files, and the two sessions are workers of one manager, the board sends that manager a `claim-conflict`
event through the mailbox's `send`, from `app:board`, with `{ rowIds, target }` as its data. The board sends it, not
the mailbox, because the board knows when a claim or touch ends: it sends once per pair of workers and claim or file until
the claim or touch behind it ends (`docs/features/mailbox/design.md` § Copies to the manager). The board depends on
the mailbox only for this send; the mailbox never reads the board. The hook reaches Claude Code sessions only; an ACP session gets no hooks (`docs/features/acp-adapter/design.md`).

## The agent's tools

On the `auri` MCP server; a subagent calls them as itself.

- **`read_board`** — the ledger writer lock's holder, then the board, every project's rows, in attention order; `project`
  narrows the rows to one.
- **`claim`** — `target` (a path glob relative to the session's folder or absolute in any clone of its project,
  `branch:<name>` or `resource:<name>`), `reason`, optional `minutes`. A path in a clone of another project is
  refused. Returns the claim and any overlapping claims of others.
- **`release_claim`** — a target, or every claim of this session.

## Store and settings

- `claims.json` in the plugin's data folder. Touches and git state live in memory and are rebuilt from events and
  git at start.
- Settings: `board.claimMinutes` (30).
- A demo stage keeps its claims in memory.

## Rejected

- **Blocking claims.** A hard lock strands work when its holder stops; advisory claims with a time limit are the
  shape the field uses (R15.19).
- **Reading the lock file in the app.** The record's format and the gone-process rule would live in two repos.
- **Agents posting their own status.** A post goes stale the moment it is forgotten; the app reads state itself.
