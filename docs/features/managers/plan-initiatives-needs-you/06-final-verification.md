# 06 — Final verification

Status: not started
Type: Task
Wave: 3 · Depends on: 01, 02, 03, 04, 05
Plan: [plan.md](plan.md)

Run by `wigley:make` in its live session after the test gate (drive skill:
`/Users/jonathonwigley/Documents/wigley-ai-gui/.agents/skills/drive/SKILL.md`).

Setup:
- A scratch domains root in the session scratchpad (outside any git work tree: `git -C <root> rev-parse` fails),
  holding a copy of `~/wigley-agents/domains/harness/` (`domain.json`, `intake.jsonl`) with `manager_session` set to
  the drive run's seeded manager title. Never write `~/wigley-agents/domains`.
- With the built `intake` from the `ai` worktree first on `PATH` and `DECISION_DOMAINS_ROOT` set to the scratch root,
  run `intake update harness <id> --title … --waits …` on five open items: two `answer` (one with text `which look for
  Initiatives`, one without), two `review`, one `input`; leave the rest without waits.
- Start a drive run (`start --user-config`) with that environment, seed managers (`managers.seed`), window
  2292×1329, hub 516 px wide, 2× pixels (window 4584×2658 and `document.documentElement.style.zoom="2"`).

Checks (each expected unless marked):
1. Look sign-off render, sent to the user first (through Work Harness), before the rest: the Initiatives section
   alone, cropped with no empty space (crop from a full-window screenshot by the hub's bounding rect after scrolling
   every ancestor to the top). Expected: three groups in order answer, review, input; the text line on the item with
   waits text; worker rows on the others; titles one line each; Parked and Done folds at the foot.
2. The section summary and the manager card line read `5 need you`; the Manager flow tag in the hub header reads
   `Managing · 5 need you` (expected; low-confidence only if the seeded manager draws a size-run tag first).
3. `intake update harness <id> --waits none` on the `input` item: within a few seconds the Input group leaves and the
   counts read `4 need you`.
4. Clear every waits: the body shows `Nothing needs you` over the folds, the summary is empty, the card line drops
   the count.
5. Hover an item: its tooltip is the full request.
Dropped: the grouping order, empty groups, summary and card text — pinned by tests in 02, 03 and 04.

Close: quit the drive run, remove the scratch root.
