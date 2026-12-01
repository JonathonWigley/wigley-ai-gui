# Explanation formats — plan

Feature: explain · Implements: none · Ticket: none
Target: main (wigley-ai-gui) · Written: 2026-12-01

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

Add a built-in `explain` plugin to the app. The plugin draws four fenced JSON blocks that agents write: `explain-lens`
(decision lens), `explain-compare` (proposal compare), `explain-walk` (mechanism walkthrough) and `explain-tour`
(change tour). Each block draws in chat replies, form contexts, the primer and the docs browser, through the
plugin's layout. The change tour reads its code and its staleness from git.

## Architecture

Systems touched:

- **Git service** (`src/contracts/git.ts`, `src/main/git/process-git.ts`): two new reads and one widened read.
- **New plugin `explain`** (`src/plugins/explain/`): manifest, contract, main part, page part, layouts.
- **Plugin lists**: `src/plugins/manifests.ts`, `src/plugins/main.ts`, `src/plugins/page.ts`, `src/plugins/keymap.ts`.
- **Forms and chat manifests**: they add `explain` to `dependsOn.page`, so the fences are always on where they draw.

Flow (after-state): `docs/features/explain/design.md` § Shape. The page parses each block into a model, lays out its
geometry as pure functions, and draws it through the `explain` layout. Only the tour talks to main, over
`ExplainChannel`.

## Preconditions

Each was checked at plan time with the command after it. `wigley:make` runs them again before the first group.

- The app worktree is on branch `explain-formats`, based on `origin/main` at `7d40d84d`:
  `git -C /Users/jonathonwigley/Documents/.worktrees/wigley-ai-gui-explain-formats merge-base HEAD origin/main`.
- No `explain` plugin exists yet: `test ! -e src/plugins/explain` from the worktree root.
- No fence language starting `explain-` is registered: `grep -rn "language: 'explain" src` prints nothing.
- `Git` has `fileAtHead` and no `fileAt`, `countCommits` or `diffStat`:
  `grep -n "fileAtHead\|fileAt(\|countCommits\|diffStat" src/contracts/git.ts`.
- `markdown-blocks` is in forms' and chat's `dependsOn.page`:
  `grep -n "markdown-blocks" src/plugins/forms/manifest.ts src/plugins/chat/manifest.ts`.

## Docs written ahead

These docs are committed on this branch in `fa3618a8`, `7e9b5c36` and `94ad2b7e`. Each is marked "planned in `explain-formats`,
not built yet" where it describes code that does not exist yet.

- `agent-plugin/skills/explain/SKILL.md` — `auri:explain`: the JSON of each format. **The code follows it.**
- `docs/features/explain/design.md` — the design.
- `agent-plugin/skills/forms/SKILL.md` § Questions and `agent-plugin/skills/visuals/SKILL.md` (opening) — pointers.
- `README.md` (plugin table and skill table), `CHANGELOG.md` (`## Unreleased`), `AGENTS.md` (plugin list,
  `explain/` entry).
- In the `ai` repo, commit `a5aa5e7a6` on branch `explain-formats`: `wigley-ai-marketplace/plugins/wigley/skills/explain/SKILL.md`
  (`wigley:explain`: when each format fits, and the text form) and `wigley-agents/AGENTS.md` § Communication.

## Mandatory Reads

- `AGENTS.md` (repo root), whole: § Intent, § Architecture (A plugin, A registration, A layout, An ambient service,
  the layer check), § README, changelog and boundary, § Running and testing.
- `DESIGN.md`, before any CSS or layout work.
- `docs/features/layouts/design.md`, before the layout task.
- `docs/features/visuals/design.md` § Decisions (the fence registry and the mount).
- `agent-plugin/skills/explain/SKILL.md`, whole: it is the spec of every format.
- `docs/features/explain/design.md`, whole.

## Design Overview

```
fence body (JSON text)
  └─ parse<Format>(source) ─────────── page/model/        pure: ParseResult<Model>
       ├─ errors → error view (source as code, errors above)
       └─ model
            └─ geometry ────────────── page/geometry/     pure: grid of boxes and arrows; walk lanes
                 └─ fence view ─────── page/views/        holds tab / step / scenario state; asks main for tour data
                      └─ layout part ─ layouts/default/   draws through the explain kit
main: explain part ── ExplainChannel ── services.git (resolveCommit, isAncestor, countCommits, diffStat, fileAt)
```

Decisions (from the interview, forms 3 to 5, and the design review):

- App renderers: the agent writes data, the app draws. One fence per format, `live: false`.
- A body that fails to parse or check draws as its source in a code block with each error above it, naming the field.
- An open (streaming) block draws a "drawing explanation…" card; the format draws once the block closes.
- Unknown fields are errors.
- Every view draws through the `explain` layout (`AGENTS.md` § Intent, everything draws through a layout).
- Diagrams are boxes on a row/column grid with arrows, laid out by the app. An option may carry an image path in
  place of a diagram. No agent markup runs in the page.
- The lens carries: owner line, constraints apart from defaults, Today tab, `take-theirs` and `lift-default` option
  kinds, the approval `changes` list with resets flagged, image options, and the amber tags.
- In a form, lens tab N is choice N. The lens draws no answer control.
- The tour reads each stop's lines from git at `commit` (a `removed` stop at `base`, where its code still exists),
  counts the diff's size from `base` to `commit`, and warns how many commits the local `branch` is past `commit`. A
  missing local branch still shows the code, with staleness unknown.
- Main hands chat a session note through `addInstructions` that names the four fences and the `auri:explain` skill.
- Widening, not copying: `Git.fileAtHead(root, path)` becomes `Git.fileAt(root, ref, path)`, and every caller passes
  `'HEAD'`.

Out of scope: the html visual and its sandbox; a forms item kind for explanations; explanations that run app
commands on click.

## File Structure

New, in `src/plugins/explain/` (paths below are relative to it):

- `manifest.ts` — `definePlugin`, end state: id `explain`, label `Explain`, `dependsOn.main: ['chat', 'sessions']`,
  `dependsOn.page: ['sessions']` (04 sets `['chat']`, 06 adds `sessions`), the `layout` setting (05), the `explain.preview`
  command (page) and its scope. Task 02 creates it with id, label, a one-line description and every other required field empty, plus its line in
  `src/plugins/manifests.ts`, because `scripts/check-layers.mts` fails for a plugin folder with no manifest. Task 04
  adds the rest.
- `contract.ts` — `ExplainChannel` and the records that cross it:
  ```ts
  export interface TourStatusRequest { repo: string; branch: string; base: string; commit: string }
  export type TourStatus =
    | { state: 'current'; size: DiffSize }
    | { state: 'behind'; commitsPast: number; size: DiffSize }
    | { state: 'no-branch'; size: DiffSize }
    | { state: 'unreachable'; reason: string };
  export interface DiffSize { files: number; added: number; removed: number }
  export interface TourLinesRequest { repo: string; commit: string; path: string; start: number; end: number }
  export interface ExplainChannel extends ChannelShape {
    invoke: {
      tourStatus(request: TourStatusRequest): Promise<TourStatus>;
      tourLines(request: TourLinesRequest): Promise<string[] | null>;
      sampleTour(): Promise<TourStatusRequest | null>;
    };
    messages: Record<string, never>;
  }
  ```
  `no-branch`: `commit` and `base` resolve but the local branch does not, so the code shows and staleness is unknown.
  `sampleTour` gives the preview and demo a real tour over the app's own clone (`services.cloneDir`).
- `sample-explanations.ts` — one sample of each format, imported by both parts.
- `main/start.ts` — main part: registers the layouts, adds the session note, handles the channel.
- `main/session-note.ts`, `main/demo-steps.ts`, `main/selftest-script.ts` — the note text, main's demo step, the
  plugin's self-test script.
- `main/tour-git.ts` — `tourStatus(git: Git, request): Promise<TourStatus>` and
  `tourLines(git: Git, request): Promise<string[] | null>`, pure over the injected `Git`.
- `page/model/parse-result.ts` — `export type ParseResult<T> = { ok: true; model: T } | { ok: false; errors: FieldError[] }`;
  `export interface FieldError { path: string; message: string }` (`path` like `options[1].diagram.boxes[0].row`).
- `page/model/shared.ts` — `ExplainText`, `TextTag`, `Diagram`, `DiagramBox`, `DiagramArrow`, `BoxKind`,
  `ArrowKind`, `Visual`, `Source`, and the readers each format shares.
- `page/model/lens.ts`, `compare.ts`, `walk.ts`, `tour.ts` — `LensModel`/`parseLens`, `CompareModel`/`parseCompare`,
  `WalkModel`/`parseWalk`, `TourModel`/`parseTour`; each `parseX(source: string): ParseResult<XModel>`.
- `page/model/formats.ts` — `EXPLAIN_LANGUAGES = ['explain-lens', 'explain-compare', 'explain-walk', 'explain-tour'] as const`
  and `ExplainLanguage = (typeof EXPLAIN_LANGUAGES)[number]`.
- `page/model/model.test-support.ts` — valid builders per format; one `*.test.ts` per model file.
- `page/model/skill-examples.test.ts` — parses every fenced JSON example in `agent-plugin/skills/explain/SKILL.md`.
- `page/geometry/grid.ts` — `layoutDiagram(diagram: Diagram): DiagramGeometry`.
- `page/geometry/lanes.ts` — `layoutWalk(parts: WalkPart[], steps: WalkStep[]): WalkGeometry`.
- `page/start.ts` — page part: registers the four fences, the demo step and the preview command.
- `page/fence-view.ts` — the shared fence frame: drawing card, error view, the view per format.
- `page/views/` — one view per format, holding its own view state.
- `page/demo-steps.ts` — the demo step.
- `page/layout/` — the layout reader, parts, kit and view inputs (task 05). `page/preview.ts` — the `Space z l e`
  preview overlay. `page/plain-views.ts` — 04's views without a layout, deleted by 06.
- `layouts/layout.d.ts`, `layouts/default/layout.js`, `layouts/default/layout.css` — the layout contract and the
  default layout.

Modified:

- `src/contracts/git.ts`, `src/main/git/process-git.ts` (+ test), every `fileAtHead` caller, every `Git` fake.
- `src/plugins/manifests.ts`, `src/plugins/main.ts`, `src/plugins/page.ts` (start `explain` next to `markdown-blocks`).
- `src/plugins/keymap.ts` — `<Leader>zle` runs `explain.preview`.
- `scripts/check-layers.mts` — a `PLUGIN_EXTRAS` entry for `explain` that lets
  `page/model/skill-examples.test.ts` import `node:` packages, to read the skill file (task 02).
- `src/plugins/forms/manifest.ts`, `src/plugins/chat/manifest.ts` — `explain` in `dependsOn.page`.

Boundary rules: page code imports only `src/contracts`, `src/shared` (and `src/shared/page`), its own folder and the
contracts its manifest names. Main reaches git only through `services.git`. CSS uses tokens only (`check-styles`).
No user names, `wigley:` skills or home paths in `src/` (`check-boundary`).

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 02 → 03 → 05 → 06 → 07

### Wave 1
- [x] [Git reads for the tour](01-git-reads.md)
- [x] [Format models and parsers](02-format-models.md)

### Wave 2
- [x] [Diagram and lane geometry](03-geometry.md) — after 02
- [x] [Plugin shell, main part and fence frame](04-plugin-shell.md) — after 01, 02

### Wave 3
- [x] [Layout contract and default layout](05-layout.md) — after 03, 04

### Wave 4
- [x] [Format views, tour wiring, demo and preview](06-format-views.md) — after 05

### Wave 5
- [x] [Doc re-read](07-doc-re-read.md) — after 06
- [ ] [Final verification](08-final-verification.md)

## Run log

Review base: ea4c7d8d

### Groups
- 01 · hard · 589e54b4 · diff read: fileAt, countCommits, diffStat on Git and in createProcessGit, fileAtHead gone, both fakes updated; wave 1 typecheck passes · concerns: numstat parse assumes an empty path only on renames; countCommits has no NaN guard
- 02 · hard · 8a199f68 · diff read: every Produces export present in manifest.ts and page/model/*.ts, manifest listed after markdownBlocksManifest, PLUGIN_EXTRAS entry added; wave 1 typecheck, layers, styles, boundary pass; oxfmt applied in efc74812 · concerns: membersOf copied from validate-manifest.ts (core layer not importable) — worth lifting to src/shared later
- 03 · hard · d0a0e525 · diff read: every Produces export present in grid.ts and lanes.ts; wave 2 typecheck passes; lint clean (README.md and agent-plugin/skills/explain/SKILL.md oxfmt failures pre-exist on main) · concerns: label test derives its expected midpoint the same way the router picks it; geometry adds no runtime check for an unknown box or part id (per Decisions)
- 04 · hard · 0faa055b, 654476cf · diff read: contract.ts, tour-git.ts, fence-view.ts, plain-views.ts, both start parts and the manifest wiring present; wave 2 typecheck passes after a test-type fix sent back to the same worker; lint clean (pre-existing oxfmt failures only) · concerns: main/start.test.ts fakes git with a Proxy; parseExplain relies on an exhaustive switch with no default; nothing calls fence.redraw() until 05 wires the layout setting
- 05 · hard · e7f96a77 · diff read: every Produces export present in layout.d.ts, read-explain-layout.ts, explain-parts.ts, explain-kit.ts and inputs.ts; fence.redraw() wired to setLayouts; typecheck passes; lint clean (README.md and SKILL.md oxfmt failures pre-exist on main) · concerns: ts-check JSDoc in layout.js; explain-parts.test.ts finds svg nodes by tag name; start.test.ts leans on startDrawingPagePart's services; walk hold labels may overlap when one lane holds several (look check in 08); README plugins table still calls explain planned (07)
- 06 · deep · 6e7ce975 · diff read: every Produces export present, keymap binds <Leader>zle and <Esc> in explain.preview, docs rows added; typecheck passes; lint clean after the sample test moved under page/ (check-layers), pre-existing oxfmt failures only · concerns: self-test's lens-tab click assumes layout.js wires .ui-tab clicks to select (08 shows it); readTour has no catch beyond the per-read ones; page start test fakes sessionsPageKey in every test
- 07 · standard · 7005dbcf (app), e45c48f1f (ai) · diff read against the code; all four grep checks print nothing; app lint clean (pre-existing oxfmt failures only); ai check_manifests, --against origin/main and check_pointers pass; wigley bumped to 3.5.1 · concerns: skill's hold-release wording (same part and label) matches lanes.ts; skill-examples and readme-coverage tests wait for the test gate
### Contract changes
- 03 grid.ts: RECIPROCAL_OFFSET = Math.min(COL_GAP, ROW_GAP) / 4 exported beside the cell constants (Decisions name it, Produces did not) · consumers: 05 may read it
- 04 page/start.ts: createExplainFence's redraw() is not wired to anything yet · consumers: 05 connects fence.redraw() to the explain.layout setting change
- 05 layout.d.ts: imports BaseKit from '../../../shared/page/layout-host/kit' like every other owner's layout.d.ts; layout-contracts.test.ts rewrites it to ../kit · consumers: none
- 05 plain-views.ts: plainFenceViews() returns Pick<FenceViews, 'format'> (card and error moved to layoutViews) · consumers: 06 deletes it
- 05 explain-kit.ts: SharedPartDraw draws take the outer RollbackDeps as a third argument; createExplainBaseKit(services, rollback) also exported · consumers: none outside 05
- 05 explain-parts.ts: createExplainParts takes a named ExplainPartsDeps interface, same fields as planned · consumers: 06
### Rulings
- resolveCommit lifted to a local in createProcessGit and shared by a resolveRange helper — widens rather than copies the rev-parse run — style only · group 01
- AGENTS.md git/ entry rewritten to name fileAt, countCommits and diffStat (not in Files; the old line went untrue) — keeps the doc true — none · group 01
- plain strings must be non-empty after trim, as text fields — a whitespace-only id is a slip — a body with id ' ' is rejected · group 02
- both diagram and image: error at .image and only the diagram is read — avoids a second .image error — none · group 02
- Wave 1 lint: the changelog check fails because the written-ahead CHANGELOG entry shipped under 1.16.0; group 04 adds the Unreleased Added line — the plugin's first user-visible code lands there — none · main agent
- oxfmt --check fails on README.md and agent-plugin/skills/explain/SKILL.md on main before this run; left as found (known pre-existing) · main agent
- 03: an offset arrow moves every point across each segment it belongs to, so corners shift on both axes and every segment stays axis-aligned · group 03
- 03: an offset arrow's label sits at the midpoint of the pre-offset longest segment (Manhattan length, first on a tie), shifted by the offset · group 03
- 03: a hold releases on label text only (tag ignored), and only on a later step; a repeat in the same step opens a second span · group 03
- 03: layoutDiagram_ReciprocalPair_OffsetToOppositeSides lives in grid.test.ts, beside the layoutDiagram it tests · group 03
- 04: tourStatus runs diffStat and countCommits in sequence, not Promise.all; one catch still covers both · group 04
- 04: forms and chat manifests carry no comment naming markdown-blocks, so only their dependsOn.page lists changed · group 04
- 05: fence.redraw() wired in 05 through setLayouts, closing 04's Run log line · group 05
- 05: text-sm maps to --wg-text-12, since the theme has no text-sm token; status-error, font-mono and fg-secondary are applied through the layout's own classes in layout.css · group 05
- 05: fitLabel keeps at most floor((width-16)/7) characters including the ellipsis · group 05
- 05: the sources part draws its labels with the default layout's own text, since shared parts get only BaseKit · group 05
- 05: svg numbers (rx, marker size, hold bar width 8) are svg attributes in layout.js, not CSS · group 05
- 06: added page/views/view-draw.ts (drawView) so the four views share one redraw-then-dispose rule and an isDisposed flag · group 06
- 06: added page/preview.css: .ui-scrim's display grid overrides [hidden], as visual.css and chat.css also correct · group 06
- 06: createTourReads caches the in-flight lines promise and drops it when it settles null or rejects, so two pending mounts share one git call · group 06
- 06: close() bumps the open counter only while open; a closed preview has no pending sample · group 06
- 06: sample tour at is fixed at 2026-12-01T12:00:00Z and every asOf at 2026-12-01 · group 06
- 06: sample-explanations.test.ts lives under page/ (not the plugin root as Files named), since check-layers bars the root from importing page parsers · group 06
- 07: the released 1.16.0 CHANGELOG line is reworded (not deleted) to pass the will-draw check while staying true of that version · group 07
- 07: ai repo work in worktree explain-formats-docs from local main (3 unpushed retro commits ahead of origin ride along) · group 07
- preflight: the planned docs-ahead worktree had already merged into main (1.16.0); the run branched fresh from local main ea4c7d8d
- review: branch rebased onto origin/main 8b6ea268 (1.18.0) after the review merge; CHANGELOG and README conflicts resolved by keeping 1.17.0/1.18.0 and the explain lines; review head 1059b224 maps to 0ae92fdd
### Review rounds
- review 1 (pinned 1059b224): NEEDS FIXES — 1 Critical (dependsOn cycle), 2 Important, 22 Minor, 1 pre-existing; report scratchpad review-1059b224.md; every pick the recommended one (AGENTS.md § Review)
- fix 1 (b2d8785c, 19b63b82, 73597981; lead-applied 6f2101bf): risk High — plugin dependency graph, layout contract fields, geometry rules; re-review correctness on the worker fix commits
- re-review 1 (73597981): NEEDS FIXES — 1 Important (last-lane label room), 5 Minor, 1 pre-existing; all Fix now. fix 2 (d5c82f78): risk Medium — walk/arrow label geometry and layout contract fields; re-review correctness
- re-review 2 (d5c82f78): NEEDS FIXES — 2 Minor test findings (determined) → last fix pass; 1 pre-existing (self-step and hold labels overlap on one lane) → Follow-up; max cycles reached
### Test gate
