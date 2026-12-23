# 06 — A session that closes, and installs that close themselves

Status: done
Type: Task
Rung: hard · the close path is async for the first time and several close events race it
Wave: 3 · Depends on: 02, 04, 05
Plan: [plan.md](plan.md)

Files:     create `src/plugins/managers/main/stopped-line.ts` · modify `src/plugins/managers/main/start.ts` ·
           `src/plugins/mailbox/contract.ts` · `src/plugins/mailbox/main/policy.ts` ·
           test `src/plugins/managers/main/stopped-line.test.ts` · `src/plugins/managers/main/start.test.ts` ·
           `src/plugins/mailbox/main/policy.test.ts`
Trees:     wigley-ai-gui@card-model-app
Consumes:  `installsDone(cards, version)`, `services.appVersion` ← 02 · `forget(row, ending)`, `RowEnding`, `close` with `cause` ← 04 ·
           `start.ts` after 05's edit ← 05 · `flows`, `hostOf`, `managerOfCard`, `freshDomainCardsOf`, `queued`, `withinDeadline`,
           `mailbox.messagesOf` in `start.ts` (in the tree)
Produces:  `export function stoppedLineOf(facts: { step: string | null; plan: string | null; lastSent: string | null }): string` in
           `src/plugins/managers/main/stopped-line.ts`
           `{ kind: 'cards-stopped'; workerTitle: string; cards: readonly { id: string; stopped: string }[] }` in the event data union,
           and `'cards-stopped'` in `EVENT_KINDS`, in `src/plugins/mailbox/contract.ts`, policy `next-turn`

Decisions:
- **The line**: `closed at <step>; plan <folder>; last said: <first line of the last message it sent its manager>`, each part
  left out when unknown, `closed` alone when all are. `<step>` is the stage's `label`. One line.
- **Order.** In `closed`, before anything is queued, read synchronously the row's flow (the workflow plugin drops it on the
  same event), its harness session id, its cards and its manager. Everything `closed` queues today stays queued
  as it is, apart from `cardSync.forget`. That runs in its own `queued` body once two reads end, both under one 5 s
  deadline: `mailbox.messagesOf` for the last line sent, and `freshDomainCardsOf` for each manager of the row's cards. A
  read that fails or times out leaves its part out, with a log line; the card facts then come from `listedInitiatives`.
- **The harness session id** comes from a map of its own in `start.ts`, row id → the last non-null `hostSessionId`, filled from
  `rows.all()` at start and from `rows.on`, its entry dropped once the row's close has been handled. `hostOf` cannot give it: the sessions
  plugin removes the row before it emits `closed`, and `hosts` keeps managers only.
- The first close event of a row starts that work; a later one of the same row starts none.
- **`cards-stopped`** goes to each card's manager (`managerOfCard`), one event per manager, for the cards that at the fresh read
  are open, `in progress`, not an ask, and held by no other row (`cardSync.rowsOf`). A card with no manager is logged. A
  worker whose result closed its cards sends none.
- Its body: `"<title>" closed. No session works on these cards now:` then `- <id> · <title>: <line>` each. It names no
  ledger write: the tool already set them back.
- **A quit** closes no session (chat fires no `sessionClosed` at a quit), so no line is written then.
- **Installs.** After each good read, when `services.appBuild !== null`, send `cardSync.event({card, kind: 'close', evidence:
  'Auri <appVersion> is running', cause: 'installed'})` for each card `installsDone` gives over every ledger of the
  snapshot, once per card per app run. A card whose event ends `failed` may be sent again at the next read. A dev app, a
  drive run and a self-test close none.

GIVEN a worker on an `in progress` card closes at Make with a plan WHEN its last message reads THEN the unlink carries the line and its manager gets one `cards-stopped`
GIVEN two of the row's cards have different managers THEN each manager gets one event naming its own card
GIVEN the card has a second open row THEN the unlink goes out and no event does
GIVEN the mailbox read never settles WHEN 5 s pass THEN the unlink goes out with step and plan only
GIVEN `sessions.closed` and `chat.sessionClosed` both fire THEN one unlink per card and one event
GIVEN the row is gone from `sessions.rows` before the first close event, as in the running app THEN `takeKept` of its harness session id gives its cards
GIVEN an installed app at 1.130.0 and an open ask `Auri 1.130.0` WHEN two good reads come THEN one close is written; with `appBuild` null none is

Tests:     `stoppedLineOf` table · `start.test.ts` per the lines above, on its fake timers, each close case removing the row from
           `sessions.rows` before it emits the close · a row in `policy.test.ts`
Done when: `npm run typecheck` exits 0
Commit:    one commit for the group

## Proof

Commit a8072dabb · proof: diff read; typecheck, lint and src/plugins/managers + src/plugins/mailbox tests (2255) pass on the wave · concerns: a worker closing within about 5 s of its closing result, before the close is written and read back, still shows in progress, so its manager may get a false cards-stopped; a row id back within the gap loses cards linked to it then; no test holds that a drive run or self-test closes no install ask; two rows closing together on one card send one event under the last title
