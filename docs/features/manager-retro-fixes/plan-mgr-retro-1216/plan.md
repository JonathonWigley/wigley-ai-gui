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
  worker's next stop report, then delivers it once with the blocks appended. Hold cap 60 s from the first held
  result's send; a gate-blocked turn waits for its final stop, and the cap alone ends a long one. Cards close at send,
  as today, on the worker's own text; only delivery waits.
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
- modify `wigley-agents/tools/domains/domains.py`, `wigley-agents/tools/decision/decision`, `wigley-agents/tools/handoff/handoff`, their tests, `tools/handoff/README.md`; modify every `wigley-agents/domains/*/domain.json` and the `software-factory` and `ng-framework` READMEs; delete four empty `followups.md` (02)

App repo (`/Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-mgr-retro-1216`):

- forms: `src/plugins/forms/main/review-tools.ts`, `tool-definitions.ts`, `forms-tools.golden.txt`, `mcp-wording.ts`, `round.ts`, `review.ts`, `src/shared/agent-forms/form-service.ts`, `src/contracts/agent-forms.ts` (03)
- managers + mailbox: `src/plugins/managers/contract.ts`, `main/intake-state.ts`, `main/stop-reports.ts`, new `main/result-hold.ts`, `main/start.ts`, `src/plugins/mailbox/contract.ts`, `main/mailbox-service.ts`, `main/delivery.ts`, `main/policy.ts` (05)
- forms event + managers capture: `src/plugins/forms/contract.ts`, `src/plugins/forms/main/review.ts`, `src/plugins/managers/main/capture.ts`, `main/start.ts` (04)
- docs and changelog: `CHANGELOG.md`, `docs/features/worker-stop-gates/design.md`, `docs/features/managers/design.md` (06)

Boundary: app code names no personal path or `wigley` skill (`AGENTS.md` § README, changelog and boundary).

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 05 → 04 → 06

### Wave 1
- [x] [Intake rank](01-intake-rank.md)
- [x] [Retire domain follow-ups docs](02-retire-domain-followups.md)
- [x] [Release with the manager's answers for blank items](03-release-blank-answers.md)

### Wave 2
- [x] [Result carries its stop and the unstarted follow-ups](05-result-with-stop.md) — after 01

### Wave 3
- [x] [Capture form notes as cards](04-capture-form-notes.md) — after 03, 05

### Wave 4
- [x] [Doc re-read](06-doc-re-read.md) — after 01, 02, 03, 04, 05
- [x] [Final verification](07-final-verification.md)

## Run log

Review base: 34e0d9952

### Groups
- 02 · standard · 09ff2914f · diff read: Charter drops followups, create writes two files, brief drops follow-ups line, 11 charters edited, 4 empty docs deleted; py parse ok; tests at the gate · concerns: tests unrun by the implementer
- 01 · standard · 28384e6a7 · diff read: rank in ITEM/MOVED/UPDATE_FIELDS, add/update --rank with house error form, Rank column, README rows; py parse ok; tests at the gate · concerns: new tests unrun: -1 as argparse value, captured-item refusal text assumed
- 03 · hard · 687d35ee6 · diff read: release_round answers schema, releaseAnswersWith in contract and service, reviewer_filled body key through read/whole/saved/shown, settled_by on filled results; tsc --noEmit clean at 687d35ee6 · concerns: golden file hand-written (first mcp-wording test run checks it); long release_round description sentence; answerEntries/roundRefusal split for reuse; readFormBody now always returns a fresh object; mcp-wording.ts untouched
- 05 · deep · 9af901309 · diff read: Initiative.route/rank, holdResults/releaseMessage in mailbox contract, stopBlock exported, result-hold module wired in start.ts; tsc --noEmit clean at 9af901309 · concerns: a slow stop report can release a later turn's result with the earlier stop (no turn id); release to a row closing mid-release stays owed; quit owes held results unsuffixed; cap vs stop race ruled out by inspection only; resultHold const used in setReal declared ~600 lines later (TDZ if setReal runs before it); oxfmt not run; outside Files: mailbox/main/start.ts, agent-form-fakes.test-support.ts, demo-steps.ts and nine test builders (route/rank null); policy.ts unchanged
- 04 · hard · afeb6e86c · diff read: notesSubmitted in forms contract, capture.formNotes in capture.ts, shownBodyOf reviewer-filled restore; wave compile passed · concerns: manager.md 225-226 still says planned (task 06); captureInto reorders typed checks (slash/blank before isManager); review.test before-hand-off proof relies on synchronous mailbox.send in finish; asTheUserLeftIt drops only the last line, so a multi-line cite leaks into the note
- 06 · standard · d06d70567 (app), acc9aa142 (ai) · diff read: planned marks gone from both trees, changelog Added/Changed lines, result-hold and capture design sections; lint:changelog and lint:boundary passed · concerns: design text claims read from code, not tests; other domain READMEs mentioning followups.md belong to domains whose docs remain
- 07 · main agent · a80ea4b08 · selftest managers,forms all passed on rerun (first run exited 1, unexplained); no linked-worker result step in the managers script · concerns: flaky first selftest run
### Contract changes
- mailbox releaseMessage: id string → id number · why: MailMessage.id is a number · consumers: none · group 05
- mailbox holdResults(test): void → returns Disposable (dispose owes every held message with no suffix) · why: hot reload and quit need a release · consumers: none · group 05
- stopBlock(...) → stopBlock(stop: TurnStop), TurnStop = {factLines, flagged} | {line} · why: every block form built in one place · consumers: none · group 05
### Rulings
- Review base per repo: app wigley-ai-gui 34e0d9952; ai 63551321a (mgr-retro-1216 rebased onto origin/main 1372ff13a at preflight, no tool or domain file moved) — the base line holds one sha — none · main agent
- Execution order contents line reads 'the open follow-up cards in the intake ledger' — the plan said only 'follows' — none · group 02 · group 02
- add --rank refuses none (only update clears) — none means nothing on a new item — a caller passing none to add gets exit 2 · group 01 · group 01
- Manager handoff #5001 (managers/D55): hill-climb and agent-learning merge into software-factory on main. At push: rebase onto main, drop the followups key from whatever charters exist then, keep software-factory's merged followups.md (it holds items), and name the commit landing --rank on main in the result — the manager's instruction — a stale charter key would only be ignored · main agent
- answers table tests live in start.test.ts, not review.test.ts — only its routed harness has the real service and payload — tests move, no behaviour · group 03 · group 03
- reviewer_filled key exported from round.ts (contract.ts outside Files) — none · group 03 · group 03
- shownBodyOf keeps filled entries visible as picks with the cite in notes (user's note and Don't-ask live in the same entry) — a reopened saved form shows the manager's pick as filled · group 03 · group 03
- saved review's answers[].index is the saved body's index, not the Answers number — the contract keeps entries as the body holds them · group 03 · group 03
- look/user-only round refusal says: call release_round without answers, or return_round — answerRound's text points at pass_round · group 03 · group 03
- one linksChanged sweep at the end of setReal; gone manager reads 'manager closed', else 'worker closed' — none · group 05 · group 05
- follow-ups read capped at 10 s; timeout reads 'unavailable (timed out)'; every release carries the follow-ups block — none · group 05 · group 05
- every recipient of a held message is held, not only the manager — a split receipt line otherwise — none · group 05 · group 05
- 04's premise re-check found a false row: a re-sent form prefilled from a round 03 released with fills carries the manager's cite as the user's note, which 04 would capture. Ruled: shownBodyOf (and so the prefill) gives a reviewer-filled item back as the user left it — no pick, the user's own note, Don't-ask kept — reversing 03's shownBodyOf ruling; round.ts and round.test.ts join 04's Files — matches how shownBodyOf already hides reviewer-settled picks and the plan's 'only the user's own notes' intent — if wrong, a reopened saved form hides the manager's pick from the user's view · main agent
- 04: FormNote named type in forms contract; formNotesManager and formNotesText exported beside capture · group 04
- 04: a reviewer-filled item's user note is the saved notes minus the last line (the cite) · group 04
- 04: whitespace-only notes count as none; order is kind registration then item order · group 04
- 06: manager.md follow-ups block says up to ten then 'and <n> more', and names the 'not landed after 60 s' stop line · group 06
- Review 3: held results stamped with the worker's turn; a stop releases only ids of its turn or earlier; stall marks no longer tell the hold (the 60 s cap covers a stalled worker) · main agent
- Review 9: notesSubmitted publishes only notes that differ from the draft the form opened with · main agent
- Re-review 1 #1 is a repeat of R1#9; the repo takes every recommendation, so it takes the recommended fix (filter against notes already published per form id) in cycle 2 instead of a triage form; the repeat is reported in the result
### Review rounds
- Round 1 · implementation review at 747fd1695 · 5 lanes · NEEDS FIXES · 26 findings (report scratchpad review-747fd1695.md); open items take the recommendation (repo takes every recommendation); 7 (retro M24) → follow-up per plan Out of scope; 8 moot after the rebase keeps software-factory/followups.md; 6 applied at push
- Fix cycle 1 range app e34d4016c..101b2b8eb + ai 6b7e82394: risk High (forms release keeps saved review, notes publish rule, result hold per turn, mailbox suffix routing); re-review: correctness on e3f709340, 80c4e0efd, 101b2b8eb
- Re-review 1 (correctness, e3f709340 80c4e0efd 101b2b8eb): NEEDS FIXES, 2 Important (1 repeat of R1#9: notes filtered against the opening draft miss unsubmitted notes on reopen/route move; 2 unread-ledger mapping untested), 5 Minor; pre-existing 8 (mailbox dispose of a replaced holdResults registration releases its held mail) deferred to follow-up. Fix cycle 2 started: forms (F1,F5,F6,F7), managers (M2,M3,M4 + 2 recommendations)
- Fix cycle 2 range 7d79b6f68, 9bf56cb2e: risk Medium (forms notes publish rule keyed by form id; result-hold forgets unlinked workers' turns); re-review 2: correctness on both commits
- Re-review 2 (correctness, 9bf56cb2e 7d79b6f68): NEEDS FIXES; 2 (dispose test passes without the fix), 3 and 4 (docs) lead-applied in a80ea4b08; 1 (Important, second repeat on notes de-dup: a same-fingerprint re-send pre-filled from a submitted save republishes its notes as a second card) left after the 2-cycle cap: needs the service to tell the presenter its opening draft holds submitted answers, a contract change; goes to the result as a follow-up. Verdict for the run: NEEDS FIXES on that one item
### Test gate
- app a80ea4b08: npm run typecheck ok; npm test (whole suite) ok; npm run lint ok (oxlint warnings pre-existing style only); relay unittest 121 ok (3 skipped); ai 6b7e82394: intake 74, decision 77, domains 6, handoff 25 ok
- live: npm run selftest -- --plugin managers,forms: first run exited 1 (output lost past the tail), two reruns all passed; the managers script has no step where a linked worker sends a result, so the held-result delivery is not exercised live

## Hand-off

Cold read (one reader per task, 01–05) and premise check (one per task) found these gaps; each is closed in its task
document, and every task's premise check was re-run on the revised text.

- 01: `--rank` grammar pinned to an ASCII regex with the house error form; the `show` header pinned and the README
  example added; `rank` placed after `until`, with the test fixtures (`MOVED_ADD`, `JSON_ITEM_FIELDS`,
  `test_show_table`, the "needs at least one of" message) named; the test home corrected to
  `test_title_and_waits_round_trip`; rows added for the captured, closed, equal-rank and `none`-on-unranked rules;
  `move` keeps the rank. Rejected: the `decision` tool's `MOVED_FIELDS` moves decision records, not intake items.
- 02: the Done-when grep names its allowed survivors; `tools/handoff/README.md`, the `create` help text and the
  `software-factory` and `ng-framework` Execution order sections added; the replacement test row pinned to
  `"followups": 3`. Rejected: the `auri-engine` README already names both files its key pointed to. The retro check
  that reads the field stays out of scope and is in the Agent Learning relay.
- 03: the `settled_by` mark rides a body-level reviewer-filled list (entry fields are dropped on read); `index` is
  the Answers number; the user's own note is kept ahead of the cite; schema, `RELEASE_ARGS_TEXT`, the caller and the
  per-entry research reader (`parseReviewResearch`) pinned; round-level look and memory-review refusals; the golden
  test located in `mcp-wording.test.ts`; `releaseAnswersWith` signature pinned; refusal rows added.
- 04: one emit site in `presenter().show`'s `finish`, which a manager's own form also reaches; notes read from the
  user's submitted shown body, skipping `settled_by` entries; the "changed notes" clause dropped; events plumbing
  (`FormsMainEvents`, `emit` dep, managers' heard events) named; synchronous emit and capture so the route gate's
  wait is set before the manager wakes; test rows added.
- 05: a per-message mailbox hold (`holdResults`, `releaseMessage` with a delivery-time suffix) replaces the row hold;
  cards close at send on the worker's text (`resultHeard` reads the first receipt); a `stopped` dep fires on every
  turn end, including the paths that send no report; block texts, the `Flagged` rule, the 10-line cap and the
  unavailable read pinned; one global sort across ledgers; `Initiative.route` added; lifecycle releases and wiring
  order pinned; test rows added.
