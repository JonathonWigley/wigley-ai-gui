# 09 — Final verification

Status: not started
Type: Task
Wave: 4 · Depends on: 08 (it runs last, after the test gate)
Plan: [plan.md](plan.md)

Files: none (verification only).

Run by `wigley:make` in its live session after the test gate. Risk tier: the change reaches every app session's
hook and pane, so a filtered live run of the workflow plugin is due (`AGENTS.md` § Running and testing).

Checks:
1. `npm run selftest -- --plugin workflow` passes. *Expected path: the pane, strip and hook wiring in the running
   app.*
2. A drive run (`npm run drive`, the app's `drive` skill) on a dev app session:
   - write a list with `intake task batch` in the session's shell and see the side pane show it, the started item
     running while the turn runs and paused after. *Low-confidence: the file watch and CLI run have no test against
     the real `intake`.*
   - load a declared workflow skill (a claim) and see the pane keep only the open item, and an Edit denied with the
     carried item named. *Low-confidence: claim + watch interplay crosses fold and watch.*
   - `/clear` the session and see the same reset. *Low-confidence: the `sessionCleared` / rekey order.*
   - end a turn that only called `chatroom_read`: no reminder. End a turn with an Edit and no list change: the
     reminder names the running item. *Expected path.*
3. Read a plan in a Large-run session (the `sample-large` selftest fixture) and see the hook's compaction text list
   the plan's tasks. *Low-confidence: A5 path; covered by 04's unit test, live only to see the wiring.*

Dropped: the running-state drawing rows (01's `workflow-view.test.ts` table covers them).

Not checked (for the wrap-up): a real Claude Code compaction in the stable app after install.

## Proof
