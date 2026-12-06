# 09 — Remove the trial layouts

Status: done
Type: Task
Rung: standard · no code; copies five named folders to the plan folder, then deletes them after a grep check
Wave: 5 · Depends on: 05 (the built card must draw before the trial layouts go), 07 (the look must be signed off first)
Plan: [plan.md](plan.md)

Files:     none in a repo
Consumes:  the signed-off card ← 07
Produces:  no `memory-review-*` folder in `/Users/jonathonwigley/.config/wigley-ai-gui/layouts/forms/`
Decisions: the trial layouts are run-made and nothing else uses them (D-j); the look target copies stay in this plan folder until the plan closes

Steps:

1. Check that nothing names the five layouts:
   `grep -rln "memory-review-finding\|memory-review-factory\|memory-review-callout\|memory-review-compare\|memory-review-hub" /Users/jonathonwigley/Documents/wigley-ai-gui/src /Users/jonathonwigley/Documents/wigley-ai-gui/agent-plugin /Users/jonathonwigley/.config/wigley-ai-gui/settings.json`
   prints nothing. When it prints a path, stop and report it in the Run log under Rulings.
2. Copy the five folders, whole, to `look-target/trial-layouts/` in this plan folder, and commit them with the plan
   folder. They hold the user's rejected trial options; the copy keeps them until the plan closes.
3. Saved rounds may name these layouts: `grep -rl "memory-review-" /Users/jonathonwigley/.agents/wigley-forms/rounds/`
   lists them. A saved round whose layout is missing draws with `default`; check that in the layout registry
   (`src/shared/page/layout-host/`) before the delete, and stop and report in the Run log when it does not.
4. Delete these five folders, and only these:
   `/Users/jonathonwigley/.config/wigley-ai-gui/layouts/forms/memory-review-finding/`,
   `…/memory-review-factory/`, `…/memory-review-callout/`, `…/memory-review-compare/`, `…/memory-review-hub/`.
5. Report each deleted path, and the copy's path, in the wrap-up.

Tests:     none
Done when: `ls /Users/jonathonwigley/.config/wigley-ai-gui/layouts/forms/` lists no `memory-review-` folder
Commit:    the copy in `look-target/trial-layouts/`, as "Memory Review plan: keep the trial layouts before removing them" (git history keeps them after the plan folder closes)

## Proof

Commit 4ec4f6df1 · proof: forms layouts folder holds only layout.d.ts; five folders copied to look-target/trial-layouts (diff -r identical); greps empty; pickLayout skips a missing name (pick.ts:17-26) · concerns: none
