---
name: manager-handoff
description: 'Handing a manager session''s domain and workers to a new manager session, on another profile or as a fresh restart on the same one, so nothing is lost and nothing is re-asked of the user. Use when a session starts with `Take over as manager from …`; when the user tells a manager to hand off its work to a new manager it starts ("handoff your work to a new manager that you start"), move to another profile, restart or reload; or when the user tells a session to take over another manager''s work or domain ("handoff that other manager''s work to yourself, you are the new manager of that domain").'
---

**Contents**

- **Intent** — the successor carries on as if it had always been the manager.
- **How a handoff starts** — the user's two plain-speech routes, and which section each one runs.
- **What moves and how** — the stores that carry a manager's memory, and the app commands.
- **Handing over** — the old manager's steps, ending in it starting its successor.
- **Taking over** — the successor's steps, from finding the old manager to the first form.

## Intent

A manager is replaced when its profile cannot run, or reset when it needs a fresh process that loads new plugins,
skills and pinned rules. Either way the user wants the new manager to carry on with every ask, rule, duty, worker
and open question the old one held, and to ask the user nothing the user already answered. A handoff once lost the
user's standing instructions, timed duties, owed relays, each worker's resume point and the asks the old chat held
that no store did. So the old manager writes all of it to the stores before it goes, and the successor reads the
stores, and the old manager's chat, before it acts.

A reset on the same profile is the same handoff: the successor is a new session on the same profile.

## How a handoff starts

The user starts a handoff in plain words; no key or button is involved. There are two routes:

- **To the old manager**: "handoff your work to a new manager that you start", or any ask to hand off, move to
  another profile, restart or reload. Run § Handing over. Its last step starts the successor with the takeover
  prompt, and the successor runs § Taking over.
- **To a new session the user started**: "handoff that other manager's work to yourself, you are the new manager of
  that domain", naming the domain or the old manager's title. Run § Taking over from step 1, which finds the old
  manager and makes this session a manager. This route works when the old manager cannot run: its profile has no
  tokens, or its row is closed.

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

The domain's intake ledger has the domain's name: `<ledger>` below is the domain.

The app's side moves through one command, `managers.takeOver`, which the successor runs through `run_command` with
`arg` `{ "from": "<old manager's row id>", "title": "" }`. It moves every worker link of `from` to the caller,
copies the worker rules and the Answers forms switch, closes `from` as the user's close (its retro queues), then
sets the caller's title to `title`, or to `from`'s title when `title` is `""`. The links move before the close, so
the close releases no worker. It refuses a caller that is not a manager, and a `from` that is not one, a closed row
included. The app also has `managers.handOff`, which has no key: it launches the same successor from a profile
picker on a manager row, so an agent never runs it.

## Handing over

Run these when the user asks this manager to hand off or restart, while this session can still run. Do each step in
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
5. **Start the successor.** Your row id is the value of the environment variable `WIGLEY_SESSION_ROW`. Read your
   host session id from `read_state` `sessions.rows` (key: your row id, field `hostSessionId`), and your profile and
   folder from `read_state` `chat.session` (key: your row id, fields `profile` and `projectDir`). The successor's
   profile is the one the user named, matched to a profile `name` in `read_state` `core.agentHarnesses` (each
   harness's `profiles`); with none named, it is your own profile, a restart. Call `start_session` with `role`
   `manager` (the managers plugin's Role setting, `manager` unless the user changed it), `profile` that profile,
   `folder` your folder, and `prompt` exactly:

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

1. **Find the old manager.** You need its title, domain, row id, host session id and profile.
   - When your first prompt is `Take over as manager from …`, it names the title, row id, host session id and
     profile. Find the domain with `decision domain --session "<old title>"`.
   - Otherwise the user named a domain or the old manager's title. `decision domains` prints one line per domain:
     its name, then its manager session title. Take the line whose name or title the user gave; its title is the old
     title. In `read_state` `sessions.rows`, the old row is the entry whose shown title is the old title (its
     `titles.user`, else `titles.agent`, else `titles.firstMessage`): its key is the row id and its `hostSessionId`
     the host session id. Its profile is `profile` in `read_state` `chat.session` under that row id.
   - When no row shows the old title, the old row is closed. Find its host session id with `transcript-search
     --title "<old title>"`, else `transcript-search --command "intake .* <domain>"`, and take the newest session
     that ran the domain's ledger as its manager. When no one session fits, ask the user which it was.
2. **Become a manager.** Your row id is the value of `WIGLEY_SESSION_ROW`. When `read_state` `managers.state` has no
   entry for it under `managers`, run `run_command` with command `managers.toggleManager` and no `session`: it tags
   your own row. The app then sends you the manager rules as a note, in this turn or your next; follow them from
   there. A connected session has no role and is refused: tell the user to start the session from the app. A session
   the takeover prompt started is a manager already.
3. **Read the brief.** Run `handoff brief <domain> --from <old host session id>` and keep its output: the charter,
   standing instructions, decisions in force, duties, relays, open items with owners and notes, the worker brief's
   path, research cards, the old manager's user messages and form answers, and its open forms. It reads stores and
   transcripts only, so it works when the old manager cannot run.
4. **Audit the asks.** Check each of the old manager's user messages and form answers against the intake ledger
   (`intake show <ledger>`). Add each ask no item tracks, by Intake in the manager rules. Record each standing
   instruction with no `process` record, as Handing over step 1 does. A store the old manager could not flush is
   rebuilt here.
5. **Each worker.** Every worker of the old manager, in progress or not, is handed off. Its workers are the rows
   linked to the old row in `read_state` `managers.state` (`workers` maps each worker row id to its manager's row
   id); when the old row is closed its links are gone, so take them from the owners in the brief's open items and
   from the chatroom board. Capture each one first: run `handoff worker --from <worker's host session id> --tree <its
   folder> [--tree <its worktree>]`. The host session id is the worker's `hostSessionId` in `read_state`
   `sessions.rows`; its folder is `projectDir` in `read_state` `chat.session`, and its worktrees are on
   `chatroom_board` and in its result posts. The output holds its original brief, its messages and form answers,
   its open forms, each tree's branch, ahead and behind counts, uncommitted files and unpushed commits, its plan
   folders with ticked and total boxes, and its last reply. Its resume note is the `--note` on its intake item.
   Then pick, for each worker:
   - **Revive** when the worker's profile can still run and your profile is the old manager's (a restart). Keep its
     session: step 6 re-links it, and a `chat.sendTo` after that resumes it from its note.
   - **New** when your profile differs from the old manager's, or the worker's profile cannot run (the user said so,
     or a nudge fails with a sign-in or usage-limit error). Call `start_session` on your own profile, in the worker's
     folder, with a prompt built from the capture: its original brief, then `You take over from worker "<title>" (row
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
   "<new title>"`, so the domain follows the new title. Then:
   - **Old row open** (it has an entry under `managers` in `managers.state`): run `run_command` with command
     `managers.takeOver` and `arg` `{ "from": "<old row id>", "title": "<new title, or empty to keep the old one>" }`.
     It works whether or not the old manager can run, since the app closes the row itself. The reply is `Ran
     managers.takeOver.` Check it with `read_state` `managers.state`: no entry for the old row, and the moved workers
     under yours. When your entry's `workerRules` is empty but the old manager had rules, set them again with
     `set_worker_rules` from the brief.
   - **Old row closed**: `managers.takeOver` refuses it, and the close already released its workers and dropped its
     worker rules and switch. Link each revived worker with `run_command` command `managers.attach`, `session` the
     worker's row id and `arg` your row id. Set your title to the old title with `set_session_title`. When the tool
     refuses it (over 30 characters), or your row has a `titles.user` (the user renamed it, and that title shows
     instead), run `decision rebind <domain> --manager "<your shown title>"`. Set the worker rules with `set_worker_rules` from the worker brief and the old manager's
     messages.
7. **First form.** Re-ask, in one form, every question of the old manager's open forms the brief lists, with its
   recommendation, and every approval the old manager owed a worker. Add each worker's revive or new pick from
   step 5 as a Decided notice. Then send each revived worker its `chat.sendTo` to resume. Approvals given in the old
   manager's forms cannot be forwarded from your session, so ask for each again with an `approves` choice.
8. **Duties.** Run `intake due <ledger>` and do each duty that is due.

Then manage as usual. Mark each re-asked item `--waits answer` in intake, and close the duties you did. The app
pins the domain's standing instructions from your next fresh start under the domain's title; until then the brief's
Standing instructions section holds them.
