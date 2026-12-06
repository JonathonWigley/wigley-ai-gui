# 08 — Final verification

Status: done
Type: Task
Wave: 4 · Depends on: 07 (runs after the test gate)
Plan: [plan.md](plan.md)

Live checks, run by `wigley:make` after its test gate, filtered self-tests and a drive run per the app's `AGENTS.md`
§ Running and testing (the risk tier admits one drive run: a change to what the manager's chat shows):

- expected · `npm run selftest -- --plugin demo --plugin managers` passes.
- expected · drive run (`.agents/skills/drive/SKILL.md`, needs rebuild task 20's `mailbox.send`): `managers.seed`
  gives a manager and a worker on the fake harness; `mailbox.send` from the worker to the manager, kind `result`, body
  `fake: tell`, starts a mail-only turn whose fake agent emits the `tell_user` entry (task 04's trigger); the
  manager's chat shows "Done" as a manager message (screenshot read against `DESIGN.md`) and the rest of the turn stays
  hidden.

Dropped: tool refusal, blank text, the row mark and tracker cases — pinned by tests in 02, 03 and 05 (the fake entry
calls no app tool, so the mark does not fire in the drive run); the hook's block output — pinned by 05's `FakeHookApp`
table, and its contract confirmed at preflight.

Not checked (user): the whole flow in the installed app with a real worker — it needs an app install.

## Proof

Commit 93e3f6335 · proof: selftest --plugin demo --plugin managers: 42 PASS, 0 FAIL. Drive run (fake harness): worker result 'fake: tell' to the manager drew only 'Done' as a plain assistant message; tool card, mail entry, turn reply and tool result absent from .chat-entries; screenshot read against DESIGN.md. · concerns: none
