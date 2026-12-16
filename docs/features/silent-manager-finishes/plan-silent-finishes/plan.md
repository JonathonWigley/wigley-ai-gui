# Silent manager finishes — plan

Feature: silent-manager-finishes · Implements: none · Ticket: none (intake card auri-engine/I119)
Target: `wigley-ai-gui` `main` (branch `silent-finishes`, built on `mgr-retro-1216`) · Written: 2026-12-16

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

Managers finish work the user asked for and say nothing. Since auri 1.84 removed the completion-check Stop hook, about
a third of finished worker runs reached the user with no word (research R82). The user chose (form
1797453672-282ad1d7):

- **The manager tells the user**, once per finished request, with `tell_user`. The app restores the pre-1.84 check:
  a manager turn that took in a worker's finished result and called no `tell_user`, `ask_round` or `pass_round` is
  sent back once. The app's own "Finished" completion line in the manager's chat is removed. Cards still close, and
  the install card still opens.
- **Every worker is tied to its cards**: `start_session` refuses a manager's worker start with no `cards`, and the
  app reads links a manager adds later with `intake link --row` back from the ledger.

From the brief and the intake card (settled, not asked):

- A card closes only on a result whose `Status:` is `done`, whose `You need to:` line owes nothing beyond `install`
  items, and whose commits are pushed. A `partial` or `blocked` result, or one owing the user anything else, leaves
  its cards open.
- Pushed state no longer fails on a removed worktree: a root whose folder is gone is resolved in its main clone
  against origin.

The manager rules (`agent-plugin/rules/manager.md`) are already rewritten as docs written ahead.

## Architecture

Systems touched, all in the app repo:

- **Managers plugin** (`src/plugins/managers/main/`): a restored completion check (Stop hook handler), the card closer
  that replaces the completion notice, card links read back from the ledger, and the wiring in `start.ts`.
- **Chat plugin** (`src/plugins/chat/`): `isMailOnlyTurn(sessionId)` restored on chat's main exports; the
  `start_session` tool's worker-start refusal.
- **Checks plugin** (`src/plugins/checks/main/`): session facts resolve a removed worktree's commits in its main clone.
- **Agent plugin** (`agent-plugin/`): the `completion-check` Stop hook script and its `hooks.json` entry.
- **Shared** (`src/shared/`): the final-result label parser, moved out of the mailbox so the managers plugin reads it.

This branch sits on `mgr-retro-1216` (managers/D27). That branch holds a worker's `result` until the worker's turn
ends (`result-hold.ts`), so the manager's agent takes a result in up to 60 s after it was sent. The check keys on the
`delivered` receipt's turn, never on the send.

## Preconditions

Each re-run by `wigley:make` before the first subagent starts.

- `git -C /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-silent-finishes merge-base --is-ancestor mgr-retro-1216 HEAD`
  exits 0. Plan written over `mgr-retro-1216` at `e34d4016c`; the branch moves while its own review runs, so rebase
  onto its local tip first when it has moved. When `mgr-retro-1216` has landed on `origin/main`,
  rebase this branch onto `origin/main` first (the Auri Engine manager says when).
- `git -C /Users/jonathonwigley/Documents/wigley-ai-gui show a23009c4f~1:src/plugins/managers/main/completion-check.ts`
  prints the old check (7380 bytes, measured at plan time, re-verify): task 01 restores from it.
- `grep -c "completion-check" /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-silent-finishes/agent-plugin/hooks/hooks.json`
  prints 0: the hook is not yet back.
- `npm run typecheck` passes in the worktree at the plan's tip.

## Docs written ahead

- `f89bb229b`: `agent-plugin/rules/manager.md` — Speaking for your workers ("Tell the user when their work is
  done"), the Intent close line, the result paragraph, Closing a worker, Follow-ups step 6, and Starting and linking
  workers. Wording confirmed by the Managers manager (message #5139). Lines for unbuilt behaviour carry "planned in
  `silent-finishes`, not built yet"; task 05 drops those marks.

## Mandatory Reads

- `AGENTS.md` (app repo root), through its last line
- `docs/features/managers/design.md` — the managers plugin's design
- `agent-plugin/scripts/relay/README.md` § hooks (how a Stop hook script asks a handler)
- `docs/features/manager-retro-fixes/plan-mgr-retro-1216/05-result-with-stop.md` — the result hold this plan sits on

## Design Overview

**Completion check (task 01).** `createCompletionCheck(deps)` in `src/plugins/managers/main/completion-check.ts` is
the pre-1.84 module (`a23009c4f~1`) without its hold-reminder half, which stays in `hold-note.ts`. Per manager row
it tracks the chat turn numbers since the last turn end and whether a main-agent tool call marked `reachesUser`
finished ok in them. On a Stop ask it is due when all of these hold: the row is a real manager, nothing reached the
user this turn, `chat.isMailOnlyTurn(row)` is true, and the mailbox holds a `result` or `worker-stopped` message with
a `delivered` receipt for this row whose `turn` is one of the tracked turns. It answers with the old reminder text.
The hook script skips a stop with `stop_hook_active`, so it blocks once per stop chain. `chat.isMailOnlyTurn` comes
back on `ChatMainExports` over `tookInMailOnly` in `src/plugins/chat/mail-turns.ts`.

**Card closer (task 02).** `completion-notice.ts` becomes `result-cards.ts` (`createResultCards`): it closes a
finished result's cards with the result as evidence, opens the install card for any pushed result naming an install
(closed or not), and posts nothing to chat. The
caller (`resultHeard` in `start.ts`) closes only when `finalResultFields` reads `Status:` as `done` and the
`You need to:` line holds only `install` items or `nothing`, and the facts are all pushed. The label parser moves
from `src/plugins/mailbox/main/final-result.ts` to `src/shared/final-result.ts`, gaining `finalResultFields`.
`installNeededOf` reads through it.

**Removed worktree (task 03).** While a linked-worktree root is live, the check runs' per-root record
(`SessionRoot` in `check-runs.ts`) keeps its main clone (the git common dir's work tree) and its last head and
branch, refreshed on every settled Bash call, since a worker removes its worktree in the same turn it sends its result.
When a later read of that root finds the folder gone, session facts read the last head in the main clone, which
shares the worktree's objects and refs, with the same pushed test (`--not --remotes`). A root with no record, or a
main clone that is gone too, stays `unknown`. A removed root counts as moved in the turn it goes, so the worker's
stop report shows its commits instead of "Facts unknown".

**Card links (task 04).** `start_session`, called by a real manager to start a session that becomes its worker,
refuses with an error naming the missing `cards` when `cards` is absent or empty. The refusal comes from the launch
check the managers plugin already registers through `chat.addLaunchCheck` (today's domain-pending refusal), so chat
does not reach into managers. Card wants also take in each
ledger card whose `rows` names a live worker of the reading manager, on every fresh ledger read, so a hand link
counts like a launch link.

## File Structure

- `src/plugins/managers/main/completion-check.ts` (create, 01): `export const COMPLETION_CHECK_HOOK = 'managers.completionCheck'`;
  `export function createCompletionCheck(deps: CompletionCheckDeps): CompletionCheck` with
  `note(sessionId, event: CompletionCheckEvent)`, `forget(sessionId)` and the hook handler.
- `agent-plugin/scripts/completion-check/hook.py` (create, 01): gated as `hold-reminder/hook.py` is; posts
  `{"mode":"stop","reply":…}`; prints a block on `remind: true`.
- `src/plugins/chat/contract.ts`, `src/plugins/chat/main/start.ts`, `src/plugins/chat/main/chat-sessions.ts` (modify, 01): `isMailOnlyTurn(sessionId: string): boolean` on `ChatMainExports`, answered by `ChatSessions`, which holds `lastFinishedEntryId`.
- `src/shared/final-result.ts` (create by move, 02): `FINAL_RESULT_LABELS`, `finalResultRefusal(text)`,
  `export type FinalResultLabel`, `export function finalResultFields(text: string): ReadonlyMap<FinalResultLabel, string>`.
- `src/plugins/managers/main/result-cards.ts` (rename from `completion-notice.ts`, 02): `createResultCards(deps)`,
  `installNeededOf(text)`, `export function closesCards(text: string): boolean`.
- `src/plugins/checks/main/check-runs.ts`, `session-facts.ts`, `start.ts` (modify, 03): `SessionRoot` gains
  `mainClone: string | null`, `lastHead: string | null` and `lastBranch: string | null`; `SessionFactsDeps` gains
  `files: Pick<Files, 'stat'>`, passed from `services.files`.
- `src/plugins/chat/contract.ts`, `src/plugins/chat/main/start-session-tool.ts` (modify, 04): `LaunchCheckInput`
  gains `cards: readonly string[]`; the existing `addLaunchCheck` slot carries the refusal.
- `src/plugins/managers/main/domain-status.ts` (modify, 04): `CARDS_REFUSAL`, the refusal text, extending the
  existing domain-pending launch check.
- `src/plugins/managers/main/card-wants.ts`, `card-sync.ts`, `start.ts` (modify, 04): `CardWants.takeLedgerLinks(managerRow,
  cards: readonly Pick<Initiative, 'id' | 'rows' | 'open'>[])`, `WantsState.takeLinks(row, cards): CardId[]`, a
  `createCardSync` dependency `isWorkerOf(row, managerRow)`, and `RESULT_LINKS_DEADLINE_MS = 5_000` in managers
  `start.ts`.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 01 → 02 → 04 → 05 → 06

### Wave 1
- [x] [Completion check](01-completion-check.md)
- [x] [Removed worktree pushed state](03-removed-worktree-pushed.md)

### Wave 2
- [x] [Card closer](02-card-closer.md) — after 01 (both edit `src/plugins/managers/main/start.ts`)

### Wave 3
- [x] [Card links](04-card-links.md) — after 02 (both edit `src/plugins/managers/main/start.ts`)

### Wave 4
- [x] [Doc re-read](05-doc-re-read.md)
- [ ] [Final verification](06-final-verification.md)

## Run log

Review base: d2afb1f2a760f5249ac02f4793aab5ecda166da0

### Groups
- 01 · deep · b503fd3db · diff read: every Produces present; wave 1 typecheck passed · concerns: managers manifest.ts header comment does not name the completion check; hook.py duplicates hook_client logic (a once option on run_stop_hook would remove it); the held receipt's state clause has no isolating test; CHANGELOG line 126 in an old release section still says the completion check was replaced (left as history)
- 03 · deep · 697a01ec2 · diff read: SessionRoot mainClone/lastHead/lastBranch and SessionFactsDeps.files present; wave 1 typecheck passed · concerns: a main-tree root whose join read failed is re-read (2 failing git spawns) on every settled Bash call until forget; worker-stop-gates design.md § Worker facts and AGENTS.md checks/ entry now untrue for a removed worktree (task 05); lines hand-formatted, oxfmt --check may want layout changes
- 02 · hard · 5cc6c0dcc · diff read: finalResultFields, FinalResultLabel, createResultCards, ResultCards, installNeededOf, closesCards present; wave 2 typecheck passed · concerns: Done-when grep still matches completionTexts in docs/page/docs-dialogs.ts (unrelated); docs/features/followups.md ~1017 names completion-notice.ts and the Finished line (stale, for task 05); ResultCards.result's workerRow and managerRow are now unused but pinned by Produces; status word done—x with no space reads not done; an unpushed result with an install item logs no cards-left-open line
- 04 · deep (compile failed once: a test call missing cards; retried on deep) · 6dd48ee6a · diff read: LaunchCheckInput.cards, CARDS_REFUSAL, takeLedgerLinks, takeLinks, isWorkerOf, RESULT_LINKS_DEADLINE_MS present; wave 3 typecheck passed after one retry · concerns: existing boardWiring_MovesCards result rows now expect RELINK_W before their close, predicted not run; facts-never and fresh-show-never rows rely on one setImmediate flush before advance(5000); a partial result from a worker with no cards now logs cards left open; managers manifest.ts header says the launch check refuses only a domain-pending manager (stale, task 05); a hand unlink while the worker row is open is written back by a taken ledger link
- 05 · standard · 232d8094e · diff read: stale-name greps clean outside history and the plan; CHANGELOG Unreleased holds the four lines · concerns: the edited lines in agent-plugin/rules/manager.md (~119, ~708) and the managers manifest.ts comment are no longer wrapped at the files' width; followups.md item kept and reworded to the install card
### Contract changes
- ResultCards.result(workerRow, {text, managerRow, cards, close}) -> close(cards, text): ResultCloses and openInstall(card, text) (review fix)
- relay hook_client run_stop_hook and is_gated_stop gain once=False; run_stop_hook gains request_of (review fix)
- CheckRunsDeps gains files: Pick<Files,'stat'>; chat main export notice removed (review fix)
### Rulings
- Task 01 Decisions: the managers turnStarted handler already reads turn (result hold), so 01 adds only the note call; the hook tests copy three of hold-reminder's four, not the reply test — premise check after the rebase — none, wording only · main agent
- Task 04 Decision 5/7: takeLedgerLinks goes in readDomainLedgers, the shared read under freshDomainCardsOf and heldResultCardsOf, since mgr-retro-1216 split the result hold's read off — else the result hold's read takes no links — a missed hand link on that path · main agent
- 03: SessionFactsDeps.git picks isAncestor but not worktrees (session-facts never calls worktrees); the test fake types worktrees through its own return type · group 03
- 03: no stop-gate.test.ts row added; a gone root's null contentId hits the existing moved rule, and unknown null is already tested in stop-reports · group 03
- Rebased onto mgr-retro-1216 e66b53720 after wave 1: its new commits add result-hold linksChanged turn pruning and resultHold rows/resultHold_Stop_DropsTheRegistration in managers start.test.ts. The premise-moved lines for 02 and 04 (start.test.ts) were checked inline against that diff: no 02 or 04 premise row reads those tests; only line numbers drift, so no fresh premise reader ran.
- 02: with close false resultHeard passes the worker's full card list and the install card takes cards[0] as its source · group 02
- 02: installNeededOf's list-marked bold row rewritten to a line-start label rather than dropped · group 02
- 04: isWorkerOf helper also replaces the inline test in linkLaunchCards and resultHeard · group 04
- 04: start_session cards description tells a manager it must name at least one card · group 04
- 04: the fresh-show-unreadable row scripts exit 1 (the watch's kept path); exit 2 would publish docs unreadable and hold the close · group 04
- Rebased onto origin/main 4f704661d (mgr-retro-1216 landed as 1.96.0) after wave 3; typecheck passed.
- 05: two CHANGELOG lines the rebase left under 1.96.0 moved to Unreleased › Changed · group 05
- Review base d2afb1f2a was rewritten by the rebases; its equivalent on the branch is 0b81c10d5 (Plan silent-finishes: hand-off), so the review range is 0b81c10d5..HEAD.
### Review rounds
- Round 1: review at 02c9da071, NEEDS FIXES (22 findings: 5 Important, 17 Minor; review-02c9da071….md in the scratchpad). Lead-applied 08bd48cab; fix range 99bbbf84a..0b6e5b141 (checks, hooks and chat, managers). Finding 3 (hand unlinks rewritten) dismissed: 04 Decision 3 accepts it. Finding 11 (re-wrap) skipped: the files already hold longer lines. Risk tier: Medium — behaviour changes in the launch check, result cards, completion check and live reads, each covered by test rows; re-review, correctness lane.
- Round 2: correctness re-review of 99bbbf84a..0b6e5b141, NEEDS FIXES (4 Minor, 1 recommendation, all taken); fixes 03958cd73. Risk tier: Low — a log cap, wording and a redundant filter removed; closed by commit and compile. Two cycles used.
### Test gate
- At e0be4a91e: npm test (full, 1033 files) passed; npm run typecheck passed; npm run lint passed (warnings only, none from this run); python unittest passed in completion-check (3), hold-reminder (4), relay (121, 3 skipped).

## Hand-off

The cold read (two reviewers) and the premise check (one reader per code task, plus a re-check of every row that came
back false) found these gaps; each is closed in the task named.

- 01: the hook drops its `reply` field, which nothing reads now; a `copy` receipt counts, as before; the managers
  `turnStarted` handler reads `turn`. The `delivered`-before-Stop ordering is proved live in 06 step 3.
- 02: `scripts/check-layers.mts` joins Files (the moved test's exemption); `close` is in the `ResultCards.result`
  signature; the install card opens with `close` false with no card needed; `closesCards`' first-word rule and exact
  label match are pinned; new test rows for partial-with-install, unpushed and `close: false`; the case-variant
  `installNeededOf` row is rewritten; design.md's completion passages are listed by grep.
- 03: a failed join-time read retries; refreshes of one root apply in call order; a refresh catches its own error so
  `track` logs nothing; `SessionFactsDeps.git` picks `worktrees` and `isAncestor`; the restart claim is corrected and
  its window accepted; test rows for a rewound branch, detached HEAD, a throwing fallback, `since`, a rejecting `stat`
  and the stop-gate effect.
- 04: rung raised to deep; `resultHeard`'s order is pinned (02's close-rule return, then the fresh read, then the
  empty-cards return); a hand unlink is written back until the row closes (accepted); the ledger-read test rows match
  the watch, which never rejects; existing launch-check rows gain a card; rows for hand-only links, the route gate and
  a closed row.
- 05: owns 03's and 04's CHANGELOG, design.md and AGENTS.md lines, and `docs/features/worker-stop-gates/design.md`.

Known before make: `npm run lint` fails at the base on formatting in 8 files from `mgr-retro-1216` (forms/main
`review-tools.ts`, `review.test.ts`, `round.ts`, `start.test.ts`; managers/main `capture.test.ts`, `result-hold.ts`,
`result-hold.test.ts`, `stop-reports.test.ts`). They are that branch's; make treats them as known unless that branch
fixes them first. `npm run typecheck` passes at the base.

No premise is left unverifiable.
