# 03 — Large workflow heals a started plan

Status: done
Type: Task
Rung: standard · mirrors the Large change 01 makes in `sample-auri.json`
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files (ai): modify `wigley-ai-marketplace/plugins/wigley/auri.json` · modify `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json` · modify `wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json`
Trees:     ai@main · wigley-ai-gui@stale-plan-hold
Consumes:  `'planStarted'` and `{ not: PredicateDecl }` ← 01
Produces:  Large's `planReady` and `make` triggers in the wigley plugin's `auri.json`
Decisions:
- Work in an `ai` worktree per `~/wigley-agents/WigleyRepos.md` § Commit and push step 1: `git -C ~/Documents/ai worktree add -b stale-plan-hold ../.worktrees/ai-stale-plan-hold main` (after `git -C ~/Documents/ai fetch origin` and bringing local `main` level with origin).
- Large's `planReady` and `make` triggers change exactly as 01 changed `src/plugins/workflow/declared/fixtures/sample-auri.json`; after the edit the whole `workflows` sections of the two files are equal JSON (check with a `python3` comparison of the two sections; they were equal at plan time). Change nothing else.
- Bump the wigley plugin's version by MINOR, read from `origin/main` after the fetch, in both `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json` (both carry it, 3.42.1 at plan time). The marketplace manifest carries no version.
- Commit in the `ai` worktree. Do **not** run `wigley-push` for the `ai` worktree: its push waits until the user installs the app build carrying 01 and 02, since an older app refuses the new predicates and drops every workflow. Record the waiting worktree and branch in the Run log.

GIVEN the edited `auri.json` WHEN the app's workflows reader (with 01) reads it THEN it accepts the section — covered by `workflows-reader.test.ts`'s `Read_TheFourSamples_Pass` reading `sample-auri.json`, which equals it

Tests:     none of its own; the equality check above ties it to 01's tests
Done when: the two `workflows` sections compare equal; `python3 -m json.tool` parses the edited `auri.json`; committed in the `ai` worktree
Commit:    one commit in `ai` for the group

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `wigley-ai-marketplace/plugins/wigley/auri.json` exists with a Large workflow holding `planReady` and `make` stages | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/auri.json` at 50c487327: `workflows` ids small, medium, large, spike; Large stages include `planReady` and `make` |
| Large's `planReady` has two triggers (`turnEnded`, `planChanged`) from `featureRun`, each `when: ["idle", "planHasTasks"]`, to gain a third `when` entry | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/auri.json`: `planReady.enter` is exactly those two triggers with those `when` lists |
| Large's `make.enter` has a step trigger to append the two new triggers after | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/auri.json`: `make.enter` is `{skill: wigley:make, planFromArgs, from [primer, idle, featureRun, make, closed]}` then `{step: make, from [review, fix]}` (last entry) |
| `featureRun` is a Large group the new `from` lists can name | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/auri.json`: `groups.featureRun` = explore, interview, plan, coldRead, planReady |
| Large `stages` arrays in the `ai` file and `sample-auri.json` are equal before the edit, so mirroring 01's change makes them equal after with nothing else changed | ai@main, wigley-ai-gui@stale-plan-hold | tree | holds | `wigley-ai-marketplace/plugins/wigley/auri.json` vs `src/plugins/workflow/declared/fixtures/sample-auri.json` at HEAD 738c7abb8: Large decl equal, and the whole `workflows` section equal (python comparison) |
| `src/plugins/workflow/declared/fixtures/sample-auri.json` exists and holds Large | wigley-ai-gui@stale-plan-hold | tree | holds | read at HEAD; `src/plugins/workflow/declared/sample-workflows.ts` 10 imports it |
| 01 changes `sample-auri.json`'s Large `planReady` triggers (third `when` `{ "not": "planStarted" }`) and `make.enter` (two `featureRun`/`planStarted` triggers after the step trigger) | plan | sibling | holds | `01-plan-started-predicates.md` Decisions, `sample-auri.json` bullet |
| `'planStarted'` and `{ not: PredicateDecl }` are produced by 01 | plan | sibling | holds | `01-plan-started-predicates.md` Produces |
| `workflows-reader.test.ts` has `Read_TheFourSamples_Pass` reading `sample-auri.json` | wigley-ai-gui@stale-plan-hold | tree | holds | `src/plugins/workflow/declared/workflows-reader.test.ts` 45 reads `SAMPLE_WORKFLOWS`; `src/plugins/workflow/declared/sample-fixtures.test-support.ts` 20–21 sets it to `SAMPLE_AURI_FILE.workflows`, from `fixtures/sample-auri.json` |
| `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json` exists and carries the version to bump (plan: 3.42.1) | ai@main | tree | holds | `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json` 3: `"version": "3.42.1"` at 50c487327 and at current `origin/main` e018dad00 |
| The marketplace manifest under `wigley-ai-marketplace/.claude-plugin/` may carry a wigley version to bump | ai@main | tree | holds | `wigley-ai-marketplace/.claude-plugin/marketplace.json` is the only file there; `git grep '"version"'` finds none, so the conditional bump does not apply |
| `WigleyRepos.md` § Commit and push step 1 gives the `ai` worktree command `git -C <clone> worktree add -b <slug> ../.worktrees/ai-<slug> main` | ai@main | tree | holds | `wigley-agents/WigleyRepos.md` § Commit and push, step 1 "Worktree" |
| Local `main` in `~/Documents/ai` needs bringing level with origin before the worktree | ai@main | tree | holds | local `main` 8f2f41f82 and `origin/main` e018dad00 differ in the clone now; 50c487327 is an ancestor of `origin/main`, and neither `auri.json` nor `plugin.json` changed between them |
| `wigley-push` exists as the push route the task withholds | world | world | holds | `/Users/jonathonwigley/.local/bin/wigley-push` on PATH; `wigley-agents/WigleyRepos.md` § Commit and push names it |
| An app without `planStarted`/`not` refuses the new section and drops every workflow | wigley-ai-gui@stale-plan-hold | tree | unverifiable | not read here; the plan's root-cause trace asserts it, and 01/02 premise checks over `workflows-reader.ts` and `registry.ts` would settle it |
| `python3 -m json.tool` parses a JSON file and fails on invalid JSON | world | world | holds | Python standard library `json.tool` module |

## Proof

Commit ai 5b9804bd9 · proof: diff read: only the three files; workflows section equals sample-auri.json (python compare True); json parses · concerns: plugin version on origin/main was 3.43.0, not 3.42.1, so bumped to 3.44.0
