# 02 — Format models and parsers

Status: done
Type: Batch
Rung: hard · adds the model types and parsers that 03, 04 and 06 consume, and pins every format rule
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

All paths under `src/plugins/explain/` are written relative to it below, except in Files.

Files:
- create `src/plugins/explain/manifest.ts`
- modify `src/plugins/manifests.ts`
- modify `scripts/check-layers.mts`
- create `src/plugins/explain/page/model/parse-result.ts`
- create `src/plugins/explain/page/model/shared.ts`
- create `src/plugins/explain/page/model/lens.ts`
- create `src/plugins/explain/page/model/compare.ts`
- create `src/plugins/explain/page/model/walk.ts`
- create `src/plugins/explain/page/model/tour.ts`
- create `src/plugins/explain/page/model/formats.ts`
- create `src/plugins/explain/page/model/model.test-support.ts`
- test `src/plugins/explain/page/model/shared.test.ts`
- test `src/plugins/explain/page/model/lens.test.ts`
- test `src/plugins/explain/page/model/compare.test.ts`
- test `src/plugins/explain/page/model/walk.test.ts`
- test `src/plugins/explain/page/model/tour.test.ts`
- test `src/plugins/explain/page/model/skill-examples.test.ts`

Consumes:  `isJsonObject(value)` and `JsonObject` in `src/shared/json.ts` (in the tree) · `definePlugin` in `src/shared/define-plugin.ts` (in the tree)
Produces:
- `export const explainManifest = definePlugin({ id: 'explain', label: 'Explain', … })` in `manifest.ts`, the skeleton that 04 modifies
- `export type ParseResult<T> = { ok: true; model: T } | { ok: false; errors: FieldError[] }` in `page/model/parse-result.ts`
- `export interface FieldError { path: string; message: string }` in `page/model/parse-result.ts`
- in `page/model/shared.ts`:
  - `export type TextTag = 'not stated' | 'guessed' | 'unchecked'`
  - `export interface ExplainText { text: string; tag: TextTag | null }`
  - `export type BoxKind = 'new' | 'changed' | 'removed' | 'theirs' | 'same'`
  - `export type ArrowKind = 'new' | 'removed' | 'same'`
  - `export interface DiagramBox { id: string; label: ExplainText; sub: ExplainText | null; row: number; col: number; kind: BoxKind }`
  - `export interface DiagramArrow { from: string; to: string; label: ExplainText | null; kind: ArrowKind }`
  - `export interface Diagram { boxes: DiagramBox[]; arrows: DiagramArrow[] }`
  - `export type Visual = { kind: 'diagram'; diagram: Diagram } | { kind: 'image'; path: string }`
  - `export interface Source { label: ExplainText; path: string | null }`
  - `export function parseDiagram(source: string): ParseResult<Diagram>`
- in `page/model/lens.ts`:
  - `export type OptionKind = 'option' | 'take-theirs' | 'lift-default'`
  - `export interface LensOwner { who: ExplainText; owns: ExplainText }`
  - `export interface LensFact { text: ExplainText; source: ExplainText }` (one constraint or one default)
  - `export interface SettingChange { setting: string; before: string; after: string; reset: boolean }`
  - `export interface LensToday { summary: ExplainText; visual: Visual | null; caption: ExplainText | null }`
  - `export interface LensOption { title: ExplainText; summary: ExplainText; gets: ExplainText[]; costs: ExplainText[]; why: ExplainText; recommended: boolean; kind: OptionKind; visual: Visual; caption: ExplainText | null; changes: SettingChange[] }`
  - `export interface LensModel { eyebrow: ExplainText; title: ExplainText; problem: ExplainText; why: ExplainText; owners: LensOwner[]; constraints: LensFact[]; defaults: LensFact[]; today: LensToday | null; options: LensOption[]; sources: Source[]; asOf: string }`
  - `export function parseLens(source: string): ParseResult<LensModel>`
- in `page/model/compare.ts`:
  - `export type Verdict = 'agree' | 'clash' | 'only-one'`
  - `export interface Proposal { id: string; who: ExplainText; label: ExplainText; source: ExplainText; diagram: Diagram | null }`
  - `export interface CompareStage { name: ExplainText; cells: Record<string, ExplainText>; verdict: Verdict; note: ExplainText | null }`
  - `export interface CompareModel { eyebrow: ExplainText; title: ExplainText; summary: ExplainText; proposals: Proposal[]; stages: CompareStage[]; sources: Source[]; asOf: string }`
  - `export function parseCompare(source: string): ParseResult<CompareModel>`
- in `page/model/walk.ts`:
  - `export interface WalkPart { id: string; label: ExplainText }`
  - `export interface WalkHold { part: string; label: ExplainText }`
  - `export interface WalkStep { from: string; to: string; message: ExplainText; note: ExplainText; holds: WalkHold[] }`
  - `export interface WalkScenario { name: ExplainText; steps: WalkStep[] }`
  - `export interface WalkModel { eyebrow: ExplainText; title: ExplainText; summary: ExplainText; parts: WalkPart[]; scenarios: WalkScenario[]; sources: Source[]; asOf: string }`
  - `export function parseWalk(source: string): ParseResult<WalkModel>`
- in `page/model/tour.ts`:
  - `export type StopKind = 'new' | 'changed' | 'removed'`
  - `export interface TourStop { path: string; start: number; end: number; title: ExplainText; note: ExplainText; kind: StopKind }`
  - `export interface TourModel { title: ExplainText; why: ExplainText; what: ExplainText; repo: string; branch: string; base: string; commit: string; at: string; stops: TourStop[] }`
  - `export function parseTour(source: string): ParseResult<TourModel>`
- in `page/model/formats.ts`:
  - `export const EXPLAIN_LANGUAGES = ['explain-lens', 'explain-compare', 'explain-walk', 'explain-tour'] as const`
  - `export type ExplainLanguage = (typeof EXPLAIN_LANGUAGES)[number]`

Decisions:

**Plugin skeleton** (coordinator ruling: lint passes in full in every group).
- Create `manifest.ts` with `definePlugin`. Write every field that `definePlugin` requires, each empty: `dependsOn: { main: [], page: [] }`, `reads: { main: [], page: [] }`, `commands: {}`, `scopes: {}`, `settings: {}`, `settingInfo: {}`, `themeTokens: {}`. Set `id: 'explain'` and `label: 'Explain'`. Set a one-line `description`, because `manifests_LabelsAndDescriptions_FilledAndLabelsUnique` fails a blank one: "Draws the decision lens, proposal compare, mechanism walkthrough and change tour blocks agents write." Add no `demoSkip`, because 06 adds the demo step. Follow `src/plugins/markdown-blocks/manifest.ts`.
- Import `explainManifest` in `src/plugins/manifests.ts` and list it in `builtInManifests` after `markdownBlocksManifest`. Add no line to `src/plugins/main.ts` or `src/plugins/page.ts`. `checkCompositionRoots` in `scripts/check-layers.mts` expects a part's line only when `<id>/main/start.ts` or `<id>/page/start.ts` exists, and 04 adds both.
- Add a `PLUGIN_EXTRAS` entry in `scripts/check-layers.mts`:
  `explain: { sublayers: { 'src/plugins/explain/page/model/skill-examples.test.ts': { layers: ['src/plugins/explain', 'src/plugins/explain/page'], packages: ['node:'] } } }`
  Precede it with the one-line comment "Its skill-examples test reads `agent-plugin/skills/explain/SKILL.md` with `node:fs`." The test cannot use a `?raw` import: the layer check resolves a relative import outside `src/` to layer none. The entry lists both layers because the model files belong to the root layer `src/plugins/explain` until 04 adds `page/start.ts`, and to `src/plugins/explain/page` after that.

**Parsing.**
- Each `parseX(source)` runs `JSON.parse`. A parse failure returns one error at path `''`, whose message is the `JSON.parse` message. A body that is not a JSON object returns one error at path `''`.
- A parser collects every error in one pass. It never stops at the first error. When a value has the wrong type, the parser skips that value's children.
- A cross-reference check runs only when the list it checks against reads with no errors. These are: an arrow's `from` and `to`, a step's `from` and `to`, a hold's `part`, a stage's cells, and `lift-default` and `take-theirs`. This keeps one slip from reporting twice.
- `ok: false` always carries at least one error. `ok: true` carries the model and nothing else.
- **`FieldError.path`** names the field at fault. Join field names with `.` and write an array index as `[n]` after its field: `options[1].diagram.boxes[0].row`. A key of the `cells` map is a field name: `stages[0].cells.sam`. A root field has no leading dot: `asOf`. A missing required field has the path the field would have. An unknown field has its own path: `options[0].colour`. A rule over a whole list, such as the option count or the recommended count, has the list's path: `options`.
- `message` is copy. Tests assert paths only, never message text.
- Follow the pattern in `src/shared/plugin-catalog/validate-manifest.ts`: name each closed set of fields once with a `satisfies Record<keyof X, true>` key list, check unknown fields against it, and collect problems. The pattern differs in one way: problems here are `FieldError`s with paths.

**Shared rules** (`shared.ts`). The format files read them through internal readers in `shared.ts`. The readers' names are this task's choice, because no other task consumes them.
- Every field below is required unless it is marked optional. A field outside the listed set is an error.
- A **text** field takes a non-empty string (non-empty after trim) or `{ "text": <non-empty string>, "tag": <TextTag> }`. In the object form, both keys are required and no other key is allowed. A string normalizes to `{ text, tag: null }`. The text fields are named in each format's list below. Every other string field is a **plain string**: non-empty, and kept as written.
- An **absolute path** is a plain string that starts with `/`, or matches `^[A-Za-z]:[\\/]` (Windows). Fields: an image path and `repo`.
- **Diagram**: `{ boxes, arrows }`.
  - `boxes` holds at least one box. A box has the fields `id` (plain), `label` (text), `sub` (optional text), `row`, `col` and `kind`. `row` and `col` are whole numbers of 0 or more. `kind` is a `BoxKind`.
  - `box.id` values are unique. A repeated id is an error at the later box's `.id`.
  - Two boxes in one cell are an error at the later box's path (`boxes[2]`).
  - `arrows` may be empty. An arrow has the fields `from`, `to` (plain), `label` (optional text) and `kind` (optional, `ArrowKind`, default `same`).
  - An arrow's `from` or `to` that names no box id is an error at `arrows[n].from` or `arrows[n].to`. An arrow whose `from` equals its `to` is an error at `arrows[n].to`. Two boxes never share a cell, so this is the only arrow into its own cell. 03's router relies on it.
- **Visual**: an owner object holds `diagram` or `image` (an absolute path), never both. Both present is an error at the owner's `.image`. `caption` (optional text) sits beside them on the owner.
- **Source**: `{ label: text, path?: plain }`. `sources` is required and may be empty.
- **`asOf`** matches `^\d{4}-\d{2}-\d{2}$`. The parser does no calendar check.
- An optional list, when present, holds at least one item. An empty optional list is an error at the list's path. A list marked "may be empty" is the exception.

**Decision lens** (`parseLens`).
- Root text fields: `eyebrow`, `title`, `problem`, `why`.
- Optional lists: `owners` (`{ who: text, owns: text }`), `constraints` and `defaults` (`{ text: text, source: text }`). Absent lists normalize to `[]`.
- `today` is optional: `{ summary: text, diagram?, image?, caption? }`. Its visual is optional, and it may hold neither a diagram nor an image.
- `options` holds two or more options. Fewer is an error at `options`.
- An option has: `title`, `summary`, `why` (text); `gets` and `costs` (lists of text, which may be empty); `recommended` (optional boolean, default false); `kind` (optional `OptionKind`, default `option`); exactly one of `diagram` and `image`; `caption` (optional text); `changes` (optional).
- Exactly one option has `recommended: true`. A count other than one is an error at `options`.
- An option with neither `diagram` nor `image` is an error at `options[n].diagram`.
- `changes` holds at least one `{ setting: plain, before: plain, after: plain, reset?: boolean }`. `reset` defaults to false. An absent `changes` normalizes to `[]`.
- An option with `kind: 'lift-default'` needs a non-empty `defaults`. An option with `kind: 'take-theirs'` needs a non-empty `owners`. Either miss is an error at `options[n].kind`.

**Proposal compare** (`parseCompare`).
- Root text fields: `eyebrow`, `title`, `summary`. Also `sources` and `asOf`.
- `proposals` holds two or more proposals: `{ id: plain, who: text, label: text, source: text, diagram? }`. `id` values are unique; a repeat is an error at the later `.id`.
- `stages` holds one or more stages: `{ name: text, cells, verdict, note?: text }`. `verdict` is a `Verdict`.
- `cells` is an object with one text cell for every proposal id. A missing id is an error at `stages[n].cells.<id>`. A key that names no proposal is an error at its own path.

**Mechanism walkthrough** (`parseWalk`).
- Root text fields: `eyebrow`, `title`, `summary`. Also `sources` and `asOf`.
- `parts` holds one or more parts: `{ id: plain, label: text }`. `id` values are unique.
- `scenarios` holds one or more scenarios: `{ name: text, steps }`. `steps` holds one or more steps.
- A step has the fields `from` and `to` (plain, each naming a part id, and equal for work inside one part), `message` (text), `note` (text, required: the skill does not mark it optional) and `holds` (optional).
- A hold is `{ part: plain naming a part id, label: text }`. A part id that is not in `parts` is an error at `…holds[n].part`. An absent `holds` normalizes to `[]`. When a hold ends is geometry's rule (03), not the parser's.

**Change tour** (`parseTour`).
- Root text fields: `title`, `why`, `what`. `repo` is an absolute path. `branch` is plain.
- `base` and `commit` match `^[0-9a-fA-F]{4,40}$`.
- `at` matches `^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$`.
- `stops` holds one or more stops: `{ path, lines, title: text, note: text, kind }`.
- A stop's `path` is plain and relative: a path that starts with `/` or a drive letter is an error.
- `lines` matches `^(\d+)-(\d+)$` with `1 <= start <= end`. It normalizes to `start` and `end` numbers. `kind` is a `StopKind`.
- The tour has no `sources` or `asOf`. Either one is an unknown field.

**The skill's examples** (`skill-examples.test.ts`).
- The test reads `agent-plugin/skills/explain/SKILL.md` with `node:fs`, from a path resolved against the test file (`new URL('../../../../../agent-plugin/skills/explain/SKILL.md', import.meta.url)`).
- The test splits the skill at its `## ` headings. A fixed map sends each heading to a parser:

  | Heading | Parser |
  |---|---|
  | Shared parts | `parseDiagram` |
  | Decision lens | `parseLens` |
  | Proposal compare | `parseCompare` |
  | Mechanism walkthrough | `parseWalk` |
  | Change tour | `parseTour` |

- Each ` ```json ` block parses with its heading's parser and must return `ok: true`. On failure the test lists the block's heading and its error paths.
- No example can be skipped in silence. The test fails when a ` ```json ` block sits under a heading that is not in the map. It also fails when a mapped heading holds no ` ```json ` block. A heading that is renamed, and an example that is removed or added, all turn the test red.
- The parsers stay strict. The test fills nothing. `"…"` is a non-empty string, so it passes as text. An empty `sources: []` is allowed. Every other example that breaks a rule is fixed in the skill.
- Do not edit `SKILL.md`. The coordinator fixed its lens example at plan time (two options, boxes in every diagram, a `lift-default` image option with `changes`) and wrote the rules this task enforces into it. An example that fails a parser here is a parser bug or a skill bug: report it as a concern.

GIVEN a valid body of each format WHEN its parser runs THEN it returns `ok: true` with text normalized, absent optional lists as `[]`, `recommended` false, `kind` `option`, arrow `kind` `same`, `reset` false, and `lines` split into `start` and `end`
GIVEN a body that breaks one rule WHEN its parser runs THEN it returns `ok: false` whose error paths equal the row's paths
GIVEN a body that breaks two rules in separate fields WHEN its parser runs THEN both paths come back
GIVEN every json example in the skill WHEN the skill-examples test runs THEN each parses with the parser of its heading, and an unmapped or empty heading fails

Tests: each test file builds its own inputs from valid builders in `model.test-support.ts`: `validDiagram()`, `validLens()`, `validCompare()`, `validWalk()`, `validTour()`. Each builder returns a fresh mutable plain object with general values: at least two of every list, ids unlike each other, and `row` and `col` not both 0. Each fault row is `[expected paths, fault]`, where the fault mutates a fresh valid body (the `Fault` shape of `validate-manifest.test.ts`). Each row asserts the sorted list of error paths. Each file also has one success test that asserts the whole model with `toEqual`, with two rows: the full builder, and a minimal body with every optional field omitted. The minimal row asserts each default by value: `owners`, `constraints`, `defaults`, `changes` and `holds` as `[]`, `today` null, `recommended` false, `kind` `option`, `caption` and `note` null, arrow `kind` `same`.
- **Text is kept as written.** A text string is checked non-empty after trim, but the model holds the string as written, untrimmed, as a plain string is. `shared.test.ts` adds a row: `"  x  "` → `{ text: '  x  ', tag: null }`.
- **Every cross-reference skip has a row.** Besides the diagram's row, add one each: `walk.test.ts` — two parts with the same id and a step naming that id → only the repeated `.id` path; `compare.test.ts` — two proposals with the same id and a stage's cells → only the repeated `.id` path; `lens.test.ts` — `defaults` holding one bad item and a `lift-default` option → only the bad item's path, no `options[n].kind`.

- `shared.test.ts`:
  - `parseDiagram_ValidBody_NormalizedModel` checks text normalization, the default arrow kind, and an absent `sub` and `label` as null.
  - `text field rejects $case` table:

    | case | value | paths |
    |---|---|---|
    | empty string | `"  "` | `label` |
    | number | `3` | `label` |
    | unknown tag | `{ text: 'x', tag: 'maybe' }` | `label.tag` |
    | missing tag | `{ text: 'x' }` | `label.tag` |
    | extra key | `{ text: 'x', tag: 'guessed', why: 'y' }` | `label.why` |

    Tagged text: `{ text: 'x', tag: 'unchecked' }` normalizes to `{ text: 'x', tag: 'unchecked' }`. This table runs through a box's `label` (path `boxes[0].label…`), so the full expected path is `boxes[0].` plus the column.
  - `parseDiagram rejects $case` table:

    | case | paths |
    |---|---|
    | not JSON | `''` |
    | an array body | `''` |
    | no boxes | `boxes` |
    | row -1 | `boxes[1].row` |
    | col 1.5 | `boxes[0].col` |
    | box kind `old` | `boxes[0].kind` |
    | two boxes in one cell | `boxes[1]` |
    | repeated id | `boxes[1].id` |
    | arrow to a missing box | `arrows[0].to` |
    | arrow from a box to itself | `arrows[1].to` |
    | arrow kind `changed` | `arrows[0].kind` |
    | unknown box field `color` | `boxes[0].color` |
    | missing box label | `boxes[1].label` |
    | a bad box and an arrow naming it | `boxes[0].kind`, plus no arrow error (the cross-reference is skipped) |
    | row -1 and col `"a"` on two boxes | `boxes[0].row`, `boxes[1].col` |

- `lens.test.ts`: `parseLens_ValidBody_NormalizedModel` plus a `parseLens rejects $case` table:

  | case | paths |
  |---|---|
  | one option | `options` |
  | no option recommended | `options` |
  | two recommended | `options` |
  | option with neither diagram nor image | `options[1].diagram` |
  | option with both | `options[0].image` |
  | relative image path | `options[1].image` |
  | `lift-default` with no defaults | `options[1].kind` |
  | `take-theirs` with no owners | `options[0].kind` |
  | option kind `other` | `options[0].kind` |
  | empty `changes` | `options[0].changes` |
  | change missing `after` | `options[0].changes[0].after` |
  | change `reset: "yes"` | `options[0].changes[0].reset` |
  | empty `owners` | `owners` |
  | constraint missing `source` | `constraints[0].source` |
  | unknown option field `colour` | `options[0].colour` |
  | nested box row `"2"` | `options[1].diagram.boxes[0].row` |
  | `today` missing `summary` | `today.summary` |
  | `asOf` `"1 Dec"` | `asOf` |
  | missing `sources` | `sources` |

- `compare.test.ts`: `parseCompare_ValidBody_NormalizedModel` plus a `parseCompare rejects $case` table:

  | case | paths |
  |---|---|
  | one proposal | `proposals` |
  | repeated proposal id | `proposals[1].id` |
  | no stages | `stages` |
  | cell missing for a proposal | `stages[1].cells.<second id>` |
  | cell for an unknown id | `stages[0].cells.bob` |
  | verdict `maybe` | `stages[0].verdict` |
  | proposal diagram with an arrow to a missing box | `proposals[0].diagram.arrows[0].to` |
  | unknown root field `owners` | `owners` |

- `walk.test.ts`: `parseWalk_ValidBody_NormalizedModel` (with a self step where `from` equals `to`, and absent `holds` as `[]`) plus a `parseWalk rejects $case` table:

  | case | paths |
  |---|---|
  | no parts | `parts` |
  | repeated part id | `parts[1].id` |
  | no scenarios | `scenarios` |
  | scenario with no steps | `scenarios[1].steps` |
  | step `to` names no part | `scenarios[0].steps[1].to` |
  | step missing `note` | `scenarios[0].steps[0].note` |
  | hold names no part | `scenarios[1].steps[0].holds[0].part` |
  | empty `holds` | `scenarios[0].steps[0].holds` |

- `tour.test.ts`: `parseTour_ValidBody_NormalizedModel` (`lines: "120-148"` normalizes to `start: 120, end: 148`) plus a `parseTour rejects $case` table:

  | case | paths |
  |---|---|
  | relative `repo` | `repo` |
  | Windows `repo` `C:\\dev\\r` | none (valid row: `ok: true`) |
  | `commit` `"HEAD"` | `commit` |
  | `base` of 3 hex characters | `base` |
  | `at` `"yesterday"` | `at` |
  | no stops | `stops` |
  | `lines` `"148-120"` | `stops[0].lines` |
  | `lines` `"0-4"` | `stops[1].lines` |
  | `lines` `"120"` | `stops[0].lines` |
  | absolute stop `path` | `stops[1].path` |
  | stop kind `moved` | `stops[0].kind` |
  | `asOf` present | `asOf` |

- `skill-examples.test.ts`: `skillExamples_EveryJsonBlock_ParsesWithItsHeadingsParser`, one `it.each` row per mapped heading that asserts every block under that heading parses. Add one more test, `skillExamples_EveryJsonBlock_SitsUnderAMappedHeading`. It asserts that the set of headings holding json blocks equals the map's key set. This is content validation, which reads authored content on purpose (`wigley:writing-tests` § Build the data you assert against). A failure names the heading and the error paths, so the author knows what to fix.

Done when: `npm run typecheck` and `npm run lint` pass in full; the test gate runs the six test files above and `src/plugins/manifests.test.ts`
Commit:    one commit for the group

## Proof

Commit 8a199f68 · proof: diff read: every Produces export present in manifest.ts and page/model/*.ts, manifest listed after markdownBlocksManifest, PLUGIN_EXTRAS entry added; wave 1 typecheck, layers, styles, boundary pass; oxfmt applied in efc74812 · concerns: membersOf copied from validate-manifest.ts (core layer not importable) — worth lifting to src/shared later
