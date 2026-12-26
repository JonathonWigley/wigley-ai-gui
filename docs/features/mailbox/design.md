# Mailbox

**Contents**

- **What it is** — one addressed send for every message an agent or the app sends a session.
- **Why** — the research the design rests on, and the pains of what it replaces.
- **The model** — senders, addresses, kinds, the envelope, ids, replies and retries.
- **Reporting lines** — who may write to whom, and the manager's copies of its workers' exchanges.
- **Delivery** — the policy per kind, each state a recipient can be in, the transport seam, batching, receipts and
  restarts, with a row whose turns are refused, one the user interrupted, and a message sent again.
- **App senders** — what managers, workflow, forms and builds send through the mailbox, and what stays on the user's path.
- **Stage review events** — `stage-held`, `stage-sent-back` and `stage-released`, the plan-ready hold's events.
- **The stop hold** — the user's stop of a manager, and `move_on`.
- **The agent's tools** — `send_message` and `read_messages`.
- **What the user sees** — the chat's sender tag and event rows, and the Messages section of each side pane.
- **Store** — the message log, the receipt log, retention, and what is rebuilt at start.
- **Exports** — what other plugins call.
- **Guards** — caps against loops and noise.
- **Seams for later** — what is named and left unbuilt.
- **Rejected** — approaches the design turned down.

## What it is

The `mailbox` plugin carries every message an agent or the app sends to a session: a worker's question to its
manager, a manager's answer, a peer's handoff, a worker's stop, a form hand-off, a build's result. Each message is
addressed to one or more sessions, kept on disk, and always arrives: in the recipient's running turn, at its next
idle point, or by starting its process with the message as its next prompt. Each delivered message carries an
envelope line naming its id, kind, sender and time, so the agent knows who wrote it and that the user did not.

It replaced three paths with three sets of rules: a plugin's room posts and wakes, chat's `chat.sendTo`, and chat's
notices, all removed. The live state of sessions, claims and the edit warning are the `board` plugin's
(`docs/features/board/design.md`). The rules for what an agent sends live in the `auri:mailbox` skill and the pinned
manager and worker rules.

## Why

The design comes from the agent communication research (R15, `wigley-agents/research/reports/2026-12-02-agent-communication-patterns/report.md`)
and the manager cost and checks studies (R26, R31):

- The field converges on an addressed mailbox whose delivery wakes the recipient, with durable mail a stopped session
  reads when it starts (R15.1, R15.2, R15.18). No surveyed harness has a message that reaches only a running agent
  with no durable fallback.
- Worker results and stops come back as labelled, typed events in the manager's context, not as chat (R15.4, R15.6,
  R15 § Where the field is converging).
- The chatroom had two send paths, `chatroom_post` and `chat.sendTo`, so a check on one path false-alarmed 23 of 24
  times (R31.2), and free-text messages could not be joined to what they caused (R31.9).
- Reports that needed nothing cost $0.05–0.15 each and added up: 89 of 113 stop reports in one manager said the
  worker only waited on its own work (R26.3).
- Owed text lived in memory and was lost on an app restart; a resting session that had not started could not be
  woken; the sender was named in message text; posts were capped at 1,500 characters (app chatroom inventory).

The chatroom was a first attempt, and nothing of it is carried over (managers/D16). The parts the research keeps —
reporting lines, kinds as typed envelopes, the rule that a message never approves a gate — are built here on the
mailbox's own terms.

## The model

- **Session address.** A message is addressed to sessions by row id. An agent names a session by its title, as the
  side bar shows it; the tool resolves the title to a row id across every project, refuses a title held by more than
  one live session and lists the candidates with their projects, and accepts a row id in its place. A subagent is
  never a recipient: a message reaches a session's main agent.
- **Sender.** An agent (row id, the subagent's agent id when a subagent sends, and the session title at send time) or
  the app (the sending plugin's id, such as `managers`, `forms` or `builds`). The sender is a field of the message,
  never words in its body.
- **Kinds.** An agent sends one of: `question`, `answer`, `blocker`, `handoff`, `result`, `decision`, `progress`,
  `note`. The app sends typed events: `worker-stopped`, `worker-ended`, `worker-stalled`, `form-handoff`,
  `review-reminder`, `stage-held`, `stage-sent-back`, `stage-released`, `role-changed`, `domain-pending`, `build-finished`, `question-unanswered`, `claim-conflict`, `reset-list`, `card-refused`, `cards-stopped`, `ledger-unreadable`, `verdict-refused`, `cards-left-open`, `background-command`, `signed-in`. Each event kind has a typed `data` record
  (the worker's row and stage for a stop, plus on a `worker-stopped` the provider's refusal of the turn, `refusal`, a `TurnBlock | null` that is null when none; the round id for a hand-off, the build and outcome for a build, the cards
  for a reset list, the card and move for a refused card move, the closed session's title and each card's stopped line for stopped cards, the ledger and reason for an unreadable ledger, the entry and reasons for a refused verdict, the cards and reasons for a result not pushed, the task and its agent for a stopped command), so a check joins events by field rather than by reading text.
- **Message.** `{ id, at, from, to, kind, subject, body, refs, important, replyTo?, forwardOf?, answerBy?, onNoAnswer?, key?, data? }`.
  `important` is the sender's mark that a message needs its recipient, or the manager a copy goes to, now.
  `subject` is the body's first line, cut to 200 characters, and is what a list shows. `refs` name files, branches,
  commits, plans and other messages. `body` holds up to the `mailbox.bodyCap` setting (32,000 characters by default).
- **Ids.** One integer sequence for the whole app data folder, so an id names one message in every project and every
  view. The envelope shows it as `#<id>`.
- **Replies.** `replyTo` names the message answered, and an `answer` requires it. A reply chain is a conversation; it
  has no topic name and is never resolved by hand. A `question` may carry `answerBy` (minutes) and `onNoAnswer` (what
  the asker will do without an answer). When `answerBy` passes with no `answer` replying to it, the mailbox sends a
  `question-unanswered` event, carrying the question's id and `onNoAnswer`, to the asker and, for a question between
  two workers of one manager, to that manager (Copies to the manager, below).
- **Forwards.** `forwardOf` names a message being passed on unchanged: the recipient gets the original envelope and
  body in full, after the forwarder's own body, which holds only what the forwarder adds. A relay that retypes a
  message loses detail; forwarding verbatim scored nearly 50% better (R25.15).
- **Retries.** A send with a `key` the same sender used before stores once and returns the first message's id.

## Reporting lines

Who may write to whom follows the reporting lines the `managers` plugin publishes (`managers.everyRow`), checked in one
pure module:

- A subagent writes only to the session that started it.
- A worker writes to its manager and to the other workers of its manager. Each message between two workers of
  one manager is copied to that manager (Copies to the manager, below).
- A manager writes to its workers and to other managers.
- A session with no manager writes to any session with no manager, in any project.
- A message that crosses into another manager's workers goes to that manager.
- A refusal names whom to write to instead.

A worker's `result` holds the final result's labelled lines: `Status:`, `You need to:`, `Commits:`,
`Checks:`, `Judged:`, `Decided alone:`, `Follow-ups:` and `Paths:` (the pinned worker rules give each line's content and
order). One in which a label does not start a line is refused, naming each missing label; the order is not checked. The check runs beside the reporting-line check, since only
the reporting lines know the sender is a worker; an app event and a subagent's message are never checked.

App senders are not checked: the app writes to whichever session its event concerns.

### Copies to the manager

Workers of one manager settle things between them directly, and their manager sees every exchange in time to step
in. A message between two workers of one manager is also delivered to the manager as a copy: the same message, its
envelope marked `copy`. A copy of a `question`, `blocker` or `decision`, or of any message the sender marks
`important`, is delivered as `interrupt`, so it reaches a running, idle or resting manager at once. Every other copy
is `next-turn`: it leads the manager's next turn, so a manager that wakes for anything sees the whole exchange then.
A copy of a `progress` message stays `record`, so a manager reads its workers' progress with `read_messages`.

Two things wake the manager with no message to copy, as `interrupt` events:

- **`question-unanswered`** — a question between two of its workers passed its `answerBy` with no answer.
- **`claim-conflict`** — the board found two of its workers overlapping: a claim over another worker's live claim, or
  an edit or commit warned about another worker's claim or uncommitted files. The board sends the event itself
  through `send`, from `app:board`, once per pair of workers and target until the claim or touch behind it ends,
  since it knows those lifetimes (`docs/features/board/design.md` § The edit warning). The mailbox never reads the
  board.

The research names a missed conflict as what a manager in the middle catches (R26.7) and attention order puts a blocked
worker first (R15.5); a file conflict and a stalled question are the two blocks no worker message reports by itself.
A manager is never left to find, after the work is done, an exchange it would have stepped in on (the user's word in
the interview; R26.7: a manager in a relay held back an item that conflicted with a decision).

## Delivery

### The policy

A pure policy decides, per kind and recipient, how a message is delivered:

| Delivery | Kinds | What happens |
|---|---|---|
| `interrupt` | `question`, `answer`, `blocker`, `handoff`, `result`, `decision`, `worker-stopped`, `worker-ended` and `worker-stalled` (each when it needs the manager), `form-handoff`, `review-reminder`, `stage-held`, `stage-sent-back`, `build-finished`, `question-unanswered`, `claim-conflict`, `reset-list`, `background-command`, `signed-in` | into the running turn; at idle, sent at once; on a resting row, its process is started with the message as the next prompt |
| `next-turn` | `note`, `role-changed`, `domain-pending`, `card-refused`, `cards-stopped`, `ledger-unreadable`, `verdict-refused`, `cards-left-open`, `worker-stopped`, `worker-ended` and `worker-stalled` (each when it needs nothing) | leads the recipient's next turn, whatever starts it; never starts a turn |
| `record` | `progress`, `stage-released` | kept in the log and shown to the user; never delivered to the agent |

A message its sender marks `important` is delivered as `interrupt` whatever its kind, to its recipient and to the
manager a copy goes to; `progress` stays `record`.

`role-changed` is owed only to the process it was sent to. When a row's new
process starts — a mailbox write starting a resting row, a clear's fresh process, a restart, the user's own send to a
resting row — the mailbox drops the ones it still owes the row, each receipt `dropped` with reason `new-process`: the
new process starts with the current role in its instructions. Chat's `processStarted` event tells the mailbox
of a start no mailbox write made; a starting write's own lead is read with them already dropped. A batch out to the old
process that comes back unread after the row started a new one drops its `role-changed`
the same way, whatever order the return and the start arrive in.

A worker's stop needs its manager only when the worker went silent (managers/D38; `docs/features/managers/design.md`
§ Worker stop events). A **terminal action** is a message the worker already sends that hands the work on: a `result`,
a `blocker` or a `question` to its manager in the turn that just ended, an `answer` to it when the worker has no open
work left (`docs/features/worker-stop-gates/design.md`), a form of its own still open, or its plan held
for review. The policy reads one field, the event's `data.needsManager`, which managers sets:

- `worker-stopped` needs the manager when the turn ended, its own stop gate having let it through, with no terminal
  action and nothing of the worker's own still running, or when the worker's own subagents or background tasks still
  run, the stop is flagged and has no terminal action, and it follows as many flagged run-ending stops in a row as the
  `managers.flaggedWakeStreak` setting (3 by default, 0 for never; managers/D58). Every other `worker-stopped` is `next-turn`: it leads the manager's next turn, beside the card the
  board already moved, and never starts one. The stall timer still turns a long wait on the worker's own subagents or
  background tasks into a `worker-stalled` event (R26.3, managers/D6).
- `worker-ended` needs the manager when the process died with no terminal action, mid-turn or while the worker waited
  on its own work; one that died after a terminal action, or a waiting one the user stopped, is `next-turn`.
- `worker-stalled` needs the manager once per wait at the first stall mark where the worker made no commit since its
  last stop, so the turn its held stops lead does come, and once per finished turn that still waits at the first mark
  where nothing it waits on still runs; every other one is `next-turn` (managers/D58).

A `review-reminder` is `interrupt`, and managers sends it only when it is due: none of the manager's own subagents or
background tasks still run (`docs/features/managers/design.md` § The reminder).

The terminal action reaches the manager on its own path: a `result`, `blocker`, `question` or `answer` is `interrupt` itself, so
it starts a resting manager, and a plan hold sends `stage-held`. In 3 days managers took 98 worker-stop wakes for $27,
89 of which needed nothing (R46.4).

### The recipient's state

- **In a turn**: an `interrupt` message goes into the running turn; one the turn cannot take now (a compaction runs)
  queues in chat and starts the next turn. A `next-turn` message waits for the next turn, which it leads even when the
  agent began that turn on its own.
- **Idle**: an `interrupt` message is sent and starts a turn. A `next-turn` message waits.
- **Resting** (no process): an `interrupt` message starts the process with the message as its next prompt. This holds
  for a row restored at app start that has not started yet, and for one whose process ended on its own: the mailbox
  tries every turn end, a resting one included, so `interrupt` mail a turn handed back as its process ended starts
  the process again.
- **Stopped by the user in this app run**: nothing starts its process; messages wait until the user starts it, then
  lead its first turn.
- **Held** (The stop hold): every message waits, in order.
- **Blocked** (A refused turn): every message waits until the block ends.
- **Interrupted by the user**, a row that is not a manager: every message waits, so the mail the interrupt cut off does
  not start the row again. It goes out with the user's next message to the row or a new message from the row's manager.
  It is kept with the stop holds in `holds.json`, so it lasts over an app restart.
- **No transport** (a terminal or Codex row): messages wait; the agent reads them with `read_messages`.

Several messages waiting for one recipient go together, in send order, each under its own envelope line, so a burst
of worker stops reaches a manager as one turn.

### A refused turn

The provider can refuse a turn before the model reads its message. The message then comes back unread, the turn's own
end is a delivery trigger, and a mailbox that tried again at once would loop: on 2026-12-09 a manager at its spend limit
was started again hundreds of times over one message.

- **A refusal that lasts**: a usage or spend limit, a full context, a sign-in. The harness adapter reports it as
  `turnBlocked` and chat keeps it on the row as `ChatSessionInfo.blocked` (`reason`, `message`, `resetsAt`), which the
  transport reads: a blocked row takes no mail. The block ends when the user sends a message, compacts, clears or signs
  in (a sign-in made anywhere, below), or one minute after `resetsAt`, when the waiting mail is tried once; another
  refusal blocks the row again. Chat checks the block again at the write, so mail picked before a re-attach showed it,
  or queued behind a compaction, comes back unsent. A block that a sign-in or a reset ended stays ended over an app restart (`unblockedAt`, saved with the
  row). A compaction the app runs ends the block only once it is done. A full context whose automatic compaction failed
  is read by why it failed: a limit and a sign-in as themselves, a server or connection error as one to try again.
- **A sign-in made anywhere**, a terminal included, ends a `signIn` block on each row of that profile. The proof is a
  plan-usage poll that succeeds (`claude -p /usage`, no model call): with an expired login that cannot refresh it prints
  no usage report, while `claude auth status` still reads `loggedIn: true`, so account status proves nothing (measured
  on 2.1.356). The usage plugin reports each good poll to `chat.loginWorked` with the time the poll started, and chat
  frees each row refused before then. A turn that ends on a profile with a signed-out row brings the next poll forward,
  at most one a minute, so the other rows wake within about a minute after the user signs in and chats in one; otherwise
  they wake within `usage.pollIntervalSeconds`. A row refused for `signIn` again after a poll freed it (a provider that answers
  usage yet refuses turns) waits 5 minutes from that refusal before a poll frees it again, doubled for each further one
  in a row, at most 1 hour; a turn that goes through, or a block ended any other way, starts the waits over. The waits
  are kept in memory, so an app restart starts them over.
  Chat's `unblocked` event carries the block's `reason` (`limit`, `contextFull` or `signIn`). For `signIn`, the app's
  own sign-in included, the mailbox sends the freed row one `signed-in` event (from the app, `interrupt`, `data` holding
  only `kind`) and then releases its held mail, so both go in one write. The event says the login works again, to carry
  on from where the refused turn stopped, and to check the subagents that were running, so the row starts again even
  with no mail held. A row still owed a `signed-in` from an earlier refusal gets no second one. A clear
  drops a `signed-in` the row is still owed, receipt `dropped` with reason `new-conversation`; a compaction keeps it. A
  row the user interrupted keeps it held with its other mail, and it does not start a row the user stopped. The other
  reasons send nothing.
- **Any other return**: the row's mail waits 30 seconds, then twice as long after each return in a row, up to 15
  minutes. A batch taken in starts the waits over.
- **One copy in the conversation**: a refused message stays in the conversation, so each retry sent whole would add a
  copy. Chat's `mailKept` names the ids a refused turn left there, and the next batch names those in one line,
  `[#1569 above still to act on]`, with new mail whole under its envelope. Mail goes whole again after a clear, a
  compaction or a new conversation, a restart into a fresh one included (`contextReset`), after an app restart, and when
  its message never reached the conversation (a drop, a process that closed before it answered).

### The envelope

Each delivered message is written as:

```
[#5772 question from "Messaging Rebuild" at 14:02]
<body>
```

A manager's copy reads `[#5772 question copy from "Form Filter" to "Messaging Rebuild" at 14:02]`, naming the
recipients' titles after `to`. A forward adds `[forwarding #5770 blocker from "Form Filter" at 13:40]` above the
original body. An app event names
its plugin as the sender (`from app:managers`). A quoted title escapes `"` and `\` with a backslash. When mail leads a
message that is not mail (the user's typed words, an approval forward), the line `[end of messages]` ends the mail,
so the text after it reads as its own. The envelope says who wrote the message; nothing in a mailbox message
ever counts as the user's word, and a message never approves a gate (R15 § Recommendation, Keep: Authority).

### The transport seam

The mailbox owns when and to whom; a **transport** owns how text reaches a session's agent. One transport ships: chat
sessions, through chat main's writes into a running turn, sends at idle, process starts and the lead-in text of a turn.
Every write goes by chat's `sendForReview`, which writes into the running turn when one takes it in and otherwise
sends it as a turn-starting message. Chat reports back on each write: the call resolves with the number of the turn
that took it in, and a lead hears `delivered` with that number, or the message came back unread (an interrupt, a
process end, a clear, a drop): the call resolves null, or the lead hears `returned`. The transport counts no turns of
its own. A message that comes back goes to the front of the mailbox queue.

Mail can reach a process with no receipt written: chat let go of a process it may re-attach, or the app quit before the
process confirmed it. Chat then looks for the mail in the row's conversation before it writes it again:

- **The replay of a re-attach shows it received**: chat's `mailTakenInLate` names it with the turn, and the mailbox
  writes it `delivered` at that turn and sends it no more.
- **The replay shows it written and not settled**: the re-send waits, unwritten, until the process receives it (as
  above), or drops it, never receives it or ends, which returns the re-send unread to the queue. A re-send chat had
  already queued leaves its queue and returns unread too, to be sent again.
- **The process is gone**: before the row's next start chat reads the saved conversation once. Mail that a reply of the
  agent followed there counts as received when a message queued or about to be written holds it with the same envelope
  line and body, since another app's mailbox may have used the same number. The body there may also run on after a blank
  line: text the app adds under a held result at its delivery is not saved, so the mail owed after a relaunch is without
  it. Such mail starts no process.

With no such evidence, or a saved conversation that cannot be read, the mail goes out: a message sent twice is better
than one lost. A re-send that holds any mail found this way, or a lead that does, is not written. Once mail is found
taken in, the interrupt mail left of a re-send goes at once, and the rest of a lead goes with the message being
written, unless it names mail the process still holds: then the lead waits whole for a later message. Chat draws the
envelope and knows nothing else of mail.

A row with no transport keeps its messages until `read_messages` takes them. An ACP transport, carrying a message as
an ACP session message rather than a user prompt, is named for later (R15.21; R22.8: ACP v1 has no steering).

### Receipts

Every state change of a message for a recipient is a receipt: `queued`, `held`, `delivered` (with the turn number),
`returned`, `read` (taken by `read_messages`), `recorded` or `dropped` (with the reason `closed`: the recipient's
session was closed). Receipts are written to the receipt log and emitted as `mailbox.receipt` events, so the managers widget,
forms and retro read one source. `delivered`, `read`, `recorded` and `dropped` are final; `returned` is not, since a
returned message is owed again at the front of the queue.

### Restarts

The queue is rebuilt at app start from the message and receipt logs: anything not yet delivered, read or recorded is
owed again. Nothing a session was owed is lost across a restart (R6.4: Hermes' queue survives a restart).

A message written before a quit whose receipt was not is owed again too, and chat finds it in the replay or the saved
conversation instead of writing it twice (§ The transport seam), so it stays single through a quit at any step. The
exceptions, where it goes out again:

- the agent had not answered it when its turn was refused or interrupted, its process ended or the conversation was
  compacted;
- its saved conversation cannot be read;
- a Claude version that does not report message progress wrote it, and that process still runs;
- its envelope line reads differently now, as its clock time does after a time zone change;
- the agent answered it only through a "still to act on" line;
- its body holds a `<command-name>` tag, which the reader of the saved conversation takes for a slash command;
- it is a forward with text added under it at delivery, which sits above the forwarded original.

## App senders

Every message the app sends a session on its own behalf goes through the mailbox, so one log holds the whole exchange
(R31.2, R31.9):

- `managers`: `worker-stopped`, `worker-ended` and `worker-stalled` events (its stop and stall detection stays in
  `managers`; only the send moves); `role-changed` when a row is tagged or
  untagged mid-life; `domain-pending` once per pending spell to a manager no
  domain charter names (next turn; a new process start does not drop it); `review-reminder` at a manager's turn end with held worker forms or held worker stages; its `data` holds `rounds` and `stages: readonly { workerRowId: string; stage: string; subject: string }[]`;
  `reset-list` (`interrupt`) to a manager at most once per plan usage reset, when its ledgers hold cards parked until
  the reset (`docs/features/managers/design.md` § The reset list). Its `data` holds `resetAt`, the reset's epoch ms,
  and `cards`, each card's id (`<ledger>/I<n>`); the body lists each card with its title and asks the manager to go
  over them with the user before starting any (managers/D44).
  `card-refused` (`next-turn`) to the manager that owns a card's ledger, once per refused move the user's board still
  expects: a worker's link, the close on its result, the close of an install the running app already is or an install
  card, which the intake tool refused for good
  (`docs/features/managers/design.md` § Refused moves). Its `data` holds `card`, the card's id (`<ledger>/I<n>`);
  `move`, the move in plain words (`link worker <row>`, `close it on a worker's result`, `close it as installed`, `open an install card`); and
  `reasons`, each reason line the tool printed. It starts nothing: the card already shows what the user sees, and the
  manager decides whether to reopen it or let it be.
  `cards-stopped` (`next-turn`) to a card's manager when the last session on a card in progress closes
  (`docs/features/managers/design.md` § Card links and moves). Its `data` holds `workerTitle`, the closed session's
  title, and `cards`, each card's `id` and `stopped` line; the body names the session and each card with that line.
  `verdict-refused` (`next-turn`) to the manager that received a worker's result, once per entry of its `Judged:` line
  that does not read or that the intake tool refused (`docs/features/managers/design.md` § Result cards and install
  cards). Its `data` holds `entry`, the entry as written, and `reasons`, why it does not read or each reason line the
  tool printed. It starts nothing: the card keeps the verdict its ledger holds.
  `cards-left-open` (`next-turn`) to the manager that received a worker's result, at most once per result, when the
  result would close cards or open an install card and is not pushed (`docs/features/managers/design.md` § Result
  cards and install cards). Its `data` holds `cards`, the ids of the cards left open or the one the install card was
  not opened on, and `reasons`, a line per cause. It starts nothing: its message asks the manager to close the cards,
  or tell the user of the install, once the commits are pushed.
  `ledger-unreadable` (`next-turn`) to a ledger's manager, the first time the card sync holds a write for the ledger
  while its `show` cannot be read, and once more each time it turns unreadable again after a good read
  (`docs/features/managers/design.md` § Every card's ledger is read). Its `data` holds `ledger`, the ledger's folder
  name, and `reason`, the line the board read logged. It starts nothing: the held writes go out at the ledger's first
  good read.
- `waits`: `background-command` (`interrupt`) to the session whose command the app stopped, once per stop
  (`docs/features/background-waits/design.md`). Its `data` holds `what` (`stopped`), `taskId`, and `agentId`, the agent
  that started the command.
- `workflow`: `stage-held`, `stage-sent-back` and `stage-released`, the plan-ready hold's events (§ Stage review events).
- `forms`: `form-handoff` to a manager reviewing a worker's form. The forms review hold reads the `delivered` receipt's
  turn number, and keeps the hold on a `read` receipt too (a manager that took it with `read_messages`), taking the
  manager's latest turn from chat's `turnStarted`.
- `builds`: `build-finished` to the session that queued the build.
- `board`: `claim-conflict` to the manager of two overlapping workers; the board sends it and folds repeats.
- `mailbox` itself: `question-unanswered`, and `signed-in` to a row a working login frees (§ A refused turn).

These stay on chat's own path, because they carry the user's word or the user's own ask:

- approval forwards (`managers.forwardFormApproval`, `managers.forwardChatApproval`), written as the user's message
- the form-submit wake and its `Approved in form:` lines
- workflow declared actions and scoped-agent asks, which the user configured or typed

The worker note pinned at each process start stays a row instruction, not a message.

## Stage review events

Workflow sends three events about a worker's stage held for its manager's review (`docs/features/workflow/design.md`;
`docs/features/managers/design.md` § The plan-ready hold). Each is from `app:workflow`, not `important`, with `refs` the
plan file when the stage has one:

- **`stage-held`**: `interrupt`, to the reviewing manager. `data`: `{ workerRowId, workflow, stage, word, subject,
  sendBacksLeft }`, `workflow` the qualified workflow id, `word` the hold's word (`plan approval`), `subject` the plan
  file (`''` for none). The body names the worker, its row, the workflow and stage and the plan file, then lists the
  three commands. Its `delivered` receipt's turn number is what the reminder's stage rule reads. A held stage whose
  `stage-held` the mailbox refused or dropped is sent again when the flow reopens, and the reminder names it.
- **`stage-sent-back`**: `interrupt`, to the worker, so it wakes a resting worker. `data`: `{ reviewerRowId, stage,
  word, subject, note, sendBacksLeft }`, `word` the revising word (`revising`). The body carries the manager's note.
- **`stage-released`**: `record`, to the manager that held the stage, never delivered to the agent. `data`:
  `{ workerRowId, stage, by: 'user' }`. Sent when the user's own action ends the hold (managers/D20).

## The stop hold

When the user stops a manager's turn, the mailbox holds every message to that manager (managers/D12). The user's own
messages and form answers still reach it, on chat's path. The manager's `move_on` tool, or the `managers.moveOn`
command, releases the hold, and the waiting messages arrive oldest first from the end of the current turn. The hold
survives an app quit and a process end, and ends when the manager is closed. The manager's card shows Needs you while
`mailbox.views` reads the row `held`, and the managers plugin reads `heldCount` to tell the held manager how many
wait (`docs/features/managers/design.md` § The stop hold).

A second hold works per message: `holdResults` keeps a worker's `result` to its manager as stored and logged but
undelivered, and `releaseMessage` delivers it. Every recipient of the message waits for the same release. At delivery
the managers plugin's suffix, the stop line and the follow-ups block, is appended to the manager's copy only. The
suffix and the `held` state live in memory only, so a restart re-owes the message without the suffix
(`docs/features/worker-stop-gates/design.md` § The result hold).

## The agent's tools

Both are on the `auri` MCP server. A subagent calls them as itself, through chat's tool caller.

- **`send_message`** — `to` (titles or row ids), `kind`, `body`, and optional `important`, `refs`, `replyTo`,
  `forwardOf`, `answerBy`, `onNoAnswer`, `key`. Returns the message id, or the refusal: a reporting line, an unknown or ambiguous
  title, an empty or oversized body, an `answer` with no `replyTo`, a guard.
- **`read_messages`** — with no argument, the messages waiting for this session that no transport delivered, which it
  marks read; with `id`, one message whole; with `replyTo`, a conversation whole; with `from` (a title, row id or `subagent`), the latest messages that
  sender sent this session, recorded ones included, newest first. A chat session rarely needs it: its messages push
  themselves. `from` is how a starter reads its background worker's `progress`, which is recorded and never pushed
  (R26.3), when the user asks how the work is going.

## What the user sees

- **In a chat**: a delivered message draws as one collapsed row with its sender tag, kind and subject, opened to the
  body on click; an app event draws dim. On a manager's chat-only row nothing of it draws (managers/D4, managers/D11), except that a registered message tool's call (`addMessageTool`, such as a manager's `tell_user`) draws as an assistant message even in a turn mail alone started, and so does a notice answering a command the user typed.
- **Messages**, a section of every session's side pane, worker and manager alike, in the place of the removed Worker
  chat section and keeping its look (the user's word in the interview: "similar to today"): a running conversation,
  oldest at the top, each message a head line (sender, kind, time) over a bubble of its subject, received messages
  on the left and the session's own sends on the right, a `not taken in` divider, day lines, the newest five with a
  `Show <n> earlier` link, and a count of the messages the agent has not taken in. A click on a bubble opens its
  body under the subject, without the first line when that line is the subject, and its refs as pills sharing a row where they fit, a path ref shortened from the middle so its file name stays whole, or closes it;
  a click on a link in it, or one that ends a text selection, leaves it as it is. The session's reply in a turn that mail alone started (chat's `mailTurnReply`) goes as a line set in under the newest message that turn took in (chat's `mailIds`, known as the turn ends, which its `delivered` receipt may not yet be), since
  that turn draws nothing in a chat-only row. The replies of an earlier app run come back when chat reads the session's saved conversation (chat's `historyRead`). A manager's section adds every message to or from its workers, the
  copies included, so the manager's own sends show beside its workers'.
- **A blocked row** (Delivery, A refused turn): its card in the side bar shows *Limit reached* with `Resets 4:00 AM · 2
  messages waiting` under the title when the limit resets by itself, and Needs you with what to do (`Context full ·
  compact or clear to go on`) when it does not. A worker's slim row shows a short tag, its full text in the tooltip. The
  chat adds one notice saying that messages wait. The text and the tag are the mailbox layout's `blockLine` and
  `blockTag`.
- There is no mode or log view of its own: the old room mode is gone with nothing in its place (the user's word in
  the interview). The log stays on disk for retro and audits (Store).

## Store

In the plugin's data folder:

- `messages/YYYY-MM-DD.jsonl` — every message sent that day, one JSON object per line, appended at send.
- `receipts/YYYY-MM-DD.jsonl` — every receipt written that day, appended.
- `sequence.json` — the next id.
- `holds.json` — the rows under a stop hold or an interrupt's.

**Retention.** At app start and once a day the mailbox deletes the day files older than the `mailbox.keepDays`
setting (30 by default), except a day that still holds a message owed to a live session. Retro reads a closed or
cleared session's range within a day of its end and the manager audits run daily, so 30 days keeps every reader's
window with room to spare, while the store stays small: the removed room files were kept for good and grew large.
A demo stage uses an in-memory store, so nothing of a demo reaches the files.

## Exports

- `send(message)` — for app senders. Returns the id and a promise that settles once every recipient has a final
  receipt, with each recipient's first one; a `returned` message is still owed, so the sender waits on. A `key` the
  same sender used before stores once.
- `messagesOf(rowId, until)` — every message a row sent or was sent, up to a time, with its receipts: auto-retro's
  feed.
- `hold(rowId)`, `release(rowId)`, `heldCount(rowId)` (the count waiting while held, null while not).
- `holdResults`, `releaseMessage` — the per-message result hold (The stop hold).
- `dropOwed(rowId, kind)` — drops the row's owed messages of that kind as superseded, one in flight included when it
  returns; queued until the mailbox has restored. Managers call it for `review-reminder`.
- Event `mailbox.receipt`; slot `mailbox.views` (what the Messages section draws).

## Guards

- A body identical to the sender's last to the same recipients within two minutes is dropped, with a refusal naming
  the earlier id.
- An agent sends at most `mailbox.sendsPerMinute` messages a minute (10 by default).
- A body longer than `mailbox.bodyCap` is refused.
- Settings: `mailbox.bodyCap`, `mailbox.sendsPerMinute`, `mailbox.keepDays`, and `mailbox.layout` (the layout the
  Messages section draws in).

## Seams for later

- **ACP transport** (Delivery, The transport seam).
- **Mirrors**: a cloud copy of the log for a phone; nothing ships, and no seam is built until one does.

## Rejected

- **A group chat or a room the user reads.** No coding harness keeps one for a manager with workers (R15 § Where the
  field is converging); the user talks to the manager (managers/D4).
- **Agents negotiating among themselves.** Cognition calls it "mostly a distraction" (R15.22).
- **Converting the chatroom in place.** A different architecture is built fresh and the old one deleted (managers/D16).
- **Claude Code's `SendMessage`.** Claude-only, and it does not reach a session with no running process (R15
  § Recommendation, Peer sessions).
- **The harness as the router.** Delivery works the same for Claude Code and Codex, so it is the app's
  (`wigley-harness/docs/direction.md` dividing line, D5); the harness's router is its in-session judgement of a
  message as steer, queue or new work.
