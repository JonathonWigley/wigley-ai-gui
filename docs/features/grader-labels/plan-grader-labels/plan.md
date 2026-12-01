# Grader labels — plan

Feature: a Labels mode in the app for labelling doc-trial grader examples · Implements: none · Ticket: none
Target: `grader-labels` in both repos: the app worktree `~/Documents/.worktrees/wigley-ai-gui-grader-labels` (this plan's home), the `ai` worktree `~/Documents/.worktrees/ai-grader-labels` · Written: 2026-12-01

REQUIRED SUB-SKILL: Use wigley:make to implement this plan

## Goal

The user labels doc-trial grader examples in the app, not in a terminal. A Labels mode (`Space k l`) shows:

- each criterion with its test-half progress towards calibration
- that criterion's examples, filtered by private or public and by state
- the example as the judge reads it

The user answers with keys: yes, no, not applicable, skip, note, drop and undo. doc-trial stays the only reader
and writer of the suite and the private home. The app runs `doc-trial` and reads its JSON. The source brief is
`~/wigley-agents/docs/features/followups.md` § "doc-trial: label grader examples in the app" (ai repo).

## Architecture

The work spans two repos and three systems. Each repo commits on its own `grader-labels` branch (WigleyRepos.md
§ Commit and push).

- **doc-trial** (`ai` repo, `wigley-agents/tools/doc-trial/`, stdlib Python) gains:
  - the `na` and `clear` label values, and `label … --undo`
  - private notes kept in the private home
  - `example drop|undrop`
  - a read-only `labels` command with `--json` output (shapes in File Structure)
  - `--json` output on `label` writes
- **The wigley plugin's `auri.json`** (`ai` repo, `wigley-ai-marketplace/plugins/wigley/auri.json`) gains a `labels`
  section naming the `doc-trial` script.
- **The app** (`wigley-ai-gui`) gains:
  - a `labels` feature key in the contributions registry
  - a new built-in plugin `src/plugins/labels/`. Its main part runs doc-trial through `services.processes` and
    watches the homes doc-trial names. Its page part draws the three-pane mode.

```
 user keys ──▶ labels page ──channel invoke──▶ labels main ──processes.run──▶ doc-trial ──▶ suite / private home
                    ▲                               │  ▲                                        │
                    │  channel: examples, example   │  └── files.watch(watch paths, 2 s debounce)┘
                    └── slot labels.state (counts only, no record text)
```

## Preconditions

Each claim was verified at plan time, 2026-12-01. `wigley:make` re-runs each command before the first subagent.

| Claim | Command | Result at plan time |
|---|---|---|
| The app's `main` has no Factory plugin, so `labels` adds the first new feature key since `liveView` | `git -C ~/Documents/wigley-ai-gui ls-tree --name-only origin/main src/plugins/ \| grep -c factory` | `0` |
| `<Leader>kl` is unbound | `git -C ~/Documents/wigley-ai-gui show origin/main:src/plugins/keymap.ts \| grep -c "<Leader>kl'"` | `0` |
| `FEATURE_KEYS` ends at `liveView` | `git -C ~/Documents/wigley-ai-gui show origin/main:src/contracts/contributions.ts \| sed -n 14,30p` | `workflows, planFormat, retro, backlog, docs, liveView` |
| doc-trial label values are `yes` and `no` only | `grep -n "^LABEL_VALUES" ~/Documents/ai/wigley-agents/tools/doc-trial/doctrial/calibrate.py` | `LABEL_VALUES = (YES, NO)` |
| doc-trial's refusal exit code is 4 | `grep -n REFUSED ~/Documents/ai/wigley-agents/tools/doc-trial/doctrial/codes.py` | `REFUSED = 4` |
| `example.toml` allows no `dropped` key | `grep -n allow_only ~/Documents/ai/wigley-agents/tools/doc-trial/doctrial/suite.py` | the example's set has no `dropped` |
| `stream-r` and `stream-g` touch no file this plan edits but the README (`stream-r` edits `README.md`, `claude.py`, `config.py` and their tests) | `git -C ~/Documents/ai diff --name-only main...stream-r -- wigley-agents/tools/doc-trial` (same for `stream-g`) | README, claude.py, config.py, test_claude.py, test_config.py |
| Bases | `git -C ~/Documents/wigley-ai-gui rev-parse --short origin/main` · `git -C ~/Documents/ai rev-parse --short main` | `7d40d84d` · `d070e86eb` |

The Factory tab (`factory-tab` branch, unmerged) also adds a feature key, a `<Leader>k` bind and AGENTS.md and
DESIGN.md entries. Whichever branch reaches `main` second merges those lists; neither waits on the other.

## Docs written ahead

Committed before any task runs, on each repo's `grader-labels` branch. They stay off `main` until the run merges, so
they carry no "planned" marks.

- ai repo: `wigley-agents/tools/doc-trial/README.md`, for the new commands, values, drop, private notes and the JSON
  shapes. Commit: `4b7ce4ba1` (ai, `grader-labels`).
- app repo:
  - `docs/features/grader-labels/design.md`, the surface, keys and privacy rules
  - `AGENTS.md`, the `labels/` architecture entry
  - `DESIGN.md`, the Labels surface entry
  - `docs/keymap.md`, `Space k l` and the Labels keys
  - `README.md`, the plugin id and the setting
  - `agent-plugin/skills/writing-auri-json/SKILL.md`, the `labels` key
  - `docs/features/feature-contributions/design.md`, the key list

  Commit: `f15f74fc` (app, `grader-labels`).

## Mandatory Reads

- `~/Documents/.worktrees/wigley-ai-gui-grader-labels/AGENTS.md` (through its last line), `DESIGN.md` before any UI,
  `docs/keymap.md` before any key
- `~/Documents/.worktrees/ai-grader-labels/AGENTS.md`, `wigley-agents/AGENTS.md`,
  `wigley-agents/tools/doc-trial/README.md`
- `docs/features/grader-labels/design.md` in the app worktree, the settled design
- `wigley:writing-code`, `wigley:writing-tests`, `wigley:codebase-design`

## Design Overview

### Decisions (interview, form 1, every recommendation taken; the rest Decided)

1. **Own mode and plugin.** The plugin is `labels`, titled "Labels", opened with `<Leader>kl`, with its own `labels`
   key in `auri.json`. A link from Factory comes after both have landed; it is out of scope here.
2. **doc-trial is the one reader and writer.** The app never opens a suite, private-home or `labels.jsonl` file. It
   watches only the folders doc-trial names in `watch`.
3. **Answers.**
   - `y` yes, `n` no and `a` not applicable each write a row. Calibration and the queue skip a `na` row.
   - `s` skip writes nothing and moves on; the example stays unlabelled.
   - `i` opens a note box. The note rides on the next answer the user gives to that example.
4. **Drop.** Drop writes `dropped = "<reason>"` into the example's `example.toml`, and the reason is required. Undrop
   removes the key. The files stay. Labelling, the pool counts and calibration skip a dropped example. `x` on a
   dropped example undrops it.
5. **Layout.** Three panes: criteria on the left, examples in the middle, the judge view on the right. An answer
   moves the cursor to the next example in the filtered list that has no current label.
6. **Keys.** `y n a s i x u`, mode on `<Leader>kl`.
7. **Pool shortfall.** The view only labels, and shows each criterion's shortfall. Adding examples is a follow-up
   the run's close writes to the ai repo's `wigley-agents/docs/features/followups.md`.
8. **Criteria order** _(Decided)_. Criteria are ordered by distance to calibrating, closest first:
   `max(0, 30 − test.yes) + max(0, 30 − test.no)`, then by id. No doc change waits on any criterion today.
9. **Undo** _(Decided)_. `doc-trial label <criterion> <example> --undo` steps back one answer. It replays the
   example's rows as a stack: an answer row pushes and an undo row (`by: "undo"`) pops. It then appends a copy of
   the new top with `by: "undo"`, or a `clear` row when the stack is empty. It refuses with exit 4 when there is
   nothing to pop. `clear` means "no current label". In the app, `u`
   undoes the most recent answer of this sitting and moves the cursor back to that example. The main part keeps that
   stack in memory. Undo covers answers only; drop is undone by undrop.
10. **Private notes** _(Decided)_. A note on a private example never enters the committed `labels.jsonl`. doc-trial
    writes the row with `note: ""` and appends `{"example", "at", "note"}` to
    `<private home>/criteria/<criterion>/notes.jsonl`. `labels show` joins the two on `(example, at)`. This keeps
    the README's promise that a committed row holds no transcript text.
11. **No record text in a slot** _(Decided, design review)_. Slots can be read by any agent session through
    `read_state`, and an agent session sends what it reads to the model provider. So the `labels.state` slot holds
    only criterion ids, counts, the status and the problem line. Example rows (their task excerpt) and the judge text travel
    only over the plugin's own channel, page to main. The main part writes no example text to plugin data, logs or
    toasts.
12. **Writes are channel calls, not commands** _(Decided, design review)_. Any session can run a registered command
    through `run_command`. If writes were commands, an agent could append rows stamped `by: "user"`. So `answer`,
    `undo`, `drop` and `undrop` are channel handlers that only the page calls. Page commands act on the cursor and
    take no argument.
13. **Seam** _(Decided, design review)_. One module, `main/doc-trial-cli.ts`, is the only place the app spawns
    doc-trial. Its interface is the five calls in File Structure. Main's tests drive a fake of that interface, and the
    module's own tests drive a fake `ProcessRunner`. That gives two adapters, live and fake, so the seam is real.
14. **Binding** _(Decided)_. `auri.json` `labels: { "script": "~/wigley-agents/tools/doc-trial/doc-trial" }`: the
    tool's own Python entry file, which every machine has, not the `~/.local/bin` link (a shim on Windows). The app
    expands `~` and runs `<python> -X utf8 <script> <args>` with the Python `services.processes.resolveProgram('python')`
    gives, its own args leading, as `unity-pool/main/pool-cli.ts` `runPoolCommand` and `docs/main/index-sources.ts`
    do, so it runs on macOS and Windows alike. No Python found, or no file at the script path, is the mode's problem
    line (`programNotFoundMessage('python')`, or `No doc-trial script at <path>`) and runs nothing. No `labels`
    section means the mode shows its unbound empty state.
15. **Filters** _(Decided)_. `f` cycles the home filter: all, private, public. `t` cycles the state filter: to
    label, labelled, stale, dropped, all. The default state is "to label". `/` opens a text filter on ids. Counts in
    the criteria pane always count the whole pool, whatever the filter.
16. **Refusal** _(Decided)_. Exit 4 from doc-trial is a refusal. Its last non-empty stderr line becomes the state's
    problem, or the write's toast. Any other non-zero exit reads `doc-trial <verb> exited <code>`. A timeout reads
    `doc-trial <verb> timed out`.

### Out of scope

- Cutting new examples: a session-and-turn picker, or an agent proposing candidates. This is follow-up 7.
- A Factory link.
- A full-record toggle, since the judge view is the labelled text.
- Editing criteria.
- Running `doc-trial calibrate` from the app.

## File Structure

### ai repo (worktree `~/Documents/.worktrees/ai-grader-labels`), under `wigley-agents/tools/doc-trial/`

Modified:
- `doctrial/calibrate.py`:
  - `LABEL_VALUES = (YES, NO, NA)`, `NA = "na"`, `CLEAR = "clear"`, `ROW_VALUES = (YES, NO, NA, CLEAR)`
  - `current_labels` drops an example whose last row is `clear`
  - `next_unlabelled` and `_jobs` skip `na` rows and dropped examples
  - the calibration entry gains `dropped_examples`
  - `make_label` accepts `ROW_VALUES`
- `doctrial/suite.py`:
  - `Example.dropped: str | None` (the `dropped` key)
  - `Suite.set_dropped(example_id, reason: str | None)`
  - `Suite.append_private_note(criterion_id, example_id, at, note)` and `Suite.private_notes(criterion_id)`
  - `Label` is unchanged
- `doctrial/commands/label.py`: the `na` value, `--undo` and `--json`.
- `doctrial/commands/example.py`: `drop <example> --reason <text>` and `undrop <example>`.

New: `doctrial/commands/labels.py`, the read-only JSON surface:
- `labels criteria --json`
- `labels examples <criterion> --json`
- `labels show <criterion> <example> --json`

Tests: `tests/test_label.py`, `tests/test_calibrate.py`, `tests/test_suite.py`, new `tests/test_labels_command.py`.

`wigley-ai-marketplace/plugins/wigley/auri.json`: the `labels` section.

### JSON contract (doc-trial stdout, one object; the app checks `schema`)

```jsonc
// doc-trial labels criteria --json
{ "schema": "doc-trial.labels.criteria/1",
  "watch": ["<suite>/criteria", "<suite>/examples", "<private home>/examples", "<private home>/criteria"],
  "need": 30,
  "criteria": [ { "id": "settles-or-asks",
                  "pool": { "test": 77, "dev": 57 },                       // cut for it or for none, not dropped
                  "labels": { "test": { "yes": 0, "no": 0, "na": 0 }, "dev": { "yes": 0, "no": 0, "na": 0 } },
                  "stale": 0, "dropped": 0,
                  "calibration": null | { "decisive": true, "judge_model": "…", "at": "2026-…Z" } } ] }  // newest entry
// doc-trial labels examples <criterion> --json      (every example cut for it or for none, dropped included, by id)
{ "schema": "doc-trial.labels.examples/1", "criterion": "settles-or-asks",
  "examples": [ { "id": "…", "private": true, "split": "test",
                  "label": "yes" | "no" | "na" | null, "stale": false,
                  "dropped": null | "reason", "task": "<first line of task.txt, redacted, at most 120 chars>" } ] }
// doc-trial labels show <criterion> <example> --json
{ "schema": "doc-trial.labels.show/1",
  "criterion": { "id": "…", "body": "<criterion body>" },
  "example": { "id": "…", "private": true, "split": "test", "dropped": null | "reason",
               "task": "<task.txt, redacted>" },
  "text": "<example_text(example, criterion)>",
  "label": null | { "value": "yes" | "no" | "na", "note": "…", "at": "…", "stale": false } }
// doc-trial label <criterion> <example> yes|no|na [--note <text>] --json   and   … --undo --json
{ "schema": "doc-trial.labels.written/1", "example": "…", "label": "yes" | "no" | "na" | null, "split": "test" }
// doc-trial example drop <example> --reason <text>   /   example undrop <example>: no JSON; exit 0 or 4
```

A last row of `clear` means unlabelled, not stale. Otherwise `stale` is true when the example's last row is for another `criterion_sha` or `record_sha`. A stale
example counts in `stale`, not in `labels`, and lists with its old `label` and `stale: true`.

### app repo (worktree `~/Documents/.worktrees/wigley-ai-gui-grader-labels`)

Modified:
- `src/contracts/contributions.ts`: the `'labels'` `FeatureKey` and `FEATURE_KEYS` entry,
  `AuriFile.labels?: LabelsContribution`, and `export interface LabelsContribution { script: string }`
- `src/shared/contributions-schema.ts`: the `labels` record
- `src/plugins/manifests.ts` (04, since `check-layers` needs the manifest once the folder exists),
  `src/plugins/main.ts` (05), `src/plugins/page.ts` (06): register `labels`
- `src/plugins/keymap.ts`: `<Leader>kl` and the `labels.*` scopes' keys
- `CHANGELOG.md`: one `## Unreleased` line

New, in `src/plugins/labels/`:
- `manifest.ts`, `contract.ts`
- `main/start.ts`, `main/labels-reader.ts` (the `FeatureReader<LabelsContribution>`)
- `main/labels-main.ts` and its test: state, watch, the write queue and the undo stack, built over an injected
  `DocTrialCli` so main's tests drive the fake (Decision 13)
- `main/doc-trial-cli.ts`: the only spawn of doc-trial
- `main/demo-steps.ts`, `main/selftest-fixture.ts`, `main/selftest-script.ts`, `main/drive-actions.ts`
  (`labels.seed`, `labels.bindScript`)
- `page/start.ts`, `page/labels-view.ts`, `page/labels-state.ts` (pure, DOM-free), `page/labels.css`
- `page/layout/read-layout.ts`, `page/layout/labels-kit.ts`, `page/demo-steps.ts`
- `layouts/layout.d.ts`, `layouts/default/layout.js`, `layouts/default/layout.css`
- tests beside each

Shared names (`src/plugins/labels/contract.ts`, produced by 05, consumed by 06 and 07):

```ts
export type LabelValue = 'yes' | 'no' | 'na';
export interface LabelCounts { yes: number; no: number; na: number }
export interface LabelsCriterion {
  id: string; pool: { test: number; dev: number };
  labels: { test: LabelCounts; dev: LabelCounts };
  stale: number; dropped: number;
  calibration: { decisive: boolean; judgeModel: string; at: string } | null;
}
export interface LabelsExampleRow {
  id: string; private: boolean; split: 'test' | 'dev';
  label: LabelValue | null; stale: boolean; dropped: string | null; task: string;
}
export interface LabelsExampleView {
  criterion: { id: string; body: string };
  example: { id: string; private: boolean; split: 'test' | 'dev'; dropped: string | null; task: string };
  text: string;
  label: { value: LabelValue; note: string; at: string; stale: boolean } | null;
}
export interface LabelsState {                      // slot 'labels.state' — counts only (Decision 11)
  status: 'unbound' | 'loading' | 'ready' | 'refused';
  problem: string | null; need: number; criteria: LabelsCriterion[];
}
export const labelsStateSlot: SlotKey<LabelsState>;  // key 'labels.state'
export interface LabelsChannel extends ChannelShape { // page → main invokes; main → page messages
  invoke: {
    examples(criterion: string): Promise<LabelsExampleRow[]>;
    show(criterion: string, example: string): Promise<LabelsExampleView>;
    answer(criterion: string, example: string, value: LabelValue, note: string): Promise<LabelsWriteResult>;
    undo(): Promise<LabelsWriteResult & { criterion: string | null; example: string | null }>;
    drop(example: string, reason: string): Promise<LabelsWriteResult>;
    undrop(example: string): Promise<LabelsWriteResult>;
  };
  messages: { changed: Record<string, never> };      // after a watched change or a write; the page re-asks
}
export type LabelsWriteResult = { ok: true } | { ok: false; problem: string };
// Decision 8's distance, the one home of the order rule: main sorts the slot by it, the page reads it for "<n> to go"
export function distanceToCalibrate(criterion: LabelsCriterion, need: number): number;
```

`main/doc-trial-cli.ts` (produced by 05):

```ts
export interface DocTrialCli {
  criteria(signal?: AbortSignal): Promise<{ watch: string[]; need: number; criteria: LabelsCriterion[] }>;
  examples(criterion: string): Promise<LabelsExampleRow[]>;
  show(criterion: string, example: string): Promise<LabelsExampleView>;
  label(criterion: string, example: string, value: LabelValue | 'undo', note: string): Promise<void>;
  setDropped(example: string, reason: string | null): Promise<void>;
}
export class DocTrialRefusal extends Error {}         // exit 4; message = last non-empty stderr line
export function docTrialCli(deps: DocTrialCliDeps, script: string): DocTrialCli;  // deps: processes (run, resolveProgram) and files.stat
```

Boundary: nothing under `src/` names `doc-trial` paths, `~/wigley-agents` or `wigley:`. The script path comes from
`auri.json`. The word "doc-trial" may appear in identifiers and copy, which is the tool's public name. Run
`npm run lint:boundary` to confirm.

## Tasks

> `wigley:make` ticks a box once its group is committed and proved, and sets `Status: done` in the
> task document in the same change. The run is done when every box is ticked.

Critical path: 04 → 05 → 06 → 07 → 08

### Wave 1
- [x] [doc-trial: label values, undo, private notes, drop](01-doc-trial-core.md)
- [x] [auri.json labels section](03-auri-json-labels.md)
- [x] [Contributions: the labels feature key](04-labels-feature-key.md)

### Wave 2
- [x] [doc-trial: the labels JSON command](02-doc-trial-labels-command.md) — after 01
- [x] [Labels main: doc-trial seam, state and watch](05-labels-main.md) — after 04

### Wave 3
- [x] [Labels page: three panes, keys, layout](06-labels-page.md) — after 05

### Wave 4
- [x] [Labels demo, self-test and drive](07-labels-selftest.md) — after 05, 06

### Wave 5
- [x] [Doc re-read](08-doc-re-read.md) — after every code task
- [x] [Final verification](09-final-verification.md)

## Run log

Review base: 0ceb6add

### Groups
- 04 · hard · b288d783 · diff read: every Produces present (FeatureKey/FEATURE_KEYS/AuriFile labels, LabelsContribution, LABELS schema, labelsReader, labelsManifest, manifests.ts entry, CHANGELOG); typecheck clean; lint clean on the group's files (base-only failures ruled to 08) · concerns: none
- 03 · standard · e38fdd0c3 · diff read: labels key verbatim, both manifests 3.5.0; check_manifests (plain and --against origin/main) and check_pointers pass · concerns: none
- 01 · hard · 403952ae5 · diff read: every Produces present (NA, CLEAR, LABEL_VALUES, ROW_VALUES, is_current, undo_label, dropped_examples, Example.dropped, set_dropped, append_private_note, private_notes, label --undo/--json/na, example drop/undrop, CommandTestCase); imports and compileall clean · concerns: drop on a last line with no final newline writes it back with one, untested
- 02 · hard · 2cf3903e1 · diff read: labels criteria/examples/show with the three schemas and the plan's keys, found by command_modules; import and compileall clean · concerns: the cut-for-criterion rule is written twice (calibrate.next_unlabelled inline, labels._cut_for); a calibration entry missing at or judge_model exits 4 with a traceback rather than a SuiteError
- 05 · deep · 3066701b · diff read: every Produces present (contract.ts names and distanceToCalibrate, DocTrialCli/DocTrialRefusal/docTrialCli, LabelsBinding/LabelsMainDeps/LabelsMain/WATCH_DEBOUNCE_MS/createLabelsMain, labelsMainPart, layout setting and refresh command); oxfmt applied to src/plugins/labels (editor tooling); typecheck clean; lint clean on the group's files · concerns: main registers no layouts yet (06 adds api.layouts.register in main/start.ts); demo selftest fails until 07's demo step; AGENTS.md labels/ line says main reads criteria after each write, but it reads at once only when the watch is not whole
- 06 · deep · 5b1539cb · diff read: every Produces present (LabelsPlace, HomeFilter, StateFilter, labelsPlaceSlot, labels-state exports, createLabelsView, createLabelsKit, readLabelsLayout, LabelsLayout/CompleteLabelsLayout, labelsPagePart, keymap and page.ts entries) plus the ruled layouts.register in main/start.ts; oxfmt applied (editor tooling); typecheck clean; lint clean on the group's files · concerns: the Object.fromEntries cast wrapping every key command in the hidden check; ReturnType<typeof deferred<...>> in the view test; vitest $path interpolation in test names; switch narrowing in boxAccept
- 07 · hard · 052c4288 · diff read: fixture, self-test script, demo steps (main and page), drive actions, currentBinding fixture/drive/hold branches and cliFor hold, check-layers sublayer present; oxfmt applied (editor tooling); typecheck clean; lint clean on the group's files · concerns: task said runMode 'selftest', the type is 'selfTest' (05's start.test row now passes 'live'); page demo-steps test checks the filter reset through a fake commands.run; the Python boundary suite skips when python3 is not on PATH
- 08 · standard · f26fe59e (app), 58d956e50 (ai) · diff read: each listed doc checked against the code, fixes match the built code; oxfmt applied to the docs (editor tooling); app npm run lint passes in full (boundary and format now clean); ai check_pointers passes; followups bookkeeping made · concerns: feature-contributions/design.md keeps a ~/wigley-agents example path (docs/ is outside the boundary scan); the unbound problem line's exact wording not checked
- 09 · hard · db1f0e88 · Live session passed: doc-trial checks on a temp suite, private note split, drive run live09 end to end (Space k l, Enter, y, u, x/x, outside edit refreshed in ~2.2 s), labels.state holds no text, unbound and refused states, labels.seed restores; npm run selftest -- --plugin labels 64/64; real suite untouched · concerns: unbound screen repeats itself (follow-up added); counts after an in-app drop refresh on the watch's 2 s debounce, as designed
### Contract changes
### Rulings
- Two repos, two review bases: app 0ceb6add (grader-labels), ai 4b7ce4ba1 (grader-labels); the review diffs each repo against its own — main agent
- App lint fails on base f15f74fc, not on Wave 1: boundary hit at agent-plugin/skills/writing-auri-json/SKILL.md:213 (the ~/wigley-agents example path) and oxfmt format issues in that file and docs/keymap.md. Carried to 08, which re-reads both docs: a generic example path and an oxfmt-clean format — main agent
- labels reader stops at the first failure and returns one reason, as the section has one field — worker 04 · group 04
- undo replay: every non-undo row pushes, an undo row pops, a pop on an empty stack is ignored — worker 01 · group 01
- set_dropped matches an indented dropped key, splits at \n only, and refuses a [table] header before loading the example — worker 01 · group 01
- label checks usage before loading the criterion; --note defaults to None so --undo --note '' is refused — worker 01 · group 01
- labels tests advance the clock a second per call so two answers never share an at — worker 02 · group 02
- a calibration.json with no entries gives calibration: null — worker 02 · group 02
- handlers before the first binding answer 'Labels is still loading' — worker 05 · group 05
- a folder whose watch fails to start is subscribed again on the next ready read; the watch counts as not whole until then — worker 05 · group 05
- a folder at the script path reads as no file: 'No doc-trial script at <script>' — worker 05 · group 05
- No task registered the labels layouts with main: 06, which creates layouts/layout.d.ts, also adds api.layouts.register({ layoutTypes }) to main/start.ts (05's file; 07 edits it after 06, so no clash) — main agent
- LabelsPageState gains isPendingUndo; setNote carries {criterion, example, text}; answered carries criterion — worker 06 (page-internal) · group 06
- the four arg commands (selectCriterion, selectExample, setHomeFilter, setStateFilter) are not blocked while Labels is hidden; every key command is — worker 06 · group 06
- with no criteria the examples and judge panes draw nothing; empty note text clears that example's note only — worker 06 · group 06
- selftest-fixture also exports labelsSampleState() and LabelsSample* types, the one home of the sample — worker 07 · group 07
- the demo clears the text filter with labels.filter then labels.boxCancel, as the view has no clear method — worker 07 · group 07
- the fake doc-trial derives watch from its own location and refuses unknown ids with exit 4 — worker 07 · group 07
- Repeat R1/finding 2: the page's undo-outcome log was patched by finding 22, R1 and re-review-2 finding 2; the last pass moves every outcome log behind one dispatch wrapper so state transitions, not call sites, decide it. Listed at step 7.
- Step 7 deferred list (headless picks, no form; the project takes every recommendation): the undo-outcome log repeat (finding 22 → R1 → re-review-2 finding 2) was resolved this run by one dispatch wrapper, so it leaves nothing open; the unbound screen's doubled line goes to followups.md (Features). Counts refreshing on the watch after an in-app drop: leave it, by design (a whole watch covers the write).
### Review rounds
- Round 1: 6 lanes, NEEDS FIXES, 32 findings (7 Important, 0 Critical); lead-applied ec7af857b (ai), fcdca761 (app); open findings took their recommended pick, no form (app AGENTS § Review); 14 left as cannot-happen. Fix range app fcdca761..93b95060, ai ec7af857b..d1c0e1977 — Risk: Medium (watch, undo, page-state and demo behaviour moved; local tool, tests cover each) → correctness re-review.
- Fix pass 2 (app 0b5a426c, 016bcd50; ai 2ee0dd298; lead a192de20, 3fc19d46): Risk: Medium — undo contract (show label null when not cut), watch retry timers, page undo outcome derived from the reducer. Final correctness re-review (cycle 2 of 2).
- Re-review 2 (final): M1, M2, M3, R1 closed; 3 Minor left. Max cycles reached; picks Decided (project takes recommendations): 1 (a) a re-cut example's undo settles as its own outcome with a true toast; 2 (repeat of 22, third patch on undo-outcome logging) one dispatch wrapper logs every unsettled end of a waiting undo; 3 the missing reply-drops-folder row; plus clearRetry in waitToRetry. Last fix pass (8.1).
- Last fix pass (app 44222bb4, a1f7c72f): Risk: Medium — one test plus a timer guard in main; page undo-outcome logging moved behind one dispatch wrapper with a not-cut outcome. Max cycles reached, so no third re-review; closed by commit, typecheck and lint, proven at the test gate.
### Test gate
- ai: doc-trial unittests 391 pass; check_manifests pass (plain and --against origin/main); claude plugin validate pass; check_pointers flags only references outside this run (decisions.md § names in triage.md, unity-playtest, unity-ux-flow and a stream-g candidate; wigley:explain in ~/wigley-agents/AGENTS.md:222 and a learning candidate). app: vitest over src/plugins/labels, contributions-schema, keymap, manifests and readme-coverage 495 pass after db1f0e88 fixed the new dropped-wait test (it answered a read never asked for); typecheck and lint pass.
