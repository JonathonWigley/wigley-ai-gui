# 06 — Retro check M54

Status: done
Type: Task
Rung: standard · follows `check_wake_replies` (M3) in the same file; the rule is pinned
Wave: 1 · Depends on: none in this plan (external: `messaging-rebuild` task 14 on `ai` `main`, plan.md Preconditions — when its grep prints nothing, make skips this task, leaves its box open and runs the rest)
Plan: [plan.md](plan.md)

Files (ai):     modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/replies.py` · modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_facts.py` (docstring) · test `wigley-ai-marketplace/plugins/wigley/scripts/retro/tests/test_manager_checks_replies.py` · modify `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json` · modify `wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json`
Consumes:  `Turn.kind`, `Turn.mail` (`Mail.kind`, `Mail.sender`), `_has_call(turn, name)`, `guarded_check`, `result`, `Miss` (as task 14 leaves them)
Produces:  `def check_unannounced_results(check, sources: Sources) -> CheckResult` and `M54` in `replies.py`
Decisions:
- Work in an `ai` worktree per `~/wigley-agents/WigleyRepos.md` § Commit and push; land with `wigley-push`.
- Cases: every turn with `turn.kind in ("mail", "event")` that carries a `Mail` with `kind == "result"`, or
  `kind == "worker-stopped"`. A case is a miss when the turn calls neither `tell_user` nor `ask_round`
  (`_has_call`). One case per turn, however many result or stop blocks it carries. A prompt that leads mail in with the
  user's own text is a `user` turn and no case. `worker-ended` and `worker-stalled` stay out, matching task 03's
  runtime pair (one truth): `worker-ended` follows every close the manager makes. Grader `S+J`: the judge later decides
  whether the work was the user's, so a miss shows as status `candidate`.
- Docstrings: `replies.py`'s module docstring and `manager_facts.py`'s check-id lines name `M54`.
  `tests/test_manager_facts_real.py` needs no row (it has no completeness test).
- Registration: `M54 = guarded_check("M54", "tell the user in chat, unasked, when work they asked for finishes or takes a major turn", "S+J", TRANSCRIPTS, check_unannounced_results)`, appended to `CHECKS`.
- Miss detail: `took in <kind> from <sender>; no tell_user or ask_round`.
- Bump the wigley plugin's version MINOR in both manifests, read from `origin/main` after a fetch.
GIVEN a mail turn carrying a result mail and no calls WHEN M54 runs THEN `("candidate", 1)`
GIVEN a mail turn carrying a result mail and a progress mail and no calls WHEN M54 runs THEN `("candidate", 1)`
GIVEN an event turn carrying a `worker-stopped` event and no calls WHEN M54 runs THEN `("candidate", 1)`
GIVEN a user turn whose prompt leads in a result mail with the user's text WHEN it runs THEN it is not a case
GIVEN the same turn with a tell_user call WHEN it runs THEN no miss
GIVEN the same turn with an ask_round call WHEN it runs THEN no miss
GIVEN a mail turn carrying only a progress mail WHEN it runs THEN it is not a case
GIVEN a user turn WHEN it runs THEN it is not a case
Tests:     rows in `CheckCasesTest.test_each_check_finds_its_miss_and_passes_its_near_miss` for M54 (the miss rows and the two near misses), plus the non-case rows, using `manager_fakes` as task 14 renames them
Done when: from `wigley-ai-marketplace`, `(cd plugins/wigley/scripts/retro && python3 -m unittest discover -s tests -t .)` passes, and the manifest checks `ai`'s `AGENTS.md` names (`check_manifests.py`, and with `--against origin/main`) pass
Commit:    one commit for the group

## Proof

Commit ai dfec42d80 · proof: diff read: check_unannounced_results and M54 in replies.py, CHECKS appended, docstrings, manifests bumped; py_compile passed · concerns: branch already held messaging-rebuild's unpushed 3.22.0, bumped to 3.23.0; lands after messaging-rebuild
