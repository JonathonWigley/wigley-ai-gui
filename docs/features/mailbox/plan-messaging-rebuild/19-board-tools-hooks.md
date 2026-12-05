# 19 — Board tools, hook handlers and claim conflicts

Status: done
Type: Batch
Rung: deep · the claim-conflict sender remembers and forgets entries across the board's and the mailbox's lifecycles (claims expiring, released or ended, touches leaving the feed) and must not remember a refused async send; plus three agent tools and two hook handlers over 03's modules
Wave: 4 · Depends on: 03, 05 (`mailbox.send`), 20 (both change `TOOL_COUNT` in `scripts/readme-coverage.test.mts`)
Plan: [plan.md](plan.md)

Part two of the `board` plugin (`docs/features/board/design.md` § The edit warning, § The agent's tools): the
`read_board`, `claim` and `release_claim` tools, the `board.pre` and `board.post` hook handlers, the `claim-conflict`
event the board sends a manager through the mailbox at claim time and at warning time, and the drive actions. Facts only from the chatroom's
`src/plugins/chatroom/main/chatroom-tools.ts` (`repoRelative` ~492, the calling agent through `chat.toolCaller` ~482)
and `hook-handlers.ts` (request parsing, the commit target, the five-line cap); nothing is moved or imported (D55).

Files:
- create `src/plugins/board/main/board-tools.ts`
- create `src/plugins/board/main/hook-handlers.ts`
- create `src/plugins/board/main/conflicts.ts`
- modify `src/plugins/board/main/start.ts`
- modify `scripts/readme-coverage.test.mts`
- test `src/plugins/board/main/board-tools.test.ts`
- test `src/plugins/board/main/hook-handlers.test.ts`
- test `src/plugins/board/main/conflicts.test.ts`
- test `src/plugins/board/main/start.test.ts`

Consumes:
- `BOARD_HOOK_PRE`, `BOARD_HOOK_POST`, `BoardHookRequest`, `Claim`, `ClaimTarget`, `ClaimHolder`, `BoardRow` ← 03
- `MailboxMainExports.send`, `mailboxMainKey`, `SendRequest`, `SendResult`, `EventData` (`claim-conflict`: `{ kind: 'claim-conflict'; rowIds: readonly [string, string]; target: string }`) ← 04, 05 (the board's manifest names `mailbox` in `dependsOn.main`, 03)
- `managers.state` as 03 already reads it (the `workers` map: a row's manager)
- `parseClaimTarget`, `claimTargetText` ← 03 · `Claims`, `ClaimResult` ← 03 · `BoardFeed`, `Touch` ← 03 · `boardMainPart` ← 03

Produces:
- `export const READ_BOARD_TOOL = 'read_board'`, `export const CLAIM_TOOL = 'claim'`, `export const RELEASE_CLAIM_TOOL = 'release_claim'` in `board-tools.ts`
- `export function createBoardTools(deps: BoardToolsDeps): { definitions: readonly ToolDefinition[]; startSession(session: AgentSession): ToolSession }` in `board-tools.ts`
- `export function createHookHandlers(deps: HookHandlersDeps): { pre: HookHandler; post: HookHandler }` in `hook-handlers.ts`
- `export type ConflictSource = { readonly claimId: string } | { readonly touch: { readonly rowId: string; readonly path: string } }` and `export function createConflictSender(deps: ConflictSenderDeps): { overlap(rowIds: readonly [string, string], target: string, source: ConflictSource): Promise<void> }` in `conflicts.ts`
- drive actions `board.read` and `board.claim`

Decisions:
- **Wiring** in `start.ts`: `sessions.contributeTools([...definitions], startSession, { turnRoles: { read_board: 'reports', claim: 'reports', release_claim: 'reports' } })`
  (the pattern of `src/plugins/chatroom/main/start.ts` ~364); `sessions.addHookHandler(BOARD_HOOK_PRE, pre)` and
  `(BOARD_HOOK_POST, post)`; the conflict sender over `api.dependency(mailboxMainKey)`, handed to the tools and the
  hook handlers. The board emits no event. No standing note is added with `chat.addInstructions`: the `auri:mailbox` skill and the tool
  descriptions carry when to read the board.
- **Caller.** A tool call's holder is the session row and `chat.toolCaller(session.id, toolUseId)`'s agent id
  (`MAIN_AGENT_ID` or none reads as null): a subagent calls as itself.
- **`read_board`** — input `{ project?: string }`. Awaits `feed.refresh(project ?? null)` (bounded by the two-second
  window), then lists `feed.rows(project ?? null)`. Text, one block per row in attention order, a blank line between
  blocks; a detail line is left out when it has nothing:
  ```
  "<title>" (<project>) — <state>[ · <step>]
    folder <folder> · branch <branch>
    clone <pool> #<number>, held by <this session | another session | the user | no one>
    manager "<manager>"
    uncommitted: <path> (by "<by>"), <path>, … and <n> more
    unpushed: <path>, <path>, … and <n> more
    claim <id> <target> — <reason>, <n> min left
  ```
  No rows: `No live sessions.`; none in the project: `No live sessions in <project>.` Minutes left are
  `max(1, ceil((expiresAt - now) / 60000))`.
- **`claim`** — input `{ target: string, reason: string, minutes?: integer ≥ 1 }`, all but `minutes` required.
  Description: `Claims a path glob (relative to your folder, or absolute inside your repo), branch:<name> or resource:<name> for reason, for minutes (the setting board.claimMinutes when left out). Claims are advisory: another session about to edit or commit a claimed path is warned to ask you. Claiming the same target again renews it. Returns the claim and any other session's claim it overlaps.`
  A path target is made repo-relative from the session folder's `Git.topLevel` (absolute kept, relative joined to
  the folder, then `segmentsBelow` the root) before `parseClaimTarget`. Refusals, verbatim as tool errors:
  `<path> is outside this session's repo.`, `This session's folder is in no git repo; claim a branch: or resource: target.`,
  `Not a claim target: <text>.`, and 03's `ClaimResult` refusals. Success text:
  `Claim <id> holds <target> until <ISO 8601>.` then one line per overlap
  `Overlaps claim <id> by "<title>": <target> (<reason>).`
- **Overlap at claim time.** For each other row among the returned overlaps, once per row, call
  `conflicts.overlap([<claimer row>, <other row>], claimTargetText(<new claim's target>), { claimId: <the other row's overlapping claim id> })`.
- **`release_claim`** — input `{ target?: string }`; with it, the row's claims on that target (parsed as `claim`
  parses, with the same verbatim refusals, so a typo never reads as a release); without, every claim of the session.
  Text: `Released <n> claim(s).`
- **`board.pre`** — parses the request as `BoardHookRequest` (a bad request logs
  `<hook> hook request not understood from <session id>` and answers `{ text: null }`). The root is
  `Git.topLevel(cwd)`; none answers `{ text: null }`. Each path below the root becomes repo-relative; a commit asks
  `<relative>/**`, or `**` for the root itself, and its uncommitted check counts files under the path. Lines, in path
  order, claims first then uncommitted files, each by another row only:
  - `Board: <shown path> is claimed by "<holder title>" (<reason>; <n> min left) — ask them with send_message before you change it.`
  - `Board: <shown path> has uncommitted changes from "<toucher title>" — ask them with send_message before you change or commit it.`

  `<shown path>` is the path relative to `cwd` when below it, else as given. More than five lines keep the first five
  and add `… and <n> more.` The answer is `{ text: <lines joined by \n> }`, or `{ text: null }` with none.
- **Overlap at warning time.** Each warning line calls `conflicts.overlap([<asking row>, <claim holder's or toucher's
  row>], <repo-relative path>, <{ claimId } for a claim line, { touch: { rowId: <toucher row>, path } } for a touch line>)`.
  Repeats across calls are folded by the conflict sender, below.
- **The `claim-conflict` send** (`conflicts.ts`; board design § The edit warning, mailbox design § Copies to the
  manager). The board sends it itself, because it knows when a claim or touch ends; the mailbox never reads the board.
  - Only when both rows' manager in `managers.state` `workers` is one row M (two workers of one manager); a pair with
    no common manager, or a worker and its own manager, sends nothing.
  - Once per pair (order ignored) and source while the source lives: the sender remembers `<pair>\n<source>`, where
    the source is the claim id for a claim (so a claim on `src/**` met at claim time and again at a warning on
    `src/a.ts` sends once) and the repo-relative path for a touch, and, at each `overlap` call before checking, forgets each entry whose claim is no longer in
    `claims.live(null)` (expired, released, or its session ended) or whose touch the feed no longer reports
    (`feed.uncommittedByOthers(<asking row>, [path], false)` lists no touch by that row). Memory only: after an app
    restart a live conflict may be sent once more.
  - The send: `{ from: { app: 'board' }, to: [M], kind: 'claim-conflict', body: '"<title A>" and "<title B>" overlap on <target>.', refs: [], important: false, replyTo: null, forwardOf: null, answerBy: null, onNoAnswer: null, key: null, data: { kind: 'claim-conflict', rowIds, target } }`, titles by 03's title rule. A refusal or a rejected send logs `claim-conflict not sent to <M>: <reason>` and is not remembered, so the next overlap tries again.
- **`board.post`** — for `edit` and `write`, resolves the root with `Git.topLevel(cwd)` as `board.pre` does (none
  records nothing), makes each path below it root-relative with `/` separators (03's touch form), and calls
  `feed.noteTouched(session.id, agentId ?? MAIN_AGENT_ID, paths)`; a
  commit records nothing. Always `{ text: null }`: the board warns before a tool, not after.
- **Drive actions** (the drive skill's pattern: a plugin offers its fixtures as drive actions, as the chatroom's
  `post` and `read` in `chatroom/main/start.ts` ~560-610):
  - `board.read` `{ project?: string }` — awaits a refresh and returns `feed.rows(project ?? null)` as JSON.
  - `board.claim` `{ row: string, target: string, reason: string, minutes?: number }` — claims as that row's main
    agent through the same path as the tool, sends the same conflicts, and returns `{ id, overlaps: [<claim ids>] }`;
    throws with the refusal text.
- `scripts/readme-coverage.test.mts` `TOOL_COUNT` rises by 3 from the value on this group's base (20 raised it by 2
  in wave 3; 12 lowers it in wave 6). The README rows for the three tools are written ahead.

GIVEN a session's live claim on `src/a.ts` WHEN another session's agent is about to edit `src/a.ts` THEN `board.pre`
answers one `Board: src/a.ts is claimed by …` line, and when both are workers of one manager, that manager gets one
`claim-conflict` from `app:board` naming both rows
GIVEN another session's live claim on `src/**` WHEN a session claims `src/a.ts` THEN the tool lists the overlap, and a
second claim of the same target while the first's claim lives sends no second `claim-conflict`

Tests:
- `board-tools.test.ts` over fakes of `Claims`, `BoardFeed`, `Git` and `toolCaller`:
  `claim_Refuses` table (outside the repo, no repo for a path, unparsable text, an empty reason) with the verbatim
  texts; `claim_CallsOverlapOncePerOtherRow` (two overlapping claims of one other row and one of a same-row
  subagent make one `overlap` call; the **claim-time trigger row**); `claim_RenewsAndAnswers` (success text with the ISO time);
  `readBoard_Text` table (a full row, a row with only the header, no rows, an unknown project);
  `releaseClaim` table (by target, all, an unparsable target refused with `claim`'s text).
- `conflicts.test.ts` adds a row: a claim on `src/**` overlapping at claim time, then a `board.pre` warning on
  `src/a.ts` against the same claim, sends one `claim-conflict`.
- `hook-handlers.test.ts`: `pre_Warnings` table (another row's claim, a same-row claim gives nothing, another row's
  uncommitted file, a commit of the root asks `**`, a path outside the root, a bad request) asserting the verbatim
  lines; `pre_CapsAtFiveLines` (6 lines → 5 and `… and 1 more.`, from `MAX_WARNING_LINES`); `pre_CallsOverlapPerLine`
  (the **hook-time trigger row**: a claim line and a touch line give two `overlap` calls with the repo-relative
  targets and their sources); `post_RecordsEditsNotCommits`.
- `conflicts.test.ts` over a fake `send`, a fake `Claims` and feed, and a built `managers.state`: one table — two
  workers of one manager (sent to M with the pinned body and data), workers of two managers (none), a worker and its
  manager (none), two unmanaged rows (none); then: a repeat while the claim lives (none), a repeat after the claim
  left `live` (sent again), a repeat after the touch left the feed (sent again), a refused send (logged, sent again
  next time). Breaks if a conflict goes to a non-common manager or repeats while its source lives.
- `start.test.ts`: the three tool names reach `contributeTools` with their `reports` roles, and both hook names are
  registered.

Done when: `npm run typecheck`, `npm run lint` pass; the test gate runs the tests above and
`scripts/readme-coverage.test.mts`. Live checks in `17-final-verification.md`: a real Claude session's edit of a file
another session claimed shows the warning in its context; `board.read` and `board.claim` in a drive run; a
`claim-conflict` from `app:board` reaching the manager of two overlapping workers.

Commit:    one commit for the group

## Proof

Commit 03550827f · proof: diff read; wave-4 typecheck and lint clean (oxfmt in e509dede4) · concerns: an edit in another clone records no touch or uncommitted warning (feed API taking the root proposed as a 03 contract change); multi-line doc comments; no-project claim refusal wording; start.test fakes the mailbox inline
