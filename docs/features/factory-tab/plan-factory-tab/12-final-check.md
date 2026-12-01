# 12 — Final verification: the Factory tab live, on today's board

Status: in progress
Type: Task
Wave: 8 · Depends on: 11 (the board checks read the backfilled runs)
Plan: [plan.md](plan.md)

Files: none edited.
Consumes: the app installed from `main` (10); today's backfilled ledgers and measures (11).
Produces: the live check's result, per check, in this document's Proof and the run's wrap-up.
Done when: every check below is run and its result recorded; each check only a real keyboard or the user's eyes can
settle is named in the wrap-up's `Not checked:` line and nowhere else.
Commit: none.

`wigley:make` walks this task in its live session, after the test gate. After the ship (10) the plan folder sits at
`/Users/jonathonwigley/Documents/wigley-ai-gui/docs/features/factory-tab/plan-factory-tab/`; work from there.

## Routes

Three routes reach the app. Each check names its route.

- **Installed app** (the app the user runs, installed by 10): the `auri` server's `run_command` runs a command by its
  qualified id, with its arg, and `read_state` reads a slot (`factory.state`, `core.mode`). This is the only route
  that holds the user's real board and the real apply.
- **Drive run** (`/Users/jonathonwigley/Documents/wigley-ai-gui/.agents/skills/drive/SKILL.md`), from
  `/Users/jonathonwigley/Documents/wigley-ai-gui`: `npm run drive -- start --user-config --run factory-check`, then
  `key`, `click`, `screenshot <name>`, `query <selector>`, `log` and `wait-log`, each with `--run factory-check`, and
  `npm run drive -- quit --run factory-check` at the end. `npm run drive -- help` is the command list. It is offscreen
  on a temp home and never touches the user's data. Read each screenshot with the Read tool, and settle each colour,
  gap and width with `query` against the DESIGN.md token (drive skill § Checking a screen).
- **Fixture:** in the drive run, walk the demo with its `Space d` keys (`demo.next`, `demo.showReal`; `docs/keymap.md`
  names them) to the `factory.mode` step (09), which holds the self-test fixture. Only when that fails, run
  `npm run selftest -- --plugin factory` and read its screenshots (`overview`, `walk`, `notice`, `summary`,
  `confirm`, `done`); they cover checks 1–5 only, and 6–8 then go to `Not checked:`.

## Checks

Each check is tagged **expected** (the code and its tests make a pass likely) or **low-confidence** (only a live look
settles it), with the reason.

### Look (fixture, drive run)

1. **Overview matches `mock-overview.html` on DESIGN tokens** — expected: 08 maps every mock value onto a token. Body
   text `text-13`, sheet padding `space-4` by `space-6`, tabular numerals in the counts and the table, the
   `attention` edge on the Needs your attention Card, no stage dots or funnel. Where a mock value and a token differ,
   the token wins (plan.md § Decisions, The look).
2. **Walk matches `mock-walk.html`** — expected: the edge prompt `⌃H ‹ <n> of <m> › ⌃L` in the header; the mini-list
   marks (`●` cursor, `✓` approved, `✕` rejected, `↶` reverted, `↻` kept, `!` failed, `○` undecided) after deciding
   on the fixture's findings; the six card sections in this order: What was found, Where it came from, Proposed
   change, Evidence, How we'll know it worked, If you approve.
3. **Diff colouring in the card** — expected: the Proposed change draws through the markdown `diff` fence (`.md-diff`),
   `-` lines and `+` lines in their diff colours.
4. **Trial bars grouped by model** — expected: on `chatroom-agent-only`, a `sonnet` line over two cases (`hold` Tag on
   the second) and an `opus` line over one case whose proposed arm reads `no result` with no bar; `1 of 8`,
   `8 of 8`, `3 of 4` in tabular numerals.
5. **Activity count** — expected: with the fixture held, the Factory activity item's count reads 0 once the mode shows,
   since the hold clears `unseen`; the count on real runs is check 14.
6. **Dark and light contrast** — low-confidence: the bar fills (`fg-tertiary`, `status-success` on `block-background`)
   and the dashed `border-strong` edge of the `Not tested yet` box are faint tokens on a faint track. Screenshot the
   walk in both themes (`npm run drive -- setting` with the theme setting's path) and read each; a fill or edge the
   eye cannot pick out is a finding.

### Keys (fixture, drive run)

7. **`Alt+h`/`Alt+l` against `h`/`l` in the walk's split** — low-confidence: `h`/`l` are page binds in
   `factory.walk`, and `Alt+h`/`Alt+l` reach the page's focus target. Press each in the drive run and expect
   `[factory] list focused` / `[factory] card focused` for `h`/`l`, and the focus ring on the other pane for the Alt
   chords. Synthetic keys stand in for a real keyboard here; a real-keyboard difference goes to `Not checked:`.
8. **The reason box's Enter and Esc** — low-confidence: the box is a `textBoxInput` with a pushed scope. `i`, type
   `not now`, `Enter` → `[factory] reason saved <slug>`; `i`, type, `Escape` → no `reason saved` line and the draft
   unchanged.

### Today's board (installed app)

Read `factory.state` with `read_state` after `run_command factory.refresh`. `status` is `ready`. Each check is
expected: 11 wrote the data and 06's join is unit-tested.

9. Every factory with runs today has its scheduled task's row in `tasks`, with a non-null `factory` and a result of
   `ran`, `ran-late` or `ran-twice`.
10. Each watch item (a candidate whose evidence `kind` is `grade`) carries its grade; show one watch's walk in the drive
    run or read the report, and the chip reads `Measured`, `Abstract` or `Practice, no number`.
11. Each retro card with no trial carries `evidence.kind: 'untested'` with its reason (`Not tested yet: <reason>`).
12. Each run that stopped with a note shows it: the factory's newest `runs` entry has the `note`, and the row's
    result text reads `Ran HH:MM · <note>`.
13. The six watches that started twice today read `ran-twice`, and `week.notes` holds `<name> started twice.` for each.

### Surfacing (installed app)

14. **The dot appears and clears** — expected: 07's join counts the finished runs not yet seen. With another mode
    showing (`read_state core.mode` is not `factory.main`), `factory.state.unseen` is above 0 while today's finished
    runs are unseen (10 and 11 run no `factory.open`, so the count is still there). `run_command factory.open`;
    `unseen` reads 0.
15. **The toast's Open button opens the tab** — expected: 14's tests pin the dismiss and the kit runs the command. The
    batch toast fires once a day, at the first join after today's runs settled. In the drive run, when its log shows
    `[factory] state ready` and today's batch is done, the toast shows at start: `screenshot` it, `click
    .toast-action`, and expect `[factory] shown` and the toast gone. A drive run's temp home holds no `wigley`
    plugin and no factories, so it normally cannot reach today's board, and this check then goes to `Not checked:`.

### A real apply (installed app)

The apply writes the ledger and commits in `~/Documents/ai`, so it is the user's pick. Before it, ask the user in a
form which item to apply, recommending **keep watching on one watch item** (the lowest stakes: it changes no doc; it
returns the item to `watching`, so it leaves the queue until it is seen again, and the review writes one measures row
and commits and pushes the ledger in `~/Documents/ai`). Run nothing until the answer.

16. **Apply one decision** — expected: 07's apply is unit-tested; this proves the launch and the tool end to end.
    `run_command factory.decide {factory, slug, decision: 'keep', reason: ''}` for the picked item; `run_command
    factory.open`; `run_command factory.confirmApply` (the confirm sheet); `run_command factory.confirmApply` (the
    apply). `read_state factory.state` until `apply.phase` is `done`: one step, `result: 'done'`, a one-line detail.
    The confirm, running and done sheets each showed in turn (the page logs `confirm 1 decisions`, `apply running`,
    `apply done 1 of 1`). After the report reruns, that factory's row's `toDecide` is one lower: the end-to-end proof.
17. **Open session reaches the apply session** — expected: `run_command factory.showSession` with the done sheet
    showing selects the row `apply.sessionRow` names; read the selected row back with `read_state` (the sessions
    slot that holds the selection).

## Not checked

Each check that only a real keyboard or the user's eyes settle — a real-keyboard difference in 7, a contrast call in 6
the screenshots leave open, check 15 when no drive run reaches the board — goes in the wrap-up's `Not checked:` line,
named without steps.

## Proof
