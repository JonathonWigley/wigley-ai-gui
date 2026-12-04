# Approve once — plan

Feature: managers · Implements: none · Ticket: none (harness intake I61)
Target: `main` of wigley-ai-gui, and `main` of the `ai` repo for one doc · Written: 2026-12-04

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

The user approves a gated action once. Today an approval the user gives in a manager's own form, or types in the
manager's chat, reaches the worker that makes the gated call only as the manager's relay. The app frames a relay as an
agent's message, so the worker's auto-mode classifier ignores it and the user approves again. After this plan, the
manager forwards the approval with one command. The app checks that the user really gave it, then posts it into the
worker as the user's own message. The plan also fixes the at-once wake that reports `approval_posted: false` for an
approval that did reach the session.

## Architecture

Systems touched:

- **Agent forms service** (`src/shared/agent-forms/form-service.ts`): a wake that settles after the queue timeout
  still marks the approval posted.
- **Forms plugin** (`src/plugins/forms/`): a new main export `approvedActions` reads the actions the user approved in
  one of a session's finished forms.
- **Chat plugin** (`src/plugins/chat/`): chat keeps the messages the user typed into each row's composer, saved with
  the row, and a new main export `userTyped` reads them.
- **Managers plugin** (`src/plugins/managers/`): two new main-process commands, `managers.forwardFormApproval` and
  `managers.forwardChatApproval`, check the source through those exports and post the approval into the manager's own
  worker as a `byUser` message.

## Preconditions

Each check ran at plan time on local `main` at `ba2868787` (origin was not reachable: the 1Password SSH agent fails on
this Mac). `wigley:make` runs each again before the first subagent.

- `git -C /Users/jonathonwigley/Documents/wigley-ai-gui merge-base --is-ancestor ba2868787 main` exits 0.
- `grep -n "export const MESSAGE_QUEUE_TIMEOUT_MS = 3000" src/shared/agent-forms/form-service.ts` finds one line.
- `grep -n "export function approvalMessage" src/plugins/forms/main/round.ts` finds one line.
- `grep -n "sendsAtOnce(rule: (sessionId: string) => boolean): Disposable;" src/plugins/forms/contract.ts` finds one
  line (the last member of `FormsMainExports`).
- `grep -n "api.channel.handle('send', async (sessionId, message)" src/plugins/chat/main/start.ts` finds one line.
- `grep -n "queued: (stored.queued ?? \[\]).map(savedMessageOf)" src/plugins/chat/main/open-sessions.ts` finds one
  line.
- `grep -n "commands: {}," src/plugins/managers/main/start.ts` finds one line.
- `grep -n "An approval in a manager's form does not reach the worker" docs/features/followups.md` and
  `grep -n "An at-once wake to an idle session can report" docs/features/followups.md` each find one line.

## Docs written ahead

- App repo, worktree branch `approve-once`, commit `69788c570`:
  - `agent-plugin/rules/manager.md` — new section Forwarding an approval.
  - `agent-plugin/rules/worker-of-manager.md` — a rule on forwarded approvals.
  - `agent-plugin/skills/forms/SKILL.md` — the `approves` bullet points to the forward.
  - `docs/features/managers/design.md` — subsection Forwarding an approval, two commands, one decision.
- `ai` repo, worktree `/Users/jonathonwigley/Documents/.worktrees/ai-approve-once`, branch `approve-once`, commit
  `014f819c4`: `wigley-agents/ClaudeCode.md` § Harness — a manager's worker takes the approval from the forward.
  It is not merged into the `ai` clone's `main`. Task 05 lands it after the code is committed.

## Mandatory Reads

- `AGENTS.md` at the repo root, to its last line.
- `docs/features/managers/design.md` § Forms through a manager, its Forwarding an approval subsection included.
- `agent-plugin/rules/manager.md` § Forwarding an approval.
- `wigley:writing-code` and `wigley:writing-tests`.

## Design Overview

Flow after the change:

```
user approves in the manager's form ──► forms posts "Approved in form: X" into the MANAGER (as today)
user types "yes, push it" in the manager's chat ──► chat records it in the manager row's typed list
                                   │
manager agent: run_command managers.forwardFormApproval { worker, roundId }
            or run_command managers.forwardChatApproval { worker, quote }
                                   │
managers main: caller's row is the manager of `worker`? ── no ──► reject with the reason
                                   │ yes
        form: await forms.approvedActions(managerHostId, roundId) → null: reject · [] : reject · [X, …] : lines
        chat: chat.userTyped(managerId) → newest message holding `quote` verbatim · none: reject
                                   │
        chat.sendIntoTurn(worker, { text, images: [], byUser: true }) → false ──► chat.send(worker, same message)
                                   │
worker's classifier reads the line as the user's own message ──► the gated call runs
```

Decisions (from the interview form `1796349892-9eb8ddb7` and its Decided notices, and the design review):

- **Forwarding command** (form question 1, choice 1): the manager forwards a checked approval from its own form or
  from the user's chat to any of its workers.
- **Idle wake fix in this plan** (form question 2, choice 1): the approval counts as posted once the wake's turn
  takes it in, also after the queue timeout.
- **A worker's form passed by its manager needs no route change** (Decided notice): the forms service already posts
  into the form's owner. Task 01 adds a test row that pins it.
- **A forwarded approval is posted once, with no store** (Decided notice). A manager that starts a worker later
  forwards then.
- **Two commands, not one with optional fields** (design review): each command takes one arg object with string
  fields, as `chat.sendTo` does (`src/plugins/chat/manifest.ts`). Optional fields would leave the arg check to guess.
- **The form line is the forms `approvalLine`** (design review): one source for the line text, so every doc that
  names `Approved in form:` stays true.
- **The chat line forwards the whole typed message** (design review): the manager cannot cut the user's words down
  to a part that reads as a yes out of context.
- **Typed messages, not a `byUser` entry flag** (design review): `byUser` also marks the app's own wake lines, which
  carry agent-written headings, so a `byUser` check would let an agent quote its own text. Chat records only the
  page's sends.
- **The managers command awaits the send** (design review): a failed send rejects the run, so the manager sees it.
  `sendIntoTurnOrSend` stays as it is: it reports failures to a log callback, which suits fire-and-forget callers.
- **Any agent of the manager row may run it** (design review): the source check, not the caller's agent, is the
  guard. A subagent can only forward what the user gave.

Out of scope:

- A standing store of approvals, or matching a worker's blocked call to an approval.
- The reconnect overlap and hand-back order follow-ups in `docs/features/followups.md`: tracked there.

## File Structure

Existing files modified:

- `src/shared/agent-forms/form-service.ts`, `src/shared/agent-forms/form-service.test.ts` (01)
- `src/plugins/forms/main/round.ts`, `src/plugins/forms/contract.ts`, `src/plugins/forms/main/start.ts` (02)
- `src/plugins/chat/contract.ts`, `src/plugins/chat/main/start.ts`, `src/plugins/chat/main/open-sessions.ts`,
  `src/plugins/chat/main/chat-sessions.ts` (03)
- `src/plugins/managers/manifest.ts`, `src/plugins/managers/main/start.ts` (04)
- `CHANGELOG.md`, `docs/features/followups.md` and the docs written ahead (05)

New files:

- `src/plugins/forms/main/approved-actions.test.ts` (02): the export's rows. No test file owns the forms exports
  today.
- `src/plugins/managers/main/forward-approval.ts` (04): the two command bodies, a pure module with injected
  dependencies, as `own-worker-target.ts` and `close-exemption.ts` are.
- `src/plugins/managers/main/forward-approval.test.ts` (04).

Shared names (exact):

- `approvedActionsOf(kinds: readonly MainItemKind[], round: Round, body: FormBody): string[]` in
  `src/plugins/forms/main/round.ts` (02).
- `approvedActions(hostSessionId: string, roundId: string): Promise<readonly string[] | null>` on `FormsMainExports`
  (02).
- `approvedActionsOfRecord(kinds: readonly MainItemKind[], record: SavedAgentForm): string[]` in
  `src/plugins/forms/main/round.ts` (02).
- `userTyped(sessionId: string): readonly string[]` on `ChatMainExports` (03).
- `USER_TYPED_LIMIT = 50` in `src/plugins/chat/main/chat-sessions.ts` (03).

Boundary rules: managers reads forms and chat only through their main exports (`formsMainKey`, `chatMainKey`).
Shared code imports no plugin (`npm run lint` checks layers).

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 03 → 04 → 05

### Wave 1
- [x] [Idle wake marks the approval posted](01-idle-wake-approval.md)
- [x] [Forms export of approved actions](02-forms-approved-actions.md)
- [x] [Chat keeps the user's typed messages](03-chat-user-typed.md)

### Wave 2
- [x] [Managers forward commands](04-managers-forward.md) — after 02, 03

### Wave 3
- [x] [Doc re-read and landing docs](05-doc-re-read.md) — after 01, 04
- [x] [Final verification](06-final-verification.md)

## Run log

Review base: 5e281b630

### Groups
- 01 · deep · d5c57f63d · diff read: sendAheadOfAnswers onLateResult and markWakeMessagePosted present; wave typecheck passed · concerns: repo-root AGENTS.md ~157 says a submit message with no waiting call is not sent (stale before this task); FormFinish.messagePosted comment does not cover the wake path; late true after session end has no test
- 02 · hard · 2907a2118 · diff read: approvedActionsOf, approvedActionsOfRecord, FormsMainExports.approvedActions present; wave typecheck passed · concerns: no direct approvalMessage tests exist; start.test seeds a literal JSON saved form
- 03 · deep · 7ee7de79a · diff read: userTyped, recordTyped, USER_TYPED_LIMIT, saved typed field present; wave typecheck failed on 3 stripped test annotations, fixed in 56b76ca38 on the same rung, then passed · concerns: the preview send test row can never fail; chat.sendTo without a caller sends byUser but is not recorded; page sends chat later rejects are still recorded; root AGENTS.md chat exports list and agent-chat design.md saved sessions lack the new field (for 05)
- 04 · hard · 2ea728f9a · diff read: ForwardApprovalDeps, forwardApproval, FormSource, ChatSource, ForwardRun and both manifest commands present; typecheck passed; worker ran both test files green (140) · concerns: manifest header comment lines run past the wrap width; refusal order caller/link first then source
- 05 · standard · c0e7a8ffa · diff read against the run's code; npm run lint passes, changelog included; ai ClaudeCode.md already matched (014f819c4) · concerns: none
- 06 · standard (opus-medium driver) · 42bd7904e · Live drive (fake harness, run live06): 1 form forward shows 'Approved in form: push branch demo to origin' as a user entry with no agent frame; 2 a real Enter-key send 'yes, push branch demo' forwards as 'The user wrote in their manager's chat: "yes, push branch demo"'; 3 an untyped quote is refused with the exact error. 4 classifier not checked: the fake harness runs no auto mode. · concerns: none
### Contract changes
- 02: approvedActionsOfRecord takes SavedAgentForm from src/shared/agent-forms/form-store.ts (where it is declared), not src/contracts/agent-forms.ts; no consumer outside forms
- Chat channel send and sendAllNow take a third argument, startedByUser (fix F2, review 1 #1): the page passes true only for a run with no callerSessionId
### Rulings
- 01: late result routed through an optional onLateResult on sendAheadOfAnswers rather than a second helper; endForm passes none · group 01
- 01: the plan's two late-wake tests merged into one it.each per writing-tests one test per behaviour · group 01
- 02: approvedActionsOfRecord catches only RoundError, rethrows others · group 02
- 02: the lookup lives in createForms and is passed through exports beside sendsAtOnce · group 02
- 03: a restored row also takes over a duplicate or skipped record's typed texts (takeSavedTyped) · group 03
- 03: a malformed saved typed reads as [] rather than rejecting the file, per the task's test row · group 03
- Wave 2 (04) started before wave 1's fix commit landed: the fix touched only a chat test file 04 never reads
- 04: forms dependency named as a local reused by sendsAtOnce and the forward · group 04
- 04: host id read synchronously from rows; a manager whose host id has not arrived gets 'this manager has no session yet' · group 04
- Main agent ran oxfmt --write on 02's two forms test files (tooling-only, 858b8d500): lint's format check flagged them
- 05: also fixed root AGENTS.md's submit-message line and agent-chat design.md's saved fields, both made untrue by the run · group 05
### Review rounds
- Review 1 @ ed03ca0aa: NEEDS FIXES — 1 critical (agent-run chat.send recorded as typed → forged forward), 6 important, 16 minor, 2 pre-existing; repo takes every recommendation: 20 fix now, 3 leave it, 1 follow-up (agent-run chat.send byUser, pre-existing); report scratchpad/review-ed03ca0aa.md
- Fix range 1 (4950e776c, e663f3085, 3be7cdf70; ai 190642ef8): risk High — it holds the critical forge fix (userTyped records only the user's own key or click sends) and the forwarded chat line; re-review, correctness lane on the fix commits
- Re-review 1 (correctness, head 3be7cdf70): Critical/Important none; 4 Minor determined fixed in 42bd7904e (tests, stale test name, manifest reflow); recommendation (leader relay drops callerSessionId) taken as a follow-up. Fix range 2 (42bd7904e): risk Low — tests, docs and a comment reflow; closed on commit and compile
### Test gate
- 42bd7904e: typecheck and lint clean; npm test -- src/plugins/chat src/plugins/forms src/plugins/managers src/shared/agent-forms src/plugins/agent-commands: 5644 passed
