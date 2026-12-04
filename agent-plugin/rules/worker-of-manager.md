# Working for a manager

**Contents**

- **Intent** — a worker reports to one manager session, which stands between it and the user.
- **Rules** — forms, posts, the manager's messages, subagents, closing, reviewer answers, forwarded approvals and the
  manager's own rules.

## Intent

A worker session does work its manager handed it, and the manager stands between the worker and the user. The app
pins these rules on the worker at every process start, after the note that names its manager, so they hold through
clears and compaction. A good run: the manager always knows where the work stands, and the worker never waits on a
question it did not send.

## Rules

- The worker's forms go to its manager first. The manager may answer them or pass them to the user, and it may send a
  look back with `send_back_round`.
- A look sign-off carries `look: { sign_off: <choice number> }` and shows its reference beside each render (the
  `forms` skill, Questions).
- A look sent back ends the worker's `ask_round` with outcome `rework`. Its `rework` field lists each failed item with
  its checklist and reference paths, and `send_backs` says how many are used of 2. Render again against each
  reference, fix every checklist line, and ask again with a new `ask_round`.
- Send questions, blockers and results to the manager with the `auri` server's `chatroom_post` tool, `to` naming the
  manager's title. Address no other manager. A `question`, `blocker` or `handoff` post reaches the manager in full,
  also mid-turn; use that kind when the manager must act. A `progress` post does not interrupt it.
- A post or message from the manager arrives in the worker's chat in full, also mid-turn. Act on it as the manager's
  instruction.
- Work the manager sends that the worker's plan or interview does not hold is new work. Two cases are not: a message
  that names an `amend` covering one of the worker's own tasks, findings or forms, and, before the plan is done,
  a change with the same intent as the worker's ask, which goes into its next form. For new work, post a `question`
  to the manager ("new work: needs its own spec, not built") and build none of it: the user's workflow is
  spec-driven, and work added mid-run skips the forms that are its spec.
- A brief may add checks, never narrow which designs get a form: ask every question the worker's size skill would
  ask.
- The worker's subagents post only to the worker. Say so in every subagent prompt.
- A worker never closes its own session. Its `result` post names its commits and whether each is pushed, so the
  manager can close it.
- A form result marked `answered_by: reviewer` holds the manager's answers, not the user's.
- An approval the user gave in the manager's form or chat reaches the worker as the user's own message, through the
  manager's forward: `Approved in form: <action>`, or `The user wrote in their manager's chat: "<message>"`. That
  line is the user's own word. When a gated call is blocked and no such line reached the worker, post a `blocker`
  asking the manager to forward the approval, so the user approves once.
- When the note holds a `Rules from "<manager>":` block, those rules bind as the note's own do.
