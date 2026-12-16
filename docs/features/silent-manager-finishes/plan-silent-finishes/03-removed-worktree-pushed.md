# 03 — Removed worktree pushed state

Status: not started
Type: Task
Rung: deep · crosses the session's async check-run recordings and git state that a worker removes mid-turn; a wrong guess closes cards on unpushed commits
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/checks/main/check-runs.ts` · modify `src/plugins/checks/main/session-facts.ts` · modify `src/plugins/checks/main/start.ts` · test `src/plugins/checks/main/check-runs.test.ts` · test `src/plugins/checks/main/session-facts.test.ts`
Trees:     wigley-ai-gui@silent-finishes
Consumes:  `Git.worktrees(root)`, `Git.resolveCommit`, `Git.isAncestor`, `Git.commitsBetween`, `Git.mergeBase`, `Git.defaultRemoteBranch` (`src/contracts/git.ts`, present) · `Files.stat(path)` (`src/contracts/files.ts`, present)
Produces:  in `src/plugins/checks/main/check-runs.ts`, `SessionRoot` gains three fields:
           `mainClone: string | null` — the main tree of the clone when `root` is a linked worktree; null for a main tree or a failed read
           `lastHead: string | null` — the HEAD sha the last good live read found
           `lastBranch: string | null` — the branch checked out at the last good live read; null on a detached HEAD
           in `src/plugins/checks/main/session-facts.ts`, `SessionFactsDeps` gains `files: Pick<Files, 'stat'>`

## Context

`resultHeard` in `src/plugins/managers/main/start.ts` closes a worker's cards only when `isAllPushed(facts)` is true.
`isAllPushed` needs at least one root, every root `unknown === null`, and every commit `pushed`. Today `readRoot` in
`session-facts.ts` catches any throw and returns `unknownRoot`. A worker that commits in a linked worktree, merges,
pushes and then runs `git worktree remove` gets an `unknown` root, so its cards never close.

`check-runs.ts` owns the per-session root records (`RootRecord`, in the `sessions` map). `session-facts.ts` holds no
state: it reads each `SessionRoot` from git at every `factsOf`.

## Decisions

1. **Where the record lives.** The live record goes on `RootRecord` in `check-runs.ts` and reaches the facts through
   `SessionRoot`. plan.md puts it in `session-facts.ts`; that module keeps no per-root state, so the record goes
   where the roots are kept.
2. **In memory only.** The record lives with the session's other check-run state and is dropped with it at `forget`.
   It is not saved across restarts. Nothing in check-runs persists: after an app restart a session has no roots at
   all (`sessionOpened` alone starts a record), so `isAllPushed` is already false. Saving this record alone buys
   nothing.
3. **What the record holds.** `mainClone`, `lastHead` and `lastBranch` — not a list of commit shas. A linked worktree
   shares the main clone's object store and refs, so the main clone reads the same commits from `lastHead` with the
   same `pushed` test (`commitsBetween` runs `rev-list --not --remotes`). This gives the plan's rule "a sha some
   remote-tracking ref reaches is pushed" with one sha instead of a list.
4. **The live read.** One helper reads a root's live state: `git.worktrees(root)` and `git.resolveCommit(root, 'HEAD')`.
   - `mainClone` is the path of the entry with `isMain` true, when that path is not `root` by `paths.samePath`; else
     null.
   - `lastBranch` is the `branch` of the entry whose path is `root` by `paths.samePath`; null when no entry matches.
   - `lastHead` is the resolved HEAD.
5. **When the live read runs.**
   - In `joinRoot`, after `firstHead` is read. A failed live read leaves the three fields null and does not undo the
     join or reject the recording.
   - At each settled Bash call of the session (the start of `settle`, before its early returns), for every root
     whose `mainClone` is not null, and for every root whose join-time read failed (`lastHead` null and no read
     has yet found it a main tree), which retries the full live read. Each read runs through `track`, so
     `recorded()` waits for it.
   - Refreshes of one root apply in call order: chain them per root (each waits on the root's previous refresh),
     so an older HEAD never overwrites a newer `lastHead`. The cost, two git spawns per settled Bash call per
     linked root, is accepted.
   - A failed refresh, or one that resolves HEAD to null, keeps the previous values and writes no log line. The
     call that removes the worktree fails its own refresh by design.
   - A main tree root (`mainClone` null) is never refreshed: only a linked worktree is removed in this flow.
6. **How a read tells "the folder is gone".** In `readRoot`'s catch, call `deps.files.stat(root)`. The folder is
   gone only when `stat` resolves null. A non-null `stat`, or a `stat` that rejects, keeps today's `unknownRoot`
   with the original error text. A git exit code is not used: git gives exit 128 both for a missing folder and for
   other faults.
7. **The fallback read.** It runs only when the folder is gone, `mainClone` is not null and `lastHead` is not null.
   Otherwise the root stays `unknown` with the original error text.
   - The tip: when `lastBranch` is not null and `git.resolveCommit(mainClone, 'refs/heads/<lastBranch>')` names a
     commit, and `git.isAncestor(mainClone, lastHead, thatCommit)` is true, the tip is that commit. This finds a
     commit made after the last refresh while the branch still exists. Else the tip is `lastHead`.
   - The base: `baseOf` runs in `mainClone` with the tip in place of `'HEAD'`. Give `baseOf` and `commitsOf` a head
     ref parameter. The live path passes `'HEAD'`.
   - The commits: `commitsOf` runs in `mainClone` from `since.get(root)` (the removed root's key), else from the
     base, to the tip.
   - A throw in the fallback gives `unknownRoot(root, '<original error>; main clone <mainClone> not read: <error>')`.
8. **The gone root's facts.** `root` is the removed path. `branch` is `lastBranch`. `head` is the tip. `base` is the
   base sha. `contentId` is null. `diff` is null. `deletedTests` and `skippedTests` are `[]`. `commits` are the
   fallback commits. `unknown` is null. The root gives no check states.
9. **Known gap.** A commit made in the same Bash call that removes the worktree and deletes its branch is not seen.
   That commit is on no ref. Write this in the `readRoot` comment.
10. **Stop gate effect.** A gone root now reads with `unknown` null and `contentId` null. In
    `src/plugins/managers/main/stop-gate.ts`, `changedRootsOf` sees it as moved off its baseline in the turn the
    worktree goes. `stop-reports.ts` drops its "Facts unknown" line and shows its commits line. This is intended.
    Change no managers file.
11. **Wiring.** `checksMainPart` in `src/plugins/checks/main/start.ts` passes `files: services.files` to
    `createSessionFacts`. `CheckRunsDeps.git` adds `'worktrees'` to its `Pick`. `CheckRunsDeps.paths` adds
    `'samePath'`.
12. **Comments.** Update the `RootRecord`, `SessionRoot` and `createCheckRuns` comments, and the `readRoot` and
    `createSessionFacts` comments, to say what the record holds, when it refreshes and when the main clone answers.
13. **Docs and changelog.** This task edits no doc and no `CHANGELOG.md`. The changelog line and the managers design
    doc line are task 05's (doc re-read). Task 01 runs in the same wave, so a shared `CHANGELOG.md` edit here would
    collide.

GIVEN a worker session whose root is a linked worktree, with commits reachable from `origin/*`
WHEN the worker removes the worktree and `factsOf` runs
THEN the root's facts have `unknown` null and each commit `pushed` true, so `isAllPushed` is true

GIVEN the same, with one commit no remote-tracking ref reaches
THEN that commit has `pushed` false

GIVEN a root folder that still exists but whose git read fails
THEN the root stays `unknown`, as today

## Tests

Real git, in the `createSessionFacts over real clones` suite of `session-facts.test.ts` (it builds clones with
`newClone`, `commit` and `run`, and opens a session with `sessionIn`). Each row: make a main clone with one commit
and `refs/remotes/origin/main` on it. Add a worktree with `git worktree add -b feat <folder>`. Commit in the worktree.
Open the session in the worktree with `sessionIn` and await `runs.recorded(SESSION)`. Change the state as the row
says. Run `git worktree remove --force <folder>`. Read `factsOf(SESSION, new Map())`.

- `removedWorktree_ReadsItsCommitsInTheMainClone: $given`, a table:
  - every worktree commit reached by `refs/remotes/origin/feat` → `unknown` null, `branch` `feat`, `contentId` null, `diff` null, each commit `pushed` true
  - no remote ref on the last commit → that commit `pushed` false, the earlier one `pushed` true
  - a commit made after the session opened, branch kept → the commit is in `commits` (found through `refs/heads/feat`)
  - branch deleted with `git branch -D feat` after the remove → the commits up to `lastHead` read, `unknown` null
  - main clone folder deleted too → `unknown` names the main clone
- `removedWorktree_MainTreeRootStaysUnknown`: a session in a main clone whose folder is deleted → `unknown` set, as today.

Test-double git, in `session-facts.test.ts` with its `fakeGit` (add `worktrees` and `isAncestor` to the overrides it
takes) and a fake `files.stat`:

- `readRoot_FailedReadOfAPresentFolder_StaysUnknown`: `worktreeContentId` rejects, `stat` resolves a folder → `unknown` holds the original error; no `commitsBetween` call in the main clone.
- `readRoot_GoneRootWithNoRecord_StaysUnknown: $given`, a table: `mainClone` null; `lastHead` null.
- `readRoot_StatRejects_StaysUnknown`: a record present, `worktreeContentId` rejects, `stat` rejects → `unknown` holds the original error; no main clone read.
- `readRoot_GoneRootTip: $given`, a table over the fallback's tip: `refs/heads/<lastBranch>` resolves and `isAncestor(lastHead, it)` is true → the branch tip; it resolves but `isAncestor` is false (branch rewound) → `lastHead`; `lastBranch` null (detached HEAD) → `lastHead`.
- `readRoot_FallbackThrows`: the folder is gone and the main clone read rejects → `unknown` is `<original error>; main clone <mainClone> not read: <error>`.
- `readRoot_GoneRootSince`: a root with a `since` entry → the fallback's `commitsOf` reads from that `since` sha.
- In `stop-gate.test.ts`: a gone linked worktree root with a record → it counts as moved and its stop report lists its commits, with no `Facts unknown` line.

Test-double git, in `check-runs.test.ts` with its `fakeGit` (add `worktrees`):

- `liveState_RefreshedAtEachSettledBashCall: $given`, a table over `recorded(SESSION).roots[0]`:
  - a linked worktree root at join → `mainClone` the main tree, `lastBranch` and `lastHead` as read
  - a Bash call settles after HEAD moved → `lastHead` the new sha
  - a refresh whose reads reject → the previous values kept, no log line
  - a linked worktree whose join-time read rejected, then a Bash call settles → the fields filled
  - two refreshes whose reads resolve in reverse order → `lastHead` from the later call
  - a main tree root → `mainClone` null and no refresh read after join
- Existing `recorded` expectations that list `{ root, firstHead }` gain the three fields.

Done when: `npm run typecheck` passes; the test gate runs `src/plugins/checks/main/session-facts.test.ts` and
`src/plugins/checks/main/check-runs.test.ts`.
Commit:    one commit for the group

## Claims this task rests on

- `readRoot` in `session-facts.ts` returns `unknownRoot` on any throw (lines 87–121).
- `RootRecord` and `SessionRoot` live in `check-runs.ts`; `joinRoot` sets `firstHead` from `resolveCommit(root, 'HEAD')`.
- `settle` in `check-runs.ts` runs for every live Bash call's result, check command or not; `liveCalls` takes every non-replayed Bash `toolStarted`.
- Check-run records are in memory only (`sessions` map in `createCheckRuns`); no file is written.
- `Git.worktrees` lists the main tree first with `isMain` true, and each entry's `branch` without `refs/heads/`, null on a detached HEAD (`worktreeRecords` in `src/main/git/process-git.ts`).
- `Git.commitsBetween` marks `pushed` by `rev-list <range> --not --remotes`.
- `Git.resolveCommit` returns null for a ref that names no commit and rejects for a folder that is no clone.
- `Git.isAncestor` rejects when either sha names no commit.
- `Files.stat` resolves null when nothing is at the path.
- A linked worktree shares the main clone's object store and refs, so its commits and its branch stay readable in the main clone after `git worktree remove` (git behaviour; unchecked in this repo, proven by the real-git rows).
- `isAllPushed` in `src/plugins/managers/main/start.ts` needs roots, every `unknown` null and every commit `pushed`.
- `changedRootsOf` in `stop-gate.ts` treats a changed `contentId` as moved; `readRoots` keeps roots with `unknown` null.
- `services.files` exists on the main services (used by `src/plugins/claude-code/main/start.ts`).

## Premises

## Proof
