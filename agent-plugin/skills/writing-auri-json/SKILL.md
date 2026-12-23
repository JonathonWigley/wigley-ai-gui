---
name: writing-auri-json
description: "Writing an agent plugin's `auri.json`, the file that binds the Auri app's generic features — workflows, plan format, retro, backlog, factory, docs, live view, labels and checks — to a plugin's own skills, folders and commands. Use when creating or changing an `auri.json`, declaring a workflow, when the app shows a config problem naming a plugin, or when a feature shows its empty state though a plugin should bind it."
---

**Contents**

- **Intent** — one data file, read by the app, that names everything personal.
- **The file** — where it sits, `version`, `$schema`, and the top-level keys.
- **How the app reads it** — sources, hot reload, problems, and strategy picks.
- **workflows** — workflow, stage, trigger, predicate, counter, action and template fields.
- **planFormat** — the plan reader's knobs.
- **retro** — the auto-retro command, folder and triggers.
- **backlog** — features folders, the follow-ups file, the assistant's extra instructions.
- **factory** — the report script, the apply message and its folder.
- **docs** — global folders, the wiki main page, skill link prefixes.
- **liveView** — command patterns and the probe.
- **labels** — the doc-trial script Labels mode runs.
- **checks** — the check commands a worker's stop gate reads, and the test files.
- **Checking it** — what done looks like.

## Intent

The Auri app names no plugin, skill or personal folder. Each generic feature reads its bindings from the `auri.json`
files of the installed agent plugins, and shows an empty state when none binds it. A good `auri.json` is plain data —
no code — that makes the plugin's workflow run in the app exactly as the plugin's skills expect, and loads with no
config problem.

## The file

- It sits at the plugin's root, beside `.claude-plugin/plugin.json`. No manifest field names it.
- `"version": 1` is required. A file with another version loads none of its sections.
- `"$schema"` is optional, and the app ignores its value. The app writes the file's JSON schema at each start to
  `~/.config/wigley-ai-gui/plugins/_types/auri.schema.json`: point `$schema` there for editor checks.
- Every other top-level key is a **feature key**: `workflows`, `planFormat`, `retro`, `backlog`, `factory`, `docs`,
  `liveView`, `labels`, `checks`. A key no feature reads is ignored and logged.
- No path field resolves against the working folder: a path starts with `/` or `~`, or is relative to the plugin's
  root where its field says so.

## How the app reads it

- **Sources.** The app reads every install in each Claude Code profile's `plugins/installed_plugins.json`, and its own
  `auri` plugin. A plugin's **name** is its key before `@` (`acme` from `acme@acme-marketplace`). It prefixes the
  plugin's skills and qualifies its workflow ids (`acme:build`). Two installs of one name keep the highest version.
- **Hot reload.** A change to an `auri.json`, or to an installed-plugins list, reloads every feature within a second.
  A plugin installed from a marketplace is read from its install folder, so an edit in the source clone reaches the
  app only after the plugin updates.
- **Problems.** A file that is not JSON, or has a wrong `version`, shows one config problem in the title bar. A
  section its feature refuses shows one problem per section, naming the path to the bad field, such as
  `acme: workflows[2].stages[4].enter[0]: "from" names no stage or group: planning`. The plugin's other sections
  still load.
- **Picks.** `retro`, `backlog`, `factory` and `labels` run one plugin's section at a time: with one installed it
  runs; with several, the user picks one in Settings (`auto-retro.strategy`, `backlog.strategy`, `factory.strategy`,
  `labels.strategy`). `docs`, `liveView` and `checks` merge every plugin's section. Each declared workflow runs unless the user
  switches it off in Settings (`workflow.off`). `planFormat` is read per workflow, from the workflow's own plugin.

## workflows

An array of workflow declarations. Each replaces the app's built-in Checklist flow for a session once one of its
claimed skills loads (`workflows-and-checklist` skill).

| Workflow field                 | Meaning                                                                                                                                                                                                                     |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                           | Unique in the plugin; qualified as `<plugin name>:<id>`.                                                                                                                                                                    |
| `label`, `badge`, `badgeColor` | The workflow's word, the row's letter, and a CSS colour or theme token (default `var(--wg-accent)`).                                                                                                                        |
| `order`                        | The lowest order wins a skill two workflows claim.                                                                                                                                                                          |
| `claims`                       | The skills that start this workflow (`acme:build`). Each appears in exactly one stage's `skill` trigger.                                                                                                                    |
| `flagsUnclaimedWork`           | `true` to show a `No workflow` tag on a session whose turn did agent work without claiming any workflow, while this one is on. Left out: no tag.                                                                            |
| `groups`                       | Named stage lists for `from`: `{ "planning": ["explore", "plan"] }`. A group name may not equal a stage id.                                                                                                                 |
| `counters`                     | `{ "<name>": { "counts": "<stage id>", "resetOn": "claim" } }`: adds one each time the flow enters the stage from another; 0 when a claimed skill's trigger enters its stage (a reload outside its `from` keeps the count). |
| `fixCycles`                    | `{ "counter": "<name>" }` or `{ "planCounter": "<name>" }`: the run log's fix cycles.                                                                                                                                       |
| `sidePane`                     | `{ "kind": "checklist" \| "plan", "title": "…" }`.                                                                                                                                                                          |
| `actions`                      | Actions by id (below).                                                                                                                                                                                                      |
| `stages`                       | Stage declarations, in stage order.                                                                                                                                                                                         |

| Stage field                          | Meaning                                                                                                                                                                                                         |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `label`                        | Unique id; the step's word.                                                                                                                                                                                     |
| `step`                               | The value `set_workflow_step` enters this stage by. Left out, no report enters it.                                                                                                                              |
| `inStepper`, `slot`                  | Default `true`; stages sharing a slot take one place in the stepper. `land` is reserved for closing stages: entering one records the stage it came from, kept across `land` stages, for `reopens` to return to. |
| `status`                             | `busy`, `finishing`, `ready` or `none`.                                                                                                                                                                         |
| `finishes`, `reopens`                | Entering it ends the run; a `planChanged` while busy returns the flow to the stage it came from.                                                                                                                |
| `records`                            | Plan counters to snapshot on entry, for `counterRose`.                                                                                                                                                          |
| `enter`                              | Triggers, in order.                                                                                                                                                                                             |
| `progress`, `chipProgress`, `detail` | Templates after the status text, on the row chip, and in the side pane (joined by `·`).                                                                                                                         |
| `rowActivity`, `unseenActivity`      | `{ "word", "tone", "emphasis"? }` shown on the row while the stage waits, or until the user views a finished turn.                                                                                              |
| `actions`, `auto`                    | Action ids, the main one first; an action the countdown runs on entry when `workflow.autoStart` lists the workflow.                                                                                             |
| `review`                             | Holds a worker at the stage for its manager's review (Review hold, below).                                                                                                                                      |

**Triggers** — `{ "skill": "<skill>" }`, `{ "step": "<step>" }`, `{ "event": "<event>" }` or `{ "tool": "<app tool>" }` (the main agent's call of one of the app's own tools, by its bare name, such as `ask_round`; no `clearsPlan`), each with optional `from`
(stage ids and group names the flow must be in) and `when` (predicates that must all hold). A `skill` trigger may add
`clearsPlan` and `planFromArgs` (with both, the old plan is dropped unless the argument names a plan); an `event` trigger may add `clearsPlan`. Stages are tried in order, and the first
match wins. A `skill` trigger matches while the flow is already in its stage, which re-enters it; a `step`, `event` or
`tool` trigger does not. A skill in `claims` takes no `when` and a `from` only when it lists the workflow's first stage,
where a claim lands, and each stage that `finishes`, where a re-claim starts a new run. A `fileWritten` event and a
`tool` trigger match only the main agent's own fact, and never while a step the agent reported this turn holds; a
`fileWritten` event also matches only a write inside one of the session's work folders: its project folder, its clone's linked worktrees, and every clone of the pool that holds the project folder.

**Events** — `turnEnded`, `planChanged`, `planGone`, `fileWritten` (the main agent's file write inside one of the session's work folders), or any name an `event` action or a `launch` action's `then` sends.

**Predicates** — `idle`, `busy`, `planRead`, `planHasTasks`, `planOpen`, `planStarted` (a box is ticked), `{ "counterRose": "<plan counter>" }`, and `{ "not": <predicate> }` (an object with that one key; it nests), which holds when its predicate does not, so a `not` of a plan predicate holds while the plan is unread.

**Actions** — `{ "kind", "label", "text"?, "event"?, "then"?, "keyOnly"?, "risky"?, "key"?, "available"?, "enabled"? }`.
`send` sends `text`; `clearAndSend` clears the session first; `launch` starts a new session with `text`; `openPlan`
opens the plan file; `event` folds `event` into the flow. `available` decides whether it shows and `enabled` whether
it runs. Each action becomes an app command, `workflow.<plugin>-<id>-<action>`, and `key` binds it
(`"<Leader>wn"`).

**Templates** — `{plan}`, `{plan.title}`, `{plan.checked}`, `{plan.total}`, `{plan.build}`, `{plan.wave}`,
`{plan.counter.<name>}`, `{counter.<name>}`, `{checklist}`. A template whose every variable is empty renders `''`,
and a command whose `{plan}` is empty does not run. `{plan}` belongs only in an action's `text` and a review's `subject`;
`{plan.file}` (the plan file's full path) only in a review's `subject`.

**Review hold** — add `review` to a stage whose worker waits on a manager's decision, such as a stage that ends with a
plan. While the worker has a manager, the app holds it there until the manager approves, sends it back with a note or
hands it to the user; a worker with no manager runs the stage as without `review`. All fields but `subject` are required:

```json
{
  "id": "ready",
  "label": "Build",
  "status": "ready",
  "enter": [{ "event": "planChanged", "from": ["draft"] }],
  "actions": ["start", "startElsewhere", "openPlan"],
  "review": {
    "heldActivity": { "word": "awaiting approval", "tone": "idle" },
    "revisingWord": "revising",
    "subject": "{plan.file}",
    "approve": ["start", "startElsewhere"],
    "sendBacks": 2
  }
}
```

- `heldActivity` — the row tag while held, in the shape of `rowActivity`; the strip reads `<label> · <word>`
- `revisingWord` — the tag and strip word while the manager has sent the worker back
- `subject` — what the manager reviews, rendered when the hold starts (`{plan.file}` is the plan file's path); left out,
  the review has no subject
- `approve` — action ids the manager may run to approve, the default first. Each must be in the stage's own `actions` and
  be a `send`, `clearAndSend`, `launch` or `event` action, never `openPlan`
- `sendBacks` — how often the manager may send one subject back, a whole number of 0 or more

The app shows a config problem naming the `review` path when a field breaks one of these rules.

A minimal workflow:

```json
{
  "id": "build",
  "label": "Build",
  "badge": "B",
  "order": 20,
  "claims": ["acme:build"],
  "sidePane": { "kind": "plan", "title": "Plan" },
  "stages": [
    {
      "id": "explore",
      "label": "Explore",
      "status": "busy",
      "enter": [{ "skill": "acme:build", "planFromArgs": true }]
    },
    {
      "id": "make",
      "label": "Make",
      "step": "make",
      "status": "busy",
      "progress": " {plan.build}",
      "enter": [{ "step": "make" }]
    },
    {
      "id": "done",
      "label": "Close",
      "step": "done",
      "status": "finishing",
      "finishes": true,
      "enter": [{ "step": "done" }]
    }
  ]
}
```

For the plan named in the argument to be followed, the file also needs `planFormat` with `folder`, such as
`"planFormat": { "folder": "plan-*" }`.

## planFormat

How a workflow with the plan capability reads its plan. Every knob is optional; with none, the reader reads a plain
checklist: every box in the file, no groups, the title from the first `# ` heading.

| Knob               | Meaning                                                                                                                                               |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `folder`           | Glob for a plan folder's name (`plan-*`). A write of `<folder>/<file>`, or a `planFromArgs` argument naming it, sets the plan. Default: reports only. |
| `file`             | The plan file in the folder. Default `plan.md`.                                                                                                       |
| `tasksSection`     | The H2 heading whose boxes count, exact text. Default: the whole file.                                                                                |
| `groupHeading`     | `{ "pattern": "^### Wave (\\d+)", "title": "Wave {1}" }`; capture 1 is the group number.                                                              |
| `titleSuffix`      | Text dropped from the end of the title.                                                                                                               |
| `counters`         | `{ "<name>": { "section"?, "heading", "itemPrefix" } }`: counts of list lines under a heading.                                                        |
| `taskDocs`         | `{ "link": "bareMd", "statusField", "statusLines", "statuses", "running" }`: a box's linked task document and the status read from it.                |
| `verificationTask` | `{ "lastTaskDocLacking": "<field>" }`: the last box whose task document lacks that field; `{plan.build}` leaves it out.                               |

## retro

| Field     | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`   | The Settings choice's text. Default: the plugin name.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `command` | The retro row's first message. `{sessions}` is the session ids the retro reads, joined by spaces. `{request}`, optional, at most once and after `{sessions}`: the absolute path of a JSON file the app writes for each run, in double quotes, holding each session's range, trigger, note, manager and mailbox messages; the file is deleted when the run closes, when its launch fails, when its item is dropped, and by the sweep at start of files no queued item keeps. |
| `folder`  | The folder each retro row runs in; `~` is the home folder.                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `on`      | Which triggers queue a retro, one or more of: `close` (the user closes the session), `clear` (a `/clear`), `managerCompaction` (a manager session compacts), `asked` (a session runs `auto-retro.retroNow`).                                                                                                                                                                                                                                                                |

## backlog

| Field        | Meaning                                                                                                          |
| ------------ | ---------------------------------------------------------------------------------------------------------------- |
| `label`      | The Settings choice's text.                                                                                      |
| `homes`      | Folder templates for a repo's features folder, in order: `{repo}` the clone root, `{name}` the origin repo name. |
| `file`       | The follow-ups file in a features folder.                                                                        |
| `areaFolder` | Optional: a subfolder of the features folder holding per-area follow-up files.                                   |
| `assistant`  | Optional `{ "instructions": "…" }`, added after the Backlog assistant's own instructions.                        |

The file format is the `backlog-format` skill's.

## factory

| Field    | Meaning                                                                                                                                                                                             |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `label`  | Optional; names the strategy in Settings.                                                                                                                                                           |
| `report` | The report script, relative to the plugin's root. The app runs it with Python (`python3`, or the `programs.python` setting) as `<python> -X utf8 <script> report`; it needs no shebang or exec bit. |
| `apply`  | The apply session's first message. `{decisions}` appears once and is replaced by the decisions file's absolute path.                                                                                |
| `folder` | The apply session's working folder; `~` is the home folder.                                                                                                                                         |

## docs

| Field           | Meaning                                                                                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `globalFolders` | `[{ "path", "referenceFiles"?, "subfolders"?, "skip"? }]`: the docs index walks `path`'s top level as instructions, `referenceFiles` as reference, each subfolder in full, and leaves out `skip`. |
| `wikiMain`      | The wiki's main page. The first plugin that names one wins.                                                                                                                                       |
| `linkPrefixes`  | `{ "acme:": "acme@acme-marketplace" }`: a wiki link `acme:<skill>` opens that skill in the install with that key.                                                                                 |

## liveView

| Field           | Meaning                                                                                                                              |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `open`, `close` | Command patterns whose successful Bash call opens or closes the session's Live view.                                                 |
| `probe`         | Optional `{ "file": "<path from the plugin root>", "entry": "<C# entry>", "runner": "unityScript" }` (`live-view` skill, The probe). |

A command pattern is `{ "program", "words", "valueFlags"?, "projectPathFlag"?, "projectPathVariable"? }`. `program`
matches the base name of a command segment's first word (a `python` before a `*.py` program is skipped). `words` must
follow in order, once flags and the values of `valueFlags` are skipped. `projectPathFlag` and `projectPathVariable`
give the project folder.

## labels

| Field    | Meaning                                                                                                |
| -------- | ------------------------------------------------------------------------------------------------------ |
| `script` | The `doc-trial` Python script Labels mode runs: a path from `/`, `~` or a drive letter (`~` expanded). |

The app runs `script` with Python (`<python> -X utf8 <script> …`), with no shell, as `labels criteria|examples|show … --json`,
`label …` and `example drop|undrop …`, and reads only its JSON. It opens no suite or label file itself, and watches only
the folders the `labels criteria` reply names in `watch`. A relative path or a bare program name is refused.

```json
"labels": { "script": "~/tools/doc-trial/doc-trial" }
```

## checks

The commands a manager's worker runs to check its work, and its test files. The worker stop gate blocks a stop while a
check the change needs failed, went stale or never ran, and the manager's stop event reports each check's state and
the tests deleted or skipped (`docs/features/worker-stop-gates/design.md`).

| Field       | Meaning                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------- |
| `commands`  | Check commands: `{ "kind", "repo"?, "paths"?, "whole"?, "program", "words", "valueFlags"? }`. |
| `testFiles` | Test files: `{ "repo"?, "files", "skipMarkers" }`.                                            |

- `kind` names the check (`tests`, `live`, `typecheck`); the app treats every kind alike.
- `repo` limits an entry to clones whose origin repo name it is (`acme-app`); left out, the entry applies to every
  clone.
- `paths` are repo-relative globs (`*` inside a segment, `**` any number of segments): a matching file that changed
  since the clone's base (the merge base with its default remote branch) needs a fresh passing run of this kind.
  Entries of one kind pool their `paths`. Left out, the kind is never required, and only a failed run counts.
- `whole: true` makes a filtered run count for nothing: a matching command with arguments past `words`
  (`npm test -- a.test.ts`). Set it on a kind whose bare command checks everything.
- `program`, `words` and `valueFlags` are a command pattern, matched as `liveView` matches. A Bash call whose
  command matches is a run of that kind, in the clone its line `cd`s into or else the session's folder; it passed
  when its result is not an error. A segment followed by `|`, `;`, `||` or `&`, and a call run in the background,
  records no run, since the line's exit code is not its own; after `&&`, only a passing line counts. The check reads
  no `projectPathFlag` or `projectPathVariable`. Give a kind whose subcommands differ one entry per
  subcommand that checks (`["run", "drive", "click"]`, not `["run", "drive"]`), so `start` or `help` never count.
- `files` are repo-relative globs of test files, and `skipMarkers` the texts whose appearance on an added line skips
  a test (`it.skip(`, `[Ignore`). A text that starts with a word character matches only at a word start, so
  `it.skip(` does not match `wait.skip(`.

```json
"checks": {
  "commands": [
    { "kind": "tests", "repo": "acme-app", "paths": ["src/**"], "program": "npm", "words": ["test"], "whole": true },
    { "kind": "live", "repo": "acme-app", "paths": ["src/**/page/**"], "program": "npm", "words": ["run", "drive", "click"] }
  ],
  "testFiles": [{ "repo": "acme-app", "files": ["**/*.test.ts"], "skipMarkers": ["it.skip(", "describe.skip(", "it.todo("] }]
}
```

## Checking it

The file is done when:

- it parses as JSON and holds `"version": 1`
- the app's title bar shows no config problem naming the plugin, after the plugin is installed or updated
- each feature it binds leaves its empty state: a declared workflow lists in Settings, a retro, backlog, factory or labels
  strategy shows as a choice, docs folders show in Docs mode
- a session that loads each claimed skill shows that workflow on its row
