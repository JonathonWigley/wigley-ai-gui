# 04 — Final verification

Status: done
Type: Task
Wave: 3
Plan: [plan.md](plan.md)

Checks:
- **Expected path.** Hold a lock in a temp domains root through `store_git.writer_lock`. Run the worktree's `decision lock-holder` with `DECISION_DOMAINS_ROOT` set to that root: it prints the record. Kill the holder and run it again: it prints nothing.
- **Low-confidence path**: the app finds and runs the real program. Read `.agents/skills/drive/SKILL.md` first. Start a drive run of the app worktree with `DECISION_DOMAINS_ROOT` set to the temp root and the `ai` worktree's `decision` first on `PATH`. While the lock is held, the drive action `board.locks` returns the holder. After its release, the action returns an empty list. The user's own lock file is never written.

Landing order: the `ai` branch lands first, then the app branch, because the app runs the new command. The app is not
installed.

Dropped: the wording of each line, the holder match and the failed read. The tests in 02 pin each one.

## Proof

Commit none · proof: real held lock in a temp root: lock-holder prints the record, nothing after the holder is killed; drive run: board.locks returns the holder while held, [] after release. Dropped: line wording, holder match, failed read (pinned by tests) · concerns: none
