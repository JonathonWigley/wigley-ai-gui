# Visual validation, step 2 — plan

Feature: visual validation (D49) · Implements: none · Ticket: none (intake I58)
Target: `main` of the app repo (`wigley-ai-gui`), worked on branch `visual-validation-2` in
`~/Documents/.worktrees/wigley-ai-gui-visual-validation-2`; one line in the `ai` repo · Written: 2026-12-03

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

A look is validated before a sign-off form reaches the user (D49). Step 1 gave the manager a look critic in skill
and hook text, with a stand-in send-back (a changed recommendation the user still sees). Step 2 is the app half:

1. a manager tool, `send_back_round`, that ends a worker's held form back to the worker, unanswered and unseen by the
   user, with each look item's checklist and reference paths; at most two per worker row and look;
2. the hand-off message names every image the form shows, by absolute path, marked reference or render, and each look
   item's send-backs used;
3. a guard: `pass_round` refuses a form holding a look item unless the call records the critic's verdict for it, and
   refuses a fail verdict while send-backs remain; `answer_round` refuses any form holding a look item.

A form marks a look sign-off with a structured question field, `look: { sign_off: <choice number> }`, replacing step
1's text prefixes (`Sign off` / `Send back` choices).

## Architecture

Systems touched, all in the app repo unless named:

- **forms plugin, main** (`src/plugins/forms/main/`): the question kind's `look` field and its validation; a shared
  markdown image reader; each built-in kind's `images(item, homeDir)`; the verdict store module over
  `~/.agents/wigley-forms/look-verdicts.jsonl`; the review tools (`pass_round` guard and `looks` argument,
  `send_back_round`, `answer_round` refusal); the hand-off text's image and look lines; tool definitions and wording.
- **shared agent-forms service** (`src/shared/agent-forms/`, `src/contracts/agent-forms.ts`): a third end kind,
  `rework`, reached only through a new `AgentFormHolds.sendBack`; the saved file's `rework` record.
- **agent plugin scripts**: `look-critic/record.py` loses `verdict` (the app writes the store) and classifies the
  user's answer by `look.sign_off`.
- **managers plugin**: the worker note's text (`worker-note.ts`); the review reminder and the Answers forms switch
  lines name `send_back_round` (`review-reminder.ts`, `hooks.ts`).
- **ai repo**: `wigley-ai-marketplace/plugins/wigley/skills/unity-playtest/SKILL.md` line on sign-off choices.

## Preconditions

Re-run each before the first subagent:

- `git -C ~/Documents/wigley-ai-gui fetch origin && git -C ~/Documents/wigley-ai-gui rev-parse origin/main` — plan
  written on `da2f6b26d` (auri 1.41.0, visual-validation step 1 merged).
- `git -C ~/Documents/wigley-ai-gui show origin/main:agent-plugin/scripts/look-critic/record.py | grep -c worker_row`
  → non-zero: step 1's store keys attempts by `worker_row` and `look`.
- `git -C ~/Documents/wigley-ai-gui grep -n "export type AgentFormEndKind = 'submitted' | 'cancelled';" origin/main --
  src/contracts/agent-forms.ts` → one line.
- `git -C ~/Documents/wigley-ai-gui grep -n "sent_back" origin/main -- src/shared/agent-forms/form-store.ts` → the
  existing `sent_back` field (return_round's history) exists; this plan leaves it as it is, since
  `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/forms.py` reads it.
- `git -C ~/Documents/ai grep -n "approving choice starting .Sign off" origin/main --
  wigley-ai-marketplace/plugins/wigley/skills/unity-playtest/SKILL.md` → line 169.
- Peers touching the same files (chatroom heads-up #5380): Forms Queue Make (`manager-stop-hold`, a one-line `byUser`
  in `src/plugins/forms/main/review.ts`, and `src/plugins/managers/main/start.ts`), Side Pane Cleanup
  (`plan/initiatives-needs-you`) and Roles Plan Make (`roles`), all editing `agent-plugin/skills/managing-workers/SKILL.md`
  and `docs/features/managers/design.md`. Check `git log origin/main` for their merges and bring this branch level
  with `main` before the first subagent.

## Docs written ahead

Committed on `visual-validation-2` in 287f06523 before the hand-off, each describing the built behaviour:

- `agent-plugin/skills/managing-workers/SKILL.md` § A form hand-off, § A form with a look, § Working for a manager
- `agent-plugin/skills/managing-workers/look-critic.md` § Recording each round and § The verdict
- `agent-plugin/skills/forms/SKILL.md` § Questions (the `look` field; the prefix rules retired)
- `agent-plugin/scripts/relay/README.md`: the `rework` outcome row, the saved file's `rework` field and `outcome`
  values, `pass_round`'s `looks`, `send_back_round`, `answer_round`'s look refusal, the question's `look` field
- `agent-plugin/scripts/look-critic/` has no README; `record.py`'s docstring is code (task 04)
- `docs/features/managers/design.md` (the review hold, send-back and guard), `AGENTS.md` § Architecture's forms
  entry (`review-tools.ts`: `send_back_round`), `README.md` (the `send_back_round` tool), `CHANGELOG.md` Unreleased
- `docs/features/visual-validation/step-2.md` deleted; its G9 and V4 items moved to `docs/features/followups.md`

## Mandatory Reads

- `AGENTS.md` (repo root): § Architecture (A plugin, A registration, An item kind, An agent form type, An MCP tool),
  § README, changelog and boundary, § Running and testing. About 49k tokens whole: read those sections.
- `DESIGN.md`: not needed (no view changes).
- `agent-plugin/scripts/relay/README.md` § Outcomes and § Saved forms (the file contract).
- `docs/features/managers/design.md` (the review hold) for tasks 05 and 06.

## Design Overview

### After-state flow

```
worker ask_round(question with look: {sign_off: 1}, render + Reference images)
  │  app validation: a look question shows ≥1 Reference/Mock image and ≥1 render image, sign_off in range and
  │  approving no action, no two look questions with one title
  ▼
review hold → manager hand-off message
  "A form from "<worker>" (row <id>) waits …"
  Items: … (or the saved-file pointer)
  Images:                                  ← always present, also with the saved-file pointer
  - question 1 "Shop popup": reference /abs/ref.png · render /abs/whole.png · render /abs/crop-1.png
  Looks:
  - question 1 "Shop popup": sign off is choice 1; send-backs used 0 of 2. Record the critic's verdict in
    pass_round or send_back_round `looks`.
  hook lines · Next: …
  │
  ├─ critic pass ──► pass_round(round_id, looks:[{index:1, verdict:"pass", regions, checklist:[]}])
  │                    app: store line action "pass"; rationale gets the verdict line; form shows to the user
  │
  ├─ critic fail, send-backs < 2 ──► send_back_round(round_id, looks:[…fail…], note?)
  │                    app: store line action "send_back"; form ends outcome "rework"; user sees nothing;
  │                    worker's ask_round returns {outcome:"rework", rework:{items:[{index,title,checklist,
  │                    references}], note, send_backs:{used, of:2}}, next}
  │                    worker renders again → new ask_round → new hand-off (send-backs used 1 of 2)
  │
  └─ critic fail, 2 send-backs spent ──► pass_round(looks:[…fail…]) allowed;
                       rationale gets the fail verdict line with its checklist; the user judges
  pass_round with a fail verdict and send-backs left → refused, naming send_back_round
  answer_round on a form holding a look item → refused, naming pass_round
```

### Decisions

Settled by the manager (Work Harness, #5381), from D49 and D52:

- **Look marker**: `look: { sign_off: <1-based choice number> }` on a question. The `Sign off`/`Send back` prefix
  rules retire; reference vs render stays the image alt-text prefix (`Reference` or `Mock`, any case), since the image
  must show in the item's markdown anyway.
- **Strict send-back**: `pass_round` refuses a fail verdict while that look's send-backs used < 2.
- **`answer_round`** refuses a form holding any look item, whatever the Answers forms switch.

Decided notices (shown to Work Harness, standing):

- Images on the hand-off by absolute path, not attached as image blocks (the brief; keeps image tokens out of the
  manager's context; the critic reads them).
- The guard is a verdict guard, not the step-2 stub's "manager Read each image" guard.
- The app records verdicts: one writer of `~/.agents/wigley-forms/look-verdicts.jsonl`. `record.py verdict` retires;
  `record.py report` stays and reads the new `action` field.
- Send-backs counted per worker row and look title (the item's `title`) across rounds, from the store's lines with
  `action: "send_back"` and `verdict: "fail"` — step 1's key.
- Names: tool `send_back_round`; end kind and payload outcome `rework`; the saved file's `rework` field. The existing
  `sent_back` field (return_round's history) is untouched.
- The app validates a look question's images at `ask_round` (a hook fails open; validation does not). The
  look-checks hook keeps its `kind: design` reference gate and pixel checks unchanged.
- The verdict reaches the user as a line the app appends to the look item's rationale, in the shown round only (the
  saved `args` keep the worker's text). No new control; the wording and look are signed off once by a render with the
  plan hand-off: the crops in `renders/` in this plan folder (`today.png`, `verdict-pass.png`, `verdict-fail.png`),
  which task 09 compares with the built card.
- Out of scope, as follow-ups: the stub's G9 (plan-ready hold) and V4 (reference paths in `start_session` and
  `set_worker_rules`; the popup drawing reference beside render); step 1's follow-up "one per-session state helper for
  look-checks and recall" (step 2 leaves look-checks' state untouched).

### Pinned values

- Store path: `~/.agents/wigley-forms/look-verdicts.jsonl`, the constant `LOOK_VERDICTS_FILE =
  '.agents/wigley-forms/look-verdicts.jsonl'` in `src/plugins/forms/contract.ts` beside `SAVED_ROUNDS_FOLDER`.
- Store line, one JSON object per line, keys in this order: `at` (epoch seconds, float), `round`, `worker` (the
  owner's title as `ownerTitle` reads it), `worker_row` (the owner session id: the app row id), `look` (the
  question's title), `verdict` (`pass` | `fail`), `regions` (the critic's REGIONS line as sent), `action` (`pass` |
  `send_back`). Step 1's lines have no `action`; readers treat a missing `action` as `pass`.
- Send-back cap: `MAX_SEND_BACKS = 2`. `sendBacksOf` returns `Math.min(count, MAX_SEND_BACKS)`, so a look's count never
  reads above 2. A form with one failing look at the cap and another below it goes back whole; each failing look
  gets a `send_back` line.
- Verdict lines appended to the shown rationale, after one blank line (`\n\n`):
  - pass: `**Look critic:** pass — <regions>`
  - fail with send-backs spent: `**Look critic:** fail after 2 send-backs — <regions>` then, one per line,
    `- <checklist line>`
  where `<regions>` is the REGIONS line as sent with any leading `REGIONS:` stripped.
- Hand-off lines (exact): `Images:` then per item with images
  `- <noun> <n> "<title>": <role> <path> · <role> <path> …` where `<role>` is `reference` for a Reference/Mock image
  and `render` otherwise; `Looks:` then per look question
  `- question <n> "<title>": sign off is choice <k>; send-backs used <u> of 2. Record the critic's verdict in pass_round or send_back_round looks.`
  Both blocks sit after the items (or the saved-file pointer) and before the hook lines; a block with no entries is
  left out.
- `looks` argument entry: `{ index: number (1-based question index), verdict: 'pass' | 'fail', regions: string,
  checklist: string[] }`; `checklist` required non-empty on `fail`, ignored on `pass`; `regions` refused when blank
  after the leading `REGIONS:` is removed.
- `rework` payload field: `{ items: [{ index, title, checklist: string[], references: string[] }], note: string |
  null, send_backs: { used: number, of: 2 } }`, `items` holding only the fail entries; `used` the highest of
  `min(count + 1, 2)` over the failing looks.

## File Structure

New:

- `src/plugins/forms/main/images.ts` — `markdownImages(text, homeDir)`: the absolute-path images in markdown and
  `<img>` tags, with `isReference`; mirrors `agent-plugin/scripts/look-checks/looks.py` `_images` except that a
  `~user` path does not expand (task 01). One reader for the kinds' `images(item, homeDir)` and the hand-off.
- `src/plugins/forms/main/look-verdicts.ts` — the verdict store: `appendVerdicts`, `sendBacksOf(workerRow, look)`, over
  `services.files`. One writer of the store.
- tests beside each.

Modified: `src/contracts/agent-forms.ts`, `src/shared/agent-forms/form-service.ts`, `form-store.ts`,
`memory-form-store.ts`; `src/plugins/forms/contract.ts`; `kinds/question/question-format.ts`,
`kinds/finding/finding-format.ts`, `kinds/notice/notice-format.ts`; `round.ts`; `review.ts`; `review-tools.ts`;
`mcp-wording.ts`; `tool-definitions.ts`; `forms-tools.golden.txt`; `start.ts`;
`src/plugins/managers/main/worker-note.ts`, `review-reminder.ts`, `hooks.ts`;
`agent-plugin/scripts/look-critic/record.py` and its test.

Boundary rules: the shared agent-forms service names no round, look or verdict — it ends a held form `rework` with
an opaque payload field the form type builds. Only the forms plugin reads the store. No new view, layout or key.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 02 → 05 → 06 → 08

### Wave 1
- [x] [Question look field and image reader](01-look-field-and-images.md)
- [x] [Rework end in the agent-forms service](02-rework-end.md)
- [x] [Verdict store](03-verdict-store.md)
- [x] [record.py reads the look field](04-record-report.md)
- [x] [Worker note and the ai skill line](07-worker-note.md)

### Wave 2
- [x] [Review tools: send_back_round, the guard, answer_round refusal](05-review-tools.md) — after 01, 02, 03

### Wave 3
- [x] [Hand-off images and look lines](06-hand-off-images.md) — after 01, 03, 05

### Wave 4
- [x] [Doc re-read](08-doc-re-read.md) — after every code task
- [x] [Final verification](09-final-verification.md)

## Run log

Review base: 18571a36f

### Groups
- 01 · hard · fc4ad8728 · diff read: every Produces present; wave 1 typecheck passed; tests at the gate · concerns: type-only import loop round.ts → question-format.ts → mcp-wording.ts → round.ts; JS \w is ASCII-only in the ported image regex; fingerprint test lists fixtures explicitly instead of looping BUILT_IN_KINDS
- 02 · deep · 8b4c261a3 · diff read: every Produces present; wave 1 typecheck passed; tests at the gate · concerns: a form reopened fresh after its rework was returned pre-fills from the rework file's body with finished: true — that body is the held draft, not the user's answers; picker-commands.test.ts edited outside the list for the end-kind rename
- 03 · hard · 1f5691dc6 · diff read: every Produces present; wave 1 typecheck passed; tests at the gate · concerns: none
- 04 · standard · 8f65e163b · diff read: every Produces present; wave 1 typecheck passed; tests at the gate · concerns: none
- 07 · standard · f3853f253 (app), 17e11a19a (ai) · diff read: every Produces present; wave 1 typecheck passed; tests at the gate; ai check_manifests, --against origin/main and plugin validate passed; check_pointers fails on a pre-existing peer learning file on origin/main (stream-g-deciding-import.md:11), not this diff · concerns: none
- 05 · deep · 2213e8880, 9d543966a, e5f25f7d8 (compile fixes) · diff read: every Produces present; wave 2 typecheck passed after two compile fixes (apostrophe in a single-quoted test string; answer_round passed roundId to the narrowed reviewOf); tests at the gate · concerns: resending a look form with the same fingerprint after a rework pre-fills from the held draft; two interleaved send-backs of one worker and look can read the same count; an empty rationale gets a leading blank pair before the verdict line; one start.test advances the clock 2.5 s for a non-zero at
- 06 · deep · 9811f597a · diff read: every Produces present (HandOff.homeDir, sendBacksUsed; createReviewHold deps homeDir, sendBacksOf); wave 3 typecheck passed; tests at the gate · concerns: count wait uses void .then, so a throw from handOffText there goes unhandled; cut test path lengths rest on a code-point estimate, unrun; start.test.ts unchanged
- 08 · standard · 9b221c306 · diff read: four doc fixes true to the code; readme-coverage passed after TOOL_COUNT 40->41; lint:changelog passed · concerns: README.md:378 look-checks row says the hook refuses a look sign-off with no reference, but the hook still gates only kind design (pre-existing)
- 09 · opus-medium · b46895a03 · selftest presenter route 4/4 pass (gallery fit check fails on pre-existing tool-row and finding-card min-width, untouched by this branch); drive run live09: check 1 Images and Looks blocks verbatim with absolute paths; check 2 rework outcome, no popup, saved rework record, send_back store line; check 3 third send-back refused with pinned text, pass_round shows fail verdict line and checklist; check 4 both refusals; renders match verdict-fail, verdict-pass and today.png except the fixture's collapsed Images box (content) · concerns: none
### Contract changes
- fix 98d60f249: lookOf moved from question-format.ts to kinds/question/question-look.ts beside lookQuestions(kinds, Pick<Round,'items'>) → {index,title,item,kind,look}[]
- fix 72a74d41b: AgentFormStore.saveRework removed; finish(..., answeredBy?, rework?) writes the rework with the finish
### Rulings
- 01: a ~ path with homeDir null stays in the image list as written, so the parse-time count keeps ~ renders · group 01
- 01: an expanded ~ path is normalized by node:path join; an absolute path is kept as trimmed · group 01
- 02: a rework handed back returns the plain rework payload whatever the fingerprint, never marked handed back · group 02
- 03: sendBacksOf runs through the same serial queue as appendVerdicts; an empty append still takes its queue turn without touching files · group 03
- 04: a null choice reads as no choice · group 04
- 05: looks entries are sorted by index, so rework items, store lines and the first-fail refusal follow question order · group 05
- 05: a fail with no checklist gets the no-checklist refusal; a mistyped checklist gets the args text · group 05
- 05: both tools re-run reach after the store read, so a hold that ended or moved meanwhile is refused and nothing is written; added test sendBackRound_HoldMovesDuringTheRead_RefusesAndWritesNothing · group 05
### Review rounds
- Round 1 (3ada89ce5): NEEDS FIXES — 0 critical, 0 important, 11 minor; lead-applied c7a67880b (prose); fixes ddcce5cf8, 72a74d41b, 98d60f249; open 9 (plan alignment), 10 (leave it), 11 (follow-up). Risk tier: Medium (store interface change, look-walker refactor across three modules, a new rejection path) → correctness re-review over the fix commits.
- Round 2 (re-review of ddcce5cf8, 72a74d41b, 98d60f249): NEEDS FIXES — 1 important (hand-off throw fix dead: onRejected never runs), 1 minor (81 columns), pre-existing same mechanism on the no-look and after-user paths taken in; fix 30475445e (opus-high, one step up). Risk tier: Medium (a synchronous re-entrant release on three paths) → correctness re-review, cycle 2 of 2.
- Round 3 (re-review of 30475445e): NEEDS FIXES — 1 important, repeat (withAnswerCopy rebuilds the answer copy unguarded after the hold's catch releases the held answers, so the same kind.result throw escapes the presenter listener's finish; the test calls answersHeld directly and misses it), 1 pre-existing minor (same site, any unheld routed submit). Fix cycles spent (2 of 2); the repeat goes to Work Harness as a question.
- Round 3 repeat to Work Harness (#5624); decided #5625: one guarded builder answerPartsOrNull for both sites — fix af8ea3d80 (opus-medium). Risk tier: Low (failure logging on two call sites through one helper, test table through the wrapped listener) → closed on commit and compile.
### Test gate
- After rebase onto origin/main b52e405e1: typecheck pass; vitest src/plugins/forms, src/shared/agent-forms, src/plugins/managers, src/plugins/audio-picker, scripts/readme-coverage — 109 files, 2980 tests pass; lint pass; lint:changelog pass; look-critic unittest OK. First run failed TOOL_COUNT (main added a tool) and oxfmt on 9 files — fixed b46895a03.
