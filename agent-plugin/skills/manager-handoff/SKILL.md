---
name: manager-handoff
description: 'Handing a manager session''s domains and workers to a new manager session, on another profile or as a fresh restart on the same one, or one of its domains to a new manager of its own, so nothing is lost and nothing is re-asked of the user. Use when a session starts with `Take over as manager from …` or `Take over the domain "<domain>" as manager from …`; when the user tells a manager to hand off its work to a new manager it starts ("handoff your work to a new manager that you start"), move to another profile, or start fresh in a new session, and when the user asks a manager to restart or reload (the app''s `/restart` may be all that is needed); when the user asks to move one of a manager''s domains to a new manager ("move the `<domain>` domain to a new manager"); or when the user tells a session to take over another manager''s work or domain ("handoff that other manager''s work to yourself, you are the new manager of that domain").'
---

**Contents**

- **Intent** — the successor carries on as if it had always been the manager.
- **How a handoff starts** — the user's three plain-speech routes, and which section each one runs.
- **What moves and how** — the stores that carry a manager's memory, and the app commands.
- **Handing over** — the old manager's steps, ending in it starting its successor.
- **Taking over** — the successor's steps, from finding the old manager to the first form.
- **Handing over one domain** — moving one of a manager's domains to a new manager, which takes that domain's workers only.
- **A manager still domain pending** — a manager with no domain sets one up before it hands over, and a successor taking over from one sets up its own first.

Every manager owns a domain; a manager whose title no domain charter names is domain pending (the manager rules,
Becoming a manager), and the app refuses to start or attach its workers until its domain is bound and read. A
successor is pending from its start until a domain charter names its title and the app has read it, so each place
below that starts or attaches a worker waits for that.

A manager may own several domains (`decision domain --session` prints one line each). Every step below that runs
`decision domain --session`, `decision show`, `handoff brief`, `decision rebind` or reads a ledger runs it for each of
the old manager's domains, except in § Handing over one domain, which names its one domain.

## Intent

A manager is replaced when its profile cannot run, or reset when it needs a fresh process that loads new plugins,
skills and pinned rules. Either way the user wants the new manager to carry on with every ask, rule, duty, worker
and open question the old one held, and to ask the user nothing the user already answered. A handoff once lost the
user's standing instructions, timed duties, owed relays, each worker's resume point and the asks the old chat held
that no store did. So the old manager writes all of it to the stores before it goes, and the successor reads the
stores, and the old manager's chat, before it acts.

A reset on the same profile is the same handoff: the successor is a new session on the same profile.

## How a handoff starts

The user starts a handoff in plain words; no key or button is involved. There are three routes:

- **To the old manager**: "handoff your work to a new manager that you start", or any ask to hand off, move to
  another profile, or start fresh in a new session. Run § Handing over. When the user asks only to restart or reload
  so the manager picks up new rules, plugins or skills, the app's `/restart` does that in place, keeping the session
  and its workers: tell the user to type `/restart` in this chat, and hand off only when the user still wants a new
  session. Its last step starts the successor with the takeover
  prompt, and the successor runs § Taking over.
- **To a new session the user started**: "handoff that other manager's work to yourself, you are the new manager of
  that domain", naming the domain or the old manager's title. Run § Taking over from step 1, which finds the old
  manager and makes this session a manager. This route works when the old manager cannot run: its profile has no
  tokens, or its row is closed.
- **To the old manager, for one domain**: "move the `<domain>` domain to a new manager", or the user's yes to the
  manager's recommendation of a new manager for a domain that work keeps moving into. Run § Handing over one domain.
  Its last step starts a successor with the one-domain prompt, and the successor runs § Handing over one domain too.

## What moves and how

The memory lives in stores, not in a chat, so a successor on any profile can read it:

- **Standing instructions**: `process` decisions in a domain's decisions ledger, or at `managers` for how managers
  work, each with the user's words verbatim and `--until` when the words carry an end ("for now", "until the
  release"). The app pins one `Standing instructions (<node>)` block per node on the chains of the manager's domains
  at each start.
- **Timed duties**: intake items on the `duty` route, with `--due <time>` or `--when <condition>`. `intake due
  <ledger>` lists the ones due.
- **Owed relays**: intake items on the `relay` route, open until the other manager confirms.
- **Each worker's resume point**: the `--note` on the worker's intake item.
- **Each worker's work**: `handoff worker --from <host session id> [--tree <path>]...` reads it from the worker's
  transcript, saved forms and trees, so it needs no tokens on the worker's profile.
- **Worker rules**: `worker-rules.md` in each domain's folder, kept by `decision worker-rules`. They follow the domain
  through `decision rebind`; no step here copies them.
- **The worker brief**: `worker-brief.md`, shared by every manager, in the `managers` domain's folder, the folder
  that holds the `managers` ledger's `intake.jsonl` (`intake ledgers --json` gives its `path`). A domain's own
  standing brief parts are in its worker rules. Never a temp folder: a temp file does not outlive the machine's cleanup
  and is out of the successor's reach on another machine.

A domain's intake ledger has the domain's name: `<ledger>` below is a domain.

The app keeps a closed manager's record for 30 days: `read_state` `managers.state` has `ended`, keyed by the closed
row's id, each entry `{ title, hostSessionId, profile, answersForms, workers, endedAt }`, `workers`
being the row ids that were its workers. A row that `managers.takeOver` closes leaves no record.

The app's side moves through one command, `managers.takeOver`, which the successor runs through `run_command` with
`arg` `{ "from": "<old manager's row id>", "title": "" }`. `from` is an open manager row or a key of `ended`:

- **Open `from`**: it moves every worker link of `from` to the caller, copies the Answers forms switch, closes `from` as
  the user's close (its retro queues), then sets the caller's title. The links move before the close, so the close
  releases no worker.
- **Ended `from`**: it links to the caller each former worker that is still open, not a manager and linked to no
  manager, copies the record's Answers forms switch, sets the caller's title, and drops the
  `ended` entry. Nothing closes.

The title is `title`, or `from`'s title when `title` is `""`, with whitespace collapsed and trimmed. It has no length
limit. `run_command` replies `Ran managers.takeOver.` and nothing more; the outcome line, with the workers moved or
re-linked, each former worker skipped and why, and the final title, goes only to the app's log, so read the result
from `managers.state`. A refusal is an error reply `managers.takeOver: <reason>` and changes nothing, the `ended`
entry included:

- `run it from a manager's session`
- `"<title>" is a demo session`: the caller or `from` is a demo row
- `this session is not a manager`
- `"<title>" is not a manager`: `from` is neither an open manager row nor an `ended` key
- `a manager cannot take over from itself`
- `the title is empty`

A close or title that fails after the links moved is an error reply too, but the links stay moved and nothing rolls
back: check `managers.state` before you run it again.

## Handing over

Run these when the user asks this manager to hand off or restart, while this session can still run. Do each step in
order; each one writes a store the successor reads.

0. **Domain first.** When `decision domain --session "<your title>"` prints nothing, you are domain pending: set up
   a domain with the user first (§ A manager still domain pending), so steps 1 to 4 have stores to write.
1. **Standing instructions.** Find every standing instruction the user gave this session that has no `process`
   record: a rule for how you work from now on, in a message or a form note. `decision show <domain> --kind process`
   lists the recorded ones. Record each missing one at the level its subject names (the manager rules, Standing
   instructions) with `decision decide <level> --kind process --decider user
   --words "<the user's words, verbatim>" --source "<where they said it>"` and the other required flags, adding
   `--until "<the end, as the user put it>"` when the words carry one.
2. **Duties and relays.** Record each timed duty you hold as `intake add <ledger> --route duty --request "<the duty>"
   --due <time>` or `--when "<condition>"`. Record each relay you owe another manager as a `relay` item. Skip each
   one the ledger already holds.
3. **Worker notes.** For every worker, in progress or not, set its resume point on its intake item before step 5:
   `intake update <ledger> <id> --note "<where it stands, its tree and plan folder, and what it does next>"`.
4. **Worker brief.** Write the brief you give new workers to `worker-brief.md` in the `managers` domain's folder,
   only when it needs a change. Commit it by the rules of the repo that holds that folder.
5. **Start the successor.** Your row id is the value of the environment variable `WIGLEY_SESSION_ROW`. Read your
   host session id from `read_state` `sessions.rows` (key: your row id, field `hostSessionId`), and your profile and
   folder from `read_state` `chat.session` (key: your row id, fields `profile` and `projectDir`). The successor's
   profile is the one the user named, matched to a profile `name` in `read_state` `core.agentHarnesses` (each
   harness's `profiles`); with none named, it is your own profile, a restart. Call `start_session` with `role`
   `manager` (the managers plugin's Role setting, `manager` unless the user changed it), `profile` that profile,
   `folder` your folder, and `prompt` exactly this:

   ```text
   Take over as manager from "<your title>" (row <your row id>, session <your host session id>, profile <your profile>). Run the auri:manager-handoff skill, § Taking over.
   ```

   A session started with the manager role is a manager from its start and no one's worker.

6. Tell the user the successor started and on which profile, and stop work. The successor closes this row when it
   takes over.

When this session cannot run, the user tells a new session to take over instead (How a handoff starts), and the
successor's audit (Taking over, step 4) finds what steps 1 to 4 would have written.

## Taking over

Work through these in order before any other work. Each step reads before it writes, so a step the old manager
already did changes nothing.

1. **Find the old manager.** You need its title, domains, row id, host session id and profile.
   - When your first prompt is `Take over as manager from …`, it names the title, row id, host session id and
     profile. Find the domains with `decision domain --session "<old title>"`, which prints one line per domain: the
     old manager's domains are every line. When it prints nothing, the old manager is domain pending (§ A manager still
     domain pending).
   - Otherwise the user named a domain or the old manager's title. `decision domains` prints one line per domain:
     its name, then its manager session title. Take the line whose name or title the user gave; its title is the old
     title, and every line with that title is one of the old manager's domains. A title the user gave that no line
     holds belongs to a domain pending manager. Then look in `read_state`
     `managers.state`:
     - **Open row**: an entry under `managers` whose row shows the old title in `read_state` `sessions.rows` (its
       `titles.user`, else `titles.agent`, else `titles.firstMessage`). Its key is the row id, its `hostSessionId`
       in `sessions.rows` the host session id, and its `profile` in `read_state` `chat.session` the profile.
     - **Ended record**: an entry under `ended` whose `title` is the old title. Its key is the row id, and
       `hostSessionId` and `profile` come from the record.
     - **No record**: neither exists, because the row closed over 30 days ago or ran on another machine. Find its host
       session id with `transcript-search --title "<old title>" --days <days since it last ran>`, which misses a title
       the user set in the app; else `transcript-search --command "intake .* <domain>" --days <…>` for one of its
       domains, taking the newest session that ran the domain's ledger as its manager. When no one session fits, ask the
       user which it was. The profile transcript-search prints is a config folder's name: the old profile is the profile
       in `read_state` `core.agentHarnesses` (each harness's `profiles`) whose `configDir` ends in that folder.
2. **Become a manager.** Your row id is the value of `WIGLEY_SESSION_ROW`. When `read_state` `managers.state` has no
   entry for it under `managers`, run `run_command` with command `managers.toggleManager` and no `session`: it tags
   your own row. The app then sends you the manager rules as a note, in this turn or your next; follow them from
   there. A connected session has no role and is refused: tell the user to start the session from the app. A session
   the takeover prompt started is a manager already. Either way you are domain pending until a domain charter names
   your title and the app has read it (step 6); the manager rules' domain-pending note and § Setting up a domain send you here instead of to a
   form. Pending refuses `start_session` of a worker, so step 5 starts a New worker only after step 6.
3. **Read the brief.** Run `handoff brief <domain>… --from <old host session id>`, naming every domain of step 1, and
   keep its output, one set of sections per domain: the charter, standing instructions, decisions in force, duties,
   relays, open items with owners and notes, the worker brief's path, research cards, the old manager's user messages
   and form answers, and its open forms. It reads stores and
   transcripts only, so it works when the old manager cannot run.
4. **Audit the asks.** Check each of the old manager's user messages and form answers against the intake ledgers
   (`intake show <ledger>` for each domain). Add each ask no item tracks, by Intake in the manager rules, to the ledger
   of the domain its subject belongs to. Record each standing instruction with no `process` record, as Handing over
   step 1 does. A store the old manager could not flush is
   rebuilt here.
5. **Each worker.** Every worker of the old manager, in progress or not, is handed off. Its workers are the rows linked
   to the old row in `read_state` `managers.state` (`workers` maps each worker row id to its manager's row id); for an
   ended record they are its `workers`, which step 6 drops, so keep the list; with no record, take them from the owners
   in the brief's open items and from the board (the board plugin's `read_board` tool). Capture each one first: run
   `handoff worker --from <worker's host session id> --tree <its folder> [--tree <its worktree>]`. The host session id
   is the worker's `hostSessionId` in `read_state` `sessions.rows`; its folder is `projectDir` in `read_state`
   `chat.session`, and its worktrees are the `worktrees` names there and in its result messages. The output holds its
   original brief, its messages and form answers, its open forms, each tree's branch, ahead and behind counts,
   uncommitted files and unpushed commits, its plan folders with ticked and total boxes, and its last reply. Its
   resume note is the `--note` on its intake item. Then pick, for each worker:
   - **Revive** when the worker's profile can still run and your profile is the old manager's (a restart). Keep its
     session: step 6 re-links it, and a `send_message` of kind `handoff` after that resumes it from its note.
   - **New** when your profile differs from the old manager's, or the worker's profile cannot run (the user said so,
     or a nudge fails with a sign-in or usage-limit error). After step 6 binds your domains and the app has read them,
     call `start_session` on your own profile, in the worker's folder, with a prompt built from the capture: its original brief, then `You take over from worker "<title>" (row
     <row id>, session <host session id>).`, then the tree, branch and plan folder to continue in, and the step to
     resume:
     - in its interview: re-ask its open forms
     - plan ready: hand the plan off as its workflow does
     - in make: run its workflow's make step on the plan folder, which resumes from the ticked boxes

     Once the new worker runs, close the old worker row with `sessions.closeSession` (Closing a worker in the
     manager rules). The close needs no tokens on the old profile, and it cancels the old worker's open forms, which
     the new worker re-asks.

   Each pick is yours: show it as a Decided notice in your first form (step 7), naming the worker and why.

6. **Take over the app state.** With a new title the user chose, first run `decision rebind <domain> --manager
   "<new title>"` for each domain, so the domains follow the new title; worker rules and standing instructions follow
   them. Then:
   - **Open row or ended record**: run `run_command` with command `managers.takeOver` and `arg` `{ "from": "<old row
     id>", "title": "<new title, or empty to keep the old one>" }`. It works whether or not the old manager can run,
     since the app does every step itself. Check it with `read_state` `managers.state`: no entry for the old row
     under `managers` or `ended`, and the workers under yours. From an ended record the app skips a former worker
     whose row is closed, that is a manager now, or that another manager holds. A closed one you revived needs a
     new worker by step 5's New pick. Leave one that is a manager or another manager's worker, and name it in your
     first form: ask whether to take it with `managers.attach`, recommending to leave it with its manager.
   - **No record** (step 1's transcript-search case): set a title within the limit the `set_session_title` tool
     names, the old title when it fits, with that tool, then run `decision rebind <domain> --manager "<that title>"`
     for each domain. Wait until `read_state` slot `managers.domainPending` no longer lists your row, since the app
     refuses an attach to a pending manager, then link each revived worker with `run_command` command
     `managers.attach`, `session` the worker's row id and `arg` your row id. In your first form, ask the user whether
     the old manager answered forms; on yes, run `run_command` command `managers.toggleAnswers` with no `session`.

   Once your row's title is the one the charters name, the app reads them within seconds. Wait until `read_state` slot
   `managers.domainPending` no longer lists your row, then start each New worker of step 5: the launch gate refuses
   a pending manager's workers.

7. **First form.** Re-ask, in one form, every question of the old manager's open forms the brief lists, with its
   recommendation, and every approval the old manager owed a worker. Add each worker's revive or new pick from
   step 5 as a Decided notice. Then send each revived worker a `send_message` (a `handoff`) to resume. Approvals given
   in the old manager's forms cannot be forwarded from your session, so ask for each again with an `approves` choice.
8. **Duties.** Run `intake due <ledger>` for each domain and do each duty that is due.

Then manage as usual. Name each re-asked item's card in the form's `cards` field: the app marks a card an open form
names as waiting on the user, and `intake` refuses a manager's `--waits`. Close the duties you did. The app
pins the standing instructions of your domains' chains from your next fresh start, once your row's title is the
one the domains' charters name; until then the brief's Standing instructions sections hold them.

## Handing over one domain

The user moves one of a manager's several domains to a new manager, or agrees to the old manager's recommendation of
one for a domain that work keeps moving into (the manager rules, Intake). The old manager keeps its row, its other
domains and their workers. For example, the `auri-engine` domain, split out of the Managers manager.

**The old manager** writes that domain's stores: Handing over steps 1 to 3 for that domain only. It skips step 4, the
worker brief, because the brief is shared at `managers` and the old manager keeps it; a domain's own standing brief
parts are in its worker rules. Then it starts the successor as step 5 does, with `start_session` (role `manager`),
and this `prompt`, and tells the user as step 6 does:

```text
Take over the domain "<domain>" as manager from "<your title>" (row <your row id>, session <your host session id>, profile <your profile>). Run the auri:manager-handoff skill, § Handing over one domain.
```

**The new manager** runs § Taking over for its one domain only, step by step:

1. **Find the old manager.** The prompt names the old title, row id, host session id and profile, and the domain.
   Skip `decision domain --session` and `decision domains`.
2. **Become a manager.** As in Taking over.
3. **Read the brief.** `handoff brief <domain> --from <old host session id>`.
4. **Audit the asks.** Audit only the old manager's messages and form answers whose subject belongs to this domain;
   skip an ask whose subject belongs to another of the old manager's domains. Add each untracked ask to this
   domain's ledger. Record a missing `process` record at this domain.
5. **Each worker.** Capture and pick (revive or new) only the workers whose intake items sit in this domain's
   ledger, each worker linked in step 6.
6. **Take over the app state.** Set your own title first, then run `decision rebind <domain> --manager "<your
   title>"`, then wait until `read_state` slot `managers.domainPending` no longer lists your row, then
   `managers.attach` for each worker of step 5 (`run_command`, `session` the worker's row id, `arg` your row id).
   Start a New worker of step 5 only after that wait. A pending successor's attach is refused. Never run `managers.takeOver`: it moves every worker and closes the old row. The Answers forms
   switch is not copied: the first form asks the user whether this manager answers forms, recommending the old
   manager's setting (`answersForms` in `managers.state`).
7. **First form.** Re-ask only the open forms of the workers you took, and the approvals owed to those workers.
8. **Duties.** Run `intake due <domain>` and do each duty that is due.

## A manager still domain pending

A manager owns a domain (the manager rules, Becoming a manager), so both sections start from one. A manager that has
none yet is domain pending and sets one up first, as the manager rules' § Setting up a domain says.

- **Handing over**: a manager that is domain pending sets up its domain with the user before step 1 (Handing over,
  step 0), so the hand-over always moves stores and the successor's prompt carries no notes.
- **Taking over** from an old manager that had no domain (`decision domain --session "<old title>"` prints nothing:
  it handed over before the domain rule, or cannot run): you are pending too, and this skill is no exemption. Before
  step 3, set up a domain per the manager rules' § Setting up a domain, from its step 2, asking the user in a form of
  its own, and wait
  until `managers.domainPending` no longer lists your row. Then skip step 3, and read the old manager's asks with
  `transcript-recall <old host session id> --all --kind prompts --kind forms`. Audit them as step 4 does, against
  your new ledger: add each ask no item tracks, re-ask each open one in your first form, and record each standing
  instruction the old chat holds with `decision decide <level> --kind process --decider user --words "<the user's
  words, verbatim>" --source "<where they said it>"` and the other required flags. Your title is the one your domain
  names, so run `managers.takeOver` in step 6 with `title` your own current title, not `""`: an empty title would
  give you the old manager's title, which no charter names. Workers come from the takeover in steps 5 and 6, and
  their resume points from `handoff worker`.
