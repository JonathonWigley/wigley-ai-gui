# 07 — Final verification

Status: not started
Type: Task
Rung: standard · running the gates and a live check in the dev app through the drive skill
Wave: 4 · Depends on: 06 (runs last)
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
  home, never the user's app. Seed a manager and a worker linked by a presenter route with `reviews: true`, the
  worker's flow on the sample Large workflow (`npm run drive -- actions` lists the seeds), and bring the worker to
  `planReady` with a plan. Then check, capturing each:
  1. the worker's row shows "plan approval" in the idle tone, no countdown runs, and the strip reads
     "Make · plan approval" with its actions
  2. the manager gets one `stage-held` naming the plan file, and its flow reads Reviewing
  3. `workflow.sendBackReview` from the manager: the row reads "revising", the worker gets `stage-sent-back`, and a
     third send-back is refused with "2 of 2 used: approve it or hand it to the user"
  4. `workflow.handReviewToUser` with a note: the hold ends, the strip reads "Make · ready", and the note shows where
     plan.md § Decisions puts it
  5. `workflow.approveReview` with `''` on a fresh hold: Clear & make runs
  6. the user's Clear & make on a held worker runs and records `stage-released`, with no interrupt to the manager
  7. restart the drive run with the hold in place: the worker is still held
  8. a worker with no manager reaches `planReady` and counts down as before
- **The installed wigley plugin** reading `review` with no config problem is checked by the run's close, after the
  app's `main` and then the `ai` repo are pushed (05, Push order) and the plugin is updated: a drive run's start
  shows no config problem naming `wigley`. It is the close's step because the push comes after this task.
- A check only the user's hands or eyes can settle goes in the wrap-up's `Not checked:` line, nowhere else.

GIVEN the gates WHEN they run THEN each passes
GIVEN a drive run seeded as above WHEN checks 1–8 run THEN each holds, with a capture for 1, 3 and 4

Tests: none added here.

Done when every gate passes and checks 1–8 hold, with the captures' paths in the Proof section.

Commit: none unless a fix was needed; a fix commits under its owning task's files.

## Proof
