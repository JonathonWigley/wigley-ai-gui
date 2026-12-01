# 01 — Git reads for the tour

Status: done
Type: Batch
Rung: hard · adds three `Git` members that 04's `main/tour-git.ts` consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/contracts/git.ts` · modify `src/main/git/process-git.ts` · test `src/main/git/process-git.test.ts` · modify `src/plugins/backlog/main/start.test.ts` · modify `src/plugins/docs/main/plugin-status.test.ts`
Consumes:  `Git.resolveCommit(root, ref)` (in the tree) · `gitOutput(processes, name, args)` and `treeBlobs(output)` in `src/main/git/process-git.ts` (in the tree)
Produces:  `countCommits(root: string, from: string, to: string): Promise<number | null>` on `interface Git` in `src/contracts/git.ts`
           `diffStat(root: string, from: string, to: string): Promise<{ files: number; added: number; removed: number } | null>` on `interface Git` in `src/contracts/git.ts`
           `fileAt(root: string, ref: string, path: string): Promise<string | null>` on `interface Git` in `src/contracts/git.ts` (replaces `fileAtHead`, which is removed)
           the three members implemented in `createProcessGit` in `src/main/git/process-git.ts`
Decisions:
- Widen, do not copy (plan.md § Design Overview). Rename `fileAtHead(root, path)` to `fileAt(root, ref, path)`. Remove `fileAtHead`. Add no alias.
- Callers of `fileAtHead`: zero production callers. Only the adapter, its two tests and two `satisfies Git` fakes name it (measured at plan time, re-verify with `grep -rn "fileAtHead" src`). If a production caller exists at run time, it passes `'HEAD'` as `ref`.
- Git fakes: two fakes list every member with `satisfies Git`: `src/plugins/backlog/main/start.test.ts` (near line 247) and `src/plugins/docs/main/plugin-status.test.ts` (near line 118) (measured at plan time, re-verify with `grep -rn "satisfies Git" src`). In each fake, rename the `fileAtHead` entry to `fileAt`. Add `countCommits: vi.fn<Git['countCommits']>(async () => null)` and `diffStat: vi.fn<Git['diffStat']>(async () => null)`. The other fakes are `Partial<Git>` casts or the harness's `notFaked<Git>` proxy. They need no change.
- `fileAt` keeps the current `fileAtHead` behaviour, with `ref` in place of `HEAD`: `ls-tree -z <ref> -- <path>` with `--literal-pathspecs`, then `cat-file blob <sha>`. It returns null when the tree at `ref` holds no blob at `path`. It rejects when `ref` names no tree, because `ls-tree` exits 128 and `gitOutput` throws. Write that on the contract comment: "Rejects when `ref` names no commit." 04's `tourLines` resolves the commit before it calls `fileAt`.
- `countCommits` and `diffStat` resolve both refs first, through the same run `resolveCommit` makes (`rev-parse --verify --quiet <ref>^{commit}`). Resolve `from` first, then `to`. Return null at the first ref that names no commit, and run nothing more. A rev-parse exit above 1 rejects, as `resolveCommit` does. Pass the two resolved shas to the next run, never the raw refs, so a ref that starts with `-` cannot read as an option.
- `countCommits` runs `rev-list --count <fromSha>..<toSha>`. It returns the trimmed stdout as a whole number. It counts commits reachable from `to` and not from `from`, so it is 0 when `to` is an ancestor of `from`. A non-zero exit rejects through `gitOutput`.
- `diffStat` runs `diff --numstat -z --find-renames <fromSha> <toSha>`. `--find-renames` makes rename detection independent of the user's `diff.renames` setting. Parse the `-z` records:
  - a plain record is `<added>\t<removed>\t<path>` and ends at one NUL
  - a rename record is `<added>\t<removed>\t` with an empty path, then the old path and the new path, each ending at a NUL; it counts as one file
  - a binary file prints `-` for both counts; it counts as one file with 0 added and 0 removed
  The result sums `added` and `removed` over all records, and `files` is the number of records. An empty diff returns `{ files: 0, added: 0, removed: 0 }`. A non-zero exit rejects through `gitOutput`.
- Update the comments. In `interface Git`, document each new member in the style of its neighbours. Update the adapter's header comment "(two for `fileAtHead`, up to two for `currentBranch`)" so it names `fileAt` and the up-to-three runs of `countCommits` and `diffStat`. The interface's list of members that never reject stays as it is: the new members reject on a failed run.

GIVEN two refs that both name commits WHEN `countCommits` runs THEN it returns the number that `rev-list --count` prints for their resolved shas
GIVEN a `from` or `to` that names no commit WHEN `countCommits` or `diffStat` runs THEN it returns null and makes no run after that rev-parse
GIVEN numstat output with a text file, a binary file and a rename WHEN `diffStat` parses it THEN `files` is 3, binary adds 0 and 0, and `added` and `removed` are the sums of the text and rename rows
GIVEN a ref and a path that the ref's tree holds WHEN `fileAt` runs THEN it returns the blob text; GIVEN a path the tree does not hold THEN null
GIVEN a rev-list or diff run that exits non-zero WHEN either method runs THEN it rejects with `git <name> exited <code>: <stderr>`

Tests: all in `src/main/git/process-git.test.ts`, over `FakeProcesses`, in its existing `it.each` table style. Use `SHA_A` and `SHA_B` as the resolved shas.
- Rename `fileAtHead_HeldAtHead_BlobText` and `fileAtHead_MissingAtHead_Null` into one table `fileAt when the tree $case`. It has two rows: `ref` is `SHA_B` (not `HEAD`), so the `ls-tree` args prove that `ref` is passed through. Rows: "holds the path" → the scripted blob text; "lacks it" → null.
- `countCommits when $case` table:

  | case | from rev-parse | to rev-parse | rev-list | result | runs |
  |---|---|---|---|---|---|
  | both resolve | `SHA_A` | `SHA_B` | exit 0, `"7\n"` | `7` | 3 |
  | to is behind from | `SHA_A` | `SHA_B` | exit 0, `"0\n"` | `0` | 3 |
  | from names none | exit 1 | — | — | `null` | 1 |
  | to names none | `SHA_A` | exit 1 | — | `null` | 2 |

  Each row calls `countCommits(ROOT, 'origin/main', 'feature/x')`. Assert the result and `test.processes.runs.length`. The rev-list args are `git('rev-list', '--count', `${SHA_A}..${SHA_B}`)`.
- `diffStat when $case` table, with the same resolve rows. Parse rows:

  | case | numstat stdout | result |
  |---|---|---|
  | text, binary and rename | `"12\t3\tsrc/a.ts\0-\t-\tassets/i.png\0" + "4\t9\t\0old/b.ts\0new/b.ts\0"` | `{ files: 3, added: 16, removed: 12 }` |
  | empty diff | `""` | `{ files: 0, added: 0, removed: 0 }` |
  | from names none | (rev-parse exit 1) | `null` |

- `countCommitsAndDiffStat_ExitsNonZero_RejectsNamingTheRun` table, one row per method: both rev-parses resolve, then the run exits 128 with stderr `fatal: bad revision`. Assert the rejection text `git rev-list exited 128: fatal: bad revision` and `git diff exited 128: fatal: bad revision`. Add two rows per method where a rev-parse exits 128 instead: once on `from`, once on `to` (with `from` resolved). Each asserts a rejection starting `git rev-parse exited 128:` and that no rev-list or diff ran.
- In `describe('createProcessGit over a real clone')`, add `countCommitsAndDiffStat_RealClone_CountsCommitsAndFiles`, under `it.skipIf(!gitOnPath)` with `isolateGitConfig()`. It pins git's real `-z` output format, which the fake rows only assume. Build these commits:
  1. a base commit with `a.md` (two lines) and `old.md` (five lines)
  2. a commit that adds one line to `a.md`
  3. a commit that writes a binary `b.bin` (bytes `0,1,2,0`) and renames `old.md` to `new.md` with `git mv`, its content unchanged
  Assert `countCommits(root, base, 'HEAD')` is 2 and `countCommits(root, 'HEAD', base)` is 0. Assert `diffStat(root, base, 'HEAD')` is `{ files: 3, added: 1, removed: 0 }`. Assert `fileAt(root, base, 'a.md')` returns the two-line text.

Done when: `npm run typecheck` and `npm run lint` pass; the test gate runs `src/main/git/process-git.test.ts`, `src/plugins/backlog/main/start.test.ts` and `src/plugins/docs/main/plugin-status.test.ts`
Commit:    one commit for the group

## Proof

Commit 589e54b4 · proof: diff read: fileAt, countCommits, diffStat on Git and in createProcessGit, fileAtHead gone, both fakes updated; wave 1 typecheck passes · concerns: numstat parse assumes an empty path only on renames; countCommits has no NaN guard
