# 03 — Board plugin: contract, claims, rows and registration

Status: done
Type: Batch
Rung: deep · crosses async git reads under a timer window, claims saved to disk with expiry read at every read, and chat's and sessions' lifecycles
Wave: 3 · Depends on: 04 (both edit `src/plugins/manifests.ts`), 05 (both edit `src/plugins/main.ts`; the manifest names `mailbox` in `dependsOn`, whose main part 05 registers)
Plan: [plan.md](plan.md)

The new `board` plugin (`docs/features/board/design.md`), built new, part one of two: the contract, the claims and
their store, the rows in attention order with touches and git state, the main part's start wiring with no tools or
hooks yet, and the plugin's registration. `19-board-tools-hooks.md` adds the agent's tools, the hook handlers, the
`claim-conflict` sends through the mailbox and the drive actions on top.

The chatroom's board code is read for facts and edge cases only, never moved or imported (D55):
`src/plugins/chatroom/main/board.ts` (git read, attribution, stale touches, clone holder),
`board-feed.ts` (the two-second read window per root, one read at a time, `refresh` resolving once a read started
after the call), `claim-paths.ts` (repo-relative normalising, the glob rules, the overlap rule), the claim parts of
`room-service.ts` (~1362-1455: renewal, release, `endClaimsOf`), `agent-entries.ts` (touches from `fileWritten`,
replayed events included) and `roster.ts` (a session's name: `editableTitle` of its titles, else its label).

Files:
- create `src/plugins/board/contract.ts`
- create `src/plugins/board/manifest.ts`
- create `src/plugins/board/main/claim-targets.ts`
- create `src/plugins/board/main/claims.ts`
- create `src/plugins/board/main/board-rows.ts`
- create `src/plugins/board/main/board-feed.ts`
- create `src/plugins/board/main/start.ts`
- modify `src/plugins/main.ts`
- modify `src/plugins/manifests.ts`
- test `src/plugins/board/main/claim-targets.test.ts`
- test `src/plugins/board/main/claims.test.ts`
- test `src/plugins/board/main/board-rows.test.ts`
- test `src/plugins/board/main/board-feed.test.ts`
- test `src/plugins/board/main/start.test.ts`

Consumes:  none
Produces:
- in `src/plugins/board/contract.ts`:
  - `export type BoardState = 'needs you' | 'waiting' | 'working' | 'idle' | 'done' | 'connected' | 'gone'`
  - `export interface BoardClone { readonly pool: string; readonly number: number; readonly holder: 'this' | 'other' | 'user' | 'none' }`
  - `export interface BoardFile { readonly path: string; readonly byRowId: string | null; readonly by: string | null }`
  - `export type ClaimTarget = { readonly path: string } | { readonly branch: string } | { readonly resource: string }`
  - `export interface ClaimHolder { readonly rowId: string; readonly agentId: string | null }`
  - `export interface Claim { readonly id: string; readonly project: string; readonly holder: ClaimHolder; readonly target: ClaimTarget; readonly reason: string; readonly expiresAt: number }`
  - `export interface BoardRow { readonly rowId: string; readonly title: string; readonly project: string | null; readonly harness: string | null; readonly state: BoardState; readonly step: string | null; readonly folder: string | null; readonly branch: string | null; readonly clone: BoardClone | null; readonly uncommitted: readonly BoardFile[]; readonly uncommittedMore: number; readonly unpushedPaths: readonly string[] | null; readonly unpushedMore: number; readonly claims: readonly Claim[]; readonly manager: string | null }`
  - `export interface BoardMainExports { rows(project: string | null): readonly BoardRow[] }` and `export const boardMainKey: DependencyKey<BoardMainExports, 'main', 'board'>`
  - `export const BOARD_HOOK_PRE = 'board.pre'`, `export const BOARD_HOOK_POST = 'board.post'`
  - `export interface BoardHookRequest { readonly tool: 'edit' | 'write' | 'commit'; readonly paths: readonly string[]; readonly agentId: string | null; readonly cwd: string }`
- in `src/plugins/board/main/claim-targets.ts`:
  - `export function parseClaimTarget(text: string): ClaimTarget | null`
  - `export function claimTargetText(target: ClaimTarget): string`
  - `export function claimTargetsOverlap(a: ClaimTarget, b: ClaimTarget): boolean`
  - `export function claimCoversPath(target: ClaimTarget, path: string): boolean`
- in `src/plugins/board/main/claims.ts`:
  - `export const CLAIMS_FILE = 'claims.json'`
  - `export interface ClaimStore { load(): Promise<readonly Claim[]>; save(claims: readonly Claim[]): Promise<void>; settled(): Promise<void> }`
  - `export function createFileClaimStore(data: Files, log: PluginLog): ClaimStore` and `export function createMemoryClaimStore(): ClaimStore`
  - `export interface ClaimRequest { readonly project: string; readonly holder: ClaimHolder; readonly target: ClaimTarget; readonly reason: string; readonly minutes: number | null }`
  - `export type ClaimResult = { readonly ok: true; readonly claim: Claim; readonly overlaps: readonly Claim[] } | { readonly ok: false; readonly refusal: string }`
  - `export interface Claims { claim(request: ClaimRequest): Promise<ClaimResult>; release(rowId: string, target: ClaimTarget | null): Promise<readonly Claim[]>; live(project: string | null): Promise<readonly Claim[]>; covering(project: string, path: string, under: boolean, askerRowId: string): Promise<readonly Claim[]>; endSession(rowId: string): Promise<void> }`
  - `export function createClaims(deps: { store: () => ClaimStore; clock: Clock; randomHex: RandomHex; claimMinutes: () => number }): Claims`
- in `src/plugins/board/main/board-rows.ts`: `export function buildBoardRows(inputs: BoardInputs, paths: Pick<Paths, 'samePath' | 'segmentsBelow'>): BoardRow[]`, `export interface Touch { readonly path: string; readonly rowId: string; readonly agentId: string; readonly at: number }`, `export interface TouchTracker`, `export function createTouchTracker(paths): TouchTracker`
- in `src/plugins/board/main/board-feed.ts`: `export const GIT_READ_WINDOW_MS = 2_000` and `export function createBoardFeed(deps: BoardFeedDeps): BoardFeed`, where `BoardFeed` is `{ track(rowId: string, folder: string | null): void; untrack(rowId: string): void; rows(project: string | null): BoardRow[]; refresh(project: string | null): Promise<void>; noteTouched(rowId: string, agentId: string, paths: readonly string[]): void; uncommittedByOthers(rowId: string, paths: readonly string[], under: boolean): readonly Touch[]; settled(): Promise<void>; stop(): void }`
- in `src/plugins/board/main/start.ts`: `export const boardMainPart: MainPart<typeof boardManifest>`, typed with `MainApi<typeof boardManifest, ChannelShape, Record<never, never>, QualifiedEvents<'chat', ChatMainEvents> & QualifiedEvents<'sessions', SessionsMainEvents>>` (the board emits no events: it tells a manager of a conflict through the mailbox, 19) (the pattern in `src/plugins/sessions/main/start.ts` ~60 and `src/plugins/auto-retro/main/start.ts` ~74)

Decisions:
- **Manifest** (`definePlugin`, as `src/plugins/chatroom/manifest.ts`): id `board`, label `Session board`, description
  `"Every session's live state, and advisory claims on paths, branches and named resources."`;
  `dependsOn: { main: ['sessions', 'chat', 'workflow', 'mailbox'], page: [] }` (`mailbox` for 19's `claim-conflict`
  send; nothing in this task calls it), `reads: { main: ['unity-pool', 'managers'], page: [] }`;
  `commands: {}`; `settings: { claimMinutes: 30 }`; `settingInfo.claimMinutes`: label `Claim length`, description
  `How many minutes a claim holds when the agent names no length.`; `demoSkip`:
  `It has no view of its own: agents read it with read_board, and the side bar shows the sessions.` The plugin has no
  page part, so `src/plugins/page.ts` is not touched; `scripts/check-layers.mts` gets a `PLUGIN_EXTRAS` entry only if
  `npm run lint` refuses an import, and none is expected (the contract holds types and constants only).
- **Registration**: `boardMainPart` in `src/plugins/main.ts` and `boardManifest` in `src/plugins/manifests.ts`,
  placed by the order those lists already follow (the layer check's composition rule fails on a miss or a repeat).
- **Claim targets.** The text an agent gives: `branch:<name>`, `resource:<name>`, else a path glob. A path glob is
  normalised as `normalizeClaimPath` does today (trimmed, `\` to `/`, `//` collapsed, `.` segments and one trailing
  `/` dropped; null when empty, `.`, absolute or holding `..`); the glob rules are `*` inside one segment, `?` one
  character other than `/`, `**` as a whole segment any number of segments (zero included). A branch or resource
  name is trimmed and must be non-empty. `claimTargetText` writes the same syntax back. Two path targets overlap by
  the chatroom's rule (literal against literal by equality, literal against pattern by match, pattern against pattern
  when one's text before its first wildcard starts the other's); a branch overlaps only the same branch, a resource
  only the same resource, and kinds never cross. `claimCoversPath(target, path)` is a path target matching a
  repo-relative path, false for a branch or resource.
- **Claims are per project.** `project` is `sessions.project(rowId)` at claim time (the origin repo name by
  default), so the clones of one pool, whose paths are repo-relative, compare the same files; claims in different
  projects never overlap.
- **Holder.** The row and the calling agent (`agentId` null for the main agent). Claiming a target the same holder
  already holds renews it (same id, new reason and expiry). `release(rowId, target)` ends the row's claims on that
  target whatever agent made them; `release(rowId, null)` ends every claim of the row. "Others" in overlaps and
  warnings means another row: a session's subagents never warn each other.
- **Claim ids** are `randomHex()` (the services' `RandomHex`), drawn again while an id is taken.
- **Refusals** (`ClaimResult.refusal`, verbatim): `reason must not be empty.`, `minutes must be a whole number above 0.`
  (minutes given and not a whole number above 0). Minutes left out take `claimMinutes()`.
- **Expiry at read.** Every `Claims` read (`live`, `covering`, the overlaps `claim` returns) and every
  `buildBoardRows` filters `expiresAt > clock.now()` at the call, so an expired claim is gone from every read at once
  (design § Claims). The store prunes expired claims at each save.
- **Store.** `claims.json` in the plugin data folder (`api.data`): a JSON array of `Claim`, written whole through one
  serial queue, as `createManagersStore` writes (`src/plugins/managers/main/managers-store.ts`). A file it cannot read
  loads as no claims, logged `claims.json unreadable; starting with no claims` (claims are advisory and expire within
  the hour). `createMemoryClaimStore` holds the same array in memory; `claims.test.ts` runs its cases over both with one
  `describe.each`.
- **Demo.** `createClaims`'s `store` is read at each call: the memory store while a demo runs
  (`services.agentHarnesses.get(DEMO_HARNESS_ID) !== null`, the check `src/plugins/session-stash/main/start.ts` ~42
  makes), else the file store, so nothing of a demo reaches `claims.json`.
- **Session end.** `sessions.ended` ends the row's claims (`endSession`) and untracks it from the feed.
- **Rows.** One row per live session: every `sessions.rows` row at start and each `sessions.connected` session
  (terminal and Codex sessions included), dropped at `sessions.ended`. `title` is `editableTitle` of the session's
  titles, else `sessions.label`, else `session <rowId>`; `project` is `sessions.project(rowId)`.
- **Row sources.** An owned row's `folder` is `SessionRow.projectDir`, its `harness` and `hostSessionId` its
  `AgentSession.info`; a connected (terminal or Codex) session's come from the `sessions.connected` event's
  `AgentSession.info`, since such a session has a `sessions.rows` row only while marked, activated or kept by a guard
  (`sessions/contract.ts` ~485). `sessions.hostSessionChanged` replaces the row's `hostSessionId`, as the chatroom's
  roster does (`chatroom/main/start.ts` ~417). The git root is `Git.topLevel(folder)`.
- **Closed rows.** `sessions.closed` (the row closed, the session stays) marks the row closed until `sessions.ended`
  drops it; `BoardInputs` carries it per row as `closed: boolean`. No event reports a connection dropping, so `gone`
  is exactly a closed row.
- **State**, first match wins: `gone` for a closed row; `connected` for a session with no chat info; `needs you` when `rowNeedsYou(topActivity(activities), row.marked)` (the side bar's own
  rule, `src/plugins/sessions/contract.ts` ~877); `waiting` when chat's process activity is `waiting`; `working` when
  chat's activity is `working`, a background task runs (`ChatSessionInfo.background > 0`) or its flow `isBusy`;
  `done` when `workflow.stageFinishes(flow)`; `idle` otherwise. No input tells the app that a session waits on a peer
  or its manager (the mailbox knows, and the board must not depend on it), so `waiting` is chat's process `waiting`
  that the side bar does not already show as needing the user.
- **Attention order**: `needs you`, `waiting`, `working`, `idle`, `connected`, `done`, `gone`; ties by project, then
  title, by `compareText` (`src/shared/key-hints.ts`).
- `step` is the session's workflow flow's `stage` id, null with no flow. `manager` is the manager row's title by the
  title rule, from `managers.state` `workers`. `clone` and its holder follow `cloneHolder` in the chatroom's
  `board.ts` (a hold is `user`; a claim by this row or this host session is `this`).
- **Git** per root (the folder's `Git.topLevel`, read once per tracked row): branch, changed paths, and unpushed
  paths when the clone has an upstream; at most one read per root per `GIT_READ_WINDOW_MS`, one read at a time,
  later asks coalesced; at most 200 paths listed per row with the rest counted (`MAX_LISTED_PATHS = 200`).
- **Touches** come from chat's `chat.agentEvent` `fileWritten` events (replayed ones included) and from
  `noteTouched` (19's post hook). Every touch is stored as a path relative to its git root with `/` separators:
  `fileWritten` carries absolute paths, which the feed makes root-relative from the row's root (a path outside it is
  dropped), and `noteTouched` takes root-relative paths already (a `board-feed.test.ts` row: an absolute
  `fileWritten` path and the same file through `noteTouched` make one touch); a touch whose file the last git read of its root no longer reports as changed, and
  that was made at or before that read, is dropped (the chatroom's `staleTouchPaths` rule, deeper roots excluded).
- **When git is read**: on a tracked row's `chat.turnFinished`, a `fileWritten` event, a `chat.session` slot change,
  `noteTouched`, and each `refresh`. `rows()` builds from the last reads and never waits; `refresh(project)` reads
  the project's roots (all roots for null) under the window rule and resolves once each had a read that started at
  or after the call. It never rejects; a failed read is logged `board git read failed for <root>: <error>`.
- **Exports**: `rows(project)` is `feed.rows(project)`.
- `dispose` stops the feed, then awaits `feed.settled()` and the file store's `settled()`.

GIVEN a claim whose time ran out a moment ago WHEN `rows`, `live` or `covering` is read with no refresh in between
THEN the claim is in none of them
GIVEN two sessions in one project WHEN the second claims `src/**` over the first's live claim on `src/a.ts` THEN
`claim` returns the new claim with the first's claim in `overlaps`
GIVEN a session that needs the user, a working one and an idle one WHEN `rows` is read THEN they come in that order

Tests:
- `claim-targets.test.ts`: `parseClaimTarget` table (`'src/**'` → path `src/**`; `' ./src//a.ts/ '` → `src/a.ts`;
  `'/abs'`, `'a/../b'`, `''`, `'branch:'` → null; `'branch:main'` → branch; `'resource:selftest'` → resource) with
  `claimTargetText` round-tripping each non-null row; `claimTargetsOverlap` table (literal/literal, literal/pattern,
  pattern/pattern by stem, `src/*` vs `src/a/b.ts` no overlap, branch vs same branch, branch vs resource of one name
  false); `claimCoversPath` table.
- `claims.test.ts`, `describe.each` over the file store (`createMemoryFiles`) and the memory store:
  `claim_RenewsTheSameHoldersTarget`, `claim_ReturnsOtherRowsOverlapsOnly` (a same-row subagent's claim is no
  overlap), `claim_Refuses` table (the two refusal texts: rows reason `''` and `'  '`, both empty after trimming, and minutes `0`,
  `-1` and `1.5`; a claim with minutes left out takes `claimMinutes()`), `release` table (by target, all of a row, another row's
  claim untouched), `reads_DropExpiredClaimsAtOnce` (fake clock at `expiresAt` and `expiresAt - 1`),
  `endSession_EndsTheRowsClaims`; file store only: `load_UnreadableFile_StartsEmptyAndLogs`.
- `board-rows.test.ts`: `buildBoardRows_State` table over the state rules above (one row per state);
  `buildBoardRows_AttentionOrder` (seven rows in shuffled input, asserted in the pinned order with the tie rule);
  attribution and the 200-path cap (`MAX_LISTED_PATHS`, `MAX_LISTED_PATHS + 1`); `cloneHolder` table.
- `board-feed.test.ts` with fake timers: one read per root per window (asks at 0, 500 and 2,500 ms make two reads);
  `refresh` resolves after a read that started at or after it; stale touches dropped after a read; a failed read
  logs and resolves.
- `start.test.ts` over the plugin part harness (`src/shared/plugin-part-harness.test-support.ts`, as the chatroom's
  `start.test.ts` uses it): a `sessions.ended` ends the row's claims; with the demo harness registered, a claim goes
  to the memory store and `claims.json` is not written.

Done when: `npm run typecheck` and `npm run lint` pass (the layer check's composition rule sees `board` in both
registration lists); `npm test` runs the tests above and `scripts/readme-coverage.test.mts`, which passes once the
README written ahead lists `board` and `board.claimMinutes`. No live check: the board has no view, and its tools and
hooks are 19's.

Commit:    one commit for the group

## Proof

Commit 0774524e3 · proof: diff read; wave 3 typecheck and lint pass after d34d3aa65 (fixes) and 86e2e0d49 (oxfmt) · concerns: touches keyed per root while 19 resolves the root from the hook cwd (wrong root for another clone or worktree; carried to 19); claims cached at refresh; start.test mocks ./claims; some doc comments run past one line
