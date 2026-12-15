# Feature contributions — design

**Contents**

- **Intent** — what `auri.json` is for and what a good outcome looks like.
- **Terms** — feature, strategy, contribution, section, source.
- **The file** — where `auri.json` sits, how the app finds it, hot reload, validation.
- **The registry** — the `contributions` plugin: its main export, its slot, its problems.
- **Picking a strategy** — single-strategy features, merged features, the workflows on/off list, the setting paths.
- **Section: workflows** — the declarative workflow schema, its trigger rules, actions and templates, and the Large example.
- **Section: planFormat** — the plan reader's knobs.
- **Section: retro** — the auto-retro command, folder and triggers.
- **Section: backlog** — follow-up homes, file name, the assistant.
- **Section: factory** — the report script, the apply message and its folder.
- **Section: docs** — global folders, the wiki main page, skill link prefixes.
- **Section: liveView** — the playtest command patterns and the crop probe.
- **Section: labels** — the doc-trial script Labels mode runs.
- **Section: checks** — the check commands a worker's stop gate reads, and the test files.
- **The Checklist flow** — the engine default, the edit gate, and how `set_workflow_step` lists its steps.
- **Names and types** — every shared name as a TypeScript sketch.

## Intent

Any agent plugin can bind the app's generic features to its own skills, folders and conventions through one JSON file, `auri.json`, at its root. The app names no plugin, skill or personal folder: every such binding comes from a contribution. A feature with no contribution shows its empty state. This document is the contract: the file's schema, the registry that reads it, and the names every feature's code and the user's `wigley` plugin build against.

A good outcome:

- The user's four workflow levels, plan format, retro, backlog, factory, docs and live view run from the `wigley` plugin's `auri.json` exactly as they run today from code.
- A fresh user with no contributing plugin sees each feature's empty state, and no error.
- One bad `auri.json` shows one config problem naming its plugin. Every other plugin's contributions still load.

## Terms

- **Feature** — an app feature a contribution binds: `workflows`, `planFormat`, `retro`, `backlog`, `factory`, `docs`, `liveView`, `labels`, `checks`. Its **feature key** is its top-level key in `auri.json`.
- **Section** — the value under one feature key in one plugin's `auri.json`.
- **Source** — the agent plugin a section came from: its name, key, version and root folder.
- **Strategy** — one source's validated section for one feature. A feature lists its installed strategies.
- **Single-strategy feature** — a feature that runs one strategy at a time (`retro`, `backlog`, `factory`, `labels`), picked in Settings.
- **Merged feature** — a feature that runs every installed strategy together (`docs`, `liveView`, `checks`).
- **Workflow feature** — `workflows`: each declared workflow is switched on or off by itself.

## The file

### Where it sits

`auri.json` sits at an agent plugin's root, beside `.claude-plugin/plugin.json`. The user's file is `wigley-ai-marketplace/plugins/wigley/auri.json`. A plugin needs no other change to contribute: no manifest field names the file.

Each key at the top level is a feature key. The file also holds `"version"`, and may hold `"$schema"`:

```json
{
  "version": 1,
  "workflows": [],
  "planFormat": {},
  "retro": {},
  "backlog": {},
  "factory": {},
  "docs": {},
  "liveView": {},
  "labels": {},
  "checks": {}
}
```

- `version` is the contract version, `1`. A file with another version is a config problem, and none of its sections load.
- `$schema` is optional, and the app ignores its value. The app writes the file's JSON schema to `~/.config/wigley-ai-gui/plugins/_types/auri.schema.json` at start, beside the user-plugin types, and the `auri` plugin's skill on writing `auri.json` names that path.
- A key no registered feature reads is ignored and logged once per load, so a newer plugin works with an older app.

### How the app finds it

The registry builds the list of sources on each scan:

1. **Installed plugins.** `createHarnessFolders(...).installedPlugins()` (`src/shared/harness-folders.ts`) gives every install of every registered harness profile. Each install's `installDir` is a candidate root.
2. **The app's own plugin.** `agentPluginDir(appDir, paths)` gives `<app>/agent-plugin/`, the `auri` plugin the app passes to Claude Code with `--plugin-dir`. It is always a source, with the key `auri@app`.

Each root that holds an `auri.json` file is a source. The registry dedupes the list:

- Two candidates with the same real path are one source (two profiles that share a plugins folder).
- Two candidates with the same plugin name and different roots keep one: the app's own `agent-plugin/` beats an installed `auri`, and between installs the highest `version` wins, then the first in profile order. The registry logs each candidate it drops.

A source's **plugin name** is its key before `@` (`wigley` from `wigley@wigley-ai-marketplace`). It is the prefix Claude Code gives the plugin's skills, and it qualifies the plugin's workflow ids.

### Hot reload

The registry scans again, and re-runs every feature reader, when one of these changes:

- any registered profile's installed-plugins list (Claude Code: `<configDir>/plugins/installed_plugins.json`), through `services.files.watch`;
- any `auri.json` the last scan found, through the same watch;
- the `core.agentHarnesses` slot (a profile added or removed).

Changes settle for 300 ms before a scan. A scan that gives every feature the same strategies as before writes nothing.

### Validation

The registry parses the file and checks `version`. Each feature's reader validates its own section (The registry). A failure is a **contribution problem**:

- An unreadable file, a file that is not JSON, or a wrong `version`: one problem for the file, and no section of it loads.
- A section its reader refuses: one problem per refused section, naming the feature key and the reader's reasons. The plugin's other sections still load.

A refused section (a reader that throws counts as refusing), or a file that loads no sections (the file problems above), keeps serving the plugin's **last good** strategy for that key. A plugin's `auri.json` can run ahead of the installed app, using a trigger or predicate the running build does not read yet; dropping the section would stop every workflow the plugin declares until the app is updated.

- **Held**: the raw section a reader last accepted from that plugin, with the source it was read from, per feature key and plugin name. The registry holds it for the app run, apart from any registration, so a feature that stops and registers again (the workflow plugin switched off and on, a hot reload) still has it. An app that starts with a section it refuses serves nothing for it.
- **Served**: the held section is read again through the feature's current reader, and the result is served with the held source and the held section's label. When that reader refuses it too, the plugin serves nothing for the key.
- **Problem line**: a refused section's problem gets a last line `<plugin>: <key>: serving the last good copy` only when a last good strategy is served; a file problem's message is unchanged.
- **Ends**: when its plugin leaves the scan, or its file loads with the section left out.
- **Old root**: the held source keeps the `root` it was read from. After a plugin updates into a new install folder with a section the app refuses, a strategy that resolves files against `source.root` points at the old install.

Each problem is served as a config problem whose `file` is the full path of the `auri.json` and whose `message` starts with the plugin name: `wigley: workflows[2].stages[4].enter[0]: "from" names no stage or group: featureRn`. The title bar badge and toast show it as they show any config problem (`ConfigProblemsService`, Names and types). A fixed file clears its problems on the next scan.

## The registry

The registry is a built-in plugin, id `contributions`, in `src/plugins/contributions/`. It is a plugin, not core, because the core holds only what every plugin needs before it starts; a feature that reads contributions lists `contributions` in its `dependsOn.main`, and a page part that reads strategies lists it in `reads.page`. The registry names no feature: each feature plugin registers its own reader.

### Main export

```ts
contributionsMainKey = { id: 'contributions', process: 'main' }

interface ContributionsMainExports {
  registerFeature<V>(key: FeatureKey, reader: FeatureReader<V> & JsonSlot<V>): Disposable;
  strategies<V>(key: FeatureKey): readonly Strategy<V>[];
  onChanged(key: FeatureKey, listener: (strategies: readonly Strategy<unknown>[]) => void): Disposable;
  ready: Promise<void>;
}
```

- `registerFeature` throws on a key already registered. The registry runs the reader over every source's section for that key at once, and again on every scan.
- A reader gets the raw section and the source. It returns the validated value or its reasons. A reader is pure: it reads no file. A reader that needs a file under the plugin (the live-view probe) resolves the path against `source.root` and leaves the read to the feature.
- The value is JSON, because it travels in a slot. `JsonSlot<V>` makes the call compile only when `V` is JSON-safe; `V` is not bound to `JsonValue` itself, since an interface value such as `WorkflowDecl[]` does not extend that recursive type.
- `ready` resolves after the first scan settles. A feature reads `strategies` after `ready`, or hears `onChanged`.
- Dispose of the registration removes the feature's strategies from the slot and its problems from the served config. The registry keeps the feature's last good sections (Validation).

### Slot

```ts
contributionsFeaturesSlot: KeyedSlotKey<FeatureStrategies, 'main', 'contributions'>
  = { id: 'contributions.features', process: 'main', kind: 'keyed' }
```

Keyed by feature key. Each value lists the feature's strategies in source order: the app's own plugin first, then installs in profile order. A page part reads it to draw Settings choices, empty states and declared workflows.

### How a feature lists its installed strategies

`strategies(key)` in main, or `contributionsFeaturesSlot` keyed by `key` in either process. Each `Strategy` carries its `id` (the source's plugin name), its `label` (the section's `label`, else the plugin name), its `source` and its `value`.

## Picking a strategy

### Single-strategy features

`retro`, `backlog`, `factory` and `labels` each run one strategy at a time. Each owning plugin declares one setting, `strategy`, with default `''`:

| Feature | Setting path | Control kind |
|---|---|---|
| `retro` | `auto-retro.strategy` | `strategy:retro` |
| `backlog` | `backlog.strategy` | `strategy:backlog` |
| `factory` | `factory.strategy` | `strategy:factory` |
| `labels` | `labels.strategy` | `strategy:labels` |

`''` means automatic. `pickStrategy(strategies, setting)` (in the registry's `contract.ts`) resolves the pick:

- a setting that names an installed strategy picks it;
- `''` with exactly one strategy installed picks it;
- `''` with none installed → `{ kind: 'none' }`;
- `''` with two or more installed → `{ kind: 'choose', ids }`;
- a setting that names no installed strategy → `{ kind: 'missing', id }`.

Each result other than a pick shows the feature's empty state, worded for the case: no plugin binds the feature; pick one in Settings; the picked plugin is not installed. The feature runs nothing in its empty state. Auto-retro queues no retro, Backlog lists no home, Factory runs no report, and Labels runs no `doc-trial`.

The `contributions` page part registers one control kind per feature key in its slot, through `SettingsPageExports.addControlKind`, with the id `strategy:<featureKey>`. The control lists `Automatic` (`''`) and each installed strategy by label.

### Merged features

`docs`, `liveView` and `checks` run every installed strategy together: docs takes the union of every strategy's global folders and link prefixes, live view watches every strategy's command patterns, and checks concatenates every strategy's `commands` and `testFiles` in source order. They have no pick setting. Two strategies that map one link prefix to different plugins keep the first in source order, and the registry logs the clash.

### planFormat

`planFormat` is read per workflow: a workflow reads plans in its own plugin's `planFormat`. A plugin with no `planFormat` gets the plain-checklist defaults (Section: planFormat). It has no pick setting.

### Workflows

Every installed declared workflow is on unless the user switches it off. The `workflow` plugin declares:

| Setting path | Default | Control kind |
|---|---|---|
| `workflow.off` | `[]` | `strategy-list:workflows` |
| `workflow.autoStart` | `[]` | `json` |
| `workflow.layout` | `'default'` | `layout` |

- `workflow.off` lists qualified workflow ids (`wigley:large`). The `contributions` page part registers the `strategy-list:workflows` control kind: one row per declared workflow, each with an on/off switch.
- `workflow.autoStart` lists `{ workflow: string; seconds: number }` records. A listed workflow runs its stages' `auto` action after the countdown; `seconds` is at least 1. An unlisted workflow starts no countdown. It replaces `workflow-large.autoClearAndMake` and `workflow-large.autoStartSeconds`.
- `workflow.layout` is the one layout every declared workflow draws with, from `layouts/workflow/`.

## Section: workflows

`workflows` is an array of workflow declarations. The `workflow` plugin's reader validates each one, qualifies its id as `<plugin name>:<id>`, and calls the engine's `addWorkflow` with a main and a page workflow built from it. The engine keeps `MainWorkflow` and `PageWorkflow` as its internal seam; the declaration is the only public way to add a workflow.

### Workflow fields

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Unique in the plugin. Qualified as `<plugin name>:<id>`. |
| `label` | string | The workflow's word: `Small`. |
| `badge` | string | The row's letter: `S`. |
| `badgeColor` | string | A CSS color or theme token for the badge. Default `var(--wg-accent)`. |
| `order` | number | The lowest order's claim wins a skill two workflows claim. |
| `claims` | string[] | The skill names that start this workflow (`wigley:small`). |
| `flagsUnclaimedWork` | `true` | While this workflow is on, a live turn with agent work that ends on the Checklist flow shows the session's `No workflow` tag: the plugin expects every working session to claim one of its workflows. Left out: no tag. |
| `groups` | object | Named stage lists for `from`: `{ "featureRun": ["explore", …] }`. |
| `counters` | object | Counters the engine keeps for the flow (Counters). |
| `fixCycles` | object | The run log's fix cycles: `{ "counter": "fix" }` or `{ "planCounter": "reviewRounds" }`. Left out: 0. |
| `sidePane` | object | `{ "kind": "checklist" \| "plan", "title": "Plan" }`. |
| `actions` | object | Actions by action id (Actions). |
| `stages` | array | Stage declarations in stage order (Stage fields). |

Every skill in `claims` appears in exactly one stage's `skill` trigger: that trigger is where the claim enters, so it carries no `when`, and a `from` only when it lists the workflow's first stage (the first stage whose `enter` holds a `skill` trigger) and each stage that `finishes`, by id or through a group, so a re-claim from a finishing stage starts a new run. A group name equal to a stage id is refused.

### Stage fields

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Unique in the workflow. |
| `label` | string | The step's word: `Make`. |
| `step` | string | The value `set_workflow_step` names this stage by. Left out, no report enters it. |
| `inStepper` | boolean | Default `true`. |
| `slot` | string | Stages that share a slot take one place in the stepper. `land` is reserved for a run's closing stages: a trigger into a `land`-slot stage records the stage it came from, as a `finishes` stage does, and one `land`-slot stage entered from another keeps the first's, so a `reopens` stage entered through `land` returns to the stage before it. |
| `status` | string | `busy` (running while busy, else paused), `finishing` (running while busy, else done), `ready`, `none`. |
| `finishes` | boolean | Entering it finishes the run and writes the run log line. |
| `reopens` | boolean | A finishing stage only: a `planChanged` while the flow is here and busy returns the flow to the stage it entered this one from. |
| `records` | string[] | Plan counters to snapshot when the flow enters this stage, for `counterRose`. A reopen does not snapshot. |
| `enter` | array | Triggers, in order (Triggers). |
| `progress` | template | What follows the status text and the stepper label: `" {plan.build}"`. |
| `chipProgress` | template | What follows the word on the row chip. Default: `progress`. |
| `detail` | template[] | The side pane's detail parts, joined by ` · `. |
| `rowActivity` | object | `{ "word", "tone", "emphasis"? }`, shown while the stage waits and the flow is not busy. |
| `unseenActivity` | object | The same shape, shown in place of a finished turn's done until the user views the session. |
| `actions` | string[] | Action ids in order, the main action first. |
| `auto` | string | An action id the countdown runs on entry, when `workflow.autoStart` lists the workflow. |
| `review` | object | Holds a worker at this stage for its manager's review (Review). |

Every activity takes rank `STAGE_ACTIVITY_RANK` (15). `tone` is a sessions `ActivityTone`, and `emphasis` is `raised` or `urgent`.

#### Review

A stage's `review` holds a worker there until its manager decides, while the worker has a reviewing presenter route
(`docs/features/workflow/design.md` § Review hold). The engine names no plan: the declaration supplies every word.

```json
"review": {
  "heldActivity": { "word": "plan approval", "tone": "idle" },
  "revisingWord": "revising",
  "subject": "{plan.file}",
  "approve": ["clearAndMake", "makeInNewSession"],
  "sendBacks": 2
}
```

| Field | Type | Meaning |
|---|---|---|
| `heldActivity` | object | The row tag while held, an `ActivityDecl`, also the word the strip reads (`Make · plan approval`). Required. |
| `revisingWord` | string | The row tag and strip word while the manager has sent the worker back. Required. |
| `subject` | template | What the review is of, rendered when the hold starts and sent with the hand-off; `{plan.file}` and `{plan}` are allowed. Left out: no subject, and send-backs count against one empty subject. |
| `approve` | string[] | Action ids the manager may approve with, the default first. Required. |
| `sendBacks` | number | How many times the manager may send one subject back. A whole number of at least 0. Required. |

The reader refuses the section with one reason starting at `[i].stages[j].review`:

- `review` or `heldActivity` is not an object, or `heldActivity` has a bad shape (the activity check's own reason)
- `revisingWord` is not a non-empty string
- `subject` is not a string, or names an unknown variable
- `approve` is not a non-empty array of action ids
- an `approve` id names no action of the workflow, is not listed in the stage's own `actions`, or is an `openPlan` action (an approval runs through main, so it must be a `send`, `clearAndSend`, `launch` or `event` action)
- `sendBacks` is not a whole number of at least 0

### Triggers

A trigger is one of four kinds. Each kind takes the optional `from` and `when`:

```ts
{ "skill": "wigley:make", "from"?: [...], "when"?: [...], "clearsPlan"?: true, "planFromArgs"?: true }
{ "step": "fix",          "from"?: [...], "when"?: [...] }
{ "event": "planGone",    "from"?: [...], "when"?: [...], "clearsPlan"?: true }
{ "tool": "ask_round",    "from"?: [...], "when"?: [...] }
```

- `from` lists stage ids and group names. The trigger matches only while the flow is in one of them. Left out: any stage.
- `when` lists predicates. All must hold.
- `clearsPlan` drops the flow's plan folder and progress when the trigger matches.
- `planFromArgs` takes the plan folder from the skill's argument, when it names a plan file or a plan folder as `planFormat` defines them.
- A `tool` trigger matches the main agent's call of one of the app's own tools, by its bare name; it takes no `clearsPlan` and no `planFromArgs`. A `fileWritten` event and a `tool` trigger match only the main agent's own fact, never a subagent's, and never while a step the agent reported this turn holds; a `fileWritten` event also matches only a write inside one of the session's work folders (its project folder, its clone's linked worktrees, and every clone of the pool that holds the project folder), so a scratchpad write matches nothing.

The engine folds a signal in today's order: the running state, the claim, the checklist, the counters and plan bookkeeping, then the stage triggers. Stages are tried in array order and each stage's triggers in order; the first match wins.

Three rules make re-entry predictable:

- A `skill` trigger matches while the flow is already in its stage. This re-enters the stage, and its `clearsPlan` applies again. It replaces every level's "own skill → first stage" rule.
- A `step` or `event` trigger does not match while the flow is already in its stage, so it never blocks a later stage's trigger.
- A claim from another workflow enters the stage whose `skill` trigger names the claimed skill. A claim from a stage that `finishes` starts a new run. The flow's checklist empties on every claim.

Events:

| Event | From |
|---|---|
| `turnEnded` | the engine, on every main-agent turn end |
| `planChanged` | the plan capability, when the read plan changes |
| `planGone` | the plan capability, when the plan folder holds no plan file |
| `fileWritten` | the engine, on the main agent's file write inside one of the session's work folders |
| any other name | an action of kind `event`, or a `launch` action's `then` |

Predicates:

| Predicate | Holds when |
|---|---|
| `idle` | no turn and no subagent runs |
| `busy` | a turn or a subagent runs |
| `planRead` | the plan was read at least once |
| `planHasTasks` | the read plan has at least one box |
| `planOpen` | the read plan has an open box |
| `planStarted` | the read plan has a ticked box |
| `{ "counterRose": "<plan counter>" }` | the plan counter is above its snapshot from the last stage that `records` it |
| `{ "not": <predicate> }` | its predicate does not hold |

Every plan predicate is false until the plan is read; only `idle` and `busy` hold without one. A `not` is an object with the one key `not`, nests, and inverts its predicate as it stands, so `{ "not": "planStarted" }` holds while the plan is unread.

### Counters

`counters` maps a name to `{ "counts": "<stage id>", "resetOn": "claim" }`. The counter adds one each time the flow enters the stage from another stage, and goes to 0 when a claimed skill's `skill` trigger enters its stage; a claimed skill loaded again outside that trigger's `from` keeps the count. Medium's fix cycles are `{ "fix": { "counts": "fix", "resetOn": "claim" } }`.

### Actions

```ts
{ "kind": "send" | "clearAndSend" | "launch" | "openPlan" | "event",
  "label": "Clear & make",
  "text"?: "/wigley:make {plan}",   // send, clearAndSend, launch
  "event"?: "dismissed",            // event
  "then"?: "handedOff",             // launch: the event the flow takes once the launch resolves
  "keyOnly"?: true,
  "risky"?: true,
  "key"?: "<Leader>wn",
  "available"?: [predicates],
  "enabled"?: [predicates] }
```

- `send` sends `text` to the session. `clearAndSend` clears it first. `launch` starts a new session in the flow's project and profile with `text`, headless as the source session is. `openPlan` opens the plan file in Docs mode. `event` folds the named event into the flow.
- `available` decides whether the action shows; `enabled` decides whether a shown action runs. Left out: always. The countdown's Cancel action is built in and shows while a countdown runs.
- The engine registers each action as a runtime command through `api.commands.register`, under the short id `actionCommandShortId(workflowId, actionId)`, for example `workflow.wigley-large-clearAndMake`. Its declaration takes the action's `label`, `group: 'workflow'`, `runsIn: 'page'`, `targets: true` and `risky`.
- `key` binds the command through `api.keys.bind` with scope `any`. The user's `keymap.json` overrides it as usual. `<Leader>ww` stays the engine's `workflow.mainAction`.

### Templates

A template is a string with `{variable}` slots:

| Variable | Value |
|---|---|
| `{plan}` | the plan folder's full path |
| `{plan.file}` | the plan file's full path: the plan folder joined with the `planFormat` file name. Only a review's `subject` takes it |
| `{plan.title}` | the plan's title |
| `{plan.checked}`, `{plan.total}` | ticked and total boxes |
| `{plan.build}` | `<checked>/<total>` over every box but the verification task |
| `{plan.wave}` | the first group with an open box |
| `{plan.counter.<name>}` | a `planFormat` counter |
| `{counter.<name>}` | a workflow counter |
| `{checklist}` | `<checked>/<total>` of the session's list |
| `{base.needYou}` | the session's base's `needYou` count, which its setter keeps (`docs/features/workflow/design.md` § Base flows) |

Every `{plan.…}` variable is empty until the plan is read, `{checklist}` until the session's list holds an item, and `{base.needYou}` while the session has no base; a `0/0` count is empty. A template whose every variable is empty, null or 0 renders `''`. A `detail` part that renders `''` is left out. A command `text` with an empty `{plan}` does not run, and the engine logs `no plan to make`. `{plan}` is allowed only in an action's `text` and a review's `subject`, and `{plan.file}` only in a review's `subject`; the reader refuses either elsewhere (`{plan.file} is only for a review's subject`).

### Example: the user's workflows

These four declarations are the user's workflows as today's level plugins run them, read from their stage files. The
`wigley` plugin's `auri.json` holds them and is their truth; the app's sample,
`src/plugins/workflow/declared/fixtures/sample-auri.json`, is a fixture copy of its `workflows` and `planFormat`, changed
with it. Small, Medium and Spike follow one shape. Small:

```json
{
  "id": "small", "label": "Small", "badge": "S", "badgeColor": "var(--wg-status-info)", "order": 10,
  "claims": ["wigley:small"],
  "sidePane": { "kind": "checklist", "title": "Checklist" },
  "stages": [
    { "id": "scope", "label": "Explore", "status": "busy", "enter": [{ "skill": "wigley:small" }] },
    { "id": "build", "label": "Make", "step": "make", "status": "busy", "progress": " {checklist}",
      "enter": [{ "step": "make" }] },
    { "id": "check", "label": "Review", "step": "review", "status": "busy", "enter": [{ "step": "review" }] },
    { "id": "land", "label": "Close", "step": "close", "slot": "land", "status": "busy", "enter": [{ "step": "close" }] },
    { "id": "done", "label": "Close", "step": "done", "slot": "land", "status": "finishing", "finishes": true,
      "enter": [{ "step": "done" }] },
    { "id": "answered", "label": "Answered", "step": "answered", "inStepper": false, "status": "none",
      "finishes": true, "unseenActivity": { "word": "answered", "tone": "success" },
      "enter": [{ "step": "answered" }] }
  ]
}
```

Medium adds its counter, and its fix stage shows it:

```json
{
  "id": "medium", "label": "Medium", "badge": "M", "badgeColor": "var(--wg-accent)", "order": 20,
  "claims": ["wigley:medium"],
  "counters": { "fix": { "counts": "fix", "resetOn": "claim" } },
  "fixCycles": { "counter": "fix" },
  "sidePane": { "kind": "checklist", "title": "Checklist" },
  "stages": [
    { "id": "interview", "label": "Interview", "status": "busy", "enter": [{ "skill": "wigley:medium" }] },
    { "id": "build", "label": "Make", "step": "make", "status": "busy", "progress": " {checklist}",
      "enter": [{ "step": "make" }] },
    { "id": "review", "label": "Review", "step": "review", "status": "busy", "enter": [{ "step": "review" }] },
    { "id": "fix", "label": "Fix", "step": "fix", "status": "busy", "progress": " · cycle {counter.fix}",
      "enter": [{ "step": "fix" }] },
    { "id": "land", "label": "Close", "step": "close", "slot": "land", "status": "busy", "enter": [{ "step": "close" }] },
    { "id": "done", "label": "Close", "step": "done", "slot": "land", "status": "finishing", "finishes": true,
      "enter": [{ "step": "done" }] }
  ]
}
```

Spike's interview takes both triggers, so a new ask returns the flow to it:

```json
{
  "id": "spike", "label": "Spike", "badge": "X", "badgeColor": "var(--wg-fg-secondary)", "order": 40,
  "claims": ["wigley:spike"],
  "sidePane": { "kind": "checklist", "title": "Checklist" },
  "stages": [
    { "id": "interview", "label": "Interview", "step": "interview", "status": "busy",
      "enter": [{ "skill": "wigley:spike" }, { "step": "interview" }] },
    { "id": "build", "label": "Make", "step": "make", "status": "busy", "progress": " {checklist}",
      "enter": [{ "step": "make" }] },
    { "id": "check", "label": "Review", "step": "review", "status": "busy", "enter": [{ "step": "review" }] },
    { "id": "land", "label": "Close", "step": "close", "slot": "land", "status": "busy", "enter": [{ "step": "close" }] },
    { "id": "done", "label": "Close", "step": "done", "slot": "land", "status": "finishing", "finishes": true,
      "enter": [{ "step": "done" }] }
  ]
}
```

Large uses every part of the schema:

```json
{
  "id": "large", "label": "Large", "badge": "L", "badgeColor": "var(--wg-status-warning)", "order": 30,
  "claims": ["wigley:feature", "wigley:feature-primer", "wigley:make"],
  "groups": { "featureRun": ["explore", "interview", "plan", "coldRead", "planReady"] },
  "fixCycles": { "planCounter": "reviewRounds" },
  "sidePane": { "kind": "plan", "title": "Plan" },
  "actions": {
    "clearAndMake": { "kind": "clearAndSend", "label": "Clear & make", "text": "/wigley:make {plan}",
                      "risky": true, "enabled": ["idle"] },
    "makeInNewSession": { "kind": "launch", "label": "Make in new session", "text": "/wigley:make {plan}",
                          "then": "handedOff", "key": "<Leader>wn" },
    "resumeMake": { "kind": "clearAndSend", "label": "Resume make", "text": "/wigley:make {plan}",
                    "risky": true, "keyOnly": true, "available": ["idle", "planOpen"], "enabled": ["idle"],
                    "key": "<Leader>wr" },
    "openPlan": { "kind": "openPlan", "label": "Open plan", "keyOnly": true, "key": "<Leader>wo" },
    "retro": { "kind": "send", "label": "Retro", "text": "/wigley:retro", "enabled": ["idle"], "key": "<Leader>wt" },
    "dismiss": { "kind": "event", "label": "Dismiss", "event": "dismissed", "keyOnly": true, "key": "<Leader>wd" }
  },
  "stages": [
    { "id": "idle", "label": "Idle", "inStepper": false, "status": "none",
      "enter": [{ "event": "handedOff", "clearsPlan": true },
                { "event": "dismissed", "from": ["closed"], "clearsPlan": true }] },
    { "id": "primer", "label": "Primer", "slot": "start", "status": "busy",
      "enter": [{ "skill": "wigley:feature-primer", "clearsPlan": true }] },
    { "id": "explore", "label": "Explore", "step": "explore", "slot": "start", "status": "busy",
      "detail": ["{plan.title}"], "actions": ["openPlan"],
      "enter": [{ "skill": "wigley:feature", "clearsPlan": true }, { "step": "explore", "from": ["featureRun"] }] },
    { "id": "interview", "label": "Interview", "step": "interview", "status": "busy",
      "detail": ["{plan.title}"], "actions": ["openPlan"],
      "enter": [{ "step": "interview", "from": ["featureRun"] }] },
    { "id": "plan", "label": "Plan", "step": "plan", "status": "busy",
      "detail": ["{plan.title}"], "actions": ["openPlan"],
      "enter": [{ "step": "plan", "from": ["featureRun"] }] },
    { "id": "coldRead", "label": "Cold read", "step": "cold_read", "status": "busy",
      "detail": ["{plan.title}"], "actions": ["openPlan"],
      "enter": [{ "step": "cold_read", "from": ["featureRun"] }] },
    { "id": "planReady", "label": "Make", "slot": "make", "status": "ready",
      "detail": ["{plan.title}", "{plan.total} tasks"],
      "rowActivity": { "word": "ready to make", "tone": "attention", "emphasis": "raised" },
      "actions": ["clearAndMake", "makeInNewSession", "openPlan"], "auto": "clearAndMake",
      "enter": [{ "event": "turnEnded", "from": ["featureRun"], "when": ["idle", "planHasTasks", { "not": "planStarted" }] },
                { "event": "planChanged", "from": ["featureRun"], "when": ["idle", "planHasTasks", { "not": "planStarted" }] }] },
    { "id": "make", "label": "Make", "slot": "make", "status": "busy",
      "records": ["reviewRounds"], "progress": " {plan.build}",
      "detail": ["{plan.build}", "wave {plan.wave}", "{plan.title}"], "actions": ["resumeMake", "openPlan"],
      "enter": [{ "skill": "wigley:make", "planFromArgs": true },
                { "event": "turnEnded", "from": ["featureRun"], "when": ["planStarted"] },
                { "event": "planChanged", "from": ["featureRun"], "when": ["planStarted"] }] },
    { "id": "review", "label": "Review", "status": "busy", "progress": " · round {plan.counter.reviewRounds}",
      "detail": ["round {plan.counter.reviewRounds}", "{plan.checked}/{plan.total}", "{plan.title}"],
      "actions": ["resumeMake", "openPlan"],
      "enter": [{ "skill": "wigley:review", "from": ["make", "fix"] },
                { "event": "planChanged", "from": ["make"], "when": [{ "counterRose": "reviewRounds" }] }] },
    { "id": "fix", "label": "Fix", "step": "fix", "status": "busy", "progress": " · cycle {plan.counter.reviewRounds}",
      "detail": ["cycle {plan.counter.reviewRounds}", "{plan.checked}/{plan.total}", "{plan.title}"],
      "actions": ["resumeMake", "openPlan"], "enter": [{ "step": "fix", "from": ["make", "review"] }] },
    { "id": "closed", "label": "Close", "status": "finishing", "finishes": true, "reopens": true,
      "progress": " · {plan.checked}/{plan.total}", "detail": ["{plan.title} · done"],
      "rowActivity": { "word": "closed", "tone": "success", "emphasis": "raised" },
      "actions": ["retro", "dismiss"],
      "enter": [{ "event": "planGone", "from": ["make", "review", "fix"], "when": ["planRead"] }] }
  ]
}
```

Plan ready waits only on a plan nothing has started, and a feature-run flow whose plan shows a ticked box enters make: a flow knocked back into the feature run while its plan was being made returns to make on its next plan read or turn end, rather than holding a started plan for approval again.

`openPlan` is `keyOnly`, so a stage that lists it draws no button for it; its key opens the plan in every listed
stage. The closed stage leaves it out, as today. The sample's fixture tests pin every label, detail and action list;
a change to one changes the sample, this example and the `wigley` plugin's `auri.json` together.

### The plan capability

A workflow gets the plan capability (`usesPlan`) when any of these appears in its declaration: `sidePane.kind` `plan`;
a trigger with `clearsPlan` or `planFromArgs`, or an `event` trigger on `planChanged` or `planGone`; a plan predicate
(`planRead`, `planHasTasks`, `planOpen`, `planStarted`, `counterRose`, or a `not` of one) in any `when`, `available` or `enabled`; a stage with
`records`; `fixCycles.planCounter`; an `openPlan` action; a template holding `{plan}` or `{plan.…}`. It lives in the `workflow` plugin, in `src/plugins/workflow/plan/`. It is generic code, and its only parameter is the workflow's `planFormat`. It owns:

- the plan folder: from a write of a plan file (`planFormat.folder` + `planFormat.file`), from a `planFromArgs` skill argument, and from reports through `set_workflow_plan` and `<endpoint dir>/plan-runs/<row id>.json`; cleared by `clearsPlan`;
- the plan watch over every git-worktree copy of the folder (`plan-watch.ts` and `plan-copies.ts`, in `src/plugins/workflow/plan/`);
- the reader `readPlan(text, taskDocs, format)` (`read-plan.ts`), which takes the format as a parameter;
- the `planChanged` and `planGone` events, the `records` snapshots, and the `reopens` rule;
- the plan side pane, grouped by `planFormat.groupHeading`, with a task drawn as running while its task document's status is `taskDocs.running`.

`set_workflow_plan` is contributed only while some enabled workflow uses the plan capability.

## Section: planFormat

Every knob is optional. Left out, the reader reads a plain checklist: every box in the file, no groups, the title from the first `# ` heading.

| Knob | Meaning |
|---|---|
| `folder` | Glob for a plan folder's name: `plan-*`. A write of `<folder>/<file>`, or a `planFromArgs` argument naming that folder or file, sets the plan. Default: no plan from writes or arguments, reports only. |
| `file` | The plan file in the folder. Default `plan.md`. |
| `tasksSection` | The H2 heading whose boxes count, exact text: `## Tasks`. Default: the whole file. |
| `groupHeading` | `{ "pattern": "^### Wave (\\d+)$", "title": "Wave {1}" }`. A heading matching `pattern` starts a group; capture 1 is the group number for `{plan.wave}`. Boxes before any group go under `Tasks`. |
| `titleSuffix` | Text dropped from the end of the title: ` — plan`. |
| `counters` | Named counts of list lines: `{ "reviewRounds": { "section": "## Run log", "heading": "### Review rounds", "itemPrefix": "- " } }`. |
| `taskDocs` | `{ "link": "bareMd", "statusField": "Status", "statusLines": 15, "statuses": ["not started", "in progress", "done"], "running": "in progress" }`. A task's document is its first link target when that target is a bare `*.md` in the plan folder. Its status is the first `Status:` or `**Status:**` line in its first `statusLines` lines outside fences. `statuses` ranks the statuses, lowest first, for the worktree-copy rule. |
| `verificationTask` | `{ "lastTaskDocLacking": "Rung" }`. The last box whose task document was read and has no `Rung:` or `Rung (…):` field is the verification task. `{plan.build}` leaves it out. |

Fenced code never counts, and `read-plan.ts` holds the checkbox and link-stripping rules.

The user's:

```json
"planFormat": {
  "folder": "plan-*",
  "file": "plan.md",
  "tasksSection": "## Tasks",
  "groupHeading": { "pattern": "^### Wave (\\d+)", "title": "Wave {1}" },
  "titleSuffix": " — plan",
  "counters": { "reviewRounds": { "section": "## Run log", "heading": "### Review rounds", "itemPrefix": "- " } },
  "taskDocs": { "link": "bareMd", "statusField": "Status", "statusLines": 15,
                "statuses": ["not started", "in progress", "done"], "running": "in progress" },
  "verificationTask": { "lastTaskDocLacking": "Rung" }
}
```

## Section: retro

| Field | Meaning |
|---|---|
| `label` | The Settings choice's text. Default: the plugin name. |
| `command` | The retro row's first message. `{sessions}` is the host session ids of every conversation the run reads, joined by spaces. `{request}`, optional, at most once and after `{sessions}`: the absolute path of a JSON file the app writes for each run, in double quotes, holding each session's range, trigger, note, manager and mailbox messages; the file is deleted when the run closes, when its launch fails, when its item is dropped, and by the sweep at start of every file but the running run's. |
| `folder` | The folder each retro row runs in. `~` is the home folder. |
| `on` | Which triggers queue a retro, one or more of: `close` (a user close after a sent message), `clear` (a `/clear` after a sent message), `managerCompaction` (a manager session compacts), `asked` (a session runs `auto-retro.retroNow`). |

A row whose first message starts with the command's text before `{sessions}` is a retro row and queues no retro, as `opensWithRetroCommand` does today. `auto-retro.folder` is removed: the folder comes from the strategy.

```json
"retro": { "command": "/wigley:retro auto {sessions} --request {request}", "folder": "~/wigley-agents", "on": ["close", "clear", "managerCompaction", "asked"] }
```

## Section: backlog

| Field | Meaning |
|---|---|
| `label` | The Settings choice's text. |
| `homes` | Folder templates for a repo's features home, in order: `{repo}` is the repo's clone root, `{name}` its origin repo name. The first that exists is the home. |
| `file` | The follow-ups file in a home: `followups.md`. |
| `areaFolder` | A folder in a home holding per-area follow-up files: `followups`. Optional. |
| `assistant` | `{ "instructions": "…" }` added after the Backlog assistant's own instructions. Optional. |

The follow-up file format is documented once, in the `auri` plugin's backlog skill, and the assistant's own instructions point at that skill. The docs index reads `homes`, `file` and `areaFolder` from the contributions file (Section: docs).

```json
"backlog": {
  "homes": ["{repo}/docs/features", "~/wigley-features/{name}"],
  "file": "followups.md",
  "areaFolder": "followups"
}
```

## Section: factory

| Field | Meaning |
|---|---|
| `label` | The Settings choice's text. Default: the plugin name. |
| `report` | The report script, relative to the plugin's root. The app runs it with Python as `<python> -X utf8 <script> report`; it needs no shebang or exec bit. |
| `apply` | The apply session's first message. `{decisions}` appears once and is replaced by the decisions file's absolute path. |
| `folder` | The apply session's working folder. `~` is the home folder. |

The report's JSON, the decisions file and the `report_factory_step` tool are the Factory feature's contracts (`docs/features/factory/design.md`).

```json
"factory": {
  "report": "scripts/factory/report.py",
  "apply": "/wigley:factory apply {decisions}",
  "folder": "~/Documents/ai"
}
```

## Section: docs

| Field | Meaning |
|---|---|
| `globalFolders` | `[{ "path", "referenceFiles"?, "subfolders"?, "skip"? }]`. The index walks `path`'s top level as instructions, `referenceFiles` as reference, each of `subfolders` in full, and leaves out `skip`. A global folder is also a create place for instructions. |
| `wikiMain` | The wiki's main page. The first strategy in source order that names one wins. |
| `linkPrefixes` | `{ "wigley:": "wigley@wigley-ai-marketplace" }`. A wiki link `wigley:<skill>` resolves to the skill of that name in the install with that plugin key. |

The docs index script moves into the app at `agent-plugin/scripts/docs-index/`, and docs finds it through `agentPluginDir`. `docs.scriptPath` still overrides it. The script reads no personal folder: docs writes `contributions.json` in its plugin data folder (`api.data`) with the merged docs strategies and the picked backlog strategy, and passes its full path as `--contributions <file>` on every run. The index file and its config keep their paths under `~/.agents/wigley-docs/`.

```json
"docs": {
  "globalFolders": [{ "path": "~/wigley-agents", "referenceFiles": ["decisions.md"],
                      "subfolders": ["learning", "wiki"], "skip": ["archive", "learning/archive"] }],
  "wikiMain": "~/wigley-agents/wiki/Main.md",
  "linkPrefixes": { "wigley:": "wigley@wigley-ai-marketplace" }
}
```

## Section: liveView

| Field | Meaning |
|---|---|
| `open` | Command patterns whose successful Bash call opens the session's Live view. |
| `close` | Command patterns whose successful Bash call closes it. |
| `probe` | `{ "file": "<path from the plugin root>", "entry": "<C# entry>", "runner": "unityScript" }`. Optional. Crops an opened view to the Game View. |

A command pattern is `{ "program", "words", "valueFlags"?, "projectPathFlag"?, "projectPathVariable"? }`:

- `program` matches the base name of a segment's first word; `python` before it is skipped for a `*.py` program.
- `words` must follow, in order, once flags and their values are skipped. `valueFlags` names the flags that take a value.
- `projectPathFlag` and `projectPathVariable` give the project folder, read as `playtest-command.ts` reads it today.

`runner: "unityScript"` runs the file with `unity command script run` (`run_script` below com.unity.pipeline 0.9), as `game-view-probe.ts` does. A missing probe file reads as no probe, and the view streams the whole editor window. The first strategy with a probe wins.

The user's, as today's `playtest-command.ts` reads the commands. `<unity flags>` stands for `["--timeout", "--port",
"--pid", "--instance", "--runtime", "--runtime-path", "--detail", "--query", "--tag"]`, written out in full in the
file (so the block below is not literal JSON):

```
"liveView": {
  "open": [
    { "program": "unity", "words": ["command", "editor.playmode", "start"], "valueFlags": <unity flags>,
      "projectPathFlag": "--project-path", "projectPathVariable": "UNITY_PROJECT_PATH" },
    { "program": "unity", "words": ["command", "editor_play"], "valueFlags": <unity flags>,
      "projectPathFlag": "--project-path", "projectPathVariable": "UNITY_PROJECT_PATH" },
    { "program": "capture.py", "words": ["start"], "valueFlags": ["--fps", "--backend"],
      "projectPathFlag": "--project-path" }
  ],
  "close": [
    { "program": "unity", "words": ["command", "editor.playmode", "stop"], "valueFlags": <unity flags>,
      "projectPathFlag": "--project-path", "projectPathVariable": "UNITY_PROJECT_PATH" },
    { "program": "unity", "words": ["command", "editor_stop"], "valueFlags": <unity flags>,
      "projectPathFlag": "--project-path", "projectPathVariable": "UNITY_PROJECT_PATH" }
  ],
  "probe": { "file": "skills/unity-playtest/unity/WigleyCapture.cs", "entry": "Wigley.WigleyCapture.Run",
             "runner": "unityScript" }
}
```

`capture.py stop` has no close row: today it does not close the view. The project folder falls back to the line's
`cd` folder only for a pattern with `projectPathVariable`. Task 10 of shareable-app holds the same table, and its
tests pin it.

## Section: labels

| Field | Meaning |
|---|---|
| `script` | The `doc-trial` Python script Labels mode runs: a path from `/`, `~` or a drive letter. A relative path or a bare program name is refused. |

The reader keeps `script` as written, and Labels' main part expands `~` against the home folder. The app runs it with Python (`<python> -X utf8 <script> <args>`), with no shell, and reads only its JSON replies, each checked against its `schema` string (`docs/features/grader-labels/design.md`). The app opens no suite or label file itself. It watches only the folders the `labels criteria` reply names in `watch`.

```json
"labels": { "script": "~/wigley-agents/tools/doc-trial/doc-trial" }
```

## Section: checks

The commands a manager's worker runs to check its work, and its test files. The `checks` plugin reads the section and records each session's check runs; the managers plugin's worker stop gate and a worker's stop event read the result (`docs/features/worker-stop-gates/design.md`). The `writing-auri-json` skill holds the field table and an example.

| Field | Meaning |
|---|---|
| `commands` | Check commands: each a command pattern plus `kind`, and `repo`, `paths` and `whole` when set. |
| `testFiles` | Test files: each `{ repo?, files, skipMarkers }`. |

The reader fills a missing `commands` or `testFiles` with `[]` and each command's `valueFlags` with `[]`. It drops `projectPathFlag` and `projectPathVariable`, which a check never reads.

## The Checklist flow

Every app session keeps a task list. The engine ships one built-in workflow, `CHECKLIST_WORKFLOW`, declared in the same `WorkflowDecl` shape as a contribution, with the id `checklist`:

- one stage, `work`, label `Checklist`, `status: "busy"`, `progress: " {checklist}"`, no `step`;
- `claims: []`, and an `order` above every declared workflow's;
- `sidePane: { "kind": "checklist", "title": "Checklist" }`.

`newFlow` starts every flow on it. A declared workflow's claimed skill replaces it as any other claim does; `movedUpFrom` stays null for a move up from the Checklist flow. The flow's `unclaimedWork` means: a live turn with agent work ended while the flow was on the Checklist flow and a registered workflow sets `flagsUnclaimedWork`; with none, a working session on the Checklist flow is never tagged. A saved flow on a retired level id (`workflow-spike`, `workflow-small`, `workflow-medium`, `workflow-large`, the ids from before declared workflows) opens on the Checklist flow with its checklist: no plugin can hold those ids. A flow saved on any other workflow keeps it, stage and run included, whether or not anything registers it at open, so a plugin whose `workflows` section is refused this launch, a plugin briefly uninstalled, a workflow switched off or one added late loses no run. The retired-id remap is a one-release bridge.

The agent writes its list with `intake task` in the shell, into the session's ledger under `WIGLEY_SESSION_ROW`; no tool reports it. The workflow engine watches the ledger and reads it with `intake task show --json`. The `auri` plugin's checklist hook asks the app, over the relay's hook protocol, whether the session's row reported a checklist: the engine answers from the flow's `checklistReported` field, which a live `tasksChanged` signal sets and every claim and a `/clear` unset, or from a read plan, which is the list in a plan run. A ledger read folds whatever the flow's workflow id, a workflow not registered (switched off, uninstalled, not loaded yet) included, so the gate never sticks shut. The hook denies an edit until then, reminds the agent at the end of a working turn that left the list unchanged while items are open, naming the item in progress, and shows the step and the list again after a compaction; a workflow with `tracksChecklist: false` turns all three off. It recognises an app session by `WIGLEY_SESSION_ROW`.

`set_workflow_step` lists the union of the `step` values of every enabled declared workflow, each once, in workflow order then stage order. The Checklist flow adds none. With no enabled workflow declaring a step, no step tool is contributed. The engine contributes the tool again whenever a workflow is added, removed, switched on or switched off. A step the flow's own workflow does not declare succeeds with text saying so, as today. The tool's description names no plugin: "Set this session's step in its workflow, so the app shows it."

## Names and types

Sketches only: names, fields and signatures. `JsonValue` is defined in `src/contracts/contributions.ts`.

### The agent plugin (`src/shared/agent-plugin.ts`)

```ts
export const AGENT_PLUGIN_NAME = 'auri';
export const AGENT_SERVER_NAME = 'auri';
export const AGENT_PLUGIN_FOLDER = 'agent-plugin';
export const APP_PLUGIN_KEY = 'auri@app';
export const CONTRIBUTIONS_FILE = 'auri.json';
export const CONTRIBUTIONS_VERSION = 1;
// `mcp__plugin_<plugin>_<server>__<tool>`
export function claudePluginToolName(plugin: string, server: string, tool: string): string;
// <appDir>/agent-plugin
export function agentPluginDir(appDir: string, paths: Paths): string;
```

`RELAY_SERVER_NAME` (`src/shared/platform.ts`) becomes `AGENT_SERVER_NAME`, and `CLAUDE_PERMISSION_TOOL` becomes `claudePluginToolName(AGENT_PLUGIN_NAME, AGENT_SERVER_NAME, PERMISSION_TOOL_NAME)`.

### The file (`src/contracts/contributions.ts`)

```ts
type FeatureKey = 'workflows' | 'planFormat' | 'retro' | 'backlog' | 'factory' | 'docs' | 'liveView' | 'labels' | 'checks';

interface AuriFile {
  $schema?: string;
  version: 1;
  workflows?: WorkflowDecl[];
  planFormat?: PlanFormat;
  retro?: RetroContribution;
  backlog?: BacklogContribution;
  factory?: FactoryContribution;
  docs?: DocsContribution;
  liveView?: LiveViewContribution;
  checks?: ChecksContribution;
  labels?: LabelsContribution;
}

interface WorkflowDecl {
  id: string; label: string; badge: string; badgeColor?: string; order: number;
  claims: string[];
  groups?: Record<string, string[]>;
  counters?: Record<string, CounterDecl>;
  fixCycles?: { counter: string } | { planCounter: string };
  sidePane: { kind: 'checklist' | 'plan'; title: string };
  actions?: Record<string, ActionDecl>;
  stages: StageDecl[];
}
interface StageDecl {
  id: string; label: string; step?: string;
  inStepper?: boolean; slot?: string;
  status: 'busy' | 'finishing' | 'ready' | 'none';
  finishes?: boolean; reopens?: boolean; records?: string[];
  enter: TriggerDecl[];
  progress?: string; chipProgress?: string; detail?: string[];
  rowActivity?: ActivityDecl; unseenActivity?: ActivityDecl;
  actions?: string[]; auto?: string;
  review?: ReviewDecl;
}
interface ReviewDecl {
  heldActivity: ActivityDecl; revisingWord: string;
  subject?: string; approve: string[]; sendBacks: number;
}
type TriggerDecl =
  | { skill: string; from?: string[]; when?: PredicateDecl[]; clearsPlan?: true; planFromArgs?: true }
  | { step: string; from?: string[]; when?: PredicateDecl[] }
  | { event: string; from?: string[]; when?: PredicateDecl[]; clearsPlan?: true };
type PredicateDecl = 'idle' | 'busy' | 'planRead' | 'planHasTasks' | 'planOpen' | 'planStarted'
  | { counterRose: string } | { not: PredicateDecl };
interface CounterDecl { counts: string; resetOn: 'claim' }
interface ActivityDecl { word: string; tone: ActivityTone; emphasis?: RowEmphasis }
interface ActionDecl {
  kind: 'send' | 'clearAndSend' | 'launch' | 'openPlan' | 'event';
  label: string; text?: string; event?: string; then?: string;
  keyOnly?: true; risky?: true; key?: string;
  available?: PredicateDecl[]; enabled?: PredicateDecl[];
}

interface PlanFormat {
  folder?: string; file?: string; tasksSection?: string;
  groupHeading?: { pattern: string; title: string };
  titleSuffix?: string;
  counters?: Record<string, { section?: string; heading: string; itemPrefix: string }>;
  taskDocs?: { link: 'bareMd'; statusField: string; statusLines: number; statuses: string[]; running: string };
  verificationTask?: { lastTaskDocLacking: string };
}
interface RetroContribution { label?: string; command: string; folder: string; on: RetroTrigger[] }
interface BacklogContribution {
  label?: string; homes: string[]; file: string; areaFolder?: string; assistant?: { instructions: string };
}
interface FactoryContribution { label?: string; report: string; apply: string; folder: string }
interface DocsContribution {
  globalFolders?: { path: string; referenceFiles?: string[]; subfolders?: string[]; skip?: string[] }[];
  wikiMain?: string;
  linkPrefixes?: Record<string, string>;
}
interface CommandPattern {
  program: string; words: string[]; valueFlags?: string[];
  projectPathFlag?: string; projectPathVariable?: string;
}
interface LiveViewContribution {
  open: CommandPattern[]; close: CommandPattern[];
  probe?: { file: string; entry: string; runner: 'unityScript' };
}
// `paths` and `files` are repo-relative globs; `repo` is an origin repo name.
interface CheckCommand extends CommandPattern { kind: string; repo?: string; paths?: string[]; whole?: boolean }
interface TestFiles { repo?: string; files: string[]; skipMarkers: string[] }
interface ChecksContribution { commands: CheckCommand[]; testFiles: TestFiles[] }
interface LabelsContribution { script: string }
```

These are the file's types. A reader's output may add resolved fields (an absolute probe path, a qualified workflow id) in its own plugin's `contract.ts`.

### The registry (`src/plugins/contributions/contract.ts`)

```ts
interface ContributionSource {
  pluginName: string;     // 'wigley'
  pluginKey: string;      // 'wigley@wigley-ai-marketplace', or APP_PLUGIN_KEY
  version: string | null;
  root: string;           // the plugin's root folder, real path
  harnessId: string | null; // null for the app's own plugin
}
type ReadResult<V> = { ok: true; value: V } | { ok: false; reasons: string[] };
interface FeatureReader<V> {
  label: string;          // 'Retro', as Settings shows the feature
  read(section: unknown, source: ContributionSource): ReadResult<V>;
}
interface Strategy<V> { id: string; label: string; source: ContributionSource; value: V }
interface FeatureStrategies { key: FeatureKey; label: string; strategies: Strategy<JsonValue>[] }

interface ContributionsMainExports {
  registerFeature<V>(key: FeatureKey, reader: FeatureReader<V> & JsonSlot<V>): Disposable;
  strategies<V>(key: FeatureKey): readonly Strategy<V>[];
  onChanged(key: FeatureKey, listener: (strategies: readonly Strategy<unknown>[]) => void): Disposable;
  ready: Promise<void>;
}
const contributionsMainKey: DependencyKey<ContributionsMainExports, 'main', 'contributions'>;
const contributionsFeaturesSlot: KeyedSlotKey<FeatureStrategies, 'main', 'contributions'>;

type StrategyPick<V> =
  | { kind: 'picked'; strategy: Strategy<V> }
  | { kind: 'none' }
  | { kind: 'choose'; ids: string[] }
  | { kind: 'missing'; id: string };
function pickStrategy<V>(strategies: readonly Strategy<V>[], setting: string): StrategyPick<V>;
function strategyControlKind(key: FeatureKey): string;      // 'strategy:retro'
const WORKFLOW_LIST_CONTROL_KIND = 'strategy-list:workflows';
```

### Config problems (main service)

```ts
// services.configProblems, main only, a per-plugin view: a stop clears the plugin's problems.
interface ConfigProblemsService {
  set(problems: readonly ConfigProblem[]): void;   // replaces this plugin's problems
}
```

The ConfigStore serves them after the plugin catalog's problems.

### The workflow engine (`src/plugins/workflow/contract.ts`)

```ts
const CHECKLIST_WORKFLOW_ID = 'checklist';
const CHECKLIST_WORKFLOW: WorkflowDecl;
function qualifiedWorkflowId(pluginName: string, id: string): string;          // 'wigley:large'
function actionCommandShortId(workflowId: string, actionId: string): string;  // 'wigley-large-clearAndMake'

interface DeclaredWorkflow {      // the workflows reader's value, one per declaration
  id: string;                     // qualified
  pluginName: string;
  decl: WorkflowDecl;
  planFormat: PlanFormat | null;  // the same plugin's planFormat
}

interface SessionFlow {           // fields added to today's
  checklistReported: boolean;
  plan: PlanState | null;
  counters: Record<string, number>;
  enteredFrom: StageId | null;    // the stage a finishing or `land`-slot stage was entered from
  countdownEndsAt: number | null;
  review: StageReview | null;     // the hold on the current stage, when its declaration has `review`
  reviewSendBacks: Readonly<Record<string, number>>;  // send-backs used, per rendered subject
}
interface StageReview {
  stage: StageId; state: 'held' | 'revising' | 'released';
  reviewer: string | null;        // the reviewing row id; null once released
  subject: string;                // rendered at hold time; '' for none
  heldAt: number;
  handOff: { messageId: number; takenInTurn: number | null } | null;
}
interface PlanState {
  dir: string | null;
  reported: boolean;
  unreportedDir: string | null;
  progress: PlanProgress | null;
  snapshots: Record<string, number>;  // plan counter → value at the last `records` stage
}
interface PlanProgress {
  title: string; checked: number; total: number; wave: number | null;
  counters: Record<string, number>;
  tasks: PlanTaskLine[];
}
interface PlanTaskLine {
  group: number | null; text: string; done: boolean;
  file: string | null; status: string | null; verification: boolean;
}
function readPlan(text: string, taskDocs: ReadonlyMap<string, string>, format: PlanFormat): PlanProgress;
```

`WorkflowMainExports.addWorkflow` and `WorkflowPageExports.addWorkflow` stay as the engine's internal seam, called by the workflows reader for each `DeclaredWorkflow`. `LargeState` and `MediumState` go: their fields move to `SessionFlow.plan`, `SessionFlow.counters`, `enteredFrom` and `countdownEndsAt`.

### Setting paths

| Path | Default | Control kind |
|---|---|---|
| `auto-retro.strategy` | `''` | `strategy:retro` |
| `backlog.strategy` | `''` | `strategy:backlog` |
| `factory.strategy` | `''` | `strategy:factory` |
| `labels.strategy` | `''` | `strategy:labels` |
| `workflow.off` | `[]` | `strategy-list:workflows` |
| `workflow.autoStart` | `[]` | `json` |
| `workflow.layout` | `'default'` | `layout` |

Removed: `auto-retro.folder`, `workflow-large.autoClearAndMake`, `workflow-large.autoStartSeconds`, and the four `workflow-*.layout` settings. The change that removes them edits `~/.config/wigley-ai-gui/settings.json` to match and names each orphaned user layout under `layouts/workflow-*/`.
