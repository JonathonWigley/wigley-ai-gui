---
name: manager-handoff
description: "Handing a manager session's domain to a new manager session, on another profile or as a fresh restart on the same one, so nothing is lost and nothing is re-asked of the user. Use when a session starts with `Take over as manager from …`, when the user asks a manager to hand off, move to another profile, restart or reload, or when a manager must stop and another must carry on."
---

**Contents**

- **Intent** — the successor carries on as if it had always been the manager.
- **What moves and how** — the stores that carry a manager's memory, and the two app commands.
- **Handing over** — the old manager's steps, when it can still run.
- **Taking over** — the successor's steps, from the brief to the first form.

## Intent

A manager is replaced when its profile cannot run, or reset when it needs a fresh process that loads new plugins,
skills and pinned rules. Either way the user wants the new manager to carry on with every ask, rule, duty, worker
and open question the old one held, and to ask the user nothing the user already answered. A handoff once lost the
user's standing instructions, timed duties, owed relays, each worker's resume point and the asks the old chat held
that no store did. So the old manager writes all of it to the stores before it goes, and the successor reads the
stores, and the old manager's chat, before it acts.

A reset on the same profile is the same handoff: the successor is a new session on the same profile.

## What moves and how

The memory lives in stores, not in a chat, so a successor on any profile can read it:

- **Standing instructions**: `process` decisions in the domain's decisions ledger, each with the user's words
  verbatim and `--until` when the words carry an end ("for now", "until the release"). The app pins them on every
  manager session of the domain at each start.
- **Timed duties**: intake items on the `duty` route, with `--due <time>` or `--when <condition>`. `intake due
  <ledger>` lists the ones due.
- **Owed relays**: intake items on the `relay` route, open until the other manager confirms.
- **Each worker's resume point**: the `--note` on the worker's intake item.
- **Each worker's work**: `handoff worker --from <host session id> [--tree <path>]...` reads it from the worker's
  transcript, saved forms and trees, so it needs no tokens on the worker's profile.
- **The worker brief**: `worker-brief.md` in the domain's folder, the folder that holds the ledger's `intake.jsonl`
  (`intake ledgers --json` gives its `path`). Never a temp folder: a temp file does not outlive the machine's cleanup
  and is out of the successor's reach on another machine.

Two app commands move the app's side:

- `managers.handOff`: the user runs it on a manager row from the command list. A picker lists the app's profiles, the row's
  own first as `restart here`, and the pick starts a manager-role session with the takeover prompt.
- `managers.takeOver`: the successor runs it through `run_command`, `arg` `{ "from": "<old manager's row id>",
  "title": "" }`. It moves every worker link of `from` to the caller, copies the worker rules and the Answers forms
  switch, closes `from` as the user's close (its retro queues), then sets the caller's title to `title`, or to
  `from`'s title when `title` is `""`. The links move before the close, so the close releases no worker.

## Handing over

Run these when the user asks this manager to hand off or restart and this session can still run. Do each step in
order; each one writes a store the successor reads.

1. **Standing instructions.** Find every standing instruction the user gave this session that has no `process`
   record: a rule for how you work from now on, in a message or a form note. `decision show <domain> --kind process`
   lists the recorded ones. Record each missing one with `decision decide <domain> --kind process --decider user
   --words "<the user's words, verbatim>" --source "<where they said it>"` and the other required flags, adding
   `--until "<the end, as the user put it>"` when the words carry one.
2. **Duties and relays.** Record each timed duty you hold as `intake add <ledger> --route duty --request "<the duty>"
   --due <time>` or `--when "<condition>"`. Record each relay you owe another manager as a `relay` item. Skip each
   one the ledger already holds.
3. **Worker notes.** For every worker, in progress or not, set its resume point on its intake item before step 5:
   `intake update <ledger> <id> --note "<where it stands, its tree and plan folder, and what it does next>"`.
4. **Worker brief.** Write the brief you give new workers to `worker-brief.md` in the domain's folder. Commit it by
   the rules of the repo that holds that folder.
5. **Start the successor.** Find your row id and host session id in `read_state` `sessions.rows` (your row has your
   title), and your profile in `read_state` `chat.session` under your row id. Call `start_session` with `role`
   `manager`, `profile` the profile the user chose (your own for a restart), `folder` your folder, and `prompt`
   exactly:

   ```text
   Take over as manager from "<your title>" (row <your row id>, session <your host session id>, profile <your profile>). Run the auri:manager-handoff skill, § Taking over.
   ```

6. Tell the user the successor started, and stop work. The successor closes this row when it takes over.

When this session cannot run, the user starts the successor with `managers.handOff`, and the successor's audit
(Taking over, step 2) finds what steps 1 to 4 would have written.

## Taking over

Your first prompt names the old manager's title, row id, host session id and profile. Work through these in order
before any other work. Each step reads before it writes, so a step the old manager already did changes nothing.

1. **Read the brief.** Find the domain with `decision domain --session "<old title>"`. Run `handoff brief <domain>
   --from <old host session id>` and keep its output: the charter, standing instructions, decisions in force, duties,
   relays, open items with owners and notes, the worker brief's path, research cards, the old manager's user messages
   and form answers, and its open forms.
2. **Audit the asks.** Check each of the old manager's user messages and form answers against the intake ledger
   (`intake show <ledger>`). Add each ask no item tracks, by Intake in the manager rules. Record each standing
   instruction with no `process` record, as Handing over step 1 does. A store the old manager could not flush is
   rebuilt here.
3. **Each worker.** Every worker of the old manager, in progress or not, is handed off. Capture each one first:
   run `handoff worker --from <worker's host session id> --tree <its folder> [--tree <its worktree>]`. The host
   session id is in `read_state` `sessions.rows`; the folder and worktree are on `chatroom_board` and in the worker's
   result posts. The output holds its original brief, its messages and form answers, its open forms, each tree's
   branch, ahead and behind counts, uncommitted files and unpushed commits, its plan folders with ticked and total
   boxes, and its last reply. Its resume note is the `--note` on its intake item. Then pick, for each worker:
   - **Revive** when the worker's profile can still run and the handoff is a restart on the same profile. Keep its
     session: `managers.takeOver` re-links it in step 4, and a `chat.sendTo` after that resumes it from its note.
   - **New** when the profile is switching, or the worker's profile cannot run (the user said so, or a nudge fails
     with a sign-in or usage-limit error). Call `start_session` on your own profile, in the worker's folder, with a
     prompt built from the capture: its original brief, then `You take over from worker "<title>" (row <row id>,
     session <host session id>).`, then the tree, branch and plan folder to continue in, and the step to resume:
     - in its interview: re-ask its open forms
     - plan ready: hand the plan off as its workflow does
     - in make: run its workflow's make step on the plan folder, which resumes from the ticked boxes

     Once the new worker runs, close the old worker row with `sessions.closeSession` (Closing a worker in the
     manager rules). The close needs no tokens on the old profile, and it cancels the old worker's open forms, which
     the new worker re-asks.

   Each pick is yours: show it as a Decided notice in your first form (step 5), naming the worker and why.
4. **Take over the app state.** With a new title the user chose, first run `decision rebind <domain> --manager
   "<new title>"`, so the domain follows the new title. Then run `run_command` with command `managers.takeOver` and
   `arg` `{ "from": "<old row id>", "title": "<new title, or empty to keep the old one>" }`. The reply is `Ran
   managers.takeOver.` Check it with `read_state` `managers.state`: no entry for the old row, and the moved workers
   under yours. When your entry's `workerRules` is empty but the old manager had rules, set them again with
   `set_worker_rules` from the brief.
5. **First form.** Re-ask, in one form, every question of the old manager's open forms the brief lists, with its
   recommendation, and every approval the old manager owed a worker. Add each worker's revive or new pick from
   step 3 as a Decided notice. Then send each revived worker its `chat.sendTo` to resume. Approvals given in the old manager's forms
   cannot be forwarded from your session, so ask for each again with an `approves` choice.
6. **Duties.** Run `intake due <ledger>` and do each duty that is due.

Then manage as usual. Mark each re-asked item `--waits answer` in intake, and close the duties you did.
