# 08 — Final verification

Status: not started
Type: Task
Wave: 7 · Depends on: 07 (runs after the test gate)
Plan: [plan.md](plan.md)

`wigley:make` walks these checks once, in its live session, after the test gate. The test gate runs the suites the
tasks name, filtered to the touched plugins (forms, workflow, managers, `src/shared/agent-plugin.test.ts` and the
python hook tests). The whole self-test runs only when the user asks.

Checks (the app run through the repo's `drive` skill, offscreen; nothing installed):

1. **Approval send-back, end to end** (expected). In a driven app session, send an `ask_round` question tagged
   `kind: approval` with no `approves`. The call comes back as an error carrying 01's refusal text. Sending the same
   form again opens it.
2. **Determined-fix send-back** (expected). A `caused` finding with one `fix_now` choice and `recommend_action:
   fix_now` is refused with 04's text. The same finding with `kept_in_form` opens.
3. **Research entries** (expected). In the demo manager flow, if the drive fixtures seed a held worker form, a
   `pass_round` with an item lacking `research` is refused with 05's text. With every item carrying research it
   passes, and the saved round file's `review.items[]` holds the entries. With no such fixture, this is covered by
   05's tests and named under Dropped.
4. **Agent guard** (expected). Feed `agent-guard/hook.py` a manager main agent's `git commit` Bash input and a Write
   input inside the app repo, against the driven app's channel with a real manager row. Each prints a PreToolUse deny
   naming the worker route. A Write to `/private/tmp/…` passes.
5. **Classifier denial reaches the Stop check** (low-confidence: the `PermissionDenied` event is read from the vendor
   docs and has not been measured here). In a Claude Code session the app started in auto mode, provoke one
   classifier denial, such as a call the classifier is known to block, chosen so that it touches no shared state if
   allowed. Then end the turn on a chat line. Confirm three things:
   - the `PermissionDenied` hook fired, from the hook's log
   - the Stop check sent the turn back once with 02's text
   - a turn ending on an open form is not sent back
   If no safe denial can be provoked, name this in the wrap-up's `Not checked:` line.

## Proof
