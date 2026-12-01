# 04 — Contributions: the labels feature key

Status: done
Type: Task
Rung: hard · adds `LabelsContribution`, the `labels` key and the plugin's manifest, which 05 consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (app):
- modify `src/contracts/contributions.ts`
- modify `src/shared/contributions-schema.ts`
- create `src/plugins/labels/main/labels-reader.ts`
- test `src/plugins/labels/main/labels-reader.test.ts`
- create `src/plugins/labels/manifest.ts`
- modify `src/plugins/manifests.ts`
- modify `CHANGELOG.md`

Consumes:  `FeatureReader<V>`, `ReadResult<V>`, `strategyControlKind(key)` in `src/plugins/contributions/contract.ts`
           (in the tree) · `isJsonObject`, `isNonEmptyString` in `src/shared/json.ts` (in the tree)
Produces:
- `| 'labels'` in `export type FeatureKey`, and `'labels'` as the last entry of `FEATURE_KEYS`, in
  `src/contracts/contributions.ts`
- `labels?: LabelsContribution;` as the last member of `AuriFile`, in `src/contracts/contributions.ts`
- `export interface LabelsContribution { script: string }` in `src/contracts/contributions.ts`
- `const LABELS = record({ script: STRING }, ['script']);` and `labels: LABELS` as the last entry of
  `auriFileSchema.properties`, in `src/shared/contributions-schema.ts`
- `export const labelsReader: FeatureReader<LabelsContribution>` in `src/plugins/labels/main/labels-reader.ts`
- `export const labelsManifest` (from `definePlugin`) in `src/plugins/labels/manifest.ts`

Decisions:
- The plugin, its feature key and its mode are all named `labels` (Decision 1). The section is
  `labels: { "script": "<path>" }` (Decision 14). The app never reads a doc-trial path from code
  (plan.md § Boundary).
- `labels` goes last in `FeatureKey`, `FEATURE_KEYS`, `AuriFile` and the schema's `properties`, after `liveView`.
  The Factory branch inserts `factory` after `backlog`. Putting `labels` at the end keeps the two edits on different
  lines, so the second branch to merge gets the smallest conflict (plan.md § Preconditions).
- `labels` is a single-strategy feature. It runs one plugin's section at a time, picked by the `labels.strategy`
  setting, like `backlog`. It is not a merged feature: two doc-trial scripts have no union.
- No other file enumerates feature keys. A grep for `liveView` and `FEATURE_KEYS` across `src/` and `scripts/` finds
  only `contributions.ts`, the schema, the live-view plugin's own files and the three composition roots. The registry
  (`src/plugins/contributions/main/registry.ts`) loops over `FEATURE_KEYS`. The contributions page part registers
  the `strategy:<key>` Settings control kind for each registered feature from its slot. So Settings needs no edit.
- The reader sits at `src/plugins/labels/main/labels-reader.ts`, with its test beside it. This copies
  `src/plugins/live-view/main/live-view-reader.ts` and its `.test.ts`, and `src/plugins/backlog/main/backlog-reader.ts`.
- When `src/plugins/labels/` exists, `scripts/check-layers.mts` (`checkCompositionRoots`) requires
  `./labels/manifest` in `builtInManifests`. So this task creates the manifest and lists it. It does not list a main
  or page part: `main.ts` and `page.ts` only list folders that hold `main/start.ts` or `page/start.ts`, and 05 and 06
  add them.
- Reader rules for `script`:
  - It is a non-empty string.
  - It is a path that starts with `~/` or `~\`, `/`, `\`, or a drive letter and its separator (`C:\`, `C:/`). The
    regex is `/^(~[\\/]|[\\/]|[A-Za-z]:[\\/])/`. A drive-relative path (`C:doc-trial`) is refused: it resolves
    against that drive's working folder. A bare program name is refused: the app runs the value as a Python script
    (Decision 14), never as a program.
  - Any other value refuses with the reason `script: not a path from / or ~`. A relative path, such as
    `bin/doc-trial`, is refused, because no path field resolves against the working folder
    (writing-auri-json skill, The file).
  - Labels supports only `{ script }`. The reader returns `{ script }`, with every other key dropped. (The registry's
    `strategyLabel` reads a section's `label` itself for the Settings pick list; the reader does not keep it.) The reader does not expand `~`: 05's start does
    that, because `read` is pure and gets no home folder.
- The reason for a section that is not an object is `"labels" is not an object`.
- Manifest, copying `src/plugins/backlog/manifest.ts` for the strategy setting:
  - `id: 'labels'`, `label: 'Labels'`
  - `description: 'Adds Labels mode: label doc-trial grader examples by key, criterion by criterion.'`
  - `dependsOn: { main: ['contributions'], page: [] }`, `reads: { main: [], page: [] }`
  - `commands: {}`, `scopes: {}`
  - `settings: { strategy: '' }`, `settingControls: { strategy: strategyControlKind('labels') }`
  - `settingInfo.strategy`: label `Labels plugin`, description
    `The plugin whose doc-trial script Labels runs. Automatic picks the only one installed.`
  - `themeTokens: {}`
  - Insert `labelsManifest` in `builtInManifests` directly after `backlogManifest`. It must come after
    `contributionsManifest`, whose comment asks every feature that reads contributions to follow it.
  - The manifest's header comment says what the plugin does, as backlog's does. It names the `strategy` setting.
- 04 sets no `demoSkip`. Task 07 adds the demo step. Until then, `npm run selftest -- --plugin demo` fails its
  coverage check. That is expected: no task before 07 runs the self-test.
- CHANGELOG: `npm run lint` runs `scripts/check-changelog.mts`, which fails when app code changes without an
  `## Unreleased` entry. This task makes the run's first app-code change, so it adds the one line the plan names
  (plan.md § File Structure) under a new `### Added` heading in `## Unreleased`. Write it verbatim:
  `- Labels mode (\`Space k l\`) labels doc-trial grader examples: each criterion's progress, its examples filtered by home and state, the judge's text, and the keys y, n, a, s, i, x and u; a plugin binds it with the \`labels\` key in \`auri.json\`.`
  Tasks 05, 06 and 07 do not edit `CHANGELOG.md`.

GIVEN a `labels` section `{ "script": "~/wigley-agents/tools/doc-trial/doc-trial" }` WHEN `labelsReader.read` runs THEN it returns
`{ ok: true, value: { script: '~/wigley-agents/tools/doc-trial/doc-trial' } }`
GIVEN a section with a relative path or a bare program name WHEN it is read THEN it is refused with
`script: not a path from / or ~`
GIVEN an `auri.json` with a `labels` section WHEN the app writes `auri.schema.json` THEN its `properties` hold
`labels` with `script` required and no other key allowed

Tests:
- `src/plugins/labels/main/labels-reader.test.ts`, one `it.each` table over `labelsReader.read`, in the shape of
  `live-view-reader.test.ts`. Rows, each with a literal expected `ReadResult`:
  - `~/wigley-agents/tools/doc-trial/doc-trial` → accepted
  - `/opt/doc-trial/doc-trial` → accepted
  - `C:\tools\doc-trial\doc-trial` → accepted
  - `~\tools\doc-trial` → accepted (the `~` branch with a backslash)
  - `\x` → accepted (the leading-separator branch with a backslash)
  - `{ script: 'C:doc-trial' }` (drive-relative) → refused, `script: not a path from / or ~`
  - a section with an extra key `{ script: '~/wigley-agents/tools/doc-trial/doc-trial', extra: 'x' }` → accepted as `{ script: '~/wigley-agents/tools/doc-trial/doc-trial' }`
  - `[]` → refused, `"labels" is not an object`
  - `{}` → refused, `script: not a path from / or ~`
  - `{ script: '' }` → refused, the same reason
  - `{ script: 4 }` → refused, the same reason
  - `{ script: 'bin/doc-trial' }` → refused, the same reason
  - `{ script: 'doc-trial' }` (a bare program name) → refused, the same reason
  The break each row catches: a dropped `~`, separator or drive-letter branch (each branch has an accepted row that
  fails when it is dropped: `~/…` and `~\…`, `/opt/…` and `\x`, `C:\…`), a drive letter accepted without its
  separator, a relative path or bare name let through, a missing type check, an extra key kept.
- No test for the schema record, the `FEATURE_KEYS` entry or the manifest. The compiler and the existing
  `scripts/readme-coverage.test.mts` hold them (the README written ahead names `labels` and `labels.strategy`).

Done when: `npm test -- src/plugins/labels/main/labels-reader.test.ts scripts/readme-coverage.test.mts` passes,
`npm run typecheck` passes, `npm run lint` passes
Commit:    one commit for the group

## Proof

Commit b288d783 · proof: diff read: every Produces present (FeatureKey/FEATURE_KEYS/AuriFile labels, LabelsContribution, LABELS schema, labelsReader, labelsManifest, manifests.ts entry, CHANGELOG); typecheck clean; lint clean on the group's files (base-only failures ruled to 08) · concerns: none
