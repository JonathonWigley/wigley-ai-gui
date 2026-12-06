# 07 — Look sign-off on the first real render

Status: done
Type: Task
Wave: 3 · Depends on: 05
Plan: [plan.md](plan.md)

`wigley:make` walks this task itself, in its live session, like task 11: it sends a form to the user and fixes code
from the user's notes, and a subagent does neither.

Files:     none in the tree (renders go under the drive run's `screenshots/`)
Consumes:  `memory_reviews` items and `cards.kinds.memory_review` ← 05 · `memoryReviewCard` ← 01
Produces:  the user's sign-off of the built card's look, recorded in the Run log under Rulings
Decisions: the look is signed off before task 08 and before review (D-k) · the reference is the approved trial render
GIVEN the built card in a drive run WHEN the user sees it beside the approved render THEN the user signs it off or names what to fix

Steps:

1. Start a dev drive run from the worktree that holds tasks 01, 02 and 05, per
   `/Users/jonathonwigley/Documents/wigley-ai-gui/.agents/skills/drive/SKILL.md`. Do not install the app.
2. Size the window to the live window: `resize 2292 1329`, with the side bar at 334 and the hub at 516, in real 2x
   pixels: the live app window's size (the auri-engine domain's rule for desktop looks). Before the resize, read the
   live window's size with the drive skill's `query`; when it differs from 2292x1329, use the live size and say so in
   a Decided notice. When one card does not fit the window height, make the window taller and keep
   the width; say so in a Decided notice in the sign-off form.
3. Open a form with `do forms.openRound '<json>'`. The JSON holds two `memory_reviews` items written from real
   records: one with `replacement` and one without. Write one item for `managers/D13` (no replacement) and one for
   `managers/D14` (with a one-line replacement). Take each `rule` from the record's `words` in
   `decision show managers --own --json`, and write the other fields in the shape plan.md's table gives.
4. Capture each card cropped to the card alone with `screenshot memory-review-d13 ".item.memory-review"`. Focus item
   2 (`do forms.focusItem 2`), then `screenshot memory-review-d14 ".item.memory-review"`.
5. Send one form with `ask_round`. One question per card, with `look: { sign_off: 1 }`. Its context shows the
   reference `look-target/style2-factory-d4.png` (alt text starting `Reference`) beside each render (alt text
   starting `Render`), by absolute path. Choices: 1 sign off the look; 2 fix what the notes name.
6. On choice 2 or a send-back with outcome `rework`: fix every named line in the code of tasks 01 and 05, commit the
   fix with those groups' files, render again and ask again.

Tests:     none (a look)
Done when: the user picked the sign-off choice for both cards; the Run log names the round id
Commit:    no commit unless a fix is made; a fix commits as "Memory Review card: look fixes from sign-off"

## Proof

Commit 3a2a19d59 · proof: user signed off both cards (D13, D14) in round 1796583450-d887b7bc, attempt 6; fixes 576f48bf7, 70452d2e7, 3a2a19d59 · concerns: card markdown dep must render lists (check in 08); look rule 2292x1329 read as pixels at first, means points
