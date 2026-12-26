# 05 — Final verification

Status: not started
Wave: 3 · Depends on: 04 (it runs on the final code)
Plan: [plan.md](plan.md)

Files:     none
Trees:     wigley-ai-gui@main
Consumes:  none
Produces:  none
Decisions: a drive run with the real harness and the fake system stats counts a stopped app process as sleep, since the fake has no `asleepMs`; that is how a sleep is staged without putting the Mac to sleep

## Checks

- C1: a real Claude agent, and a subagent it started, each get the pause on the result of the Bash call that was running, in the approved words · shown by: a drive run that stops the app's main process for over 60 s while each runs a `sleep`, and the text in both transcripts
- C2: a stopped turn's next message starts with the pause note, folded in the chat as other app notes are · shown by: a drive run and its screenshot
- C3: the hook's cost per tool call is under 100 ms with nothing owed · shown by: the median of 20 timed runs
- C4: typecheck, lint, the unit tests, the hook's Python tests and `npm run selftest -- --plugin chat,demo` pass · shown by: their output on the final commit
- C5: the words read right after a real night of sleep · shown by: not checked
