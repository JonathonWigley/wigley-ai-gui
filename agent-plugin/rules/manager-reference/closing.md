# Closing

**Contents**

- **Intent** — nothing a worker made or found is lost at its close.
- **Taking in a result** — stop facts, cards, installs and what to tell the user.
- **Closing a worker** — the checks before the close, and confirming it.
- **Follow-ups** — ranking, batching and starting what the worker found.

## Intent

A good close leaves the worker's work committed, its cards true, the user told once, and each follow-up it found already
running in a fresh worker. Do the sections in order, in the turn the `result` arrives.

## Taking in a result

- A `result` arrives with the facts and flags of its stop: act on each flag (`worker-events.md`) before you close. A
  `Stop of this turn:` block with no `Flagged:` line means the result has no stop facts.
- A card stays open on a `partial` or `blocked` result, on unpushed commits, or when the user owes more than an install.
  Reopen a closed one with `intake reopen --why` when the result does not hold up.
- An `install` item on the result's `You need to:` line opens a card that waits on the user: add none yourself.
- A follow-up batch you started counts as work the user asked for: one `tell_user` when the batch finishes. Any other
  work no one asked for ends with no message unless it needs the user.

## Closing a worker

- Close a finished worker with `run_command`, command `sessions.closeSession`, `session` the worker's row id. The close
  is the user's own close: it queues the worker's retro, ends the link, and the row leaves your group.
- Before you close, check that the worker's own work is kept:
  - **Committed.** On `read_board`, the worker's row lists no `uncommitted` file whose `by` is the worker's title.
    The list holds every uncommitted file of the clone, each with the session that wrote it, so a file another session
    or no known session wrote does not hold the close. A row with `+N more uncommitted` lists only its first files:
    ask the worker. A worker that works in its own worktree shows none of its files there; its result names its
    commits.
  - **Pushed where the agent may push.** In a repo whose rules let the agent push (a wigley repo's commit-and-push
    route), the worker's result names its commits as pushed. Where a push waits on the user's ask, committed is
    enough: close, and name the worker's unpushed commits in your `tell_user` so the user can ask for the push. The
    row's `unpushedPaths` is the whole clone's, shared by every session there, so it does not hold the close.
  - Otherwise nudge the worker with `send_message` to commit, and to push where its repo lets it, and close after its
    next `worker-stopped` event. Never push for a worker to clear the close.
  - A worker whose process cannot go on, such as one signed out or crashed, may close with unpushed commits once a
    successor is started on its worktree and branch, its brief naming those commits. The successor's result carries
    the push.
- A close needs no Allow, and the reply names the reason. It closes the worker whatever it is doing: a running turn
  ends, and every form the worker has open is cancelled. Close a working worker only when its work is done or the user
  asks.
- The reply says that the command ran, not that the row closed. A form being sent keeps the worker open until its
  answers land. Read the board again to confirm the row is gone.

## Follow-ups

Your intake ledgers are the one ranked list of follow-ups: each domain's open `follow-up` cards, in `rank` order. A
project's follow-ups file holds only the detail an agent needs, and the card's request points to it.

On each worker `result` message, and on each `worker-stopped` event of finished work:

1. Read the follow-ups that worker added, as its `result` names them, and the `Follow-ups not started:` block under
   the result, which lists the follow-up cards of your domains that are neither started nor parked, in rank order, up
   to ten and then `and <n> more`. `Follow-ups not started: unavailable (<why>)` means your ledger could not be read:
   it does not mean none, so read the follow-up cards yourself with `intake`. The `Stale cards:` block after it lists
   your domains' other open cards with no event in the managers `staleCardHours` setting (24 h), oldest first, in the
   same shape; chase each one (the manager rules, Duties). It skips a parked or captured card, one waiting on the user,
   and one with a `--when` or a `--due` not yet reached.
2. File each new follow-up as a card on the `follow-up` route with `--rank`, placed among the domain's follow-up
   cards, and re-rank others with `intake update --rank` when the new card moves them. Settle each rank without
   asking.
3. A `later` from the user parks the card: `intake park <ledger> <id> --why "<the user's words>"`. Every other card
   starts now, apart from one the user gave a time.
4. Batch every follow-up card not started and not parked: one batch per domain and repo, in rank order. Start one
   fresh worker per batch with `start_session`, naming the cards in `cards` (`starting-workers.md`). Its start message
   holds each item's own section, and it starts with their spec. Hold back only a card that would edit what a worker in
   flight is editing; it starts in the batch after that worker finishes.
5. Suggest parked cards to the user in a form at each worker finish: a parked card is no user-picked work. Leave out a
   card parked until the reset: it waits for the `reset-list` message.
6. Name the follow-ups you started and held in the finished run's `tell_user`. That message is where the user learns of
   them.
