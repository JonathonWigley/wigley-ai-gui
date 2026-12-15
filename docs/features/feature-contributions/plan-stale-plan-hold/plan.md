# Stale plan hold — plan

Feature: feature contributions · Implements: none · Ticket: none
Target: main (app repo `wigley-ai-gui`, worktree branch `stale-plan-hold`; `ai` repo `main` through its own worktree) · Written: 2026-12-15

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

A worker already approved into make resumes make on its own, and a plugin's `auri.json` that runs ahead of the
running app no longer switches every workflow off. Seen on Launch & Upgrade's worker (row c566b196) at 12:04 on
2026-12-15: its flow sat in Large's feature run, step reports of make, fix and review were refused, and an idle turn
end held its mostly ticked plan for the manager's approval again.

Root cause, traced from the worker's events:

1. At 09:41 the wigley plugin's `auri.json` (3.37.0) added `tool` triggers. The running app build's workflows reader
   refused the whole section, and the contributions registry keeps no fallback, so every declared workflow was
   unregistered until the app restarted at 11:11. The plan-ready hold and the `wigley:make` claim in that window
   were lost, leaving the flow at `plan`.
2. After the restart nothing in Large moves a feature-run flow to make except the `wigley:make` skill trigger, and
   plan ready's trigger (idle, plan read, plan has tasks) matched the started plan on the next idle turn end.

## Architecture

- `contributions` plugin (`src/plugins/contributions/main/registry.ts`): a refused section serves the plugin's last
  good strategy for that key.
- `workflow` plugin, declared workflows (`src/contracts/contributions.ts`, `src/plugins/workflow/declared/`): two new
  predicates, `planStarted` and `{ not: <predicate> }`.
- The wigley plugin's `auri.json` in the `ai` repo, Large workflow: plan ready waits on an unstarted plan; a
  feature-run flow whose plan is started enters make.

## Preconditions

- App repo: worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-stale-plan-hold`, branch
  `stale-plan-hold`, rebased on `origin/main` 062d326c5 (`git -C <worktree> log --oneline -1 origin/main`); the docs
  commit 738c7abb8 sits on top.
- `ai` repo: local `main` level with `origin/main` after a fetch; the wigley plugin's version is 3.42.1 in both
  `.claude-plugin/plugin.json` and `.codex-plugin/plugin.json`, measured at plan time, re-verify. Its `auri.json`
  `workflows` section equals `sample-auri.json`'s, measured at plan time, re-verify.
- `NAMED_PREDICATES` in `src/contracts/contributions.ts` is `idle, busy, planRead, planHasTasks, planOpen`; `holds()`
  in `src/plugins/workflow/declared/triggers.ts` is the only predicate evaluator (`allHold` callers: triggers,
  `actions.ts`, `build-page.ts`) — `grep -n "allHold\|holds(" src/plugins/workflow/declared/*.ts`.
- Large in `wigley-ai-marketplace/plugins/wigley/auri.json`: `planReady` enters on `turnEnded` and `planChanged` from
  `featureRun` when `idle, planHasTasks`; `make` enters on the `wigley:make` skill and on step `make` from
  `review, fix`; `featureRun` is `explore, interview, plan, coldRead, planReady`.

## Docs written ahead

Commit 738c7abb8 on `stale-plan-hold`:

- `docs/features/feature-contributions/design.md` — § Validation (last good), the predicate table, the Large example's
  plan ready and make triggers, § The plan capability's plan predicates, the `PredicateDecl` type.
- `agent-plugin/skills/writing-auri-json/SKILL.md` — the Predicates line.

## Mandatory Reads

- `AGENTS.md` (app repo root), whole.
- `~/wigley-agents/WigleyRepos.md` § Commit and push, for task 03's worktree and push.

## Design Overview

```
plugin auri.json scan
  └─ registry.evaluate(key)
       ├─ reader accepts  → serve it, remember it as last good (plugin, key)
       ├─ reader refuses  → problem + serve last good when held
       ├─ file loads none → file problem + serve each key's last good when held
       └─ section absent / plugin gone → drop last good

Large flow in featureRun, plan read
  ├─ no box ticked, idle, tasks → planReady (held for a manager)
  └─ a box ticked              → make   (on planChanged or turnEnded)
```

Decisions:

- Keep the last good copy on a refused section (form 1, user). It also covers a file that loads no section
  (unreadable, not JSON, wrong version), the sibling case of the same skew (decided alone: fix every sibling).
- A last good copy is keyed by plugin name and feature key, held in memory for the app run; it ends when the plugin
  leaves the scan or its file loads with the section left out.
- The refused section's problem keeps its reasons and adds one last line, `<plugin>: <key>: serving the last good copy`
  (decided alone: the user still sees why, and that the old copy runs).
- `planStarted` holds when the read plan has a ticked box (`checked > 0`); `{ not: <predicate> }` inverts any
  predicate as it stands, nesting allowed (form 2, user).
- Large: plan ready's two triggers add `{ "not": "planStarted" }`; make adds `turnEnded` and `planChanged` triggers
  from `featureRun` when `planStarted`, no `idle` (form 2, user). Leaving a held plan ready for make ends the review
  record (`reviewAfterFold` ends a record whose stage the flow left).
- The `ai` repo change is committed but its push waits until the user installs the app build carrying task 01: an app
  without `planStarted` and last good would refuse the new section and drop every workflow, which is this bug
  (decided alone).

Out of scope: a minimum app version in `auri.json`; loosening make's step trigger (form 2 picked the started-plan
route alone).

## File Structure

App repo, modified:

- `src/contracts/contributions.ts` — `NAMED_PREDICATES` gains `planStarted`; `PredicateDecl` gains `{ not: PredicateDecl }`.
- `src/plugins/workflow/declared/workflows-reader.ts` — `checkPredicates` accepts both, recursing into `not`.
- `src/plugins/workflow/declared/triggers.ts` — `holds()` evaluates both.
- `src/plugins/workflow/declared/uses-plan.ts` — `hasPlanPredicate` counts `planStarted` and a `not` of a plan predicate.
- `src/plugins/workflow/declared/fixtures/sample-auri.json` — Large as the `ai` repo's will be.
- `src/shared/contributions-schema.ts` — the `auri.json` editor schema's `PREDICATE` gains the `not` branch.
- `src/plugins/contributions/main/registry.ts` — last good strategies.
- Tests beside each.

`ai` repo, modified: `wigley-ai-marketplace/plugins/wigley/auri.json`, `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json`,
`wigley-ai-marketplace/plugins/wigley/.codex-plugin/plugin.json`.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 03 → 04

### Wave 1
- [x] [Plan-started and not predicates](01-plan-started-predicates.md)
- [x] [Last good contributions](02-last-good-contributions.md)

### Wave 2
- [x] [Large workflow heals a started plan](03-large-started-plan.md) — after 01

### Wave 3
- [x] [Doc re-read](04-doc-re-read.md) — after 01, 02, 03

### Wave 4
- [x] [Final verification](05-final-verification.md) — after 04

## Run log

Review base: 9377d3a34

### Groups
- 01 · hard · 9606c420f · diff read: Produces planStarted and { not } present in contributions.ts; wave typecheck passes; implementer's filtered Vitest (src/plugins/workflow, plugin-types) 1732 pass · concerns: plugin-types.test.ts carries a hand-written mini schema matcher (no JSON Schema validator in the repo); formatting checked by eye
- 02 · hard · 121ae9973 · diff read: Registry interface unchanged, four evaluate cases as decided; wave typecheck passes · concerns: a feature disposed and registered again (plugin reload) loses its last good copy; two sources sharing a plugin name share one entry
- 03 · standard · ai 5b9804bd9 · diff read: only the three files; workflows section equals sample-auri.json (python compare True); json parses · concerns: plugin version on origin/main was 3.43.0, not 3.42.1, so bumped to 3.44.0
- 04 · standard · b85b5533c · diff read: each changed line checked against registry.ts and workflows-reader.ts · concerns: design.md's last good end sentence lost an 'or' between 'leaves the scan' and 'its file loads' — for the review
- 05 · main agent · 9b693d0f3 · test gate passed at Medium (typecheck, lint, whole npm test 25549, relay unittest); live checks dropped: the dev app scans installed plugins only, and the other two are pinned by tests · concerns: none
### Contract changes
### Rulings
- auri.schema.json is generated at run time by writePluginTypes (no committed copy; git ls-files finds none), so 01 regenerates nothing: the test compares the written file with auriFileSchema — task 01's 'regenerate the committed schema' line is moot — costs nothing if wrong, the test would show it · main agent
- 01's implementer may run Vitest filtered to src/plugins/workflow and plugin-types.test.ts: the sample Large change moves rows across suites only a run finds, and Vitest holds no editor — costs a test run repeated at the gate · main agent
- start.test.ts PLAN unticked with STARTED_PLAN for the make row; sample-large stage coverage runs each source at 0 and 2 ticked — keeps plan ready and the new make triggers covered — a missed moved row would show at the gate · group 01 · group 01
- reader call moved into a static readSection helper; last good line appended in evaluate, not sectionMessage — style only · group 02 · group 02
- ai commit waits unpushed in worktree /Users/jonathonwigley/Documents/.worktrees/ai-stale-plan-hold, branch stale-plan-hold, until the user installs the app build carrying 01 and 02 · group 03 · group 03
- finding 1 (make's featureRun triggers have no idle) left as the user chose in form 2: a started plan belongs in make whether or not the turn is busy; a busy row pins it — costs a mid-turn Make label if a feature run edits a started plan · main agent
### Review rounds
- implementation review · b9aed97e0 · NEEDS FIXES (2 Important, 4 Minor; wigley repo: every recommendation taken)
- fix range b9aed97e0..72db024a3 · risk Medium (registry behaviour moves: last good store survives dispose) · re-review correctness
- re-review (correctness) · 72db024a3 · NEEDS FIXES (1 Important: the re-register test row passes on pre-fix code; determined, test-only)
- fix range 72db024a3..9b693d0f3 · risk Low (test rows only) · closed on commit and compile
### Test gate
- known: npm run lint's oxfmt --check fails on agent-plugin/scripts/relay/README.md, unchanged by this run (from 0ffd2deb7 on main); oxlint shows no error in the run's files
- Medium · 9b693d0f3 · npm run typecheck, npm run lint, whole npm test (25549 passed), relay unittest (121, 3 skipped): all pass; the relay README format failure fixed in 0e2d2f957

## Hand-off

Cold read gaps, each closed in the task documents:

- 01: the editor schema (`contributions-schema.ts`, pinned by `plugin-types.test.ts`) gains the `not` branch; the review-record row moved to `stage-reviews.test.ts`; `start.test.ts` and every other suite reading the sample Large are covered by running all of `src/plugins/workflow`; `holds()` takes `not` before its unread-plan return; `hasPlanPredicate` recurses into `not`; extra rows for nested `not` and `counterRose`.
- 02: rows added for a throwing reader, source order across two plugins, and a plugin that returns refused; the stored `source` is served even after the plugin's root changed.
- 03: the Codex `plugin.json` gets the same MINOR bump; the marketplace manifest has no version; the stale `ai` sha is dropped; the equality check covers the whole `workflows` section.
- 05: no live check, since the dev app scans installed plugins only; a Rung line added; moved to wave 4 after 04.

Decided notices not yet sent:

- The last good copy also covers a file that loads no sections (not JSON, unreadable): the same skew, so the sibling is fixed too.
- A refused section's problem keeps its reasons and adds a last line saying the last good copy is served.
- The `ai` repo's commit waits unpushed until the user installs the app build carrying 01 and 02, since an older app would refuse the new predicates and drop every workflow.
