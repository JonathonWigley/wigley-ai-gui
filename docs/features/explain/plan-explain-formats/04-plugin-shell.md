# 04 — Plugin shell, main part and fence frame

Status: done
Type: Task
Rung: hard · adds `ExplainChannel` and the fence seam (`FenceViews`) that 05 and 06 consume
Wave: 2 · Depends on: 01, 02
Plan: [plan.md](plan.md)

Files:
- modify `src/plugins/explain/manifest.ts` (02 creates it: id, label, description, every other field empty)
- create `src/plugins/explain/contract.ts`
- create `src/plugins/explain/main/start.ts`
- create `src/plugins/explain/main/session-note.ts`
- create `src/plugins/explain/main/tour-git.ts`
- create `src/plugins/explain/page/start.ts`
- create `src/plugins/explain/page/fence-view.ts`
- create `src/plugins/explain/page/plain-views.ts` (interim; 05 and 06 remove it)
- modify `src/plugins/main.ts`
- modify `src/plugins/page.ts`
- modify `src/plugins/forms/manifest.ts`
- modify `src/plugins/chat/manifest.ts`
- test `src/plugins/explain/main/tour-git.test.ts`
- test `src/plugins/explain/main/start.test.ts`
- test `src/plugins/explain/page/start.test.ts`
- test `src/plugins/explain/page/fence-view.test.ts`

Consumes:
- `Git.resolveCommit(root, ref)` — in the tree (`src/contracts/git.ts`)
- `fileAt(root: string, ref: string, path: string): Promise<string | null>` on `interface Git` ← 01 (rejects when `ref` names no commit)
- `countCommits(root: string, from: string, to: string): Promise<number | null>` on `interface Git` ← 01 (the commits reachable from `to` and not from `from`)
- `diffStat(root: string, from: string, to: string): Promise<{ files: number; added: number; removed: number } | null>` on `interface Git` ← 01
- `Git.currentBranch(folder)` — in the tree
- `EXPLAIN_LANGUAGES` and `ExplainLanguage` in `page/model/formats.ts` ← 02
- `ParseResult<T>`, `FieldError` in `page/model/parse-result.ts` ← 02
- `LensModel`/`parseLens`, `CompareModel`/`parseCompare`, `WalkModel`/`parseWalk`, `TourModel`/`parseTour` in `page/model/*.ts` ← 02
- `validLens()` in `page/model/model.test-support.ts` ← 02 (test fixture)
- `export const explainManifest = definePlugin({ id: 'explain', label: 'Explain', … })` in `manifest.ts` ← 02, listed in `src/plugins/manifests.ts` after `markdownBlocksManifest`
- `chatMainKey` and `ChatMainExports.addInstructions` in `src/plugins/chat/contract.ts` — in the tree
- `errorText` in `src/shared/error-text.ts` — in the tree

Produces:
- `export interface TourStatusRequest`, `export type TourStatus`, `export interface DiffSize`, `export interface TourLinesRequest`, `export interface ExplainChannel extends ChannelShape` in `src/plugins/explain/contract.ts`, exactly as plan.md § File Structure gives them (`sampleTour` included)
- `export function tourStatus(git: Git, request: TourStatusRequest): Promise<TourStatus>` in `src/plugins/explain/main/tour-git.ts`
- `export function tourLines(git: Git, request: TourLinesRequest): Promise<string[] | null>` in `src/plugins/explain/main/tour-git.ts`
- `export function sampleTour(git: Git, cloneDir: string | null): Promise<TourStatusRequest | null>` in `src/plugins/explain/main/tour-git.ts`
- `export const SESSION_NOTE: string` in `src/plugins/explain/main/session-note.ts`
- `export const explainMainPart: MainPart<typeof explainManifest>` in `src/plugins/explain/main/start.ts`
- `export const explainPagePart: PagePart<typeof explainManifest>` in `src/plugins/explain/page/start.ts`
- `export type ExplainParsed = { language: 'explain-lens'; model: LensModel } | { language: 'explain-compare'; model: CompareModel } | { language: 'explain-walk'; model: WalkModel } | { language: 'explain-tour'; model: TourModel }` in `src/plugins/explain/page/fence-view.ts`
- `export interface FenceDrawn { redraw(): void; dispose(): void }` in `src/plugins/explain/page/fence-view.ts`
- `export interface FenceViews { card(host: HTMLElement, language: ExplainLanguage): FenceDrawn; error(host: HTMLElement, language: ExplainLanguage, source: string, errors: readonly FieldError[]): FenceDrawn; format(host: HTMLElement, parsed: ExplainParsed): FenceDrawn }` in `src/plugins/explain/page/fence-view.ts`
- `export interface ExplainFence { contributions: readonly FenceContribution[]; redraw(): void; dispose(): void }` and `export function createExplainFence(deps: { views: FenceViews; log: PluginLog }): ExplainFence` in `src/plugins/explain/page/fence-view.ts`
- `export function plainFenceViews(): FenceViews` in `src/plugins/explain/page/plain-views.ts` (interim)

Decisions:
- **Manifest** (modify 02's): `dependsOn.main` becomes `['chat']`; every other field stays as 02 wrote it. 05 adds the `layout` setting; 06 adds the preview commands, their scope, `sessions` and the demo. The header comment follows `src/plugins/visual/manifest.ts`: what the plugin draws, where, and what main does.
- **Channel** (`contract.ts`): the plan.md shapes word for word. `sampleTour` serves 06's preview and demo: the change tour needs a real clone to show code, and only main knows the app's clone (`services.cloneDir`).
- **Branch is the local branch** (`refs/heads/<branch>`), not `origin/<branch>`. A tour describes the agent's own work, which is often unpushed: `origin/<branch>` may not hold `commit` at all, and the local branch is what moves as the agent commits more. A missing local branch reads `no-branch` (coordinator ruling): the code still shows, and the header says staleness is unknown.
- **`tourStatus` steps**, each git call through the injected `Git`:
  1. `resolveCommit(repo, commit)`; null → `{ state: 'unreachable', reason: 'commit <commit> is not in <repo>' }`.
  2. `resolveCommit(repo, base)`; null → reason `'base <base> is not in <repo>'`.
  3. `resolveCommit(repo, 'refs/heads/<branch>')`; null → `diffStat(repo, baseSha, commitSha)` and `{ state: 'no-branch', size }` (a null `diffStat` → reason `'git cannot read <repo>'`).
  4. `diffStat(repo, baseSha, commitSha)` and `countCommits(repo, commitSha, tipSha)`; either null → reason `'git cannot read <repo>'`.
  5. count 0 → `{ state: 'current', size }`; count above 0 → `{ state: 'behind', commitsPast: count, size }`. A branch rebased past the commit counts its commits the same way; no `isAncestor` call is needed, so none is made.
  6. Any rejection in steps 1–4 → reason `'git cannot read <repo>: <errorText(error)>'`. `tourStatus` never rejects.
  The `<…>` in each reason is the request's own text, unshortened.
- **`tourLines`**: lines are 1-based and inclusive, as an editor numbers them and as the skill's `"120-148"` reads. `resolveCommit(repo, commit)` first, since `fileAt` rejects on a ref that names no commit; null → null. Then `fileAt(repo, <resolved sha>, path)`; null → null. Any rejection → null. Split on `\n`; a final empty piece from a trailing newline is not a line. Return the lines from `start` to `end`, cut to the file's last line; `start` past the last line → `[]`. Never rejects.
- **`sampleTour`**: null when `cloneDir` is null. Else `{ repo: cloneDir, branch: currentBranch(cloneDir), base: resolveCommit(cloneDir, 'HEAD~3'), commit: resolveCommit(cloneDir, 'HEAD') }`; null when any of the three is null or any call rejects.
- **Main handlers** (`main/start.ts`), each over `api.services.git`: `tourStatus` and `tourLines` first check `api.services.paths.isAbsolute(request.repo)`; a relative repo answers `{ state: 'unreachable', reason: 'repo <repo> is not an absolute path' }` and `null`, running no git. `sampleTour` passes `api.services.cloneDir`. Pattern: `src/plugins/agents/main/start.ts` (`api.channel.handle('openPreview', …)`).
- **Session note** through `api.dependency(chatMainKey).addInstructions(SESSION_NOTE)`, as `src/plugins/visual/main/start.ts` does. Pinned text, verbatim:
  `This app draws four fenced JSON blocks as explanations: an ```explain-lens block (a decision lens: the situation, then one tab per option), ```explain-compare (two or more proposals side by side, stage by stage), ```explain-walk (a mechanism stepped message by message) and ```explain-tour (a diff in reading order, its code read from git). Before you write one, load the `auri:explain` skill and follow it.`
- **Registration lists**: `explainMainPart` goes in `src/plugins/main.ts` right after `visualMainPart`; `explainPagePart` goes in `src/plugins/page.ts` right after `markdownBlocksPagePart`, and the list's comment names `explain` with `markdown-blocks` (its fences are registered before any markdown owner draws).
- **Forms and chat** add `'explain'` after `'markdown-blocks'` in `dependsOn.page`, so the fences are on wherever forms or chat draw. Each manifest's comment that names `markdown-blocks` names `explain` too.
- **Fence frame** (`createExplainFence`): one contribution per entry of `EXPLAIN_LANGUAGES`, in that order, each `live: false` (it formats data and runs none). `mount(source, closed)` makes `div.explain-host` and:
  - open block (`closed` false) → `views.card(host, language)`;
  - closed → parse with the language's parser; `ok: false` → `views.error(host, language, source, errors)` and log `<language> has <n> errors, first at <errors[0].path>`; `ok: true` → `views.format(host, parsed)` and log `drew <language>`.
  The view's `dispose` disposes its `FenceDrawn` once; a second call does nothing. `redraw()` calls `redraw()` on every live view's `FenceDrawn`; `dispose()` disposes every live view. Each step through `callEach`. Pattern: `src/plugins/visual/page/html-fence.ts` (`mountView`, `redraw`, `dispose`).
- **Interim views** (`plain-views.ts`): the layout lands in 05, so 04 draws with plain DOM until then. `card` appends `p.explain-plain` reading `drawing explanation…`; `error` appends one `p.explain-plain` per error reading `<path>: <message>` and then a `pre` holding the source; `format` appends a `pre` holding the model as `JSON.stringify(model, null, 2)`. Each `redraw` does nothing; each `dispose` removes what it appended. 05 replaces `card` and `error`; 06 replaces `format` and deletes the file.
- **Page start**: `services.markdown.addFence(contribution)` for each contribution; the plugin API files each registration, so a stop removes the fences. `dispose` calls the fence's `dispose`. Pattern: `src/plugins/markdown-blocks/page/start.ts`.
- **Docs**: README, CHANGELOG and AGENTS.md already carry the plugin's lines (written ahead); this task edits none of them. 07 drops their "planned" marks.

GIVEN a repo whose `main` holds the commit as its tip WHEN `tourStatus` runs THEN it returns `current` with the diff's size.
GIVEN `main` two commits past the commit WHEN `tourStatus` runs THEN it returns `behind` with `commitsPast: 2`.
GIVEN a closed `explain-lens` block whose body fails the parser WHEN the markdown mount hydrates it THEN the host holds the error view, with each error above the source.

Tests:
- `tour-git.test.ts`, one table test per function over a fake `Git` that holds only the members `tour-git.ts` reads, cast to `Git`:
  - `tourStatus_GitAnswers_ReturnsTheState` — rows: tip equals commit → `current` with size `{ files: 3, added: 10, removed: 2 }`; count 2 → `behind`, `commitsPast: 2`; commit unresolved → `unreachable`, `commit 3f2a91c is not in /r`; base unresolved → `base a1b2c3d is not in /r`; branch unresolved → `no-branch` with the size; `resolveCommit` rejects with `Error('not a git repository')` → `git cannot read /r: not a git repository`; branch unresolved and `diffStat` null (step 3) → `git cannot read /r`; branch resolved and `diffStat` null (step 4) → `git cannot read /r`; `countCommits` null → `git cannot read /r`; `diffStat` rejects with `Error('bad object')` → `git cannot read /r: bad object`; `countCommits` rejects the same way → the same reason. The current and behind rows also assert the fake saw `refs/heads/main` and the resolved shas passed to `diffStat` and `countCommits`.
  - `tourLines_FileText_CutsToTheRange` — text `a\nb\nc\nd\n`: rows 2–3 → `['b', 'c']`; 3–9 → `['c', 'd']`; 1–1 → `['a']`; 7–9 → `[]`; commit unresolved → null and no `fileAt` call; `fileAt` null → null; `fileAt` rejects → null.
  - `sampleTour_Clone_StampsHeadOnItsBranch` — rows: cloneDir null → null; all resolve → the request with `HEAD`'s sha, `HEAD~3`'s sha and the branch; `currentBranch` null → null; `HEAD~3` unresolved → null; `HEAD` unresolved → null; `resolveCommit` rejects → null.
- `main/start.test.ts` — the part on `startMainPart` over a fake chat that files `addInstructions` through `consumer.track`, as `src/plugins/visual/main/start.test.ts` does: `stop_LeavesNoLiveRegistration` (notes equal `[SESSION_NOTE]`, then empty after stop) and `tourStatus_RelativeRepo_AnswersUnreachableWithNoGit` (`harness.invoke('tourStatus', { repo: 'r', … })` → reason `repo r is not an absolute path`; the fake git saw no call) and `tourLines_RelativeRepo_AnswersNullWithNoGit` (`harness.invoke('tourLines', { repo: 'r', … })` → null; the fake git saw no call).
- `page/start.test.ts` — `start_AddsTheFourFences_StopRemovesThem`: `harness.fences.map((fence) => [fence.language, fence.live])` equals the four languages in order, each `false`; after `stop`, `harness.fences` is empty. Pattern: `src/plugins/markdown-blocks/page/start.test.ts`.
- `page/fence-view.test.ts` over a recording fake `FenceViews` and a capturing log:
  - `mount_ClosedAndParse_PicksTheView` — rows: open lens → `card` called with `explain-lens`; closed lens with a valid body (`JSON.stringify(validLens())`, 02's builder in `page/model/model.test-support.ts`) → `format` with `language: 'explain-lens'`, log `drew explain-lens`; closed lens body `{}` → `error`, with the parser's errors, log line starting `explain-lens has `; closed tour body `not json` → `error`.
  - `redraw_LiveViews_RedrawsEachOnce` — two mounted views, one disposed; `redraw` reaches only the live one.
  - `dispose_Twice_DisposesTheDrawnOnce`.

Done when: `npm run typecheck`, `npm run lint` (the layer check, styles, boundary and changelog) and the four test files above pass. Live checks are in 08.
Commit: one commit for the group, with a CHANGELOG line only if `npm run lint:changelog` asks for one beyond the written-ahead entry.

## Proof

Commit 0faa055b, 654476cf · proof: diff read: contract.ts, tour-git.ts, fence-view.ts, plain-views.ts, both start parts and the manifest wiring present; wave 2 typecheck passes after a test-type fix sent back to the same worker; lint clean (pre-existing oxfmt failures only) · concerns: main/start.test.ts fakes git with a Proxy; parseExplain relies on an exhaustive switch with no default; nothing calls fence.redraw() until 05 wires the layout setting
