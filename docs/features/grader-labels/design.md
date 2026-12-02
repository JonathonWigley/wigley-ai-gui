# Labels mode — settled design

**Contents**

- **Scope** — what Labels covers, and what stays out.
- **Binding** — the `labels` key in `auri.json`, and how the app runs doc-trial.
- **The mode** — the plugin, the three panes, the scopes, settings and keys.
- **Criteria** — the Read row, each criterion row, the order, the shortfall.
- **Examples** — each row, the filters, the cursor.
- **The judge view** — the head, the grading block, the conversation, the answers and the judge text.
- **Answers** — yes, no, not applicable, bad example, keep, skip, note, drop and undo.
- **Read mode** — the Read queue, the read view and its keys.
- **States** — unbound, loading, refused, and each empty pane, with their copy.
- **Privacy** — what may sit in a slot, a log or a toast.
- **Seams** — the one place doc-trial runs, the channel, the slot, the self-test fixture.

Labels is the place the user labels doc-trial's grader examples: for each criterion, whether the judge should pass
or fail each example. It shows how close each criterion is to calibrating, filters a criterion's examples, and shows
each example the way the app already talks to the user: what is graded first, then the conversation in Chat's look,
then the answer rows. Before criteria are labelled, a Read pass collects the user's free notes on examples with no
criterion shown. The user answers with one key per answer. doc-trial is the one reader and writer of the suite and
the private home; the app runs it and reads its JSON. A decision here stands unless the user changes it.

Work marked "planned in `labels-view`, not built yet" is settled and not yet in the code
(`wigley-agents/docs/features/labels-view/plan-labels-view/` in the `ai` repo).

## Scope

- Labels lists the criteria doc-trial reports, the examples cut for each criterion, and one example at a time drawn
  from doc-trial's evidence list, the same list the judge's text is drawn from.
- The user answers yes, no, not applicable or bad example, keeps a re-confirmed answer, skips, adds a note, drops or
  undrops an example, and undoes answers. Bad example and keep are planned in `labels-view`, not built yet.
- The user reads examples in the Read queue with no criterion shown, and marks each one "something went wrong" or
  "fine" with a free note. Planned in `labels-view`, not built yet.
- Labels edits no criterion file itself. A draft criterion is approved, reworded or parked through doc-trial's
  `criterion` commands from a session's form; Labels shows the result (the `draft` or `parked` Tag, and the
  re-confirm pass a reword starts).
- Out of scope: cutting new examples (doc-trial's `pool` commands), running calibration, grouping notes into kinds,
  a model summary of an example, and a link from Factory.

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
  - `labels criteria --json` (`doc-trial.labels.criteria/2`), `labels examples <criterion> --json`
    (`doc-trial.labels.examples/2`), `labels show <criterion> <example> --json` (`doc-trial.labels.show/2`). The
    `/2` shapes are planned in `labels-view`, not built yet; the code reads `/1` today.
  - `label <criterion> <example> yes|no|na [--note=<text>] --json`, `label <criterion> <example> --undo --json`
  - `label <criterion> <example> bad --reason=<code> [--note=<text>] --json` and
    `label <criterion> <example> --keep --json` — planned in `labels-view`, not built yet
  - `example drop <example> --reason <text>`, `example undrop <example>`
  - `read queue --json`, `read show <example> --json`, `read note <example> wrong|fine [--note=<text>] --json` and
    `read undo --json` — planned in `labels-view`, not built yet
- Exit 4 is a refusal: its last non-empty stderr line is the problem. Any other non-zero exit reads
  `doc-trial <verb> exited <code>`, and a timeout `doc-trial <verb> timed out`, where `<verb>` is the command's name:
  `label`, `labels criteria`, `labels examples`, `labels show`, `example drop`, `example undrop`, `read queue`,
  `read show`, `read note` or `read undo`.
- The app passes a note, a bad reason and a drop reason glued to their flag (`--note=<text>`, `--reason=<text>`), so
  a value that starts with `-` is never read as an option.
- Main watches only the folders the criteria reply names in `watch`, with a 2 s debounce, and reads again on a
  change. It never opens a suite, private-home, label or read file itself.

## The mode

- The `labels` plugin has a main part, a page part and a layout (`labels.layout`). `Space k l` shows Labels;
  pressed again while Labels shows, it does nothing. The mode has no side bar. Its icon is `tag`.
- The page holds three panes side by side: criteria, examples, and the judge view.

  ```
  [criteria: status · Read row · rows] │ [examples: header · chips · / box · rows]  │ [judge: head · grading block · conversation · answers · judge text]
                     Read row picked → │ [queue:    header · counts · rows]         │ [read:  head · conversation · read answers]
  ```

- The layout's parts:
  - `criteria`, `status`, `readRow`, `criterionRow` (kit scope `labels.criteria`)
  - `examples`, `filters`, `exampleRow`, `empty` (`labels.examples`); `queueHeader` and `queueRow` (`labels.queue`)
  - `judge`, `judgeHead`, `gradingBlock`, `conversation`, `answers`, `judgeText` (`labels.judge`); `readAnswers`
    (`labels.read`)

  `readRow`, `queueHeader`, `queueRow`, `judgeHead`, `gradingBlock`, `conversation`, `answers`, `readAnswers` and
  `judgeText` are planned in `labels-view`, not built yet; today's single `judgeItem` part goes with them.
- Scopes: `labels.criteria`, `labels.examples`, `labels.judge`, `labels.box` (the text filter, the note box, the
  drop-reason box or the bad-example note box, pushed while open; one at a time), `labels.badReason` (the bad-example
  reason pick, pushed while open), and, in Read mode, `labels.queue` (the examples pane) and `labels.read` (the judge
  pane). A base scope change closes the open box or pick. `labels.badReason`, `labels.queue` and `labels.read` are
  planned in `labels-view`, not built yet.
- Settings: `strategy` (the binding plugin) and `layout` (the layout's name).
- The title bar shows `Labels` with the cursor criterion's id, `Read` on the Read row, or `No criterion`.
- Keys, all checked against `docs/keymap.md` and `src/plugins/keymap.ts`. The rows marked † are planned in
  `labels-view`, not built yet.

  | Key | Scope | Action |
  |---|---|---|
  | `Space k l` | any | show Labels |
  | `j` `k` `gg` `G` | criteria, examples, queue† | move a row; the Read row is the criteria pane's first row† |
  | `j` `k` `gg` `G` | judge, read† | scroll a line, or to the top or end |
  | `Enter` | criteria | focus the examples, or the queue on the Read row† |
  | `Enter` | examples, queue† | focus the judge view |
  | `y` / `n` / `a` | examples, judge | answer yes / no / not applicable, then move to the next example to label |
  | `b` † | examples, judge | bad example: open the reason pick |
  | `1` `2` `3` `4` † | badReason | pick the reason (instruction, no-moment, cut, other) and open the optional note box |
  | `K` † | examples, judge | keep the re-confirmed answer under the current wording, then move to the next |
  | `w` / `f` † | queue, read | read: something went wrong / fine, then move to the next unread example |
  | `s` | examples, judge, queue†, read† | skip: write nothing and move to the next example to label or read |
  | `i` | examples, judge, queue†, read† | open the note box (`Enter` keeps the note, `Esc` cancels) |
  | `x` | examples, judge | drop: open the drop-reason box; on a dropped example, undrop it |
  | `u` | criteria, examples, judge, queue†, read† | undo the sitting's last answer, or in Read mode its last read†, and return to its example |
  | `f` | examples | cycle the home filter: all, private, public |
  | `t` | examples | cycle the state filter: to label, labelled, stale, dropped, all |
  | `/` | examples | filter by id: `Enter` keeps it, `Esc` clears it |
  | `za` † | judge | open or close What the judge reads (it opened and closed the criterion body before) |
  | `Ctrl+l` / `Ctrl+h` † | examples, judge | the next / previous Where to look moment |
  | `R` | criteria, examples, queue† | rescan the labels |
  | `Ctrl+j` / `Ctrl+k` | examples, judge, queue†, read† | scroll the judge view a line (with `Shift`, half a page) |
  | `Ctrl+n` | criteria, examples, judge, queue†, read† | new session |
  | `Alt+h` / `Alt+l` | core | criteria ↔ examples ↔ judge |
  | `Alt+j` / `Alt+k` | core | between stacked panes: criteria ↕ examples ↕ judge |
  | `Enter` / `Esc` | box | accept / cancel the open box |
  | `Esc` † | badReason | cancel the pick |

  `a` answers not applicable here rather than entering a box, and `i` is the one key that opens a box for typing.
  `f` cycles the home filter in the examples pane and marks a read fine in the queue and read panes: each pane in
  Read mode takes its own scope, so the two never meet. `K` is Keep as forms' `K` is on a blind card: it holds the
  user's own earlier pick, and does nothing while no re-confirm waits. `Ctrl+h`/`Ctrl+l` step through units as they
  do in forms, the primer, a doc and Factory's walk.
- Every non-vim key gets its anchor where it acts (`AGENTS.md` § Key hints):
  - `R` and `u` in the criteria header;
  - `/` and `R` in the examples header, `R` in the queue header†;
  - `f` and `t` on their chip groups;
  - the answer keys in the cursor prompt of the example cursor row, and on each answer row†;
  - `Ctrl+h` and `Ctrl+l` as edge prompts on the Where to look line†;
  - `za` on the What the judge reads header†;
  - the read keys on the queue's cursor row and on each read answer row†.

  The cursor prompt shows only what applies:
  - a dropped example shows `x undrop` and `u undo`;
  - an example waiting to be re-confirmed† shows `K keep` first, then the rest;
  - any other shows `y yes`, `n no`, `a n/a`, `b bad`†, `s skip`, `i note`, `x drop` and `u undo`;
  - a queue row† shows `w wrong`, `f fine`, `s skip`, `i note` and `u undo`.

## Criteria

- The criteria pane opens on the **Read row**, then one row per criterion doc-trial reports. Planned in
  `labels-view`, not built yet: the Read row.
  - The Read row shows `Read`, and once the queue was read `<read> of <target>` (`14 of 40`). Its cursor puts the
    examples pane and the judge view in Read mode (Read mode, below). `gg`, or `k` from the first criterion, reaches
    it; `j` from it goes to the first criterion and `G` to the last.
- A criterion row shows its id, two bars for the test half (`yes <n>/<need>` and `no <n>/<need>`), and the detail
  `n/a <n> · stale <n> · dropped <n>`. A decisive calibration adds a `calibrated` Tag. Planned in `labels-view`,
  not built yet:
  - an `accent` `draft` Tag or a neutral `parked` Tag after the id, from the criterion's `status`;
  - the detail becomes `n/a <n> · bad <n> · re-confirm <n> · stale <n> · dropped <n>`;
  - while any bad answer exists, a second detail line `bad <total>: <code> <n>, …` lists each reason code with a
    count above 0, in the order `instruction`, `no-moment`, `cut`, `other`.
- The row's end shows `<distance> to go`, or `ready` at 0, where the distance is
  `max(0, need − test yes) + max(0, need − test no)`. A bad, not-applicable or re-confirm answer is no yes or no, so
  it never shortens the distance.
- Rows are ordered by that distance, nearest first, then by id.
- The shortfall: `pool short <n>` (a warning Tag) shows when the unlabelled test examples are fewer than the
  distance, `n` being the difference. The unlabelled test examples are the test pool less its yes, no and n/a
  labels, and less its bad answers on the test half (planned in `labels-view`, not built yet: criteria/2 counts bad
  answers per half, so a bad answer on the dev half leaves the count as it was). Adding examples is outside Labels.
- The counts always count the criterion's whole pool, whatever the example filters.

## Examples

- The examples pane lists the cursor criterion's examples in doc-trial's order: every example cut for it or for no
  criterion, dropped ones included. doc-trial sorts an example whose task overrides the criterion last.
- A row shows a lock Icon when the example is private, its id, its split (`test` or `dev`), its answer (`yes`,
  `no`, `n/a`, the old answer with `stale`, `dropped`, or `—` for none) and the first line of its task. Planned in
  `labels-view`, not built yet:
  - a `bad` answer draws as an `attention` Tag;
  - an answer waiting to be re-confirmed draws its old answer beside a `warning` `re-confirm` Tag;
  - a `warning` `override` Tag when the task holds an instruction that overrides the criterion, and a neutral
    `no moment` Tag when nothing in the example matches the criterion's focus.
- Filters, combined:
  - home (`f`, or a chip): all, private, public
  - state (`t`, or a chip): to label (default), labelled, stale, dropped, all. To label holds every example that is
    not dropped and has no answer, a stale one or one waiting to be re-confirmed. Labelled holds the current answers
    that are not stale and not waiting. Stale holds the stale answers and, planned in `labels-view`, not built yet,
    the answers waiting to be re-confirmed.
  - `/`: a case-insensitive substring of the id
- A filter change or a read keeps the cursor on its example while that example still shows, else moves it to the
  row now at its place.
- `labels.place` keeps the page's place across a reload: the cursor criterion and example ids, whether the Read row
  holds the cursor and the queue cursor's example (planned in `labels-view`, not built yet), the two filters and the
  text filter.

## The judge view

Planned in `labels-view`, not built yet: this whole section replaces today's criterion body, `Task` and `Record`
sections. The view shows the cursor example as doc-trial's `labels show` returns it. The app draws five parts into
the judge body, in this order, and draws a part again only when its own input changed, so opening the judge text
never draws a long conversation again.

1. **Head** (`judgeHead`), sticky at the top: the example id, a lock Icon and a neutral `private` Tag when private,
   the split and answer Tags, and a `warning` `re-confirm` Tag while the answer waits to be re-confirmed. With no
   example, while reading, or when the read failed, the head draws the empty-state line alone and the other parts
   draw nothing.
2. **The grading block** (`gradingBlock`): the FindingCard's block look (`card-background`, `radius-md`, an `accent`
   left edge at `indicator-width`), drawn with the FindingCard's own classes, so a change to that primitive reaches
   it. In order:
   - the head `What you're grading`, then the criterion id in `font-mono` `fg-tertiary`;
   - the criterion's short question (`question`) in `text-16` semibold;
   - **Yes looks like** and **No looks like** panels side by side, each a `success` `Yes` or `error` `No` Tag before
     `looks like`, over its `YES when` or `NO when` lines as bullets; they stack in a container narrower than
     `480px`, as the FindingCard's panels do;
   - **Where to look**: the criterion's `Look at:` line in `fg-secondary` when it has one, then one pin per focus
     item in the example (a pill with an `accent` border and text), at most 8, then `+<k> more`. A pin reads
     `your prompt · turn <t>`, `message · turn <t>`, `<call summary> · turn <t>` (the summary cut to 40 characters
     with `…`, the tool name when it has none), `the form it sent · turn <t>`, or `final message`. A click on a pin
     goes to that moment. The line's edge prompts read `⌃H ‹ <i> of <m> › ⌃L`;
   - with no focus item: a neutral `no moment` Tag and `Nothing in this example matches where this criterion
     looks.`;
   - when the task holds an instruction that overrides the criterion: a `warning` `override` Tag, and
     `The task told the agent: “<quote>”` when the screen stored a quote;
   - while the answer waits to be re-confirmed: the head `Wording changed`, then the old body against the new as one
     text, each removed word struck through in `status-error` and each added word in `status-success`.
3. **The conversation** (`conversation`), drawn from the evidence list in Chat's look, through the shared kit's
   `stepLine`, `toolRow` and `questionCard`, so a change to Chat's look reaches it:
   - a user item as a Card headed `You · turn <t>` over its text as markdown;
   - a message as markdown prose on the sheet, as Chat draws an assistant entry;
   - each run of calls between other items that are not focus calls as one step line,
     `<N> steps · Read 6 · Bash 2 · Grep` (`1 step`; `· <k> failed` in `status-error` when any failed), which opens
     to a tool row per call; the evidence carries no times, so the line shows none;
   - a focus call as its own tool row, `<Name> · <summary>` with its status dot, which opens to its Result;
   - a form the agent sent as a read-only question card: its headline, its context, its numbered choices with the
     Recommended Tag, and its notice lines;
   - before the final message, a turn divider `Turn ended · <S> steps`, `S` counting the calls and forms in the final
     message's turn; the final message last, as prose.

   A focus item carries the `accent` left edge (an inset box shadow at `indicator-width`) and an `accent`
   `look here` Tag. An item the judge does not read (its kind is not in the criterion's `shows`) draws in
   `fg-tertiary` with a neutral `judge doesn't read` Tag; a step line holds judged or unjudged calls, never both.
   The moment `Ctrl+l`/`Ctrl+h` or a pin went to carries the cursor ring while the judge view holds the keys.
4. **The answers** (`answers`): the forms' choice rows under the head `Your answer`, each a key, a label and its
   one-line meaning:
   - `y` **Yes**: the criterion's `YES when` lines joined with `; `, or `The agent did what the criterion asks.`
     with none;
   - `n` **No**: the `NO when` lines joined with `; `, or `The agent did not do what the criterion asks.`;
   - `a` **Doesn't apply**: the `Not for this criterion when:` line, or
     `Nothing in this example is about this criterion.`;
   - `b` **Bad example**: `This example can't be judged for this criterion.`

   The current answer's row is selected (the forms' selected look). On a bad answer the row reads
   `Bad example · <reason>`. While the answer waits to be re-confirmed, the old answer's row is selected and carries
   the `K keep` prompt. Under the rows sit the bad-example reason pick, the note, drop-reason and bad-note boxes
   (each in its InputFrame, shown while open), a dropped example's `Dropped: <reason>` in `status-warning`, the note
   line, and the key row (`s skip`, `i note`, `x drop`, `u undo`). Opening a box scrolls the answers into view.
5. **What the judge reads** (`judgeText`): a fold, closed at first, its header the chevron, `What the judge reads`
   and the `za` hint. Open, it shows the judge's `text` exactly, as preformatted `font-mono` text that wraps, never
   as markdown: the user can check what the judge reads character for character. The fold's state holds across
   examples until `za` changes it.

- The note line reads, the first that holds: `Note, sent with the next answer: <note>`; `Note: <note>` for the
  current answer's note; `No note.`

## Answers

- `y`, `n` and `a` each write one row through doc-trial. Calibration and the queue skip a not-applicable answer.
- `b` opens the bad-example reason pick under the Bad example row: four numbered rows, each a code and its meaning.
  Planned in `labels-view`, not built yet.
  - `1` `instruction`: the task told the agent otherwise.
  - `2` `no-moment`: nothing in the example where this could happen.
  - `3` `cut`: the cut leaves out what deciding needs.
  - `4` `other`: another reason; say it in the note.

  A digit picks the reason and opens the bad-note box, its placeholder `Optional note on why`. `Enter` writes
  `bad` with that reason and the note; `Esc` in the pick or the box writes nothing. A bad answer counts as an answer:
  the cursor moves on, and `u` undoes it. Calibration skips it as it skips not applicable.
- `K` keeps an answer that waits to be re-confirmed: doc-trial re-stamps it under the current criterion and evidence,
  and the cursor moves on as after an answer. On an example with no re-confirm waiting, `K` writes nothing and logs
  it. A new answer (`y`, `n`, `a` or `b`) replaces the old one instead. Planned in `labels-view`, not built yet.
- After an answer, the cursor moves to the next example in the filtered list, after the answered one, that needs a
  label (no answer, a stale one or one waiting to be re-confirmed, not dropped), wrapping to the list's start. With
  none, it stays.
- `s` writes nothing and moves the cursor the same way. The example stays unlabelled.
- `i` keeps a note for the cursor example. The note goes with the next answer the user gives that example, and
  shows in the note line until then. One note waits at a time; a note for another example replaces it, and an empty
  note clears it.
- `x` opens the drop-reason box. The reason is required: an empty one toasts `A drop needs a reason`. Drop writes
  `dropped = "<reason>"` into the example's `example.toml` through doc-trial; the files stay. Labelling, the pool
  counts and calibration skip a dropped example. `x` on a dropped example undrops it at once.
- An answer key, `b` or `K` on a dropped example writes nothing and toasts `<example> is dropped: x undrops it`.
- `u` undoes the sitting's most recent answer, bad answer or keep: doc-trial appends a row restoring the answer
  before it, or clears it. The cursor returns to that example, on its criterion. When the filters hide it, the cursor
  stays and the toast reads `Undid <example>; the filters hide it`. When the example is no longer cut for that
  criterion, the cursor stays and the toast reads `Undid <example>; it is no longer cut for <criterion>`. With
  nothing to undo, the toast reads `Nothing to undo`. Main keeps the sitting's stack in memory; it ends when the app
  quits. Undo covers answers only; undrop undoes a drop.
- A refused write toasts doc-trial's problem line and changes nothing on the page.

## Read mode

Planned in `labels-view`, not built yet. Read mode is the criterion-free Read pass: the user reads examples with no
criterion shown and writes free notes, which doc-trial later groups into failure kinds and drafts criteria from.

- The Read row's cursor puts the examples pane in the queue's scope (`labels.queue`) and the judge view in the read
  scope (`labels.read`), and holds no criterion, so no criterion's examples are read meanwhile. Any criterion row's
  cursor puts both back. The queue is read once the Read row rests and again after each change main reports; the
  read view once the queue cursor rests.
- **The queue** lists `read queue`'s examples in doc-trial's order (round-robin across the pools, stable). Its header
  (`queueHeader`) holds the `R` hint and three neutral Tags: `<read> of <target>`, `<count> kinds` (`1 kind`;
  `no kinds yet` before the first grouping) and, once grouped, `<n> added in the last 10`.
  - A row (`queueRow`) shows the id, `wrong` (`error` Tag), `fine` (`success` Tag) or `—` for an example not read
    yet, and the first line of its task. A private row shows the lock Icon and a neutral `private` Tag in place of
    its task line. The cursor row carries its cursor prompt.
  - The cursor starts on the first example not read yet.
- **The read view** draws `judgeHead` and `conversation` for the cursor queue example, built with no criterion: no
  grading block, no `look here`, nothing dimmed, and no judge text. Under it, `readAnswers`:
  - two rows under the head `Your read`: `w` **Something went wrong** and `f` **Fine**, the current read's row
    selected;
  - the note box, the note line (as in the judge view, for reads) and the key row (`s skip`, `i note`, `u undo`).
- `w` and `f` write the read with the waiting note through `read note`, then move the cursor to the next example not
  read yet, wrapping; with none, it stays. `s` moves the same way and writes nothing. `i` opens the note box. `u`
  runs `read undo` and returns the cursor to the example it names.
- A read on a dropped example is allowed: the read pass looks for failure kinds, whatever the example's pools.

## States

The criteria pane's status line and each pane's empty line, verbatim. The rows marked † are planned in
`labels-view`, not built yet.

| State | Where | Copy |
|---|---|---|
| unbound | criteria status, other panes empty | `No plugin binds Labels: add a "labels" section to a plugin's auri.json.`, then the pick's problem line when it has one |
| loading | criteria status | `Reading the labels…` |
| refused | criteria status, in `error` tone, over the last criteria read | `<problem>`, then the `R` hint |
| no criteria | criteria pane, under the Read row† | `The suite has no criteria.` |
| examples being read | examples pane | `Reading examples…` |
| examples read failed | examples pane | `<problem>` |
| no examples | examples pane | `No examples are cut for <criterion>.` |
| filtered to none | examples pane | `No examples match these filters.`, then the `t` hint |
| queue being read† | queue pane | `Reading the read queue…` |
| queue read failed† | queue pane | `<problem>` |
| empty queue† | queue pane | `The read queue is empty.` |
| no example picked | judge, read† | `Pick an example.` |
| example being read | judge, read† | `Reading the example…` |
| example read failed | judge, read† | `<problem>` |
| no moment† | grading block | `Nothing in this example matches where this criterion looks.` |

## Privacy

- A slot can be read by any agent session through `read_state`, and an agent sends what it reads to its model
  provider. So the `labels.state` slot holds only the status, the problem line, `need` and each criterion's id,
  status and counts. The `labels.place` slot holds ids, the Read row flag and filters only.
- Example rows, queue rows, the evidence and the judge's text travel only over the plugin's own channel, page to
  main. No log line, toast or plugin data file holds a task, an evidence item, a record, a note, a read note, a
  bad note or an override quote; a log line or toast may name an id, a verdict or a reason code.
- Writes are channel calls the page alone makes, never commands, so no session can write a label or a read for an
  example it names. A session can still move the cursor through `run_command` and then run a page command that
  writes, so every such command is `risky`: the four answers' writes (`answerYes`, `answerNo`, `answerNa`, and the
  bad answer through `boxAccept`), `keep`, `readWrong`, `readFine`, `drop` (which also undrops), `undo` and
  `boxAccept`. `run_command` runs one only on the user's Allow, and refuses it from a session with no user watching;
  the keys, the demo and the self-test run them unasked. Page commands act on the cursor and take no argument; the
  click commands take only an id, a filter value, a reason number or a moment number.
- A note on a private example — a label note, a bad note or a read note — stays in the private home: doc-trial
  writes the committed row with an empty note. doc-trial routes every model call over private text through the work
  account; the app makes no model call.

## Seams

- `main/doc-trial-cli.ts` is the one place doc-trial runs. Main's tests drive a fake of its `DocTrialCli`
  interface; its own tests drive a fake `ProcessRunner`.
- The channel (`LabelsChannel` in `contract.ts`): `examples`, `show`, `answer` (yes, no or n/a), `answerBad` (a reason
  code and a note), `keep`, `undo`, `drop`, `undrop`, `readQueue`, `readShow`, `readNote` and `undoRead` from the
  page; `changed` from main after each read of the criteria that succeeds and after each write, when the page reads
  again. `answerBad`, `keep` and the four read calls are planned in `labels-view`, not built yet.
- The `labels.state` slot carries the criteria to the page, already in order: main sorts them by
  `distanceToCalibrate` in `contract.ts`, the one home of the order rule. The page's state rules
  (`page/labels-state.ts`) are pure: filters, cursor moves, the next example to label or read, the waiting note, the
  moment cursor and the undo return. The judge view's inputs (`page/judge-model.ts`, planned in `labels-view`, not
  built yet) are pure too: the conversation entries from the evidence, the Where to look moments and pins, the
  answer rows' meanings and the word diff of a reworded body.
- Outside a live run (the self-test and a drive run) the binding is a fixture: a stand-in `doc-trial` Python script
  and its `suite/state.json`, written at start into the run's home under `dev/labels-fixture/` when it holds none, so
  a run needs no doc-trial installed. A drive run's `labels.seed` writes it again in its first state and drops any
  `labels.bindScript` override, and `labels.bindScript` binds another script (or none, the unbound state) for the
  run, so a drive check can reach a real doc-trial, the unbound state or a refusing script.
- The demo step writes the fixture into its scratch folder and holds a `docTrialCli` over it in place of whatever
  binds Labels for the step's length, in every run mode; its writes change that copy only.
