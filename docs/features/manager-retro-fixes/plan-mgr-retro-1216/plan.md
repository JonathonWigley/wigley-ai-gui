# Manager retro fixes, 2026-12-16 — plan

Feature: manager-retro-fixes · Implements: none · Ticket: none
Target: `wigley-ai-gui` `main` (branch `mgr-retro-1216`) and `ai` `main` (branch `mgr-retro-1216`) · Written: 2026-12-16

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

Close the gaps the manager retro of 2026-12-16 found, as the user chose in two forms:

- Intake cards are every domain's one ranked follow-ups list: cards carry a `rank`, and the per-domain follow-ups docs
  and the charter's `followups` field go.
- When a worker's result reaches its manager, it carries the stop of its turn (facts and stop-gate flags) and a list of
  the manager's follow-up cards not yet started or parked.
- `release_round` takes the manager's answers for items the user left blank, marked as the manager's.
- The app captures the notes of each form the user answers as an intake card for the manager to route.

The rule lines that need no code (research filing, closing a dead worker, the settle test's widening line) are
already committed as docs written ahead.

## Architecture

Systems touched:

- `ai` repo: the `intake` CLI (`wigley-agents/tools/intake/intake`), the `decision` CLI's `create`
  (`wigley-agents/tools/decision/decision`), the domain tree reader (`wigley-agents/tools/domains/domains.py`), the
  `handoff` CLI (`wigley-agents/tools/handoff/handoff`), and the domain charters (`wigley-agents/domains/*/domain.json`,
  `followups.md`).
- App repo, forms plugin (`src/plugins/forms/main/`, `src/shared/agent-forms/`, `src/contracts/agent-forms.ts`): the
  review tools and the form service.
- App repo, managers plugin (`src/plugins/managers/`): intake reads (`intake-state.ts`, `contract.ts`), capture
  (`capture.ts`), stop reports (`stop-reports.ts`) and the wiring in `main/start.ts`.
- App repo, mailbox plugin (`src/plugins/mailbox/main/`): holding and amending a worker's result before delivery.

## Preconditions

Each re-run by `wigley:make` before the first subagent starts.

- `git -C /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-mgr-retro-1216 merge-base --is-ancestor origin/main HEAD`
  exits 0; plan written at app tip `9d83ad489` over `origin/main` `49ec3bac5`.
- `git -C /Users/jonathonwigley/Documents/.worktrees/ai-intake-show-filters merge-base --is-ancestor origin/main HEAD`
  exits 0; plan written at ai tip `33420d295` over `origin/main` `1d8d2ed15`. The ai branch also holds `fed622ec0`
  (`intake show --id/--state`), built and tested before this plan.
- `python3 -m unittest discover -s /Users/jonathonwigley/Documents/.worktrees/ai-intake-show-filters/wigley-agents/tools/intake/tests`
  passes (71 tests at plan time, measured, re-verify).
- `grep -c '^- ' /Users/jonathonwigley/wigley-agents/domains/{automated-prototypes,launch-and-upgrade,ng-framework,software-factory}/followups.md`
  prints 0 for each (measured at plan time, re-verify): only these four docs are deleted by this plan.

## Docs written ahead

- App `9d83ad489`: `agent-plugin/rules/manager.md` (research route, triage of form notes, blank items on
  `release_round`, result with its stop, closing a dead worker, Follow-ups rewritten onto ranked cards, Decisions item 4)
  and `agent-plugin/skills/forms/SKILL.md` (the settle test's widening line). Lines for unbuilt behaviour carry
  "planned in `mgr-retro-1216`, not built yet".
- ai `33420d295`: `wigley-agents/domains/README.md`, `tools/decision/README.md`, `tools/domains/README.md`,
  `tools/store-git/README.md`, `tools/intake/README.md` (the `rank` field row).

## Mandatory Reads

- App: `AGENTS.md` § Intent, § Architecture (the parts on plugins, contracts, events and the mailbox), § README,
  changelog and boundary, § Running and testing; `DESIGN.md` only if a task draws UI (none does).
- ai: `wigley-agents/AGENTS.md` is loaded in every session; `wigley-agents/WigleyRepos.md` § Commit and push.
- Each tool's own `README.md` beside the code a task edits.

## Design Overview

```
worker send_message(result) ──► mailbox: result held (managers' hold)
worker turn ends ─► stop gate ─► stop-reports.report() ─► stop facts + flags
                                         │
                                         ▼
          managers: release held result with appended blocks
            "Stop of this turn:" (facts, gate, flagged)
            "Follow-ups not started:" (fresh intake read, rank order)
                                         │
                                         ▼
                                manager gets one message
(no stop within 60 s of the result: release with "Stop of this turn: not landed after 60 s")

user submits a form with notes ─► forms event (round id, owner row, presenter row, notes)
                                 ─► managers capture: one captured card per form, source form:<round id>
                                 ─► route gate waits on the capture as on a chat message

user leaves items blank + note ─► manager release_round { round_id, answers[] for untouched items }
                                 ─► worker gets those items settled_by: reviewer, the rest as the user gave them
```

Decisions (settled; the forms' answers in brackets):

- One ranked list: intake cards with `rank` (form 1 q1; form "which domains" q1: every domain). A `later` from the
  user is a plain `parked` card; no new state (form 1 q2: the existing `parked` state is the parked-for-later state).
- Unstarted follow-up card: route `follow-up`, state `new` or `routed`, no linked rows. Ordered by `rank` ascending,
  unranked last, ties by id number (form 1 q2).
- The result carries its stop (form 1 q8): the app holds a linked worker's `result` to its manager until that
  worker's next stop report, then delivers it once with the blocks appended. Hold cap 60 s from the result's send.
  A stop-gate block keeps the hold until the turn's final stop or the cap.
- Blank items (form 1 q5): `release_round` takes optional `answers`, accepted only for items whose user status is
  `untouched`; each is saved `settled_by: reviewer` with the cite as its notes; `answered_by` stays `user`.
- Form notes (form 1 q6): one capture per submitted form that holds any note (the form note or an item's notes),
  for both a worker's form the user answered through its manager and a manager's own form. Ledger: the manager's
  first real domain (`ledgerOf`, as chat capture does).
- Start folder (form "where wigley workers start" q1): nothing to build; the app's refusal of an extra working folder
  stays the guard.
- Conversions of the domain docs that still hold items are the managers' ledger work, not this plan's: personal
  profile Agent Learning (4 items), Hill Climb (22), Managers (1); work profile, waiting on the pause on work-profile
  work: Hermes (4), Tiki Smash (1), Team Learning (`user-learning`, 1). This plan deletes only the four empty docs and
  drops the `followups` field from every charter.

Out of scope: the retro check scripts (owned by the Agent Learning manager; relayed in the result), the app's Backlog
(project follow-ups files stay and Backlog keeps reading them), showing rank on the Initiatives board.

## File Structure

ai repo (`/Users/jonathonwigley/Documents/.worktrees/ai-intake-show-filters`):

- modify `wigley-agents/tools/intake/intake`, `wigley-agents/tools/intake/README.md`, test `wigley-agents/tools/intake/tests/test_intake.py` (01)
- modify `wigley-agents/tools/domains/domains.py`, `wigley-agents/tools/decision/decision`, `wigley-agents/tools/handoff/handoff`, their tests; modify every `wigley-agents/domains/*/domain.json`; delete four empty `followups.md` (02)

App repo (`/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-mgr-retro-1216`):

- forms: `src/plugins/forms/main/review-tools.ts`, `tool-definitions.ts`, `forms-tools.golden.txt`, `mcp-wording.ts`, `round.ts`, `review.ts`, `src/shared/agent-forms/form-service.ts`, `src/contracts/agent-forms.ts` (03)
- managers + mailbox: `src/plugins/managers/contract.ts`, `main/intake-state.ts`, `main/stop-reports.ts`, new `main/result-hold.ts`, `main/start.ts`, `src/plugins/mailbox/main/*` as the hold needs (05)
- forms event + managers capture: `src/plugins/forms/contract.ts`, `src/plugins/forms/main/review.ts`, `src/plugins/managers/main/capture.ts`, `main/start.ts` (04)
- docs and changelog: `CHANGELOG.md`, `docs/features/worker-stop-gates/design.md`, `docs/features/managers/design.md` (06)

Boundary: app code names no personal path or `wigley` skill (`AGENTS.md` § README, changelog and boundary).

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 05 → 04 → 06

### Wave 1
- [ ] [Intake rank](01-intake-rank.md)
- [ ] [Retire domain follow-ups docs](02-retire-domain-followups.md)
- [ ] [Release with the manager's answers for blank items](03-release-blank-answers.md)

### Wave 2
- [ ] [Result carries its stop and the unstarted follow-ups](05-result-with-stop.md) — after 01

### Wave 3
- [ ] [Capture form notes as cards](04-capture-form-notes.md) — after 03, 05

### Wave 4
- [ ] [Doc re-read](06-doc-re-read.md) — after 01, 02, 03, 04, 05
- [ ] [Final verification](07-final-verification.md)

## Run log

Review base: <sha, written by wigley:make at preflight>

### Groups
### Contract changes
### Rulings
### Review rounds
### Test gate
