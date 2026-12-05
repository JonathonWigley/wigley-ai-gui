# 08 — Build results through the mailbox

Status: done
Type: Task
Rung: standard · swaps one send call in `tell` for `mailbox.send`, the app-sender shape 07 uses for forms (`src/plugins/forms/main/review.ts` `handOff`), with every field pinned here
Wave: 3 · Depends on: 04, 05
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/builds/main/start.ts`
- modify `src/plugins/builds/manifest.ts`
- modify `docs/features/builds/design.md`
- test `src/plugins/builds/main/start.test.ts`

Consumes:
- `MailboxMainExports.send(request: SendRequest): Promise<SendResult>` and `mailboxMainKey` ← 05 (declared in 04's
  `src/plugins/mailbox/contract.ts`)
- `SendRequest`, `SendResult`, `EventData` ← 04
- `EventData` member for `build-finished`, exactly
  `{ kind: 'build-finished'; stage: 'failing' | 'ended' | 'set-ended'; backendId: string; gameId: string; setRunId: string | null; builds: readonly { buildId: string; result: BuildResult | null }[] }`
  ← 04 (this plan's pick; 04 declares it, importing nothing from `builds`: `result` is typed there as
  `'success' | 'failure' | 'cancelled' | null`, the same members as `builds/contract.ts` `BuildResult`)

Produces:
- `messageOf(event, filesOf)` in `src/plugins/builds/main/start.ts` returns `{ sessionId, line, text, data, key }`:
  `data` the `build-finished` record below, `key` the retry key below

## What changes

Today `tell` (`builds/main/start.ts` ~664-692) sends each `BuildsEvent`'s text (`failingMessage`, `endedMessage`,
`setEndedMessage` from `build-messages.ts`) to its session with `chat.send(sessionId, { text, images: [] })`, after
the store write and the row check, logging `<line>: sent` or `<line>: send failed: <error>`.

After this task `tell` calls `mailbox.send` instead, with:

- `from: { app: 'builds' }`, `to: [sessionId]`, `kind: 'build-finished'`, `body: text` (the message text unchanged:
  agents read its lines, so `build-messages.ts` is not touched)
- `data` per event kind:
  - `failing` → `stage: 'failing'`, `backendId: ref.backendId`, `gameId: game.id`, `setRunId: null`,
    `builds: [{ buildId: ref.buildId, result: null }]` (the build still runs)
  - `ended` → `stage: 'ended'`, the same ids, `builds: [{ buildId: ref.buildId, result: build.result ?? 'failure' }]`
    (the same fallback `endedMessage` reads)
  - `setEnded` → `stage: 'set-ended'`, `backendId: setRun.backendId`, `gameId: game.id`, `setRunId: setRun.id`,
    `builds`: one per `setRun.builds` ref in set order, `result` from the listed build, null for a build no longer
    listed
- `key`: `build:<backendId>/<buildId>:<sessionId>:failing`, `build:<backendId>/<buildId>:<sessionId>:ended`,
  `set:<setRunId>:<sessionId>:ended`, the linked session in each, since links are per session and the mailbox dedupes
  by sender and key alone: two sessions linked to one build each get the message (a `tell_Request_CarriesStageIdsAndKey`
  row). The
  flags `markTold` writes stay the first guard; the key makes a repeat tell after a restart store once (spec § The
  model, Retries).
- `refs: []`, `important: false`, `replyTo: null`, `forwardOf: null`, `answerBy: null`, `onNoAnswer: null`
- The store-written and row checks before the send stay as they are, with their log lines.
- Logs: `{ ok: true, id }` → `<line>: sent #<id>`; `{ ok: false, refusal }` → `<line>: send refused: <refusal>`; a
  rejection → `<line>: send failed: <error>`, as today. `tell` does not await the receipts.
- `chat` stays a dependency: `builds` still calls `chat.restored()` in `ready` and `queueing.ts` launches a set's
  agent through `chat.launch`. Only the send moves.

Manifest: `src/plugins/builds/manifest.ts` `dependsOn.main` becomes `['chat', 'mailbox']`.

Doc: `docs/features/builds/design.md` § Sessions, the **Finish message** bullet (~336-337, "through chat's
`send`") and the **Failing message** bullet (~350-353, "`builds` sends the session"); change each to say it goes to the session as a
`build-finished` mail from `app:builds` through the mailbox, with the stage in its data, and leave the message text
example as it is. This doc is not in the plan's Docs written ahead, so this task keeps it true.

Decisions:
- Failing, ended and set-ended messages are one event kind, `build-finished`, told apart by `data.stage` (the plan's
  `EventKind` list has one build kind; the spec's delivery table makes it `interrupt`, so a failing build still
  reaches a resting session at once).
- `data` carries ids and results, never the text, so a check joins a build's messages by `backendId`/`buildId`.
- A retry key per event, built from the same ids the flags use.

GIVEN a linked build that ends with `success` WHEN builds tells its session THEN `mailbox.send` gets one request from
`app:builds` to that session, kind `build-finished`, body starting `Build ended:`, `data.stage` `ended`, the build's
id with result `success`, and key `build:b1/<id>:ended`.
GIVEN a set run whose second build is no longer listed WHEN the set ends THEN its request's `data.builds` lists both
refs in set order, the second with result null.
GIVEN a send the mailbox refuses WHEN builds tells THEN it logs `<line>: send refused: <refusal>` and the flag stays
written.

Tests (`src/plugins/builds/main/start.test.ts`):
- `startOnHarness` adds `fakeDependency(mailboxMainKey, () => mailbox)` with `send: vi.fn(async () => ({ ok: true, id: 1, receipts: Promise.resolve([]) }))`;
  `chat.send` leaves the fake.
- Every `run.chat.send` assertion (~420, 432-440, 506-507, 522, 534, 618-619, 882-887, 907-908, 930) reads
  `run.mailbox.send` and the request's `body`; the `not written, not sent` and `no session row, not sent` cases keep
  their log assertions.
- New table `tell_Request_CarriesStageIdsAndKey` with rows ended (success), ended with a failed job (result
  `failure`), failing (result null, stage `failing`), set ended with one build unlisted: each asserts `kind`, `from`,
  `to`, `data` and `key` whole. Breaks if a stage maps to the wrong `data.stage`, a result is read from the wrong
  build, or the key drops the stage.
- New row in the log assertions: a refused send logs `ended b1/x for s1: send refused: <refusal>`.

Done when: `npm run typecheck` passes; `grep -n 'chat.send' src/plugins/builds/main/start.ts` prints nothing; the test
gate runs the tests above.
Commit: one commit for the group

Live check, deferred to [17-final-verification.md](17-final-verification.md):
- expected: a build linked to a session (the fixture backend under a drive run) ends, and the session's chat shows
  one `build-finished` event row from `app:builds` whose body is the `Build ended:` text

## Proof

Commit e3707bfd4 · proof: diff read; wave 3 typecheck and lint pass after d34d3aa65 (fixes) and 86e2e0d49 (oxfmt) · concerns: key is null for a set run with no session; did not reuse fakeMailbox; one test assumes the clock at 0
