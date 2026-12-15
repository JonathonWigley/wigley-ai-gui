# Forms show no record ids — plan

Feature: forms-no-ids · Implements: none · Ticket: none
Target: main · Written: 2026-12-15

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

The user reads no research, decision, intake or message id in the app's forms (user decision `managers/D49`,
`forms.no-ids-for-user`). Two places in the app draw an id the agent never wrote into user text:

- The Decided notice a reviewer's `pass_round` settle draws reads `Settled in review: <pick>. Source: <cite>`. The
  cite line opens on a research or decision id.
- The Memory Review card draws the record's decision id (`managers/D7`) as a tag in its Record block.

The user picked (form 1797307560-8cbefaf6): a settle carries a plain one-sentence `reason` that the notice shows in
place of the cite, and the card hides the record id. The cite and the record stay in the data agents read.

## Architecture

- forms plugin, main: the `pass_round` settle shape (`AgentFormSettle`), its parse, its tool schema, the settle
  refusal, the notice it draws, and the saved-form reader.
- shared page UI: `memoryReviewCard` and its `MemoryReviewCardInput`, drawn by the forms Memory Review kind and the
  Factory tab.
- relay README: the tool contract and the card's description.

## Preconditions

- Target `main` at `fe1c368ea` holds the doc commit `4e5b5d0f3` (forms skill and manager rules). Verified:
  `git -C <app clone> merge-base --is-ancestor 4e5b5d0f3 main`.
- `round.ts` draws the settle notice as `` `Settled in review: ${pick}. Source: ${entry.settle.cite}` `` (measured at
  plan time, re-verify): `grep -n "Settled in review" src/plugins/forms/main/round.ts`.
- `memory-review-card.ts` `recordBlock` draws `tag(record, 'neutral')` beside `tag('Possibly stale', 'warning')`:
  `grep -n "Possibly stale" src/shared/page/ui/memory-review-card.ts`.

## Docs written ahead

Commit `4e5b5d0f3` (app repo, pushed): `agent-plugin/skills/forms/SKILL.md` and `agent-plugin/rules/manager.md`.
`manager.md` marks the settle `reason` "planned in `forms-no-ids`, not built yet" in two places. Commit `e1b6b5736`
(`ai` repo, pushed) holds the matching personal docs; it needs no change from this plan.

## Mandatory Reads

- `AGENTS.md` (app repo root), through its last line: § Architecture › An item kind, A forms layout; § README,
  changelog and boundary; § Running and testing.
- `DESIGN.md` for task 02, which changes a drawn card.

## Design Overview

```
pass_round items[i].settle = { choice, action?, cite, reason }
   │ settleOf (review-tools.ts): parse; reason must be a string
   │ settleEntryOf (round.ts): refuse a blank reason, as a blank cite
   ├─► worker's answer: notes = cite            (unchanged, agents read it)
   ├─► saved review: settle with cite and reason
   └─► user's Decided notice: "Settled in review: <pick>. <reason>"

Memory Review card: Record block = [Possibly stale] tag only
   (record stays in the memory_review item, its saved answer, and the factory candidate)
```

Decisions:

- `reason` is required on every live settle, beside `cite`. The live `pass_round` call refuses a blank one with the
  same shape of refusal as a blank cite. A saved form's replay accepts an empty `reason` and draws the notice with
  no reason text, never the cite. The app does not scan `reason` for ids; a scan is out of scope (Out of scope).
- The saved-form reader (`settleFrom` in `form-store.ts`) reads `reason` when it is a string and `''` when absent, so
  settles saved before this change still read back. This keeps the user's saved forms readable; it is no shim for a
  caller.
- `MemoryReviewCardInput` loses `record`. Its Record block keeps its title and its Possibly stale tag. The forms kind
  and the factory model stop passing it.

Out of scope:

- An `ask_round` rule that sends back a form whose visible fields hold a record id. Proposed as a follow-up; it needs
  the user's word on false positives (file names such as `R2.png`).

## File Structure

Modified only; no new files.

- `src/contracts/agent-forms.ts` — `AgentFormSettle` gains `reason: string`.
- `src/plugins/forms/main/tool-definitions.ts`, `review-tools.ts`, `round.ts`, `round-type.ts` — schema, parse,
  live-only refusal, notice, replay.
- `src/shared/agent-forms/form-store.ts` — saved settle read.
- `src/shared/page/ui/memory-review-card.ts`, `src/shared/page/layout-host/kit.d.ts` — card input and drawing.
- `src/plugins/forms/page/kinds/memory-review/memory-review-card.ts`, `src/plugins/factory/page/factory-model.ts`,
  `src/plugins/gallery/page/gallery-view.ts` — the card's input builders.
- `agent-plugin/scripts/relay/README.md`, `CHANGELOG.md` — both tasks edit them, so 02 waits on 01.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 02 → 03

### Wave 1
- [x] [Settle reason](01-settle-reason.md)

### Wave 2
- [x] [Memory Review card without the record id](02-memory-card-no-record.md) — after 01

### Wave 3
- [x] [Doc re-read](03-doc-re-read.md) — after 01, 02
- [x] [Final verification](04-final-verification.md)

## Run log

Review base: 2b716aad4

### Groups
- 01 · deep · 5a05bf235 · diff read: Produces reason on AgentFormSettle present; settledRound requireReason live/replay split; typecheck passed · concerns: formatter not run; forms SKILL.md and manager.md settle lines left to 03; replay-without-reason test sits in round-type.test.ts, not form-service.test.ts
- 02 · standard (compile error back on standard) · 5d2f71c98, c1f6a3e99 · diff read: MemoryReviewCardInput without record in both files, builders stop passing it, doc lines rewritten; typecheck passed after the quoting fix · concerns: doc wording beside the Record block's Possibly stale tag chosen by implementer
- 03 · standard · 8d974495e · diff read against 01 and 02: planned marks gone (grep forms-no-ids in agent-plugin empty), settle lines name cite and reason, record bullet says the card does not draw it; npm run lint passed · concerns: none
- 04 · main agent (no playtest subagent: two filtered self-test runs) · 8f888e8a9 · selftest --plugin forms,factory: every forms and factory step passed but one pre-existing gallery fit check (tool-row and finding-card diff samples, untouched in range); factory-memory-review.png Record block shows only Possibly stale; forms-preview-memory-review.png stops above the Record block, covered by memoryReviewCard_Record_DrawsOnlyPossiblyStale; dropped: notice text and tags row, pinned by tests · concerns: gallery minimum-width fit failure pre-existing, outside this change
### Contract changes
### Rulings
- forms-tools.golden.txt snapshot updated by hand for the new schema — mcp-wording.test.ts compares it — snapshot test fails if wrong · group 01 · group 01
- replay-with-no-reason check pinned in round-type.test.ts through the real roundType, since form-service.test.ts uses stand-in form types that never call settledRound — no service-level test of an old save · group 01 · group 01
### Review rounds
- implementation review · 12f0919d5 · NEEDS FIXES (5 determined findings, 1 recommendation taken)
- fix range after implementation review · tier Low — string, doc and snapshot edits, one refusal message; no re-review
### Test gate
- Medium — a public tool contract (pass_round settle) and the saved-form reader change · round, round-type, start, review, mcp-wording (published tools snapshot), form-store, form-service (saved settle read and replay), memory-review-card shared and forms kind, base-kit, factory-model (card input), readme-coverage (README tool list), relay Python unittest (README sits beside relay) · skipped: whole vitest suite (tier allows picks) · known: none · 12 files 1433 tests passed, type tests clean; relay 117 tests OK (3 skipped)
- live: selftest forms,factory — 1 failure, ␣zg fits the minimum width (tool-row input/result and finding-card diff samples overflow 168/294px), pre-existing: no file drawing those samples is in the range

## Hand-off

Cold read gaps and their fixes (two Sonnet readers, one on 01 and one on 02–04):

- 01: a saved form replays settles through `settledRound`, so a blank-reason refusal there would break every form
  saved before the change. Fixed: the refusal runs on the live call only (`requireReason`), and a replayed empty
  reason draws `Settled in review: <pick>.` with no cite.
- 01: untyped JSON settle fixtures fail at run time, not compile. Fixed: `start.test.ts`, `round-type.test.ts`,
  `form-service.test.ts`, `engine-fakes.test-support.ts` and the `form-store.test.ts` readbacks are named in Files and
  Tests.
- 01: a missing or non-string `reason` gets the generic malformed-item refusal. Fixed: stated as intended (it
  matches a missing `cite`) and pinned by two `start.test.ts` rows.
- 01: rung `hard` against a save-format reason. Fixed: rung `deep`.
- 01 and 02: `CHANGELOG.md` has no `### Changed` under `## Unreleased`. Fixed: 01 adds the heading, 02 appends.
- 02: `factory-model.test.ts` expects `record` in the card. Fixed: added to Files and Tests.
- 02: the `memory_reviews` tool description in `memory-review-format.ts` says "beside the record". Fixed: added to
  Files and the doc-lines list; the `record` field descriptions stay, as data.
- 03: the changelog instruction contradicted itself. Fixed: 03 adds no changelog line.
- 03: "every other stale line" named no instances. Fixed: names the forms `SKILL.md` `record` bullet, and the
  `manager.md` notes line that stays.
- 04: the factory check read no screenshot. Fixed: it reads the factory `memory-review` screenshot.

Notices not yet sent (for the final result):

- Decided: the saved-form reader reads a missing `reason` as `''`, and an old form's replayed notice shows only the
  pick, so the user's earlier saved forms still open.
- Decided: the Record block keeps its title and the Possibly stale tag; only the id goes.
- Decided: a scan of user-visible fields for ids is left out, as a follow-up.
