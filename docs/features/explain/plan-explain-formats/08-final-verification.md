# 08 — Final verification

Status: not started
Type: Task
Wave: 5 · Depends on: 07 (it checks the finished code and docs)
Plan: [plan.md](plan.md)

`wigley:make` runs this task once, in its live session, after its test gate. Each check runs in the app through the
project's own tooling: `npm run selftest` and a drive run (`.agents/skills/drive/SKILL.md`). Read every capture
against `DESIGN.md` and against the look the user asked for: the situation first, one tab per option, each tab's
gains, costs and reasoning above that option's own diagram.

Files: none. A check that fails sends its fix to the task that owns the code, under `wigley:make`'s rules.

## Checks

Risk tier: local tool, new plugin, new screens drawn in chat, forms, the primer and the docs browser.

1. **Expected — the plugin's self-test.** `npm run selftest -- --plugin explain` passes. It drives 06's script: the
   four blocks drawing in a chat message, a lens tab click, and `Space z l e` then `Esc`. Why: only a live run proves
   the fences mount in the real markdown pipeline and the keys reach the preview scope.
2. **Expected — demo coverage.** `npm run selftest -- --plugin demo` passes with the new demo step. Why: the demo's
   coverage check reads every built-in's demo step.
3. **Expected — the look in each place it draws.** In a drive run, capture each format:
   - a chat reply holding one block of each format (the preview's sample markdown, or a seeded chat message)
   - a form, through `forms.openRound`, whose question `context` holds a lens with no `today` and three options,
     recommended option 2, and whose question has three choices: the lens opens on the tab numbered 2, tab N reads as
     choice N, and the form's choices stay the only answer control
   - the docs browser: `docs.seed`, then a markdown file holding one lens written into the seeded fixture's docs folder
     (the run's temp home, never a committed doc), then `docs.openDoc` on it
   - the primer, through `primer.openPrimer`, with one entry whose text holds a lens (low-confidence: the primer may
     draw entry text without the markdown fences; record what it shows)
   Read each capture: tabs, the Today tab, owners, constraints apart from defaults, the amber tags, the approval
   `changes` list with its reset flag, the image option, diagram boxes and arrows inside the column with no sideways
   page scroll. Why: only a capture shows the look.
4. **Expected — the tour against a real repo.** Draw a tour over the run's worktree: `base` is group 04's commit (where
   `src/plugins/explain/page/plain-views.ts` exists), `commit` is `HEAD~1`, `branch` is the run's branch. The header
   shows the stamp, the diff size and "1 commit past this tour". Each stop shows its numbered lines. One `removed`
   stop names `src/plugins/explain/page/plain-views.ts` lines 1–10, which 06 deleted: its code comes from `base`. Then a tour whose
   `branch` names no local branch: the code shows and the header says staleness is unknown. Then a tour whose
   `commit` names no commit: no code, and the reason shows. Why: the git reads run against a real clone only here.
5. **Low-confidence — the sample tour in a drive run.** The `Space z l e` preview's tour shows real code from
   `services.cloneDir`. Why: a drive run's temp home may leave `cloneDir` null, which drops the tour to its
   unreachable state. When it is null, record that and rely on check 4.
6. **Low-confidence — narrow width.** At the narrowest chat width, a lens with a four-column diagram and a tour stop
   with a 200-character line: the diagram scales down, the code `pre` scrolls on its own, and the page never scrolls
   sideways. Why: the sideways-scroll rules have no test.
7. **Expected — an error block.** A chat message with an `explain-lens` block that has an unknown field and one
   option: it draws as code with both errors above it, each naming its field path. Then a block streamed open draws
   the "drawing explanation…" card until it closes. Why: the fence frame's states are drawn only live.

User-only: none. Every check above runs in a drive run or the self-test.

Done when: every check above passed or is recorded with its result, and each low-confidence check names what it
showed.

## Proof

