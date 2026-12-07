# 02 — Git reads for worker facts

Status: not started
Type: Task
Rung: hard · adds Git contract members that 04 consumes, and the content-id read must not touch the clone's index
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/contracts/git.ts` · modify `src/main/git/process-git.ts` · test `src/main/git/process-git.test.ts` (create it if absent; follow the existing process-git tests' setup if any, else a real temp clone via `git init` in the test's temp folder)
Produces:  on `Git` in `src/contracts/git.ts`: `worktreeContentId`, `mergeBase`, `defaultRemoteBranch`, `changes`, `addedLines`, `commitsBetween`, and the types `GitChange`, `GitAddedLine`, `GitPushedCommit`, exactly as plan.md § File Structure writes them
Decisions:
- Every other implementer of `Git` (test fakes found by `grep -rn ": Git\b\|Git = {" src`) gains the members, rejecting or returning empty as each fake's style does, so the typecheck passes.
- `worktreeContentId(root)`: copy the clone's real index file (`git rev-parse --git-path index`) to a temp file, run `git add -A` and `git write-tree` with `GIT_INDEX_FILE` set to the copy, delete the copy, return the tree id. Seeding from the real index keeps `add -A` to the changed files (its stat cache), which matters on large Unity clones; a clone with no index yet starts from an empty temp index. The clone's own index and working tree are never written. Ignored files stay out (`add -A` honours `.gitignore`).
- `mergeBase(root, a, b)`: `git merge-base a b`; null on exit 1 (no common base) or an unknown ref.
- `defaultRemoteBranch(root)`: `git symbolic-ref --short refs/remotes/origin/HEAD` (e.g. `origin/main`); else `origin/main` when `resolveCommit` finds it; else null. Never rejects for a clone with no origin.
- `changes(root, from, to)`: `git diff --name-status --find-renames -z from to` (trees or commits); statuses A/M/D/R map to `added`/`modified`/`deleted`/`renamed`, `from` the old path of a rename, null otherwise; a type change counts as `modified`.
- `addedLines(root, from, to, paths)`: `git diff -U0 --no-color from to -- <paths>`, each `+` line (not `+++`) with its new-side line number from the hunk header; `[]` for empty `paths`, running nothing.
- `commitsBetween(root, from, to)`: `git log --format=%H%x00%s from..to`, newest first; `pushed` is true when `git branch -r --contains <sha>` prints any branch. Read the remote branches once (`git for-each-ref refs/remotes`) and test containment per commit with `isAncestor`, rather than one `branch -r --contains` per commit, when that is fewer git runs for a list over 3.
- `diffStat` already takes any two tree-ish; 04 calls it with `base` and the content id. Confirm with a test row (below) and fix its doc comment to say "commits or trees".
GIVEN a clone with a staged file, an unstaged edit and an untracked file WHEN `worktreeContentId` runs THEN the returned tree holds all three, and `git status --porcelain` and the index file's bytes are unchanged after
GIVEN a deleted `a.test.ts` and an added `it.skip(` line in `b.test.ts` WHEN `changes` and `addedLines` run from HEAD to the content id THEN `a.test.ts` is `deleted` and the skip line is reported with its line number
Tests:     `process-git.test.ts` — one test per new member against a temp clone, plus a `diffStat(root, commit, contentId)` row; the GIVENs above as assertions on exact paths, statuses and line numbers; `commitsBetween` with one commit pushed to a bare temp remote and one not.
Done when: `npm run typecheck` passes; the tests above pass.
Commit:    one commit for the group

## Proof

