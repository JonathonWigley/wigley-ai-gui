# 02 — Retire the domain follow-ups docs

Status: done
Type: Batch
Rung: standard · removes one charter field and its writer, each following the field's existing read and write paths
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (ai):
- modify `wigley-agents/tools/domains/domains.py` · test `wigley-agents/tools/domains/tests/test_domains.py`
- modify `wigley-agents/tools/decision/decision` · test `wigley-agents/tools/decision/tests/test_decision.py`
- modify `wigley-agents/tools/handoff/handoff` · test `wigley-agents/tools/handoff/tests/test_handoff.py` · modify `wigley-agents/tools/handoff/README.md`
- modify `wigley-agents/domains/software-factory/README.md`, `wigley-agents/domains/ng-framework/README.md`
- modify `wigley-agents/domains/agent-learning/domain.json`, `wigley-agents/domains/auri-engine/domain.json`, `wigley-agents/domains/automated-prototypes/domain.json`, `wigley-agents/domains/hermes/domain.json`, `wigley-agents/domains/hill-climb/domain.json`, `wigley-agents/domains/launch-and-upgrade/domain.json`, `wigley-agents/domains/managers/domain.json`, `wigley-agents/domains/ng-framework/domain.json`, `wigley-agents/domains/software-factory/domain.json`, `wigley-agents/domains/tiki-smash/domain.json`, `wigley-agents/domains/user-learning/domain.json`
- delete `wigley-agents/domains/automated-prototypes/followups.md`, `wigley-agents/domains/launch-and-upgrade/followups.md`, `wigley-agents/domains/ng-framework/followups.md`, `wigley-agents/domains/software-factory/followups.md`
Trees:     ai@mgr-retro-1216 (worktree `/Users/jonathonwigley/Documents/.worktrees/ai-intake-show-filters`) · wigley-ai-gui@mgr-retro-1216 (read only: `agent-plugin/rules/manager.md` § Follow-ups, which the READMEs cite)
Consumes:  none
Produces:  `Charter` without `followups`; `decision create` writing only `domain.json` and `README.md`
Decisions:
- `domains.py`: drop `followups` from `Charter`, from the charter parse and from its error list. A charter that still
  holds a `followups` key reads fine: unknown charter fields are already ignored.
- `decision`: drop `FOLLOWUPS`, the `followups` charter key and the `followups.md` file from `create`; the create
  commits two files. The `create` subparser's help (near line 1355) becomes "make a new domain: its charter and
  README, committed and pushed". Keep every other line of `create` as it is.
- `handoff`: drop the `("follow-ups", charter.followups)` entry from the brief's charter lines, and "follow-ups" from
  the Charter row of `tools/handoff/README.md` (line 46).
- Domain READMEs whose doc is deleted: replace the `## Execution order` section of `software-factory` and
  `ng-framework` with one line: the domain's open follow-up cards in its intake ledger, in rank order, are its
  execution order (the manager rules, Follow-ups). `ng-framework` keeps its sentence that the project's own items stay
  in the project's `docs/features/followups.md`, and drops the sentence about the retro check reading this path (that
  check belongs to the Agent Learning manager and is in its relay list). Each README's contents line for the section
  follows.
- `auri-engine`'s `followups` key held two project pointers; its README's Execution order already names both files,
  so dropping the key loses nothing.
- Charters: remove the `followups` key from all eleven `domain.json` files by hand, keeping each file's other keys,
  order and two-space JSON layout.
- Delete only the four `followups.md` files listed, each holding no item at plan time (plan Preconditions). The six
  docs that hold items (agent-learning, hermes, hill-climb, managers, tiki-smash, user-learning) stay until their
  managers turn the items into ranked cards.
- The READMEs of these tools were written ahead; task 06 drops their planned marks.
GIVEN a charter with a `followups` key WHEN `domains.py` loads the tree THEN it loads with no error and `Charter` has no `followups`
GIVEN `decision create x --parent managers --goal g --manager M` WHEN it runs THEN the folder holds `domain.json` and `README.md` only, and `domain.json` has no `followups`
GIVEN a domain WHEN `handoff brief` runs THEN no `follow-ups:` line prints
Tests:     update the existing cases in place: `test_domains.py` charter-field table (drop the `followups` column, and the
           `followups` key from the inputs of the `all_null`, "string followups" and "every field set" rows, and the
           "followups a number" error row, add a row whose charter holds `"followups": 3` and loads with no error), `test_decision.py`
           `test_create_writes_the_charter_readme_and_followups` (rename to `test_create_writes_the_charter_and_readme`,
           two files) and the commit-paths case near line 1581, `test_handoff.py` brief lines.
Done when: the domains, decision and handoff suites pass; `grep -n -e followups -e follow-ups` over the code files
           `domains.py`, `decision` and `handoff` finds no charter-field or `create` use; in the tests it finds only the
           `--anchor` strings (`followups:4.3`), the new loads-with-the-key row, and the charter fixtures that keep the
           key on purpose (`test_decision.py` near line 1530, `test_handoff.py` near lines 265 and 462).
           `tools/decision/README.md` line 94 is task 06's.
Commit:    one commit for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `Charter` has a `followups` field | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/domains/domains.py` 35 `followups: tuple[str, ...]` |
| the charter parse reads `followups` and its error list has a `followups` error | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/domains/domains.py` 148–154 (`followups must be a path or a list of paths`), 173 `followups=tuple(followups)` |
| unknown charter fields are already ignored, so a charter that keeps `followups` loads | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/domains/domains.py` 120–176: every field read with `data.get`, no unknown-key check; `wigley-agents/tools/domains/tests/test_domains.py` 72–75 "every field set" row carries `"unknown": 1` and loads |
| `decision` has `FOLLOWUPS`, a `followups` charter key and a `followups.md` file in `create` | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/decision/decision` 44, 1046, 1054–1058 (`new_domain_files`), 1090–1091 (commit paths and file label) |
| `create` commits three files today, so dropping one leaves `domain.json` and `README.md` | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/decision/decision` 1090 `(CHARTER, DOMAIN_README, FOLLOWUPS)` |
| the `create` subparser's help sits near line 1355 and names follow-ups | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/decision/decision` 1354–1356 `help="make a new domain: its charter, README and follow-ups, committed and pushed"` |
| `decision create x --parent managers --goal g --manager M` is the command's shape | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/decision/decision` 1357–1361: positional domain, required `--parent`, `--goal`, `--manager` |
| `handoff` brief's charter lines hold `("follow-ups", charter.followups)` | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/handoff/handoff` 190–192 (`charter_lines`) |
| `tools/handoff/README.md` line 46 Charter row names "follow-ups" | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/handoff/README.md` 46 |
| `software-factory` and `ng-framework` READMEs each have a `## Execution order` section on `followups.md` and a contents line for it | ai@mgr-retro-1216 | tree | holds | `wigley-agents/domains/software-factory/README.md` 8 (contents), 43–46; `wigley-agents/domains/ng-framework/README.md` 10 (contents), 66–73 |
| `ng-framework`'s section holds a sentence keeping project items in the project's `docs/features/followups.md` and a sentence on the retro check reading this path | ai@mgr-retro-1216 | tree | holds | `wigley-agents/domains/ng-framework/README.md` 69–71 (project's `docs/features/followups.md`), 71–73 (retro's follow-up check reads this path) |
| the retro check that reads the path belongs to Agent Learning and is relayed, not edited | plan | sibling | holds | `plan.md` Out of scope: the retro check scripts, owned by the Agent Learning manager, relayed in the result; the reader is `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/intake.py` 112 `charter.get("followups")` |
| "the manager rules, Follow-ups" is a section the new README line can cite | wigley-ai-gui@mgr-retro-1216 | tree | holds | the app tree at 8d9c62fa9 holds it, now named on the task's `Trees:` line (`agent-plugin/rules/manager.md` 831 `## Follow-ups`, 841 "each domain's open `follow-up` cards, in `rank` order"), so adding that tree settles it |
| `auri-engine`'s `followups` key holds two project pointers and its README's Execution order names both files | ai@mgr-retro-1216 | tree | holds | `wigley-agents/domains/auri-engine/domain.json` 8; `wigley-agents/domains/auri-engine/README.md` 39–47 names `wigley-harness/docs/features/followups/README.md` and `docs/features/followups.md` in `wigley-ai-gui` |
| eleven `domain.json` files, exactly the ones listed, each hold a `followups` key in two-space JSON | ai@mgr-retro-1216 | tree | holds | `wigley-agents/domains/*/domain.json`: the eleven listed and no others; `followups` is the last key in each, so its removal also drops the trailing comma on the line before |
| the four listed `followups.md` exist and hold no item | ai@mgr-retro-1216 | tree | holds | `wigley-agents/domains/{automated-prototypes,launch-and-upgrade,ng-framework,software-factory}/followups.md`: `grep -c '^- '` is 0 at 33420d295 and in `~/wigley-agents` |
| six docs hold items (agent-learning, hermes, hill-climb, managers, tiki-smash, user-learning) | ai@mgr-retro-1216 | tree | holds | `wigley-agents/domains/*/followups.md` item counts 4, 4, 22, 1, 1, 1, matching `plan.md` Decisions |
| the READMEs of these tools were written ahead and task 06 drops their planned marks | plan | sibling | holds | `06-doc-re-read.md` Files (ai) lists `tools/decision/README.md` and `tools/domains/README.md`; `wigley-agents/tools/decision/README.md` 94 carries the planned mark; `tools/handoff/README.md` carries no mark and is this task's own edit |
| `test_domains.py` charter-field table has a `followups` column and a "followups a number" error row | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/domains/tests/test_domains.py` 66–90 (column; input keys at 66, 69, 73), 119 (error row) |
| `test_decision.py` has `test_create_writes_the_charter_readme_and_followups` | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/decision/tests/test_decision.py` 1991–2021 |
| a create commit-paths case near line 1581 | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/decision/tests/test_decision.py` 1567–1584 `test_create_commits_and_pushes`, 1581 lists the three paths |
| `test_handoff.py` brief lines print `follow-ups:` | ai@mgr-retro-1216 | tree | holds | `wigley-agents/tools/handoff/tests/test_handoff.py` 308 (`test_full_brief_sections_and_lines`), 470 (`test_charter_names_parent_and_aliases`) |
| Done when: grep in the code files finds no charter-field or `create` use once the edits land | ai@mgr-retro-1216 | tree | holds | `git grep` over `wigley-agents/tools/{domains,decision,handoff}` at 33420d295: code hits are only `domains.py` 35, 148–154, 173; `decision` 44, 1046, 1054–1058, 1090–1091, 1355; `handoff` 192, all named by the Decisions |
| Done when: test hits left are only the `--anchor` strings, the new row and the fixtures at `test_decision.py` ~1530 and `test_handoff.py` ~265 and ~462 | ai@mgr-retro-1216 | tree | holds | anchors at `wigley-agents/tools/decision/tests/test_decision.py` 440, 785, 802 (`followups:4.3`); fixtures at 1530, `wigley-agents/tools/handoff/tests/test_handoff.py` 265, 462; the 1994–2018 and 1581 hits go with the named test edits. Holds only if "drop the `followups` column" also removes the key from the `test_domains.py` inputs at 66 (`all_null`), 69 ("string followups" row) and 73 ("every field set" row) |
| `tools/decision/README.md` line 94 is task 06's | plan | sibling | holds | `06-doc-re-read.md` Files (ai) lists `wigley-agents/tools/decision/README.md`; line 94 holds the planned mark naming `followups.md` and the `followups` field |

## Proof

Commit 09ff2914f · proof: diff read: Charter drops followups, create writes two files, brief drops follow-ups line, 11 charters edited, 4 empty docs deleted; py parse ok; tests at the gate · concerns: tests unrun by the implementer
