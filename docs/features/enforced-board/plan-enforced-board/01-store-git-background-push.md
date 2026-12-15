# 01 — Background push in store-git

Status: done
Type: Task
Rung: deep · a detached child process, two flocks and git's rebase and merge on a shared clone: concurrency across processes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-agents/tools/store-git/store_git.py`
- modify `wigley-agents/tools/store-git/tests/fake_writer.py`
- test `wigley-agents/tools/store-git/tests/test_store_git.py`
- test `wigley-agents/tools/decision/tests/test_decision.py`
- test `wigley-agents/tools/research/tests/test_research.py`
- modify `wigley-agents/domains/.gitignore`
- modify `wigley-agents/tools/decision/README.md` (§ Commit)
- modify `wigley-agents/tools/research/README.md` (§ Commit, the `file` and `index` rows)
- modify `wigley-agents/tools/wigley-push/README.md` (step 7, the line on the unreachable marker; the steps that take
  the writer lock)
- modify `wigley-agents/tools/wigley-push/wigley-push` (`PushRun.catch_up_main`, `PushRun.fast_forward_main`,
  `PushRun.pull_origin_main`)
- test `wigley-agents/tools/wigley-push/tests/test_wigley_push.py`

`tools/intake/intake` and `tools/intake/tests/test_intake.py` are task 02's: the callers change no line, since the
background push is `write_and_commit`'s default. The intake tests' git cases move to the local-first write in 02.

Consumes:  nothing
Produces:
- `write_and_commit(work_folder, lock_root, paths, message, write, *, tool, file_label, append_only=(), staged_ok=None, staged_deletions=(), commit=True, wait_seconds, git_timeout, lock_wait=LOCK_WAIT_SECONDS, ledger_kinds=None, offline_retry=OFFLINE_RETRY_SECONDS, push=None) -> WriteResult` in `store_git.py`; `push` is `"background"` or `"foreground"`, and `None` reads `STORE_GIT_PUSH`, else `"background"`
- `PUSH_MODES = ("background", "foreground")`, `PUSH_ENV = "STORE_GIT_PUSH"`, `PUSHER_LOCK = ".pusher.lock"`, `PUSH_STATUS = ".push-status"` in `store_git.py`
- `push_pending(work_folder, lock_root, *, tool, git_timeout, lock_wait=LOCK_WAIT_SECONDS, ledger_kinds=None, offline_retry=OFFLINE_RETRY_SECONDS, wait_for_pusher=0) -> PushOutcome` in `store_git.py`: one pusher run, the body of the background process and of a foreground write
- `@dataclass(frozen=True) class PushOutcome: pushed: bool; reason: str | None; notes: tuple` in `store_git.py`
- `wait_for_pusher(lock_root, timeout) -> bool` in `store_git.py`: True once no pusher holds `.pusher.lock`, polled every 0.1 s
- the module's command line, `python3 store_git.py push <work_folder> --lock-root <lock_root> --tool <tool> --git-timeout <s> --offline-retry <s> --lock-fd <n>`: the background pusher's entry; `<n>` is the inherited, already locked `.pusher.lock` descriptor
- `RENUMBERED = ".renumbered.jsonl"`, `RENUMBER_KEEP_DAYS = 30` and
  `read_renumbers(lock_root, ledger_path) -> list[dict]` in `store_git.py`: the log's entries for the ledger file
  `ledger_path` (relative to the clone's top), `{"seq", "at", "ledger", "from", "to"}` in `seq` order; it removes
  nothing, so any number of reads return the same list; task 02's `show --json` is its caller (D6)
- `wigley-push` (ai) moves the ai repo's `main` only under `store_git.writer_lock(<clone>/wigley-agents/domains)` (D9)

Decisions:
- **The write is local.** Under the writer lock a write waits for a free `main` (today's test, `wait_seconds`),
  calls `write()`, commits its paths and returns. It fetches nothing before the write and pushes nothing itself
  (plan.md § Settled decisions, Store). `_catch_up_main`, `_check_out_from_head`, `_unlink_files` and the staged
  deletions' put-back around the sync go: with no sync in the write, a staged deletion stays staged until its commit.
- **What is pending is read from git, not kept in a file.** A clone has a push pending while `main` holds a commit its
  upstream's remote-tracking ref (`git rev-parse --symbolic-full-name main@{upstream}`) lacks, or while that ref does
  not resolve. A pusher killed mid-run loses nothing: the next write's pusher finds the same commits pending.
- **One pusher per clone.** The pusher's own lock is `<lock_root>/.pusher.lock`, held with `flock`, and holds the
  pusher's record (`pid:`, `since:`, `tool:`, the starting session's `owner:`). The writing process takes it, not the
  child, so `wait_for_pusher` never sees a free lock between the write and the child's start: after the write lets go
  of the writer lock, it opens `.pusher.lock` and tries `flock(LOCK_EX | LOCK_NB)`. When the lock is held, the write
  starts no pusher: the holder's last step-1 check runs under the writer lock, after this write's commit, so it pushes
  this commit too (the coalescing). When the lock is free, the write starts the child with the locked file descriptor
  in `pass_fds`, so the child holds the same lock, then closes its own copy of the descriptor. The child writes the
  record into the file it inherited. The command-line entry takes the inherited descriptor's number
  (`--lock-fd <n>`); a `push_pending` call with no inherited descriptor (a foreground write) takes the lock itself,
  waiting up to `wait_for_pusher` seconds.
- **A pusher run** (`push_pending`) loops, at most `_PUSH_ROUNDS = 5` rounds:
  1. Under `writer_lock(lock_root, lock_wait)`: with no upstream, or nothing pending, it lets go of `.pusher.lock`
     while it still holds the writer lock, then of the writer lock, and ends pushed. A write commits only under the
     writer lock and starts its pusher after it, so a commit either lands before this check or finds the lock free.
     With the unreachable marker younger than `offline_retry` it ends with the marker's reason. With `main` busy
     (`_main_busy_reason`) it ends with `main is not free (<why>)`.
  2. Outside the writer lock, it fetches the upstream (`_fetch_tip`). A failed fetch marks origin unreachable and ends.
  3. Under the writer lock it checks `main` is free again, lands origin's tip (`_land_tip`: fast-forward, rebase, or the
     reconciling merge), reads `main`'s sha, and releases the lock. A landing that fails ends with
     `main could not be brought level with origin (<why>)`.
  4. Outside the writer lock it pushes that sha, `git push <remote> <sha>:<merge>`. A push that went sets the
     remote-tracking ref to the sha (`git update-ref`), clears the unreachable marker, and the loop goes round again
     for commits a write made meanwhile. A timed-out push marks origin unreachable and ends. A rejected push goes
     round again, landing origin's new tip; a second rejection in one run ends with
     `origin moved during the push twice (<push's error>)`.
  After round 5, the run does step 1 once more under the writer lock. With nothing pending it ends pushed. Else it
  ends `pushed` false with the reason `the push did not settle in 5 rounds`, and lets go of `.pusher.lock` while it
  still holds the writer lock, as step 1 does. A write that found the pusher lock held committed before this check, so
  its commit is pending, `.push-status` names the reason, and the next write's pusher pushes it.
  Network calls stay outside the writer lock, so a hung fetch never makes a write wait; every step that moves `main`
  or the work tree runs under it.
- **No step drops a write.** Every end leaves `main` holding every local commit: `_land_tip` already leaves `main` as
  it was on any failure (a stopped rebase is aborted, an unreconcilable merge is aborted), and the pusher runs no
  `reset`. A rebase conflict ends the run with the reason; the commits stay pending for the next write's pusher or
  `wigley-push`.
- **The pusher's outcome** goes to `<lock_root>/.push-status`, written under the writer lock at the end of each run,
  as one JSON object: `{"at": "<UTC time>", "pushed": <bool>, "reason": <str or null>, "notes": [<renumber lines>]}`.
  Renumber notes add to the notes already there; a write clears them once it has reported them.
- **A background write's result.** After its commit, still under the writer lock, the write reads `.push-status`:
  each note becomes a `WriteResult.notes` line and is cleared from the file; a status with `pushed` false gives
  the warning `committed, not pushed yet: <reason>; a background push tries again on this and each later <tool> write,
  or wigley-push pushes it`. After the lock is let go it starts the pusher, when the clone has an upstream.
  `WriteResult.pushed` is false: this call pushed nothing.
- **A foreground write** (`push="foreground"`) runs `push_pending(..., wait_for_pusher=lock_wait)` in-process after
  letting go of the writer lock, waiting up to `lock_wait` for a background pusher's `.pusher.lock`. `pushed`,
  `warning` (today's `committed, not pushed: <reason>; the next <tool> write that reaches origin, or wigley-push, pushes
  it`) and `notes` come from that run. Tests use it; a person can set `STORE_GIT_PUSH=foreground` to wait for the push.
  An unknown `STORE_GIT_PUSH` value raises `ValueError(f"STORE_GIT_PUSH is not background or foreground: {value}")`,
  which each tool already maps to its input error.
- **Starting the background pusher** so it outlives the tool: `subprocess.Popen([sys.executable, <store_git.py's real
  path>, "push", work_folder, "--lock-root", lock_root, "--tool", tool, "--git-timeout", <s>, "--offline-retry",
  <s>, "--lock-fd", <n>], start_new_session=True, stdin=DEVNULL, stdout=DEVNULL, stderr=DEVNULL, close_fds=True,
  pass_fds=(<n>,), cwd=work_folder)`, `<n>` the descriptor of the `.pusher.lock` the write holds (One pusher per
  clone). The new session keeps it out of the caller's process group, so the tool's exit, the app's kill of a
  session's group or a closed terminal never reaches it. The write does not wait on it. An `OSError` starting it adds
  no line and records nothing: the write closes the descriptor, which lets go of the lock, and the commits stay
  pending. The pusher process loads the ledger kinds itself (`ledger_kinds=None`); a
  caller's own `ledger_kinds` reach only a foreground run.
- **A crash in the pusher** (any exception in `push_pending` in the child) is written to `.push-status` as
  `{"pushed": false, "reason": "the background push failed (<ExceptionType>: <message>)"}` and the child exits 1.
- **Renumbers are logged for the app (D6).** `_reconcile` returns the merge's renames beside its notes (today it
  drops `_renumbered`'s `renames` after rewriting). The renames are appended only once the merge is committed: in
  `_merge_reconciling`, after `commit -q --no-edit` returns 0, on its success return, still under the writer lock. A
  merge that raises `_Unreconciled` after `_reconcile` (the `add`, the unmerged check or the commit) is aborted and
  appends nothing, since `main` is as it was and no id was renumbered. Each rename is appended to
  `<lock_root>/.renumbered.jsonl` as one JSON line `{"seq": <n>, "at": "<UTC time>", "ledger": "<ledger path relative to the clone's top>", "from": "I12", "to": "I14"}`.
  `seq` is one above the highest `seq` in the file (1 for a new file) and rises across every ledger of the lock root. The
  append runs under the writer lock, then trims every line whose `at` is older than `RENUMBER_KEEP_DAYS` (30) by
  replacing the file: the only way a line ever leaves. The new line carries the highest `seq` and is never trimmed, so
  `seq` never restarts. A chain `I12 → I14`, then `I14 → I15` in a later merge, is two lines in order.
  `read_renumbers(lock_root, ledger_path)` takes no lock: lines are appended whole and the trim replaces the file, so a
  read sees whole lines, and a last line that does not parse (torn) is skipped. It returns that ledger's lines as dicts in
  `seq` order, `[]` for a missing file, and changes nothing.
- **wigley-push takes the writer lock (D9).** The background pusher and `wigley-push` both move the ai repo's `main`
  (the domain ledgers live in it). In `wigley-push`, each `PushRun` step that moves `main` runs inside
  `store_git.writer_lock(os.path.join(self.clone, "wigley-agents", "domains"), store_git.LOCK_WAIT_SECONDS)` when
  `self.kind` is `AI_REPO` and that folder exists (the app repo has no domains and takes no lock; a clone with no
  `wigley-agents/domains` folder has no ledgers, so no pusher races it, and it takes no lock either, so the
  `PushCase` fixture clones run as today):
  - `catch_up_main`: its `main_busy_reason` check and `merge --ff-only origin/main`
  - `fast_forward_main`: its `main_busy_reason` check and `merge --ff-only <branch>`
  - `pull_origin_main`: its `main_busy_reason` check and the replay of `main` onto origin. Its network
    `git pull --rebase=merges --no-autostash origin main` becomes a local `git rebase --rebase-merges origin/main`,
    since `push_and_update` fetched origin just before: no network call runs under the lock. Its conflict and abort
    handling stays as is.
  `wigley-push` loads `store_git` from `os.path.join(os.path.dirname(os.path.realpath(__file__)), "..", "store-git")`
  (both tools sit in `wigley-agents/tools/`; the command is a symlink to the script). A `LockHeld` stops the run as a
  busy `main` does: `self.stop("main", f"busy: {error}")`, so the waiting text tells the user to run it again when
  `main` is free. The push itself stays outside the lock; a push rejected because the background pusher pushed first
  stops at `push` as today, and `wigley-push --resume` lands it.
- `domains/.gitignore` gains `.pusher.lock`, `.push-status` and `.renumbered.jsonl`, beside `.decisions.lock` and
  `.origin-unreachable`.
- The decision README's § Commit is rewritten to the local write and the background pusher, its table of ends
  included; the store-git README (written ahead) is the source for the wording. The research README's § Commit and its
  `file` and `index` rows say "commits, and the background push sends it". The wigley-push README's step 7 line says
  removing the marker lets the ledger tools' next pusher try origin at once.

GIVEN a clone with an upstream WHEN a background write runs THEN it exits 0 with the commit on local `main`, origin unchanged at its exit, and origin holding the commit once `wait_for_pusher` returns
GIVEN a pusher already pushing WHEN three writes run THEN only one pusher process runs at a time, and origin ends holding all three commits
GIVEN origin unreachable WHEN a write runs THEN it commits, `.push-status` names the unreachable reason, and the next write's stderr carries the `committed, not pushed yet` line
GIVEN origin back and the marker older than `offline_retry` WHEN the next write runs THEN its pusher pushes every pending commit
GIVEN origin and `main` diverged with a conflict no ledger tool claims WHEN the pusher runs THEN `main` keeps every local commit, no rebase or merge is left in progress, and `.push-status` names the reason
GIVEN both sides made the same ledger id WHEN the pusher lands origin THEN the merge renumbers this side's id and the next write's stderr carries the renumber note once
GIVEN a pusher killed after its fetch WHEN the next write runs THEN its pusher finds the commits pending and pushes them
GIVEN the calling process exits at once WHEN its pusher runs THEN the push still completes
GIVEN both sides made `I12` in one ledger WHEN the pusher lands origin THEN `.renumbered.jsonl` holds one line, `seq` 1, `from` `I12`, `to` `I13`, for that ledger, and two `read_renumbers` calls return that same one-entry list
GIVEN a landing that renumbers `I12 → I13` and a later one that renumbers `I13 → I14` WHEN `read_renumbers` runs THEN it returns both entries, `seq` 1 then 2
GIVEN a log line older than 30 days WHEN the next renumber is appended THEN the old line is gone, the newer lines stay, and the new `seq` is one above the highest before the trim
GIVEN a ledger write holding the writer lock in the ai repo WHEN `wigley-push` reaches `fast_forward_main` THEN it waits for the lock, and moves `main` only once the write let go
GIVEN the writer lock held past its wait WHEN `wigley-push` reaches a step that moves `main` THEN it stops at `main` with `busy:` naming the holder and `main` unmoved

Tests (`test_store_git.py`; the fake writer gains `--push background|foreground`, default `foreground`, passed to
`write_and_commit`):
- every existing Writing, NotRecording and KeepingLocal case runs with `--push foreground`; the sync-before-write
  rows of `test_syncs_main_then_commits_its_paths_and_pushes` become `test_foreground_write_commits_then_lands_and_pushes`,
  same rows (up to date, behind, diverged, behind with an unrelated dirty file), asserting the local commit is
  `fake: write F2` on top of the pre-write `main` and origin's log after the push
- `test_staged_deletion_is_the_tools_own_and_is_committed` keeps its assertion; the cases on putting staged deletions
  back for the sync are removed with the code
- `test_background_write_returns_before_the_push` — exit 0, stdout `F2 committed=True pushed=False`, then
  `wait_for_pusher(lock_root, 30)` is true and origin holds `HEAD`
- `test_pusher_coalesces` — rows: (the test holds `.pusher.lock` while three background writes run: no write starts a pusher
  process and origin is unchanged; the test lets go and runs `push_pending` itself: origin holds all three); (three background writes back to back: at most one
  `store_git.py push` process alive at any poll, origin holds all three after `wait_for_pusher`)
- Every row that runs more than one background write calls `wait_for_pusher(lock_root, 30)` between the writes, so a
  later write reads the `.push-status` its earlier write's pusher left.
- `test_background_write_holds_the_pusher_lock_before_it_returns` — right after a background write exits, a
  non-blocking `flock` on `.pusher.lock` from the test fails (the child holds it), and `wait_for_pusher` then returns
  true with origin holding `HEAD`
- `test_unreachable_origin_is_retried_on_a_later_write` — rows: (marker fresh: first write, `wait_for_pusher`, then
  the second write's pusher leaves origin unchanged and its stderr is the `committed, not pushed yet: origin
  unreachable since … (fatal: …)` line); (`--offline-retry 0`, origin back: third write's pusher pushes F2, F3 and F4)
- `test_pusher_ends_with_its_reason` — rows, each asserting `.push-status` `pushed` false, its `reason` and the exit:
  (`push_pending` patched to raise `RuntimeError("x")` in the child: `the background push failed (RuntimeError: x)`,
  child exit 1); (origin's tip moved by a hook before each of two pushes: `origin moved during the push twice (…)`);
  (a `rebase-merge` folder left in `.git`: `main is not free (…)`); (a write per round for 6 rounds, by a pre-push
  hook that commits: `the push did not settle in 5 rounds`, `.pusher.lock` free after)
- `test_a_pusher_that_cannot_start_leaves_the_commit_pending` — `subprocess.Popen` patched to raise `OSError`: the
  write exits 0 with no added stderr line, `.push-status` unchanged, `.pusher.lock` free, and the next write's pusher
  pushes both commits
- `test_pusher_keeps_main_on_a_conflict` — a peer's conflicting change to an unclaimed file: after the pusher, `main`'s
  first-parent log still holds the local commit, no `rebase-merge` or `MERGE_HEAD`, `.push-status` `pushed` false
- `test_renumber_note_reaches_the_next_write_once` — diverged fake ledgers that both made F2: the next background write
  prints the note, the one after prints none
- `test_a_killed_pusher_loses_no_push` — start `store_git.py push` with a hook-held fetch (the hanging `core.sshCommand`
  of `test_a_fetch_that_hangs…`), kill it, restore the URL, run one more background write: origin holds every commit
- `test_pusher_outlives_its_caller` — a fake writer started in its own process group and killed with `killpg` right
  after it prints: origin holds the commit after `wait_for_pusher`
- `test_push_mode_setting` — rows: unset → background; `foreground`; `background`; `sideways` → `ValueError` with the
  message above; (`foreground` with the writer lock held past `lock_wait` by a child: `LockHeld`, nothing committed)
- `test_read_renumbers` — rows: (a pusher landing that renumbered F2 in one fake ledger: `[{seq 1, from F2, to F3}]`,
  the same list on a second read); (two ledgers renumbered: each read returns only its own entries, `seq` rising
  across both); (a chain over two landings: two entries, `seq` 1 then 2); (a torn last line: skipped, the whole lines
  returned); (a line dated 31 days back and one dated 29 days back, then an append: the old one is gone, the other
  stays, the new `seq` is one above the highest); (writer lock held by a child process: the read returns at once with
  the same list); (no file: `[]`); (a reconciling merge made to raise `_Unreconciled` after `_reconcile`, by an
  unmerged file no ledger tool claims: the log gains no line and `main` is as it was)
- `test_wigley_push.py`, class `WriterLock` (on `PushCase`): rows: (a child process holds
  `store_git.writer_lock(<clone>/wigley-agents/domains)` for 1 s while `wigley-push <worktree>` runs: the run ends
  pushed, and `main`'s fast-forward is after the child let go, read from the child's exit time and the reflog's);
  (the lock held past a patched `LOCK_WAIT_SECONDS` of 1: exit `BUSY_EXIT`, stage `main`, `main` unmoved);
  (`--resume` with origin ahead: the replay runs `rebase --rebase-merges origin/main`, no `pull`); the existing
  `Pushing` cases keep their assertions with the rebase in place of the pull; `AppPushCase` runs take no lock; (an
  ai clone with no `wigley-agents/domains` folder: the run takes no lock, creates no folder, and ends as today). The
  `WriterLock` rows create the domains folder themselves.
- decision and research suites: their `isolated_env` sets `STORE_GIT_PUSH=foreground`, so their push assertions stay
  synchronous. Rewrite the cases that asserted the sync before the write: `test_syncs_main_with_origin_before_reading_the_ledger`
  becomes `test_write_reads_local_main_and_the_push_brings_origin_in` (the write takes the next local id; after the
  push, origin's commit and the write's are both on `main`, renumbered when both made the id); decision's
  `test_a_sync_that_cannot_land_origin_still_commits` asserts the foreground warning; research's
  `test_a_report_both_sides_filed_under_one_id_is_renumbered_on_this_side` asserts the renumber in the push. Every
  other case keeps its assertions.

Done when: the store-git, decision, research and wigley-push suites pass (`python3 -m unittest discover -s <tool>/tests` for each);
the intake suite is task 02's; `grep -n "_catch_up_main" wigley-agents/tools/store-git/store_git.py` prints nothing;
the live check that an app session's intake write returns without a network wait is task 14's.

Commit: one commit for the group, `store-git: commit locally, push in a background pusher per clone, log renumbers for the app; wigley-push takes the writer lock`.

## Proof

Commit 8f26bfe2e (ai) · proof: diff read: PUSH_MODES, PUSH_ENV, PUSHER_LOCK, PUSH_STATUS, RENUMBERED, push_pending, wait_for_pusher, read_renumbers, write_and_commit present; wigley-push takes writer_lock; py_compile passed · concerns: six decision cases rewired through LAND_ORIGIN_BEFORE_THE_LOCK; decision refusal text still says sync; WigleyRepos.md edited outside the file list; test_pusher_coalesces reads the process list (flake risk); Popen ResourceWarning possible
