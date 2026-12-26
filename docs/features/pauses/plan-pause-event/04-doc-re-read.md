# 04 — Doc re-read

Status: done
Rung: standard · default
Wave: 3 · Depends on: 01 (its behaviour), 02 (its behaviour), 03 (its behaviour)
Plan: [plan.md](plan.md)

Files:     modify `docs/features/pauses/design.md`
Trees:     wigley-ai-gui@main
Consumes:  none
Produces:  none
Decisions: the design matches the committed code · its `Planned:` line goes

## Checks

- C1: every line of the design is true of the code · shown by: the reviewer's read of both
  Proof: re-read against 04e98f81d; the Planned line is gone and the replay limit added
  Review: wrong · design.md says sleep inside another pause is told as sleep and taken off it; start.ts:103-107 books sleep only for running agents, so sleep during a limit or a stop with nothing running stays in that pause · reviewer
  Review: proven · read every line against c8ea1b9b8: the pausedMs, ends, waited-call and plugin-restart lines each match pause-book.ts, start.ts and sleep-watch.ts; round 1's untrue line is replaced · reviewer, round 2
