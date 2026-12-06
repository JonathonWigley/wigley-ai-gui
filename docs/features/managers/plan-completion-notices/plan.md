# Completion notices — plan

Feature: managers · Implements: none · Ticket: none (harness intake I81, decision D59)
Target: app `completion-notices` (built on `messaging-rebuild` after its task 10); `ai` `main` for task 06 · Written: 2026-12-05

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

A manager tells the user in its own main chat, unasked, when work the user asked for finishes or takes a major turn
(it failed, stopped for good, or its scope changed against the ask), with what the user owes next — even in a turn
that worker messages alone started, which today draws nothing in the manager's chat. It draws as a plain manager
message, marks the manager's row with the existing dot and toast, and is checked live by a Stop hook and after the
fact by a retro script check.

## Architecture

- **chat (page)**: a new page seam `addMessageTool(toolName)`; a registered tool's call draws as a plain assistant
  message of its agent and is never hidden by the mail-only-turn rule. Chat still knows no manager.
- **chat (main)**: a new read `isMailOnlyTurn(sessionId)` so a hook can ask, mid-turn, whether mailbox messages alone
  started the running turn.
- **managers (main)**: the `tell_user` tool (manager main agent only; marks the row) and the `managers.completionCheck`
  hook handler that answers the Stop hook from a per-turn tracker.
- **managers (page)**: registers `tell_user` with chat's seam. The demo seeds no chat entries, so the drawn message is
  proved by task 08's drive run, through a `fake: tell` trigger task 04 adds to the fake harness.
- **agent-plugin**: `scripts/completion-check/hook.py` on `Stop`, blocking a manager's stop once with a reminder.
- **ai repo, wigley marketplace retro**: manager check `M54` reports turns that took in a worker result with no
  `tell_user` or `ask_round`.
- **mailbox**: read only (`MailboxMainExports.messagesOf`, `MailMessage.kind`). No mail contract change.

## Preconditions

Re-run each at make preflight; the plan was written against the plan text of `messaging-rebuild` task 10 and 14, not
their code.

- `messaging-rebuild` task 10 is committed: `grep -n 'export function mailTurnEntryIds' <rebuild worktree>/src/plugins/chat/mail-turns.ts`
  prints one line. At plan time (rebuild tip `66c4755d1`) it did not: wave 2 of that plan was running. Rebase
  `completion-notices` onto the rebuild tip its session names (it rebases its branch before each wave), then read
  `src/plugins/chat/mail-turns.ts`, `chat/page/entry-list.ts` and `chat/contract.ts` there and fix any name in tasks 01
  and 03 that differs from this plan.
- For task 06 only: `messaging-rebuild` task 14 (retro scripts read mail) has landed on `ai` `main`:
  `grep -n '"mail"' <ai>/wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/replies.py` prints a line.
  Until then task 06 waits; nothing else depends on it.
- Free check id: `grep -ho 'check("M[0-9a-z]*"' <ai>/wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/*.py`
  — highest `M53` at plan time, so `M54` is free; re-check.
- Claude Code's Stop hook blocks with `{"decision": "block", "reason": "<text>"}` on stdout and sets
  `stop_hook_active: true` on the stop that follows (https://code.claude.com/docs/en/hooks § Stop; read through a
  summary at plan time, low-confidence: re-read the page at preflight, before any wave; a difference changes tasks 03
  and 05 before code is written).
- For task 04 and the drive run in 08: `messaging-rebuild` task 20 (`mailbox.send` drive action) is committed:
  `grep -n "'send'" <rebuild worktree>/src/plugins/mailbox/main/drive-actions.ts` prints a line. Until then 08's
  drive run waits.

## Docs written ahead

Commit `e2686d3e2` on `completion-notices`: `agent-plugin/rules/manager.md` (Tell the user bullet, tools list,
finished-worker order), `docs/features/managers/design.md` (Hiding exception, Telling the user, The completion check),
`README.md` (`tell_user` tool row, `scripts/completion-check/` Stop hook row).

## Mandatory Reads

- `AGENTS.md` (app repo root) through its last line; `DESIGN.md` for task 08's screenshot
- `agent-plugin/rules/manager.md` § Speaking for your workers (as committed in `e2686d3e2`)
- `docs/features/managers/design.md` § The manager's chat; `docs/features/agent-chat/design.md` § chat-only rows
- `<rebuild plan>/10-chat-envelope.md` (mail-turns names), `<rebuild plan>/09-messages-section.md` § Reply keeper
- `~/Documents/ai/AGENTS.md` and `~/wigley-agents/WigleyRepos.md` for task 06

## Design Overview

```
worker result ──mail──▶ manager turn (mail-only)
                          │  tell_user(text) ──▶ managers main: sessions.mark(row, "Message from <label>")
                          │                       chat page: tool entry drawn as assistant message, not hidden
                          ▼
                        Stop ──▶ completion-check/hook.py ──relay──▶ managers.completionCheck
                                   ◀── { remind: true, text } when mail-only ∧ took in result|worker-stopped
                                                                 ∧ no tell_user ∧ no ask_round this turn
                                   ──▶ {"decision":"block","reason":text}   (once: stop_hook_active passes)
retro ──▶ M54: mail/event turn took in result|worker-stopped, no tell_user, no ask_round ──▶ candidate miss
```

Decisions (user, form 1, 2026-12-05): the manager marks it with a tool; it counts completions of items the user asked
for plus failures, work stopped for good and scope changes, each with what the user owes; it draws as **a plain
message, no card** (user note: "the manager is expected to send messages that are important"); away: row dot and toast
only, no OS notification; checked by both a Stop hook and a script check.

Decided by the agent (shown as notices): built on the mailbox rebuild with no mail contract change; the notice speaks
in the manager's voice (D35); M3's short-reply check needs no change, since `tell_user` text is a tool input, not
`Turn.reply`; the notice-form stopgap rule is replaced in the same change (docs ahead); the mark fires from the tool
call (mid-turn), leaving the turn-end skip for hidden mail turns as is; the hook also accepts `ask_round`, since a form
reaches the user too; the hook runs on Claude Code only, as the checklist hook does; `tell_user` is registered with
`turnRoles: 'reports'`.

Out of scope: an OS notification; an "owed to you" list on the manager card (Manager Card Rows owns the card); a card
look; judging whether the work was the user's (the hook reminds, the manager decides).

## File Structure

App repo (`completion-notices`):

- modify `src/plugins/chat/mail-turns.ts` — `mailTurnEntryIds` takes a `shownAnyway` predicate (01)
- modify `src/plugins/chat/page/entry-list.ts` — message-tool entries drawn as assistant entries (01)
- modify `src/plugins/chat/page/chat-view.ts` — passes the registry predicate into `createEntryList` and rebuilds open
  lists on a registry change (01)
- modify `src/plugins/chat/contract.ts` — `ChatPageExports.addMessageTool` (01), `ChatMainExports.isMailOnlyTurn` (03)
- modify `src/plugins/chat/page/start.ts` — the message-tool registry behind `addMessageTool` (01)
- modify `src/plugins/chat/main/chat-sessions.ts` and `src/plugins/chat/main/start.ts` (chat main's exports) —
  `isMailOnlyTurn` (03)
- modify every full fake of `ChatPageExports` (01) and `ChatMainExports` (03) that `npm run typecheck` names, such as
  `src/plugins/agent-form-fakes.test-support.ts`
- modify `src/plugins/managers/contract.ts` — `TELL_USER` (02)
- create `src/plugins/managers/main/tell-user-tool.ts` — the tool, beside `move-on-tool.ts` (02)
- create `src/plugins/managers/main/completion-check.ts` — the per-turn tracker and hook handler (03)
- modify `src/plugins/managers/main/start.ts` — wiring (02, 03)
- modify `src/plugins/managers/page/start.ts`; modify `src/shared/fake-agent-harness.ts` (`fake: tell`) and chat's
  drive `start` description (04)
- create `agent-plugin/scripts/completion-check/hook.py`, `agent-plugin/scripts/completion-check/tests/test_hook.py`;
  modify `agent-plugin/hooks/hooks.json`, `src/shared/agent-plugin.test.ts`, `agent-plugin/scripts/relay/README.md` (05)
- modify `CHANGELOG.md` (02, 07), `scripts/readme-coverage.test.mts` (02)
- modify `AGENTS.md` (07)

`ai` repo (`main`, through a worktree): modify `wigley-ai-marketplace/plugins/wigley/scripts/retro/manager_checks/replies.py`,
`.../scripts/retro/tests/test_manager_checks_replies.py`, `wigley-ai-marketplace/plugins/wigley/.claude-plugin/plugin.json` (06).

Shared names, pinned:

- tool name `tell_user`; Claude name `mcp__plugin_auri_auri__tell_user` via `claudePluginToolName('auri', 'auri', 'tell_user')`
- `export const TELL_USER = 'tell_user'` in `src/plugins/managers/contract.ts`: managers main and page both import it,
  and `scripts/layer-rules.mts` bars a page→main import
- `ChatPageExports.addMessageTool(toolName: string): Disposable` — `toolName` is the full Claude tool name
- `ChatMainExports.isMailOnlyTurn(sessionId: string): boolean`
- hook handler name `export const COMPLETION_CHECK_HOOK = 'managers.completionCheck'` in `completion-check.ts`;
  request `{ "mode": "stop" }`; reply `{ "remind": boolean, "text"?: string }`
- reminder text (verbatim, task 03 returns it, task 05 passes it through):
  `This turn took in a worker's result or stop and told the user nothing. If it finished work the user asked for, or
  the work failed, stopped for good or changed scope, call tell_user now with what finished and what the user owes
  next. If the work was not the user's, end the turn.`

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 03 → 04 → 07

### Wave 1
- [x] [Chat message-tool seam](01-chat-message-tools.md)
- [x] [The tell_user tool](02-tell-user-tool.md)
- [x] [Completion-check Stop hook script](05-completion-hook-script.md)
- [x] [Retro check M54](06-retro-check.md)

### Wave 2
- [x] [Completion-check handler](03-completion-check-handler.md) — after 02 (start.ts), 01 (chat/contract.ts)

### Wave 3
- [x] [Managers page registration](04-managers-page.md) — after 01, 02, 03 (chat/main/start.ts)

### Wave 4
- [x] [Doc re-read](07-doc-re-read.md)
- [x] [Final verification](08-final-verification.md)

## Run log

Review base: 5569b22b9

### Groups
- 01 · hard · 83bf34248 · diff read: addMessageTool on ChatPageExports, mailTurnEntryIds shownAnyway, EntryListDeps.isMessageTool present; wave typecheck passed, lint clean after oxfmt (e8e03f147) · concerns: chat-view.test.ts changed outside Files (deps fake needs messageTools); a converted tell_user no longer counts in a result entry's step count; nothing run by the worker
- 02 · standard · 07042293f · diff read: TELL_USER in managers contract, createTellUserTool contributed mainAgentOnly with turnRoles reports; wave typecheck passed · concerns: start.test.ts fake sessions gained mark/label stubs; nothing run by the worker
- 05 · standard · 82d645444 · diff read: hook.py stop gate, block on remind+text, second Stop command in hooks.json, HOOK_ROWS row, relay README entry; wave lint passed · concerns: nothing run by the worker
- 03 · deep · a37ea7a8f · diff read: COMPLETION_CHECK_HOOK, createCompletionCheck with the four pinned deps, isMailOnlyTurn on ChatMainExports; wave typecheck and lint passed · concerns: managers start.test.ts changed outside Files (fakes needed addHookHandler); 'ask_round' literal where AGENTS.md prefers turnRoleOf (forms constant not importable from managers); rejected messagesOf logs nothing (deps carry no log); assumes the Stop hook is answered before chat's turnFinished clears the turn — unproved until the live session; AGENTS.md chat main exports list lacks isMailOnlyTurn (task 07)
- 04 · standard · 8f4461de8 · diff read: managers page registers addMessageTool(mcp__plugin_auri_auri__tell_user), fake harness FAKE_TELL_TEXT turn; wave typecheck and lint passed · concerns: fake harness comment above FAKE_TELL_TEXT says it tells the manager (handed to 07); tell entry summary 'Done' assumes toolSummary's first-string fallback; drawn message proved only by 08
- 07 · standard · 26a6bf6d3 · diff read: each written-ahead doc checked against 01-05's code; lint passed; readme-coverage runs at the test gate · concerns: M54 checked against plan.md only (06 not landed)
- 06 · standard · ai dfec42d80 · diff read: check_unannounced_results and M54 in replies.py, CHECKS appended, docstrings, manifests bumped; py_compile passed · concerns: branch already held messaging-rebuild's unpushed 3.22.0, bumped to 3.23.0; lands after messaging-rebuild
- 08 · opus-medium · 93e3f6335 · selftest --plugin demo --plugin managers: 42 PASS, 0 FAIL. Drive run (fake harness): worker result 'fake: tell' to the manager drew only 'Done' as a plain assistant message; tool card, mail entry, turn reply and tool result absent from .chat-entries; screenshot read against DESIGN.md. · concerns: none
### Contract changes
### Rulings
- Preflight: rebased completion-notices onto messaging-rebuild 8af20d12c (task 10 and mailbox.send present); Stop hook contract re-read and confirmed as planned; task 06 waits (rebuild task 14 not yet on ai main) — plan Preconditions — 06 lands later or the user decides · main agent
- 01: registry in its own module chat/page/message-tools.ts (matches entry-renderers.ts, avoids an import cycle) · group 01
- 01: put() rebuilds when a held entry flips between step and message · group 01
- 01: EntryListDeps.isMessageTool written as a method, type-compatible with the plan's property · group 01
- 05: test table split into three methods (reply rows, no-ask stops, exit-zero) · group 05
- 03: reportsForget renamed forgetTurns, forgetting both trackers · group 03
- 04: fake harness spells the tool name with a 'tell_user' literal (src/shared may not import plugins) · group 04
- 04: emitToolTurn generalised from Bash-only to any tool · group 04
- 07: managers design gains a D59 bullet (the written-ahead commit cited D59 inline only) · group 07
- 06: rebuild task 14 is committed on ai branch messaging-rebuild (4bce25ce3), not ai main; task 06 builds on that branch's local tip in worktree ~/Documents/.worktrees/ai-completion-notices (branch completion-notices-m54) and lands after messaging-rebuild lands (AGENTS.md § Git: unpushed peer work is a base). The app branch already builds on messaging-rebuild, so both pushes wait on the rebuild's land.
- 06: miss detail names the turn's first result or worker-stopped mail · group 06
### Review rounds
- Cycle 1 fixes 9a576fbe0, 9dc7a16d3, 81c8d3abb, latest format/type commit: risk Medium (completion-check behaviour, dock steps) -> re-review, correctness lane on the fix commits
- Re-review 1 (30cd8150b): NEEDS FIXES — #1 repeat of R1#1 (waitsOnUser counts read-back tools) sent to user, form 1796517082-160a45f8, user chose a per-tool reachesUser mark; #2 wiring test folded in. Cycle 2 fix e51a2bb63: risk Medium (sessions contract addition, check behaviour) -> re-review 2, correctness lane
- Re-review 2 (e51a2bb63): R1#1 and #2 closed; one Minor determined (primer reachesUser untested) fixed in 3fa83493e with the reachesUser comment recommendation; risk Low (test + comment), closed on commit and compile. Review cycles done: 2.
### Test gate
- After rebase onto messaging-rebuild 9fc0a6c25 (HEAD 93e3f6335): npm test -- managers chat sessions forms primer audio-picker fake-agent-harness agent-plugin.test readme-coverage: 213 files, 6863 passed. Python: completion-check 3 OK; ai retro 389 OK (1 skipped); check_manifests passed. Fixed on the way: tellUser test await flush (40b1f132d), message-tool export test getComputedStyle stub, primer test forms dependency.
