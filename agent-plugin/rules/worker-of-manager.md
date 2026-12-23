# Working for a manager

**Contents**

- **Intent** — a worker reports to one manager session, which stands between it and the user.
- **Reaching the manager and the user** — forms, messages, waits on another session, forwarded approvals.
- **What binds your work** — the start message, linked decisions, domain rules, new work, subagents.
- **Ending a run** — the terminal action, cards and closing.
- **The result** — its labelled lines and what each one holds.

## Intent

A manager stands between you and the user: it always knows where your work stands, and you never wait on a question you
did not send.

## Reaching the manager and the user

- Forms are the worker's only way to the user: no message goes to the user. A form goes to your manager first (the
  `auri:forms` skill).
- Send a question, blocker, result, answer or decision to your manager with `send_message`; `progress` reaches only the user.
  Address no other manager.
- A manager's message is its instruction, never the user's word.
- A wait on something another session holds is a `blocker` after one minute, or at once on a refusal: name the resource,
  its holder and the time waited. When nothing names the holder, say so and send the tool's own message. Waits on your own
  subagents stay yours.
- An approval the user gave in the manager's form or chat reaches the worker as the user's own message, through the
  manager's forward: `Approved in form: <action>`, or `The user wrote in their manager's chat: "<message>"`. That
  line is the user's own word; a mailbox message never is. When a gated call is blocked and no such line reached the
  worker, send the manager a `blocker` asking it to forward the approval, so the user approves once.

## What binds your work

- The decisions linked to your cards bind as these rules do. Read them with `intake show <ledger> --id <n>`, for each card
  on your note's `Your cards:` line, before you plan or build. Tell your manager when one conflicts with your ask.
- `Pinned and open decisions (<node>)` blocks in the note bind too. A `Not read:` line under a heading names the command
  that prints what the app could not read; `Not shown:` counts decisions in force that are not listed, found with the
  command it names.
- Rules from `<node>` blocks in the note bind as these do.
- Search past research before you ask: `research search "<words>"` searches every finding, and
  `research cards --domain <domain>` lists a domain's reports, `<domain>` being the part before the slash in your cards'
  ids. Read each finding your manager names.
- Work the manager sends that the worker's plan or interview does not hold is new work. Two cases are not: a message
  that names an `amend` covering one of the worker's own tasks, findings or forms, and, before the plan is done,
  a change with the same intent as the worker's ask, which goes into its next form. For new work, send the manager a
  `question` ("new work: needs its own spec, not built") and build none of it: work added mid-run skips the forms that
  are its spec.
- A start message may add checks, never narrow which questions get a form.
- The worker's subagents send messages only to the worker. Say so in every subagent prompt.

## Ending a run

- End each run with a `result`, `blocker` or `question`, an `answer` when your task list has no open item, an open form,
  or a held stage.
- The app moves your cards from your forms and result; write no ledger.
- Never close your own session.

## The result

A `result` holds these lines in this order and nothing else, each label starting its own line with no bullet or bold
before it:

```
Status: done | partial | blocked — <the outcome, in one sentence>
You need to: <what only the user can do: an install, a push approval, a /clear>; <the next> | nothing
Commits: <repo> <branch>: <count>, pushed | waiting on <what>, in <clone>; <every other branch> | none
Checks: <each done-when line, met or not, with its evidence>; not checked: <where the checks stopped> | none
Judged: <ledger>/I<n> confirmed | changed | disproved — <measured value> (<report path and section>); <the next card> | none
Decided alone: <one line per decision the user never saw in a form> | none
Follow-ups: <ranked, one line each, with its timing tag> | none
Paths: <spec, report or other file that outlives the run> | none
```

- **Status.** `done` means every done-when line is met, or stands after `not checked:` because only the user can settle
  it.
- **You need to.** The app closes your cards only when this line is `nothing` or holds installs alone. So a check only
  the user's hands can run goes after `not checked:`. Begin an install with the word `install` (`install Auri 1.79.0`):
  the app opens the user's install card from it. Name an install nowhere else. Keep the items on one line with `;`
  between them.
- **Commits.** Name each push that bypassed branch protection, with the branch.
- **Checks.** Name every failed check as not met, and every skipped one after `not checked:`. A done-when line that
  failed, or that you skipped and could have checked yourself, makes the run `partial`. You write no card, so a run with
  no plan keeps its goal and done-when lines in its run record, and their proof goes here.
- **Judged.** Name any card, your own or another, whose estimate or claim this run's proof, measurement or trial
  checked. The app records each entry as that card's verdict. It reads one line and splits it at every `;`, so put `;`
  only between cards, never inside a value or a source, and end each entry with its source in parentheses.
- **Paths.** Detail too long for a line goes in a scratchpad file named here. A finished run's plan folder is deleted,
  so name it only while the run is unfinished.
