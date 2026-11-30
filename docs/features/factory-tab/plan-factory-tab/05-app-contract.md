# 05 — Factory plugin contract, manifest and the `factory` feature key

Status: done
Type: Batch
Rung: hard · adds the contract types, slot, channel and manifest every other app task consumes
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/factory/contract.ts`
- create `src/plugins/factory/manifest.ts`
- test `src/plugins/factory/contract.test.ts`
- modify `src/contracts/contributions.ts`
- modify `src/shared/contributions-schema.ts`
- modify `docs/features/feature-contributions/design.md`
- modify `agent-plugin/skills/writing-auri-json/SKILL.md`

Consumes: `SlotKey`, `JsonSlot` (`src/contracts/state.ts`) · `ChannelShape` (`src/contracts/plugin.ts`) ·
`definePlugin` (`src/shared/define-plugin.ts`) · `strategyControlKind` (`src/plugins/contributions/contract.ts`) ·
`record`, `STRING` and `auriFileSchema` in `src/shared/contributions-schema.ts`.

Produces, in `src/plugins/factory/contract.ts` (the names `plan.md` § App names lists):

- `FactoryReport`, `FactoryReportFactory`, `FactoryRun`, `FactoryCandidate`, `FactoryEvidence`, `FactoryBlocker`,
  `FactoryProposal`, `FactorySession`, `FactoryTrialCell`: contract A as TypeScript, field names exactly as the JSON
  (`week_start`, `on_approve`, `test_usd`, `cost_usd` stay snake case: the app reads the report as printed).
  `FactoryEvidence` and `FactoryProposal` are unions discriminated by `kind` and `type`. A trial's cell is
  `FactoryTrialCell { model: string; case: string; role: 'improve' | 'hold' | null; control: [number, number] | null; treatment: [number, number] | null }`
  (`[k, n]`: k passes of n runs), held in `FactoryEvidence`'s `trial` member as `cells: FactoryTrialCell[]`.
  `FactoryReportFactory.kind` is `'retro' | 'watch'`.
- `export const FACTORY_REPORT_SCHEMA = 'factory.report/1'` and `export const FACTORY_DECISIONS_SCHEMA = 'factory.decisions/1'`.
- `export type FactoryDecision = 'approve' | 'reject' | 'keep' | 'revert'`.
- `export type DecisionKey = string` and `export function decisionKey(factory: string, slug: string): DecisionKey`
  returning `` `${factory}/${slug}` `` — the one builder of a key, as backlog's `rowKey` is.
- `export interface FactoryDecisionsFile` — contract B: `{schema, created, decisions: {factory, slug, decision, reason: string | null}[]}`.
- `export type FactoryTaskResult` — the nine results of `FactoryTaskRow.result`.
- `FactoryTaskRow` and `FactoryState` exactly as `plan.md` § App names gives them. `FactoryState.unseen: number` is
  the count of finished factory runs this week that finished while Factory mode was not showing. Main (07) sets it;
  the page (08) shows it with `ModeHandle.setCount`.
- `export const factoryStateSlot: SlotKey<FactoryState, 'main', 'factory'> = { id: 'factory.state', process: 'main', kind: 'value' }`.
- `export interface FactoryChannel extends ChannelShape { invoke: Record<never, never>; messages: { toast: FactoryToast } }`
  and `export interface FactoryToast { text: string; tone: 'info' | 'error'; offersOpen: boolean }`: a toast main asks
  the page to show. The page shows it with `services.toast(text, tone)`, and adds the action
  `{label: 'Open', command: 'factory.open'}` when `offersOpen` is true (task 08, with the core toast action of task 14).
  `tone` lists the members of the core `ToastTone` that Factory uses, so this file does not import task 14's types.
  Every user action is a command, so the channel carries nothing else.
- `export const FACTORY_MODE_ID = 'main'` and `export const FACTORY_MODE_QUALIFIED_ID = 'factory.main'`: the
  page adds its mode under `FACTORY_MODE_ID`, and main compares `coreModeSlot` against the qualified id.
- `export const REPORT_FACTORY_STEP_TOOL_NAME = 'report_factory_step'` and
  `export interface FactoryStepReport { factory: string; slug: string; result: 'done' | 'failed'; detail: string }` —
  contract C.

In `src/contracts/contributions.ts`:

- `FeatureKey` gains `'factory'`, `FEATURE_KEYS` gains it after `'backlog'`, `AuriFile` gains `factory?: FactoryContribution`.
- `export interface FactoryContribution { label?: string; report: string; apply: string; folder: string }`.

In `src/plugins/factory/manifest.ts`: `export const factoryManifest = definePlugin({...})`, id `factory`, label
`Factory`, description `Your scheduled factories' week: which ran, what they found, and the findings waiting on you.`,
`themeTokens: {}` (08 adds the page's tokens when it needs them, as it adds the page commands), and `settingInfo`:
- `strategy`: label `Factory plugin`, description `The plugin whose factory report the Factory tab shows. Automatic picks the only one installed.`
- `layout`: label `Layout`, description `The Factory layout: a folder name in factory's layouts folder, or default.`

In the contract types, copy contract A's unions literally (`severity: 'high' | 'medium' | 'low' | null`, `queue`,
`status`, `source: 'run' | 'review'`), `cost_usd` and `test_usd` as `number`, and every field contract A shows as
nullable as `| null`. `FactoryRun` is `{run, date, source, note: string | null, offered: {notice: number; card: number}, test_usd}`.

Decisions:
- **The `factory` section is one object per plugin, not a `strategies` list.** The contributions registry already
  makes each plugin's section one `Strategy` (id = plugin name), exactly as `retro` is one object
  (`src/plugins/auto-retro/main/retro-reader.ts`, the wigley `auri.json`'s `"retro": {command, folder, on}`). The shape
  is `"factory": {"report": "scripts/factory/report.py", "apply": "/wigley:factory apply {decisions}", "folder": "~/Documents/ai"}`,
  as `plan.md`'s contract D now states.
- Factory is a single-strategy feature: setting `strategy: ''` with `settingControls.strategy: strategyControlKind('factory')`,
  as `backlogManifest` does. The second setting is `layout: 'default'` with control `'layout'`.
- `manifest.dependsOn`: `{ main: ['chat', 'sessions', 'contributions'], page: ['docs'] }`; `reads`:
  `{ main: ['scheduling'], page: ['sessions'] }` (scheduling's slot is read with no start order; the page runs
  `sessions.selectRow`).
- Commands: this task declares the four main commands only, each `runsIn: 'main'`:

  | Short id | arg | label |
  |---|---|---|
  | `refresh` | — | `run the factory report again` |
  | `decide` | `{factory: 'string', slug: 'string', decision: 'string', reason: 'string'}` | `save a decision on a finding` |
  | `undecide` | `{factory: 'string', slug: 'string'}` | `clear a finding's decision` |
  | `apply` | — | `apply every decision in one session` |

  `scopes` starts `{}`. Task 08 adds every page command (`open`, `openReport` and `openSession` among them) and every
  scope to this manifest. No command is in both lists. `open`, `openReport` and `openSession` are page commands:
  showing a mode is `ModeHandle.show`, opening a doc is docs' page export `openDoc`, and a session opens through
  `sessionsSelectRowCommand`, all page-side.
- A command arg field is a string or a number only (`CommandArgShape`), so `decide`'s `reason` is `''` for none, and
  main stores `''` as null.
- Schema: `FACTORY = record({label: STRING, report: STRING, apply: STRING, folder: STRING}, ['report', 'apply', 'folder'])`
  joins `auriFileSchema.properties` as `factory`.
- Docs: `docs/features/feature-contributions/design.md` gains `factory` at every place it names the feature keys
  (`grep -n backlog` finds them): the intro's feature list, the features list, the sample `auri.json`, the single-strategy
  line and table (`factory.strategy`, `strategy:factory`), the empty-state line ("Factory runs no report"), the
  `FeatureKey` union and `AuriFile` interface listings, the settings table, and a `## Section: factory` beside
  `## Section: backlog` with the four fields; the
  `writing-auri-json` skill gains a `## factory` section with the four-field table from
  `docs/features/factory/design.md` § The binding, and `factory` in its feature-key list, description and Picks line.

Tests: `src/plugins/factory/contract.test.ts`, `decisionKey_JoinsFactoryAndSlug`: `decisionKey('retro', 'a-b')` is
`retro/a-b`; every decision store reads this key shape. The rest is types and data: `npm run typecheck` proves the
types, `plugin-types.test.ts` pins that the written schema file equals `auriFileSchema`, and
`src/plugins/manifests.test.ts` checks the manifest once task 09 registers it.

Done when: `npm run typecheck` passes; `grep -n "'factory'" src/contracts/contributions.ts`
shows the union member and the `FEATURE_KEYS` entry.

Commit: one commit for the group.

## Proof

Commit app 39f336a7, format a58cbfce · proof: diff read: every contract.ts name plan.md § App names lists, factoryManifest, FeatureKey/FEATURE_KEYS/AuriFile factory, schema FACTORY; typecheck passes; oxfmt fixed by a formatter-only commit · concerns: plan.md contract D says python3 <path> report, factory/design.md § The binding says <python> -X utf8 <script> report (06 follows the design doc); README coverage for factory id and settings lands with 09
