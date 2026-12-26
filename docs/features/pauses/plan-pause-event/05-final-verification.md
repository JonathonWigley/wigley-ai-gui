# 05 — Final verification

Status: done
Wave: 3 · Depends on: 04 (it runs on the final code)
Plan: [plan.md](plan.md)

Files:     none
Trees:     wigley-ai-gui@main
Consumes:  none
Produces:  none
Decisions: a drive run with the real harness and the fake system stats counts a stopped app process as sleep, since the fake has no `asleepMs`; that is how a sleep is staged without putting the Mac to sleep

## Checks

- C1: a real Claude agent, and a subagent it started, each get the pause on the result of the Bash call that was running, in the approved words · shown by: a drive run that stops the app's main process for over 60 s while each runs a `sleep`, and the text in both transcripts
  Proof: drive run on f17298d9a, session 31b2970b, app process stopped 64 s: main 'Paused 1m 04s: the Mac was asleep. This command ran for 28s.', subagent the same with 30s; read the hook attachment with transcript-recall 31b2970b-4512-4ef8-9281-392de7f3bef0 --all --kind attachments --kind replies --grep Paused
  Review: proven · app built 00:54:29, after f17298d9a; session 31b2970b and its subagent's own transcript each hold the note on their one Bash result: 1m 04s, ran for 28s and 30s · reviewer, live run
- C2: a stopped turn's next message starts with the pause note, folded in the chat as other app notes are · shown by: a drive run and its screenshot
  Proof: drive run on f17298d9a, session 00d7867e: the message after a stop opens '[note from app:pauses] Paused 1m 07s: the user stopped you.'; .drive/pauses/screenshots/told.png shows it folded as 'from the app · note · Pau…'
  Review: proven · session 00d7867e: stopped at 07:32:08Z, and the message at 07:33:15Z opens with the pauses note, 1m 07s; told.png shows it folded above 'Say ok.' · reviewer, live run
- C3: the hook's cost per tool call is under 100 ms with nothing owed · shown by: the median of 20 timed runs
  Proof: 20 runs of hook.py on the live channel of drive row 499719dd, nothing owed: median 50 ms, repeated 42 ms (max 76)
  Review: proven · time_hook.py makes 20 runs against the drive row; its output is quoted, not saved: median 50 and 42 ms. Under heavy load an earlier run had a median of 104 ms, bare python3 56 ms · reviewer, live run
- C4: typecheck, lint, the unit tests, the hook's Python tests and `npm run selftest -- --plugin chat,demo` pass · shown by: their output on the final commit
  Proof: on f17298d9a: tsc clean, npm run lint clean, 3782 picked unit tests and 3 Python tests pass; selftest chat,demo fails one step (chat resting session, iagainEscapeEnter), which fails the same on the base 25d0234d5; logs /private/tmp/claude-502/-Users-jonathonwigley-Documents-ai/828463f8-1d83-46c0-b36e-03a5b50f796f/scratchpad/selftest3.log and base1.log; an earlier run (/private/tmp/claude-502/-Users-jonathonwigley-Documents-ai/828463f8-1d83-46c0-b36e-03a5b50f796f/scratchpad/selftest2.log) failed a config reload step that passed in the other two
  Review: not-proven · no self-test run passed: selftest3.log fails iagainEscapeEnter, as base1.log does without this change, and selftest2.log fails 19 steps from a config reload; no saved output found for the 3782 unit tests · reviewer, live run
  Review: accepted · ruled by the manager Auri, message 16916: iagainEscapeEnter is an unstable step from before this change · manager
- C5: the words read right after a real night of sleep · shown by: not checked
  Review: not-checked · only a real night of sleep settles it · builder
  Proof: not checked: only a real night of sleep settles it, named in the result for the user
  Review: not-checked · only a real night of sleep settles it · builder
