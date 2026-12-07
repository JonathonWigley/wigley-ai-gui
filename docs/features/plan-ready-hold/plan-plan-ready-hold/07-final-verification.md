# 07 — Final verification

Status: done
Type: Task
Wave: 3 · listed last; `wigley:make` runs it after its test gate · Depends on: 02, 03, 04, 05, 06 (checks 1 and 4 read 03's look, the `plan-approval-tag` screenshot reads 04's group, and it runs after the doc re-read and 03's look sign-off)
Plan: [plan.md](plan.md)

Files: none modified, unless a check fails; a fix goes back to the task that owns the file (plan.md § Existing files
modified) and is committed there.

Consumes: everything 01–06 built.

Produces: the proof that the hold works in the running app.

Decisions:
- **Gates**, from the app worktree, under `source ~/.nvm/nvm.sh && nvm use`:
  - `npm test`
  - `npm run lint`
  - `npm run selftest -- --plugin workflow --plugin managers --plugin mailbox`, filtered as the repo's
    `AGENTS.md` § Running and testing requires; never the whole run
- **The tag by text.** The managers self-test log holds `[workflow] managers-selftest-worker tag plan approval`
  (03's log line, plan.md § Decisions, The tag is logged), beside 04's `shows planReady` and the skipped stop
  report. Check the line in the self-test's output; check the `plan-approval-tag` screenshot 04 saves by eye.
- **Live in the dev app**, through the `drive` skill (`.agents/skills/drive/SKILL.md`): a drive run on a fresh temp
  home, never the user's app, on the fake harness (the default). Seed it in this order:
  1. `npm run drive -- start`.
  2. `npm run drive -- setting workflow.autoStart '[{"workflow":"wigley:large","seconds":30}]'`, so a countdown
     would run if the hold failed.
  3. `npm run drive -- do workflow.addSample '{"id":"large"}'` (01). It must return
     `{ "workflow": "wigley:large", "shadowed": false }`. `shadowed: true` means a contributed `wigley:large` won
     over the sample: stop and report it.
  4. `npm run drive -- do managers.seed '{"owned":2}'`: a manager and two owned workers, each attached, so each
     worker's presenter route has `reviews: true`. Keep the returned row ids.
  5. Select worker 1's row, then `key i`, `type '/wigley:feature fake: workflow feature'` and `key Enter`: the fake's
     feature turn writes a three-task plan and ends, so the flow enters `planReady` (the send the sample Large
     self-test makes, `FEATURE_SEND`). Wait for `[workflow] <worker 1 title> shows planReady` in the run's log.
  6. The manager's commands run as the manager with
     `npm run drive -- do agent-commands.call '{"sessionId":"<manager rowId>","tool":"run_command","args":{"command":"workflow.<command>","session":"<worker rowId>","arg":"<arg>"}}'`,
     and their result is read with `agent-commands.result`.
  Then check, capturing each:
  1. the worker's row shows "plan approval" in the idle tone, no countdown runs, and the strip reads
     "Make · plan approval" with its actions
  2. the log holds `stage-held sent to <manager title> for <worker 1 title> (message #<id>)`, the manager's chat
     shows that message's body naming the plan file, and the manager's flow reads Reviewing
  3. `workflow.sendBackReview` from the manager: the row reads "revising", the worker gets `stage-sent-back`; when
     the worker's turn ends the row reads "plan approval" again. A second send-back is taken the same way; once
     that turn ends, a third send-back is refused with "2 of 2 used: approve it or hand it to the user"
  4. `workflow.handReviewToUser`: the hold ends, the strip reads "Make · ready" with no note line, and the
     command's ok text tells the manager to tell the user why
  5. worker 2, brought to `planReady` as in seed step 5: `workflow.approveReview` with `''` runs Clear & make
  6. worker 1 held again by a fresh feature turn (seed step 5): the user's Clear & make, clicked on the
     strip, runs, the log holds `review of <worker title> ended by the user: stage-released to <manager title>`, and
     the manager's chat starts no turn for it
  7. with a worker held: `npm run drive -- restart`, then `workflow.addSample` again as in seed step 3 (the drive
     action's enable does not survive a restart; the record does, 02 Decisions, An unregistered workflow): the
     worker is still held
  8. a worker with no manager (`chat.start` in another `projectDir`, then seed step 5 in it) reaches `planReady`
     and counts down as before
- **The installed wigley plugin** reading `review` with no config problem is checked by the run's close, after the
  app's `main` and then the `ai` repo are pushed and the plugin is updated (plan.md § Close order): a drive run's
  start shows no config problem naming `wigley`. It is the close's step because the push comes after this task.
- A check only the user's hands or eyes can settle goes in the wrap-up's `Not checked:` line, nowhere else.

GIVEN the gates WHEN they run THEN each passes
GIVEN a drive run seeded as above WHEN checks 1–8 run THEN each holds, with a capture for 1, 3 and 4

Tests: none added here.

Done when every gate passes and checks 1–8 hold, with the captures' paths in the Proof section.

Commit: none unless a fix was needed; a fix commits under its owning task's files.

## Proof

Commit b3e773abc · proof: live drive runs 20261206-214514-0f35 and 20261207-094033-9dcb: send-back, cap refusal, approve, hand to user, user's Clear & make, no-manager countdown pass; hold record unchanged (held, reviewer kept, no second stage-held) across drive restart · concerns: Managers-section tag and drive seed domain are follow-ups; Reviewing activity not observed
