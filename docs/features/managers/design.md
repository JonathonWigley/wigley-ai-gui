# Managers

**Contents**

- **Status** — what is built, and where.
- **Roles and links** — a manager, its workers, how a link starts and ends, and where links are kept.
- **The side bar** — the Managers section, folding, the high-level manager card, and the slim worker row with its
  chip and line.
- **Initiatives** — the board: each intake item is a card, its fields and states, and how the app reads them.
- **The board writer** — the one place the app writes cards, always through the intake tool, and which fields it
  owns.
- **Card links and moves** — which sessions hold a card, and the card states the app moves on their events.
- **Capture and the route gate** — every user message to a manager and every submitted form note as a hidden card,
  and the Stop gate that makes the manager route it.
- **Result cards and install cards** — which worker results close their cards, and the card an install or restart
  opens.
- **Settles and the closing result** — the planned, unbuilt tools a session records its work on a card with, and what
  then closes.
- **Relay and pick** — work one manager hands another, waiting on the user's now-or-backlog pick (D43).
- **The reset list** — work put off to a token reset, and the mail that brings it back at the reset (D44).
- **The Manager flow** — the base flow on a manager row: its stages and its tag.
- **The manager's side pane** — the Initiatives section in a manager session's own hub (Needs you, In progress,
  Next and Done today), beside the mailbox's Messages section.
- **The manager's composer** — the box alone on a chat-only row, and its compacting mark.
- **Forms through a manager** — the presenter route, its hook points, the open forms and popup order, the review
  hold until reviewed and its reminder, the research field, `pass_round` and its per-item settle, the look guard and
  `send_back_round` with or without a look, the hold on the user's answers, the answers switch, and the managers
  plugin's seam for the reminder.
- **The plan-ready hold** — a worker's stage held for its manager: the hand-off, the reminder, Reviewing and the three
  commands.
- **Model and effort** — what a tag sets on a manager's session.
- **Worker stop events** — the mailbox event a manager gets when a worker stops, ends or stalls, and the wake rule:
  only a silent or dead worker wakes its manager.
- **The stop hold** — the user's stop of a manager, held in the mailbox until Move on.
- **The completion check** — the Stop hook that sends a manager back once when a turn took in a worker's done or
  blocked result and told the user nothing.
- **The manager's chat** — only the user and the manager in its chat; its workers' traffic in Messages.
- **Sessions and workflow with no Allow** — the sessions and workflow commands a manager runs on its worker without
  asking.
- **Closing a worker** — the close a manager runs on its idle worker without asking.
- **Worker rules and messages** — the worker note and the rules each domain's file holds, and messages along a reporting
  line.
- **Handoff** — replacing or resetting a manager, or moving one of its domains: the ended record, `managers.takeOver`,
  the one-domain route and the pinned standing instructions.
- **Commands and keys** — the row actions and how an agent reaches them.
- **The board** — the worker's manager on its board row.
- **Decisions** — choices a future change would otherwise reopen.
- **Out of scope**

A **manager** is a long-lived session the user gives a domain or goal; it starts **worker** sessions for the work,
in any project, and stands between them and the user. The user follows the work in one place: the workers sit under
their manager in the side bar, and a worker's form reaches the user in the manager's session after the manager has
reviewed it. The user settled the design on 2026-12-01; the approved look is [mock.md](mock.md).

## Status

Built. The `managers` plugin is `src/plugins/managers/`: its main part keeps the links, the board (Initiatives and the
sections after it), the stop detection, the worker note and the exemptions, sends its events through the `mailbox` plugin (`docs/features/mailbox/design.md`), and its page part draws the Managers section, a manager session's hub sections, and runs
the commands. The seams it uses are in
sessions (nesting, folding, row tags, the presenter route and its hook points) and in forms (the review hold and the
review tools). The manager rules are `agent-plugin/rules/manager.md`, the core, and the files of
`agent-plugin/rules/manager-reference/`, and a worker's rules are `agent-plugin/rules/worker-of-manager.md`; the app
pins the core and the worker's rules (§ Roles and links, § Worker rules and messages), and a manager reads each
reference file on the trigger the core's table names.

## Roles and links

- **Manager** is a row whose chat role is the `managers.role` setting (default `manager`, a role folder in chat's
  roles folder). The tag command sets that role on the row, or chat's default role on a manager; the user runs it from
  the side bar, or the session tags itself by running it through `run_command`. Picking the role in the start
  prompt's Role step, or passing it to `start_session`, starts the session as a manager. Main keeps the managers
  record in line with the roles: at each role change, at a session's open, once chat's restore settles, and when the
  setting changes. A manager saved before roles existed, with no role, takes the setting's role and keeps its workers.
  A connected (terminal) session has no chat role, so it is never a manager: the tag command refuses it, waiting
  first for chat's restore when chat has not written the row yet. One saved as a manager by an earlier run is
  dropped once chat's restore settles, with every row `sessions.rows` no longer holds, its workers released: sessions
  clears its rows at app start, and a connected session joins with a new id. Untagging ends every link to it.
- **The role note**: a row tagged or untagged mid-session while its process runs gets a `role-changed` event from
  `app:managers` through the mailbox. The kind is `next-turn`: it leads the row's next turn and never starts one
  (`docs/features/mailbox/design.md` § Delivery). The event is one line without rules: a tag's says the manager rules
  come in chat's pinned instructions note, in this turn or a later one; an untag's says they no longer apply. Each
  change sends its own event, and waiting events lead the next turn in send order, so the last one states the role the
  row holds. A change of the `role` setting sends an event to each row it re-tags or untags. A resting row gets none,
  since its next process start carries its role; a launch, the restore's reconcile, the end of the row's process (a
  clear's old process included) and a close send none either; a change after a clear's fresh process starts sends one.
- **The manager rules are pinned**: a manager row carries `agent-plugin/rules/manager.md` at every process start, on
  every harness, after its role's own rules (chat's row instructions), so they hold through `/clear` and compaction.
  Main reads the file at start and again at each tag, quiet or not, and only the latest read is kept; an edit read
  then reaches a manager at its next process start or with its next changed-pins note. An unreadable file is logged
  and leaves the rules out.
- **Worker** is a row linked to one manager. A session a manager starts with `start_session` is linked at launch:
  chat's `LaunchRequest.startedBy` carries the caller's row id to the `sessionOpened` event, and the `managers` plugin
  links the new row when the starter is a manager. A build session a worker starts with Build in new session is linked to
  the worker's manager and cards (workflow's `addLaunchLink`) as soon as its row exists, so the plan session's close
  comes after the link; a plan session with cards and no manager passes its cards the same way (Card links and moves). A
  row action attaches any other row to a manager, or detaches it.
  A manager cannot be a worker, and a worker has one manager: a session a manager starts with the manager role is
  not linked, and carries no worker note.
- **The link ends** at the close of either row (sessions' `closed` and `ended` events, `ended` being how a connected session's row goes, and chat's `sessionClosed`; the second event
  of one close finds nothing), and at the manager's untag. A worker whose link ends goes back to its project group,
  and its forms show in its own session again. A manager that ends toasts
  `Manager "<title>" ended: <n> workers back in their projects`. A manager row's close also keeps its ended record
  for a successor (Handoff).
- **Where they are kept**: the `managers` plugin's data (`managers.json`), keyed by row id, and the main slot
  `managers.state`. The file holds `managers`, `workers` and `ended`, and beside them `wants` (what the app wants on each
  card: each linked session's cards and unlink lines, each card's plan folder, each part's waits and the cards of closed
  sessions, The board writer; a file with only the older `cards` field reads those links as the wants'
  rows), `renamedSeq` (the last renumber applied per ledger) and `resets` (the plan usage resets already
  sent, per profile and plan row, The reset list). Chat rows keep their id through `/clear` and a relaunch, so links do too. A connected row (a
  terminal session) gets a new id each app run, so its links end at the relaunch; a link whose row is gone once
  chat's restore settles is dropped.

## The side bar

- **Managers section** at the top, above Favorites and Recent, labelled like them. Each manager row folds. Its
  workers sit under it, indented behind a vertical rule, whatever project they run in; a worker leaves its project
  group. A manager with no workers still sits in the section.
- **Generic seams in sessions**: `SidebarSection` takes `placement: 'top'` and `parentOf(row)`, so a section draws
  rows nested under a parent row in the same section. Sessions owns fold state (its `uiState`, so it lasts a
  relaunch), the fold key `za` on the list cursor (`sessions.listFold`) and a click on the chevron. A folded parent's
  children leave the drawn order, so the step keys and the list cursor skip them; folding with the cursor on a child
  folds its parent.
- **The manager card is one thin row** in every state (I73, 2026-12-05, replacing the 2026-12-02 "high level only, no
  worker lists" card of I30): the fold chevron and the title, then its title tags, which managers sets as sessions
  row tags (`page/card-line.ts`, `managerCardTags`), in this order, which managers fixes with sessions'
  `orderRowTags` before its first tag:
  - `Headless` (accent) while the manager's chat session is headless;
  - its profile's name (neutral), as chat's row profile part draws it under the row (`rowProfileName`): the profile
    chat opened it under, else the profile whose config folder the row's is; none for a row with neither;
  - `Error` (error) while any activity of tone `error` in `sessions.activity` is on the row;
  - a solid `Needs you` Tag with the attention edge (a tag with emphasis `urgent`) while the manager is held (the
    mailbox's view of the row is `held`, The stop hold) or any of its cards needs you (Initiatives). While the row's own Needs you label shows (its
    turn or form waits on the user, or its mark while it is not the focused pane's session, the side bar's selected row), managers sets none, so the card
    says it once.

  No state words, need-you count, Move on button, Manager flow chip, context meter, run time, `Manager` tag or
  initiatives, and nothing on the card is clickable: the user releases a held manager and answers it in its chat. The
  title line takes the fold chevron's height with or without one, so every card is the same height. The section sets
  sessions' `briefTopRows`, so a manager row draws **brief** (`docs/features/session-groups/design.md`): its title
  line holds the title, its tags and a Tag only for an activity that needs the user, over a foot of the row parts with
  a `briefBuild`: managers' card line (`managers.cardLine`) alone, since usage's context meter and cache mark draw on
  no brief row.
- **The user orders the managers** by dragging a manager's card with the mouse, no keys needed: its workers move with
  it, a grip shows at the card's title line end on hover, and a card drops only among the other managers. The section
  sets sessions' `reorderTopRows` (`docs/features/session-groups/design.md`), so the order survives restarts in the
  sessions page's `uiState`, apart for stable and dev, and a manager not yet placed joins below the placed ones, newest
  first. A click on a card still opens the manager.
- **A folded manager card lists its workers**: the card line draws only while the card is folded, one small dark card
  (`block-background`, `card-border`, `radius-md`) per worker the fold hides, in the side bar's order, newest first,
  every worker listed: its title, ellipsized, then its compact workflow chip (the row parts' `slimBuild`s), its title
  alone with no workflow. No status dot, run time or Needs you there. Sessions hands the brief build the rows the fold
  hides (`BriefRow.folded`), so the list matches the rows the fold took away. An open card has no card line; its
  workers draw as slim rows under it. `Answers forms`
  (outlined accent, while the switch is on) and the manager's domain (`Domain: <names>`, its domains' names root first,
  or `Domain: none yet` in the `warning` tone while the manager is domain pending, Domain pending) draw in the manager
  session's hub header beside its other tags, through chat's `setHeaderTag`; the card carries no domain tag. The detail lives in the manager's own session (The manager's side pane).
- **Worker rows**: a worker's row draws slim, as its section's nested line (`SidebarSection.nestedLine`): no
  card, a status dot, its title in regular weight and a Needs you Tag when one applies, over one faint line holding
  its running time or `idle`, context tokens, model and effort (`12m 04s · 126k · Opus · High`; spend is left to a
  custom layout); its time ticks each second while it works. Its title line ends on its workflow chip, the level
  badge and stage tag (`S Make 2/5`), which the workflow plugin draws through sessions' `slimBuild`. A worker never
  draws on one line. Workers keep their order, newest first, with no labels or groups between them.
- A worker whose form waits on its manager's review shows `at manager`, an activity of tone `idle`, which the
  default layout draws on a slim worker row as an idle dot with no label; once the form shows to the user
  it shows `needs you`, as does the manager row that holds it.

## Initiatives

The manager's work sits on one board, **Initiatives**, that the app keeps (managers/D38): nothing the user asks is
lost, and everything that waits on the user stays in front of the user until it is answered. An **initiative** is one
card of that board, one item of an intake ledger, with the id `<ledger>/I<n>` (`CardId`, `managers/I29`):
`Initiative` in `contract.ts`, whose fields the tool's `show --json` gives.

- `text` is the item's `request`, `title` its few-word name or null.
- `verdict` is `{ kind, measured, source, at }`, the last verdict a proof recorded on the card (Result cards and
  install cards), `kind` `confirmed`, `changed` or `disproved` and `at` its epoch ms, or null. An item whose verdict
  does not read is skipped like any other unreadable field.
- `owner` names who has it: a worker's session title, `manager`, or the owner manager on a relayed card.
- `rows` lists the app row ids of the sessions linked to the card, workers or not (Card links and moves).
- `until` is `reset` on a card parked until the token reset (The reset list), else null.
- `origin` is `{ ledger, id, words }` on a relayed card (Relay and pick), else null.
- `waits` is what the card waits on from the user, one entry per kind: a list of `{ kind, text }` with `text` a short
  line or null, `[]` for nothing, in the tool's order of kinds. `kind` is `answer`, `review`, `input`, `install` (an
  install or restart, D42), `pick` (a relayed card's now-or-backlog pick) or `owed` (an ask that is no install). A card can wait on several at once, a
  review and an answer say, and each part of the app sets and clears only its own kind. The app derives each kind from
  facts and is its only writer (The board writer), apart from `pick` and `owed`, which the tool sets.
- `closed` is the time the item closed, epoch ms, or null while it has not (the Done today fold reads it).
- `unrouted` is true on a captured card the manager left unrouted past the route gate (Capture and the route gate).
- `route` is the ledger's route word and `rank` the card's place among its domain's work, 1 first, each null for none.
- `note` is where the work stopped, `goal` the refined goal and `doneWhen` the lines that say when the card is done, each
  `{ line, text, met, dropped }`. `plan` is the absolute path of the plan folder the card is built from. Each is null, or
  `[]`, for none.
- `ask` is `{ kind, target }` on an **ask card**, the small card the tool opens for what the user owes on other cards:
  `kind` is `install`, `push`, `send` or `do`, `target` what is owed. `for` lists the cards that wait on it. An ask card
  is never work to start.

**States.** The tool sets `state` and the `open` flag; the app keeps no list of open states, and skips an item missing
`open` like any item with a field it cannot read.

| State | Open | Meaning |
|---|---|---|
| `captured` | neither | A user message the app recorded; hidden until the manager routes it. `show --json` gives `open: false`, `captured: true`. |
| `new` | yes | An ask recorded, not yet routed. |
| `routed` | yes | Routed, with no worker on it yet. |
| `in progress` | yes | A linked session works on it. The tool sets it back to `routed` when its last row is unlinked. |
| `offered` | yes | A relayed card waiting on the user's now-or-backlog pick. |
| `parked` | no | Put off; `until: reset` puts it on the reset list. |
| `done`, `dropped` | no (closed) | Finished with evidence, or dropped on the user's word. |
| `moved` | neither | Moved to another ledger; `show` leaves it out. |

A card **needs you** when it is open and `waits` holds an entry, or when it is `unrouted`. Its Needs you card shows a
reason tag for each entry, so a card waiting on a review and an answer shows both.

- **One store, the tool's.** The `intake` command (the `ai` repo's tool, not this app) records every change in its
  structured ledger, and the ledger stays the board's one store. The manager writes it with the tool's commands, and
  the app writes it only through the board writer, which runs the same tool and lets it decide every write (The board
  writer). The app keeps no copy of the ledger in
  `managers.json`, only its wants (The board writer). It reaches the ledger in two places only: `board-writer.ts` for writes and `initiatives-watch.ts`
  for reads.
- **Reading**: initiatives for a manager row arrive from the intake tool's state. Main finds the `intake` program as
  it finds `claude` (on PATH, else in `~/.local/bin`), runs `intake ledgers --json` at start, and runs
  `intake show <ledger> --json` (version 3) for each ledger, taking that ledger's items whole. It watches the folder that holds the
  ledger folders: a change to a ledger's file runs `show` for it again, a ledger folder added or removed runs
  `ledgers` again, and a watch error or missed events read everything again. A good list names at least one domain
  ledger. A failed `ledgers` run (an exit other than 0, a timeout, output it cannot read), a list that names no domain
  ledger, or no `intake` program shows no initiatives and tries again a minute later, but each manager's domains, blocks and notes stay as the last good list left them, so an outage tells no
  manager or worker its domains are gone. The tool works out each item's state, so the app never reads the ledger's
  event lines.
- **Which manager**: a ledger belongs to the manager row whose session title equals its `manager_session`; when two
  manager rows share the title, the first in row order takes it. A row may own several ledgers, one per domain it owns
  (`ledgerByRow` maps it to each one's name, ordered by chain depth then name, so a domain it owns sits after the owned
  domains above it). The watch reads each domain's parent from its `domain.json` and relists on a change to one.
  `managers.initiatives` holds each such row's initiatives concatenated, root first and in each ledger's order; a row
  that is no manager gets none, and a ledger no manager row takes shows nowhere.
- **Failures show nothing and log**: an unknown `version` shows nothing for that ledger and logs once; exit code 2
  from `show` shows nothing for that ledger; no `intake` program, a `ledgers` run that fails, or a list that names no
  domain ledger shows nothing, logs once, and is tried again once a minute.
- **Where they show**: the needs-you count on the manager's Manager flow tag, the Needs you Tag on its side bar card,
  and, in the Initiatives section of the manager session's hub (The manager's side pane), the cards its groups take.
  The sessions side bar shows no card, and a worker row names none: which session holds a card
  shows only in the Initiatives section (the user kept worker rows as they were, form 1797279012-f875d031).
- **What counts as one** is the manager's rule, in the pinned manager rules § Intake (`agent-plugin/rules/manager.md`).

## The board writer

`BoardWriter` (`src/plugins/managers/main/board-writer.ts`) is the one place the app runs a card write. It has two
calls: `capture(ledger, text, source)`, which returns the new card's id, and `write(move)`, which runs one `CardMove`
and returns the tool's outcome for it. It runs every write as an `intake` command with `--json`, one run at a time in
call order, and decides nothing: it skips no move, keeps no record of what it wrote, and reads no card. Moves on one
ledger that wait for the same run, as a form closing over several cards makes, go out as one `intake batch`: one run,
one ledger change and so one re-read. A batch writes all its moves or none, so when the tool refused one, each move of
the batch runs alone and gets its own outcome. A batch that may have been written is `failed` for each of its moves.
A batch takes no `verdict` or `capture`, so each runs alone.

**The rule: the app never decides a ledger write from its own read.** The app's read of a ledger, the last `intake
show`, lags the ledger: a manager's write, another clone's merge or the app's own earlier write may not be in it yet.
A decision made from it — skip this move, this card is already closed, this card waits on nothing of ours — goes wrong
exactly in that window, and silently. Three fixes to the link skip in a row each left such a window (the enforced-board
review, form 1797348358-0c58874d). So the tool decides every write, under its lock, against the ledger itself, and
prints a typed outcome (the `ai` repo's `wigley-agents/tools/intake/README.md`, Output, The write's outcome):

| Outcome | Meaning | What the app does |
|---|---|---|
| `written` | the tool wrote it | nothing more; an event's follow-on runs (Result cards and install cards) |
| `unchanged` | the card already held it, or the move is a `start` of a card parked since its last link | nothing |
| `not-yet` | the card's state refuses it for now: captured, offered, or parked for a waits kind | holds the move and sends it again at the first read that shows the card changed |
| `refused` | the card can never take it: closed, moved, unknown | drops the move; a link, close or install also sends the manager one `card-refused` event (Refused moves), and any other move is logged |

A run that fails before an outcome (no program, a timeout, output it cannot read) is logged once and sent again at the
next read. A passing failure, such as a wait on the ledger lock or `main is not free`, prints no outcome, so it comes
back `failed` and is sent again the same way. A failed wants move is sent again by every read that shows the card
lacking it. A read may still decide what the app shows, when to look again, and whether the app can write to a
ledger at all (Every card's ledger is read); it never decides whether a write to a read ledger goes out. The one place a read gates a send, the reset list, takes a fresh read first (The reset list).

Each run sets intake's `INTAKE_COMMIT_WAIT` and `INTAKE_LOCK_WAIT` to 20 s, under the writer's 30 s kill of a run, so
a wait on the ledger lock or for a free main that lasts ends as intake's own exit with no outcome rather than a kill,
and holds the app's one write queue for 20 s at most.

**What the app wants, and the sync.** Two kinds of write reach the board:

- **Fields the app holds**: a card's `rows`, its `plan` and its `answer`, `review` and `input` waits, plus the line an
  unlink leaves. These are state: each part of
  the app says what it wants on a card (`CardWants`, `card-wants.ts`, kept in `managers.json` so a restart keeps it),
  and the card sync (`card-sync.ts`) sends the moves that bring the ledger to it. When a want changes, it sends what
  the card's last read lacks (every move when the card has no read yet) and any pending unlink or clear, since the
  last read may predate the move it ends; after every read, it sends what that read shows the card lacks. The start
  sends nothing: the first read after it does, and an event kept waiting for the start goes out after that read's wants.
  A ledger read that started before a card's last landed write says nothing about what that card lacks or what has ended: card sync judges neither
  until a read that started after it, and asks for that read itself after each landed write. One rule (`judgeOwed`)
  judges what a card is owed, when a read arrives and when a write on the card is answered: a pending unlink or clear
  ends once such a fresh read shows the row or the mark gone and no want's write on the card still runs, so one a
  running write held back ends at that write's answer. A `failed` write may have landed, so until a show
  that started after it arrives, nothing ends on its card, though each read still resends what it shows the card lacks.
  A failure asks for no read, since the resend would fail and ask again while intake is down; each `unchanged`,
  `not-yet` or `refused` answer on the card before that show arrives does. A move
  the ledger already holds comes back `unchanged`, so a resend costs one short run and changes nothing. Each part sets and clears only its own want; the parts
  keep no record of what they sent.
- **Every card's ledger is read** (Every card's ledger is read, below): the sync judges each card against its
  ledger's last read, and writes nothing to a ledger it has no read of.
- **Events**: `start` (a linked session's turn started), `close` (a worker's pushed result, or an install the running
  app already is), `install` (an install card) and `verdict`. These
  happen once, so they are sent once, through the same sync, and follow their outcome: `not-yet` holds the event for
  the card's next change and `failed` sends it again at the next read. `CardSync.event` returns the event's outcome
  stream (`EventTries`): one record per try, `{ outcome, isFirst, isLast }`, ending on the try that settles it,
  `written`, `unchanged` or `refused` (`failed` only when the app stops, which ends every open stream). Only the
  sender's first try is marked `isFirst`; a refusal on that first try, on a card no listed ledger names, is one record
  marked both. Records wait in each caller's buffer, so a caller that never reads loses nothing and blocks nothing:
  `start.ts` ignores the stream, and the result cards read each close's first try and its later ones from it, so a
  `close` written on a later try can still open the install card. A second caller that joins an event not yet running —
  waiting on its ledger, held or failed — gets a stream that starts at the next try, with no record marked first, and
  reads `unchanged` for a `written`, so one written close opens at most one install card, and the `start` of each worker
  turn and a repeated `close` sent through a ledger outage go out once at its first good read.

- **Why the tool and not the file**: the tool checks each state change, keeps the ledger append-only and commits each
  write. An app that wrote `intake.jsonl` itself would be a second writer with its own idea of the states, and the
  manager's writes and the app's would drift. Through the tool, a manager's `intake show` and the hub read the same
  card.
- **Writes are local-first**: the tool appends and commits in the main clone, returns at once, and pushes in the
  background, batched per clone (store-git's `push="background"`, the `ai` repo's
  `wigley-agents/tools/store-git/README.md`). Before this, every write was a commit and a push in the caller's time:
  managers waited about 41 minutes in 3 days on 176 `intake update` runs and their kin, median 4–6 s and up to 62 s,
  each wait also a call that re-read a context of about 160k (R46.12). The board adds a write per user message and
  per worker event, so a push per write would multiply that wait.
- **Fields the app owns**: `waits`, `rows`, `plan`, the note line an unlink leaves, and the close of a card on its
  worker's result or as an install the running app already is. The tool refuses a
  manager's `--waits` (exit 1, naming the app as its writer), except on an `offered` card, where the tool sets `pick`
  itself, and on an ask card, where it sets `owed` or `install`. `owed` stays out of `HELD_WAITS_KINDS`: the sync clears
  every held kind no want names, which would erase the ask. The app writes `waits` with `--actor app`. A manager that marks `waits` by hand forgets to clear it, or never
  sets it; derived from the facts below, a card waits exactly while its fact holds.
- **Fields the manager owns**: the route, the owner, the state it routes, parks or reopens a card to, a close on
  evidence the app cannot see, a relay and the user's pick. The manager rules (`agent-plugin/rules/manager.md`
  § Intake and `agent-plugin/rules/manager-reference/routing.md`) hold its steps.

## Every card's ledger is read

Cards live only on domain ledgers, and the board read (`InitiativesWatch`) shows every domain ledger `intake ledgers`
lists, every manager's included. Each listed snapshot hands the card sync every listed ledger with its state, and each
domain's aliases, so the sync knows where every card it holds stands:

| The card's ledger | What the sync does |
|---|---|
| read: its `show` read, now or before (a passing failure keeps the last good read) | judges the card against that read: sends what it lacks, holds a `not-yet` move until the read shows the card changed |
| not yet read: listed, its first `show` not settled | writes nothing to it; its wants and events go out at the first read that shows it read |
| unreadable: listed, its `show` exits 2 or prints a version the app does not read | writes nothing to it; its wants and events go out at the first read that shows it read, and the ledger's manager hears once (below) |
| unknown: no listed ledger or alias names it, or the card id names none | refuses each move and event at once, as the tool would (exit 2); a link, close or install sends one `card-refused` event (Refused moves) |

- **Aliases**: a card id written with a domain's old name (`harness/I5`) is renamed to its folder's name
  (`auri-engine/I5`) at each listed snapshot, as a renumber renames it, so the read of the folder judges it. A move
  sent between reads under the alias id is renamed at the next read. The guards that hold back an `answer` move know a
  card by its folder's name from the start, so a verdict sent under the alias guards the folder's card too.
- **Unreadable ledgers**: the first time the sync holds a write for a ledger while it is unreadable, it sends the
  ledger's manager one `ledger-unreadable` mailbox event (`next-turn`): the ledger, the reason the watch logged, and
  that the app holds the ledger's card writes until it reads again. A ledger that reads again and later turns
  unreadable sends one more. The board shows nothing of an unreadable ledger, and its held writes go out at its first
  good read, so the event only tells the manager why its cards stand still. A whole-board outage (an `intake` whose
  show version the app does not read) sends one per ledger with a held write. A ledger with no manager is logged
  once and marked told all the same.
- **Why**: with every card's ledger in a known state, one rule holds for every card: no read, no write. A card on a
  ledger the sync cannot read needs no rules of its own.

## Card links and moves

- **Links**: a manager names the cards a worker takes on when it starts it, `start_session` with `cards` (a list of
  card ids). `CardWants` (`card-wants.ts`) keeps each linked session's cards as the rows wanted on them: a worker's, and
  those of a session linked by a plan folder, a hand-over or a resume (below). The card sync records each link on the
  card as `intake link <ledger> <id> --row <rowId>`, so the card's `rows` names its sessions for any reader; a row the
  app no longer wants on a card, its session closed or its cards passed on, is unlinked. `cardsOf(row)` and
  `rowsOf(card)` answer both ways, from the wants, never from a read.
- **A worker start names its cards**: the managers plugin's launch check (`addLaunchCheck` in `start.ts`) refuses a real
  manager's `start_session` with no `cards`, with `CARDS_REFUSAL` (`domain-status.ts`), unless the role it starts (no
  role taking chat's default role) is the manager role or one of the `cardFreeRoles` setting, by default
  `artifact-publisher`. A card-free start is still linked as the manager's worker (`launched` in `managers-state.ts`
  links every non-manager row a manager starts), so it may start tied to no card.
- **The worker's note names its cards**: the note's `Your cards:` line lists each card of the worker as `<id> —
  <label>`, the label being the card's title from the last good initiatives list, else its request cut to 80 code
  points, else the id alone (`cardsLine` in `worker-decisions.ts`). A launch's cards may link to its row only
  after its first start, so chat hands the launch's named cards to the row readers (`cards` on the row) and that
  first start names them.
- **Ledger links**: a link a manager adds later with `intake link --row` counts like a launch link. Each fresh ledger
  read (`readDomainLedgers` in `start.ts`) hands the cards to `CardWants.takeLedgerLinks`, which links each open card to
  each of its `rows` that is a live worker of the reading manager, skipping a card a pending unlink of that row holds. A
  result reads the ledger afresh before it closes cards (`takeResultLedgerLinks`, 5 s at most), so a hand link made
  just before the result closes with the rest.
- **Links by plan, hand-over and close**:
  - A session that reports a plan folder is linked to every open card whose `plan` is that folder, whether a manager or
    the user started it; an ask card is never linked this way. Two paths are one folder when they are the same real
    path, or the same repo-relative folder of one clone's checkouts (`plan-folders.ts`). A card whose folder is gone,
    such as one in a removed worktree, matches when its path ends in the reported folder's path below its checkout, two
    segments or more. The link unlinks nobody, and a manager session is never linked.
  - Only a reported plan counts, not one inferred from a file write, and a replayed report links nothing. The app keeps
    reports in memory: after a restart a session links at its next report, and so does a card given its `plan` after a
    report. A plan reported before the first good list is matched once that list is shown.
  - Each card a session holds takes the folder the session reports as its `plan`, a card linked to it later included.
    When the folder is deleted, each open card whose `plan` this session set last loses it. A folder that comes back, as
    after a branch switch, is written again on the open cards no other session has set since.
  - The finished plan's button passes the plan session's cards to the session it launches, whether or not the plan
    session has a manager. The new session is linked first; then the plan session is unlinked from the cards it passed,
    and only those, so each card keeps an open session throughout. When the new session's row is already closed, the
    plan session keeps its cards.
  - A session that closes is unlinked with one line saying where it stopped (`stopped-line.ts`): `closed`, or
    `closed at <step>` when its workflow declares the stage, its plan folder, and for a worker the first line of the last
    message it sent its manager. A row already gone when the app starts gets `its session was gone when the app
    started`. The tool puts the line in the card's note when that leaves an `in progress` card with no session. The
    card's manager gets one `cards-stopped` event (`next-turn`) naming the open `in progress` cards that no other session
    holds, ask cards and cards a finished result is closing aside; a row found gone at app start sends none.
  - A session resumed after its close comes back as a new row. The open cards it held, kept by its harness session id in
    `managers.json` (200 sessions at most), are linked to that row once the first good list is in. The resume waits for a
    running close of the same session, and takes back a kept card whose ledger is not read at that moment, holding its
    link until the ledger reads. Its manager link is not restored, and a row resumed as a manager takes none.
- **Moves**: `cardChangesOf(event, cards)` (`card-moves.ts`) folds one event of a linked session into wants and events
  for that session's cards. It is pure: the wiring hears the events, the fold decides, and the card sync writes. A linked
  session is any non-manager session that holds a card, a worker or not; only a worker's `result` closes cards.

  | Session event | Card move |
  |---|---|
  | its turn starts | event `start`: `in progress`. The tool leaves a card parked since its last link parked (outcome `unchanged`); the manager's `intake reopen` sets it to `routed`, and the next `start` counts |
  | its plan-ready stage is held for review (§ The plan-ready hold) | wants waits `review` |
  | a form of its reaches the user | wants waits `answer`; the want ends when the form is answered |
  | its held stage is sent back | the `review` want ends; event `start` |
  | a `result` whose `Status:` is `done`, whose `You need to:` holds only `install` items or `nothing`, and which is pushed (Result cards and install cards) | event `close`, the result as the evidence (Result cards and install cards). A parked card closes too |
  | a `result` that is not pushed | the card stays `in progress` and the manager gets `cards-left-open`; it closes the card with `intake close --evidence` once the push lands |
  | a `partial` or `blocked` `result`, or one whose `You need to:` owes the user anything but installs | nothing: the card stays open until the manager closes it by hand |
  | a pushed `result` whose `You need to:` line holds an item beginning `install` | also an install card, whether its cards close or stay open (Result cards and install cards) |
  | it is closed with no result | the card stays open, and the session is unlinked (Links by plan, hand-over and close) |

  A card several sessions hold follows every one of them: it waits `answer` while any of their forms is with the user
  and `review` while any of their stages is held for review, so one session's event never ends another's want.

- **The manager's own forms**: `ask_round` from a manager takes `cards` too. Those cards wait on the user (`answer`)
  while the form is open, so a question the manager asks shows on the card it is about.
- **Renumbered ids**: when the background pusher's merge renumbers a card id, store-git logs it with a rising `seq`, and
  `intake show --json` reports a ledger's entries as `renamed: [{"seq", "from", "to"}]`, the same list on every show. The
  app keeps the last `seq` it applied per ledger in `managers.json` and passes each newer entry, one at a time, to
  `CardWants`, which rewrites each card id it holds, and to the card sync, which rewrites the moves it holds, so a
  worker keeps its card across a renumber. A show never changes the log, so a manager's own `intake show` cannot hide a
  renumber from the app. A renumber the app has not read yet is the tool's to follow: every write passes the last
  `seq` the app applied as `--since-renumber`, and the tool maps the id forward under its lock before it writes, so a
  write never lands on the card that took the old id. When the outcome names another id, the sync rewrites its wants
  to it at once, ahead of the read.
- **The manager can still reopen** a card the app closed (`intake reopen --why`), when the result did not finish the
  ask.

## Capture and the route gate

Every message the user types into a manager's composer becomes a card in state `captured`: chat's `typedSent` on a
manager row runs `BoardWriter.capture` with the message's text and a source reference. `typedSent` fires when the
message is written to the agent, not when chat accepts the send: a queued message captures when it goes out, and one
pulled back or returned to the box never does. A captured card is hidden: it
shows nowhere, in the hub or in chat, until the manager routes it. Routed, it is open work and shows like any card; a
capture the manager closes as answered or drops never shows. The manager routes each capture with `intake update
--route …`, the manager rules' § Intake steps. Forms' `notesSubmitted` event is the second source: it captures the
notes of a submitted form the same way (the "Form notes become a card" bullet in Forms through a manager).

- **Why hidden**: the user called a visible card per message "extremely noisy" and asked for this shape instead:
  "can we build it, but then only an initiative that isn't dropped or marked done by the manager actually gets added
  to the UI so i don't see it? and there doesn't need to be any extra chatter in chat about it" (form
  1796610114-ee59ac17 Q2). So capture writes no line in chat, and a capture that needed no work leaves no trace the
  user sees.
- **Why capture at all**: before the board, the manager recorded asks from its own reading of the chat, and asks were
  lost (managers/D38). Capture makes the record the app's, and the manager's job is only to route it.
- **The route gate** (`route-gate.ts`, the manager's Stop hook `managers.routeGate`): when a manager's turn ends
  with captured cards still unrouted, the gate blocks the stop with a nudge naming them, at most twice in a row. Past
  the second nudge the stop goes through, and the gate marks each such card by wanting its `input` waits as
  `{ kind: input, text: 'Unrouted: …' }` in `CardWants` (`unrouted` is a captured card with such an `input` entry), which shows it in
  Needs you with the reason `Unrouted`, so the user sees the ask the manager left. The want ends at the first read
  that shows the card routed, closed or dropped, and the sync clears the entry; a lagging read only delays the clear.
- **Why two nudges, then the user**: an unbounded gate can hold a manager in a loop, a model call each turn. Hermes
  Kanban bounds the same gate at two nudges, then books the miss, and never nudges a worker that already handed off
  (R44.4). The board books the miss in front of the user.
- **A free script**: the gate is a Stop hook script asking the app, with no model call (managers/D41: nothing polls
  through a model).

## Result cards and install cards

- **Which results close** (`closesCards(text)` in `result-cards.ts`, over `finalResultFields` in
  `src/shared/final-result.ts`, the labels the mailbox already requires on a worker's result): a linked worker's
  `result` to its real manager, at the manager's first receipt of it, closes its cards when all of these hold: the
  `Status:` value's first word, its leading letters, is `done` (`done — <outcome>`, `done—<outcome>`, `done.`, a bold
  `**done**`); the `You need to:` value is `nothing` or every non-empty `;` item of it starts with the word `install`;
  and the result is pushed. A check named after `not checked:` on the `Checks:` line holds no card open. A `partial` or
  `blocked` result, one whose `You need to:` line holds anything else, as a `/clear` or a push approval,
  and one that is not pushed close no card: the manager closes those by hand once the work is done
  (`agent-plugin/rules/manager.md`). A card another open row still works on stays open: one the wants link to another
  open row, the links the result's fresh ledger read took in included.
- **When a result is pushed** (`unpushedReasonsOf` in `start.ts`): the checks' `commitsOf` returns, for the worker and
  the shas its `Commits:` line names (7 to 40 lowercase hex characters holding a digit, read up to the next label), only
  `pushed` commits and no `unread` reason, and that line does not hold `waiting on`. It judges the commits recorded for
  the worker and those it names, so a peer's commit holds a card only when recorded with the worker's
  (`docs/features/worker-stop-gates/design.md` § Check runs). A worker with no commits is pushed. A read that fails or
  outlasts its 5 s deadline counts as not pushed. The push state read and the ledger read, under its own 5 s deadline,
  run together.
- **What is logged and mailed**: a worker with cards whose result is not done or owes the user more than installs logs
  `result of <worker title>: cards left open: not done or owes the user`, and one that is not pushed logs
  `result of <worker title>: cards left open: not pushed` (`install card not opened: not pushed` for a result that
  keeps its cards open but names an install). A result not pushed that would close cards or open an install card also
  sends the manager one `cards-left-open` event naming those cards and, a line each, why: the `Commits:` line saying
  commits wait, a read that failed, an `unread` sentence, or a commit that is on no remote, on no branch with no copy,
  or in no clone the worker used. Commits with one newest copy share a line. Each commit line names the commit holding
  the card by its short sha, with its subject and branch where known, so the manager can
  see when it is another session's. When the result also names an install, the event says its install card was not
  opened and to tell the user of the install once the commits are pushed.
- **Result cards** (`createResultCards` in `result-cards.ts`): `close(cards, text)` sends each closing card's `close`,
  the result as the evidence, and posts nothing to chat; the manager tells the user with `tell_user` (The completion
  check). It returns `firstWritten`, the first card whose close is written (null when none is), and `settled`. A close
  on an unread or unreadable ledger has no first try until that ledger reads, so it waits for that read.
  `openInstall(card, text)` opens the install card. `judge(managerRow, text)` records the verdicts (next).
- **Verdicts** (`judgedEntriesOf(text)` in `judged-entries.ts`): every linked worker's `result` to its real manager,
  at the manager's first receipt, whatever its status or push, has each entry of its `Judged:` line recorded as that
  card's verdict, its event sent before the closes, since intake takes no verdict on a closed card; a verdict whose
  first try fails or waits on an unread ledger is retried after the close and comes back refused. The line is `none`
  (alone or leading a reason) or entries separated by `;`, each
  `<ledger>/I<n> confirmed|changed|disproved — <measured> (<source>)`, the id read in backticks too: the source is the
  parenthesised group that ends the entry, nested groups kept, the measured value the text between the dash (an em
  dash or an en dash, spaced or not, or a spaced hyphen) and it. Each entry goes through the card sync as a `verdict`
  event, `intake verdict <ledger> <id> --verdict <kind> --measured=<text> --source=<text> --actor app`, the card any card on a
  listed ledger, the run's own or another. An entry that does not read, or that the tool refuses, sends the manager one
  `verdict-refused` event naming the entry and why; the result itself is never refused for it. A changed or disproved
  verdict puts the card in Needs you through the `answer` wait intake sets.
- **Install cards** (managers/D42): a result whose `You need to:` line holds an item beginning with the word
  `install` (items separated by `;`; `installNeededOf(text)` in `result-cards.ts` reads it, so no other line or
  message field carries an install) opens a new card linked to the one it finished, waiting on the user (`install`).
  When the cards close, it opens once, on the first card whose close is written, on its first try or a later one;
  when no close is written, or every card stays open for another row, it opens on the worker's first card once the
  closes settle. When a pushed result keeps its cards open, it opens at once on the worker's
  first card, since the user hears of every install; a result not pushed opens none, since an install builds from
  `main`. While the app stops, none opens.
  The app adds it as `intake add <ledger> --request <text> --title <text> --route follow-up --source <card id> --waits install <text> --actor app`, the title being the item with its first letter capitalized (`Install Auri 1.79.0`). It stays in Needs you until the user installs or restarts
  and the manager closes it, or the app does (below). A chat line alone was missed once, and an old build ran overnight for about $98.
- **An install the running app already is** (`install-asks.ts`): at each good read, an installed app
  (`services.appBuild` set), outside a drive run and a self-test, closes each open install card whose target is
  `Auri <version>` at or below its own version, the evidence `Auri <own version> is running`. It reads the target from
  the card's `ask`, or on a card with no `ask` from its first `install` wait's text, and only when the whole text names
  Auri (a leading `install ` and a trailing parenthetical aside), so an install of anything else stays open. A card with
  an ask of another kind never closes, and each card is sent once per app run. A dev app closes none.

## Settles and the closing result

Planned in `plan-card-settle`, not built yet. No settle is written to a real ledger before the manager of this domain
allows it: an `intake` older than the settle event refuses a whole ledger that holds one.

- **Two tools**, main agent only (`card-tools.ts`). `set_card_goal` refines a card's goal and lines in one write.
  `settle_card` records what the session did for one card: the lines met with their evidence, where the work stopped,
  what was not checked, what the user owes, its commits, and the verdict on the card's claim when the work checked it,
  written first since a closed card takes none. A session may name only a card it is linked to. The answer
  is the ledger's own: whether the card closed, which lines are left, and the ask cards. A write that failed is not sent
  again behind the session's back; the session calls again.
- **Commits**: the app looks up whether a remote holds each commit named, through `checks`' `commitsOf`, and the settle
  says so per commit.
- **What the user owes wakes the manager**: a settle that opens or joins an ask sends one `settle-owes` event at once. Any
  other settle waits for the closing result.
- **The shorter result**: a worker that holds a card, or settled one since its last closing result, needs only `Status:`
  and `Not checked:`; any other worker needs the eight labels, and a worker with cards may still send all eight. A `done`
  on the shorter list is refused while a linked open card has no settle from this session since its last closing result,
  naming the card, and while a commit of the session is on no remote and named nowhere. `partial` and `blocked` pass.
- **Joined settles**: the held result reaches the manager under its turn's settles, each under its card's title and goal.
- **What closes**: a result on the shorter list closes no card and opens no install card, since its settles did. A result
  with all eight labels keeps the path above, for the linked cards the session has not settled. `Judged:` is read on both,
  apart from a verdict a settle already wrote.
- **At a close**, a card the session settled is unlinked with no line, so the settle's own note stands, and no
  `cards-stopped` names it.
- **A session the user started** that a plan linked to a card is told its cards by one `cards-linked` event.

## Refused moves

A move the tool refuses for good (`refused`: a closed, moved or unknown card) that the user's board still expects — a
worker's link, the close on its result, the close of an install the running app already is, an install card — reaches the manager that owns the ledger as one
`card-refused` mailbox event, sent once per refused move — the tool's `refused`, or a card on a ledger no listed
ledger or alias names (Every card's ledger is read): the card, the move in plain words (`link worker <row>`,
`close it on a worker's result`, `close it as installed`, `open an install card`) and each reason line the tool printed. It leads the
manager's next turn (`next-turn`) and wakes no resting manager: the card already holds what the user sees, and the
manager decides whether to reopen it or let it be. A card on a ledger no domain holds goes to the one real manager of
its linked workers, and to no one when the workers map to none or to several. The sync drops the move after sending, so a refusal is never sent again for the same
want. A refused `start`, waits, clear, plan or unlink is logged and its want dropped, with no message: the card closed or
moved, and the close already cleared its waits.

The wants are the whole truth for the waits the app holds (`answer`, `review`, `input`) on the ledgers this app's own
managers own: the ledgers whose domain's manager is one of its real manager rows. The sync takes every item of a
listed snapshot, not only the cards the wants name. Once it has started, a read entry of one of those kinds on an owned
ledger that no part wants is cleared like any other lacked move, so a mark an older app left on a card, or one whose
part ended while the app was down, does not stay in Needs you. The `answer` a changed or disproved verdict sets,
whose text starts `verdict ` (`isVerdictWaits`), is intake's until the user decides the card: while a read shows it,
the sync sends that card no `answer` clear, stray or pending, and no part's `answer` want, a form's included. It also
sends none while the card's last read is older than its last landed write or its last `failed` `verdict`, since that read cannot show whether a verdict
set the mark, nor while a `verdict` event on the card runs, since it may be setting it. What it held back goes out once
that verdict is answered `unchanged`, `refused` or `not-yet`, or at the next read when another write on the card failed
and no show has started since; after a `written` or `failed` one, a show that
started after it sends what is still lacking. A mark on a ledger no own
manager owns is left alone:
the stable and dev apps share the ledgers but not their managers, and each would clear the other's marks. A card the
snapshot lacks, on a read ledger, reads as unread, and the sync sends every move wanted on it.

## Relay and pick

Work one manager hands another becomes a card in the owner's domain, never a write into the other manager's ledger
by the sender (managers/D43: one owner per store; other sessions relay to the owner).

- **Relay**: `intake relay <from-ledger> <id> --to <domain> --words <text>` makes a card in the owner domain's
  ledger, owned by that domain's manager, in state `offered`. It carries the user's exact words and its `origin`
  (`{ ledger, id, words }`). The tool sets its `waits` to `pick`, so it shows in the owner manager's Needs you. The
  source card ends in state `moved`, its pointer naming the new card, as `intake move` leaves a card, and the tool
  prints two lines, `<from>/I<n> relay` and `<domain>/I<k> add`. The relaying manager sends the owner a `handoff`
  naming the new card id.
- **Pick** (managers/D43): the owner manager starts nothing on arrival. It asks the user whether to do the work now or
  add it to the backlog, and records the answer with the user's words: `intake pick <ledger> <id> --now|--backlog
  --words <text> --source <ref>`. Now routes the card, backlog parks it. When the user's own words already said now,
  the owner manager records `--now` with those words and asks nothing. Before D43, a manager that got a task started
  it at once, without the user choosing the timing.

## The reset list

Work the user puts off until a token reset sits on a list the app brings back at the reset (managers/D44).

- **On the list**: the manager parks the card with `intake park <ledger> <id> --until reset --why <text>`. Parked, it
  leaves the Initiatives section until it is reopened.
- **At the reset** (`reset-list.ts`): the app knows the plan's reset time from plan usage (`resetsAt`). Once it
  passes, the app reads the manager's ledgers again (the watch's `refresh`) and sends the manager one `reset-list`
  mailbox event naming each card that read shows parked until the reset, so a card the manager just reopened or
  parked is not missed or listed by a lagging read. When that read fails or takes over 2 s, the app logs it and
  sends from the last cards it read fresh for that manager, or, with none, from that manager's cards in the watch's
  last listed snapshot. The kind is
  `interrupt`, so it starts a resting manager. A reset that passed while the app was closed is sent at the next start:
  the app keeps the time of the last reset it sent, and sends when the latest passed `resetsAt` is newer.
- **What the manager does**: goes over the list with the user before starting any of it. It starts a card at the
  reset without asking only when the user said to start that card as soon as tokens reset. Without the list, work put
  off to a reset started by itself, with the user choosing neither what still mattered nor the order.
- **Why the app**: a manager cannot watch a clock between turns, and a model that polls for the reset costs tokens
  for nothing (managers/D41). The app already holds the reset time.

## Manager domains follow a rename

A manager's domains bind to the title its row shows, so a rename, by the user's dialog or an agent's
`sessions.setTitle`, would leave them on the old title. `domain-rebind.ts` moves them: managers main hears each real
manager row's title (its user, agent or first-message title; a row showing only its folder label tells nothing), and
when it changes runs `decision rebind <domain> --manager "<new title>"` for every domain the last good list names
under the old title, one run at a time across rows. From the rename until the good list names the new title, the row
keeps those domains (`ledgerByRow`'s `movingDomains`), so it never turns domain pending in between and its blocks and
notes do not change; a finished move the second good list after its run still does not name under the title ends
anyway, logged, so a domain moved elsewhere since never stays on the row. A second rename mid-move carries the same
domains on to the newest title, unless another real manager row shows it: then the move ends, logged, the domains
stay where the run in flight leaves them, and the row's next title is only remembered. Nothing moves for a title with
no domain, before the first good list (logged), or onto a title another real manager row shows (logged; the old title
stays the row's last, so its next rename moves its own domains and never the other manager's); a run that fails logs
why and drops the move, and the manager turns pending as the list says. The plugin host stops a stopping plugin's
processes, so a quit or plugin stop mid-move can kill a run partway and leave the domains split between the two
titles; the user judged this too unlikely to guard (2026-12-06), and the manager rule's check of
`decision domain --session` catches it. No move starts once the part is stopping. An untag or a close drops the
row's move and its remembered title. The take-over (Taking over) needs no change: it rebinds the old manager's
domains itself before it retitles the caller, whose own earlier title then moves only the domains it held.

## Domain pending

Every manager owns at least one domain: a session with no domain is not really a manager (intake I87). A manager row
whose title no domain charter names is **domain pending**, whichever route made it a manager (the start prompt's Role
step, `start_session`'s `role`, `managers.toggleManager`) and whether it was tagged before the rule or after.

- **Which rows**: `domain-status.ts` (`nextDomainStatus`) steps over each real manager row's domains in the last good
  `intake ledgers` list (`ledgerByRow`, `[]` for a row no charter names), as everything else that reads domains does
  (Reading). Binding reads the list alone, never a ledger's `show`. Before the first good list no row is pending, so
  the gate is off where the domain tools are missing. A failed list after a good one, a list naming no domain ledger
  included, keeps the status as the last good list left it: the pending rows and the gate stay, so a transient
  failure never flips it. A row is bound as soon as `intake ledgers` lists a ledger that names its title, so pending clears seconds
  after a `decision create` or `decision rebind`. A rename moves the domains with it (Manager domains follow a
  rename), so it makes the manager pending only when that move fails.
- **What the app publishes**: the keyed slot `managers.domains` (each manager's ledger names) and the slot
  `managers.domainPending` (the pending rows; the demo step's stand in while it runs). The page draws the hub header
  tag from them (The side bar).
- **What the manager is told**: one `domain-pending` event through the mailbox (`next-turn`: it leads the manager's
  next turn and never starts one), once per pending spell and per app run, to a running or a resting manager. Its body
  is `domainPendingNote(title)`, which points to the manager rules' `manager-reference/domains.md` § Setting up a domain.
  The same note is pinned at each of the manager's process starts while it is pending, so a cleared or restarted session knows it.
- **What it blocks**: the chat plugin's `addLaunchCheck` seam lets managers refuse `start_session` from a pending
  manager (`LAUNCH_REFUSAL`; a real manager's start, outside the `cardFreeRoles` roles, that names no cards gets `CARDS_REFUSAL`, Card links and moves) unless the new session has the manager role, so a pending manager may still start a
  hand-over's successor. The page's `managers.attach` of a worker to a pending manager is refused with
  `attachRefusal(title)`, which the page toasts. `LAUNCH_REFUSAL` tells the manager to set up its domain and, when it
  was just bound, to wait until `managers.domainPending` no longer lists its row; `attachRefusal` says only that the
  manager takes workers once its domain is set up and the app has read it.
- **What the manager does**: asks the user in a form to pick an existing domain no open manager holds or name a new
  one, then binds it with `decision rebind` or `decision create`. A domain another open manager holds is not offered:
  it moves only when that manager hands it to a new manager (`auri:manager-handoff` § Handing over one domain). A
  domain whose manager ended and owned only it is taken with `managers.takeOver` from the ended record, the pending
  session's own title passed, before the rebind, so the former workers come along; for any other ended manager the
  user picks which still-open former workers to attach once the row is no longer pending. A session taking over from
  another manager rebinds in the skill's own steps, ahead of starting workers.
- **Not saved**: the told set is per app run, so a pending manager is told again after an app restart.

## The Manager flow

A tagged manager row sits on the workflow plugin's built-in Manager flow, a base flow
(`docs/features/workflow/design.md` § Base flows), held in the data and drawn in the manager session's hub header and
strip; the side bar card draws its own tags instead: the `managers` plugin sets it with the workflow's `setBase` at the
tag and at each start once `managers.json` is read, and takes it off at the untag.

- **Stage**: `Waiting on you` while the manager's row shows Needs you (main reads the row's top activity in
  `sessions.activity`, so a main restart reads it again with no page report), else `Reviewing` while `forms.held` holds a round this manager reviews, at either stop, or while a worker's flow is held for this manager's review (`isHeldForReview` with `review.reviewer` this row, § The plan-ready hold), else `Managing`. A flow in `revising` or `released` does not count.
- **Needs-you count**: the base's `needYou` is the count of the manager's initiatives that need you, so the tag reads
  `Managing · 2 need you`, and `Managing` alone at 0. The flow draws no pane of its own; the initiatives draw in the managers plugin's hub section.
- **A workflow run nests**: a workflow skill the manager loads for its own edits draws as a second, smaller tag after the
  Manager flow's tag in the session hub's header and its strip; its checklist draws no section in the hub (the workflow
  plugin draws no side pane for a flow with a base), so the hub holds the Session header, Main agent, Initiatives and
  Messages. It never moves the row off the Manager flow. The manager's card in the sessions side bar draws neither
  tag.
- **The demo's manager**: a manager row the demo step holds gets the base too, with no ledger, so it reads
  `Mg Managing`.

## The manager's side pane

The session hub beside a manager session's transcript (chat's side parts, `docs/features/chat-bar/design.md` § The
session hub) holds the Initiatives section the `managers` page adds, drawn only on a tagged manager's session and
hidden on every other, right after the Main agent section (order 21). Beside it is the mailbox's Messages section,
which every session's hub draws. A manager draws no workflow pane, and Skills and Context are off by default
(`plugins.disabled`).

- **Initiatives** (`managers.initiatives`, summary `<n> need you`, none at 0): the board as a grouped list. The user
  picked a list over a full-page kanban (form 1797279012-f875d031), and small cards in these groups
  (form 1798011593-efe11e7d). Each group head is a sentence-case `text-12` semibold `fg-secondary` line with its count in
  `fg-tertiary`, and a group with nothing in it is left out, Needs you apart. A card's first line is its title (its
  request while it has none), one line cut with an ellipsis, the full request its tooltip. No card id shows: the user
  cannot tell what one points to. A card with a verdict has a verdict line: `<kind> <day>: <measured>`, the day its local
  `YYYY-MM-DD`, the kind word alone coloured (`confirmed` in `status-success`, `changed` in `status-warning`, `disproved`
  in `status-error`), the source the line's tooltip. The groups, in order:
  - **Needs you**: first, while the manager is held (The stop hold), a `Held messages` card with the waiting count:
    `<n> messages wait since your stop` over the quiet line `The manager takes them up once it has dealt with what
    you stopped`; the hold counts as one in the summary. Then every card that needs you, each with one warning
    tag per thing it waits on, in the tool's order of kinds, ending its first line (`Answer`, `Review`, `Input`,
    `Install`, `Pick now or backlog`, `To do` for an ask that is no install, or `Unrouted` in place of an unrouted card's
    `Input`), a `from <manager title>`
    line when the card came from another manager's ledger (the ledger's name when no manager row owns it), its verdict
    line, and each waits text on a quiet line of its own, led by its tag's word (`Review: plan ready`) when the card
    waits on more than one thing. An ask card has a `For:` line naming the cards that wait on it by title. With no hold
    and no such card, a dim `Nothing needs you` line.
  - **In progress**: every open card that waits on nothing and has a linked session still open. Its quiet line is the
    newest such session's status dot, title and compact workflow chip (`L Make 4/9`, the chip's `slimBuild`, drawn
    through sessions' `drawSlimParts`, so managers never imports workflow), a click on it running `sessions.selectRow`
    for it. An older session of the card is not listed.
  - **Next**: open work with no open session that waits on nothing, in the order it starts: a duty that is due first,
    then by rank, then by id number, a card with no rank last. It takes the routes worker, follow-up, research, amend
    and correction, and a relay the user picked for now, and leaves out ask cards. A card shows its note, where its work
    stopped. The first five show, and a `<n> more` fold holds the rest.
  - **Done today**, folded, listing the titles of the cards closed done on the local calendar day. Older done cards are
    not shown. The section redraws at local midnight while the drawn fold holds a card, so yesterday's cards leave it.
  - Both folds open by a click (`managers.toggleHubFold`) and stay open per session for the app run.
  - Off the list: parked cards, the token reset list among them, standing duties not yet due, rules, decisions, answers,
    and the `moved` card a relay leaves with its sender. A list of all of them hid the work that starts next.
- **Messages** (the `mailbox` page's section, `docs/features/mailbox/design.md` § What the user sees): on a manager's
  session it lists the manager's own messages and every message to or from its workers, the copies of its workers'
  exchanges included, so the manager's sends show beside its workers'. The section reads the links from
  `managers.state`; the managers page draws nothing of it.

## The manager's composer

A real manager row is chat-only (`ChatSessionInfo.chatOnly`, `docs/features/chat-bar/design.md` § The composer):
its composer is the box alone, which chat marks while the session compacts (an accent border, and
`Compacting… <m:ss>` while the box is empty). No context line or
cache countdown, no workflow strip or Headless chip, no agent strip or build offer, and no status line (repo, branch,
model and mode chips, spend, key hints). The model and mode stay on their keys, and the hub's Session header shows
model · effort. Headless still turns on and off through `<Leader>wh` and `set_headless`, though nothing on a manager
row shows it. The demo step's managers are not chat-only.

## Forms through a manager

- **The presenter route** (sessions main, `addPresenterRoute`): for an owning session, the session whose popups
  present its forms (`presentIn`), whether that session's agent reviews them first (`reviews`) and the hooks that add
  lines to the hand-off messages. The `managers` plugin registers one route: a worker's forms go to its manager, with
  `reviews` true. With no route a form shows in its own session, as before.
- **Hook points** (`src/contracts/presenter-route.ts`): `before-user` (a form reaches the presenter for review),
  `after-user` (the user's answers reach it) and `turn-end` (the owner's turn or process ended). Each hook adds one
  line to that point's message, in registration order. The `managers` route registers four: the answers switch's
  state, then the pointer to the pinned manager rules, at `before-user`; the pointer and a check of the answers against
  the user's earlier decisions at `after-user`; the pointer and the nudge line (an `answer` with `send_message`, `replyTo` the stop event) at `turn-end`. The pointer's text
  is `MANAGER_REVIEW_NOTE` (`src/plugins/managers/main/review-note.ts`); forms and the stop event only add each
  hook's line.
- **The agent-forms service** keeps every rule keyed on the owning session: the owner's open forms, the deadline,
  re-attach, hand-back, the wake and the `Approved in form:` line into the worker's own turn. An owner holds several
  open forms, since every send of a session the app can wake returns at once (outcome `open`); a session the app
  cannot wake waits, and its waiting call waits until no form of its owner is open. The wake and its `Approved in form:` lines carry the user's word, so they stay on chat's user path. Only the popup moves: a presented form carries both `sessionId` (the popup's session) and
  `ownerSessionId`.
- **Popup order**: a session's popup holds several forms, one active at a time. An Allow prompt leads (below), then
  the forms oldest first, the manager's own forms and its workers' forms in one order. The user moves between them
  with the tab strip in the popup's header and the next and previous form keys
  (`docs/features/session-popups/design.md` § Look); when the active form ends, the first form in that order shows.
  The row mark (`Form from …`, `answer`) follows the same order.
- **The review hold**: a round from a worker whose route `reviews`, while the manager's process runs, does not show.
  Forms sends the manager a `form-handoff` event from `app:forms` through the mailbox, which delivers it as
  `interrupt` (into the running turn, else at once at idle, `docs/features/mailbox/design.md` § Delivery), naming the worker, the round id,
  each item with its recommendation (or the saved file's path, for a long form), a `Research:` block with each
  question's research field on one line, a `Decisions:` block naming per item the decisions in force that bear on it
  (Decisions in the hand-off, below), an `Images:` block naming each image
  the items show by absolute path in a question's summary or context or a finding's text, each
  marked `reference` or `render`, a `Looks:` block naming each look item's sign-off choice and send-backs used, the
  `before-user` hook lines and the tools to call next, `send_back_round` among them on every form. The images go as paths, not image blocks, so they cost the
  manager nothing until its critic reads them. For a round with a look item, the message waits until the verdict
  store's read of each look's send-back count settles; a read that fails is logged and counts 0. The `after-user`
  message reads no count. A manager that is not
  running, or that has no chat profile, gets the form shown at once, with no message. A route change (a link ending, the manager's process
  ending, the `managers` plugin switched off) shows each held form where the new route says. A quit or a reload of the
  plugin is none: it stops before forms, so it parks its route (`park()`), which goes on answering until the plugin is
  back and has read its links, and every hold stays.
- **Held until reviewed**: a held round stays held until the manager calls `pass_round`, `send_back_round` or
  `answer_round` for it. A round left open over an app restart reopens by itself: held again, or shown to the user
  when a review had passed it or the user had already seen it (`shown_to_user` in its file), and held answers are held
  again. It reopens once chat knows whether the worker's and the manager's processes run (chat's `settled`), so a
  manager still coming back keeps its reviews. The hand-off's mailbox key names the round, the stop, the manager's row
  and, for answers, when they were held, so a hold made again follows the receipts of the hand-off already sent and the
  manager gets it once; one that was dropped in the earlier run is sent again. Held answers wait until it calls `release_round` or
  `return_round`, or until the manager's process stops. A turn end releases nothing, so a manager that sends its own form and ends its turn loses no hand-off. When the process
  stops, a held round shows to the user in the manager's popup at once, as when the manager is not running, and held
  answers go on to the worker unchanged. A hand-off whose final receipt is `dropped` (the manager was closed or
  removed) or `recorded` releases its form at once, so a held form never waits with no way out. A `read` receipt
  (the manager took the hand-off with `read_messages`) keeps the hold, as a delivered one does.
- **The reminder**: the hand-off's `delivered` receipt carries the number of the manager's turn that took it in
  (`docs/features/mailbox/design.md` § Receipts); a `read` receipt carries none, so forms takes the manager's latest
  turn from chat's `turnStarted`, the turn `read_messages` ran in. Each entry of the `forms.held` slot records it as
  `handedOffTurn`, null until a turn takes the hand-off in and 0 when a turn of an earlier app run did. When a manager's turn ends and leaves held forms it took in
  unreviewed, the managers plugin sends the manager one `review-reminder` event through the mailbox: `Worker forms wait
  for your review: <list>. Review each with pass_round, send_back_round or answer_round (before the user) or
  release_round or return_round (after the user); a form holding a look sign-off takes pass_round or send_back_round
  with the look critic's report and a form holding a memory review or a choice that approves an action takes
  pass_round, never answer_round. This reminder comes once per form.`, each entry of `<list>` being
  `"<heading>" from <worker title> (round_id <id>)`, joined with `; `. A form is named again only after it left
  `forms.held` and came back, after its reminder failed to send, or when its hold moved to another manager; a turn end
  with no newly unreviewed hold sends nothing. Nothing is sent while the manager's own subagents or background tasks
  run (chat's `ChatSessionInfo.background` above 0), since the reminder wakes it (managers/D58): what is due goes at
  the first turn end with none running, when the count drops to 0 while the manager is idle after a turn end, or when
  its process ends.
- **The reminder's stages**: the same `review-reminder` event also names the manager's held stages
  (`§ The plan-ready hold`): its `data.stages` holds `{ workerRowId, stage, subject }` per stage, `rounds` is `[]` when
  only stages are due, and one message carries both paragraphs when both are due. A stage is due once per hold, keyed
  by the worker and the hold's `heldAt`, when it is held for that manager and either its `stage-held` hand-off was
  taken in by the manager's turn that just ended or earlier, or it has no hand-off because the mailbox refused or
  dropped it and it was held before the start of the manager's turn that just ended, so a lost hand-off is still
  named at the end of a later turn; one held during that turn is left to its own `stage-held`, whose send may still
  be under way. A hold from an earlier app run is named as soon as it lands in `workflow.flows`, but only when the
  reminder first sees it with its hand-off taken in: workflow opens its flows only after `ready`, which waits on the
  managers plugin's first bases, so the reminder's seed knows no flow and names no lost hand-off. A hold from an
  earlier run with no hand-off, or one owed, gets a fresh or owed `stage-held` from workflow instead, and is named
  after the turn that takes it in. A stage held for a demo manager, or for a manager whose process ended, is never named; one held
  again (a new `heldAt`) or moved to another manager is named again. The text, with each entry `"<worker title>" (row
  <row>) at <stage>, reading <plan file>`:
  `Worker stages wait for your review: <entry>; <entry>. Act on each with run_command, session set to the worker's row:
  workflow.approveReview (arg: an action id, or '' for the default), workflow.sendBackReview (arg: your note) or
  workflow.handReviewToUser (then tell the user why in your form or with tell_user). This reminder comes once per hold.`
- **The Allow prompt is never held**: a risky command's Allow prompt from a worker shows in the manager's popup
  first, ahead of any form already open there, and only the user answers it; the review tools cannot reach it. The
  worker's open form keeps its slot while the Allow waits (`docs/features/permission-review/design.md` § The confirm
  round's slot).
- **Closing the manager**: the close guard keys on the owning session, so the user may close a manager while a
  worker's form shows or sends in its popup. The link ends with the close, and the form moves to the worker's own
  popup with the edits the user typed in it.
- **The research field** (decision managers/D18): a worker's question carries `research` — the findings it rests on, the
  searches run and one line on why it stays open — so the manager can tell a question research already answers from
  a forked one. The question kind keeps the field optional; the check sits where forms decides the hold, so only a
  form a presenter route sends for review is refused without it, except a question with a `look` or an `approves`
  choice. The app checks its format and runs nothing. The user's card does not draw it; the round file keeps it, and
  the hand-off shows it. The settle test both sides run is one text, the `auri` forms skill § Questions, The settle
  test.
- **The review research**:`pass_round`, `answer_round` and `send_back_round` take a `research` entry
  per item, `{ searches, findings, outcome }`, the manager's own settle test on that item (`outcome` is `settled`,
  `forked`, `send_back` or `no_hits`). A call that leaves one out is refused, naming each item; a look item and the
  app's repeat question need none. The review saves each entry with the round file, where the retro reads it.
- **`pass_round`** (manager's tool): the round id, and per item its `research` and a changed recommendation or
  rationale, or a settle.
  The form shows in the manager's popup headed `Form from <worker>`, with the manager's recommendations. The worker's
  own round is unchanged, so its re-send still re-attaches.
- **The per-item settle**: a settle names the manager's pick (and a finding's action), the cite line of the source it
  rests on and a plain `reason`; the cite never reaches the user. The settled item leaves the form the user sees and shows nowhere on it, never
  as a filled answer (managers/D13). The shown round carries the settled entries outside the fingerprint, as it carries
  callouts and repeat probes, so the worker's answers stay index-parallel with what it sent and every index-keyed part
  (look indexes, probes, callouts) keeps its item. The worker's call gets the settled item answered with the pick,
  marked `settled_by: "reviewer"`, the cite in its notes. `pass_round` refuses a settle on a look item, an item with an `approves` choice or the app's
  repeat question, and a call that would settle every item, naming `answer_round`.
- **The look guard** (visual validation, managers/D10): a question with a `look` field is a look item, a sign-off the
  user judges by sight. `pass_round` refuses a form with a look item unless its `looks` argument holds the look critic's
  verdict for each one, and refuses a fail verdict while that look has send-backs left. The app writes each verdict to
  `~/.agents/wigley-forms/look-verdicts.jsonl`, its one writer, and appends the verdict line to the item's rationale in
  the shown round only, so the user sees the critic's view beside the render. `answer_round` refuses any form holding a
  look item. The manager's steps are `agent-plugin/rules/manager-reference/reviewing-looks.md` § A form with a look.
- **`send_back_round`** (manager's tool): the round id, the verdicts in `looks` (on a form with a look item), a note,
  and per item its `research` and an optional note. It ends the held round back to the worker unanswered, through the agent-forms
  service's third end kind, `rework`, and the user never sees it. The `rework` payload is opaque to the service, so
  only the guards and the wording know a look.
  - **A look send-back** (a fail verdict): the worker's `ask_round` returns outcome `rework` with each failed look's
    checklist and reference paths, and the worker renders again and asks again. A look gets at most two send-backs
    per worker row and look title, counted across rounds from the verdict store; after that the manager passes the
    fail verdict to the user.
  - **A form send-back** (no fail verdict): an item needs research nobody did, so the form goes back with a required
    note naming what to research, settle or re-ask. The rework carries the note and each item's note, and the worker
    researches, settles and asks again. A form gets at most two per worker row and form heading, counted from `~/.agents/wigley-forms/form-send-backs.jsonl`; past them the
    manager passes it. The manager does not research on its own model: the worker does.
- **The user's answers are held at the manager**: when the user submits a form that shows in the manager's popup and the
  manager's process runs, the answers do not reach the worker's call yet. The manager gets an `after-user` message with
  the user's picks, the form note and one `Settled` line per item the manager settled. It calls `release_round` (round id) to send them on unchanged, or `return_round` (round id and one callout per
  item it questions) to show the user only the called-out items, each with the user's answer as the draft and its
  callout, the other items held back with their answers (managers/D24). The next hand-off carries the whole answer set
  and names the items answered again, and the worker gets every item's answer in its own order. The manager cannot
  change an answer. A manager whose process stops releases all its held answers unchanged; a turn end releases none
  (held until reviewed, above). When the answers are not held (the manager is not running), the manager gets a one-line
  copy of them. The copy carries the user's answers, so it stays on chat's user path, by `chat.send`, not the mailbox,
  and it starts a resting manager.
- **Blank items filled by the manager**: `release_round` takes `answers` for items whose user status is `untouched`:
  one entry per item with the manager's pick, its `research` and a one-line cite, checked as `answer_round`'s entries
  are, and refused whole on a look sign-off or a memory review. The release keeps the review `pass_round` saved. Each fill is saved with the cite
  after the user's own note in its notes and listed in the saved body's `reviewer_filled`, so the agent gets it marked
  `settled_by: reviewer` from the live call and from the saved file alike, and `answered_by` stays `user`. A reopened form shows a filled item as the
  user left it, with no pick, so the fill never reads back as the user's own.
- **Form notes become a card**: when the user submits a form holding any note, the forms plugin emits `notesSubmitted`
  (round id, heading, owner row, presenter row, the form note first, then each shown item's notes). Managers'
  `capture.formNotes` writes one `captured` card in the first domain ledger of the presenting manager, else the
  owner's, with the source `form:<round id>@<ISO time>`, and counts it in `settled` so the route gate waits on it as on
  a typed message. `notesSubmitted` carries only notes its form id has not already published, a held submit and its return included, also when the app restarted between them,
  and none left as the newest answers submitted to the same form before it opened gave it,
  and fires at most once per shown form. A
  reviewer's fill, a cancel, a draft, a headless answer and a submit with no changed note capture nothing.
- **The answers switch** (`Answers forms`, per manager): one line in the `before-user` hand-off says whether the manager
  may also answer items from its own judgement. It covers only those: a settle that rests on a source by the settle
  test, in `pass_round` or in a full `answer_round`, goes ahead with the switch off. `answer_round` answers every
  question and finding or none, the app's repeat question aside: it refuses an answer to that one, which stays
  unanswered (decision managers/D13: a manager never fills an answer in a form that reaches the user, so a filled answer
  is always the user's own): it refuses a call that leaves an item open, and a round with a choice that `approves` an
  action, so an approval is always the user's own. To leave items to the user, the manager passes the round with its
  picks as changed recommendations, which draw as the Recommended badge, never as a selection. A full answer returns the
  worker's call at once with the manager's answers, marked as the reviewer's (the saved field `answered_by` is `'user'`
  or `'reviewer'`).
- **The manager's own forms never block** (decision managers/D1): every `ask_round` returns at once, a manager's as
  every app-started session's, with outcome `open` and the form's `round_id`, so worker hand-offs and stop events reach the manager while the
  user answers. When the user finishes a form, the wake names its round id, and the manager collects it with
  `collect_last_round` and that round id.
- **The reminder sits behind the managers plugin's seam**: the forms plugin knows no manager. It
  publishes the `forms.held` slot with each hold's `handedOffTurn`. The `managers` plugin reads `forms.held` at each manager turn end to send the reminder. Forms and manager
  wakes stay app features (decision D5), but because the manager-facing parts read only these two seams, a manager
  on the harness side can take them over later without a change to forms.

### Forwarding an approval

An approval counts for a session's auto-mode classifier only as the user's own message (`byUser`) in that session.
The forms service posts a form's `Approved in form:` lines into the form's owner, so a worker's form the manager
passes to the user already reaches the worker. Two cases need the manager: the user approves a worker's action in the
manager's own form, or says yes in the manager's chat. The manager then runs one of two main-process commands, each
arg naming the worker by row id:

- `managers.forwardFormApproval` `{ worker, roundId }`: the round must be the manager's own form, ended by the
  user's submit. The forms export `approvedActions` gives the actions its picks approved, and each posts into the
  worker as `Approved in form: <action>`, the forms `approvalLine`.
- `managers.forwardChatApproval` `{ worker, quote }`: the quote must stand verbatim in a message the user typed into
  the manager's composer. Chat keeps those messages per row (the export `userTyped`), saved with the row, since a
  `byUser` flag also marks the app's own wake lines, which carry agent-written text. The whole message posts as
  `The user wrote in their manager's chat: "<message>"`, each `"` and `\` of the message behind a backslash there, so
  none reads as the end of the quote; the approval's stored action is the message as typed. The app proves only that the
  user typed that message, not that it approves the action ("don't push yet" holds the quote "push"), so the line states
  just that and the worker's classifier judges the words. The line holds no text an agent can set, such as the manager's
  title, so a `byUser` line carries only the user's words.

Both refuse first a run that is not from a manager's session or names a worker not linked to it, then a source that
does not hold the approval (a form the manager's row does not own, a form with no approval the user submitted, a quote
no typed message holds), each with the reason in the run's error.
`userTyped` keeps only the texts the user sent from a row's composer by key or click. It never keeps a send that an
agent's command run starts (`chat.send` run by an agent), a send chat refuses, a text longer than 2000 characters
(`USER_TYPED_MAX_LENGTH`), or another plugin's `byUser` send. It keeps the newest 50 messages and
keeps them across a `/clear`. The form is found by the manager's row, which owns the forms of every conversation it has
held since its last `/clear`, so a form made before the manager restarted its own session is found, and one made before
a `/clear` is not: the manager forwards the user's chat approval instead, or asks again. They post once,
into the worker's running turn when one runs, else as its next message, and keep no store: a manager that starts a
worker later forwards then. A form's approval may be forwarded again, to any of the manager's own workers: the
approval is of the action the form named, and the forward posts only into the manager's own workers. A forward stays on
chat's user path, never the mailbox, since a mailbox message never approves a gate
(`docs/features/mailbox/design.md` § The envelope).

## The plan-ready hold

A worker whose workflow reaches a stage that declares a manager review (the Build workflow's plan-ready stage) is held
there until its manager acts (`docs/features/workflow/design.md` owns the hold: its record, row tag and strip). The
managers plugin supplies the reviewer through the presenter route and reads the hold in three places:

- **The hand-off**: workflow sends the manager a `stage-held` event naming the plan file (`docs/features/mailbox/design.md`
  § Stage review events). The worker's stop is not reported (§ Worker stop events).
- **The reminder**: § Forms through a manager, The reminder's stages.
- **The Manager flow**: Reviewing while a flow is held for the manager (§ The Manager flow).

The manager acts through three commands run with `run_command` and `session` the worker's row: `workflow.approveReview`,
`workflow.sendBackReview` (at most 2 per plan file) and `workflow.handReviewToUser`; they run with no Allow
(§ Sessions and workflow with no Allow). The manager never blocks on the worker (D225): the hold waits with no countdown,
survives the manager's stop and an app restart, and ends through the manager's commands, the user's own Clear & build
or Build in new session (which records a `stage-released` event for the manager), the worker leaving the stage, or an
unlink. The manager's steps are `agent-plugin/rules/manager-reference/reviewing-plans.md` § A held plan.

## Model and effort

A manager runs on its own model and effort: the settings `managers.model` (default `opus`, the value of the Opus choice in a Claude session's model picker) and
`managers.effort` (default `medium`). Tagging a session, running or not, sets its model and effort controls to them
through chat's per-session controls, as the user's own pick would, so a running session takes them on its next turn.
A session with no controls yet (never started, resumed from the session host, or still attaching) takes them when
its process first reports its controls; that waiting pick is not saved, so a relaunch before then drops it. When a
process's model choices hold no `opus`, the tag leaves the model as it is and logs why; the user then sets
`managers.model` to one of its values. The user then changes them per manager with the normal pickers; the row keeps
them. Untagging leaves them as they are. A session `start_session` started with a `model` or `effort` keeps the one it
named at its tag: chat's `sessionOpened` carries the launch's picks (`launchPicks`), and the tag skips each role whose
control they name.

Workers start on the profile's default unless the manager names `model` and `effort` on `start_session`. A manager
changes a running worker's with the main command `managers.setWorkerModel` `{ worker, model, effort }` (`''` leaves
one as it is), run from the worker's own manager's session: it checks each value against the worker's picker when its
controls are known, then picks them as the tag does, waiting for a running turn to end or for the controls to come.
That wait holds whether or not the row is a manager. The main command `managers.setManagerModel` `{ manager, model,
effort }` does the same for a manager row, from any caller, and refuses a row that is no manager.

## Worker stop events

Each time a worker's turn ends or its process exits (chat main's `turnFinished`), the `managers` plugin works out
what its manager hears and sends it as a mailbox event from `app:managers` (`docs/features/mailbox/design.md`
§ App senders). Managers keeps the detection, the stall timer and the skip rules; the mailbox's policy decides how
each event is delivered (§ Delivery there).

- **The events**: `worker-stopped` for a turn end, `worker-ended` for a process end, `worker-stalled` for a wait past
  the stall time. The body names the worker, its project, how it stopped, its workflow stage and the closing lines of
  its last reply, then the `turn-end` hook lines of the worker's route. The typed `data` holds the worker's row id and
  stage, so a check joins events by field.
- **A refused turn**: a turn the provider refused (login expired, usage limit, full context) is read from chat's
  `ChatSessionInfo.blocked` as the finished turn's event is sent. Its `worker-stopped` carries it as `data.refusal`,
  null for a turn not refused, and its body names the refusal, the provider's message and what ends the wait of the
  messages to the worker, in the place of the line saying the turn ended with no terminal action. The line for a real
  terminal action still follows it. Who the stop wakes is unchanged.
- **A held stop sends nothing**: a worker whose flow is held for its manager's review (§ The plan-ready hold) already
  gave the manager a `stage-held` event, so its stop sends no `worker-stopped`. The turn-end fold that holds the flow
  can land after chat's `turnFinished`, because workflow first reads the plan again before it folds a plan-following
  flow's turn end (up to 5 s, `PLAN_READ_WAIT_MS`), so the stop report waits for it: a worker whose flow is missing or shows
  `turnRunning: false` reports at once; one still showing `turnRunning: true` is decided when the flow settles, or after
  6 s (`STOP_REPORT_SETTLE_MS`, above workflow's plan-read wait) on the flow as it stands. A held flow logs `stop report skipped: <worker title> held for
  review`, clears the worker's stall timer and records the stop as the last report, so the same stop is not reported
  once the hold ends. A process end (`rested`) reports at once.
- **The wake rule**: a worker's stop wakes its manager only when the worker went silent. A worker's **terminal
  action** is a message it already sends that hands the work on: a `result`, a `blocker` or a `question` to its
  manager, an `answer` to it when the worker has no open work left (`docs/features/worker-stop-gates/design.md`), an
  open form, or a plan hold. The board hears each one and moves the card (Card links and moves), so the
  manager needs no stop event to learn of it.
  - **The run** is the worker's work since its run start: the turn start chat's `turnStarted` reported. With no turn
    start heard (the app started or reloaded mid-turn, or the worker's state was forgotten), the run starts at the
    part's start, or at the worker's last forget. A turn that only runs an app compaction (a crossing with no
    message taken in) stays in the run before it, so its end does not begin a new run.
  - **The run's mail**: the worker's main agent's mail to its manager at or after the run start. With no turn start
    heard, it counts from the manager's last message to the worker instead, when the manager's mailbox holds one, so
    a `result` sent just before the app restarted mid-turn still counts for the stop gate and the stop report. The
    plan-hold check keeps no bound then (any hold counts).
  - A turn end after a terminal action in that run: the `worker-stopped` leads the manager's next turn and never
    starts one.
  - A turn end with no terminal action: the worker's own stop gate (`docs/features/worker-stop-gates/design.md`)
    nudges it, at most twice. A stop still without one sends a `worker-stopped` that needs the manager, delivered as
    `interrupt`, so it starts a resting manager.
  - A turn end while the worker's own subagents or background tasks run (chat's
    `ChatSessionInfo.background` above 0) needs nothing: that wait ends in a turn of the worker's own, whose end is
    heard. The one exception: a waiting stop that is flagged itself, has no terminal action, and follows a `flagged`
    streak of run-ending stops at the `managers.flaggedWakeStreak` setting or past it (3 by default, 0 for never)
    needs the manager (managers/D58). A waiting stop neither adds to nor resets the streak: its checks wait for the
    test gate by design, so a flag there alone is expected.
  - A turn end whose mail to the manager could not be read (the read failed or took over 5 s): the run's terminal
    action is unknown, so the `worker-stopped` leads the manager's next turn and never starts one. It names no
    terminal action and its body adds `Mail not read: <reason>.`
  - `worker-ended`: a process that died with no terminal action, mid-turn or while the worker waited on its own work,
    wakes the manager (`interrupt`); any other process end, a user's stop of a waiting worker among them, leads its next
    turn. `worker-stalled` is `next-turn`, except the stall marks below that wake the manager: once per wait for no
    commit (managers/D58), and once per finished turn that still waits when nothing it waits on still runs.
- **Why so few wakes**: in 3 days managers took 98 worker-stop wakes for $27; 89 needed nothing, at $0.20–0.30 each,
  since manager contexts run 150–175k (R46.4; R26.3 found the same shape earlier at lower cost). A stop that moves a
  card tells the manager nothing the board does not already show. The mailbox's policy delivers each kind
  (`docs/features/mailbox/design.md` § Delivery).
- **The stall timer**: the first held end of a wait arms a timer of the `managers.stallMinutes` setting (30 by
  default; 0 arms none), and later held ends keep it, so a worker whose turns keep ending held — a long-lived
  background task such as a dev server — is still heard within that time of the wait's start. At its time a worker in
  a turn is left to that turn's end and the timer armed again; a worker idle and still waiting gets a
  `worker-stalled` event, `… waits past the stall time.`, with a line naming the minutes since the wait began and how
  many subagents or tasks still run, then the waited items, and the timer is armed again for the next mark. Each mark
  reads the worker's commits since its last `worker-stopped` whose facts were read; the first mark of a wait that finds
  none wakes the manager (`data.needsManager`, the body adding `It has made no commit since its last stop.`), so the
  turn the held stops lead does come, and a failed or timed-out read counts as a commit made. A wait that ends while the
  worker is idle and no turn follows within 60 s runs the mark at once: the worker gets its `worker-stopped` event, the
  body adding `What it waited on ended, and no turn of its own followed.` An app compaction that runs while the wait
  ends is no turn (`turnFinished`'s `compactionOnly`): its end sends nothing and starts the same 60 s, since the
  worker's own turn can come right after it. With no stall timer armed (`managers.stallMinutes` 0, or an app start since
  the wait began), a worker with no turn in those 60 s, whose process still runs, is reported as at a turn's end.
  The 60 s is because, of 1,060 waits that
  ended, the worker's own turn followed within 53 s in all but one; a stall mark that comes due inside them is put off
  to the next one. When the row reads differently once the mail and facts are read (a turn, new work, or its process
  ended or running again), the event is not sent and the timers are armed again, so the wait is decided again. A worker
  whose process has ended by then gets `worker-ended` instead: after a user's stop it leads the manager's next turn, and
  otherwise it carries `The work it waited on ended with it.` and wakes the manager unless the run had a terminal
  action. A turn end that is not held, its process end, its close and its clear drop the timer.
- **Waited items**: `waited-work.ts` holds, in memory, the subagents and background tasks each worker waits on, from
  chat's agent events. Each item's line says `running`, `no longer running` or `unknown if it still runs`, and when it
  was last active. A task is looked up when a wait begins, at each later held turn end and at each mark, so a task
  started and gone between two lookups reads `unknown if it still runs`. At a mark its state comes from one process
  sample: found is `running`; a task found earlier, gone now with its root process, is `no longer running`; anything
  else is `unknown if it still runs`. A subagent is `running` when it had an event in the last 10 minutes or owns a
  running task, else `unknown if it still runs`, never `no longer running`; of 355,373 gaps between a subagent's
  events in the app's logs, only 188 were longer than 10 minutes. Items are listed `no longer running` first, then
  unknown, then running, the quietest first, at most 10, and a count the app has no record of is named as unknown.
  A subagent is
  also `running` when a subagent under it that was not launched in the background is, through every level, since it
  has no events of its own while it waits on that call. When every item is no longer running and they cover chat's
  running count, the body adds `Nothing it waits on still runs.` and the mark wakes the manager, once per finished turn
  that still waits, whatever its commits.
- **Repeats are skipped**: a `worker-stopped` or `worker-stalled` event that would repeat the worker's last one to the
  same manager — the same way of stopping, the same stage, the same last reply entry, the same last message sent to
  the worker, the same terminal action, the same need of the manager, the same refusal reason and, for a stall, the
  same liveness of the wait (dead; quiet, with any subagent unknown; or running) — is not sent, so a turn that wrote no
  new reply does not send the manager the same event again, while a nudged turn that wrote nothing still sends one. A
  process end and the wake for a wait with nothing still running always send, and a send the mailbox refused is not
  counted as sent.
- **Facts**: a `worker-stopped` event's `data.worker` carries `facts`, the worker's facts from the `checks` plugin
  (check states, diff, deleted and skipped tests, commits since the last run-ending `worker-stopped`, whether or not it needed the manager), waited on
  for 5 s and null when the read timed out or failed, which the body's `Facts not read: timed out.` or `Facts not
  read: <error>.` line says; `gate`, the stop gate's outcome since that stop; and `flagged`, this
  worker's flagged run-ending events in a row, whether or not they needed the manager. An event that is not run-ending
  carries the streak unchanged, and so does one with no flag whose facts, or one root's, were not read. The body adds a line each after the hook lines (a `Mail not
  read: <reason>.` line when the mail read missed), ending on `Flagged stops in a row: <n>.` only when `flagged` is past 0;
  `worker-ended` and
  `worker-stalled` carry null, null and 0. The rules, wording and flags are in
  `docs/features/worker-stop-gates/design.md` § Worker facts.
- **The nudge**: the manager answers a stop with `send_message` to the worker, an `answer` whose `replyTo` is the stop
  event's id. An `answer` is `interrupt`, so it starts a worker whose process ended. Or the manager forwards the
  blocker to the user in a form of its own, so its row shows `needs you`.

## The stop hold

When the user stops a real manager's turn (chat's `turnFinished` with `stopped`), main calls the mailbox's `hold(rowId)`
(managers/D12): every message to the manager waits in the mailbox, in order — worker messages and their copies, stop
events, form hand-offs and the review reminder — so the manager answers the user first. The user's own messages and form
answers still reach it, on chat's user path. A demo manager or a worker is never held, and a stop while held changes
nothing. The card shows Needs you while the mailbox's view of the row is `held` (The side bar). The hold ends when the
manager's `move_on` tool or the `managers.moveOn` command calls the mailbox's `release`, which resolves with how many
messages waited; they then arrive oldest first, from the end of the manager's current turn. The manager is told of the hold
wherever it would answer what needs the user:

- **The held line** (`hold-note.ts`): the managers plugin adds a chat send prefix, so every message that starts a held
  manager's turn leads with a `[Stop hold]` line naming how many messages wait (the mailbox's `heldCount`) and how
  the hold ends. The prefix goes through chat, not the mailbox, which would hold it too, and is an app note
  (`src/shared/app-note.ts`), so the agent reads it and the transcript draws only the user's own text.
- **The turn-end check**: the hold reminder is the manager's own Stop hook, `managers.holdReminder`
  (`createHoldReminder` in `hold-note.ts`, script `agent-plugin/scripts/hold-reminder/`), separate from the route gate.
  It sends a held manager's reply back once when messages wait and the reply does not name the hold (`\bheld\b`),
  asking it to move on or end with the held count.
- **The hub**: Initiatives lists the hold first (The manager's side pane).

The pinned manager rules' § When the user stops you (`agent-plugin/rules/manager.md`) have the manager judge when the
matter the user stopped it on is closed, call `move_on` itself, say so and ask whether the user wants anything more on
it: the user's next message may be on another thread, so it is no verdict. The hold and what waits survive an app quit and a process end of the manager, kept in the
mailbox's `holds.json`. A close of the manager ends the hold (`docs/features/mailbox/design.md` § The stop hold).

## The completion check

A manager tells the user once when work the user asked for finishes (`agent-plugin/rules/manager.md` § Speaking for
your workers). The completion check is the manager's Stop hook behind that rule, `managers.completionCheck`
(`createCompletionCheck` in `completion-check.ts`, script `agent-plugin/scripts/completion-check/`). Per row it tracks
the chat turn numbers since the last turn end (`chat.turnStarted`'s `turn`) and whether a live main-agent call of an
app tool the sessions plugin marks `reachesUser` (`tell_user`, `ask_round`, `pass_round`, `open_primer`) finished ok in them. A stop
is sent back once when all of these hold:

- the row is a real manager (a demo manager is out)
- no main-agent call reaching the user finished ok in the tracked turns
- mail alone started those turns (chat's `isMailOnlyTurn`)
- the mailbox holds a `result` whose `Status:` word is `done` or `blocked` that the manager took in during the tracked
  turns, by a receipt made since the first of them started: a `delivered` one whose `turn` is one of them, or a `read`
  one (`read_messages`), the mailbox contract's `takenInTurn`. The time counts for both, since a row's turn numbers
  begin again with each app run. A `partial` result, a result with no status and a worker stop, stall or end event
  never count

The reminder asks the manager to call `tell_user` with what finished and what the user owes next when the work was
the user's, or failed, stopped for good or changed scope, and to end the turn otherwise. The check keys on the
receipt that took the mail in, never on the send: the result hold (`result-hold.ts`) keeps a worker's `result` until
the worker's stop, so the manager has only a `held` receipt at the send, which takes nothing in. The script skips a
stop with `stop_hook_active`, so it blocks once per stop chain, and a mailbox read that fails is logged and reminds of
nothing.

## The manager's chat

The user talks to the manager, and the manager speaks for its workers as extensions of itself. A manager's chat holds
only the user and the manager: the user's messages and the manager's replies, with the manager's steps folded as in any
chat. Every mailbox message to the manager — its workers' messages and the copies of their exchanges, stop events,
hand-offs — reaches the manager's agent in full, but is not drawn there. The user sees what passed between the manager
and its workers in the Messages section of the manager's hub (The manager's side pane), and never has to act on a
worker directly. The pinned manager rules hold the other half: its replies carry outcomes and what the user owes
(`agent-plugin/rules/manager.md` § Speaking for your workers).

- **Hiding**: the `managers` plugin tells chat, through `addChatOnly`, that every real manager row is chat-only, so
  its transcript draws no mailbox row (the demo step's managers hide none). A row tagged a manager hides them from the
  tag on, and an untagged row draws them again. A worker's chat draws each delivered message as a collapsed row with
  its sender tag (`docs/features/mailbox/design.md` § What the user sees). A hiding row also draws nothing of a turn
  that mailbox messages alone started but the exceptions in `docs/features/agent-chat/design.md`, and its end marks nothing, so a worker message that needs nothing of the user
  leaves nothing in the manager's chat. The manager answers its workers with `send_message`, so its answers show in
  Messages. A `tell_user` call is the exception.
- **Telling the user**: a manager's main agent calls the `auri` server's `tell_user` with markdown `text` once when
  work the user asked for is done (The completion check), and for what the board cannot see: a major turn in that
  work, or a finish no worker result carries (managers/D19). Chat draws the call as a plain assistant message of the
  manager, never a card, even inside a turn mailbox messages alone started, and the call marks the manager's row
  (`sessions.mark`, `Message from <label>`), which does nothing while the row is selected. The tool refuses a
  non-manager; a subagent's call does nothing, since chat's `mainAgentOnly` guard answers it with a success that
  changes nothing. Chat learns which tools draw as messages through a page seam (`addMessageTool`), so it
  still knows no manager.
- **Stop hooks**: the manager has three Stop hooks, each its own hook and script: the completion check (The
  completion check), the route gate (Capture and the route gate) and the hold reminder (The stop hold).
- **The agent guard**: a PreToolUse hook on `Agent`, `Monitor`, `Bash`, the file-edit tools and the lookup tools
  (`agent-plugin/scripts/agent-guard/hook.py`, Claude Code only) asks the `managers` handler `managers.agentGuard`.
  It denies a real manager's Agent, Monitor and background Bash call, a command left running with `&` included, with the
  handler's `refuse` text, which sends the job to a worker, so nothing of a manager's runs between messages. An `&` whose
  shell then runs a bare `wait` passes, since the call ends with its commands. The manager role's settings are the main
  block: they turn those tools off at the process start and stop a command at two minutes, with no app needed. The guard
  covers a session made a manager while it runs, where no time limit on a foreground command applies and web search
  still runs, counted as a lookup. It alone catches an `&`, in every manager. A worker, a demo manager and an unlinked
  session run the call as asked, and a call passes unchanged when the app does not answer. A session whose
  environment holds `WIGLEY_SESSION_WORKER`, set by the worker role at its process start, asks nothing unless its row is
  in `manager-rows.json`, the list of real managers' row ids the app writes to its endpoint folder
  (`manager-rows-file.ts`), so a row tagged manager mid-run is guarded without a restart.
  The same hook, on `Bash` and on `Edit`, `Write`, `MultiEdit` and `NotebookEdit`, asks for a real manager's main
  agent too, and denies the call with the handler's `refuse` text. On `Read`, `Grep`, `Glob`, `WebSearch` and `WebFetch`
  the hook asks in `lookup` mode, and a Bash run of a lookup program asks in `bash` mode, so its refusal check still
  runs; the handler counts a real manager's lookups per
  turn (reset at `chat.turnStarted`) and, on the first past the managers `lookupNudgeAfter` setting (default 6, 0
  off), answers `nudge` once per turn: the hook adds it as `additionalContext` and the call runs. A Bash line
  counts once and a refused line not at all; a Bash lookup and a Read-family lookup both count from the start. Refused in every folder: a git run that writes
  history or moves a branch (commit, push, merge, rebase, pull, cherry-pick, reset, revert, am, checkout, switch),
  `wigley-push` and transport, read by the shared command matcher; the one exception is a `git commit` whose `--`
  pathspecs all lie in the manager's domain folders, so the manager can commit its worker rules and any worker brief.
  The exemption is withheld when a word before `--` is neither a flag nor a flag's value, when a flag stages more or
  rewrites the last commit (`-i`, `-p`, `--amend`, `--pathspec-from-file`, a short one inside a cluster included), when
  the run points git at another repo, and for a folder or pathspec only the shell spells out (`~user`, `$`); a leading
  `~/` reads as the home folder, and redirections and heredocs are no pathspecs. Refused too: a write inside a git
  working tree (a folder above holding `.git`, a folder or a worktree's file) outside the manager's domain folders, both
  sides resolved through symlinks; a scratch file in no work tree passes. The domain folders are the folders of the
  ledger paths `intake ledgers` lists, kept in the initiatives snapshot's `folders`; `AgentGuardDeps` hands the handler
  `isManager`, `domainFoldersOf`, `files`, `paths` and `homeDir`. Until the first ledger scan has run, listed or failed,
  every commit and edit passes, since no domain folder is known yet; after it, a manager whose domains no good list
  names has no domain folder. A failing file lookup or a malformed request passes the call (fail open), and a worker, a
  demo manager and an unlinked session are never refused. Known limits: a program word split by quotes (`g''it push`), a
  wrapper (`env`, `command`, `sh -c`), a repo change made through a Bash file write (`sed -i`, a redirect, `cp`) and a
  git subcommand outside the list (`branch -f`, `tag`, `stash`) are not caught; the manager rules still say every repo
  change goes to a worker. Nor is a command detached inside a quoted script or a substitution (`bash -c 'a &'`,
  `$(a &)`) or by its own program (`screen -dm`).
- **Chat knows no manager**: chat draws the envelope and hides by the chat-only reader; the mailbox keeps the log and
  the receipts; managers sends events and keeps no copy of any message.

## Sessions and workflow with no Allow

A real manager's main agent runs every risky command of the `sessions` and `workflow` plugins with no Allow, on any
session or none (`managerExemption`, added through `agent-commands`' `addRiskyExemption`): closing sessions and panes,
and every workflow action, clear and make included. The user ruled that managing sessions and workflows needs no
gate for a manager. The exemption reads the real state, so a demo manager never skips the Allow, and the
`run_command` reply names the reason. A risky command of any other plugin still asks the user.

## Closing a worker

A manager's main agent closes a worker with `sessions.closeSession` and the worker's row as `session`, with no Allow.
A targeted close has main cancel what its close guards hold, so the worker's open forms end cancelled and the close
goes through. The close is the user's own close: it ends the link and queues the worker's retro. The pinned manager rules' § Closing a worker (`agent-plugin/rules/manager.md`) holds the manager's steps.

## Worker rules and messages

- **The worker note** names the worker's manager by title and row id, with its cards line under it, then carries the
  app's worker rules, `agent-plugin/rules/worker-of-manager.md`, for forms, messages and subagents. A worker carries it
  at every process start (chat's row instructions), so it holds through `/clear` and compaction. Main reads the file at
  start and again at each tag; an unreadable file is logged, and the note carries its own short form of those rules,
  headed `# Working for a manager`, instead. The worker rules of every node on the manager's domains' chains follow it, root first, each headed `Rules from
  <node>:`, and followed by that node's `Brief from <node>:` block when its folder holds a `worker-brief.md`
  (`createWorkerBriefs` in `worker-rules.ts`: read like the rules, the last good read kept when a read fails). A node's
  rules are the text of its `worker-rules.md`, set with `decision worker-rules <node> --set <file>` and read with
  `--show` (`worker-rules.ts`, the third adapter of the domain block source). The app keeps no copy: the rules live in
  the domain's folder, so a successor and every manager of a domain read the same file.
- **The card blocks** (`cards-block.ts`): a worker's note carries a block for each of its cards, after the pinned
  rules: the first line `Your card <id>:`, then its `Title:`, its `Request:` (cut at 1,500 code points, with the
  `intake show` command for the rest), its `Goal:`, each `Done when` line not dropped with whether it is met, and its
  `Plan:`. A part the card does not have gives no line.
- **The note's order**, each a row-instruction block of its own, since chat matches a changed block to the one it
  replaces by its first line:
  - the head line naming the manager, with the cards line;
  - the pinned worker rules;
  - each card's block;
  - each node's `Rules from <node>:` block, then its `Brief from <node>:` block, root first;
  - each node's decisions block.
- **The decisions blocks**: one `Pinned and open decisions (<node>)` block per node on the chains of the worker's card
  domains (`nodesOfDomains`), root first, each node once (`worker-decisions.ts`). A block holds the node's process
  records (the standing-instruction reads) then its other records (the decisions-beyond-standing reads), each line
  under its qualified id; an ancestor's reads take `--passed-down`, so its block holds only what it passes down and
  each record shows once across the blocks. Its `Not shown:` line (Handoff, Pinned and open decisions) adds the two
  reads' counts and names `decision show <node>`, with `--passed-down` for an ancestor. A node with no record in force
  gives no block. Main reads the decisions of the nodes on the chains of every real manager's owned domains and of its
  workers' card domains ahead of a start, and again as the standing instructions are (Handoff); a launch the launch
  check lets through starts the read of each node on its cards' chains, so its first start rarely meets that read in
  flight. A failed read keeps the last good one. A node whose read has ended with no good one held, or that was last
  read with no `decision` program, gives the block's heading and, under it, the line
  `Not read: run decision show <node> --own [--passed-down] --brief`; one whose first read is still in flight gives
  no line. A node `decision` knows nothing of gives no block.
- **Unread blocks**: what the app could not read is never told as gone. A manager's and a worker's reader hand chat an
  unread entry (chat's `UnreadPins`: how the block's first line opens, and the text to stand in for it, or none) for
  each block with no good read held: a node's standing block, decisions block, worker rules and brief, a card the good
  list does not hold, and the app's own rule files. Chat keeps the blocks the conversation already holds under that
  opening (`docs/features/agent-chat/design.md` § Changed pins). A pinned rule file that fails a later read keeps its
  last good text, and a worker whose rule file was never read gets the note's short form.
  - Before the first good initiatives list the nodes are unknown, so there is one entry per kind of block, by the
    opening its blocks share. Once a list has failed, or named no domain ledger, the decisions entry carries a text:
    `Pinned and open decisions (your nodes)`, then `Not read: no domain ledger could be listed. Run decision show
    <node> --own --brief for a node you know.`
  - With no good list, or with a linked card the good list does not hold, such as one whose ledger could not be read, a
    worker's head line is an unread entry too, by its opening up to the manager's row id. Its text is the head with the
    cards line as far as it is known, so a card's title is not lost and a new manager is still told.
  - Until `managers.json` has loaded, the app cannot tell which row is a worker, so a changed-pins read of a row that is
    not known as one waits, for the whole run when the file could not be read. A missing file is a good load.
- **Past research**: the note lists no reports. The pinned worker rules name `research search` and `research cards
  --domain <domain>`, so the worker searches what is on file before a question goes out (managers/D18): a list of the
  reports cost about 5,000 tokens on every worker start, and the command prints the same on demand. The manager's start
  message adds the specific findings it judged relevant (`agent-plugin/rules/manager-reference/starting-workers.md` §
  The start message).
- **A domain block source**: the worker rules, the standing instructions and the decisions beyond them (Handoff) are
  adapters over one seam. Each names its program and args, its run name, a predicate over the run's result that says the
  program knows no such domain (`knowsNoDomain`), how its block is built from the output and the line logged when the
  block changes. For `decision` that is exit 2 with a `decision: unknown domain` stderr line, and holds no block; a tree
  error exits 2 too and keeps the last good block. The standing instructions and the decisions beyond them have two
  adapters each, one for a node the manager owns (`--own`) and one for an ancestor (`--own --passed-down`). `start.ts`
  decides where each block is pinned: the standing instructions and then the decisions beyond them after the manager
  rules at a manager-role row's process start, and the worker rules and the decisions in a worker's note at each worker
  process start. The seam runs the program per domain and keeps the last good read, so the row-instructions reader stays
  synchronous. It holds its reads through `createHeldReads` (`held-reads.ts`), which the worker briefs share: one read
  per key at a time and one more after it when asked during it, a failed first read tried again by the next `ensure`,
  and nothing held after `dispose`.
- **A change reaches a running row once**: changed pinned text goes by no mail. `pin-marks.ts` tells chat that a row's
  pins moved (`pinsMoved`), and chat's changed-pins note leads the row's next turn with the lines that differ
  (`docs/features/agent-chat/design.md` § Changed pins). It starts no turn, since a new turn would end in a stop event
  that wakes the manager. It covers each real manager and each worker whose process runs, and each row it marked before
  that is no longer either, an unlinked worker or an untagged manager. A row is marked when its loud blocks differ from
  those last seen on it; a row seen first is marked once, and chat sends nothing when nothing differs, so an app restart
  sends true differences only.
  - Loud for a manager: each node's standing block and decisions block.
  - Loud for a worker: its manager's row id, its cards line, the worker rules and briefs of its manager's nodes and its
    decisions blocks.
  - Loud for both: whether a good initiatives list is held, whether the row's rule file has been read, and which of
    those blocks are unread, so a good read that brings nothing marks a row that may still hold the old block. While a
    worker's card is unread, its cards count by id alone, so another card's new title marks nothing until all are read.
  - Quiet, marking no row by itself: the card blocks, the manager's title, the domain pending note, the app's pinned
    rules and each `Not shown:` line. A quiet change goes with the next note.
  - A row is skipped until a first initiatives list has been read, failed or not, and until the pinned rules' read has
    ended. A manager is skipped until its decision reads have ended, and a worker until its decision reads and its
    manager's rules and briefs have, failed or not. So a failed first list marks each row, and the first good one marks
    it again.
  - A read that ends with a changed value, a first read that ends with none, and each list read, failed or not, ask for
    the check.
  - The check runs once a burst of ledger writes and re-reads settles (`coalesced.ts`), and at once after a commit that
    changed a link or a role. A row's last seen blocks are dropped at its process end, since its next start carries its
    pins.
- **Messages along a reporting line**: a worker writes to its manager and to the other workers of its manager, and a
  manager to its workers and to other managers, with `send_message`. Each message between two workers of one manager
  is copied to the manager: a copy of a `question`, `blocker` or `decision`, or of a message the sender marks
  `important`, interrupts the manager; every other copy leads its next turn. Who may write to whom, the copies and
  each kind's delivery are the mailbox's (`docs/features/mailbox/design.md` § Reporting lines, § Delivery), read from
  `managers.state`. A worker never writes to the user: it asks the user only through `ask_round`, and the user talks
  to the manager.

## Handoff

A manager is replaced when its profile cannot run, and reset when it needs a fresh process for new plugins, skills
and pinned rules. Both are one handoff: a new manager session (the successor) takes the old one's domain, workers
and app state, and the old row closes. A reset is a handoff to the same profile. The memory a successor needs lives
in stores the manager writes as it goes (standing instructions as `process` decisions, duties and relays as intake
items, each worker's resume note on its intake item, worker rules and a domain's worker brief in each domain's folder),
and the `handoff` tool gathers them with the old manager's user messages and open forms, one set of sections per domain
the manager owns. The agent's steps are the `auri:manager-handoff` skill.

The user starts a handoff in plain words, with no key or button, by one of three routes:

- **To the old manager** ("handoff your work to a new manager that you start"): the manager rules lead it to the
  skill's § Handing over, which flushes its stores and starts the successor with `start_session` (role `manager`,
  the profile the user named or its own) and the takeover prompt the skill holds: `Take over as manager
  from "<title>" (row <rowId>, session <hostSessionId>, profile <profile>). Run the auri:manager-handoff skill,
  § Taking over.` The role is applied before the launch link is judged, so the successor is no one's worker.
- **To a session the user started** ("handoff that other manager's work to yourself, you are the new manager of
  that domain"): the skill's description matches it, and § Taking over finds the old manager from the domain or
  title (`decision domains`, then `sessions.rows` and `chat.session` for its row id, host session id and profile),
  tags the session a manager with `managers.toggleManager` when it is not one, and goes on as the takeover prompt's
  successor does. The brief reads only stores and transcripts, and `managers.takeOver` closes an open old row from
  the app or takes a closed one from its ended record, so this route works when the old manager cannot run. The
  skill finds a closed old row by its ended record's `title`.
- **To the old manager, for one domain** ("move the `<domain>` domain to a new manager"): a manager may own several
  domains, and one of them can pass to a manager of its own, as a recommendation the manager makes when work keeps
  moving into that domain (the manager rules, `manager-reference/routing.md` § Another manager's domain) or on the
  user's ask. The old manager flushes that domain's stores and starts a successor with `Take over the domain
  "<domain>" as manager from "<title>" (row <rowId>, session <hostSessionId>, profile <profile>). Run the
  auri:manager-handoff skill, § Handing over one domain.` The successor runs the takeover steps for that domain alone,
  rebinds the domain to its own title and links only that domain's workers with `managers.attach`. It never runs
  `managers.takeOver`, which moves every worker and closes the old row, so the old manager keeps its row, its other
  domains and their workers.

The app does three things:

- **The ended record**: when a manager row closes, `managers.state` keeps it under `ended`, keyed by the row id, as `{
  title, hostSessionId, profile, answersForms, workers, endedAt }` (`workers` the row ids it held at the close), for 30
  days. A close by `managers.takeOver` records none, since its workers have already moved. With no record (an older
  close, or another machine) the skill falls back to the old manager's transcript and the user's answers.

- **`managers.takeOver`** (main, arg `{ from, title }`): run through `run_command` by a manager's agent, naming another
  manager row as `from`. In one step on the change queue it moves every worker link of `from` to the caller and copies
  `from`'s `answersForms` onto the caller, publishing the moved links so the presenter route sends held forms to the
  caller; then closes `from` as the user's close (chat's `close` with reason `user`, so its retro queues); then sets the
  caller's user title to `title`, or to `from`'s title when `title` is empty. Publishing the moved links marks each
  moved worker's pins (Worker rules and messages), and each is marked again after the title step, also when the close or
  the title fails. The order is the point: the links leave `from` before the close, so
  the close releases no worker, and the title changes only once `from` is gone, so no two live rows share it as a mail
  address or in the Initiatives match. The close is marked as a takeover's first, so it records no ended manager. A run
  with no calling session, a demo row, a caller that is no real manager, a `from` that is neither a real manager nor an
  `ended` key (`"<title>" is not a manager`), and `from` equal to the caller are refused with the reason. The successor
  keeps `from`'s title by default, so the domain's ledger and initiatives follow it; a new title needs the domain's
  charter rebound first (`decision rebind`). The title is normalized (whitespace collapsed and trimmed) as sessions'
  `setTitle` stores it, with no length limit, and an empty one is refused. With `from` an `ended` key instead, there is
  nothing to close: it links to the caller each former worker that is still open, not a manager and linked to no
  manager, copies the record's `answersForms`, sets the caller's title to `title`, else the record's `title`, and drops
  the `ended` entry; the successor handles the skipped ones itself. Every refusal comes before any change and rejects
  with `managers.takeOver: <reason>`, so the `ended` entry stays; a close or title that fails after the links moved
  rejects, rolling nothing back but the takeover mark, which a failed close clears, so a
  later close of `from` records it. A command returns no result, so `run_command` replies `Ran managers.takeOver.` and
  main logs the outcome line: the workers moved or re-linked, each skipped former worker with its reason (closed, a
  manager, linked to another manager), and the final title.
- **The pinned standing instructions** (the standing-instruction adapters of the domain block source, Worker rules and
  manager posts): a manager row whose title matches domain ledgers (the Initiatives rule) carries, after the manager
  rules, one `Standing instructions (<node>)` block for each node on the chains of its domains, root first, each node
  once. A node the row owns is read with `decision show <node> --own --kind process --brief --qualified`, so the block
  holds the node's own records; an ancestor is read with `--own --passed-down`, so it holds only what the ancestor
  passes down.
  A `process` record passes down by default, and `--no-inherit` keeps it to its node. Main reads them with the
  `decision` tool on PATH and keeps the last good read, so the row-instructions reader stays synchronous; a node with
  no `process` record in force has no block. A read is one or two processes per block, so main reads a node again only
  when what it prints may have changed: a file in the node's own folder other than `intake.jsonl` changed, a file
  beside the domain folders did (every node), changes were missed (every node), or, looked at when any ledger changes,
  a record's own end passed or the last read failed. A card write reads no node again.
- **Pinned and open decisions** (`decisions-beyond-standing.ts`, `decision-blocks.ts`): after the standing blocks, a
  manager row's start holds one `Pinned and open decisions (<node>)` block per node on its chains, root first, from the
  standing reads with `--not-kind process` in place of `--kind process`. For a domain its tool lists as pins-only,
  `--brief` prints only the pinned and open records, so each of the four decision reads runs once more with
  `--unpinned` added, and the records in force but not shown are that run's lines less the lines shown. A block with
  any ends ``Not shown: <n> more in force. Find one with `decision search <node> "<words>"`, or list them all with
  `decision show <node>[ --passed-down] --not-kind process`.`` (`--kind process` on a standing block); a block with
  nothing shown is its heading and that line, and a node with no record in force has no block.
  Either run failing keeps the last good read. A node whose read ended with no good one held gives the block's heading
  and, under it, `Not read: run decision show <node> --own [--passed-down] --brief`: in its decisions block, or in its
  standing block when only that read failed, so a node says it once. A running manager's changes reach it in chat's
  changed-pins note (Worker rules and messages). A session launched with the manager role is tagged only after its first
  start, so that start takes the domains its launch title names, but for one another manager holds or is moving in a
  rename, and starts the reads of its nodes; a block not read yet follows in that note. A successor's first start
  carries its first-message title, not the domain's, so it reads the standing instructions from the `handoff` brief
  first and gets the pinned blocks in that note once it holds the domain.
- **Decisions in the hand-off**: a presenter route may carry hand-off sections
  (`PresenterRoute.sections`), which forms runs before it sends a `before-user` `form-handoff`, writing each
  section's lines between the Research and Images blocks. Over the 4,000-code-point cap, the hand-off cuts the image
  lines of items that are not looks first (closing on a `more items with images` line naming the saved round), then
  section lines (each section closing on a `- <n> more lines not shown` count), with the items inline; if it is still
  over, it names the saved round in place of the items and cuts again in the same order. A hand-off still over the
  cap after both cuts goes whole and is logged. Managers adds one to its route (`decision-section.ts`): per
  item, each decision id its research findings cite (read with `decision show <domain> --json`, run only when an item cites
  one, and resolved only within the manager's own domains' output, passed-down records included; a cited id of another
  domain is left out), then the 3 best-scored hits of `decision search <domain> [--own] --limit 3 --json -- <the first 40 words of the item's text>`
  across the manager's domains (`--own` for a domain whose parent is also one of them, so a passed-down record is found
  once, from its owner), each record once, each line `- <label>: <domain>/<id> [<key>] <decision cut to 100
  code points>`, the label being the item's hand-off label (`question <n> "<title>"`). Each `decision` run has 4 s and
  each section 5 s; past that, or on an error, it gives no lines, and the hand-off goes on.

Every worker of the old manager is handed off too, in progress or not. The successor captures each one with
`handoff worker --from <host session id> [--tree <path>]...` (its original brief, messages and form answers, open
forms, each tree's branch, ahead and behind counts, uncommitted files and unpushed commits, plan folders with their
box counts, and last reply) and picks: **revive** keeps the worker's session, which `managers.takeOver` re-links and
a `send_message` (a `handoff`) resumes, when its profile still runs and the handoff is a same-profile restart; **new** starts a
worker on the successor's profile from the capture, naming the tree, branch, plan folder and step to resume, then
closes the old row with `sessions.closeSession`, which needs no tokens on the old profile and cancels its open forms
for the new worker to re-ask. The app needs nothing new for either: re-linking is the takeover's, and the close is
the existing worker close. Each pick is settled silently.

Mail already addressed to the old row is not forwarded, and no session other than a manager has an in-place
restart (Out of scope).

## Commands and keys

Page commands with `targets: true`, acting on the target, else the caller (an agent's `run_command` acts on its own
row), else the row in focus (the side bar's cursor row while the side bar holds the keys, else the focused pane's
session):

- `managers.toggleManager` — `<Leader>bm`: tag or untag a manager, by setting the row's chat role (Roles and links).
  It refuses a demo row, a row `sessions.rows` does not hold, a connected row, which has no chat role (`<title> is a
  connected session and has no role`), and an untag when chat's default role is the managers role.
- `managers.attach` — `<Leader>ba`: pick a manager for the row from the list picker, or No manager. The command
  takes a string: `''` opens the picker, `'none'` detaches the row, any other value is the manager's row id (an
  agent's usual call).
- `managers.toggleAnswers` — `<Leader>bf`: flip the manager's answers switch.
- `managers.moveOn` — no key: let a held manager move on (The stop hold); the card has no button for it.
- `managers.forwardFormApproval` and `managers.forwardChatApproval` — no key, main process, run by a manager's agent:
  forward an approval to one of its workers (Forwarding an approval).
- `managers.takeOver` — no key, main process, run by the successor's agent: take over another manager's workers,
  switch and title, closing its row, or restoring them from a closed manager's ended record (Handoff).

`managers.toggleHubFold` (a fold's click) takes no key and acts on its run's target, else the focused pane's session
(The manager's side pane).

`za` in the Sessions list (`sessions.listFold`) folds or opens the cursor row.

## The board

A worker's `BoardRow` carries its manager, read from `managers.everyRow`, so a manager reading `read_board` sees which
rows are its workers (`docs/features/board/design.md` § The board).

## Decisions

- **Built in, over generic seams**: a user-folder plugin cannot nest or fold rows or record the starter. The
  `managers` plugin holds the manager knowledge; sessions gains nesting, folding, row tags and the presenter route,
  and forms gains the review hold and the review tools, none naming a manager.
- **Answers go straight to the worker's call**: the manager never relays answers by message, so an `approves` pick
  stays the user's own answer in the worker's turn.
- **Approvals are forwarded, never relayed** (intake I61): an approval the user gives in the manager's own form or chat
  for a worker's call reaches the worker through `managers.forwardFormApproval` or `managers.forwardChatApproval`,
  which check the source and post it as the user's own message. A relay by `send_message` arrives under a mailbox
  envelope as an agent's message, which never approves a gate and which the worker's classifier rightly ignores, and
  letting a manager write a `byUser` line itself would let any agent fake an approval.
- **The user's answers stop at the manager**: a manager that reviews a form also reviews the answers before they reach
  the worker, but cannot change them; it releases them or returns the form to the user with a callout per item, and the
  returned form shows only the items the manager questions, each with its callout (managers/D24). The answered items are
  held back and go to the worker with the rest once the returned ones are answered.
- **A failed look goes back before the user sees it**: a render that misses its reference costs the user a round, so
  the manager's critic judges it first and `send_back_round` returns it to the worker, unseen, at most twice. The
  guard on `pass_round` checks a recorded verdict, not that the manager read each image, since the critic is the
  reader.
- **Settle by item, never fill** (managers/D18, managers/D13): research, the user's decisions and intent settle a
  question with one clear answer, of any kind, so only forked decisions reach the user. A settle is silent to the user,
  never a filled answer, and a form whose every item settles is answered whole.
  Research a worker skipped goes back to the worker with a form send-back rather than being done at the manager.
- **Rounds only are reviewed**: the primer and the audio picker move to the manager's popup through the same route,
  with no review hold, since their answers are the user's picks, not recommendations.
- **One enforced board, in the ledger** (managers/D38): asks were lost while a manager kept several stores in step
  from written rules, so the app keeps the board: it captures each ask, moves each card on worker events and derives
  what waits on the user. The intake ledger stays the one store, and the app writes it only through the tool, so the
  tool works out each state in one place and the app parses no event lines.
- **Local-first writes** (R46.12): ledger writes held manager turns about 41 minutes in 3 days, a commit and push
  each. The tool commits locally and pushes in the background, so neither a manager nor the app waits on the push.
- **Bounded nudges** (R44.4): the route gate, the worker's stop gate and the stale-list gate nudge at most twice and
  then let the stop through and show the miss, as Hermes Kanban does, so no gate traps an agent in a paid loop.
- **Hidden capture** (form 1796610114-ee59ac17 Q2): every user message becomes a card, but only one the manager
  routes shows, and capture adds no chat line, since a visible card per message was the noise the user objected to.
- **A base flow, not a claim**: the manager row's tag comes from the managers plugin through the workflow's
  `setBase`, so the workflow skills a manager loads keep running as nested runs and no `auri.json` names a manager.
- **A high-level card, detail in the session**: the side bar answers "which manager needs me"; what a manager is
  doing, its asks and what reached it, show in its own session's hub; the card says only whether the manager needs
  the user.
  The card goes brief through a sessions seam each part opts into, so chat and sessions know no manager.
- **The switch is visible state**: it outlives the manager's compaction and shows on its row.
- **No Allow for managing sessions and workflows**: a manager's main agent runs every risky `sessions.*` and
  `workflow.*` command through one exemption; a risky command of any other plugin asks.
- **Hidden, not withheld**: the manager's agent still gets every worker message in full, and only the drawing leaves
  it out, since the manager acts on them. Chat holds no idea of a manager: a reader tells it which rows are chat-only (no mailbox rows, the composer's box alone).
- **A worker's stop is an event, not a message**: the manager gets a typed stop event for each stopped worker, so a
  worker's `progress` is only recorded and its `note` waits for the manager's next turn; an `interrupt` kind, such as
  a `question`, `answer`, `blocker`, `handoff` or `result`, reaches it at once and starts it while it rests.
- **Only silence wakes a manager** (R46.4): 89 of 98 worker-stop wakes in 3 days needed nothing, at $0.20–0.30 each.
  A stop after a terminal action moves the card and rides the manager's next turn; only a worker that ends with none
  after its two nudges, or dies mid-turn, wakes it.
- **Relay to the owner** (managers/D43): one owner per store, so work for another domain becomes a card in
  that domain's ledger, owned by its manager, carrying the user's words, and it starts only on the user's
  now-or-backlog pick.
- **The reset list is the app's** (managers/D44, D41): the app already knows the reset time, and a model cannot wait
  for it without polling, so the app sends the list at the reset and the manager reviews it with the user.
- **Worker rules live in the domain folder, not the app store** (instruction-scopes plan): a manager's rules for its
  workers are the `worker-rules.md` of each domain on its chains, kept by `decision worker-rules`, so they follow the
  domain through `decision rebind` to a successor or a new manager, a domain's rules are read by every manager of it,
  and the manager's rules tool and the `managers.json` field are gone. The level follows the subject: rules for every
  manager's workers at `managers`, a domain's own at that domain.
- **The manager tells the user of completion** (managers/D19; form 1797453672-282ad1d7): work the user asked for that
  finishes reaches the user through the manager's own `tell_user`, once per finished request, and the app posts no
  line of its own for it. The completion check sends a manager back once when its turn took in a done or blocked
  result and told the user nothing, so the word no longer rests on the manager's memory alone. The app still closes the
  cards of a done, pushed result that owes the user nothing beyond installs.
- **Every app message goes through the mailbox, the user's word does not**: stop events, role notes, hand-offs,
  the reminder and the reset list share one log and one delivery (managers/D16); approval forwards, the form-submit
  wake and the answer copy carry the user's word, so they stay on chat's user path. Capture records the user's words
  on a card through the intake tool, never as mail.

## Out of scope

- Dragging a row under a manager: the attach action covers it.
- Forwarding mail already addressed to a manager row that a handoff closed, and an in-place restart for any other
  session; a worker restarts through Clear and make or `/clear`.
- A manager of managers.
