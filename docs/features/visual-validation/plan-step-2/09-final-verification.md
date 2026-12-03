# 09 — Final verification

Status: done
Type: Task
Wave: 4 · Depends on: 08 (runs last, after the test gate)
Plan: [plan.md](plan.md)

Files: none (checks only)
Decisions:
- Risk tier: the change gates every manager's form hand-off and adds a saved-file outcome; unit tests pin the rules
  (tasks 01–06). Live checks below cover what only the running app shows.
- The test gate (`wigley:make`) runs `npm test` filtered to the touched files and `npm run lint`, then
  `npm run selftest -- --plugin forms` filtered to the `presenter route` group if a review-hold step changed.
Checks (each in a drive run, `.agents/skills/drive/SKILL.md`, from this worktree):
1. Expected — a worker session's `ask_round` with a look question and a manager route: the manager's hand-off
   message holds the `Images:` and `Looks:` blocks verbatim (plan.md Pinned values), with real absolute paths.
2. Expected — the manager's `send_back_round` with one fail entry: the worker's call returns outcome `rework` with
   the checklist and reference paths; no popup opens for the user; the saved round file reads `outcome: "rework"` and
   holds the `rework` record; the store gains a `send_back` line.
3. Expected — a third look form after two send-backs: `send_back_round` is refused with its pinned text;
   `pass_round` with the fail verdict shows the form, and its card shows the fail verdict line with the checklist
   list. Render the built card at the sign-off size: a 2292×1329 window at 2× pixels, 4584×2658 with html zoom 2,
   cropped to `.ui-card.item.question`. Compare it with the renders the user signed off at plan time, in this plan
   folder: `renders/verdict-fail.png` for this card, and `renders/verdict-pass.png` and `renders/today.png` for a
   pass card and a card with no verdict (render those two the same way, from a pass and from a form with no look).
   Name each difference in the Run log.
4. Expected — `pass_round` with no `looks` on a look form is refused; `answer_round` on a look form is refused.
Dropped: the store's line shape and the count (pinned by task 03's tests); the rationale text (task 05's tests).
Done when: each check's capture or log line is read and named in the Run log.

## Proof

Commit b46895a03 · proof: selftest presenter route 4/4 pass (gallery fit check fails on pre-existing tool-row and finding-card min-width, untouched by this branch); drive run live09: check 1 Images and Looks blocks verbatim with absolute paths; check 2 rework outcome, no popup, saved rework record, send_back store line; check 3 third send-back refused with pinned text, pass_round shows fail verdict line and checklist; check 4 both refusals; renders match verdict-fail, verdict-pass and today.png except the fixture's collapsed Images box (content) · concerns: none
