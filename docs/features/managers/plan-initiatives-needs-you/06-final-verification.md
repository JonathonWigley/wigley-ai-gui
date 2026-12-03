# 06 — Final verification

Status: not started
Type: Task
Wave: 6 · Depends on: 01, 02, 03, 04, 05, 07, 08
Plan: [plan.md](plan.md)

Run by `wigley:make` in its live session after the test gate (drive skill:
`/Users/jonathonwigley/Documents/wigley-ai-gui/.agents/skills/drive/SKILL.md`).

Setup:
- A scratch domains root in the session scratchpad (outside any git work tree: `git -C <root> rev-parse` fails),
  holding a copy of `~/wigley-agents/domains/harness/` (`domain.json`, `intake.jsonl`) with `domain.json`'s
  `"manager_session": "managers seed boss"` (the seeded manager's title, `drive-actions.ts` `MANAGER_TITLE`), written
  before `managers.seed`. Never write `~/wigley-agents/domains`.
- With the built `intake` from the `ai` worktree first on `PATH` and `DECISION_DOMAINS_ROOT` set to the scratch root,
  run `intake update harness <id> --title … --waits …` on five open items: two `answer` (one with text `which look for
  Initiatives`, one without), two `review`, one `input`; leave the rest without waits.
- Start a drive run (`start --user-config`) with that environment, seed managers (`managers.seed`), window
  2292×1329, hub 516 px wide, 2× pixels (window 4584×2658 and `document.documentElement.style.zoom="2"`).

Checks (each expected unless marked):
The look sign-off ran at the end of task 03, on the demo samples.

1. A capture of the section on the real ledger, cropped as in 03's sign-off, shown in the wrap-up. Expected: three
   groups in order answer, review, input; the text line on the item with waits text; worker rows or no line on the
   others; titles one line each; the Parked fold alone at the foot (no Done fold, by the user's sign-off ruling).
2. The section summary reads `5 need you`; the manager card line ends with `5 need you` (`<word> · 5 need you`); the
   Manager flow tag in the hub header reads `Managing · 5 need you` (expected; low-confidence only if the seeded
   manager draws a size-run tag first).
3. `intake update harness <id> --waits none` on the `input` item: within a few seconds the Input group leaves and the
   counts read `4 need you`.
4. Clear every waits: the body shows `Nothing needs you` over the folds, the summary is empty, the card line holds no
   `need you`.
5. `query` a card's `title` attribute: it equals that item's full request (drive has no hover command).
6. The manager's composer (I68), at the window above with the shell fitted to 2292×1329 at zoom 2 and cropped to
   `.chat-composer`: idle, the box alone (no context line, strip, status line). Run `chat.holdCompactions`, then send
   the manager `fake: compact` (`i`, `type`, `Enter`; without the hold the fake compaction ends in the same tick).
   While held: the box has `chat-box--compacting` (accent border) and the hint `.chat-box-compacting-hint` reads
   `Compacting… 0:<ss>`; a second capture a second or more later shows the time moved on; `type x` hides the hint
   and keeps the border. `query` the manager card: `.managers-card-line` text starts `compacting`, a
   `managers-card-state--compacting` span is there, and no usage row line draws under the card. Then
   `chat.releaseCompactions`: the border, hint and card word are gone. The captures go in the wrap-up beside today's
   composer
   (`/private/tmp/claude-502/-Users-jonathonwigley-Documents-ai/2bd6a6a2-6d3d-47fb-a7fa-88c0260f6b0b/scratchpad/mocks/comp-today.png`).
7. A worker row's composer is unchanged: context line, strip and status line all draw.
8. `key Space w h` on the manager row toggles headless (the workflow page log line `<name> headless on`, `workflow-view.ts`) with no strip on screen; `o` in
   the transcript opens the model picker.
Dropped: the grouping order, empty groups, summary and card text — pinned by tests in 02, 03 and 04.

Close: quit the drive run, remove the scratch root.
