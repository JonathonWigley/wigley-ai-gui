# 05 — Capture and the route gate

Status: done
Type: Batch
Rung: deep · crosses chat's main events, managers and the hook script, with async lifecycle: fire-and-forget captures, a deadline-raced fresh read, and a per-row streak cleared by turn ends, forgets and passing stops
Wave: 3 · Depends on: 03, 04 (both edit `src/plugins/chat/contract.ts`)
Plan: [plan.md](plan.md)

Files (app):
- create `src/plugins/managers/main/capture.ts` · test `src/plugins/managers/main/capture.test.ts`
- create `src/plugins/managers/main/route-gate.ts` · test `src/plugins/managers/main/route-gate.test.ts`
- modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/main/start.ts` · test `src/plugins/chat/main/start.test.ts`
- create `agent-plugin/scripts/route-gate/hook.py` · create `agent-plugin/scripts/route-gate/tests/__init__.py` ·
  test `agent-plugin/scripts/route-gate/tests/test_hook.py` (copied from the completion-check script, which 09
  renames to hold-reminder)
- modify `agent-plugin/hooks/hooks.json` · modify `agent-plugin/scripts/relay/README.md` · modify `README.md`
- test `src/shared/agent-plugin.test.ts`

Consumes:
- `BoardWriter.capture(ledger, text, source): Promise<CardId>` and `BoardWriter.apply(moves)` ← 03
- `CardId`, `CardMove`, `CardWaits` in `src/plugins/managers/contract.ts` ← 03
- `Initiative` with `state: 'captured'` and `unrouted: boolean` in `src/plugins/managers/contract.ts` ← 03
- `InitiativesWatch.refresh(ledgers?)` ← 03: the fresh read 09 wires `RouteGateDeps.cards` to, with the row's own
  ledgers (D10)
- `UNROUTED_PREFIX` in `src/plugins/managers/contract.ts` ← 03 (the `unrouted` derivation reads it)
- `src/plugins/chat/contract.ts` as 04 leaves it (`LaunchRequest.cards`, `sessionOpened.cards`) ← 04
- `HookHandler` (`src/plugins/sessions/contract.ts`), `withinDeadline` and `TIMED_OUT`
  (`src/shared/within-deadline.ts`), `Timers`, `PluginLog`: in the tree

Produces:
- `src/plugins/chat/contract.ts`:
  - `ChatMainEvents.typedSent: { sessionId: string; text: string; images: number }`, documented beside `userSent`:
    "the user's own message from the row's composer, sent by their own key or click, once chat took the send: its
    whole text, uncut, and its image count. Never for a message another plugin sends, `byUser` ones included, nor
    for a send an agent's command run started."
  - `ChatMainExports.notice(sessionId: string, text: string, tone: 'info' | 'error'): void`: "adds a notice entry to
    the chat of a session chat holds, as the channel's `notice` does; logs and adds nothing for any other session id."
- `src/plugins/managers/main/capture.ts`:
  - `export interface CaptureDeps { isManager(rowId: string): boolean; ledgerOf(rowId: string): string | null; hostSessionId(rowId: string): string | null; board: Pick<BoardWriter, 'capture'>; now(): number; log: PluginLog; }`
  - `export interface Capture { typed(rowId: string, text: string, images: number): Promise<CardId | null>; settled(rowId: string): Promise<void>; }`
  - `export function createCapture(deps: CaptureDeps): Capture`
  - `export function captureText(text: string, images: number): string | null`
- `src/plugins/managers/main/route-gate.ts`:
  - `export const ROUTE_GATE_HOOK = 'managers.routeGate';`
  - `export const UNROUTED_WAITS: CardWaits`
  - `export interface RouteGateDeps { isManager(rowId: string): boolean; settled(rowId: string): Promise<void>; cards(rowId: string): Promise<readonly Initiative[]>; board: Pick<BoardWriter, 'apply'>; timers: Timers; log: PluginLog; }`
  - `export interface RouteGate { handler: HookHandler; turnFinished(rowId: string): void; forget(rowId: string): void; }`
  - `export function createRouteGate(deps: RouteGateDeps): RouteGate`
- `agent-plugin/scripts/route-gate/hook.py`: asks hook `managers.routeGate`

Decisions:
- **What counts as a user message** (the plan's "Decide which user messages count"): a send the user's own key or
  click started from the manager row's composer, the chat channel's `send` or `sendAllNow` with `startedByUser` true
  and a message, to a real manager row (`isManager`: the real state's managers, demo managers left out). Left out:
  - every message another plugin sends, `byUser` ones included: a forwarded approval, a form's answer copy, a form
    wake line, the stop-hold prefix, mail
  - a send an agent's command run started (`startedByUser` false)
  - a harness slash command: trimmed text matching `^/[A-Za-z][\w:-]*(\s|$)` (`/compact`, `/clear now`); a path such
    as `/Users/x/a.ts broke` still counts
  - a send with blank text and no image
- **Where chat tells it**: chat's main `typedSent` event, emitted in `src/plugins/chat/main/start.ts`'s channel
  `send` and `sendAllNow` handlers right where `recordTyped` runs (after `chat.send` or `chat.sendAllNow` resolved,
  `startedByUser` true, a message given, outside the preview), with the whole text: `recordTyped` cuts at
  `USER_TYPED_MAX_LENGTH` and drops blank text, so `userTyped` cannot be the source, and neither `turnStarted` nor
  `userSent` carries the text.
- **The captured text**: `captureText` trims the text; with images it appends ` [1 image]` or ` [<n> images]`; an
  images-only message is `[<n> image(s)]` alone; it returns null for blank text with no image and for a slash
  command.
- **Which ledger**: the manager row's first domain ledger, root first, as `ledgerByRow` orders them (09 wires
  `ledgerOf` from it). A row with none (domain pending) captures nothing and logs
  `capture: <rowId> has no domain ledger; message not captured`.
- **Source**: `chat:<hostSessionId>@<ISO time of now()>`, or `chat:<rowId>@<ISO time>` while the row has no host
  session id.
- **Capture is fire and forget**: `typed` resolves the new `CardId`, or null when nothing was captured; a rejected
  `BoardWriter.capture` is logged as `capture: <rowId> message not captured: <error>` with no retry, and resolves null.
  It posts no chat line (form 1796610114-ee59ac17 Q2).
- **`settled(rowId)`** resolves once every `typed` call of that row made before it has settled (resolved or null),
  at once when none is in flight; it never rejects. The route gate awaits it before its fresh read, so a manager that
  answers and stops a second after the user's message is still nudged about that message: the gate exists so a
  manager turn cannot end with an unrouted capture.
- **Route gate scope**: a Stop of a real manager's main agent (`mode: 'stop'`); every other request and row gets
  `{ remind: false }`. The hook script asks on a stop that continues a block too (as `stop-gate/hook.py` does), since
  the second nudge comes on it. It reads no `reply`: the stop hold's reminder is the `managers.holdReminder` hook's
  (09, D11), not this gate's.
- **Which captures block**: every card in `deps.cards(rowId)` with `state === 'captured'` and `unrouted` false, in that
  order. "This turn or earlier" is read as every capture in the ledger at the stop: a message typed mid-turn and still
  queued counts too, and the nudge carries each card's text, so the manager can route it before the message arrives.
  Every captured card in the row's ledgers is this manager's: `ledgerByRow` gives each ledger to one manager row
  only (the first row whose title is the ledger's manager session), so two manager rows never read one ledger, and
  only the app captures, into the row's first ledger.
- **`deps.cards` is a fresh read** taken after the stop, so a route the manager ran just before it is seen: a read
  that waits on the ledger watch could nudge a card already routed. The gate first awaits `deps.settled(rowId)`, then
  `deps.cards(rowId)`, both inside one `CARDS_DEADLINE_MS = 2_000` race. 09 wires `settled` to `Capture.settled` and
  `cards` to `InitiativesWatch.refresh(<the row's ledgers>)` (03, D10), then the row's ledgers' initiatives: one
  `show` per ledger of this row only. A timeout or a rejection is logged
  (`route gate: cards of <rowId> not read: <reason>`) and the stop passes; it marks nothing and leaves the streak as
  it was, and the next stop reads again.
- **The streak**: `MAX_NUDGES = 2` blocked stops in a row per manager row, as in `stop-gate.ts`, and the set of card
  ids named in this streak's blocks. A stop with nothing to name passes and zeroes the streak; `turnFinished(rowId)`
  zeroes it; `forget(rowId)` drops the row's state. Zeroing empties the named set.
- **The let-through**: the stop after two blocks passes, zeroes the streak, and applies one `BoardWriter.apply` with a
  `{ card, kind: 'waits', waits: UNROUTED_WAITS }` move per blocking card that at least one block of this streak
  named. A card captured after the last block (never named) is not marked: the mark says the manager let two nudges
  about it pass. It blocks the next stop, which starts a new streak. `UNROUTED_WAITS` is
  `{ kind: 'input', text: 'Unrouted: your manager has not sorted this message yet' }`, its text built from 03's
  `UNROUTED_PREFIX` (`'Unrouted'`) followed by `: your manager has not sorted this message yet`. The route gate is the
  only writer of a waits with that prefix. 03's writer runs it as
  `intake update <ledger> <id> --waits input "Unrouted: …" --actor app`, which 02 takes on a captured card (D5). A card
  marked so has `unrouted` true (03 derives it), counts in Needs you and its count, and blocks no later stop.
- **Clearing the mark**: at each judged stop, every card in the read whose `state` is not `captured` and whose `waits`
  equals `UNROUTED_WAITS` gets a `{ card, kind: 'waits', waits: null, clears: 'input' }` move (03's no-op rule:
  it writes only while the card still waits `input`), in the same `apply` as any let-through
  moves; an `apply` that rejects is logged (`route gate: board moves of <rowId> failed: <error>`).
- **The block text**, lines joined with `\n`: one line per blocking card, then `Stop blocked <n> of 2 by the route
  gate.` A card's line, with `<ledger>` and `<n>` split from the id at its last `/I`:
  `The user's message <ledger>/I<n> is still captured: "<its text on one line, cut to 120 characters with …>". Route it before you end the turn: intake update <ledger> I<n> --route <route> --title "<a few words>" (route answer when it asks for no work).`

GIVEN a real manager row with ledger `managers` WHEN the user types `fix the dock` and sends it THEN chat emits
`typedSent` with that text and `capture.typed` calls `board.capture('managers', 'fix the dock', 'chat:<host>@<iso>')`
GIVEN a form's answer copy sent `byUser` to a manager WHEN chat sends it THEN no `typedSent` fires and no card is made
GIVEN a manager stop with `managers/I31` captured WHEN the gate judges it THEN it blocks with the card's line and
`Stop blocked 1 of 2 by the route gate.`
GIVEN the same card still captured at the third stop in a row WHEN the gate judges it THEN it passes and applies
`waits: UNROUTED_WAITS` to `managers/I31`
GIVEN `managers/I31` routed and still holding `UNROUTED_WAITS` WHEN the next stop is judged THEN it passes and clears
the waits

Tests:
- `capture.test.ts` › `typed_CapturesOnlyTheUsersMessagesToARealManager` — rows:
  | given | text, images | isManager | ledger | capture call | resolves |
  |---|---|---|---|---|---|
  | a manager's typed text | `'  fix the dock '`, 0 | true | `managers` | `('managers', 'fix the dock', 'chat:host-1@2026-12-14T10:00:00.000Z')` | `managers/I7` |
  | text with two images | `'see these'`, 2 | true | `managers` | text `'see these [2 images]'` | `managers/I7` |
  | one image only | `''`, 1 | true | `managers` | text `'[1 image]'` | `managers/I7` |
  | two images only | `''`, 2 | true | `managers` | text `'[2 images]'` | `managers/I7` |
  | a slash command | `'/compact'`, 0 | true | `managers` | none | null |
  | a slash command after spaces | `'  /compact'`, 0 | true | `managers` | none | null |
  | a path, not a command | `'/Users/x/a.ts broke'`, 0 | true | `managers` | text `'/Users/x/a.ts broke'` | `managers/I7` |
  | blank | `'   '`, 0 | true | `managers` | none | null |
  | no manager | `'fix it'`, 0 | false | `managers` | none | null |
  | domain pending | `'fix it'`, 0 | true | null | none, log line | null |
  | no host session id | `'fix it'`, 0 | true | `managers` | source `'chat:row-m@2026-12-14T10:00:00.000Z'` | `managers/I7` |
- `capture.test.ts` › `typed_ACaptureThatFailsIsLoggedAndResolvesNull` — the board fake rejects; the log holds
  `capture: row-m message not captured:`; resolves null.
- `route-gate.test.ts` › `handler_BlocksTwiceThenMarksUnrouted` — one manager, `managers/I31` captured, three stops
  in a row: replies 1 and 2 block, ending `Stop blocked 1 of 2 by the route gate.` and `… 2 of 2 …`; reply 3 is
  `{ remind: false }` and the board fake records `[{ card: 'managers/I31', kind: 'waits', waits: UNROUTED_WAITS }]`.
- `route-gate.test.ts` › `handler_NamesWhatBlocks` — rows:
  | given | cards | request | reply |
  |---|---|---|---|
  | nothing captured | `I30` routed | stop | `{ remind: false }` |
  | one capture | `I31` captured, text `fix the dock` | stop | block whose first line is the pinned card line for `managers/I31` with `"fix the dock"` |
  | a capture already unrouted | `I31` captured, `unrouted: true` | stop | `{ remind: false }` |
  | a long text | `I31` captured, 200 `a`s | stop | the line quotes 119 `a`s and `…` |
  | not a manager | `I31` captured | stop | `{ remind: false }`, cards never read |
  | not a stop | `I31` captured | mode `edit` | `{ remind: false }` |
- `route-gate.test.ts` › `handler_StreakRestartsAfterATurnEnds` — two blocks, `turnFinished('row-m')`, the next stop
  blocks with `1 of 2`.
- `route-gate.test.ts` › `handler_ClearsTheMarkOfARoutedCard` — `I31` in state `routed` holding `UNROUTED_WAITS`: the
  stop passes and the board fake records `[{ card: 'managers/I31', kind: 'waits', waits: null }]`; `I32` routed with
  waits `{ kind: 'answer', text: 'pick' }` gets no move.
- `route-gate.test.ts` › `handler_ACardsReadThatTimesOutPasses` — fake timers, `cards` never settles: after 2 000 ms
  the reply is `{ remind: false }` and the log names the timeout; a `cards` that rejects passes too, its error logged;
  a `settled` that never settles times out the same way and `cards` is never read; after a timed-out stop, no `apply`
  ran and the next stop reads again.
- `route-gate.test.ts` › `handler_WaitsForPendingCaptures` — `settled` resolves after 500 ms, then `cards` returns
  `I31` captured: the stop blocks naming `managers/I31`, and `cards` was called only after `settled` resolved.
- `route-gate.test.ts` › `handler_MarksOnlyNamedCards` — `I31` captured at stops 1 and 2 (both block), `I32` captured
  first seen at stop 3: stop 3 passes and the board fake records the mark for `managers/I31` only; stop 4 blocks
  naming `managers/I32` with `1 of 2`.
- `route-gate.test.ts` › `handler_StreakRows` — rows: (a let-through, then a new capture: the next stop blocks with
  `1 of 2`); (two blocks, `forget('row-m')`, then a stop: `1 of 2`); (an `apply` that rejects at the let-through:
  the log holds `route gate: board moves of row-m failed:`).
- `route-gate.test.ts` › `handler_ClearsTheMarkOfARoutedCard` also asserts the clear move carries `clears: 'input'`.
- `capture.test.ts` › `settled_WaitsForTheRowsCaptures` — rows: (no capture in flight: resolves at once); (a capture
  in flight: resolves after it); (a capture that rejects: resolves, does not reject); (another row's capture in
  flight: resolves at once).
- `src/plugins/chat/main/start.test.ts`: rows added to the test that owns the channel's `send` and `sendAllNow`
  (`recordTyped`): a `startedByUser` send emits `typedSent` with the whole text and image count, a send of 2 001
  characters included; a send with `startedByUser` false emits none; a `sendAllNow` with a null message emits none;
  a `chat.send` that rejects emits none; `chat.notice` through main's export adds a notice entry, and an unknown id
  logs and adds none.
- `agent-plugin/scripts/route-gate/tests/test_hook.py`: the completion-check cases, copied, with the hook id
  `managers.routeGate`, no `reply` in the request, and the repeated-stop case flipped: a stop with
  `stop_hook_active` true asks the app.
- `src/shared/agent-plugin.test.ts`: a Stop row for `scripts/route-gate/hook.py` beside the completion-check row
  (which 09 renames).

Approach:
- `route-gate/hook.py` is a copy of `completion-check/hook.py` with `ROUTE_GATE_HOOK = "managers.routeGate"`, `is_gated`
  without the repeated-stop test, no `reply` read, and its docstring and stderr prefix renamed; `completion-check/`
  stays for 09 to rename. `hooks.json` adds a Stop entry for `scripts/route-gate/hook.py`, timeout 5, after the
  completion-check entry. `relay/README.md` adds a route-gate hook entry beside the completion-check one: request
  `{ "mode": "stop" }`, reply `{ "remind": bool, "text"?: str }`, asks for an app session's main agent, on a continued
  stop too, and the app answers only for a real manager. `README.md`'s hooks table adds the row
  `` | `Stop` | — | `scripts/route-gate/` | On a manager, blocks a stop twice at most while a message the user sent it is still captured and not routed. | ``.
- Chat's `notice` export is the main side of the channel handler that already calls `chat.notice`; the completion
  notice (06) is its first caller, wired by 09.

Done when: `npm run typecheck` passes; `npm run lint` passes (boundary, README coverage; its changelog step excepted
until 13: plan.md § Tasks); the test gate
runs the tests above; the live checks (a typed message makes a captured card, the gate's two nudges, the Unrouted card
in Needs you) are in task 14, Final verification.
Commit: one commit for the group.

## Proof

Commit e55a1dae9 · proof: diff read: every Produces signature present in chat/contract.ts, chat/main/start.ts, managers/main/capture.ts, managers/main/route-gate.ts, scripts/route-gate/hook.py; npm run typecheck passed in the worktree · concerns: modeOf copied a fourth time and route-gate/hook.py duplicates stop-gate/hook.py bar its id (merging touches 06/07/09/12 files); oxfmt not run; multi-line comments on Capture and RouteGate interfaces; unchecked 2001-char send-with-image test row; AGENTS.md map rows for the new files left to 13; the Stop hook answers nothing until 09 wires it
