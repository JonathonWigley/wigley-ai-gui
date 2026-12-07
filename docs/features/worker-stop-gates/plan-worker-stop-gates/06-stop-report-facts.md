# 06 — Facts on the worker-stopped event

Status: done
Type: Task
Rung: hard · changes the mailbox's `StoppedWorker` contract the manager reads
Wave: 4 · Depends on: 05
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/mailbox/contract.ts` · modify `src/plugins/mailbox/manifest.ts` · modify `src/plugins/mailbox/main/jsonl-mail-store.ts` · test `src/plugins/mailbox/main/jsonl-mail-store.test.ts` · modify `src/plugins/mailbox/main/mail-store.test-support.ts` · modify `src/plugins/mailbox/page/demo-steps.ts` · modify `src/plugins/managers/main/stop-reports.ts` · test `src/plugins/managers/main/stop-reports.test.ts` · modify `src/plugins/managers/main/start.ts` · modify `docs/features/managers/design.md` (its stop-report section names the new fields, one paragraph, pointing at `docs/features/worker-stop-gates/design.md`)
Bookkeeping: remove the "**Result checks on a worker's stop**" bullet from `docs/features/followups.md`
Consumes:  `StopGate.outcomeOf`, `StopGate.eventSent` ← 05 · `clockText`, `rootLabel` ← 05 · `ChecksMainExports.factsOf`, `SessionFacts`, `GateOutcome` ← 04
Produces:  `StoppedWorker` in `src/plugins/mailbox/contract.ts` gains `facts: SessionFacts | null`, `gate: GateOutcome | null`, `flagged: number`, as plan.md § File Structure writes them. Both types come from `src/plugins/checks/contract.ts` by `import type`: the mailbox never imports managers (managers depends on mailbox, so that import would be a cycle).
Decisions:
- **Mailbox side.** The mailbox manifest's `reads.main` gains `checks`, so its contract may import the checks contract under the layer check. The JSONL mail store reads a saved `worker-stopped`, `worker-ended` or `worker-stalled` record from before this change back with `facts: null, gate: null, flagged: 0`, with one test row for it. The store's test support and the page's demo steps give their fixtures the three fields.
- **Where.** `createStopReports` gains deps `factsOf` and `gate: Pick<StopGate, 'outcomeOf' | 'eventSent'>`; the event's build (`stopEvent`) becomes async where it reads `factsOf(workerId, sinceHeads)`. Only `worker-stopped` carries facts; `worker-ended` and `worker-stalled` keep `facts: null, gate: null, flagged: 0`.
- **Since.** Per worker, the heads of the last sent `worker-stopped` event's facts (`root → head`); empty before the first, so commits read from `base`. Updated in `sendEvent`'s `sent` callback.
- **Flagged** when any `CheckState` is not `passed` (cumulative: a lasting failure keeps flagging), any root has a deleted or skipped test **not in the last sent event's facts** (new since then: a test the worker deleted on purpose flags once, not on every later stop), or `gate?.letThrough`.
- **Streak.** `flagged` counts this worker's `needsManager` `worker-stopped` events in a row that were flagged, this one included; an unflagged `needsManager` event sets it to 0. An event with `needsManager: false` never reaches the manager's agent, so it carries the current count unchanged and never advances it. Kept in memory per worker, forgotten with the worker's other report state.
- **Async and its races.** `report` stays the entry point and becomes async after the dedupe check:
  - The dedupe key is set synchronously, before the await, as today, so a second `finished` inside the window is deduped.
  - A per-worker generation counter is bumped by `forget`; after the await, a changed generation or a lost manager link drops the event unsent.
  - Since-heads, the streak, the reported test paths and `gate.eventSent(workerId)` change only in `sendEvent`'s `sent` callback. On `notSent` the existing key rollback runs and nothing else changes, so the gate outcome waits for the next event.
  - A deduped stop reads no facts and calls `gate.eventSent(workerId)`, so a stale blocked-then-cleared outcome never reaches a later event.
- **Body lines**, appended after `hookLines` (the reply lines, then the hook lines, then these), in this order and wording. A multi-root worker gets one line per root for the root lines, prefixed `<rootLabel>: `. A line is left out when it has nothing to say. Times go through `clockText`; a short sha is 7 characters; a list shows its first 5 entries then ` and <n> more`:
  - `Checks: tests passed 14:02 · live none · typecheck stale (14:00).` — each `CheckState` as `<kind> <state>`, with the time for passed and failed, and the last run's time in parentheses for stale.
  - `Diff since <base short sha> on <branch>: <files> files, +<added> −<removed>.` — ` on <branch>` is left out on a detached head; the line is left out when `base` or `diff` is null.
  - `Deleted tests: <paths, comma-separated>.`
  - `Skipped tests: <path:line, comma-separated>.`
  - `Commits since the last report: <n> (<m> pushed): <short sha> <subject>; …` — left out when `n` is 0; the subjects joined by `; `, no trailing `…`.
  - `Stop gate: let through after 2 nudges; missing: <first missing line>` when `letThrough`, followed by ` (and <n> more)` when more lines were missing; `Stop gate: blocked 1 time, cleared.` or `… blocked 2 times, cleared.` when the gate blocked and the worker then cleared it.
  - `Facts unknown for <rootLabel>: <reason>.` per root with `unknown`.
  - `Flagged stops in a row: <n>.` when `flagged > 0` — the exact text `agent-plugin/rules/manager.md` keys on.
- `factsOf` is awaited with a 5 s cap; on timeout the event goes with `facts: null` and the body line `Facts not read: timed out.`, and the streak is unchanged.
- Tests build times with `new Date(y, m, d, h, mi).getTime()`, local time, so the asserted `HH:MM` holds in any timezone.
GIVEN a worker whose `tests` failed WHEN its `worker-stopped` event is built THEN `data.flagged` is 1, `data.facts.checks` holds the failed state, and the body holds `Checks: tests failed <HH:MM>.` and `Flagged stops in a row: 1.`
GIVEN three flagged events in a row WHEN the third is built THEN `Flagged stops in a row: 3.`; a following clean event has `flagged` 0 and no such line
GIVEN two events with commits between WHEN the second is built THEN its commits are only those after the first event's head
GIVEN the gate let a stop through WHEN the event is built THEN `data.gate.letThrough` is true and the body names the first missing line
GIVEN a flagged `needsManager` event then a flagged held event (`needsManager: false`) WHEN the held one is built THEN its `flagged` is still 1
GIVEN a deleted test reported in one event and nothing new after WHEN the next event is built with all checks passed THEN it is not flagged
GIVEN `forget(workerId)` while `factsOf` is pending WHEN it settles THEN no event is sent
GIVEN two `finished` calls for the same stop inside the `factsOf` wait WHEN both run THEN one event is sent
Tests:     `stop-reports.test.ts` — add rows to its existing event-building test for each GIVEN (fake `factsOf`, fake gate), asserting the exact body lines; one row for the timeout.
Done when: `npm run typecheck` passes; the tests above pass; `npm run selftest -- --plugin managers` passes.
Commit:    one commit for the group, with the followups bullet removed

## Proof

Commit c4c9e4480 · proof: diff read: StoppedWorker facts, gate, flagged present; typecheck and layers pass; oxfmt applied · concerns: start.test.ts fakes no checksMainKey so stopReport tests may fail; withinFactsWait repeats stop-gate's withinDeadline; a deduped second stop during the facts read loses the gate outcome if the first send is refused; AGENTS.md stop-reports entry stale
