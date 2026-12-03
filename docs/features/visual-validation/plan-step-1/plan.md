# Visual validation, step 1 — plan

Feature: visual validation of a worker's renders (research R33, option B, step 1) · Implements: none · Ticket: none
Target: wigley-ai-gui `main`, ai `main`, new-games-prototypes `main` · Written: 2026-12-03

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

A look that a worker sends for sign-off reaches the user only with its reference beside it, after a fresh critic
compared the two. Step 1 adds no app feature. It adds hook checks, two small scripts, one capture subcommand, one lint
rule and skill text. Decision D49 holds the user's picks. Step 2 (the app's send-back tool, images on the hand-off,
the `pass_round` guard) is the stub `../step-2.md`.

## Architecture

Systems touched:

- **auri plugin hooks** (wigley-ai-gui `agent-plugin/`): the `ask_round` PreToolUse hook that research recall adds
  (`scripts/recall/hook.py`) runs a new look-check module first. A new PreCompact hook steers the compaction summary.
- **auri plugin scripts**: a new `scripts/look-critic/record.py` records each critic verdict and joins it with the
  user's later answer.
- **App source, one line**: the worker note in `src/plugins/managers/main/worker-note.ts` stops claiming that a
  manager can send a form back.
- **wigley plugin** (ai `wigley-ai-marketplace/`): `capture.py crop` in `wigley:unity-playtest`.
- **new-games-prototypes package** `com.peoplefun.unity-agent-tools`: a `widget-overlap` rule in the `pf.ui` lint.

## Preconditions

Re-run each command at make preflight.

- Research recall's hook is committed on branch `research-recall`:
  `git -C ~/Documents/.worktrees/wigley-ai-gui-research-recall log --oneline -1 -- agent-plugin/scripts/recall/hook.py`
  printed `fbaa0d74 recall hook: show matching research findings once before an ask_round form opens`. Make starts
  from `main` when recall is on `origin/main`. Else make rebases `plan/visual-validation` onto the local
  `research-recall` tip, and onto `main` once recall is pushed.
- wigley-ai-gui `origin/main` was `fa765ef8` (Release auri 1.30.0) at plan time: `git -C ~/Documents/wigley-ai-gui log --oneline -1 origin/main`.
- ai `origin/main` was `abd3bba6c` at plan time. The wigley plugin version was 3.15.0:
  `grep version ~/Documents/ai/wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json`.
- new-games-prototypes `origin/main` was `6fed1c27`, with package version 2.1.0:
  `git -C ~/Documents/dev/peoplefun/new-games-prototypes show origin/main:NewGamesPrototypes/Packages/com.peoplefun.unity-agent-tools/package.json | grep version`.
- **Pending the user's answer**: task 07's rule shape and version part are the assumed picks of Work Harness
  question 5043 (Q1 option 1, Q2 option 1). Before task 07 starts, read the answer in the chatroom thread
  `session:09a4f448`. A different pick changes task 07's Decisions and the rule id line in
  `wigley:unity-playtest` § UI visual check.

## Docs written ahead

- wigley-ai-gui `b6c8be72` on `plan/visual-validation`: `agent-plugin/skills/managing-workers/SKILL.md`,
  `agent-plugin/skills/managing-workers/look-critic.md` (new), `agent-plugin/skills/forms/SKILL.md`,
  `agent-plugin/skills/visuals/SKILL.md`, `README.md` (the PreCompact row), `docs/features/followups.md` (the R33
  follow-ups), `docs/features/visual-validation/step-2.md` (new).
- ai `f1c32a540` on `plan/visual-validation`: `wigley-ai-marketplace/plugins/wigley/skills/unity-playtest/SKILL.md`,
  `wigley-ai-marketplace/plugins/wigley/skills/unity-playtest/capture.md`,
  `wigley-ai-marketplace/plugins/wigley/skills/make/SKILL.md`,
  `wigley-ai-marketplace/plugins/wigley/skills/feature/SKILL.md`.

Both branches stay off `main` until make lands them, so the docs carry no "planned" marks.

## Mandatory Reads

- `~/Documents/wigley-ai-gui/AGENTS.md` (the app repo's rules: boundary lint, README and CHANGELOG rules, tests)
- `~/Documents/ai/wigley-ai-marketplace/AGENTS.md` (version bump, checks)
- `~/Documents/ai/wigley-agents/WigleyRepos.md` § Commit and push
- `~/Documents/dev/peoplefun/new-games-prototypes/AGENTS.md` and
  `NewGamesPrototypes/Packages/com.peoplefun.unity-agent-tools/AGENTS.md` (task 07 only)
- `~/.agents/AGENTS.local.md` § Projects (task 07 only: pool lease, `main`, no push)

## Design Overview

```
worker ask_round ──▶ PreToolUse hook scripts/recall/hook.py
                       1. looks.denial(...)   ── deny: reference gate, image sanity (task 01, wired by 06)
                       2. recall search       ── deny once per heading (recall's own)
                     ──▶ form held for the manager
manager review ──▶ critic subagent (look-critic.md) ──▶ record.py verdict (task 03) prints the attempt
               ──▶ pass_round: pass as is | recommend the send-back choice + post checklist | attempt 3: verdict in note
later          ──▶ record.py report joins verdicts with the saved round answers
compaction     ──▶ PreCompact hook prints steering text (task 02)
Unity look work ─▶ layout mock ─▶ pf.ui render + widget-overlap (07) ─▶ capture.py crop (05) ─▶ sign-off form
```

Decisions:

- The look checks share recall's one hooks.json entry. `looks.py` sits beside `hook.py` and runs before recall reads
  or writes recall's state file, so a look deny never uses up recall's one deny per form (agreed with Research Recall
  Make, chatroom 5028).
- The look checks run for every caller, subagents included. They run before recall's `agent_id` early return.
- The reference gate denies every time. The heuristic image checks (stale, uncropped) deny once per form heading,
  in their own state file. The hard image checks (missing, unreadable, blank, tiny) deny every time.
- Pixel checks read a thumbnail that macOS `sips` makes, because a pure-Python PNG decode of a phone-size render
  takes seconds. Where `sips` is absent, the pixel checks are skipped and the other checks run. No third-party code.
- The hook's timeout goes from 10 to 12 seconds. The look checks get a 2-second budget, and recall keeps its 7.
- G9 (plan review before make) is skill text only. The app half goes to step 2.
- The critic is described in the auri skill without a `wigley:` agent name (the boundary lint). The manager starts
  it on Opus.

Out of scope: everything in `../step-2.md`, and the ranked R33 follow-ups in `docs/features/followups.md`.

## File Structure

wigley-ai-gui (branch `plan/visual-validation`):

- create `agent-plugin/scripts/recall/looks.py` — the look checks (01)
- create `agent-plugin/scripts/recall/tests/test_looks.py` (01)
- modify `agent-plugin/scripts/recall/hook.py`, `agent-plugin/scripts/recall/README.md` (06)
- modify `agent-plugin/hooks/hooks.json` (02 adds PreCompact; 06 raises the ask_round timeout)
- create `agent-plugin/scripts/precompact/hook.py`, `agent-plugin/scripts/precompact/tests/__init__.py`,
  `agent-plugin/scripts/precompact/tests/test_hook.py` (02)
- create `agent-plugin/scripts/look-critic/record.py`, `agent-plugin/scripts/look-critic/tests/__init__.py`,
  `agent-plugin/scripts/look-critic/tests/test_record.py` (03)
- modify `src/plugins/managers/main/worker-note.ts`, test `src/plugins/managers/main/worker-note.test.ts` (04)
- test `src/shared/agent-plugin.test.ts` (02 adds the PreCompact row; 06 sets the ask_round row's timeout)
- modify `README.md` (06: the ask_round row's text), `CHANGELOG.md` (08)

ai (branch `plan/visual-validation`):

- modify `wigley-ai-marketplace/plugins/wigley/skills/unity-playtest/capture.py`,
  `.../unity-playtest/capturelib/media.py`, `.../unity-playtest/capturelib/commands.py`,
  `.../unity-playtest/tests/test_capture.py`, both wigley plugin manifests (05)

new-games-prototypes (`main`, under a pool lease):

- create `NewGamesPrototypes/Packages/com.peoplefun.unity-agent-tools/Editor/UiLint/Rules/WidgetOverlapRule.cs` and its
  `.meta` (Unity CLI)
- modify `.../Editor/UiLint/UiLintRuleIds.cs`, `.../Editor/UiLint/UiLint.cs`, `.../Editor/UiLint/UiLintGeometry.cs`,
  `.../Editor/Tests/UiLintGeometryRuleTests.cs`, `.../CHANGELOG.md`, `.../package.json` (07)
- modify `.agents/skills/prefab-authoring/SKILL.md`, `.agents/skills/playtesting/reference.md` (07)

Shared names: `looks.denial(hook_input: dict, state_dir: Path | None, budget_seconds: float, clock, thumbnail) -> str | None`
(01 produces, 06 consumes).

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 06 → 08

### Wave 1
- [x] [Look checks module](01-look-checks.md)
- [x] [PreCompact steering hook](02-precompact-hook.md)
- [x] [Critic verdict record](03-verdict-record.md)
- [x] [Worker note line](04-worker-note.md)
- [x] [capture.py crop](05-capture-crop.md)
- [x] [widget-overlap lint rule](07-widget-overlap-rule.md)

### Wave 2
- [x] [Wire the look checks into the ask_round hook](06-hook-wiring.md) — after 01, 02

### Wave 3
- [x] [Doc re-read and changelog](08-doc-re-read.md) — after 01–07
- [ ] [Final verification](09-final-verification.md)

## Run log

Review base: 51c1caf4

### Groups
- 01 · hard · e6d96512 · diff read: Produces present; wave 1 compile (py_compile, tsc, boundary) passed · concerns: state-file helpers duplicate recall hook.py (locality, for review); pure-Python decode of 600px test PNGs slows the suite
- 02 · standard · 923802fc · diff read: Produces present; wave 1 compile (py_compile, tsc, boundary) passed · concerns: none
- 03 · hard · e8a8eade · diff read: Produces present; wave 1 compile (py_compile, tsc, boundary) passed · concerns: look-critic.md § Recording each round disagrees with the task on agreement count, rejected classes, reviewer and skipped lines (task 08 fixes the doc)
- 04 · standard · c7c1f4bf · diff read: Produces present; wave 1 compile (py_compile, tsc, boundary) passed · concerns: send-back wording in managing-workers SKILL.md:161, forms SKILL.md:75, relay README:205 for task 08; return_round sends a form back to the user, not the worker
- 05 · standard · ca437f48a · diff read: Produces present; wave 1 compile (py_compile, tsc, boundary) passed (ai) · concerns: none
- 07 · hard · ngp 608732520e (main, unpushed) · diff read: WidgetOverlapRule and UiLintRuleIds.WidgetOverlap present, EffectiveAlpha moved; .meta from a Unity recompile; compile clean; UiLintGeometryRuleTests 94/94 · concerns: no explicit ancestor/descendant test (the loop stops at the element, content ancestors already skip it); O(n^2) per lint; CHANGELOG also names alpha 0
- 08 · standard · gui b9fa297bd, ai 602895a86 · diff read: look-critic Recording matches record.py, send-back and recall-off lines fixed, CHANGELOG Unreleased entries in; gui npm run lint and readme-coverage pass; ai check_manifests and plugin validate pass · concerns: ai check_pointers fails on ~/wigley-agents/learning/candidates/stream-g-deciding-import.md:11, outside this branch; look-critic counts a manager's return_round as rejected (matches record.py)
- 06 · standard (sonnet-medium) · e7aae3ab5 · diff read: own hook.py in scripts/look-checks/, hooks.json ask_round entry timeout 5, recall/ identical to origin/main; look-checks 10 and recall 9 unittests OK; npm lint and readme-coverage + agent-plugin tests (260) pass · concerns: looks.py state folder renamed auri-recall to auri-look-checks; README Hooks table re-padded by oxfmt
### Contract changes
### Rulings
- Review bases: wigley-ai-gui 51c1caf4 (plan/visual-validation rebased onto local main 62436bc9), ai a837e7a30 (rebased onto local main d71e1ab27), ngp origin/main 6fed1c27; research-recall is not merged yet: its branch sits on an old base and conflicts in 4 files, so wave 1 runs on main and wave 2 (06) waits for recall to land on main — origin fetch refused (SSH agent), local refs used — main agent
- tiny detail reads under 64 on its long edge (task text said 200, a slip) · group 01 · group 01
- a deny mixing every-time and once-per-heading lines still records the heading · group 01 · group 01
- HOOK_ROWS lacked the checklist bash row; added with the PreCompact row · group 02 · group 02
- a valid-JSON non-object store line counts as skipped; blank lines ignored · group 03 · group 03
- crop tests sit in a new CropTests class · group 05 · group 05
- 07: the user answered 5043 Q1 choice 1 (Warn, buttons and non-empty text) and Q2 MINOR 2.1.0 → 2.2.0, the assumed picks; worked in pool clone 1 on main a7c1fdacc2
- 07: tolerance reads UiLintOvershoot.TolerancePx rather than a literal 2f, one source for the 2 px · group 07
- 07: rules are discovered by TypeCache in UiLint.CreateRules, so no registration edit · group 07
- Review ranges after the rebase onto app main 08b4615fc: wigley-ai-gui 5c2c83b7e..HEAD (5c2c83b7e is the rebased 51c1caf4), ai a837e7a30..HEAD, ngp a7c1fdacc2..608732520e
- 06 reworked: the user unwired recall's ask_round hook (app main 12c270671, Research Recall Make 5249), so look checks get their own entry and script, agent-plugin/scripts/look-checks/ (hook.py + looks.py moved from recall/), and recall/hook.py stays as main has it; the first 06 commit 26ed36790 was dropped in the rebase onto 12c270671. The 08 doc commit's README, hooks.json and managing-workers SKILL.md hunks were also dropped in that rebase and are redone with the 06 rework
- Review ranges after the 06 rework: wigley-ai-gui 69621e37a..HEAD (69621e37a is the cold-read fixes commit after the rebase onto 12c270671), ai a837e7a30..602895a86, ngp a7c1fdacc2..608732520e
### Review rounds
- Round 1: NEEDS FIXES, 3 Important 16 Minor (report scratchpad review-13f21c75d.md). Fixes: gui 13f21c75d..df8cb19ad (f15163508, df8cb19ad) Medium (record.py classing and attempt logic); ai 602895a86..f471e3fb6 (baadee2c0, f471e3fb6) Medium (crop rect logic); ngp 608732520e..06f773922f (56ae17cd7c, 06f773922f) Low (test reorder, docs), closed by compile and UiLintGeometryRuleTests 94/94. Open items Q1-Q6 settled by Work Harness 5313 as recommended; Q4, Q6 follow-ups.
- Re-review 1 (correctness, gui 13f21c75d..df8cb19ad, ai 602895a86..f471e3fb6): NEEDS FIXES, 3 determined (sign-off wording in two skills, two test rows). Fix cycle 2: gui 0ce459bd8, ai 138752aa8. Risk Low (docs and test rows only), closed by commit and tests; no further re-review.
### Test gate
- gui (head 483d94f2f): look-checks 12, recall 9, precompact 1, look-critic 7 unittests OK; vitest readme-coverage agent-plugin worker-note managers 30 files / 696 tests, no type errors. ai (head 138752aa8): unity-playtest unittests 168 OK; check_manifests passed; claude plugin validate passed; check_pointers fails only on ~/wigley-agents/learning/candidates/stream-g-deciding-import.md:11, a file outside this run. ngp (06f773922f): compile + UiLintGeometryRuleTests 94/94 (fix range).
