# 06 — Facts on the worker-stopped event

Status: not started
Type: Task
Rung: hard · changes the mailbox's `StoppedWorker` contract the manager reads
Wave: 4 · Depends on: 05
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/mailbox/contract.ts` · modify `src/plugins/managers/main/stop-reports.ts` · test `src/plugins/managers/main/stop-reports.test.ts` · modify `src/plugins/managers/main/start.ts` · modify `docs/features/managers/design.md` (its stop-report section names the new fields, one paragraph, pointing at `docs/features/worker-stop-gates/design.md`)
Bookkeeping: remove the "**Result checks on a worker's stop**" bullet from `docs/features/followups.md`
Consumes:  `StopGate.outcomeOf`, `StopGate.eventSent`, `GateOutcome` ← 05 · `ChecksMainExports.factsOf`, `SessionFacts` ← 04
Produces:  `StoppedWorker` in `src/plugins/mailbox/contract.ts` gains `facts: SessionFacts | null`, `gate: GateOutcome | null`, `flagged: number`, as plan.md § File Structure writes them (the mailbox contract imports the two types from `checks/contract.ts` and `managers/main/stop-gate.ts`'s type — if that import breaks the plugin dependency rules in AGENTS.md, move `GateOutcome` to `src/plugins/checks/contract.ts` and record it under Contract changes)
Decisions:
- **Where.** `createStopReports` gains deps `factsOf` and `gate: Pick<StopGate, 'outcomeOf' | 'eventSent'>`; the event's build (`stopEvent`) becomes async where it reads `factsOf(workerId, sinceHeads)`. Only `worker-stopped` carries facts; `worker-ended` and `worker-stalled` keep `facts: null, gate: null, flagged: 0`.
- **Since.** Per worker, the heads of the last sent `worker-stopped` event's facts (`root → head`); empty before the first, so commits read from `base`. Updated when the event is sent.
- **Flagged** when any `CheckState` is not `passed`, any root has `deletedTests` or `skippedTests`, or `gate?.letThrough`. `flagged` counts this worker's `worker-stopped` events in a row that were flagged, this one included; an unflagged event sets it to 0. Kept in memory per worker, forgotten with the worker's other report state.
- **Dedupe.** The existing repeat key (manager, how, stage, last reply id, last user entry id, needsManager) stays; a deduped stop reads no facts.
- **Body lines**, appended after the reply lines, in this order and wording (one root per line for multi-root workers, prefixed `<root folder>: `; a line is left out when it has nothing to say):
  - `Checks: tests passed 14:02 · live none · typecheck stale (14:00).` — each `CheckState` as `<kind> <state>`, with the time for passed and failed, and the last run's time in parentheses for stale.
  - `Diff since <base short sha> on <branch>: <files> files, +<added> −<removed>.`
  - `Deleted tests: <paths, comma-separated, first 5 then "and <n> more">.`
  - `Skipped tests: <path:line, same rule>.`
  - `Commits since the last report: <n> (<m> pushed): <short sha> <subject>; …` — first 5 subjects.
  - `Stop gate: let through after 2 nudges; missing: <first missing line>…` when `letThrough`; `Stop gate: blocked <n> time(s), cleared.` when the gate blocked and the worker then cleared it.
  - `Facts unknown for <root>: <reason>.` per root with `unknown`.
  - `Flagged stops in a row: <n>.` when `flagged > 0` — the exact text `agent-plugin/rules/manager.md` keys on.
- `factsOf` is awaited with a 5 s cap; on timeout the event goes with `facts: null` and the body line `Facts not read: timed out.`, and `flagged` is unchanged.
- After `sendEvent` succeeds, call `gate.eventSent(workerId)`.
GIVEN a worker whose `tests` failed WHEN its `worker-stopped` event is built THEN `data.flagged` is 1, `data.facts.checks` holds the failed state, and the body holds `Checks: tests failed <HH:MM>.` and `Flagged stops in a row: 1.`
GIVEN three flagged events in a row WHEN the third is built THEN `Flagged stops in a row: 3.`; a following clean event has `flagged` 0 and no such line
GIVEN two events with commits between WHEN the second is built THEN its commits are only those after the first event's head
GIVEN the gate let a stop through WHEN the event is built THEN `data.gate.letThrough` is true and the body names the first missing line
Tests:     `stop-reports.test.ts` — add rows to its existing event-building test for each GIVEN (fake `factsOf`, fake gate), asserting the exact body lines; one row for the timeout.
Done when: `npm run typecheck` passes; the tests above pass; `npm run selftest -- --plugin managers` passes.
Commit:    one commit for the group, with the followups bullet removed

## Proof

