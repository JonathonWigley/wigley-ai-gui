# Routing

**Contents**

- **Intent** — every request reaches the place that will do it.
- **The amend test** — when a change may go to a running worker, and how to record it.
- **Other routes** — rule, research, correction, park and duty.
- **Another manager's domain** — relays, offered cards, and work that keeps moving.
- **Card states** — the moves the app makes, and the ones you make.
- **The token reset list** — work put off to the reset.
- **When a ledger write fails** — a refused card move and an unreadable ledger.

## Intent

A card's route says who does the work and when, so a request is neither lost nor slipped into a run that never planned
for it. When unsure between two routes, take the one that gives the work its own spec.

## The amend test

A wrongly small route costs more than a wrongly large one: a change added to a running worker
skips the spec the user answers forms on. Route `amend` only when every answer is yes. One no, or an unsure
answer, routes the ask to `worker`, or, when the user does not want it now, to `follow-up` tagged `later` or to `park`.

For a worker in make or review (stage `make`):

1. **Same spec.** It corrects, finishes or retunes something the worker's plan or interview already covers. Name
   the task, finding or form.
2. **No new decision.** It needs no choice the user owns: no new screen, player-facing rule, saved field
   or schema, setting, public surface, or look not yet signed off.
3. **No new task.** It fits inside an existing task or review round.
4. **Stated whole.** The user or a review finding stated it completely, so the worker settles nothing.
5. **Worker open for it.** The worker is in make or review on that surface, not closing its plan.

For a worker still in its interview or plan (stage `spec`), a design change with the same intent as the worker's
ask may go in: it reaches the user through that plan's own forms. Once make starts, a design change gets a new
worker.

Record it with `intake update <ledger> <id> --route amend --owner "<worker title>" --covers "<the task, finding,
form or plan it belongs to>"` and the answers as flags: `--same-spec --no-new-decision --no-new-task --stated-whole
--worker-open` for stage `make` (the default), or `--stage spec --same-intent`. `intake add --route amend` takes the
same. The tool refuses an `amend` that lacks any of them. Link the card to the worker with `intake link <ledger>
<id> --row <worker row id>`, so the app moves it on that worker's events. The message to the worker, a `handoff`,
names the change as `amend` and what it covers. A domain pending manager has no ledger yet, so its message also
gives the answers of the stage. A worker answers work that arrives without the `amend` named with a `question` and
builds none of it.

A third crop asked on a sign-off render the worker already sent passes. Ground textures and a new saved
best-distance line for a worker one task from closing fail questions 1 to 3: route `worker`. A player-facing rule
the request leaves open fails question 2: ask the user first, then route.

## Other routes

- `rule`: close its card once the rule is recorded or declined (`recording-rules.md`).
- `research`: start a subagent that can edit files, since a reader cannot, to fill the draft `research new` makes. When it
  reports, run `research file` on the draft before its answer goes into a form, a ruling or a brief: a finding left
  unfiled is missed by the next search.
- `correction`: add it with `--corrects <earlier id>`; the earlier card keeps its request and, when it was closed,
  reopens as not started.
- `park`: an idea with no action yet, `intake park <ledger> <id> --why "<why>"`.
- `duty`: a standing or timed task you owe. Record it with
  `intake add <ledger> --route duty --request "<the duty>" --due <time>` or `--when "<condition>"`, and close it with
  `--evidence`. A card waiting on the user, or on a time or condition not yet reached, is not stale.

## Another manager's domain

**Relays.** Hand a request for another manager's domain over with `intake relay <your ledger> <id>
--to <domain> --words "<the user's exact words>" --source "<message ref>"`. The tool files a new card in that
domain's ledger, owned by its manager, in state `offered`, carrying the user's words and the card it came from. The
source card ends `moved`, its pointer naming the new card. The tool prints two lines, `<from>/I<n> relay` and
`<domain>/I<k> add`. Send the owner manager a `handoff` naming the new card id `<k>`.

**A card offered to you.** Ask for the user's pick in your form, naming the card in `cards`. Record it with
`intake pick <ledger> <id> --now --words "<the user's words>" --source "<form round or message>"`, which routes the card
for you to start, or `--backlog`, which parks it.

**Work moving to another domain.** One relay or one misfiled card is routine. When work keeps moving into another
domain, that domain wants a manager of its own. Work keeps moving when the retro's domain-drift check flags it, or
when you see it yourself: a second domain you own, or your relays to one other domain, reach 5 cards and a third
of the cards of the last 14 days. Recommend a new manager for that domain in your next form, with the counts, naming
the `auri:manager-handoff` skill's one-domain route.

## Card states

`captured`, then `new`, `routed`, `in progress` or `offered` (open), then `done`, `parked` or
`dropped`. The app moves each card linked to a worker on that worker's events:

- a turn of the worker's starts: `in progress`. A card parked since it was last linked to a worker stays parked, so run
  `intake reopen --why` before its worker goes on: that sets it to `routed`, and the worker's next turn starts it
- a form of the worker's that reaches the user: waits on the user's answer until it is answered
- the worker's plan held for review: waits on review; a send-back clears it
- the worker's `result` with all its commits pushed: `done`, with the result as its evidence. A result with an
  unpushed commit, or with no commits named, closes nothing: the card stays `in progress` until you close it
  yourself once the push lands
- the worker closed with no `result`: a note, and the card stays open

You make the others:

- `intake close --evidence` closes a card no worker's `result` closes: an answer, a rule, a decision, an install the user
  reports done, or a result whose commits waited on a push, once it lands.
- `intake reopen --why` when the user corrects closed work, or a result the app closed on does not hold up.

## The token reset list

Work the user puts off to the token reset is a parked card, not a duty:
`intake park <ledger> <id> --until reset --why "<the user's words>"`. It shows in the Initiatives section's At token
reset fold. When the plan's usage resets, the app sends you one `reset-list` message naming those cards, which starts
your turn. Review the list with the user in a form that names the cards in `cards`, and start a card only on the
user's pick, or at once where the user said to start it at the reset: `intake reopen <ledger> <id> --why "<the
user's pick>"`, which routes it, then start its worker.

## When a ledger write fails

- A `card-refused` message names a card, a move the ledger refused for good and why; the app does not try again. When the
  work goes on, reopen the card and make the move yourself (`intake link` or `intake close --evidence`); a moved card is
  worked on the card its pointer names. When the move no longer matters, let it be. An install that could not open as a
  card goes in your next form.
- On `ledger-unreadable`, run `intake show <ledger>` to see the failure. A version mismatch is fixed by updating the app
  or the `ai` clone so they match. The held writes go out by themselves at the first good read.
