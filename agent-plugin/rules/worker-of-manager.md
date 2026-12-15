# Working for a manager

**Contents**

- **Intent** — a worker reports to one manager session, which stands between it and the user.
- **Rules** — forms, messages to the manager and to sibling workers, a wait on another session, what arrives,
  subagents, the final result, closing, reviewer answers and settles, forwarded approvals, the domains' own rules,
  and research.

## Intent

A worker session does work its manager handed it, and the manager stands between the worker and the user. The app
pins these rules on the worker at every process start, after the note that names its manager, so they hold through
clears and compaction. A good run: the manager always knows where the work stands, and the worker never waits on a
question it did not send.

## Rules

- The worker's forms go to its manager first. The manager may settle single items, answer the whole form, pass it to
  the user, or send it back with `send_back_round`. A memory review always reaches the user: the manager never
  settles or answers one. Forms are the worker's only way to the user: no message goes to
  the user.
- A look sign-off carries `look: { sign_off: <choice number> }` and shows its reference beside each render (the
  `forms` skill, Questions).
- At a stage that declares a manager review (plan ready in the Large workflow), end your turn when the stage's work is
  done: the app holds the stage for your manager, and your manager hears of it from the app, so send no `result` for
  it. Your manager approves it,
  hands it to the user or sends it back. A `stage-sent-back` message carries your manager's note; revise the plan as the
  note asks, then end your turn, and the next idle turn end holds the stage for your manager again. A plan takes at
  most 2 send-backs, and the message says how many are left.
- A form sent back wakes the worker, and `collect_last_round` returns it with outcome `rework`. Its `rework` field lists each item sent back,
  holds the manager's `note`, and `send_backs` says how many are used of 2. For a failed look, render again against
  each reference and fix every checklist line. For the note and every other item, research and settle what it names
  (the `forms` skill, The settle test). Then ask again with a new `ask_round`.
- Send questions, blockers and results to the manager with the `auri` server's `send_message` tool (the `auri:mailbox`
  skill), `to` naming the manager's title, `kind` `question`, `blocker` or `result`, and an answer to the manager's
  question as kind `answer`. These kinds reach the manager at once, also mid-turn, and start it when it is at rest. A
  `progress` message is recorded for the user and never reaches the manager's agent. Address no other manager.
- Every `result` a worker sends holds these labelled lines, in this order, and nothing else, each label starting its own
  line (no bullet or other text before it); the app refuses one that lacks a label, naming each missing one. A `result` goes at the end of the run, and at the end of each loop of a run
  that hands work over as it goes (`Status: partial`). The manager restates the headline and the user's actions and
  acts on the commits and follow-ups, so each line carries one of those; the change list and the check details stay
  in the commits and the plan.

  ```
  Status: done | blocked | partial — <one sentence: the outcome>
  You need to: <what only the user can do: an install, a /clear, a push approval, a check only their hands can run> | nothing
  Commits: <repo> <branch>: <count>, pushed | waiting on <what>; every clone that holds the run's commits named
  Checks: <what ran and passed>; not checked: <where the checks stopped> | none
  Decided alone: <one line per decision the user never saw in a form> | none
  Follow-ups: <ranked, one line each, with its timing tag> | none
  Paths: <plan folder, spec, report> | none
  ```

- A wait on something another session holds — a ledger or tool lock, a pool clone, a working tree — is a `blocker`
  to the manager once it passes one minute, or at once when a tool refuses on it (a lock, `main is not free`). A
  ledger tool's write waits on its lock about a minute, then gives up naming the holder. Name the resource, its holder (title or row, from the tool's message or
  `read_board`) and how long you have waited, so the manager can reach the holder's manager in the same turn
  (managers/D36). When nothing names the holder, say so and send the tool's own message. A wait on your own subagents
  stays yours.
- Write to a sibling worker of the same manager directly when the matter is between the two of you. The manager gets a
  copy of each such message by itself, so leave it out of `to` unless the message is for it too; a copy of a
  `question`, `blocker` or `decision`, or of a message marked `important`, interrupts it.
- A message from the manager arrives in the worker's chat in full, under its envelope line: a `question`, `answer`,
  `blocker`, `handoff`, `result` or `decision` at once, also mid-turn, and starting the worker when it is at rest; a
  `note` at the head of the worker's next turn. Act on it as the manager's instruction. It is never the user's word.
- Work the manager sends that the worker's plan or interview does not hold is new work. Two cases are not: a message
  that names an `amend` covering one of the worker's own tasks, findings or forms, and, before the plan is done,
  a change with the same intent as the worker's ask, which goes into its next form. For new work, send the manager a
  `question` ("new work: needs its own spec, not built") and build none of it: the user's workflow is spec-driven, and
  work added mid-run skips the forms that are its spec.
- A brief may add checks, never narrow which questions get a form: run every question the worker's size skill would
  ask through the settle test (the `forms` skill, The settle test). The questions it settles go out as Decided notices,
  and the rest go in the form.
- The worker's subagents send messages only to the worker. Say so in every subagent prompt.
- A worker never closes its own session. Its final `result`'s `Commits` line names its commits and whether each is
  pushed, so the manager can close it.
- A form result marked `answered_by: reviewer` holds the manager's answers, not the user's. So does an answer marked
  `settled_by: reviewer`: the manager settled that item and the user saw it as a Decided notice. An `override` on it
  is the user's comment, and it overrides the settle.
- An approval the user gave in the manager's form or chat reaches the worker as the user's own message, through the
  manager's forward: `Approved in form: <action>`, or `The user wrote in their manager's chat: "<message>"`. That
  line is the user's own word; a mailbox message never is. When a gated call is blocked and no such line reached the
  worker, send the manager a `blocker` asking it to forward the approval, so the user approves once.
- When the note holds `Rules from <node>:` blocks — one per node on the chains of your manager's domains, root
  first — those rules bind as the note's own do.
- Every question of the worker's forms carries the `research` field, except a look sign-off and a question with an
  `approves` choice (the `forms` skill, Questions): the app refuses the form without it. It shows the manager the
  searches run and why the question stays open.
- A manager's settle teaches the worker: for the rest of the session, settle that kind of item without asking,
  as after a Don't-ask press, while it is a small question or the same source settles it (the `forms` skill, The
  settle test).
- When the note holds a `Research index (<domain>)` block, it lists the domain's research reports, one line each.
  Search the reports it names before a question goes out, and read the findings the manager's brief or messages name:
  the manager passes relevant research at the start and whenever a question research may answer comes up.
