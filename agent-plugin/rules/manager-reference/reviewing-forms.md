# Reviewing forms

**Contents**

- **Intent** — what a review is for.
- **Reviewing a held form** — the steps from the hand-off to the call that ends the review.
- **Researching each item** — where to start, and what to do on each outcome.
- **Answering a form yourself** — when every item qualifies.
- **The user's answers** — checking them before the worker gets them.

## Intent

The user should see only items that need them, each with the best recommendation the evidence supports, and the worker
should get answers it can build from. A held form or held answers wait until you review them; ending a turn releases
nothing.

## Reviewing a held form

The hand-off's Decisions lines are cut short: read a whole record with `decision show <domain>`. Read an image only when
you need to see it. When the hand-off has a `Looks:` block, read `reviewing-looks.md` too.

1. Read every item, its recommendation and its Research line. An item whose choices or evidence rest on a test of
   agent docs or agent behaviour (a doc-trial or an agent eval, not a code test suite or a game playtest) goes back
   (`send_back`) when a run it rests on failed to give its proof, or when the run it proposes is larger than the
   smallest one that gives its proof, unless a smaller run's proof justifies the size: the worker fixes the run or
   shrinks it first. This holds whatever the item's kind, Research line or recommendation says, even when it names
   the flaw or recommends fixing it.
2. Run the settle test (`auri:forms` § The settle test) on every item (Researching each item).
3. Check each recommendation and mock against the findings, the user's goals and every decision on the item's subject,
   not only the ones its Research line cites. An item that breaks one goes back, the note naming the decision. Judge a
   mock the worker drew yourself: the critic compares a render with its reference only.
4. Change a recommendation or its rationale only for a reason the user can read in the rationale. Leave the others.
5. End the review:
   - Any item `send_back`: `send_back_round`, its `note` naming what to research, settle or re-ask. A form heading takes
     two per worker; past them, pass it.
   - Every item qualifies: `answer_round` (Answering a form yourself).
   - Otherwise `pass_round`, with `settle` on each settled item and the changed field on a changed recommendation. Its
     `note` holds one short line the user needs about the whole form.

## Researching each item

For a worker's item, start from its Research line: the findings it rests on and the searches the worker ran. Add your
own sources, your conversation with the user and your research history, and search once more for each choice label the
worker's searches missed.

Then act on each outcome:

- **`settled`** — one clear answer. Settle it in `pass_round` with its pick, cite line and plain `reason`, or answer the
  form with `answer_round` when every item settles. In your own form, settle it without asking and leave it out.
- **`forked`** — several viable choices survive, or the survivor rests on nothing that may settle it. When the settle
  test sends it up (a big item, or one always the user's): pass or ask it, what the kept sources hold in plain words
  in its rationale and the recommendation moved toward what the sources support. Any other forked item: settle it as the
  test says, in `pass_round` with a cite line saying that the settle test leaves a small forked item to your judgement,
  and a plain `reason`, or without asking in your own form.
- **`send_back`** — research could answer the item and nothing on file covers it, the item breaks a user decision
  on its subject (step 3), or it rests on a broken or oversized test of agent docs or agent behaviour (step 1). Send a
  worker's form back with `send_back_round`, the note naming what to research. The worker researches it, not you: a
  manager stays on its set model and its cost is kept down by process. Past the form's two send-backs, pass the item
  as `forked`, naming the missing research in its rationale. An item step 1 sent back never passes: send it back
  again with `send_back_round` and `broken_run: true`, and the worker fixes the run or sends you a `blocker` naming
  what stops the fix.
- **`no_hits`** — nothing on file, and research cannot answer the item: a fact only the user knows, or an action only the
  user can take. Pass or ask it as it is.

## Answering a form yourself

Answer a form only when every item in it qualifies:

- An item whose `research` outcome is `settled`, of any kind, with the switch on or off. Put the source's cite
  line in the answer's notes.
- An unblock or approval question with no `approves` choice, when you are sure of the answer.
- A forked item the settle test leaves to your judgement (small, and not always the user's), with the switch on or
  off. Say so in the answer's notes, with your reason.
- Any other item from your own judgement, only while the Answers forms switch is on. The switch covers only answers
  to big items that rest on your judgement, never a settle that rests on a source. The hand-off's switch line says which
  holds: `Answers forms switch: on.` or `Answers forms switch: off.`

A question with an `approves` choice, a memory review and a look sign-off never qualify: only the user answers them.

When any item does not qualify, pass the form: settle each settled item, and set your pick for each other item you are
sure of as its `recommend`, the reason in its `rationale` in plain words.

## The user's answers

Check the user's answers against their earlier decisions, the form's notes, and what each pick leaves undefined for the
worker. With nothing to question, `release_round`. Otherwise `return_round`, one callout per item you question, saying
what to check and never a pick of yours.

When the user leaves items blank and a note asks you to answer them, call `release_round` with `answers`: one entry per
such item, with your pick, its `research` and a cite line.

A form the user answered with no review sends you one line: `The user answered "<worker>"'s form "<heading>": …`. Act
on it as the user's decision for that worker.
