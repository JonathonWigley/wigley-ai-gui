# Factory mode — settled design

**Contents**

- **Scope** — what Factory covers, and what stays out.
- **The binding** — the `factory` section of `auri.json` and the strategy pick.
- **Data flow** — the report run, its watch, the schedule join, the state slot.
- **The state** — `factory.state` and what each field holds.
- **The schedule join** — which tasks show, each row's result, the counts and notes.
- **The overview** — the sentence, Needs your attention, the counts, the task table.
- **The walk** — one finding at a time, its card, the decisions.
- **Apply** — the decisions file, the apply session, its steps, the finish.
- **The sample hold** — the sample week the demo step and the self-test publish.
- **How it surfaces** — the dot, the toast and the open on focus.
- **Keys** — the short list; `docs/keymap.md` holds the binds.
- **Seams** — what the plugin reads and offers.

Factory is the place the user sees the week's factory work: which scheduled tasks ran, and which ran late, ran
twice, were paused or were missed; each task's proposals; and each proposal in full. The user decides on each
proposal, walking a task's findings one at a time, and one Apply carries every decision out in a single agent session.
A decision here stands unless the user changes it.

## Scope

- Factory shows every scheduled task due this week, factories or not, and the findings of each factory a bound
  plugin's report names.
- The app knows no factory rule. It draws what the bound plugin's report prints (contract A, below) and hands the
  user's decisions back as a file (contract B). The plugin knows nothing of the app's schedule: the app joins the
  schedule itself.
- Out of scope: history before the current week, a Factory view for another host, and fixing a run that started twice.

## The binding

Factory is a single-strategy feature of `auri.json` (`docs/features/feature-contributions/design.md`), key
`factory`, picked by the `factory.strategy` setting (`''` picks the only one installed). The wigley plugin binds it:

```json
"factory": {
  "report": "scripts/factory/report.py",
  "apply": "/wigley:factory apply {decisions}",
  "folder": "~/Documents/ai"
}
```

| Field    | Meaning |
|----------|---------|
| `label`  | Optional; names the strategy in Settings. |
| `report` | The report script, relative to the plugin's root. The app runs it with Python (`python3`, or the `programs.python` setting) as `<python> -X utf8 <script> report`; it needs no shebang or exec bit. |
| `apply`  | The apply session's first message. `{decisions}` appears once and is replaced by the decisions file's absolute path. |
| `folder` | The apply session's working folder; `~` is the home folder. |

With no pick the overview shows its empty-state line under the heading, worded by `pickProblemText`, and still lists
the week's scheduled tasks with no findings. A refused section is a config problem the contributions registry shows, naming the plugin.

## Data flow

```
report.py report ──► factory main ──► factory.state ──► Factory mode (page)
   ▲  stdout JSON       ▲  joins                           │ decide · apply
   │                    └── scheduling.state               ▼
   └── watch paths change         decisions file ◄── factory.apply ──► chat.launch (apply session)
                                                           ▲
                                  report_factory_step ─────┘ (each decision's result)
```

- Main runs the report at start, on `factory.refresh`, when the pick changes, after an apply finishes, at a local midnight
  that finds no report of the current week, and 2 s after the last change under any folder the report's `watch` names,
  watched recursively so a ledger's `candidates/` counts. A watched path that is not a folder is skipped and logged. Runs
  are serial; a pick change or the stop drops the run in flight and its result.
- A run that exits 2 is the script's refusal: its one stderr line is the error shown. Any other failure shows stderr's
  last non-empty line. A failed run keeps the last good report in the state beside the error.
- Main joins the report with `scheduling.state` on every change of either, and again at the next instant a row's
  result would change by time alone (a due time passing, a new day).

## The state

Main publishes `factory.state` (`FactoryState` in `src/plugins/factory/contract.ts`), which the page reads:

- `status`: `unbound` (no pick), `loading` (before the first report), `ready`, or `error` with `error` set.
- `week`: the week's Monday, the four counts and the notes line.
- `tasks`: one `FactoryTaskRow` per scheduled task due this week.
- `report`: the last good report, or null.
- `decisions`: the user's saved decision per finding, by `<factory>/<slug>`. A finding the newest report no longer lists
  loses its decision and its failure.
- `failures`: the last apply's error per failed finding.
- `apply`: the running or last apply: its phase, its session row, and one step per decision.
- `unseen`: the finished factory runs this week the user has not seen in Factory mode, which the activity item's dot
  shows.
- `batchToastDay`: today's local day while its batch toast waits for a page to show it, else null.

Main keeps `decisions`, `failures`, `apply` (with the running apply's decisions file), the seen runs, and the days of the
last batch toast shown, of a batch toast waiting and of a pending open in `store.json` in the plugin's data folder, through one writer; every change
saves the whole store. A `store.json` that cannot be read or has a field of the wrong type is logged, starts the store
empty, and is never overwritten.

## The schedule join

- **Due this week.** A scheduled task is due this week when one of its schedule's occurrences falls between the week's
  Monday 00:00 and the next Monday 00:00, local time; a run counts by the occurrence it ran for, not by when it
  started. The demo step's sample
  tasks never show.
- **The row's occurrence.** The latest occurrence at or before now in the window, else the first one after now. Rows
  sort by that occurrence, then by name.
- **The factory.** A report factory whose `task` equals the scheduled task's name backs the row. A factory naming a task
  no scheduled task has gets a note.
- **The result**, first match wins:

  | Result | When |
  |---|---|
  | `paused` | the task is paused |
  | `ran-twice` | two or more runs of the occurrence started (running or finished) |
  | `running` | a run of the occurrence is running |
  | `ran-late` | a run finished, and the earliest started more than 15 min after the occurrence |
  | `ran` | a run finished |
  | `failed` | a run failed |
  | `skipped` | a run was skipped |
  | `upcoming` | no run, and the occurrence is less than 15 min ago or still to come |
  | `missed` | no run, and the occurrence is 15 min or more ago |

  A Run now press in the window with no scheduled run of the occurrence stands in for it, never late.
- **To decide.** For a factory row, the findings queued as cards with no saved decision; null for a row with no
  factory.
- **Counts.** Scheduled is every row; ran counts `ran`, `ran-late` and `ran-twice`; paused and missed count their own.
- **Notes.** One plain line per late, twice-started, failed or skipped row, and one per unmatched factory.

## The overview

`DESIGN.md` § Surfaces, Factory, holds the look.

- One sentence on what the tab is.
- **Needs your attention**: the undecided count, the report's blockers, paused tasks and missed runs.
- Four counts (scheduled, ran, paused, missed) and one plain line on late or twice-started runs.
- One table of every task due this week: Scheduled, Result, To decide and a **Review ›** button. A task with no
  factory has no To decide count; its row links its run session.
- Empty states, each one line: `Running the factory report…` in place of the counts and the table until the first
  report comes (before main's first state, and while the first report runs); `No scheduled tasks this week.`, with
  the key that opens Scheduling mode, in place of a table with no row; and, with no pick, the pick problem under the heading, the counts and the table kept.
- 13px body text in a sheet with 16–20px padding, tabular numbers in the table, and no stage dots, funnel or jargon.

## The walk

`DESIGN.md` § Surfaces, Factory, holds the look.

- **Review** (Enter on a row) opens the task's first undecided finding, with "N of M" and a mini-list of the findings
  on the left.
- The card is the findings card, the one shape every finding takes except a Memory Review (below) (`wigley:factory`
  `card.md` § Card in the wigley plugin): the finding's title and `<kind> · from <N> sessions`, then the shared
  `kit.findingCard` drawing the candidate's `card` object, which the report assembles (contract A, schema
  `factory.report/2`). In order: the headline; **What changes**, a Today panel and an After panel, one line per file or
  place, a new one marked `+`; **Why**, the problem and where it was seen or approved; **Performance** beside
  **Confidence**; **Risk and revert**; and **Sources**, folded shut, holding the decision line, the exact old and new
  text as a diff, the occurrences, the claims not checked, the disprove pass and the counts. Performance is a table of
  each case's runs passed Before and After, a model column only when the rows name more than one model, or the
  untested line and what would show it working, or a pairwise track's wins. A null confidence or risk reads `not
  assessed yet`. That is a track's whole card; every other factory's card (the retro's, a watch's) is slim, as the
  review form's: **What changes**, with its build lines (`changes.build`), then **Why**, then **Proof**, the card's
  `challenges` rows (each `{challenge, ok, note}`, plus `caution: true` on a failed row the edit still passes, or
  `null` while not checked, which reads a not-checked line). Each row carries a bar and a mark by its result — ✓ pass
  in the success colour, ! caution in the warning colour, ✗ fail in the error colour — and Proof's edge takes its
  worst shown row's. An exact edit shows its removed and added lines in plain text with only the changed words
  coloured, red removed and green added: a removed line and its added line sharing at least half their words and
  spaces colour the words that differ, and any other removed or added line is coloured whole, as `report.py` draws
  it. The card's `size` sets the rest: a `small` card shows each exact edit under the panels and only Proof's failed
  rows; a `large` card (more than 20 lines added or rewritten in all) heads What changes as an overview, shows every
  Proof row, and folds its exact edits shut under `Exact lines`. No Performance, Confidence or Risk and revert, and
  Sources keeps only the occurrences, the claims not checked and the disprove pass. The app derives none of it: every
  section is the report's, and the shape follows the factory's `kind`.
- On a findings card, Approve, Reject and Keep watching save the decision and open the next finding; an optional reason goes with it.
- **A Memory Review card** draws in place of the findings card for a candidate that carries a `memory_review` object
  (a stale recorded rule, from the decisions-review factory; `FactoryMemoryReview` in `contract.ts`, read through
  `memoryReviewOf(candidate)`, which is `null` on a candidate with none). The report holds its fields as the kind's own: `title`,
  `summary`, `intro`, `rule`, `evidence` (`{lead, text}` rows), `if_discarded`, `record` (`<domain>/D<n>`),
  `replacement` and `sources`, the last two `null` when absent. `cardOf` maps it to the shared
  `memoryReviewCard`'s input, and the default layout's `card` part draws it through `kit.memoryReviewCard`. The card
  opens on the title, the summary and the intro, then The rule; Why it looks stale (the evidence as a bullet list);
  the proposed wording when given; a row of If discarded beside the Record block (its Possibly stale tag) that stacks when narrow; and Sources.
  The decision area offers **Keep** (`rule_keep`), **Discard** (`rule_discard`), **Replace** (`rule_replace`, drawn and
  accepted only when `replacement` is set) and **Later** (`keep`). `decide` refuses any other decision on such a
  card, and the findings card's three decisions on it. The mini-list marks are `✓` kept, `✕` discarded and `✎` replaced.
  A card whose `memory_review` cannot be built falls back to the findings card, and the report adds a blocker.
- A change of the `auto` tier commits without the user and appears in no list,
  decision or end-line count. The commit is the record.
- After the last finding, a summary with **Next task ›** and **Apply**.
- A failed decision shows its error on its card and is undecided again.

## Apply

- Apply runs in three sheets: a confirm sheet grouped by effect (page state), a running sheet that ticks each decision
  with a link to the session, and a done sheet with each result.
- `factory.apply` writes the decisions file (contract B) to `apply/decisions-<UTC stamp>.json` in the plugin's data
  folder, and launches one session through chat's `launch` in the strategy's `folder`, unattended with the harness's
  `auto` permissions, its first message the strategy's `apply` with `{decisions}` replaced.
- A Memory Review card's decisions `rule_keep`, `rule_discard` and `rule_replace` reach the decisions file as they
  are; the strategy's apply step maps them to the `decision` command (review, withdraw, or a superseding decide).
  `keep` on such a card (Later) applies as it does on any card.
- The session reports each decision through the `report_factory_step` tool, which answers only that session:
  `{factory, slug, result: done | failed, detail}`. A `done` step clears that finding's decision and failure.
- `factory.apply` refuses with a message when no strategy is picked, when the report is not ready, when an apply is
  already running, when no decision is saved, and when chat has no profile to run the session; a failed write or launch
  resets the apply and shows an error toast, "Apply did not start: …".
- The apply finishes on the first turn end of its session after every decision has reported a step, or when the session
  closes, or when its process crashes. A turn can end while the session's subagents still run, so a turn end with a step
  unreported does not finish it; a step a subagent reports after that turn ended, leaving none pending while the row
  rests idle, finishes it then, as the turn end would have. A decision with no step reported at the finish fails with "no result reported"; a crash
  fails each with "apply session crashed". Each failed decision moves its error to `failures` and goes back to
  undecided; the decisions file is deleted. Main then runs the report again.
- Decisions not yet applied survive a restart, and so does a running apply: once chat restored its rows, the apply
  finishes with "apply session lost" when chat no longer holds the row, finishes when the row rests idle with every step
  reported, and otherwise waits on the row's turn end, close or crash.
- `decide` and `undecide` refuse a finding the report does not list, a decision the finding does not take (a card
  takes approve, reject and keep; a Memory Review card takes rule_keep, rule_discard, rule_replace (with proposed wording) and keep), and a
  finding a running apply carries. `decide` clears the finding's failure.

## The sample hold

The demo step and the self-test publish a sample week through `holdSample`. While one is held, no report runs, no watch
or join publishes and no surfacing acts; `decide`, `undecide` and `apply` change the sample alone, and its apply
finishes every step `done` on the next timer tick, writing no file and launching no session. Disposing the hold
publishes the real state and runs the report again.

## How it surfaces

- **Dot.** Each factory run that finishes this week, unseen in Factory mode, counts in `unseen`, and the page shows it
  as the activity item's count (`ModeHandle.setCount`). Showing the mode marks every finished run seen. While the report
  or the scheduling state is missing (at start, after a pick change, while unbound), the seen marks are kept as they are.
- **Toast.** Once every unpaused factory task due today has settled — none upcoming, running, or with a run still going,
  as a `ran-twice` row can be — at least one ran, and none has another occurrence before the next local midnight, main
  leaves one toast, "Today's factory runs are done.", with an **Open** button that shows Factory mode, for the page,
  once per day. No toast shows while the user is looking at Factory mode in a focused window.
  Main publishes the waiting day in `factory.state`'s `batchToastDay` and keeps it in `store.json`, since a channel
  message reaches only a page already started and listening: the first page that sees a day it has not shown shows the
  toast and invokes `batchToastShown(day)`, and only then does main save the day as toasted and clear `batchToastDay`.
  A toast waiting from an earlier day is dropped unshown. The button is the core toast's optional action: a toast with
  an action shows for 10 s, and a click on its button runs the command and closes it.
- **Open on focus.** When that moment comes while the app is not focused, the next time the window gains focus the app
  runs `factory.open`, once per day. A focus that finds no page to run it keeps the mark; a mark from an earlier day is
  dropped.
- The app raises no system notification.

## Keys

`docs/keymap.md` holds the binds. In short: `j`/`k` and arrows, `gg`/`G`, Enter to review, `R` run the report again, `o` the
task's report, `gs` the run's session, `h`/`l` between the list and the card, `⌃H`/`⌃L` between findings, `a` approve,
`x` reject, `w` keep watching, `r` replace (a Memory Review card with proposed wording; there `a`, `x` and `w` read Keep, Discard and Later), `i` a reason, `⌘↩` open the apply sheet and apply from it, `y`/`n`
on the confirm sheet, Esc back, and `Space k f` opens the tab. Every action is a command, and every key shows as a hint beside what it acts on.

## Seams

- Reads: contributions' `registerFeature`, `strategies`, `ready` and `onChanged` (key `factory`); `scheduling.state`;
  `coreModeSlot` and `coreWindowFocusedSlot`; chat's `chat.turnFinished`, `chat.sessionClosed` and `chat.processEnded`
  events, `chatSessionSlot`, `restored`, `profileOf` and `defaultProfile`; sessions' `sessionsRowsSlot`.
- Runs: `services.processes` (`resolveProgram('python')`, `run`), `services.files.watch`, `services.window.isFocused`,
  chat's `launch`, `api.commands.runFor('factory.open')` for the open on focus, which resolves `ran` when a page took
  it, while a rejection (no started page) or `skipped` keeps the mark; the page runs sessions' `selectRow` and docs' `openDoc`.
- Offers: the `factory.state` slot, the Factory commands, the `report_factory_step` tool through sessions'
  `contributeTools`, the `toast` channel message, the `batchToastShown` channel invoke the page calls, and the Factory
  layout contract through `api.layouts.register`.
- Contracts with the plugin: A (the report JSON), B (the decisions file), C (`report_factory_step`) and D (the
  `auri.json` section), stated in the wigley plugin's `scripts/factory/README.md`.
