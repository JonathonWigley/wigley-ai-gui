# 01 — decision lock-holder

Status: done
Type: Task
Rung: standard · default
Wave: 1
Plan: [plan.md](plan.md)

Files (ai): modify `wigley-agents/tools/store-git/store_git.py` · modify `wigley-agents/tools/decision/decision` · test `wigley-agents/tools/store-git/tests/test_store_git.py` · test `wigley-agents/tools/decision/tests/test_decision.py`
Trees:     ai@lock-holder-command
Consumes:  nothing
Produces:  `def live_lock_holder(domains_root)` in `wigley-agents/tools/store-git/store_git.py`
           `decision lock-holder` in `wigley-agents/tools/decision/decision`: stdout is the record as one JSON object on one line, or empty; exit 0 in both cases

Decisions:
- Rename the private `_live_holder` to `live_lock_holder`, add it to `__all__`, and update `_settled_holder`. Its behaviour does not change.
- The JSON object is the dict that `live_lock_holder` returns, unchanged: keys `owner`, `since`, `row`, `pid`, `command`, every value a string, an absent field left out. Print it with `ensure_ascii=False`.
- `main()` runs `lock-holder` before `loaded_tree`, so a charter fault does not stop it.
- `decision lock-holder --help` states the output, the empty case, the exit code, and that it takes no lock. `TOP_EPILOG` says that exit code 2 covers a charter fault: name `lock-holder` there as the exception.

GIVEN a live process holds the lock WHEN `decision lock-holder` runs THEN it prints that process's record as JSON and exits 0
GIVEN a free lock, no lock file, or a record whose pid is gone WHEN it runs THEN it prints nothing and exits 0
GIVEN a charter fault in the domain tree WHEN it runs with the lock held THEN it still prints the holder

Tests:
- `test_decision.py`, a new test: the held case under a broken charter; stdout parses to the record's `owner`, `row`, `pid` and `command`.
- `test_decision.py`, a new table test: no lock file, an empty lock file, a dead pid; stdout is empty and the exit code is 0.
- `HelpTests` covers the new subcommand's help with no change.
- `test_store_git.py`: `test_a_dead_holders_record_is_not_named` also asserts that `live_lock_holder` returns `None` while `lock_holder` returns the record.

Done when: `python3 -m unittest discover` passes on both tools' test folders in the worktree, and `grep -rn "_live_holder" wigley-agents/tools` prints nothing.
Commit:    one commit for the group

## Proof

Commit 3f08ea247 (ai) · proof: diff read; both files parse; the _live_holder grep prints nothing; suites wait for the test gate · concerns: the held-lock test relies on the holder command being exactly "-c ."
