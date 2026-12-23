# 03 — Two paths, one plan folder

Status: done
Type: Task
Rung: standard · default
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/plan-folders.ts` · test `src/plugins/managers/main/plan-folders.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  `Git.topLevel(folder)`, `Git.commonDir(root)` in `src/contracts/git.ts` · `Files.realPath`, `Files.stat` in
           `src/contracts/files.ts` · `Paths` in `src/contracts/paths.ts` (all in the tree)
Produces:  `export interface PlanFolders { matching(reported: string, folders: readonly string[]): Promise<ReadonlySet<string>> }`
           and `export function createPlanFolders(deps: { git: Pick<Git, 'topLevel' | 'commonDir'>; files: Pick<Files, 'realPath' | 'stat'>; paths: Paths; log: PluginLog }): PlanFolders`
           in `src/plugins/managers/main/plan-folders.ts`

Decisions:
- `matching` gives the members of `folders` that are the same plan folder as `reported`, by the first of these that holds:
  1. the same real path
  2. both in checkouts of one clone (`commonDir` equal, compared as real paths) at the same folder below their checkout's top
  3. the card's folder is gone, and its path ends in the reported folder's repo-relative path, whole segments. This
     covers a card whose worktree was removed. It needs at least two segments, so a plan at a repo's top matches nothing.
- A folder below a deleted parent is placed by its nearest existing ancestor, as `src/plugins/workflow/plan/plan-copies.ts`
  `nearestFolder` does. An ancestor in no clone counts as gone (rule 3).
- `reported` outside any clone matches by rule 1 alone.
- Two separate clones of one repo do not match by rule 2; `commonDir` differs. Rule 3 stays off for them too, since the
  card's folder exists.
- A git or files failure on one folder leaves that folder out with a log line; it never rejects the call.
- Read `reported`'s facts once per call, not per folder.

GIVEN the main tree and a worktree of one clone WHEN each holds `docs/features/x/plan-a` THEN the two paths match
GIVEN the same, with `plan-a` against `plan-b` THEN they do not match
GIVEN a card's path in a removed worktree, `/w/gone/docs/features/x/plan-a` THEN it matches the reported folder of that repo-relative path
GIVEN a second clone holding the same repo-relative folder THEN it does not match
GIVEN git fails for one of three folders THEN the other two are still judged and the failure is logged

Tests:     `matching` table in `plan-folders.test.ts` over an in-memory git and files double, as `plan-copies.test.ts` builds them
Done when: `npm run typecheck` exits 0
Commit:    one commit for the group

## Proof

Commit 31d69861d · proof: diff read; typecheck, lint and src/plugins/managers tests (1830) pass on the wave · concerns: none
