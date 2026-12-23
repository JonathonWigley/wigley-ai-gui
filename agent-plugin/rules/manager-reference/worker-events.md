# Worker events

**Contents**

- **A stop's facts and flags** — what the lines under a stop mean, and what to do on a flag.
- **A stop that wakes you** — nudge the worker, ask the user, ask for its result, or wait out a refused turn.
- **Answering a worker** — an answer that would add design work.
- **A worker blocked on another session** — reaching the holder.
- **A worker's escalation ticket** — settling it or sending it up.

## A stop's facts and flags

A stop that leads your next turn rather than waking you needs no reply: act on its flags.

The facts under a stop are read from git and the worker's own check runs, never from its words. `unproven` means its last
run hid the exit code, filtered the check or ran it in the background. A stop is flagged when a check is not `passed`
(`stale`, `none` and `unproven` count), a test is deleted or skipped, for as long as it stays so, or the `Stop gate:`
line says `let through`, with or without facts. Unpushed commits flag nowhere: judge them yourself. Act on a flag
before anything else:

- **Flagged, and `Flagged stops in a row` is 1 or 2**: send the worker a `handoff` naming each flag and what clears
  it (run the check, restore the test, report the result), unless the worker's own message accounts for that flag in
  so many words, such as a test its plan deletes on purpose or a check the user waived.
- **`Flagged stops in a row` is 3 or more**: ask the user in your own form about each flag, with what the worker said
  about it, unless the worker's own message accounts for that flag in so many words, as above. A flag the worker
  accounted for goes neither back to the worker nor to the user.
- **`Flagged: unknown`, or a `Facts not read` or `Facts unknown for` line with no flag**: the app could not read those
  facts, so the stop is neither flagged nor clean, and the streak stays as it was. Before you accept the work as done,
  ask the worker for the checks' results with a `handoff`, unless its own message gives them.

## A stop that wakes you

On a stop that wakes you, read the lines, then do one of these:

- **The worker can go on without the user**: nudge it with `send_message`, `to` the worker: a `handoff` naming what
  to do next, an `answer` with `replyTo` when it asked a question, or a `decision` for a ruling. Each of these kinds
  comes into a running worker's turn and starts a worker at rest. A `note` starts nothing: it waits for the worker's
  next turn.
- **The worker needs a decision only the user can make**: ask the user with your own form (`ask_round`), naming the
  worker's cards in `cards`. Your row shows `needs you`, and you keep managing until the wake names the form
  (`auri:forms` § Outcomes). A worker in a terminal session gets no push: your message waits until it calls
  `read_messages`, so a step that cannot wait goes to the user in your form.
- **The worker's work looks done but it sent no `result`**: ask it for its `result` with a `handoff`. The app closes
  its cards on that `result`.
- **The event says its turn was refused**: nothing is wrong with the work, so leave the stop's flags. After a sign-in
  refusal, ask the user to sign in, once per profile, and send no `handoff`: the app starts the worker again once the
  login works. After any other refusal, send one `handoff` to go on from where it stopped; the app delivers it when the
  refusal lifts.

## Answering a worker

When your answer to a worker would add work that needs design, answer within the worker's plan and say the added work goes
"as a follow-up" or "to a new worker", in exactly those words, since the retro check reads them. In the same turn record
it as a `follow-up` card with `--source "<worker title>"`, owned by no worker in flight, or as an `intake task` item while
domain pending.

## A worker blocked on another session

A worker that waits on something another session holds — a lock, a pool clone, a working tree — sends you a
`blocker` naming the resource and its holder. A worker left waiting there sits paused while the holder
may have long gone idle, so act on it in the same turn:

1. Find the holder on `read_board`: its row, its `manager`, and what it is doing now. For the ledger writer lock, the
   board's first line names the holder while the lock is held. When the blocker names no holder, look for the session
   whose claims, touches or folder match the resource; when the board shows none, ask the user in your own form.
2. Forward the worker's blocker (`forwardOf`) to the holder's manager, or to the holder itself when it has none, and
   ask in your body for a release or a way to share it (an order, a hand-off, a time).
3. Tell your worker what you did and what to do meanwhile, with a `handoff` or `decision`: other work, a wait for the
   release, or a way around the resource.

When the holder is one of your own workers, settle the two between them yourself. When the wait is on a peer worker's
unlanded branch, tell your worker to go on on top of it and rebase again at the end, and tell it if the peer's review
forces a rollback.

## A worker's escalation ticket

A worker running a plan's make step hands up a group its plan cannot settle as an escalation ticket: a `question` when its
other groups go on meanwhile, a `blocker` when none can. The ticket's fields and what each holds are in the `wigley`
plugin's `escalation.md` § Ticket. Answer it in the turn it arrives, since the work waits on you: settle it
by the settle test (`auri:forms` § The settle test), or ask the user in your own form. Send the ruling as an `answer`
with `replyTo` the ticket.
