# 09 — Final verification

Status: not started
Type: Task
Wave: 3 · Depends on: 08
Plan: [plan.md](plan.md)

`wigley:make` walks these in its live session after the test gate. Risk tier: Medium (hooks that run on every form,
and a lint rule teammates see). Each check runs a real command; none needs the app UI.

## Checks

1. **Look checks on the R33 images** (low-confidence: the thresholds were set without real renders). Run the
   recall hook with a hand-written `ask_round` hook input on stdin whose design question carries the R33 part 1
   images from `~/wigley-agents/research/reports/2026-12-03-visual-validation-managers/`:
   - `part1-render-overlay-every-slot.png` alone → denied by the reference gate
   - the same render with `![Reference: Home](…/part1-ref-sled-surfers-home.png)` → passes the gate; record which
     image checks fire, if any
   - a crop of the render, made with `capture.py crop` as in check 4 (run that crop first) → passes
   An uncropped or blank verdict on a real render that a person would call fine is a threshold to fix before
   landing.
2. **Timing** (low-confidence): the same run as check 1 with five images finishes the look checks inside the
   2-second budget. Print the elapsed time.
3. **PreCompact output** (expected): `WIGLEY_SESSION_ROW=x python3 agent-plugin/scripts/precompact/hook.py < /dev/null`
   prints the steering text; without the variable it prints nothing.
4. **Crop** (expected): `capture.py crop part1-render-overlay-every-slot.png --rect <a region> --scale 2 --out <scratch>/crop.png`
   writes a PNG of twice the rect's size; open it and see the region.
5. **Verdict record** (expected). With `S=<scratch>/verdicts.jsonl`:
   - `record.py verdict --round 1796321039-a0f8c92e --worker W --look "Overlay look" --verdict pass --regions x --store "$S"`
     prints attempt 1; the same command again prints attempt 2.
   - `record.py report --store "$S" --rounds ~/.agents/wigley-forms/rounds` prints one row ending
     `critic pass · user rejected`, and the total line `agreed 0 of 1 answered · open 0 · reviewer 0 · skipped lines 0`.
6. **widget-overlap on shipped UI** (low-confidence: noise on layouts that overlap on purpose). In the leased clone,
   run `pf.ui render` on three prefabs under `NewGamesPrototypes/Assets/_NewGamesCommon` that hold buttons (found with
   `git grep -l m_OnClick -- '*.prefab'`). Open each `.lint.png`, and list each `widget-overlap` finding with whether
   the overlap is a real defect. A finding on an intended layout goes to the user as a note in the wrap-up.

## Dropped

- The worker note text: task 04's test rows pin it.
- The deny reason's wording per check: task 01's tests pin each check's name.

## Proof

