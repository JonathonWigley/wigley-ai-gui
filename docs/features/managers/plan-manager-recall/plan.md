# Manager recall — plan

Feature: managers · Implements: none · Ticket: none · Card: auri-engine/I137
Target: wigley-ai-gui `main` (branch `manager-recall`) · ai `main` (branch `manager-recall`) · Written: 2026-12-16

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

Four app mechanisms that put the user's decisions and the manager's own duties in front of a manager at the moment they
apply, in this rank order, each its own commit:

1. After each compaction of a manager session, the app sends the manager its decisions in force for each domain.
2. The form hand-off message lists, per item, the decisions in force that bear on it.
3. The agent guard nudges a manager once per turn past six lookups (reads, greps, searches).
4. Under a finished worker's result, the app lists the manager's stale open cards beside the follow-ups block.

Evidence for why: `/private/tmp/claude-scratch/manager-miss-evidence.md` §§ 2, 5, 6.

## Architecture

Systems touched:

- `ai` repo, `wigley-agents/tools/`: the `decision` CLI gains `search`; `research`'s word ranking moves to a shared
  module both tools import.
- App `managers` plugin (main): a new decision-pins module, a decisions hand-off section, the agent guard's lookup
  count, the stale-cards block in the result hold, two settings.
- App `forms` plugin (main) and `src/contracts/presenter-route.ts`: a presenter route may carry async hand-off
  sections.
- App `mailbox` plugin: one new event kind, `decisions-pinned`.
- App `agent-plugin/`: the agent-guard hook script and `hooks.json`.

## Preconditions

- App worktree `/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-manager-recall` on branch `manager-recall`,
  based on `a103d608a` = `origin/main` at plan time. The peer branch `wake-triage` (Scripted Manager Wakes, row
  5ded1900) holds 5 unlanded commits `72cfdf477..353428eaa` on `a103d608a`, in review at plan time. They change
  `mailbox/main/policy.ts` (`worker-stalled` delivery) and wire `review-reminder.ts`'s `isBusy` in managers
  `start.ts`, beside this plan's lines. Before the first task: when `git merge-base --is-ancestor wake-triage
  origin/main` passes, rebase `manager-recall` onto `origin/main`; else rebase it onto the local `wake-triage` tip
  (managers/D27) and rebase onto `origin/main` again before landing.
- ai worktree `/Users/jonathonwigley/Documents/.worktrees/ai-manager-recall` on branch `manager-recall`, tip
  `1e048f2c3`, parent `068bba7d6` = `origin/main` at plan time.
- App worktree `node_modules` is a symlink to the clone's (`ls -l node_modules`).
- `decision show <domain> --brief` output measured at plan time: auri-engine 22,357 chars, software-factory 31,526,
  managers 17,743 (re-verify). Claude Code caps a hook's added context at 10,000 characters
  (code.claude.com/docs/en/hooks, "capped at 10,000 characters", read 2026-12-16), so the decisions cannot go through
  a SessionStart hook.

## Docs written ahead

- App `c3d6742d9`: `agent-plugin/rules/manager.md` (intent lookup line, § A form hand-off Decisions block and step 3,
  § Decisions the user made step 1, § Standing instructions compaction line, § Follow-ups step 1, § Duties chase line),
  `docs/features/managers/design.md` (Decisions after a compaction, Decisions in the hand-off, agent guard lookup mode),
  `docs/features/worker-stop-gates/design.md` (Stale cards), `docs/features/mailbox/design.md` (`decisions-pinned`).
- ai `1e048f2c3`: `wigley-agents/tools/decision/README.md` (`decision search` row).

Each marks its mechanism "planned in `manager-recall`, not built yet"; task 07 drops each mark.

## Mandatory Reads

- App: `AGENTS.md` (whole), `DESIGN.md` only if a task draws UI (none does), `agent-plugin/rules/manager.md` §§ named
  above, `docs/features/managers/design.md`, `docs/features/mailbox/design.md` § Delivery.
- ai: `wigley-agents/WigleyRepos.md`, `wigley-agents/tools/decision/README.md`, `wigley-agents/tools/research/README.md`,
  `wigley-agents/tools/store-git/README.md` (the shared-module pattern).

## Design Overview

```
compaction ends (chat.agentEvent compactionEnded, outcome done)
  -> managers decision-pins: blocks "Decisions in force (<domain>)" from `decision show <domain> --brief`
  -> mailbox event `decisions-pinned` (next-turn; important while the row's turn runs) -> manager

worker form held for a manager (forms heldRound)
  -> presenter route sections (managers registers "Decisions:")
       per item: cited decision ids + `decision search <domain> <item words> --limit 3 --json`
  -> handOffText: Items, Research, Decisions, Images, Looks, hook lines, Next

manager main-agent lookup call (Read/Grep/Glob/WebSearch/WebFetch, Bash lookup program)
  -> agent-guard hook.py mode lookup / bash -> managers.agentGuard counts per turn
  -> 7th lookup (lookupNudgeAfter 6): {nudge} -> PreToolUse additionalContext, call runs

worker result released to manager (result-hold)
  -> one fresh cards read -> "Follow-ups not started:" then "Stale cards:" (staleCardHours 24)
```

Decisions (settled; the user's pick in form 1797461882-5769a2ab is marked):

- Decisions after compaction go as a mailbox event, not a hook: the hook cap is 10,000 characters and one domain's
  block is past it. Delivery is `next-turn`; the send sets `important` while the row's turn runs, so a compaction
  inside a turn reaches that turn. The kind is process-scoped like `standing-changed`.
- The app reads the blocks through the existing domain block source (`createDomainBlocks`), refreshed where the
  standing instructions refresh. The domains are the app's own `realDomainsOf(rowId)`, the same list
  `decision domain --session` prints.
- Matching decisions to items: `decision search` in the decision CLI, ranked as `research search` ranks (user's pick).
  The ranking moves to a shared `tools/word-search/word_search.py` so both tools hold one copy.
- The hand-off seam is the presenter route: `PresenterRoute.sections`, async, each with a deadline in forms. Forms
  gains no dependency on managers.
- Lookup nudge: counted in the app per real manager per turn; nudge text added as `additionalContext`; the call runs.
  The threshold is the managers setting `lookupNudgeAfter` (default 6, 0 off).
- Stale cards: from the same cards read as the follow-ups block; threshold is the managers setting `staleCardHours`
  (default 24, 0 off).

Out of scope:

- The PreCompact steering keeping decision ids (evidence § 5 option): the post-compaction event supersedes it.
- The manager-check fixes in the evidence file (M7, M19b, M21, M33 labelling, X3, M49): software-factory's checks.
- A paused parent card (evidence § 2, I12): no ledger field holds it.

## File Structure

Existing files modified (app): `src/plugins/managers/main/start.ts`, `src/plugins/managers/manifest.ts`,
`src/plugins/managers/main/agent-guard.ts`, `src/plugins/managers/main/result-hold.ts`,
`src/plugins/managers/main/intake-state.ts`, `src/plugins/managers/contract.ts`, `src/plugins/mailbox/contract.ts`,
`src/plugins/mailbox/main/policy.ts`, `src/contracts/presenter-route.ts`, `src/plugins/forms/main/review.ts`,
`agent-plugin/scripts/agent-guard/hook.py`, `agent-plugin/hooks/hooks.json`, `README.md`, `CHANGELOG.md`.

New files (app):

- `src/plugins/managers/main/decision-pins.ts`: the `DECISIONS_IN_FORCE` domain block source and the post-compaction
  sender. Its own module, as `standing-notes.ts` is, since it has its own trigger and state.
- `src/plugins/managers/main/decision-section.ts`: the managers presenter section that runs `decision search`.

Existing files modified (ai): `wigley-agents/tools/research/research`, `wigley-agents/tools/decision/decision`,
their tests and READMEs. New: `wigley-agents/tools/word-search/word_search.py`, its `README.md` and `tests/`.

Shared names (more than one task uses them):

- Mailbox kind `'decisions-pinned'`, data `{ kind: 'decisions-pinned'; domains: readonly string[] }` (02).
- `PresenterSection` and `HandOffItem` in `src/contracts/presenter-route.ts` (03 produces, 04 consumes).
- CLI `decision search <domain> <words>… [--limit <n>] [--brief | --json]` (01 produces, 04 consumes).

Boundary rules: forms never imports managers. The app names no user path (`npm run lint:boundary`).

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 02 → 04 → 05 → 06 → 07

### Wave 1
- [x] [decision search and the shared word ranking](01-decision-search.md)
- [x] [Decisions re-pinned after a compaction](02-decision-pins.md)
- [x] [Presenter route hand-off sections](03-handoff-sections.md)

### Wave 2
- [x] [Decisions block in the form hand-off](04-decision-section.md) — after 01, 02, 03

### Wave 3
- [x] [Lookup nudge in the agent guard](05-lookup-nudge.md) — after 04

### Wave 4
- [x] [Stale cards under a result](06-stale-cards.md) — after 05

### Wave 5
- [x] [Doc re-read, README and changelog](07-doc-re-read.md) — after 01–06
- [ ] [Final verification](08-final-verification.md)

## Run log

Review base: 06ea25f9d

### Groups
- 01 · hard · ai 64b1e4b51 · diff read: Produces present (search subcommand, word_search names); research --help and a live decision search over managers run; tests written, run at the test gate · concerns: research now imports word_search at module load, so hook fails if tools/word-search is missing (README lines 22/144 promise hook needs no shared module); verify-gates.py names still resolve
- 02 · deep · app 41accf800 · diff read: Produces present (decision-pins.ts, send-event important, decisions-pinned kind and policy); wave 1 typecheck passed; tests run at the test gate · concerns: chat.turnStarted also fires for an app compaction of an idle manager, so the pin goes out important; mailbox design.md § Delivery's process-start drop list lacks decisions-pinned; start.test lines() filter keeps the decisions-in-force changed line; a domain read as empty gets the not-read line
- 03 · deep · app 4e0f60ba2 · diff read: HandOffItem, PresenterSection, PresenterRoute.sections present in presenter-route.ts; wave 1 typecheck passed; tests run at the test gate · concerns: a section rejecting after its hold ended still logs skipped (withinDeadline has no cancel); a sibling section may log its abort error rather than timed out; AGENTS.md presenter route entry and managers design.md line 1185 now stale (task 07)
- 04 · deep · app fe4948794 · diff read: createDecisionSection present in decision-section.ts, route returns sections: [decisionSection]; wave 2 typecheck passed after the rebase; tests run at the test gate · concerns: pool limit of 6 untested; other managers tests driving a before-user hold now run decision show unscripted on FakeProcesses and may log; formatting not checked (lint:fix at the gate); AGENTS.md managers/main architecture list lacks decision-section.ts (task 07); createDecisionSection comment runs five lines
- 05 · hard · app 82606860d · diff read: AgentGuard {handler, turnStarted, forget}, LOOKUP_NUDGE, lookupNudgeAfter setting present; wave 3 typecheck passed; agent-guard unittest passed (10); TS tests at the test gate · concerns: relay/README.md agent-guard section, managers design.md ~1014 and README.md hook table now stale (task 07); GUARDED_WORDS now matches common words anywhere in a Bash line, a round trip each (accepted cost)
- 06 · hard · app fa071af8f · diff read: Initiative.when/due, staleCards, staleCardHours present; wave 4 typecheck passed; tests at the test gate · concerns: worker-stop-gates design.md 261 still marks Stale cards planned (task 07); demo-steps has one Initiative builder, not two; start.test ledgerItem builds item JSON, not an Initiative
- 07 · standard · app c60d1e7fe, ai c43d809e0 · diff read; readme-coverage test passes; npm run lint passes after the format commit 974411ede; no planned-in-manager-recall mark left outside the plan folder · concerns: none
### Contract changes
### Rulings
- Review base for ai worktree is 1e048f2c3 (branch manager-recall); app rebased onto local wake-triage tip 353428eaa since wake-triage is not yet on origin/main — main agent
- premise moved lines for 02–06 come from wake-triage's 5 commits (policy.ts worker-stalled delivery, manifest flaggedWakeStreak, start.ts isBusy wiring, stop-reports streak wake); read by diff, each a line shift beside the tasks' lines with no premise made false, so no fresh premise reader ran; each implementer re-checks its rows before its first edit — main agent
- negative --limit refused through InputError (exit 2), checked before the stopwords check — group 01 · group 01
- show and search share print_records; show output unchanged — group 01 · group 01
- decisions-pinned body joins its lead line and domain sections with blank lines — group 02 · group 02
- three start.test tests now expect the decision show runs; new table test decisionPins_CompactionEnded_PinsAManagersDecisions — group 02 · group 02
- mailbox SKILL.md next-turn row also gained worker-stalled, which it lacked — group 02 · group 02
- one label rule through handOffTitleOf/handOffLabelOf, shared by items, research and image blocks — group 03 · group 03
- cut section closes on '- 1 more line not shown' singular, plural otherwise — group 03 · group 03
- plugin dispose aborts every pending section — group 03 · group 03
- an items build that throws logs, releases the hold and sends nothing — group 03 · group 03
- app rebased onto origin/main 5049f0660 (wake-triage landed, auri 1.102.0) with --onto 353428eaa; the one conflict, mailbox design.md's delivery table, keeps origin's rows with decisions-pinned added to next-turn; the review range is now 7e0bbcd0a^..HEAD in the app (main 5049f0660 as base) — run
- mailbox SKILL.md next-turn row lists worker-stalled on its own, but origin now delivers it as a worker's stop (interrupt when it needs the manager): task 07 drops it from that row — run
- search argv puts -- after the options: search <domain> --limit 3 --json -- <words> — group 04 · group 04
- a qualified cited id matches its domain's record in any show result, since an ancestor's records arrive passed down — group 04 · group 04
- logs once per verb and domain; an aborted run, a stopwords exit or a missing decision program logs nothing — group 04 · group 04
- unreadable output (any element lacking id, domain, key, decision, or score for search) fails the whole run — group 04 · group 04
- start.test.ts route expectation updated under the fixture permission (outside Files ticket answered by the main agent) — group 04 · group 04
- start.test.ts's 8 settings fixtures gain lookupNudgeAfter: 6; test_hook.py's no-guarded-word row now uses pwd since ls is guarded — group 05 · group 05
- the guard is built beside decisionPins so both forget sites reach it; not added to forgetTurns or forgetClosedRow — group 05 · group 05
- a Read-family lookup counts for a real manager even before the first ledger scan; a Bash lookup counts only with domains read — group 05 · group 05
- hook.py: refuse wins over nudge; an empty nudge prints nothing, a whitespace one prints — group 05 · group 05
- one cards read feeds both blocks through suffixOf; the stale block is left out at setting 0 even when the read failed — group 06 · group 06
- list shape shared as cappedList, name cut as cardName — group 06 · group 06
- stopped_AddsTheFollowUps renamed stopped_AddsTheCardBlocks with hours and stale columns; start.test release regex now expects the stale block — group 06 · group 06
- mailbox design.md needed no edit; README lists no mailbox kinds, so decisions-pinned is not named there — group 07 · group 07
- oxfmt run by the main agent over 8 code files of groups 03–06 as an editor-tooling-only commit 974411ede — run · group 07
- Fix pass 1: the forms fix implementer stopped at the same-file soft bound on review.ts with review.test.ts and presenter-route.ts untouched; resumed on the same rung for those files only, since the bound measures one file's edits and no other file had been edited.
### Review rounds
- Review 1 at 47cbc28f4: NEEDS FIXES — 5 Important, 17 Minor across lanes C1–C4, P1, P2; report /private/tmp/claude-scratch/manager-recall/review-47cbc28f4b0283e5d9cd7a536439d593380ccac4.md. Open findings taken at the lanes' recommendations (WigleyRepos § Review).
- Fix range 1 (app 612697326..417b2aae7, ai 4cb842533): risk Medium — behaviour moves in the forms hold's cut order and send guard, the pin's importance and process scope, the empty-domain line, and the guard's Bash count; re-review, correctness only.
### Test gate

## Hand-off

Cold read: four plan reviewers and six premise readers. Every gap below is closed in its task document; every premise
table is written and `plan.py waves --check --premises` is clean.

- Test runner (01, 05): pytest is not installed; Done when now runs `python3 -m unittest discover`.
- 01: `hit_json` and `UNDOUBLED_CONSONANTS` move with the ranking; `research` imports the names into its namespace;
  the searched texts (key, decision, why), the ranking set, `--limit` cut after ranking, negative `--limit`, `--`
  before the words, and the missing tests are pinned. The README edit adds a line.
- 02: the process-scoped test lives in `delivery.test.ts`; `agent-plugin/skills/mailbox/SKILL.md` and
  `send-event.ts` join Files; `trimEnd`; a `start.test.ts` table over every compaction outcome; after-turn, `forget`
  and refused-send tests. Accepted: the refresh cost, and a process-scoped mail lost at a process end.
- 03: rung raised to deep; one `handOffItemsOf` helper builds every label; a route with no sections sends
  synchronously as now; abort controller per form, aborted at `leave`, at a moved hold and at the deadline; items
  built inside the guarded path; the over-cap cut order is pinned line by line; forms `start.ts` passes `timers`.
- 04: rung raised to deep; the shown id is always `<domain>/<id>`, and the GIVEN uses a child domain; bare cited ids
  resolve root first; runs go through a pool of 6 with the call's signal and a 4000 ms timeout; failures are per
  item and domain; hits merge by score; `realDomainsOf` is read through a lambda.
- 05: `GIT_VALUE_FLAGS` on the git lookup patterns; a per-row `{count, nudged}` record; `lookup` handled before the
  `other` branch; `agent-plugin.test.ts` `HOOK_ROWS` joins Files; hook docstring and guard comments updated. Accepted:
  one hook round trip for every Read-family and lookup Bash call in every app session.
- 06: the `Initiative` builders list is corrected (demo-steps and about 11 test fixtures); stale cards include a card
  a live worker holds and every owner; an unparseable `due` counts as ahead; one cards read feeds both blocks.
- Docs written ahead: `docs/features/managers/design.md` now names the presenter-route seam and the Bash lookup mode.
- Base: `wake-triage` has 5 unlanded commits beside this plan's lines; Preconditions says how make bases the run.
