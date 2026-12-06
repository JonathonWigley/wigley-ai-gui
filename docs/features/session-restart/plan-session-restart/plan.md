# Session restart — plan

Feature: session restart (`/restart`) · Implements: none · Ticket: none (intake I86, harness domain)
Target: `main` of wigley-ai-gui · Written: 2026-12-05

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

The user types `/restart` in any session's chat, a manager's or a worker's, and the session loads the current
pinned rules (`addRowInstructions`: manager rules, standing instructions, role settings), plugins, skills and
settings. The row, its conversation and its worker links stay. Afterwards the session carries on from a compaction
summary, and nothing else in the app sees a process end: held forms stay held, queued deliveries wait, and neither
`processEnded` nor the old process's `sessionEnded` fires. The restart's compaction signals its turn start and
finish like any app compaction. Only the user runs it. It has no palette command, menu item or agent tool, and no all-managers form: the
user types it in each session (user's answers, round 1796533339-855445fc).

## Architecture

Chat main gets one deep call, `restart(sessionId)`, next to `clear` in `src/plugins/chat/main/chat-sessions.ts`. It
waits for idle, ends the old process and awaits that end, reads the roles again, starts the process as a resume of
the same host id, then starts an app compaction. A resume alone keeps the conversation's first-start system prompt
(R36.1). The compaction on the resumed process takes the new one (R36.2), and over the app's stream-json input the
same process follows the new pin from then on (R36.4, measured at plan time). The swap is hidden inside chat. `running`
stays true, the old process's events stop being live (`processStarts` bumped), and neither `processEnded` nor its
`sessionEnded` fires. Every listener on process
state therefore stays as it is, including the forms review hold (R36.3), the job runner, auto-retro and factory. No
listener gains a "restarting" flag to honour.

The page registers `/restart` as an app slash command beside `/clear` (`src/plugins/chat/page/clear-commands.ts`
is the pattern), calling a new `restart` channel call. Agents cannot reach it, because the call is on the page
channel only and stays off `ChatMainExports`.

```
user types /restart ──> page restart-command.ts ──channel 'restart'──> chat main restart(sessionId)
                                                                         │ busy? notice, wait for idle
                                                                         │ end old process (await), running stays true
                                                                         │ roles refresh → start(resume = host id)
                                                                         │   └─ addRowInstructions asked (current pin)
                                                                         │ app compaction 'Restart: loading current rules'
                                                                         └ compactionEnded done → notice 'Session restarted: …'
```

## Preconditions

`wigley:make` re-runs each check before the first subagent starts:

- The base is current: `git -C <worktree> fetch origin && git -C <worktree> rebase origin/main` (or a merge when
  the branch is shared). Two peer plans touch `src/plugins/chat/contract.ts` and may land first: Messaging Rebuild
  (`plan-messaging-rebuild`, also changes how chat delivers messages) and Completion Notices
  (`plan-completion-notices`, adds `ChatMainExports.isMailOnlyTurn`). After the rebase, re-read
  `ChatChannel` in `src/plugins/chat/contract.ts` and the forms review hold's listener
  (`grep -n "running" src/plugins/forms/main/review.ts`). Confirm the hold still releases only on a `running` flip,
  and fix any name tasks 01–02 use.
- Instruction Scopes (`plan-instruction-scopes`, task 06) adds next-turn notes of changed standing blocks. It
  resets each row's baseline at every process start that reads the pin, so a restart needs no hook (their answer,
  chatroom 6416). If it has landed, check that `grep -rn "ledgerByRow" src/plugins/managers` shows the reset in the
  start path. If it has not landed, there is nothing to do.
- `grep -n "async function clear\|function endForClear\|function restingStartOf\|function compact(" src/plugins/chat/main/chat-sessions.ts`
  finds all four (measured at plan time at 5848, 5829, 4298, 4527; re-verify).
- `grep -n "compact(): void" src/contracts/agent.ts` holds. `AgentProcess.compact()` throws while not idle and is
  always followed by a `compactionStarted` and `compactionEnded` pair.

## Docs written ahead

Committed with this plan; task 03 re-reads them against the code and drops each "planned … not built yet" mark:

- `docs/features/agent-chat/design.md` § Restart: the whole behaviour (when, steps, one continuous process, failure,
  notice texts)
- `agent-plugin/rules/manager.md` § Standing instructions: what `/restart` does for a manager
- `agent-plugin/skills/manager-handoff/SKILL.md`: the description and § How a handoff starts send a plain "restart"
  or "reload" ask to `/restart` first

## Mandatory Reads

- `docs/features/agent-chat/design.md` § Clear and § Restart (the bullets after **Sign-in** and before
  **Sign-in identity**)
- R36, `~/wigley-agents/research/reports/2026-12-06-manager-restart-resume/report.md` (three findings)
- `AGENTS.md` § Intent, the chat plugin's entry in § Architecture (`grep -n "app slash commands" AGENTS.md`), and §
  README, changelog and boundary
- skills `wigley:writing-code`, `wigley:writing-tests`

## Design Overview

- **Name**: Restart, `/restart` (the user's word). No alias, no palette command (`/clear` has none either).
- **Waiting**: during a turn, a compaction or an attach, the restart is pending. It shows the info notice
  `Restart waits for the turn to end` and runs at the row's next idle, before any queued row is written. While a
  restart is pending or running, `/restart` adds nothing.
- **Rows with nothing to reload**: a row with no host id, a pending clear or nothing sent shows `Nothing to restart: this session's next start loads
  the current rules` and does nothing. A resting row with a host id starts as below, with no process to end.
- **Swap**: `await process.end()` comes before the start, so two processes never write one transcript. That is
  unlike `clear`, whose end is fire-and-forget because its fresh process uses a new transcript. `running` is not
  set false. The old process's `ended` is not live, so it raises no `processEnded`, exit notice or turn-finished
  mark. `pid` takes the new process's value.
- **Start**: a restart-only helper (history read, roles refresh, `startProcess(…, true)`), not `startResting`,
  which refuses while `running` is true and writes the first queued row. `addRowInstructions` is asked as at any
  start. A send during the restart queues until its compaction has started (`restartRunning`). Mode, model and effort come from the row as at a relaunch.
- **Compaction**: once the new process is idle, chat main's own app compaction runs with the reason
  `Restart: loading current rules`. Its `compactionEnded` outcome `done` adds `Session restarted: current rules
  loaded`. Any other outcome, or a refused start, adds the error notice `Restarted, but the compaction failed: the
  old rules are still loaded (<reason>)`. Messages queued meanwhile go out after the compaction, as for any app
  compaction.
- **Kept**: entries, queue, delivery hold, review holds, owner, role, headless flag, active time and controls.
- **Failure**: a start that throws rests the row with `Restart failed: <reason>` and rejects the channel call. The
  page toasts it as with any slash command failure.
- **Out of scope** (Decided): every relaunch still resumes with the first-start rules (R36.1), and the user asked
  for a command, not an automatic compaction. No managers-plugin change.

## File Structure

- modify `src/plugins/chat/main/chat-sessions.ts`: `ChatSessions.restart(sessionId): Promise<void>` and its helpers
  (01)
- modify `src/plugins/chat/contract.ts`: `ChatChannel` gains `restart(sessionId: string): Promise<void>` beside
  `clear` (01)
- modify `src/plugins/chat/main/start.ts`: `api.channel.handle('restart', …)` with `ignoredInPreview`, as `clear`
  (01)
- test `src/plugins/chat/main/chat-sessions.test.ts` (01)
- create `src/plugins/chat/page/restart-command.ts`: `addRestartCommand(deps): Disposable` (02)
- test `src/plugins/chat/page/restart-command.test.ts` (02)
- modify `src/plugins/chat/page/start.ts`: registers it after `addClearCommands` (02)
- modify `CHANGELOG.md`: one `### Added` line under `## Unreleased` (02)
- modify the three docs above (03)

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 02 → 03 → 04

### Wave 1
- [x] [Chat main restart](01-chat-main-restart.md)

### Wave 2
- [x] [The /restart command](02-restart-command.md) — after 01

### Wave 3
- [x] [Doc re-read](03-doc-re-read.md) — after 01, 02

### Wave 4
- [ ] [Final verification](04-final-verification.md) — after 03

## Run log

Review base: 1d02835cd056059d66468cd21be055eb1c56efd2

### Groups
- 01 · deep · 7ee28b283 · diff read: restart in ChatSessions, ChatChannel and start.ts handler present, ChatMainExports untouched; typecheck passes; lint's chat files clean after an oxfmt commit (73e012db9), pre-existing lint failures elsewhere (managers card-line test layer import, managers layout.css raw length, other files' format) untouched · concerns: interrupt hold cleared by beginProcess so held rows may write after the restart compaction; restartedProcessStart relies on end() resolving after ended; idle handling for a pending restart spread over three call sites; tests chain flushRestart (10 flushes)
- 02 · standard · c4c0c71bf · diff read: addRestartCommand present in restart-command.ts, wired and disposed in page/start.ts, CHANGELOG Added line; typecheck passes; lint shows only the known pre-existing failures · concerns: the worker ran no tests or formatter; the main agent ran oxfmt (no changes)
- 03 · standard · 079a27432 · diff read: plan marks removed, § Restart matches rulings and code texts, § Clear clause added; manager-handoff mentions checked, unchanged; lint names none of the three files · concerns: the claim 'Only the user runs it: it has no command, menu item or agent tool' was left unverified by the worker
### Contract changes
- Swap step 1 letGoOfProcess(session): as planned → letGoForRestart(session) (returns only written or sent-not-taken-in messages; unsent queued rows and their review waiters stay; returnAllHeld now calls a deepened returnHeld(session, rows); settleReviewsAwaitingTurn takes turn | null) · why: letGoOfProcess empties the whole queue, contradicting Kept: queue · consumers: none · group 01
- 02: addRestartCommand deps gain log: PluginLog, for the skip-when-registered log line; no consumers
### Rulings
- Busy also counts a compaction asked for but not started and a written message not yet taken in — else a resting start's first idle restarts and returns the message it just wrote — a restart waits one extra idle · group 01 · group 01
- Restart-running blocks writes only in the starting stage; a pending restart is skipped explicitly at the three idle points — a pending restart can never block sends for good — a send path outside those points could write ahead of a pending restart · group 01 · group 01
- A waiting or running restart is dropped when the row rests, clears, closes or detaches; clear and compact are refused only while the restart starts — no stuck restart state — a user's clear during the restart's compaction drops its notice · group 01 · group 01
- A compaction that does not start shows 'Restarted, but the compaction failed: … (not started)' then writes the queue's first row — plan named the notice, not the queue — none seen · group 01 · group 01
- 02: a name already registered returns a no-op Disposable, so start.ts disposes restart and clear registrations unconditionally · group 02
### Review rounds
- Review 1 (1d02835cd..ea95ee2f5): NEEDS FIXES — 5 Important, 2 Minor; lead-applied 835790175 (prose-only, None); repo takes every recommendation: open findings 2, 3, 4, 6 take their recommended picks; writeNextQueued seam → Follow-up
- Fix range ee89c8291 — tier High: process-lifecycle and event changes (processEnded/sessionEnded, busy waits, interrupt hold) → re-review, correctness lane
- Re-review 1 (ee89c8291): NEEDS FIXES — 3 Important (#1 not-started write ignores interrupt hold, #2 background wait stalls the queue, #3 failed attach keeps a waiting restart), 4 Minor, 1 pre-existing doc; #1–#5 and #6 are repeats of R1 mechanisms (interrupt hold, busy-for-restart, drop on rest, close mid-swap) → step 7 list; picks: #2 option (a) with a background-wait notice, #5 notice by cause
- Fix range 2dda61cf4 — tier High: queue-flow and restart-timing changes → re-review 2 (last cycle), correctness lane
- Re-review 2 (2dda61cf4): NEEDS FIXES — 1 Important (open, repeat: a background-only wait runs only at a later harness idle), 3 Minor, 1 pre-existing open. Cycles spent: repo takes every recommendation, no form. Picks: #1 accept the delay, document it, Follow-up (step back on where a waiting restart runs, with the writeNextQueued seam); #2 #4 fix now; #3 fix now: work notice whenever outside work runs; #5 Follow-up
- Last fix pass 07ca332cd — tier Medium: queue-release order at idle points; no re-review per step 8.1, covered by the test gate and live session
### Test gate
