# 02 — Retire the domain follow-ups docs

Status: not started
Type: Batch
Rung: standard · removes one charter field and its writer, each following the field's existing read and write paths
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-agents/tools/domains/domains.py` · test `wigley-agents/tools/domains/tests/test_domains.py`
- modify `wigley-agents/tools/decision/decision` · test `wigley-agents/tools/decision/tests/test_decision.py`
- modify `wigley-agents/tools/handoff/handoff` · test `wigley-agents/tools/handoff/tests/test_handoff.py`
- modify `wigley-agents/domains/agent-learning/domain.json`, `wigley-agents/domains/auri-engine/domain.json`, `wigley-agents/domains/automated-prototypes/domain.json`, `wigley-agents/domains/hermes/domain.json`, `wigley-agents/domains/hill-climb/domain.json`, `wigley-agents/domains/launch-and-upgrade/domain.json`, `wigley-agents/domains/managers/domain.json`, `wigley-agents/domains/ng-framework/domain.json`, `wigley-agents/domains/software-factory/domain.json`, `wigley-agents/domains/tiki-smash/domain.json`, `wigley-agents/domains/user-learning/domain.json`
- delete `wigley-agents/domains/automated-prototypes/followups.md`, `wigley-agents/domains/launch-and-upgrade/followups.md`, `wigley-agents/domains/ng-framework/followups.md`, `wigley-agents/domains/software-factory/followups.md`
Trees:     ai@mgr-retro-1216 (worktree `/Users/jonathonwigley/Documents/.worktrees/ai-intake-show-filters`)
Consumes:  none
Produces:  `Charter` without `followups`; `decision create` writing only `domain.json` and `README.md`
Decisions:
- `domains.py`: drop `followups` from `Charter`, from the charter parse and from its error list. A charter that still
  holds a `followups` key reads fine: unknown charter fields are already ignored.
- `decision`: drop `FOLLOWUPS`, the `followups` charter key and the `followups.md` file from `create`; the create
  commits two files. Keep every other line of `create` as it is.
- `handoff`: drop the `("follow-ups", charter.followups)` entry from the brief's charter lines.
- Charters: remove the `followups` key from all eleven `domain.json` files by hand, keeping each file's other keys,
  order and two-space JSON layout.
- Delete only the four `followups.md` files listed, each holding no item at plan time (plan Preconditions). The six
  docs that hold items (agent-learning, hermes, hill-climb, managers, tiki-smash, user-learning) stay until their
  managers turn the items into ranked cards.
- The READMEs of these tools were written ahead; task 06 drops their planned marks.
GIVEN a charter with a `followups` key WHEN `domains.py` loads the tree THEN it loads with no error and `Charter` has no `followups`
GIVEN `decision create x --parent managers --goal g --manager M` WHEN it runs THEN the folder holds `domain.json` and `README.md` only, and `domain.json` has no `followups`
GIVEN a domain WHEN `handoff brief` runs THEN no `follow-ups:` line prints
Tests:     update the existing cases in place: `test_domains.py` charter-field table (drop the `followups` column and the
           "followups a number" error row, add a row whose charter holds `followups` and loads), `test_decision.py`
           `test_create_writes_the_charter_readme_and_followups` (rename to `test_create_writes_the_charter_and_readme`,
           two files) and the commit-paths case near line 1581, `test_handoff.py` brief lines.
Done when: the domains, decision and handoff suites pass; `grep -rn followups wigley-agents/tools/{domains,decision,handoff}` finds only the decision tool's `--anchor` test strings (`followups:4.3`)
Commit:    one commit for the group

## Premises

## Proof
