# 01 — Starter on launch

Status: done
Type: Task
Rung: hard · the value rides the new row's deferred `sessionOpened`, which fires on the harness's async host id report
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/chat/contract.ts` · modify `src/plugins/chat/main/start-session-tool.ts` ·
           modify `src/plugins/chat/main/chat-sessions.ts` · test `src/plugins/chat/main/start-session-tool.test.ts` ·
           test `src/plugins/chat/main/chat-sessions.test.ts`
Bookkeeping: add this task's own line to `CHANGELOG.md` (Decisions, the changelog bullet)
Consumes:  `LaunchRequest` (`src/plugins/chat/contract.ts:110`), `ChatMainEvents.sessionOpened`
           (`src/plugins/chat/contract.ts:655`), `startSession` in `src/plugins/chat/main/start-session-tool.ts`
           (the caller is its `session: AgentSession` argument)
Produces:  `LaunchRequest.startedBy?: string` and `ChatMainEvents.sessionOpened.startedBy?: string` in
           `src/plugins/chat/contract.ts` (05 hears the event)
Decisions:
- `startedBy` is the app row id of the session that asked for the launch (plan decision, File Structure).
- `start_session` sets `startedBy: session.id`, the caller's row id, on every request it builds (plan decision).
- Chat keeps the value only until the row's `sessionOpened` fires. It is never saved: no field in `SavedSession`
  (`open-sessions.ts`), in `savedSessionOf`, in `HeldSession` past the pending open, or in `AdoptRequest`
  (plan decision: "the starter lives only on the launch and the event").
- `sessionOpened` carries a `startedBy` key only for a row opened by `launch` whose request held a `startedBy`. Every
  other origin (`new`, `resumed`, `restored`; `SessionOrigin` at `chat/contract.ts:580`) and a launch with no
  `startedBy` carry no `startedBy` key, as `ephemeral` is left out today (plan decision). `adopt`
  (`chat-sessions.ts:4085`) opens its row through `openRestoredRow` with origin `'launched'` and the request's host
  id, so its `sessionOpened` is the immediate emit, with `startedBy: null` passed and no key in the event.
  `AdoptRequest` does not gain the field.
- How the value reaches the emit (drafter, from the tree): a launched row always opens with no host id
  (`startNew` passes `hostId: null`), so `openRow` stores its origin in `HeldSession.pendingOpened`, and
  `adoptHostId` (`chat-sessions.ts:2196-2206`) fires `sessionOpened` once the harness reports the id. That report
  can come during `startProcess`, before `startNew` returns to `launch`, so the value must be on the held session
  before the process starts. Thread it as below; do not set it after `startNew` returns.
- `prepareLaunch` (the session host's prepared run) ignores `startedBy`: an adopted row fires no `startedBy`
  (drafter, from scope: `start_session` calls `chat.launch`, never `prepareLaunch`).
- A launched row that closes before its harness reports a host id fires no `sessionOpened` today, so its starter is
  lost with it (existing behaviour, kept).
- The changelog (plan decision "Changelog and README per task", Ruling R3, and ruling C12): `npm run lint`'s
  changelog check wants an added `## Unreleased` entry. Tasks 01, 02 and 03 each add their own line, so no wave-1
  task waits on another for lint. The main agent makes this edit at the group's commit (`Bookkeeping:`, so the three
  wave-1 tasks share no file in Files); the worker leaves `CHANGELOG.md` alone. Under `## Unreleased` in `CHANGELOG.md`, under the heading `### Added` (add the
  heading when it is not there yet; a wave-mate may have added it first), add this line, verbatim:
  ``- `start_session` records the session that started each new session, and the new row's `sessionOpened` event carries it as `startedBy`.``
  Task 10 does not repeat it.

GIVEN a `start_session` call from row `caller` WHEN it launches THEN the `LaunchRequest` holds `startedBy: 'caller'`
GIVEN a `launch` with `startedBy: 'row-starter'` WHEN the harness reports the new host id THEN `sessionOpened` holds
  `origin: 'launched'` and `startedBy: 'row-starter'`
GIVEN a `launch` with no `startedBy` WHEN the host id is reported THEN `sessionOpened` has no `startedBy` key
GIVEN a new, resumed or restored row WHEN `sessionOpened` fires THEN it has no `startedBy` key
GIVEN a `prepareLaunch` request with `startedBy: 'row-starter'` WHEN the host's run is adopted THEN `sessionOpened`
  has no `startedBy` key
GIVEN a launched row with a `startedBy` WHEN chat saves `open-sessions.json` THEN the saved record has no
  `startedBy` key

Tests:
- `start_session` (`it.each(ROWS)`) in `start-session-tool.test.ts` — every row with a `launched` request gains
  `startedBy: 'caller'` (the fixture's caller id is `'caller'`, set at `toolSession`). Catches a request built
  without the starter.
- `sessionOpened_EachPath_CarriesOrigin given $given` in `chat-sessions.test.ts` — add the row
  `{ given: 'a launch with a starter', list: [], open: (test) => test.chat.launch({ ...START, message: IDLE_SEND,
  startedBy: 'row-starter' }), opened: [{ ...OPENED_NEW, origin: 'launched', startedBy: 'row-starter' }] }`. Change
  the assertion from `toEqual` to `toStrictEqual`, so the existing rows (`a launch` included) fail when an event
  holds a `startedBy` key, even one set to `undefined`. Catches a starter lost between `launch` and the deferred
  emit, and a key leaking onto other origins.
- `prepareLaunch_StarterOnTheRequest_AdoptedRowOpensWithNoStarter` (new) in `chat-sessions.test.ts`, beside
  `adopt_ProcessRunsHere_AttachesUnderTheRowId` and set up as it is: call
  `test.chat.prepareLaunch({ ...LAUNCH, startedBy: 'row-starter' }, {})`, then `test.chat.adopt(adoptRun())` (both
  in `describe('createChatSessions prepare and adopt')`). Assert, reading `emittedOf(test, 'sessionOpened')` as the
  origin test does, that the adopted row's one event has `origin: 'launched'` and
  `expect(event).not.toHaveProperty('startedBy')`. Catches the one path where a request holds the field and the event
  must not.
- `savedSession_LaunchWithStarter_SavesNoStarter` (new) in `chat-sessions.test.ts`, in
  `describe('createChatSessions saved sessions')` — launch with `startedBy: 'row-starter'`, `await flush()` so the
  host id is adopted and the row is saved, then assert
  `expect(test.saved.last()?.sessions[0]).not.toHaveProperty('startedBy')`, as
  `setHeadless_HeldRow_PublishesAndSaves` reads `test.saved.last()`. Catches the starter leaking into saved data.

Self-test: none (no key behaviour; 05's link is checked in its own tests and 12's live check).

Approach:
- `src/plugins/chat/contract.ts`:
  - `LaunchRequest`: add `startedBy?: string;` after `owner?: string;`. Add this paragraph to the comment above
    the type, after the `owner` paragraph: "`startedBy`: the app row id of the session that asked for the launch
    (`start_session` sets its caller's). It reaches only this row's `sessionOpened`; chat does not save it, and a
    prepared launch (`prepareLaunch`) ignores it."
  - `ChatMainEvents.sessionOpened`: add `startedBy?: string;` after `origin: SessionOrigin;`. Add this sentence to
    the `sessionOpened` comment paragraph (line 622-627), after "...when the row closes first.": "A row `launch`
    opened from a request with a `startedBy` carries it; every other `sessionOpened` has no `startedBy` key."
- `src/plugins/chat/main/start-session-tool.ts`, `startSession`: add `startedBy: session.id` to `fields`
  (now `{ profile, message, headless }`). Update the comment above `startSession` with: "The request names the
  caller's row as its `startedBy`."
- `src/plugins/chat/main/chat-sessions.ts`:
  - `HeldSession.pendingOpened`: change its type from `SessionOrigin | null` to
    `{ origin: SessionOrigin; startedBy: string | null } | null`, and its comment to "The origin of the
    `sessionOpened` a row opened with no host id fires once its harness reports an id, and the row that launched
    it (null for none); null when none is pending."
  - `StartFlags`: add `startedBy: string | null;` with the comment "The row that asked for a launch; null for none.
    Reaches only the row's pending `sessionOpened`, never saved."
  - `openAndStart`'s `opening` and `openRow`'s `opening`: add `startedBy: string | null`. `openAndStart` passes
    `opening.startedBy` to `openRow`. `startNew` passes it through `...flags`, as today.
  - `openRow`: `pendingOpened` becomes `{ origin: opening.origin, startedBy: opening.startedBy }` where it now is
    `opening.origin` (the condition `profileDir !== null && hostId === null` stays). The immediate emit for a row
    with a host id passes `startedBy: null`.
  - Every other caller passes `startedBy: null`: `openRestoredRow`'s `openRow` call (line ~3919), the `openRow`
    call at line ~3167, the `openAndStart` call in `resume` (line ~4528), and the `start` export's `startNew` flags
    (line ~4709).
  - `launch`: its flags gain `startedBy: request.startedBy ?? null`.
  - `prepareLaunch` and `adopt`: no change.
  - `emitSessionOpened`: add a `startedBy: string | null` parameter after `origin`, and spread
    `...(startedBy === null ? {} : { startedBy })` into the event, beside `...ephemeralKeyOf(ephemeral)`.
    `adoptHostId` reads `session.pendingOpened.origin` and `.startedBy` and passes both.
Done when: compiles (`npm run typecheck`), `npm run lint` passes, the tests above pass
Commit:    one commit for the group

## Proof

Commit 709a6d7c · proof: diff read: LaunchRequest.startedBy and sessionOpened.startedBy present; wave 1 typecheck passes · concerns: saved-session test assumes save without restore; origin table now toStrictEqual
