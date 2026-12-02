# Managers

**Contents**

- **Status** — what is built.
- **Roles and links** — a manager, its workers, how a link starts and ends, and where links are kept.
- **The side bar** — the Managers section, folding, row tags and the slim worker row and its line.
- **Forms through a manager** — the presenter route, the review hold, `pass_round`, the answers switch and
  `answer_round`.
- **Commands and keys** — the row actions and how an agent reaches them.
- **The chatroom board** — the worker's manager on its board row.
- **Decisions** — choices a future change would otherwise reopen.
- **Out of scope**

A **manager** is a long-lived session the user gives a domain or goal; it starts **worker** sessions for the work,
in any project, and stands between them and the user. The user follows the work in one place: the workers sit under
their manager in the side bar, and a worker's form reaches the user in the manager's session after the manager has
reviewed it. The user settled the design on 2026-12-01; the approved look is [mock.md](mock.md).

## Status

Planned in `docs/features/managers/plan-managers/`, not built yet. The `managers` plugin, the sessions and forms
seams below and the `auri:managing-workers` skill land with that plan.

## Roles and links

- **Manager** is a role on one row. The user tags a row from the side bar, or the session tags itself by running the
  tag command through `run_command`. Untagging ends every link to it.
- **Worker** is a row linked to one manager. A session a manager starts with `start_session` is linked at launch:
  chat's `LaunchRequest.startedBy` carries the caller's row id to the `sessionOpened` event, and the `managers` plugin
  links the new row when the starter is a manager. A row action attaches any other row to a manager, or detaches it.
  A manager cannot be a worker, and a worker has one manager.
- **The link ends** at the user's close of either row (chat's `sessionClosed`), and at the manager's untag. A worker
  whose link ends goes back to its project group, and its forms show in its own session again. Closing a manager
  toasts how many workers it released.
- **Where they are kept**: the `managers` plugin's data (`managers.json`), keyed by row id, and the main slot
  `managers.state`. Chat rows keep their id through `/clear` and a relaunch, so links do too. A connected row (a
  terminal session) gets a new id each app run, so its links end at the relaunch; a link whose row is gone once
  chat's restore settles is dropped.

## The side bar

- **Managers section** at the top, above Favorites and Recent, labelled like them. Each manager row folds. Its
  workers sit under it, indented behind a vertical rule, whatever project they run in; a worker leaves its project
  group. A manager with no workers still sits in the section.
- **Generic seams in sessions**: `SidebarSection` takes `placement: 'top'` and `parentOf(row)`, so a section draws
  rows nested under a parent row in the same section. Sessions owns fold state (its `uiState`, so it lasts a
  relaunch), the fold key `za` on the list cursor and a click on the chevron. A folded parent's children leave the
  drawn order, so the step keys and the list cursor skip them; folding with the cursor on a child moves the cursor
  to the parent.
- **Row tags**: `setRowTag(sessionId, sourceId, tag | null)` puts a plugin's standing tag on a row's title line,
  beside the activity label. The manager row carries an outlined accent `Manager` tag, and `Answers forms` while the
  switch is on.
- **Foot line**: the manager's row part reads `3 workers · 1 needs you`: the worker count, then the workers' states
  with needs you first. A worker's row draws slim, as its section's nested line (`SidebarSection.nestedLine`): no
  card, a status dot, its title in regular weight and a Needs you Tag when one applies, over one faint line holding
  its running time or `idle`, context tokens, project, model and effort (`3m 05s · 126k · ai · Opus · High`; spend is
  left to a custom layout); its time ticks each second while it works.
- A worker whose form waits on its manager's review shows `at manager`, an activity of tone `idle`, which the
  default layout draws as quiet text (it draws no label for a `running` activity); once the form shows to the user
  it shows `needs you`, as does the manager row that holds it.

## Forms through a manager

- **The presenter route** (sessions main, `addPresenterRoute`): for an owning session, the session whose popups
  present its forms, whether that session's agent reviews them first (`reviews`) and whether it may answer them
  (`answers`). The `managers` plugin registers one route: a worker's forms go to its manager. With no route a form
  shows in its own session, as before.
- **The agent-forms service** keeps every rule keyed on the owning session: one open form per owner, the deadline,
  re-attach, hand-back, the wake and the `Approved in form:` line into the worker's own turn. Only the popup moves:
  a presented form carries both `sessionId` (the popup's session) and `ownerSessionId`. A session's popup holds
  several forms one at a time, oldest first, and moves to the next when one ends.
- **The review hold**: a round from a worker whose route `reviews`, while the manager's process runs, does not show.
  Forms sends the manager a chat message — into its running turn, else queued — naming the worker, the round id,
  each item with its recommendation, and the switch's state. A manager that is not running gets the form shown at
  once, with no message. A route change (a link ending, the manager's process ending) shows each held form where the
  new route says. When the manager's turn ends and a round it reviews is still held (it called no `pass_round`), the
  round shows to the user in the manager's popup at once, as when the manager is not running, so a held round never
  waits with no way out.
- **Closing the manager**: the close guard keys on the owning session, so the user may close a manager while a
  worker's form shows or sends in its popup. The link ends with the close, and the form moves to the worker's own
  popup with the edits the user typed in it.
- **`pass_round`** (manager's tool): the round id, and per item a changed recommendation or rationale. The form
  shows in the manager's popup headed `Form from <worker>`, with the manager's recommendations. The worker's own
  round is unchanged, so its re-send still re-attaches. The user's answers return to the worker's waiting call, and
  the manager gets a one-line copy.
- **The answers switch** (`Answers forms`, per manager): while on, `answer_round` takes the manager's answers for
  the items it is sure of and passes the rest. A question with an `approves` choice is always passed, so an approval
  is always the user's own. The manager's answers pre-fill the form the user sees; when nothing is left to pass, the
  worker's call returns the manager's answers at once, marked as the reviewer's (the saved field `answered_by`).

## Model and effort

A manager runs on its own model and effort: the settings `managers.model` (default `fable`, the value of the Fable choice in a Claude session's model picker) and
`managers.effort` (default `medium`). Tagging a session, running or not, sets its model and effort controls to them
through chat's per-session controls, as the user's own pick would, so a running session takes them on its next turn.
A session with no controls yet (never started, resumed from the session host, or still attaching) takes them when
its process first reports its controls; that waiting pick is not saved, so a relaunch before then drops it. When a
process's model choices hold no `fable`, the tag leaves the model as it is and logs why; the user then sets
`managers.model` to one of its values. The user then changes them per manager with the normal pickers; the row keeps
them. Untagging leaves them as they are. Workers start on the ordinary default.

## Worker stop reports

Each time a worker's turn ends or its process exits (chat main's `turnFinished`), the `managers` plugin sends its
manager a report — into the manager's running turn, else queued — naming the worker, its project, how it stopped and
the closing lines of its last reply. No report goes when the worker owns an open form (the form already reaches the
manager) or when the manager is not running (the worker keeps its own `Turn finished` mark). The manager nudges the
worker with `run_command` `chat.sendTo` (arg `{ sessionId, text }`), which sends through chat's `send` and so starts
a worker whose process ended; the chatroom wakes only a running session, so it does not serve here. Or the manager
forwards the blocker to the user in a form of its own, so its row shows `needs you`.

## Commands and keys

Page commands with `targets: true`, acting on the target, else the caller (an agent's `run_command` acts on its own
row), else the row in focus (the side bar's cursor row while the side bar holds the keys, else the focused pane's
session):

- `managers.toggleManager` — `<Leader>bm`: tag or untag a manager.
- `managers.attach` — `<Leader>ba`: pick a manager for the row from the list picker, or No manager; an agent passes
  the manager's row id as the argument.
- `managers.toggleAnswers` — `<Leader>bf`: flip the manager's answers switch.

`za` in the Sessions list (`sessions.listFold`) folds or opens the cursor row.

## The chatroom board

A worker's `BoardRow` carries `manager`, its manager's name, so a manager reading `chatroom_board` sees which rows are
its workers.

## Decisions

- **Built in, over generic seams**: a user-folder plugin cannot nest or fold rows or record the starter. The
  `managers` plugin holds the manager knowledge; sessions gains nesting, folding, row tags and the presenter route,
  and forms gains the review hold and two tools, none naming a manager.
- **Answers go straight to the worker's call**: the manager never relays answers by message, so an `approves` pick
  stays the user's own answer in the worker's turn.
- **Rounds only are reviewed**: the primer and the audio picker move to the manager's popup through the same route,
  with no review hold, since their answers are the user's picks, not recommendations.
- **The switch is visible state**: it outlives the manager's compaction and shows on its row.

## Out of scope

- Dragging a row under a manager: the attach action covers it.
- A manager of managers.
