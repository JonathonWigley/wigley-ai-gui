# Labels mode — settled design

**Contents**

- **Scope** — what Labels covers, and what stays out.
- **Binding** — the `labels` key in `auri.json`, and how the app runs doc-trial.
- **The mode** — the plugin, the three panes, the scopes, settings and keys.
- **Criteria** — each row, the order, the shortfall.
- **Examples** — each row, the filters, the cursor.
- **The judge view** — the criterion, the task, the record text, the note line.
- **Answers** — yes, no, not applicable, skip, note, drop and undo.
- **States** — unbound, loading, refused, and each empty pane, with their copy.
- **Privacy** — what may sit in a slot, a log or a toast.
- **Seams** — the one place doc-trial runs, the channel, the slot, the self-test fixture.

Labels is the place the user labels doc-trial's grader examples: for each criterion, whether the judge should pass
or fail each example. It shows how close each criterion is to calibrating, filters a criterion's examples, and shows
each example as the judge reads it. The user answers with one key per answer. doc-trial is the one reader and writer
of the suite and the private home; the app runs it and reads its JSON. A decision here stands unless the user
changes it.

## Scope

- Labels lists the criteria doc-trial reports, the examples cut for each criterion, and one example at a time as
  the judge reads it.
- The user answers yes, no or not applicable, skips, adds a note, drops or undrops an example, and undoes answers.
- Out of scope: cutting new examples, editing criteria, running calibration, a full-record toggle (the judge view
  is the labelled text), and a link from Factory.

## Binding

- A plugin binds Labels with `labels: { "script": "<path>" }` in its `auri.json`
  (`docs/features/feature-contributions/design.md`). The script is doc-trial's Python entry file. The app expands a
  leading `~` and runs `<python> -X utf8 <script> <args>` with the Python `resolveProgram('python')` gives, as the
  unity-pool and docs plugins run their scripts, so it runs on macOS and Windows alike. No Python, or no file at the
  path, is the mode's problem line.
- The `labels.strategy` setting picks the binding plugin, `''` picking the only one installed, as
  `backlog.strategy` does. With no plugin binding Labels, the mode shows its unbound state.
- `src/plugins/labels/main/doc-trial-cli.ts` is the only place the app runs doc-trial. It runs the commands below
  through `services.processes` and checks the `schema` string of each JSON reply. doc-trial's README holds the shapes.
  - `labels criteria --json`, `labels examples <criterion> --json`, `labels show <criterion> <example> --json`
  - `label <criterion> <example> yes|no|na [--note <text>] --json`, `label <criterion> <example> --undo --json`
  - `example drop <example> --reason <text>`, `example undrop <example>`
- Exit 4 is a refusal: its last non-empty stderr line is the problem. Any other non-zero exit reads
  `doc-trial <verb> exited <code>`, and a timeout `doc-trial <verb> timed out`, where `<verb>` is the command's name:
  `label`, `labels criteria`, `labels examples`, `labels show`, `example drop` or `example undrop`.
- The app passes a note and a drop reason glued to their flag (`--note=<text>`, `--reason=<text>`), so a value
  that starts with `-` is never read as an option.
- Main watches only the folders the criteria reply names in `watch`, with a 2 s debounce, and reads again on a
  change. It never opens a suite, private-home or label file itself.

## The mode

- The `labels` plugin has a main part, a page part and a layout (`labels.layout`). `Space k l` shows Labels;
  pressed again while Labels shows, it does nothing. The mode has no side bar. Its icon is `tag`.
- The page holds three panes side by side: criteria, examples, and the judge view.

  ```
  [criteria: status · rows]  │  [examples: header · home and state chips · / box · rows]  │  [judge: head · criterion · task · record · note · keys]
  ```

- The layout's parts: `criteria`, `status`, `criterionRow` (kit scope `labels.criteria`); `examples`, `filters`,
  `exampleRow`, `empty` (`labels.examples`); `judge`, `judgeItem` (`labels.judge`).
- Scopes: `labels.criteria`, `labels.examples`, `labels.judge`, and `labels.box` (the text filter, the note box or
  the drop-reason box, pushed while open; one at a time). A base scope change closes the open box.
- Settings: `strategy` (the binding plugin) and `layout` (the layout's name).
- The title bar shows `Labels` with the cursor criterion's id, or `No criterion`.
- Keys, all checked against `docs/keymap.md` and `src/plugins/keymap.ts`:

  | Key | Scope | Action |
  |---|---|---|
  | `Space k l` | any | show Labels |
  | `j` `k` `gg` `G` | criteria, examples | move a row |
  | `j` `k` `gg` `G` | judge | scroll a line, or to the top or end |
  | `Enter` | criteria | focus the examples |
  | `Enter` | examples | focus the judge view |
  | `y` / `n` / `a` | examples, judge | answer yes / no / not applicable, then move to the next example to label |
  | `s` | examples, judge | skip: write nothing and move to the next example to label |
  | `i` | examples, judge | open the note box (`Enter` keeps the note, `Esc` cancels) |
  | `x` | examples, judge | drop: open the drop-reason box; on a dropped example, undrop it |
  | `u` | criteria, examples, judge | undo the sitting's last answer and return to its example |
  | `f` | examples | cycle the home filter: all, private, public |
  | `t` | examples | cycle the state filter: to label, labelled, stale, dropped, all |
  | `/` | examples | filter by id: `Enter` keeps it, `Esc` clears it |
  | `za` | judge | open or close the criterion body |
  | `R` | criteria, examples | rescan the labels |
  | `Ctrl+j` / `Ctrl+k` | examples, judge | scroll the judge view a line (with `Shift`, half a page) |
  | `Ctrl+n` | criteria, examples, judge | new session |
  | `Alt+h` / `Alt+l` | core | criteria ↔ examples ↔ judge |
  | `Alt+j` / `Alt+k` | core | between stacked panes: criteria ↕ examples ↕ judge |
  | `Enter` / `Esc` | box | accept / cancel the open box |

  `a` answers not applicable here rather than entering a box, and `i` is the one key that opens a box for typing.
  Every non-vim key gets its anchor where it acts (`AGENTS.md` § Key hints): `R` and `u` in the criteria header;
  `/` and `R` in the examples header; `f` and `t` on their chip groups; the answer keys in the cursor prompt of the
  example cursor row and in the judge's key row; `za` on the criterion body's header. The cursor prompt and the key
  row show only what applies: a dropped example shows `x undrop` and `u undo`; any other shows `y yes`, `n no`,
  `a n/a`, `s skip`, `i note`, `x drop` and `u undo`.

## Criteria

- One row per criterion doc-trial reports. A row shows its id, two bars for the test half (`yes <n>/<need>` and
  `no <n>/<need>`), and `n/a <n> · stale <n> · dropped <n>`. A decisive calibration adds a `calibrated` Tag.
- The row's end shows `<distance> to go`, or `ready` at 0, where the distance is
  `max(0, need − test yes) + max(0, need − test no)`.
- Rows are ordered by that distance, nearest first, then by id.
- The shortfall: `pool short <n>` (a warning Tag) shows when the unlabelled test examples are fewer than the
  distance, `n` being the difference. The unlabelled test examples are the test pool less its yes, no and n/a
  labels. Adding examples is outside Labels.
- The counts always count the criterion's whole pool, whatever the example filters.

## Examples

- The examples pane lists the cursor criterion's examples in doc-trial's order (by id): every example cut for it
  or for no criterion, dropped ones included.
- A row shows a lock Icon when the example is private, its id, its split (`test` or `dev`), its answer (`yes`,
  `no`, `n/a`, the old answer with `stale`, `dropped`, or `—` for none) and the first line of its task.
- Filters, combined:
  - home (`f`, or a chip): all, private, public
  - state (`t`, or a chip): to label (default), labelled, stale, dropped, all. To label holds every example that is
    not dropped and has no answer or a stale one. Labelled holds the current answers that are not stale.
  - `/`: a case-insensitive substring of the id
- A filter change or a read keeps the cursor on its example while that example still shows, else moves it to the
  row now at its place.
- `labels.place` keeps the page's place across a reload: the cursor criterion and example ids, the two filters and
  the text filter.

## The judge view

- The judge view shows the cursor example as doc-trial's `labels show` returns it:
  - a head: the example id, a lock Icon and a `private` Tag when private, the split and the answer
  - the criterion: `Criterion <id>`, its body as markdown, open until `za` closes it
  - `Task`: the task text
  - `Record`: the example text exactly as the judge reads it
  - a dropped example's `Dropped: <reason>`
  - the note line
  - the key row
- The task and the record draw as preformatted text in the mono font, wrapped, never as markdown. The user labels
  what the judge reads: markdown would collapse whitespace, hide markup and draw links and HTML the judge sees as
  plain characters.
- The note line reads, the first that holds: `Note, sent with the next answer: <note>`; `Note: <note>` for the
  current answer's note; `No note.`

## Answers

- `y`, `n` and `a` each write one row through doc-trial. Calibration and the queue skip a not-applicable answer.
- After an answer, the cursor moves to the next example in the filtered list, after the answered one, that needs a
  label (no answer or a stale one, not dropped), wrapping to the list's start. With none, it stays.
- `s` writes nothing and moves the cursor the same way. The example stays unlabelled.
- `i` keeps a note for the cursor example. The note goes with the next answer the user gives that example, and
  shows in the note line until then. One note waits at a time; a note for another example replaces it, and an empty
  note clears it.
- `x` opens the drop-reason box. The reason is required: an empty one toasts `A drop needs a reason`. Drop writes
  `dropped = "<reason>"` into the example's `example.toml` through doc-trial; the files stay. Labelling, the pool
  counts and calibration skip a dropped example. `x` on a dropped example undrops it at once.
- An answer key on a dropped example writes nothing and toasts `<example> is dropped: x undrops it`.
- `u` undoes the sitting's most recent answer: doc-trial appends a row restoring the answer before it, or clears
  it. The cursor returns to that example, on its criterion. When the filters hide it, the cursor stays and the toast
  reads `Undid <example>; the filters hide it`. When the example is no longer cut for that criterion, the cursor stays
  and the toast reads `Undid <example>; it is no longer cut for <criterion>`. With nothing to undo, the toast reads
  `Nothing to undo`. Main keeps the sitting's stack in memory; it ends when the app quits. Undo covers answers only;
  undrop undoes a drop.
- A refused write toasts doc-trial's problem line and changes nothing on the page.

## States

The criteria pane's status line and each pane's empty line, verbatim:

| State | Where | Copy |
|---|---|---|
| unbound | criteria status, other panes empty | `No plugin binds Labels: add a "labels" section to a plugin's auri.json.`, then the pick's problem line when it has one |
| loading | criteria status | `Reading the labels…` |
| refused | criteria status, in `error` tone, over the last criteria read | `<problem>`, then the `R` hint |
| no criteria | criteria pane | `The suite has no criteria.` |
| examples being read | examples pane | `Reading examples…` |
| examples read failed | examples pane | `<problem>` |
| no examples | examples pane | `No examples are cut for <criterion>.` |
| filtered to none | examples pane | `No examples match these filters.`, then the `t` hint |
| no example picked | judge | `Pick an example.` |
| example being read | judge | `Reading the example…` |
| example read failed | judge | `<problem>` |

## Privacy

- A slot can be read by any agent session through `read_state`, and an agent sends what it reads to its model
  provider. So the `labels.state` slot holds only the status, the problem line, `need` and each criterion's id and
  counts. The `labels.place` slot holds ids and filters only.
- Example rows (with their task line) and the judge view travel only over the plugin's own channel, page to main.
  No log line, toast or plugin data file holds a task, a record or a note; a log line or toast may name an id.
- Writes are channel calls the page alone makes, never commands, so no session can write a label for an example it
  names. A session can still move the cursor through `run_command` and then run a page command that writes, so every
  such command is `risky`: the three answers, `drop` (which also undrops), `undo` and `boxAccept`. `run_command`
  runs one only on the user's Allow, and refuses it from a session with no user watching; the keys, the demo and the
  self-test run them unasked. Page commands act on the cursor and take no argument; the click commands take only an
  id or a filter value.
- A note on a private example stays in the private home: doc-trial writes the committed row with an empty note.

## Seams

- `main/doc-trial-cli.ts` is the one place doc-trial runs. Main's tests drive a fake of its `DocTrialCli`
  interface; its own tests drive a fake `ProcessRunner`.
- The channel (`LabelsChannel` in `contract.ts`): `examples`, `show`, `answer`, `undo`, `drop` and `undrop` from the
  page; `changed` from main after each read of the criteria that succeeds and after each write, when the page reads again.
- The `labels.state` slot carries the criteria to the page, already in order: main sorts them by
  `distanceToCalibrate` in `contract.ts`, the one home of the order rule. The page's state rules
  (`page/labels-state.ts`) are pure: filters, cursor moves, the next example to label, the waiting note and the undo
  return.
- Outside a live run (the self-test and a drive run) the binding is a fixture: a stand-in `doc-trial` Python script
  and its `suite/state.json`, written at start into the run's home under `dev/labels-fixture/` when it holds none, so
  a run needs no doc-trial installed. A drive run's `labels.seed` writes it again in its first state and drops any
  `labels.bindScript` override, and `labels.bindScript` binds another script (or none, the unbound state) for the
  run, so a drive check can reach a real doc-trial, the unbound state or a refusing script.
- The demo step writes the fixture into its scratch folder and holds a `docTrialCli` over it in place of whatever
  binds Labels for the step's length, in every run mode; its writes change that copy only.
