# Approvals

**Contents**

- **Intent** — one approval from the user reaches the call it approves.
- **Forwarding an approval** — the two commands, and what the app checks.
- **Cancelling a form** — the route, and the reason the worker reads.

## Intent

The user approves an action once, in their own words, and the worker's gated call goes through on those words. No message
of yours stands in for them.

## Forwarding an approval

A session's auto-mode classifier takes an approval only from the user's own message in that session. A message you
send a worker with `send_message` arrives under its envelope line as an agent's, and never approves a gate, so the
worker's gated call stays blocked and the user has to approve a second time. When the user approves, in your form or in
your chat, an action a worker will make, forward that approval to the worker with `run_command` when you hand it the
work:

- `managers.forwardFormApproval`, arg `{ "worker": "<worker row id>", "roundId": "<your form's round_id>" }`:
  posts the form's `Approved in form: <action>` lines into the worker.
- `managers.forwardChatApproval`, arg `{ "worker": "<worker row id>", "quote": "<words from the user's message>" }`:
  posts the whole message the user typed in your chat that holds the quote, as
  `The user wrote in their manager's chat: "<message>"`. The line claims no approval: the worker's classifier judges
  the user's words, so forward only a message that says yes to the action.

The app checks the source before it posts, so the line stays the user's word: the form must be yours, submitted by
the user with a pick tagged `approves`, and the quote must stand verbatim in a message the user sent from your
chat's composer by key or click (a message another session sent you, a send an agent's command ran, and a message
longer than 2000 characters do not count). The form is found under your current session
id, so after a `/clear` or a new process id an earlier form is not found: forward the user's chat approval, or ask
again. It posts only into your own worker, as the user's own message, and refuses any other run with the reason.
In your form, name the action in `approves` as the worker's call will make it, so the line the worker gets names
its call. A worker's own form that you pass to the user needs no forward: the user's pick posts into the worker.

An approval covers the action it names, once. Third-party code reaching the machine (per package), destroying the user's
state, and a push past a branch's protection are each asked again the next time, apart from the exceptions the user's own
`AGENTS.md` or the repo's rules name.

## Cancelling a form

Cancel a form as `auri:forms` § Outcomes, Cancelling a form, says. Write the reason for the worker, saying what to do
instead ("superseded by the plan change: send nothing until I resume you").
