# Form filter — plan

Feature: form filter (harness intake I74) · Implements: none · Ticket: none
Target: `form-filter` (from origin/main e201cec02) · Written: 2026-12-05

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

A manager settles each item of a worker's held form that research, the user's decisions or intent already answer, so
only forked decisions reach the user. The worker carries a `research` field on each question it asks. The manager
settles single items in `pass_round`, and the user sees each settle as a Decided notice. The manager sends a form back
for research with `send_back_round`, also when the form has no look item. Each worker of a manager with a domain gets
the domain's research index pinned in its note.

## Architecture

Systems touched:

- **forms main** (`src/plugins/forms/main/`): the question kind gets the optional `research` field. The round logic
  gets the settle: a shown round without the settled items, a Decided notice for each, the worker's answers rebuilt
  index-parallel with what the worker sent, and the saved body kept in the worker's index space. The review tools get
  `settle` in `pass_round` and the form send-back in `send_back_round`. The review hold gets the research check on
  `ask_round` and the hand-off's `Research:` block. A new store counts form send-backs.
- **agent-forms service** (`src/shared/agent-forms/form-service.ts`, `src/contracts/agent-forms.ts`): three new
  optional form-type hooks. Two map a body between the shown round and the saved file. The third rebuilds the
  settles on a form read from a saved file, from the saved review's `settle` entries. The saved review keeps
  `settle`, and it is the source of truth for the settles of a saved form.
- **managers main** (`src/plugins/managers/main/`): one domain block seam, with the standing instructions and the
  new research index as its two adapters. The worker note carries the research index, at a process start and in the
  link note a running worker gets. The before-user hook lines name
  the settle and the form send-back.
- **platform programs** (`src/contracts/platform.ts`, `src/shared/platform.ts`, `src/shared/program-lookup.ts`): a
  new program name, `research`.

No page change: a settled item leaves the shown round in main, and the page draws the Decided notice with the
notice card it has.

## Preconditions

- The worktree is on `form-filter` at the docs-ahead commit: `git -C <worktree> log --oneline -1` printed
  `951cc5589 Form filter docs: settle test, research field, per-item settle, form send-back`.
- `research cards --domain <domain>` prints one line per report, newest first, and exits 0 with empty output for an
  unknown domain: `research cards --domain harness | wc -c` printed 6562; `research cards --domain nosuchdomain; echo
  $?` printed `0`.
- `decision` is the last `ProgramName`: `grep -n "decision" src/contracts/platform.ts src/shared/platform.ts
  src/shared/program-lookup.ts` shows one entry in each table.
- The forms service builds the worker's payload from the shown round (`open.form`), which `presentHeld` swaps in:
  `grep -n "open.form = form" src/shared/agent-forms/form-service.ts` shows lines 2203 and 2225.
- The tools golden covers ask_round and the review tools: `grep -n '"name"' src/plugins/forms/main/forms-tools.golden.txt`
  lists `ask_round` … `send_back_round`.
- `start.test.ts` of forms asks routed rounds through the MCP `ask_round` tool (`callAskRound`, line 1382), so the
  research check reaches its fixtures.

## Docs written ahead

Commit 951cc5589: `agent-plugin/skills/forms/SKILL.md`, `agent-plugin/rules/manager.md`,
`agent-plugin/rules/worker-of-manager.md`, `agent-plugin/scripts/relay/README.md`, `docs/features/managers/design.md`,
`AGENTS.md`.

With this plan's review fixes: `README.md` § Requirements names the `research` command; `AGENTS.md`'s forms entry
names `research-required.ts` as the home of the research check and `form-send-backs.ts` as the writer of
`~/.agents/wigley-forms/form-send-backs.jsonl`.

## Mandatory Reads

- The worktree's `AGENTS.md`: § Architecture (An item kind; An agent form type; A path; Plugin data), § Review,
  § README, changelog and boundary, § Running and testing.
- The docs ahead, by path: `agent-plugin/skills/forms/SKILL.md` (§ Questions, the settle test, `research`),
  `agent-plugin/rules/manager.md` (A form hand-off; Answering a form; Research before a question reaches the user),
  `agent-plugin/rules/worker-of-manager.md`, `agent-plugin/scripts/relay/README.md` (pass_round, send_back_round,
  Outcomes, Saved forms), `docs/features/managers/design.md` (Forms through a manager; Worker rules and manager posts).
- No `DESIGN.md`: no task changes UI. No `.claude/rules/` folder exists.

## Design Overview

After-state flow:

```text
worker ask_round(questions[].research)
  └─ withResearchRequired: reviewsFormsOf(owner)? each question but look/approves needs research ─ refuse ─▶ worker
  └─ held for the manager ─▶ hand-off: Items · Research: · Images · Looks · switch line · Next
manager
  ├─ pass_round(items[].settle {choice, action?, cite})
  │    reviewedRound (recommendations) → withVerdictLines → settledRound
  │      shown round: settled items removed; one Decided notice each, after the worker's notices;
  │      round.settled[] (outside fingerprint); probes and repeat re-indexed to the shown questions
  │    user answers the shown form ─▶ after-user hand-off (Settled: lines) ─▶ release_round / return_round
  │    worker payload: answersResult splices each settled answer back at its sent index
  │      {status answered, choice, notes: cite, settled_by: "reviewer", override?: <user's notice comment>}
  │    saved file body: savedBody maps the shown body to the worker's indexes, settled entries in place
  │    saved file read (replay, reopen): settledForm rebuilds the settles from review.items[].settle;
  │      shownBody drops settled entries and gives each override back as its notice's comment
  │    re-send prefill: shownBody drops every saved entry carrying settled_by (D52)
  ├─ answer_round (every item settles, cite in notes)
  └─ send_back_round(looks? , note, items[] {kind, index, note})
       a fail verdict → look send-back (per look title, look-verdicts.jsonl)
       no fail → form send-back: note required; cap 2 per worker row + heading (form-send-backs.jsonl)
       worker ask_round → outcome rework {items[] each with kind, note, send_backs} → research, settle, ask again
worker process start
  └─ worker note: head · pinned worker rules · Research index (<domain>) · rules from the manager
       research index = domain block source adapter over `research cards --domain <domain>`, capped 16,000 chars
```

Decisions and their source:

| Decision | Source |
|---|---|
| Settle test, sources, always-the-user's kinds | settled design § 1; D58; docs ahead (forms skill) |
| `research` {findings, searches, forked}: all three required, no extra keys, forked non-blank, findings may be empty, searches needs one entry when findings is empty; ids are free strings; joins the fingerprint only when sent | settled design § 2; docs ahead |
| Research required only when a reviewing route holds the form; look and approves questions exempt; the check wraps the forms service, the question kind keeps the field optional | settled design § 2; coordinator message |
| `settle` {choice, action, cite}: action required on a finding, refused on a question; no recommend/rationale/recommend_action beside it; refused on a look item, an approves item, and when every question and finding would settle | settled design § 3; relay README |
| A settled item leaves the shown form; a Decided notice `<item title>: <choice text>` after the worker's notices; D52 holds | settled design § 3; D52; relay README |
| Worker answers stay index-parallel; settled answer `answered`, `settled_by: "reviewer"`, cite in notes, `override` from the user's notice comment; the settle notice never in `notices`; `answered_by` stays user | settled design § 3; relay README Outcomes |
| Saved `body` holds each settled answer as the asking call returned it, index-parallel with `args` | relay README § Saved forms |
| Every read of a saved body rebuilds the settles from the saved review's `settle` entries, so a replay returns `settled_by` and `override` and no read shows a settled item as a filled pick | relay README Outcomes; D52; coordinator ruling on the cold read |
| A settle on the app's repeat question is refused | planner (Decided): the worker's answers stay index-parallel with what it sent |
| Form send-back: no fail verdict, note required, optional `items` (never a look item), cap 2 per worker row and heading; `rework.items[]` carries `kind` on every entry, a look entry `checklist` and `references`, any other `note`; `send_backs.used` is the form's count | settled design § 3; relay README |
| Form send-backs counted in a new store file beside the look verdicts, so `look-critic/record.py` reads no new line shape | planner (Decided): the look store's reader is out of this plan |
| Answers switch covers only answers from the manager's judgement | settled design § 3; manager.md |
| Domain block source seam with two adapters; research index capped at 16,000 characters, newest reports kept, one pointer line; no `research` program → no block, logged once | settled design § 4; AGENTS.md ahead |

Out of scope: the recall hook (`agent-plugin/scripts/recall/`); the manager check scripts (D47); recording D58/D46 in
the ledger and the domain's `worker-brief.md`; the page; `review-reminder.ts` (its text already names
`send_back_round`, and `docs/features/managers/design.md` keeps it verbatim).

## File Structure

Modified:

- `src/plugins/forms/contract.ts` — `QuestionResearch`, `Question.research`, `SettledItem`, `Round.settled`,
  `AnswerResult.settled_by` / `override`, `RoundRework` item shape, `FORM_SEND_BACKS_FILE` (01)
- `src/contracts/agent-forms.ts` — `AgentFormSettle`, `AgentFormReviewItem.settle`, `AgentFormType.savedBody` /
  `shownBody` (01)
- `src/shared/agent-forms/form-store.ts` — saved review items keep `settle` (01)
- `src/shared/agent-forms/form-service.ts` — calls the body hooks and the settled-form hook (04)
- `src/plugins/forms/main/round.ts`, `round-type.ts` — settle core (04)
- `src/plugins/forms/main/kinds/question/question-format.ts` — `research` (05)
- `src/plugins/forms/main/tool-definitions.ts`, `mcp-wording.ts`, `forms-tools.golden.txt` — schemas and wording (05)
- `src/plugins/forms/main/review.ts` — `Research:` block, Next line, Settled lines, `reviewsFormsOf` (06)
- `src/plugins/forms/main/review-tools.ts`, `start.ts` — settle and form send-back; wiring (07)
- `src/plugins/managers/main/standing-instructions.ts`, `worker-note.ts`, `link-notes.ts`, `start.ts` — seam
  adapter, note block, wiring (02); `hooks.ts` — hook lines (03)
- `README.md` § Requirements, `AGENTS.md` forms entry — fixed in this plan's commit; task 08 re-reads them
- `src/contracts/platform.ts`, `src/shared/platform.ts`, `src/shared/program-lookup.ts` — `research` program (02)

New:

- `src/plugins/forms/main/research-required.ts` — the `ask_round` research check as a `FormsService` wrapper, the
  same shape as `withKnownLayouts` (06)
- `src/plugins/forms/main/form-send-backs.ts` — the form send-back store, the same shape as `look-verdicts.ts` (07)
- `src/plugins/managers/main/domain-blocks.ts` — the domain block source seam, the runner moved from
  `standing-instructions.ts` (02)
- `src/plugins/managers/main/research-index.ts` — the research index adapter (02)

Shared names (more than one task uses them):

- `QuestionResearch { findings: string[]; searches: string[]; forked: string }` and `Question.research?:
  QuestionResearch` in `src/plugins/forms/contract.ts`
- `SettledItem { kind: string; index: number; item: unknown; entry: Record<string, unknown>; notice: number }` and
  `Round.settled?: readonly SettledItem[]` in `src/plugins/forms/contract.ts`
- `AgentFormSettle { choice: number; action?: string; cite: string }` and `AgentFormReviewItem.settle?:
  AgentFormSettle` in `src/contracts/agent-forms.ts`
- `AgentFormType.savedBody?(form, body): unknown`, `shownBody?(form, saved: unknown): Body` and
  `settledForm?(form, items: readonly AgentFormReviewItem[]): Form` in `src/contracts/agent-forms.ts`
- `RoundRework.items: RoundReworkItem[]`, `RoundReworkItem = { kind: string; index: number; title: string;
  checklist?: string[]; references?: string[]; note?: string }` in `src/plugins/forms/contract.ts`
- `export function settledRound(kinds: readonly MainItemKind[], round: Round, items: readonly ReviewedItem[]):
  Round` in `src/plugins/forms/main/round.ts`
- `reviewsFormsOf(ownerSessionId: string): boolean` on `createReviewHold`'s result in `src/plugins/forms/main/review.ts`
- `export function withResearchRequired(service: FormsService, kinds: () => readonly MainItemKind[],
  reviewsFormsOf: (ownerSessionId: string) => boolean): FormsService` in
  `src/plugins/forms/main/research-required.ts`

Boundary rules: forms names the reviewer, never a manager. Managers code never imports forms main. No code names a
user's setup (`AGENTS.md` § Boundary). README: the app now runs the `research` command, so § Requirements names it;
that line is in this plan's commit. No tool, setting, skill or hook is added or renamed.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 04 → 07 → 08 → 09

### Wave 1
- [x] [Contracts for research, settle and rework](01-contracts.md)
- [x] [Domain block seam and the research index](02-domain-blocks.md)
- [x] [Manager hook lines](03-manager-hook-lines.md)

### Wave 2
- [x] [Settle core in the round logic](04-settle-core.md) — after 01
- [x] [Tool surface: research field, schemas, wording](05-tool-surface.md) — after 01
- [x] [Review hold: research check and hand-off](06-review-hold.md) — after 01

### Wave 3
- [x] [Review tools: settle and form send-back](07-review-tools.md) — after 01, 04, 05, 06

### Wave 4
- [x] [Doc re-read](08-doc-re-read.md) — after 02, 03, 07
- [ ] [Final verification](09-final-verification.md) — after 08

## Names to reconcile

The coordinator's message of 2026-12-05 gave the docs-ahead names; the plan uses them. The names below are the plan's
own, not in the docs ahead, or a choice inside them:

- `SettledItem` and `Round.settled` (internal; not on the wire).
- `AgentFormType.savedBody`, `shownBody` and `settledForm` (internal hook names).
- `settle.choice` on a finding whose action has no choices: `0`, as `answer_round` takes it. The relay README writes
  `"choice": <1-based>`.
- The settle notice context: `Settled in review: <pick>. Source: <cite>` (task 04).
- The settle notice title of a finding: `<title>: <action label>`, or `<title>: <action label> — <choice text>` with a
  choice (task 04). The relay README writes only `<item title>: <choice text>`.
- The refusal of a settle on the repeat question (task 04); not in the docs ahead.
- The `Settled:` block of the after-user hand-off (task 06); not in the docs ahead.
- The `next` sentence on a payload with settled answers, and the mixed-rework sentence (task 05); not in the docs
  ahead.
- The hand-off research line writes `findings none` when `findings` is empty (task 06).
- `form-send-backs.jsonl` (store file name, task 07); the docs ahead name no file for the form count.
- The research index log line `research index <domain>: <n> reports` (task 02).

## Run log

Review base: edaf31616

### Groups
- 01 · hard · 80dc1e49d · diff read: every Produces present; wave 1 tsc clean · concerns: round-type.test.ts and form-service.test.ts rework fixtures carry no kind (untyped, still compile); checklist/references now optional on RoundReworkItem
- 02 · deep · bd568bdd8 · diff read: every Produces present, createStandingInstructions gone; wave 1 tsc clean; oxfmt fixed in 153e28155 · concerns: worker-note row reader refreshes the research index on every instructionsOf read, not only process starts; managerRulesInstructions repeats researchIndexOf's domain lookup; tsconfig not strict, null paths traced by hand
- 03 · standard · f154cfc84 · diff read: both switch lines match the pinned text; wave 1 tsc clean · concerns: none
- 04 · deep · 6e5141b9c · diff read: settledRound, savedBodyOf, shownBodyOf, round-type hooks and form-service saved-body reads present; wave 2 tsc clean · concerns: a held, settled form reopened after an app restart then held again may have its draft mapped sent→shown twice in presentHeld (untested); draft and notShown payloads of a settled round carry settled answers as answered
- 05 · hard · 4c6dc8a9c · diff read: research parse/describe/fingerprint, pass_round settle, send_back_round looks/note/items, rework next lines present; wave 2 tsc clean; golden hand-edited, proved at the test gate · concerns: forms-tools.golden.txt hand-edited, unproven until its test runs; SEND_BACK_ROUND_DESCRIPTION uses look-verdicts MAX_SEND_BACKS for the form cap too
- 06 · hard · ad7aaf29b · diff read: reviewsFormsOf, withResearchRequired, questionsMissingResearch, Research/Settled blocks, Next line present; compile error fixed on the same rung in e469b8193; wave 2 tsc clean · concerns: wrapper rows needing research in args (reviewed-and-complete, look exempt, approves exempt) owed to 07's start.test.ts; the hand-off cap counts the Settled block
- 07 · deep · 1ab61556f · diff read: FormSendBacks store, createReviewTools formSendBacks dep, start.ts withResearchRequired wiring present; two TS7023 test errors fixed on the same rung (4387aa707, 5470524af); wave 3 tsc and lint clean · concerns: settleOf strict vs form-store settleFrom lenient, integer>=0 check written twice; every-item settle check assumes no app repeat question on held forms; FIRST_ROUND_ARGS fixture now carries research everywhere; selftest route would be refused for want of research if ever held
- 08 · standard · ff52d1c16 · diff read: 11 facts fixed, each against its code; done-when greps list both AGENTS.md files and the README research line · concerns: doc lines added past the 120-column wrap in manager.md, relay README, design.md
### Contract changes
- answersHandOffText: (hand: HandOff & { parts; note }) → (kinds: readonly MainItemKind[], hand: HandOff & { parts; body: FormBody }) · why: Settled lines need each item's kind and the notice comments · consumers: none outside review.ts · group 06
- round.ts adds exports sentItemIndex(round, kindId, shown): number and ownNoticesOf(round): readonly unknown[] beside the planned ones · why: round-type.ts reuses them · consumers: 07 may reuse · group 04
- round.ts itemTitleOf(kind, item, index) exported (was private) · why: form send-back rework items carry the item title · consumers: 07 · group 07
- look-verdicts.ts parsedObject(line) exported (was private) · why: form-send-backs.ts reads the same JSON-lines shape · consumers: form-send-backs.ts · group 07
### Rulings
- form-store settle rows ride an items column on reviewed_RecordsTheLastReviewAndReadsItBack — one table, not a new test — table reshape if wrong · group 01 · group 01
- settle choice checked by a local isSettleChoice (integer >= 0), since json.ts isIndex needs >= 1 — a duplicate helper if a shared one appears · group 01 · group 01
- research index log count leaves out the heading and pointer line — counts reports held — one too many on a cut block if wrong · group 02 · group 02
- first worker start after a domain's first report carries no index; refresh runs after the note is built, per Decisions — one start late · group 02 · group 02
- managers start.test.ts lines() filters research-not-found log lines, since fake processes answer null for research — a missed research log line in those tests · group 02 · group 02
- settle notice pick: action_label from the read entry plus choice_text from kind.result — notice wording only if wrong · group 04 · group 04
- saved settled entry holds the full answersResult object (settled_by, override), per relay README — group 04 · group 04
- untitled settled item titled <kind id> <index> · group 04 · group 04
- research refusal order: keys, findings, searches, forked, then both-empty — which refusal a doubly-bad call names first · group 05 · group 05
- hasSettledAnswer scans every kind's results for settled_by — kind-agnostic wording · group 05 · group 05
- unregistered settled kind throws; the after-user hold's catch logs and releases · group 06 · group 06
- Settled line cite is entry.notes without pickText's (notes) suffix · group 06 · group 06
- form send-back cap reuses look-verdicts MAX_SEND_BACKS — caps cannot be tuned apart · group 07 · group 07
- send_back_round items checks run kind → look → blank note, after trimmedCallouts — a doubly bad entry gets a different refusal · group 07 · group 07
- look send-back rework items take kind from look.kind.spec.id · group 07 · group 07
### Review rounds
### Test gate
