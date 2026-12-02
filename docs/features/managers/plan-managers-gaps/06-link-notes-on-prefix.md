# 06 — Link notes ride the send prefix

Status: done
Type: Task
Rung: deep · owed state across returns, clear and a late sendIntoTurn settle
Wave: 2 · Depends on: 05
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/managers/main/link-notes.ts`
- modify `src/plugins/managers/main/start.ts`
- test `src/plugins/managers/main/link-notes.test.ts`
- test `src/plugins/managers/main/start.test.ts`
Bookkeeping: `CHANGELOG.md` — the line under `## Unreleased` this document gives below. The main agent writes it when it commits the group, so groups of one wave never clash on the file.

Bookkeeping: remove the follow-up "An owed link note leads the turn's first message" from `docs/features/followups.md`.

Consumes: `addSendPrefix(read: (row: { rowId: string }) => SendPrefix | null): Disposable` on `ChatMainExports` ← 05 ·
`interface SendPrefix { text: string; delivered(): void; returned?(): void }` ← 05 · `sendIntoTurn` and the
`sessionCleared` event on chat main (in the tree).

Produces:
- `LinkNotesDeps.chat: Pick<ChatMainExports, 'sendIntoTurn' | 'addSendPrefix'>` in
  `src/plugins/managers/main/link-notes.ts`. `LinkNotesDeps.onTurnStarted` goes.
- `createLinkNotes(deps)` keeps its result `{ changed, forget, dispose }` unchanged.

Decisions:
- The design is `docs/features/managers/design.md` § Worker rules and manager posts › A change reaches a worker once.
- **The reader.** `createLinkNotes` registers one reader through `deps.chat.addSendPrefix` when it is created, and
  `dispose()` disposes that registration. The `onTurnStarted` listener (`turnsHeard`) goes. For row `rowId`:
  - no `pending` entry: return null
  - else work out `messageOf(told, deps.state(), rowId)` from the entry. When it is null, delete the entry and return
    null
  - else return `{ text, delivered, returned }`. `delivered` deletes the entry and logs `link note: <worker title>`.
    `returned` sets the entry back to the same `told`.
- **A worker whose turn runs** keeps the at-once path: `changed` writes the note by `chat.sendIntoTurn`. When it
  resolves true, nothing more. When it resolves false or rejects, set `pending` for the worker to the `told` the note
  was worked out from, so the note leads the worker's next turn. Log a rejection as
  `link note not sent to <worker title>: <reason>`. Never call `send`: a note never wakes a worker.
  `sendIntoTurn` resolves only when the agent queues the message, so a second `changed` can run before the first
  settles. Keep a per-worker change counter, raised at every `changed` and every `forget` for that worker. A late
  `false` or rejection writes `pending` only when the counter still holds the value it had when that send began;
  otherwise it writes nothing, since a newer change or a forget has superseded the note.
  `link-notes.ts` stops importing `sendIntoTurnOrSend`; `send-into-turn-or-send.ts` stays for `stop-reports.ts`.
- **A worker with no turn running** keeps `owe` as it is: the entry is read at the next write.
- **Returned after a forget.** Keep a per-worker forget generation, raised by every `forget`. `delivered` records the
  generation at the read; `returned` re-owes only while the generation is unchanged. A `/clear` after delivery
  therefore does not bring the note back: the fresh process already carries the current note in its row
  instructions. `forget` runs at `sessionCleared`, which chat fires only once the fresh process reports its host id,
  so a message written between the clear and `sessionCleared` may carry the note once more. The agent seeing it twice
  is harmless, and no more is done about it.
- **`/clear`.** `src/plugins/managers/main/start.ts` hears `chat.sessionCleared` and calls `linkNotes.forget(sessionId)`:
  the fresh process carried the current note in its row instructions (`addRowInstructions`), so the owed note would
  repeat it.
- **Wiring.** In `src/plugins/managers/main/start.ts`, drop `onTurnStarted` from the `createLinkNotes` call. `chat`
  passes as it does now.
- Update the doc comment above `createLinkNotes` to say the owed note leads the worker's next turn-starting message,
  and drop the turn-start wording.

GIVEN a resting worker attached WHEN the worker's next turn-starting message is written THEN the reader returns the
worker note, and after `delivered()` the reader returns null
GIVEN a resting worker attached, then detached WHEN the reader is asked THEN it returns null and the entry is gone
GIVEN an owed note written WHEN the message returns to the box (`returned()`) THEN the reader returns the note again
GIVEN a running worker attached WHEN `sendIntoTurn` resolves false THEN no `send` runs and the reader returns the note
GIVEN a worker owed a note WHEN chat emits `sessionCleared` for it THEN the reader returns null

Tests:
- `link-notes.test.ts` `changed_TellsEachWorkerOnce: $given`: replace the turn-listener fake with a chat fake whose
  `addSendPrefix` keeps the reader. Rename the `atTurn` column to `owed`: the text the reader returns for `w`, then
  `v`, with `delivered()` called after each read. Every existing row keeps its expected texts. Add rows:
  `a running worker whose turn does not take the note` (`sendIntoTurn` resolves false: no `send`; `owed` holds the
  note) and `a running worker whose sendIntoTurn rejects` (logged; `owed` holds the note). Breaks if a note wakes a
  worker by `send`, or a note a turn refused is lost.
- `link-notes.test.ts`: a row `a second change while the first sendIntoTurn is unsettled, then the first resolves
  false` in `changed_TellsEachWorkerOnce`: the reader returns only the second note's text (or null when the second
  sent), never the first's stale `told`. Breaks if a late failure overwrites a newer state.
- `link-notes.test.ts`, a new table `prefix_OwedNoteLifecycle: $given`: add the row `delivered, forget, returned,
  asked` (null). Rows `delivered, then asked again` (null),
  `returned, then asked again` (the note), `the link went back to what it was told` (null, entry gone), `forget, then
  asked` (null), `disposed` (the registration's `dispose` ran). Breaks if a delivered note repeats, a returned note is
  lost, or the reader outlives `dispose`.
- `start.test.ts`: change `linkNotes_WorkersHearAttachAndRulesNotTheLaunchLinkOrTheirClose` and
  `linkNotes_IdleWorkerWithProcessUpHearsAtItsNextTurn` to read the registered prefix reader in place of emitting
  `chat.turnStarted`. Add `linkNotes_ClearDropsWhatIsOwed`: an owed worker, then `chat.sessionCleared` for it; the
  reader returns null. Breaks if the wiring drops the reader or a `/clear` sends the note twice.

CHANGELOG (`## Unreleased` › `### Fixed`): `A resting or idle worker told of a new manager link or rules now reads the
note at the start of its next message, so its first reply already follows them; a note never wakes a worker.`

Done when: `npm run typecheck` passes; `grep -n 'onTurnStarted\|sendIntoTurnOrSend' src/plugins/managers/main/link-notes.ts`
prints nothing; the test gate runs the tests above.
Commit: one commit for the group.

## Proof

Commit df85749c · proof: diff read: send-prefix link notes, forget on clear; wave 2 typecheck clean · concerns: manifest header comment stale (fixed in 10); delivered() deletes entry outright (async into-turn race window); generation maps unbounded per app run
