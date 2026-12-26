# Pause event — plan

Feature: pauses · Card: auri/I4320 · Implements: none · Ticket: none
Target: main · Written: 2026-12-26

REQUIRED SUB-SKILL: Use wigley:build to implement this plan

## Goal

auri/I4320. Every agent whose work was held up is told, once, for how long and why, on the result of the command that
was paused or its next one, with how long the command really ran.

## Architecture

A main-only plugin `pauses` owns one record of pauses. Sources open and close pauses in it; two outlets (a tool hook and
chat's send prefix) tell each agent what it is owed. Task 01 adds the two readings it lacks: the machine's total time
asleep, and the harness's failed requests. `docs/features/pauses/design.md` is the behaviour.

It moves to the two-process backend (auri/D4121) as is: the record and its sources to the agent host, `asleepMs` and the
gap check to the command host.

## Preconditions

- wigley-ai-gui read at `25d0234d5`: `git merge-base HEAD origin/main`
- A tool hook's `additionalContext` reaches the main agent and a subagent, on `PostToolUse` and `PostToolUseFailure`
  (CLI 2.1.356, one Haiku run). A Bash call that outruns its timeout fires `PostToolUse` as it moves to the background.
- Python's `CLOCK_MONOTONIC_RAW` minus `CLOCK_UPTIME_RAW` is the time asleep since boot on this Mac:
  `python3 -c "import time;print(time.clock_gettime(time.CLOCK_MONOTONIC_RAW)-time.clock_gettime(time.CLOCK_UPTIME_RAW))"`
- The CLI prints `system`/`api_retry` with `attempt`, `max_retries`, `retry_delay_ms` and `error_status`, null when no
  connection was made. Whether a subagent's retry names its parent is not known, so no task rests on it.

## Docs written ahead

- `docs/features/pauses/design.md`, committed with this plan

## Mandatory Reads

- `AGENTS.md`, `.agents/skills/drive/SKILL.md`

## Design Overview

The user decided (form 1798265209-14f086ef): every agent that was held up is told, helpers included, right on the result
of the paused command; the words say how long, why and how long the command really ran: "Paused 15m 25s: the Mac was
asleep. This command ran for 1s."

Limits from the brief: nothing keeps the Mac awake; a background timer keeps its place across a sleep; the words give
the fact and the reason and no advice; a limit carries its reset time and nothing acts on it.

Out of scope: restarting sessions after a limit, restart notes that failed on sleep, pauses kept over an app restart.

## File Structure

New: `src/plugins/pauses/` (`manifest.ts`, `contract.ts`, `main/`), `agent-plugin/scripts/pauses/`.
Changed: the agent event type and its Claude adapter, `SystemStats` and its adapters, the plugin lists, the hook list.

## Tasks

Critical path: 01 → 02 → 04

### Wave 1
- [x] [Readings: time asleep and failed requests](01-readings.md)
- [x] [The tool hook](03-tool-hook.md)

### Wave 2
- [x] [The pauses plugin](02-pauses-plugin.md) — after 01, 03

### Wave 3
- [x] [Doc re-read](04-doc-re-read.md) — after 01, 02, 03
- [x] [Final verification](05-final-verification.md)

## Hand-off

Unsettled: nothing that is the user's.

Watch read, one gap: the reply Claude makes up when it gives up on retries read as a recovery. Closed in 01 (what counts
as a reply, and C3's lines) and in 02 (a block closes an open network pause).

## Run log

Review base: 81325072af895f42f42a51ced875893962f1a2cc

### Groups
- 01 · hard · d555155cf · 236 tests passed in the two files · concerns: no real api_retry output was captured: the lines follow the plan's field list
- 03 · standard · b8cc5a8f2 · 3 Python tests passed; the hook list test passes at 04e98f81d · concerns: one Python start, about 45 ms, after every tool call
- 02 · deep · 04e98f81d · 24 tests passed · concerns: a limit and a user stop that overlap are both told in full
- 04 · standard · 52de97b18 · docs only · concerns: none
- 04 · standard · c8ea1b9b8 · reviewer read every line against the code, round 2 · concerns: none
- 05 · deep · 5ffa07507 · concerns: one missed config reload in three self-test runs, cause unknown
### Contract changes
- 01: a turn's end no longer ends the failing state, so a subagent's later reply still sends requestsRecovered; the next turn's start still ends it with no event · review round 1
### Rulings
- asleepMs rounds to whole ms and rejects when python3 prints no number · group 01
- a pause that ended in a replay is not told: when it ended is unknown · group 02
- growth under 1 s is no sleep, and a reading over 3 s counts as failed: the hook gives up at 5 s · group 02
- a block starts once chat marks the row blocked, at the refusal's time, so a refused note or swap turn is no pause · group 02
- supersedes the reading cap above: the hook gives up at 3 s, so a reading over 1.5 s counts as failed and a pause is not taken past 2.5 s · review round 1
- a stop or a block ends at the start of the next turn the main agent works in; a turn a slash command starts is none · review round 1
- the run time is left out when the harness's duration_ms shows the call waited first · review round 1
- sleep with no agent running stays inside the open pause; the design says so · review round 1
### Fixes in place
- src/shared/agent-plugin.test.ts — the pinned hook list lacked the new hook — two rows added · group 03
### Review depth
- second bug hunt: yes · lifecycle, async readings and a shared contract (High)
### Review rounds
- Round 1 · 52de97b18 · changes asked: 15 findings from two readers, all fixed in c8ea1b9b8
- Round 2 · c8ea1b9b8 · changes asked: three low-risk leftovers, fixed in f17298d9a
- Round 3 · f17298d9a · clean: no open finding
### Test gate
- on 5ffa07507: typecheck, lint, 4892 picked tests, 3 Python tests pass; self-test accepted with one unstable step
