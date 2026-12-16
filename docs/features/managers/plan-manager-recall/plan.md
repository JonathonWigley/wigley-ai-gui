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
  tip `c3d6742d9`, parent `a103d608a` = `origin/main` at plan time (`git log --oneline -2`). The peer branch
  `wake-triage` had landed: `git merge-base --is-ancestor wake-triage origin/main` passed.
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
- [ ] [decision search and the shared word ranking](01-decision-search.md)
- [ ] [Decisions re-pinned after a compaction](02-decision-pins.md)
- [ ] [Presenter route hand-off sections](03-handoff-sections.md)

### Wave 2
- [ ] [Decisions block in the form hand-off](04-decision-section.md) — after 01, 02, 03

### Wave 3
- [ ] [Lookup nudge in the agent guard](05-lookup-nudge.md) — after 04

### Wave 4
- [ ] [Stale cards under a result](06-stale-cards.md) — after 05

### Wave 5
- [ ] [Doc re-read, README and changelog](07-doc-re-read.md) — after 01–06
- [ ] [Final verification](08-final-verification.md)

## Run log

Review base: <sha, written by wigley:make at preflight>

### Groups
### Contract changes
### Rulings
### Review rounds
### Test gate
