# 06 — Final verification

Status: done
Type: Task
Wave: 3 · Depends on: 05 (runs last, after the test gate)
Plan: [plan.md](plan.md)

Files:     none
Consumes:  every group

`wigley:make` runs this once, in its live session, after its test gate. The risk tier is medium: the change touches
how an approval reaches a session, and the unit tests pin each part, but no test runs the classifier.

## Live checks

1. **Forward from a form reaches the worker as the user's message** — expected. Use the repo's drive skill
   (`.agents/skills/drive/SKILL.md`) to start the dev app with a manager row and a linked worker the seed owns (a chat row, not a connected one: chat's
   `send` rejects a connected worker). From the
   manager's agent, send a form at once with a choice tagged `approves` (`push branch demo to origin`), submit it in
   the drive, then run `managers.forwardFormApproval` with the worker's row id and the round id. Check that the
   worker's chat shows `Approved in form: push branch demo to origin` as a user message, with no agent frame line.
2. **Forward from chat** — expected. Type `yes, push branch demo` into the manager's composer through the drive, run
   `managers.forwardChatApproval` with quote `push branch demo`, and check the worker's chat shows
   `The user wrote in their manager's chat: "yes, push branch demo"`.
3. **Refusal** — expected. Run `managers.forwardChatApproval` with a quote the user never typed, and check the run's
   error reads `managers.forwardChatApproval: no message the user typed in this manager holds that quote`.
4. **The worker's classifier accepts the line** — low-confidence: the classifier is Claude Code's, outside the app, and
   a drive run may not run auto mode. When the drive cannot show it, name it in the wrap-up's `Not checked:` line.

Dropped:

- The idle-wake timing: pinned by `a submit message send that settles after the queue timeout: a late true on the wake marks the approval posted` (01).
- A passed worker form posting into the worker: pinned by the existing "the submit message goes into its owner's turn
  only for the user's submit" rows, with 01's `messagePosted: true` expectation.

## Proof

Commit 42bd7904e · proof: Live drive (fake harness, run live06): 1 form forward shows 'Approved in form: push branch demo to origin' as a user entry with no agent frame; 2 a real Enter-key send 'yes, push branch demo' forwards as 'The user wrote in their manager's chat: "yes, push branch demo"'; 3 an untyped quote is refused with the exact error. 4 classifier not checked: the fake harness runs no auto mode. · concerns: none
