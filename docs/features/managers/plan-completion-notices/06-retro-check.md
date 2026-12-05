# 06 — Retro check M54

Status: not started
Type: Task
Rung: standard · follows `check_wake_replies` (M3) in the same file; the rule is pinned
Wave: 1 · Depends on: none (waits on `messaging-rebuild` task 14 on `ai` `main`, plan.md Preconditions)
Plan: [plan.md](plan.md)

Files (ai):     modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/replies.py` · test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_replies.py` · modify `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json`
Consumes:  `Turn.kind`, `Turn.mail` (`Mail.kind`, `Mail.sender`), `_has_call(turn, name)`, `guarded_check`, `result`, `Miss` (as task 14 leaves them)
Produces:  `def check_unannounced_results(check, sources: Sources) -> CheckResult` and `M54` in `replies.py`
Decisions:
- Work in an `ai` worktree per `~/wigley-agents/WigleyRepos.md` § Commit and push; land with `wigley-push`.
- Cases: every turn with `turn.kind in ("mail", "event")` that carries a `Mail` with `kind == "result"`, or
  `kind == "worker-stopped"`. A case is a miss when the turn calls neither `tell_user` nor `ask_round`
  (`_has_call`). Grader `S+J`: the judge later decides whether the work was the user's.
- Registration: `M54 = guarded_check("M54", "tell the user in chat, unasked, when work they asked for finishes or takes a major turn", "S+J", TRANSCRIPTS, check_unannounced_results)`, appended to `CHECKS`.
- Miss detail: `took in <kind> from <sender>; no tell_user or ask_round`.
- Bump the wigley plugin's version MINOR, read from `origin/main` after a fetch.
GIVEN a mail turn carrying a result mail and no calls WHEN M54 runs THEN one miss
GIVEN the same turn with a tell_user call WHEN it runs THEN no miss
GIVEN the same turn with an ask_round call WHEN it runs THEN no miss
GIVEN a mail turn carrying only a progress mail WHEN it runs THEN it is not a case
GIVEN a user turn WHEN it runs THEN it is not a case
Tests:     rows in `CheckCasesTest.test_each_check_finds_its_miss_and_passes_its_near_miss` for M54 (miss and near miss), plus the three non-case rows, using `manager_fakes` as task 14 renames them
Done when: `python3 -m unittest discover -s wigley-ai-marketplace/plugins/wigley/scripts/retro/tests -p 'test_manager_checks_replies.py'` passes
Commit:    one commit for the group

## Proof
