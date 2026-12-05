# 08 — Final verification

Status: not started
Type: Task
Wave: 3 · Depends on: 07 (runs after the test gate)
Plan: [plan.md](plan.md)

Live checks, run by `wigley:make` after its test gate, filtered self-tests and a drive run per the app's `AGENTS.md`
§ Running and testing (the risk tier admits one drive run: a change to what the manager's chat shows):

- expected · `npm run selftest -- --plugin demo --plugin managers` passes, and the demo's manager chat step shows the
  `tell_user` text as a plain manager message (screenshot read against `DESIGN.md`).
- expected · drive run (`.agents/skills/drive/SKILL.md`): a fixture manager row receives a worker `result` mail that
  starts a turn whose fake agent calls `tell_user` with "Done"; the manager's chat shows "Done" as a manager message,
  the rest of the turn stays hidden, and the row is marked when another row is selected.
- low-confidence (the Stop hook contract was read through a summary) · the completion-check hook blocks a real Claude
  Code manager stop once: run `hook.py stop` with a Stop input against the drive run's app channel and a tracker state
  that reminds, and read the block JSON.

Dropped: tool refusal, blank text, tracker cases — pinned by tests in 02, 03 and 05.

Not checked (user): the whole flow in the installed app with a real worker — it needs an app install.
