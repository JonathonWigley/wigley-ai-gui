# 06 — Format views, tour wiring, demo and preview

Status: done
Type: Task
Rung: deep · crosses main and page through async channel reads whose answers can land after a view's dispose, and a pushed scope's lifecycle
Wave: 4 · Depends on: 02, 04, 05
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/explain/page/views/lens-view.ts`
- create `src/plugins/explain/page/views/compare-view.ts`
- create `src/plugins/explain/page/views/walk-view.ts`
- create `src/plugins/explain/page/views/tour-view.ts`
- create `src/plugins/explain/page/views/format-views.ts`
- create `src/plugins/explain/page/preview.ts`
- create `src/plugins/explain/page/demo-steps.ts`
- create `src/plugins/explain/main/demo-steps.ts`
- create `src/plugins/explain/main/selftest-script.ts`
- create `src/plugins/explain/sample-explanations.ts`
- delete `src/plugins/explain/page/plain-views.ts`
- modify `src/plugins/explain/manifest.ts`
- modify `src/plugins/explain/page/start.ts`
- modify `src/plugins/explain/main/start.ts`
- modify `src/plugins/keymap.ts`
- modify `AGENTS.md` (Debug and testing keys; the self-test script list)
- modify `docs/keymap.md` (the `zl` row)
- modify `docs/features/layouts/design.md` (§ Previews)
- test `src/plugins/explain/page/views/lens-view.test.ts`
- test `src/plugins/explain/page/views/walk-view.test.ts`
- test `src/plugins/explain/page/views/tour-view.test.ts`
- test `src/plugins/explain/page/preview.test.ts`
- test `src/plugins/explain/sample-explanations.test.ts`
- test `src/plugins/explain/page/start.test.ts`
- test `src/plugins/explain/main/start.test.ts`

Consumes:
- `ExplainParts`, `Drawn`, `lensInput`, `lensFirstTab`, `compareInput`, `walkInput`, `WalkActions`, `TourData`, `tourInput` in `page/layout/` ← 05 (lens images reach `localMediaOf` through 05's `imageInput`)
- `FenceViews`, `FenceDrawn`, `ExplainParsed` in `page/fence-view.ts` ← 04
- `ExplainChannel`, `TourStatus`, `TourStatusRequest`, `TourLinesRequest` in `contract.ts` ← 04
- `sampleTour(git, cloneDir)` in `main/tour-git.ts` ← 04
- `LensModel`, `CompareModel`, `WalkModel`, `TourModel`, `parseLens`, `parseCompare`, `parseWalk`, `parseTour` ← 02
- `sessionsPageKey`, `SessionsPageExports['activate']`, `sessionsMainKey` in `src/plugins/sessions/contract.ts`; `chatMainKey`, `ChatMainExports['launch' | 'closeSessionsIn']` in `src/plugins/chat/contract.ts` — in the tree
- `errorText` in `src/shared/error-text.ts`, `callEach` in `src/shared/call-each.ts`, `blurFocusedElement` and `element` in `src/shared/page/dom.ts` — in the tree

Produces:
- `export function createLensView(host: HTMLElement, model: LensModel, parts: Pick<ExplainParts, 'lens'>, log: PluginLog): FenceDrawn` in `src/plugins/explain/page/views/lens-view.ts`
- `export function createCompareView(host: HTMLElement, model: CompareModel, parts: Pick<ExplainParts, 'compare'>): FenceDrawn` in `src/plugins/explain/page/views/compare-view.ts`
- `export function createWalkView(host: HTMLElement, model: WalkModel, parts: Pick<ExplainParts, 'walk'>, log: PluginLog): FenceDrawn` in `src/plugins/explain/page/views/walk-view.ts`
- `export interface TourReads { status(request: TourStatusRequest): Promise<TourStatus>; lines(request: TourLinesRequest): Promise<string[] | null> }`, `export function createTourReads(reads: TourReads): TourReads` (the cached wrapper) and `export function createTourView(host: HTMLElement, model: TourModel, parts: Pick<ExplainParts, 'tour'>, reads: TourReads): FenceDrawn` in `src/plugins/explain/page/views/tour-view.ts`
- `export function createFormatViews(deps: { parts: ExplainParts; reads: TourReads; log: PluginLog }): FenceViews['format']` in `src/plugins/explain/page/views/format-views.ts`
- `export interface ExplainPreview { toggle(): void; close(): void; redraw(): void }` and `export function createExplainPreview(deps: ExplainPreviewDeps): ExplainPreview` in `src/plugins/explain/page/preview.ts`
- `export function explainSampleMarkdown(tour: TourStatusRequest | null, imagePath: string | null): string` in `src/plugins/explain/sample-explanations.ts`
- `export function registerDemoSteps(services: PageServices, deps: { activate: SessionsPageExports['activate'] }): Disposable` in `src/plugins/explain/page/demo-steps.ts`
- `export function registerDemoSteps(services: MainServices): Disposable` in `src/plugins/explain/main/demo-steps.ts`
- `export function explainSelfTestScript(deps: ExplainSelfTestDeps): SelfTestScript` in `src/plugins/explain/main/selftest-script.ts`
- the `explain.preview` and `explain.closePreview` commands and the `explain.preview` scope in `src/plugins/explain/manifest.ts`; the `<Leader>zle` and `<Esc>` binds in `src/plugins/keymap.ts`

Decisions:
- **One view per format, its state in the view** (`AGENTS.md` § Intent: a view's private draw state stays in the view). Each `create…View` draws its part into `host` at once and returns a `FenceDrawn`: `redraw()` draws the part again with the state it holds now (05's layouts set calls it), `dispose()` sets `isDisposed` first and disposes the drawn part. A state change draws the new part into `host`, then disposes the old one, as `src/plugins/visual/page/html-fence.ts` `redraw` does.
- **Lens**: the state is `selected`, starting at `lensFirstTab(model)`. `select(index)` on the selected tab does nothing; any other index sets it, redraws and logs `lens tab <index>`.
- **Compare**: no state.
- **Walk**: the state is `{ scenario: 0, step: 0 }`. `goTo(step)` clamps to `0 … steps − 1` of the shown scenario and does nothing when the clamped step is the current one; else it sets it, redraws and logs `walk step <step>`. `selectScenario(index)` on the shown scenario does nothing; else it sets the scenario, puts `step` back to 0, redraws and logs `walk scenario <index>`.
- **Tour**: the state is a `TourData`, first `{ status: 'loading', lines: <'loading' per stop> }`. On create it calls `reads.status({ repo, branch, base, commit })`. On the answer: `unreachable` → every line null, redraw; else redraw with the status, then `reads.lines({ repo, commit, path, start, end })` for every stop at once (a `removed` stop passes `base` as `commit`: its code exists only there), and one redraw once all have settled. A rejected `status` reads as `{ state: 'unreachable', reason: 'the app could not ask git: <errorText(error)>' }`; a rejected `lines` reads as null for that stop. Every continuation checks `isDisposed` first and draws nothing after the dispose (`AGENTS.md` § A registration).
- **Format dispatch** (`createFormatViews`): a `switch` on `parsed.language` to the four creators. `reads` is the page's channel: `status: (request) => api.channel.invoke('tourStatus', request)`, `lines: (request) => api.channel.invoke('tourLines', request)`.
- **Git cost bound.** A markdown owner mounts a fence again on many redraws (an entry redraw, a rebuild, a tab switch), so a tour's reads must not grow with redraws. `createTourReads(invoke)` in `tour-view.ts` wraps the channel with a page-lifetime cache of `lines` answers keyed `<repo>|<commit>|<path>|<start>|<end>`: a commit's file text never changes, so a remount reads no git for lines already read. It caches only a non-null answer; a null or a rejection is asked again next mount. `status` is not cached: the branch moves, and one mount costs at most four git calls. `createFormatViews` takes `reads` from `createTourReads`, made once in `page/start.ts`.
- **Commands** (`page/start.ts`): `start` returns `commands: { preview: () => preview.toggle(), closePreview: () => preview.close() }`, the two commands the manifest declares.
- **Page wiring** (`page/start.ts`): the fence's views become `{ ...layoutViews(parts), format: createFormatViews(…) }`; `plain-views.ts` is deleted. The page registers the demo step, builds the preview, and its `setLayouts` also calls `preview.redraw()`. `dispose` closes the preview and disposes the fence through `callEach`.
- **Preview** (`page/preview.ts`), patterned on `src/plugins/visual/page/visual-overlay.ts`: `ExplainPreviewDeps { overlay: PluginAreas['overlay']; pushScope(): PushedScope; parts: Pick<ExplainParts, 'preview'>; sample(): Promise<string>; log: PluginLog }`. A `div.ui-scrim.explain-preview` (hidden, `role` `dialog`, `aria-modal` `true`) is contributed to the overlay once. `toggle()` while closed: bump an open counter and keep its value as this open's token, blur the focused element, push the scope (`api.keys.pushScope('preview')`), show the backdrop, await `sample()`, and, when the counter still equals the token, draw `parts.preview(backdrop, { markdown })` and log `preview opened`. `close()` also bumps the counter, so a sample that settles after a close, or after a close and a new open, draws nothing. `toggle()` while open runs `close()`. `close()`: dispose the drawn part, hide, pop the scope, log `preview closed`; it does nothing while closed. The pushed scope's `onBaseChanged` closes it. `redraw()` draws the open preview's part again. `sample` is `explainSampleMarkdown(await api.channel.invoke('sampleTour'), null)`, with a rejection read as `null`.
- **Preview key**: `<Leader>zle`, scope `any`, `explain.preview`, `where: 'page'`, after `chatroom.preview`'s `<Leader>zlr` entry, as the `Space z l` previews are bound (`<Leader>zlr` → `chatroom.preview` is the instance). `<Esc>` in scope `explain.preview` runs `explain.closePreview`. Both are exempt from the placement check (a leader sequence and one of vim's own keys), so no anchor is needed.
- **Manifest**: `commands.preview` `{ label: 'open the explain layout preview', group: 'explain', runsIn: 'page' }`, `commands.closePreview` `{ label: 'close the explain preview', group: 'explain', runsIn: 'page' }`; `scopes: { preview: 'In the explain preview' }`; `dependsOn: { main: ['chat', 'sessions'], page: ['sessions'] }` — main needs `sessions.activate` for the self-test, the page needs it for the demo step. The header comment names the preview, the demo step and the self-test.
- **Sample** (`sample-explanations.ts`, a plugin-root file both parts import, as `src/plugins/audio-picker/ids.ts` is): one intro line, then four fenced blocks, one per format, in the order lens, compare, walk, tour. Role names only (`agent`, `Platform team`), never a person's name (`check-boundary`). The lens holds owners, a constraint and a default, Today, three options — one `option` (recommended), one `take-theirs`, one `lift-default` with `changes` that include one `reset: true` — one `guessed` and one `unchecked` tag, and sources. The `lift-default` option shows `{ "image": imagePath }` when `imagePath` is set, else a diagram. The compare holds two proposals, three stages (`agree`, `clash`, `only-one`) and one proposal diagram. The walk holds three parts, two scenarios and one hold. The tour uses `tour` (`repo`, `branch`, `base`, `commit`) when set, else `/nonexistent/explain-preview`, `main`, `0000000`, `1111111`, which draws the unreachable header; its stops are `package.json` 1–12 (`changed`), `src/plugins/explain/contract.ts` 1–20 (`new`) and `src/plugins/explain/manifest.ts` 1–15 (`changed`).
- **Demo step**, one beat (`docs/features/demo/design.md` § Steps: several states on one screen): page half id `explain.explanations`, section `sessions`, order `115` (after visual's 110), title `Explanations`, caption `An agent's decision lens, proposal compare, mechanism walkthrough and change tour, drawn from the data it writes.`, files `src/plugins/explain/page/fence-view.ts`, `src/plugins/explain/page/views/lens-view.ts`, `src/plugins/explain/layouts/default/layout.js`, `src/plugins/explain/sample-explanations.ts`; its beat `explanations` activates `sessions.explanations`. Main half (same id) writes a small SVG of a phone screen to `<scratchDir>/explain-demo/look.svg` (as `src/plugins/visual/main/demo-steps.ts` writes its render), reads `sampleTour(services.git, services.cloneDir)`, and launches one session with `explainSampleMarkdown(stamp, <that svg path>)`, so the tour shows real code from the app's own clone. Pattern: `src/plugins/visual/page/demo-steps.ts` and `src/plugins/visual/main/demo-steps.ts`.
- **Self-test: warranted.** The plugin adds keys (`Space z l e`, `Esc` in the preview) and a click path (a lens tab), and the hydrate through the real markdown mount is only proved in the running page. `main/selftest-script.ts`, handed with `services.selfTest?.run(…)` as `src/plugins/agent-skills/main/start.ts` hands its script, patterned on `src/plugins/agent-skills/main/selftest-script.ts`: project folder `explain-selftest` under the self-test's home; `open()` closes the earlier run's sessions there and launches one chat session whose first message is `explainSampleMarkdown(null, null)`, then activates it; `shownLine` `[chat] Chat tab shown in explain-selftest`; `alsoShown` `/\[explain\] drew explain-lens/`, `/\[explain\] drew explain-compare/`, `/\[explain\] drew explain-walk/`, `/\[explain\] drew explain-tour/`. `scrollsItself`: `.explain-code`, `.explain-preview-sheet`, `.explain-lens-tabs`. Groups:
  - `blocks in chat` — why: `A user message holding the four blocks draws each through the explain layout, and a click on a lens tab shows that tab.` Step: `width: 1200`, `click: '.explain-lens-tabs .ui-tab'` (the first tab, Today, while the lens opened on the recommended option), expect `[explain] lens tab 0`, `checksFit: true`, `screenshot: 'chat-blocks'`.
  - `preview` — why: `Space z l e opens the preview of every format over the window, and Esc closes it.` Steps: keys `[' ', 'z', 'l', 'e']`, expect `[explain] preview opened`, `screenshot: 'preview'`; keys `['Escape']`, expect `[explain] preview closed`.
- **Docs**: `AGENTS.md` § Architecture, Debug and testing keys: add `explain's (one sample of each format) on Space z l e` to the previews list; § Running and testing: add `src/plugins/explain/main/selftest-script.ts` for the explain blocks and their preview to the script list. `docs/keymap.md` `zl` row: add `zle explain preview`. `docs/features/layouts/design.md` § Previews: a row `Space z l e` | `explain: one sample of each format — a lens with every option kind, a compare, a two-scenario walkthrough and a change tour of the app's own clone (unreachable when the app has no clone) — over the window; Esc closes it`.

GIVEN a walk at its last step WHEN `Next` runs `goTo(step + 1)` THEN the step stays and nothing redraws.
GIVEN a tour view disposed while `tourStatus` is pending WHEN the answer lands THEN nothing draws and no `tourLines` call is made.
GIVEN the preview open WHEN the base scope changes under it THEN it closes and logs `preview closed`.

Tests (each view over a recording fake part that keeps every input it was drawn with):
- `lens-view.test.ts` — `select_Index_RedrawsOnlyOnAChange`: first input's `selected` is the recommended tab; `select(0)` → a second draw with `selected: 0` and the log `lens tab 0`; `select(0)` again → no third draw; `redraw()` → a third draw with `selected: 0`.
- `walk-view.test.ts` — `goTo_Bounds_ClampsAndSkipsNoChange`, a table over a three-step scenario: `goTo(1)` → step 1; `goTo(5)` → step 2; `goTo(-1)` from 0 → no draw. `selectScenario_Other_ResetsTheStep`: at step 2, `selectScenario(1)` → scenario 1, step 0; `selectScenario(1)` again → no draw; after `goTo(2)`, `redraw()` → a draw at scenario 1, step 2.
- `tour-view.test.ts` over a fake `TourReads` holding deferred promises:
  - `status_Answers_DrawsTheirState` — rows: `current` → a draw with the status, then one per-stop `lines` call each, then one draw with every stop's lines; `unreachable` → every stop's line null and no `lines` call; `status` rejects with `Error('no channel')` → reason `the app could not ask git: no channel`; one `lines` rejection → that stop null, the others kept; a `removed` stop → its `lines` call carries `base` as `commit`; `no-branch` → a draw with the status, then the per-stop `lines` calls, as `current`.
  - `redraw_AfterLines_KeepsTheData` — after every read settles, `redraw()` draws with the same status and lines and makes no read.
  - `createTourReads_SameStop_ReadsGitOnce` — rows: the same `lines` request twice → one inner call, both answers equal; a null answer → asked again; a rejection → asked again; `status` twice → two inner calls.
  - `dispose_WhilePending_DrawsNothingMore` — dispose before `status` settles; settle it; no new draw and no `lines` call.
- `preview.test.ts` over a fake overlay, a fake pushed scope and a recording `preview` part: `toggle_OpenThenClose_PushesAndPopsTheScope` (logs `preview opened`, then `preview closed`, the scope popped once); `baseChanged_WhileOpen_Closes`; `close_WhileSampleLoads_DrawsNothing` (close before `sample()` settles: no part drawn); `toggle_ReopenedWhileSampleLoads_DrawsOnce` (open with sample A pending, close, open with sample B pending; settle A, then B: one part drawn, from B).
- `sample-explanations.test.ts` — `sample_EveryBlock_Parses`: for `(null, null)` and for a stamp with an image path, each fenced block's body parses `ok: true` with its format's parser, and the four languages come in order.
- `page/start.test.ts` — add `start_RegistersTheDemoStep`: `services.demoSteps.list()` holds `explain.explanations`; after `stop` it holds none.
- `main/start.test.ts` — the chat fake gains `launch` and `closeSessionsIn`, and a sessions fake joins (`fakeDependency(sessionsMainKey, …)`); `stop_LeavesNoLiveRegistration` must still pass.

Done when: `npm run typecheck`, `npm run lint` and the test files above pass. `npm run selftest -- --plugin explain` and `--plugin demo` run in 08.
Commit: one commit for the group.

## Proof

Commit 6e7ce975 · proof: diff read: every Produces export present, keymap binds <Leader>zle and <Esc> in explain.preview, docs rows added; typecheck passes; lint clean after the sample test moved under page/ (check-layers), pre-existing oxfmt failures only · concerns: self-test's lens-tab click assumes layout.js wires .ui-tab clicks to select (08 shows it); readTour has no catch beyond the per-read ones; page start test fakes sessionsPageKey in every test
