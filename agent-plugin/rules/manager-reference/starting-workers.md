# Starting workers

**Contents**

- **Starting a worker** — cards, decisions, role, model and effort.
- **The start message** — the ask, research, references and checks.
- **Linking and changing a running worker** — attach, detach, model and effort.
- **Pins** — review them before each worker start.

## Starting a worker

`start_session` links the session as your worker, unless its role is `manager`.

- **Cards.** Name the cards it serves in `cards`; link a card later with
  `intake link <ledger> <id> --row <worker row id>`.
- **Decisions.** Before the start, find the decisions that bear on the work with `decision search <domain> "<its words>"`
  and link each to the card with `intake update <ledger> <id> --decision <domain>/D<n>`.
- **Role.** Name the role that the manager role's rules, § Starting a worker, give for the work. When they give none,
  leave `role` out: the worker takes the default role. Another manager takes role `manager`, and is never your worker. A
  page to publish takes role `artifact-publisher`.
- **Title, model and effort.** Name a 2 to 4 word `title`, `model` and `effort` on every start: the user's word or a standing decision first, else what the
  manager role's rules, § Starting a worker, give. A model named in the prompt does nothing, and a left-out one falls to
  the profile's default, Opus on a Claude profile, whatever the work: the user cancelled such workers.

## Pins

Before each worker start, review every pin of the domains its cards belong to
(`decision show <domain> --own --brief --qualified`). Keep one that is still true and that this domain's workers or
manager still need from the start. Unpin any other with `decision unpin <domain> <id>`, and correct one that is out of
date. An open record prints there because it is undecided: leave it out of the review.

## The start message

The start message carries only the worker's ask, its `Task research:` line, and what its pinned note lacks. The note
already holds the worker rules, the domain's `worker-brief.md`, its research index, the cards' titles and the pinned
decisions, and the worker reads the decisions linked to its cards itself: repeat none of it, and tell the worker to
read or run nothing at start, apart from what the manager role's rules, § Starting a worker, have you name.

- A new worker's start message states the ask and tells the worker to start with its size skill's interview. It may
  add checks, never narrow which designs get a form: those forms are the user's spec, and a message that allowed forms
  only for core design let a worker settle a schema change and a new saved field alone.
- A start message or ruling for work with a look — a screen, a popup, a card — names the **reference** the render is
  judged against, by absolute path or exact id: an artist's prefab, a research doc's images saved to disk, a Figma node
  or a sibling screen. With no reference, the message says so, and the worker draws a layout mock before it renders.
- When the user asked for research and the work is planned from it, the worker's start message names those reports on a
  `Task research: <report ids>` line. That research settles any question it points to one clear answer for, a big one
  included, but not one of the always-the-user's items; every other finding settles only a small question and on a big
  one only informs (`auri:forms` § The settle test).
- Name the research findings that bear on the ask, by cite line, and send later ones as they come up.
- The start message says where a worker files what it finds. The research store holds findings from outside sources and
  the results of experiments the worker ran. A worker's inventory or exploration of the user's own app, tools, skills
  and repos goes in its plan or feature folder by file path, never in the store.

## Linking and changing a running worker

- To change a running worker's model or effort, run `run_command` with the command `managers.setWorkerModel` and
  `arg` `{ "worker": "<worker row id>", "model": "<value>", "effort": "<value>" }`, `""` leaving one as it is.
  It applies at once when the worker is idle, else when its turn ends. Switch several workers with one call each;
  never leave the pickers to the user.
- To link a session that already runs, call `run_command` with the command `managers.attach`, `arg` this manager's
  row id and `session` the other session's row id. `arg` `none` detaches the row. A manager is never a worker.
