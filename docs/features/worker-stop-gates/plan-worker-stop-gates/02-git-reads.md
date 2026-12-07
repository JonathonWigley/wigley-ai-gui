# 02 — Git reads for worker facts

Status: done
Type: Task
Rung: hard · adds Git contract members that 04 consumes, and the content-id read must not touch the clone's index
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/contracts/git.ts` · modify `src/main/git/process-git.ts` · test `src/main/git/process-git.test.ts` (create it if absent; follow the existing process-git tests' setup if any, else a real temp clone via `git init` in the test's temp folder)
Produces:  on `Git` in `src/contracts/git.ts`: `worktreeContentId`, `mergeBase`, `defaultRemoteBranch`, `changes`, `addedLines`, `commitsBetween`, and the types `GitChange`, `GitAddedLine`, `GitPushedCommit`, exactly as plan.md § File Structure writes them
Decisions:
- Every other implementer of `Git` (test fakes found by `grep -rn ": Git\b\|Git = {" src`) gains the members, rejecting or returning empty as each fake's style does, so the typecheck passes.
- `worktreeContentId(root)`: copy the clone's real index file (`git rev-parse --git-path index`, resolved against `root` as `lastFetch` resolves its git path; a linked worktree's index is under `.git/worktrees/<name>/`) to a temp file at `git rev-parse --git-path wigley-content-id-<pid>-<n>` (same folder rules, so it stays on the clone's own volume and needs no app temp service), run `git add -A` and `git write-tree` with `GIT_INDEX_FILE` set to the copy, return the tree id. The copy is removed in a `finally`, also when `add` or `write-tree` fails. Seeding from the real index keeps `add -A` to the changed files (its stat cache), which matters on large Unity clones; a clone with no index yet starts from an empty temp index. The clone's own index and working tree are never written. Ignored files stay out (`add -A` honours `.gitignore`).
- `mergeBase(root, a, b)`: `git merge-base a b`; null on exit 1 (no common base) or on exit 128 whose stderr holds `Not a valid object name` (an unknown ref, an unborn HEAD); any other failure rejects. Add `mergeBase` and `defaultRemoteBranch` to the contract's header comment listing the members that return null rather than reject.
- `defaultRemoteBranch(root)`: `git symbolic-ref --short refs/remotes/origin/HEAD` (e.g. `origin/main`); else `origin/main` when `resolveCommit` finds it; else null. Never rejects for a clone with no origin.
- `changes(root, from, to)`: `git diff --name-status --find-renames -z from to` (trees or commits); statuses A/M/D/R map to `added`/`modified`/`deleted`/`renamed`, `from` the old path of a rename, null otherwise; a type change counts as `modified`.
- `addedLines(root, from, to, paths)`: `git -c core.quotepath=off diff -U0 --no-color --no-renames --literal-pathspecs from to -- <paths>`, one run. The file comes from each `diff --git` block's `+++ b/<path>` header; within a hunk, the `@@ -a,b +c,d @@` counts say how many lines follow, and each line of them starting `+` is an added line with its new-side number (so an added line whose text starts `++ ` is read, never taken for a header). `[]` for empty `paths`, running nothing.
- `commitsBetween(root, from, to)`: `git log --format=%H%x00%s from..to`, newest first; one more run, `git rev-list from..to --not --remotes`, gives the unpushed set, and `pushed` is `!unpushed.has(sha)`. Two git runs whatever the list's length.
- `diffStat` already takes any two tree-ish; 04 calls it with `base` and the content id. Confirm with a test row (below) and fix its doc comment to say "commits or trees".
GIVEN a clone with a staged file, an unstaged edit and an untracked file WHEN `worktreeContentId` runs THEN the returned tree holds all three, and `git status --porcelain` and the index file's bytes are unchanged after
GIVEN a deleted `a.test.ts` and an added `it.skip(` line in `b.test.ts` WHEN `changes` and `addedLines` run from HEAD to the content id THEN `a.test.ts` is `deleted` and the skip line is reported with its line number
Tests:     `process-git.test.ts` — one test per new member against a temp clone, plus a `diffStat(root, commit, contentId)` row; the GIVENs above as assertions on exact paths, statuses and line numbers; `changes` with a rename row (`renamed`, `from` the old path) and a type-change row (`modified`); `addedLines` with an added line `++ x`; `defaultRemoteBranch` with `origin/HEAD` set, with only `origin/main`, and with no origin (null); `mergeBase` with an unknown ref (null); `commitsBetween` with one commit pushed to a bare temp remote and one not; `worktreeContentId` leaves no `wigley-content-id-*` file behind after a forced `write-tree` failure.
Done when: `npm run typecheck` passes; the tests above pass.
Commit:    one commit for the group

## Proof

Commit dd157c0ca · proof: diff read: six Git members and three types present; wave typecheck passed · concerns: scripts/check-layers.mts changed (outside list) so process-git.test.ts may import src/main/files; added-lines test file name q "t".ts cannot exist on Windows; AGENTS.md git/ entry lacks the new members (task 08)
