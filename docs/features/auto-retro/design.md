# Auto retro

**Contents**

- **Intent** — why a closed or cleared conversation gets a retro of its own.
- **Flow** — from the user's close or `/clear` to the retro row closing itself.
- **The queue** — which closes, clears, compactions and asks queue a retro, one run at a time, and what survives a
  restart.
- **The batch** — when queued retros launch: every item, asks included, together before the scheduled retro, held
  while it is paused or missing.
- **The request file** — the JSON each launch hands the strategy's command: each session's range, trigger, note and
  mailbox messages.
- **The run log** — `runs.jsonl`, each launched run's sessions, the trigger that queued each and whether it was
  asked, kept past the run.
- **The Retro section** — where a retro row shows and how it looks.
- **Unattended sessions** — how a launched row runs with nobody to answer it.
- **Done** — when a retro row counts as finished.
- **Decisions** — the choices a later change would otherwise reopen.

## Intent

The `wigley:retro` skill's analysis — digest, analysts, ledger, drafts — is the slow part of a retro. The user wants it
done before they ask, so a manual `/wigley:retro` only reports and asks. The `auto-retro` plugin queues a background
retro for each conversation the user ends — by closing its row or by a `/clear` — and runs the queue as one batch per profile `batchLeadMinutes` (an hour by default) before the scheduled retro, shows
it running where the user can see it, and closes it when it is done. One run per profile per day, not one per session,
pays the retro's start-up once (`The batch`). A `/clear` ends a conversation as surely as a close, so its retro queues at the
clear, not when the row finally closes. The user never has to touch it. The skill's side of the split is its `auto <session ids>` mode
(`plugins/wigley/skills/retro/SKILL.md` § Modes in wigley-ai-marketplace).

A manager session never closes or clears, so close and clear alone never reach it. A manager's compaction queues a retro of the stretch since its last retro, the manager asks for one when the
user corrects or directs it, and a worker's retro also reads its manager's side for that worker. The strategy's ledger
keeps how far each session was analyzed, so each trigger only says "up to here".

## Flow

```
user closes a row ──► chat.sessionClosed (reason user, sent true) ◄── joins ── managers.workerClosed
user runs /clear  ──► chat.sessionCleared (sent true)
manager compacts  ──► chat.agentEvent compactionEnded (live, done)
manager asks      ──► run_command auto-retro.retroNow { note }
                          │
                          ▼
              auto-retro queue (plugin data) ──► one run at a time
                          │   every item, asked ones with their notes: one run per profile, once the batch is
                          │   due, never while held
                          │   (scheduling.state: the scheduled retro's next occurrence − batchLeadMinutes)
                          │
                          ▼
   request file <plugin data>/requests/<id>.json ◄── mailbox messagesOf
                          │
                          ▼
   chat.launch({ projectDir: <strategy folder>, profile, unattended: true,
                 message: <strategy command, {sessions} = every batched host id, {request} = path> })
                          │
                          ▼
   run log <plugin data>/runs.jsonl ◄── one line: the run's host id, each session's trigger
                          │
                          ▼
     retro row in the Retro section ── turn ends, nothing running ──►
                          │
                          ▼
              chat.close(rowId, 'finished') ──► next queued item
```

## The queue

- **What queues.** Two events, each for a row that is not a retro row — one this plugin did not launch, and whose first
  message does not open with an installed retro strategy's command text before `{sessions}` — and only the endings
  the picked strategy's `on` lists.
  - A `chat.sessionClosed` with reason `user` and `sent` true. Every other reason — a failed start,
    `closeSessionsIn`, `finished` — and a quit queue nothing.
  - A `chat.sessionCleared` with `sent` true: the conversation the clear ended. A clear of a conversation that sent
    nothing queues nothing.
  - `managerCompaction`, a live `chat.agentEvent` `compactionEnded` that
    finished, for a row `managers.everyRow` lists as a manager. Its `until` is the compaction's time. Every other row's
    compaction queues nothing.
  - `asked`, the `auto-retro.retroNow` command with `{ note: string }`, run through `run_command` by any session that
    has a profile, on the user's direct word: a correction, or directing language. It refuses with no calling session,
    no host session id yet, an empty or multi-line note, no profile, no picked strategy, a strategy whose `on` lacks
    `asked`, or a retro row. It queues a retro of the calling session up to now, which waits for the batch like any
    other item; the note, one line of what the user said, rides in the request file. The analyst reads the saved
    transcript up to the ask's time, so the wait loses nothing of the moment.

  A worker's close joins its manager. The managers plugin fires
  `managers.workerClosed { workerRowId, managerRowId, managerTitle }` before it unlinks a closing worker, whether the
  user closed it or its manager did through `sessions.closeSession`. The worker's queue item then carries its
  manager, its request entry holds the mailbox messages the worker sent or was sent, and the digest shows its forms as the manager
  passed them on. The manager's own transcript is left to its stretch retros.

  The first-message check covers a retro row the queue lost — `queue.json` unread at start, or a row dropped by the
  restore wait or a gone profile — so its close or clear queues no retro of a retro session. A terminal session never
  closes in the app; the next manual retro's backfill finds it. The self-test queues nothing, so its scripts' closes
  and clears launch no retro; a drive run queues as the app does.
- **What a run gets.** One host session id — the closed row's current one, or the id a clear ended — with the row's
  profile and title. Each conversation is its own queue item, so a row cleared twice and then closed queues three
  retros, each at the moment its conversation ended.
- **A queued host's later stretch coalesces.** A compaction or ask for a host that already has a queued
  `managerCompaction` or `asked` item merges into it rather than adding a second: its `until` moves later, the notes
  join in arrival order, and the trigger reads `asked` when either side was. A close or clear of that host turns the
  item into a close or clear item, which keeps the notes and the item's `asked` mark. Other items stay one per ended conversation, so a host can have several queued.
- **One at a time.** The ledger and its commits in `~/wigley-agents` take one writer, and two Opus retros at once spend
  the plan for nothing. The skill's ledger lock also keeps a manual run and a background run apart; an `auto` run takes
  it only around its ledger writes, after its analysis.
- **When it launches** is The batch, below: an item waits in the queue until then.
- **Removing a read retro.** A manual retro may read a queued conversation before its batch. The app keeps the queue in
  memory and rewrites `queue.json`, so an outside edit of the file is lost; `auto-retro.removeQueued` drops such items
  while the app runs. Its `entries` is a string holding a non-empty JSON array of `{ "hostId", "until" }`, `until` null
  for an item with none. It removes a queued item only when `hostId` is one of its host ids and `until` is exactly its
  own, so an item that took in newer text since the list was made stays. It leaves `running`, `launched` and `served` to
  the queue's own steps, and a held batch still launches nothing. It logs the count removed, the count of entries not
  queued as named, and each removed item's host id, `until` and title. It throws, changing nothing, for any other text,
  when `queue.json` was not read at start, and in the self-test. It also throws when the part stopped before the removal
  ran, and when `queue.json` was not written: the items have then left the queue in memory, not the file, and running the
  command again writes it.
- **On disk.** The queue, the running retro and every retro the plugin launched live in `queue.json` in the plugin's
  data: `queued` items, `launched` (the host ids of every open retro row), `running: { items, hostSessionId }` (the
  host id of the batch's row, null until its launch resolves) and `served`. An item keeps its `trigger`, `until`,
  `note`, `manager`, `asked` and `batched` (set once a due batch takes it) until its run launches, an asked item's
  note included. Each item is keyed by its host session id: a restored row comes back under a new row id when another session holds
  its saved one, and only the host id always survives a restart. A close just before a quit runs on the next start;
  a retro row restored at start is still known as one, so closing it queues nothing. A running row that is gone at
  start (its profile was removed) is dropped and the next item launches.

## The batch

The user wants the retros batched, not run at each close: the queue runs an hour before the scheduled retro session, so
the daily run finds every closed session already analyzed.

- **Asked retros batch too.** An `asked` item waits for its profile's batch with every other item and runs in it with
  its note. The analyst reads the saved transcript up to the item's `until`, which a later ask, compaction, close or
  clear of that host moves on, so it needs no fresh context, and the run
  shares its start-up cost with the rest of the batch.
- **The scheduled retro** is the scheduled task (`scheduling.state`) whose prompt, trimmed, is the picked strategy's
  command up to its first space (`/wigley:retro` for `/wigley:retro auto {sessions} --request {request}`). Of several, an
  active one wins over a paused one, then the soonest next run, then the lowest id.
- **Held.** With no such task, or with it paused, the batch is held: every item, asked ones included, stays queued, and
  `retro batch held: <reason>` is logged once per reason while an item waits. The reasons are `no scheduled task runs
  <word>` (`<word>` is the strategy command's first word), `the scheduled retro "<name>" is paused` and `the
  scheduled retro "<name>" has no next run`. Pausing the scheduled retro pauses the batch; once it is resumed, the held
  items run at once, since their batch time has passed. A batch that never runs loses nothing: the queue survives
  restarts, and the daily run's backfill catches any session the batch never ran.
- **Due.** `queue.json` keeps `served` (ISO 8601 UTC), the occurrence of the scheduled retro the last batch served. An occurrence's
  batch time is `batchLeadMinutes` minutes before it (the setting, 60 by default; label `Batch lead minutes`). The first time the queue finds the scheduled
  retro, held or not, `served` starts at the task's latest occurrence whose batch time has passed (none within 31
  days: now). The batch is due when an occurrence after `served` has a batch time that has passed, and it then serves
  the latest such occurrence `O`, so missed occurrences collapse into one batch. Once it is due and no run is going,
  the queue marks every queued item `batched`, launches the first profile's batch and marks `O` served in the same
  step; the other profiles' batched items launch one run after another while the batch waits for its next
  occurrence. An item queued after that launch, a close of a session whose ask the batch is analyzing included, waits
  for the next occurrence's batch time, so no session is retro'd twice in one day. A due batch with nothing queued
  marks `O` served at once. A held batch launches nothing, batched items included. A batch time passed while the app was closed is due at the next start; one passed while the task was paused
  is due once it is resumed. A timer wakes the queue at the next batch time, and every change of `scheduling.state` or
  of the settings checks again.
- **One run per profile.** A batch is every batched item of the first batched item's profile, oldest first: the run
  reads its transcripts from that profile's config folder. Each profile's batch is its own run, one after another.
- **The batch's row** is titled `Retro: <n> sessions`, or by its one session's title when it holds one. Its request
  file holds one entry per batched host id.
- **The Retro header** still shows the queued count alone: the user chose not to show the batch time.

## The request file

Each launch writes one JSON file, `<plugin data>/requests/<id>.json`, named by its first session's host id, with one
`sessions` entry per batched host id, and
the strategy's command names it through the `{request}` placeholder, beside `{sessions}`, which keeps plain host ids.
The file is deleted on every path: when the retro run closes, when its launch fails, when its item is dropped, and by
the sweep at start of every file no queued or running item keeps. The shape is the app's own:

```json
{
  "version": 1,
  "sessions": [
    {
      "hostId": "<host session id>",
      "until": "<ISO 8601 UTC>",
      "trigger": "close | clear | managerCompaction | asked",
      "note": "<one line> | null",
      "manager": { "hostId": "<manager host id>", "title": "<row title>" },
      "messages": [
        { "id": 5772, "at": "<ISO 8601 UTC>", "from": "<title> | app:<plugin>", "fromRow": "<row id> | null",
          "fromAgent": "<subagent id> | null", "to": ["<title>"], "toRows": ["<row id>"], "copy": false,
          "kind": "<kind>", "subject": "<first line>", "body": "<markdown>", "important": false,
          "replyTo": "<id> | null", "forwardOf": "<id> | null", "refs": [{ "type": "file", "value": "<path>" }],
          "data": "<event record> | null",
          "receipts": [{ "row": "<row id>", "state": "delivered", "at": "<ISO 8601 UTC>", "turn": 3,
                        "copy": false, "reason": null }] }
      ]
    }
  ]
}
```

- `until` is null for a close or a clear: the transcript's end; a `managerCompaction` or `asked` entry carries its time. The start is never sent; the strategy's ledger keeps
  where its last retro of the session stopped.
- `note` is the `asked` command's note, null otherwise.
- `manager` is null unless the session was a worker when it closed.
- `messages` holds every mailbox message at or before `until` (the close time for a close or clear) that the
  session's row sent or was sent, a manager's copies of its workers' exchanges included (`copy` true), oldest first,
  from the mailbox's main export `messagesOf(rowId, until)` (`docs/features/mailbox/design.md` § Exports). `from` is
  the sender's session title at send time, or `app:<plugin>` for an app event; `fromRow` is an agent sender's row id (null
  for an app event), and `fromAgent` its subagent id (null for a main agent's send and an app event). `to` holds the recipients'
  titles at send time (the message's `toTitles`), and `toRows` their row ids. `data` is an app
  event's typed record. `receipts` are every state change of the message for each recipient, in log order. No message
  carries the user's word, so the file has no `fromUser` field.
- The version stays 1: the message fields only grew, and `fromUser`, the one field dropped, reads as false when
  absent, so a digest of either side of the change reads the file.

## The run log

The request file goes with its run, so `runs.jsonl` in the plugin data keeps what each run analyzed: one JSON line,
appended once the launch's row has its host id. It is what measures the batching's saving: a run's cost comes from
its retro row's transcript, found by `retroHostId`, and the triggers say which retros it shared that cost between.
`asked` counts an ask whose session a close or clear ended before the batch, which then carries that trigger.
A failed append logs `retro run <host id> not recorded: <error>` and the run goes on.

```json
{ "at": "<launch, ISO 8601 UTC>", "retroHostId": "<retro row's host session id>", "profile": "<profile>",
  "sessions": [{ "hostId": "<host session id>", "trigger": "close | clear | managerCompaction | asked",
                  "asked": true | false }] }
```

A launch that fails, or whose row is gone before it has a host id, writes no line. The file is never pruned.

## Dependency on mailbox

The request file reads the mailbox, so `auto-retro` depends on `mailbox` (manifest `dependsOn.main`): while
`auto-retro` is on, the mailbox's switch is locked on, and a mailbox reload restarts `auto-retro`.

## The Retro section

The sessions plugin draws its side bar as sections: Favorites, Recent, and every section a plugin registers through
the sessions page export `addSection`. `auto-retro` registers Retro, always last, which claims the rows it launched
and every row whose first message is a retro command. A plugin's section shows only while it claims a row: while a retro row is open, and not while retros wait queued.

- Rows sit flat, with no project groups: every retro runs in the picked strategy's `folder` (the user's
  `wigley` plugin names `~/wigley-agents`), the clone that holds the ledger.
- A row's title is the title of the session it analyzes, or `Retro: <n> sessions` for a batch of several, and the sessions layout draws a claimed row muted, with a
  dashed accent edge, so it reads apart from the user's own sessions.
- The header counts the retros still queued (`2 queued`), drawn through the auto-retro layout.
- A click opens the row's Chat tab, to watch the run.

## Unattended sessions

`launch` takes `unattended: true` for a session nobody will answer. Chat keeps the flag with the row, across a relaunch
too, and answers each permission prompt in that row with a deny at once, naming the reason, so the agent works around
it rather than waiting. The session keeps the harness's default permission mode. The flag is harness-neutral: it lives
in chat, not in the Claude adapter.

## Done

A retro row is done when its main turn has ended and no subagent or task still runs: chat's `chat.session` slot reads
`activity` idle, `background` 0 and no compaction, after its first turn started. `chat.turnFinished` alone fires while
the analysts still run. A process that ended (clean or crash) after its first turn started is done too. A restored row
counts as started once its history holds an agent entry (a reply, thinking or a tool call): chat opens a restored row
with no entries and reads its transcript only later, so the plugin asks chat's `loadHistory` for it once, and reads
the entries after that read. Chat owns when a history turns readable, so the call resolves only once chat has read
it: it waits for chat's restore to end and the row's attach, and through a harness wait, a missing harness or
profile, or a session host that refused its list (not started, a reply timeout, a dropped link: transient, and
likeliest right at app start), reading as soon as that cause clears. Until then the row is busy. The transcript holds
the turns run while the app was closed, so a retro that finished then reads done.

One cause never clears in this app: the row's process runs in another app version. Chat resolves `unreadable` with
the reason, and the row stays open and busy, never closed under a guess.
When it is the running retro, the queue drops the run, as for a row that did not come back, logging `dropped retro
<host id>: its history cannot be read (<reason>); row <row id> left open`, and the next queued item launches; any
other such row logs `retro <row id> left open: its history cannot be read (<reason>)`. The user closes it by hand,
which queues no retro. Each claim's call carries its own token, so a call from an earlier claim of the same row id
acts on nothing.

A retro row that never ran its first turn is lost, for one of two causes: its process exited before any turn
(`chat.processEnded` for the row's current host id, recorded at the emit so an exit before the launch resolves still
counts, and an older host's exit after a `/clear` does not), or it is a restored row resting once its history was read
with no agent entry in it. A launched row waiting for its process to attach or for its first turn is not lost, and nor
is a restored row while chat's restore runs or its history is unread. A lost row logs `retro <row id> ended before its
first turn; closing it` and closes with `close(rowId, 'start-failed')`, which queues no retro; its close then logs
`retro <row id> closed before done; <host ids> not analyzed`, and the next queued item launches. A lost retro is not
launched again, since a launch that ends before its first turn would likely end the same way; the user reruns it by
hand.

A short settle wait (the `settleSeconds` setting, 5 s by default) comes before either close, and the state is read
again when it ends: it keeps a task that ends and wakes the agent from closing the row under a new turn, and a
re-attach's first idle read from closing a row that is about to start. A retro row raises no Turn finished mark. A
running retro whose row does not come back within 30 s of a start is dropped, and the next queued item launches.

The user can still cancel a running retro: closing its row before it is done ends the run, logs `retro <row id>
closed before done; <host ids> not analyzed`, and launches the next queued item. The closed session goes unanalyzed
until the next manual `/wigley:retro`'s backfill catches it up.

On done the plugin calls chat's `close(rowId, 'finished')`. A `finished` close stays out of Recently closed and the
stash, which take `user` closes only, and queues no retro. A run that failed still closes: it never marked its
sessions seen, so the next manual retro's backfill analyzes them and its report says so.

## Decisions

- **A visible row, not a headless process.** The user wants to see the work happening without touching it. A row
  reuses chat's launch, its transcript view and its done signals; a headless one-shot would need its own process path
  and a status surface.
- **A section registration, not a special case in sessions.** Favorites and Recent were a closed list; any plugin
  that owns rows can now give them a section.
- **No on/off setting.** `plugins.disabled` switches the plugin off. `settleSeconds` exists so a live check can
  hold a row open.
- **A retro row is known by its first message too.** `launched` alone loses a row when `queue.json` fails to load, a
  quit lands in the instant after a launch, or the restore wait or a gone profile drops the run; that row's close
  would then queue a retro of a retro session. Such a row is claimed into Retro at start and closed once it reads
  done, as a launched one is.
- **Deny, not allow, in an unattended row.** An allowed prompt would let an unwatched run do what the user's rules hold
  back; a denied one costs at most a retro that stops short, which the next manual run catches up.
- **The closed session's profile.** Its config folder holds the transcript, and `digest.py` reads
  `$CLAUDE_CONFIG_DIR/projects`.
- **A retro queued at the clear, not at the close.** The user treats a `/clear` as the end of a conversation. Holding its id
  until the row closed left long-lived rows' conversations unanalyzed for days, and lost them when the last
  conversation before the close sent nothing.
- **One request file per launch, not a richer `{sessions}` grammar** `{sessions}` keeps
  plain host ids, so the strategy's command line keeps its grammar; every range detail rides in the JSON file
  `{request}` names. The strategy reads no app data folder beyond that file.
- **Compaction retros for managers only** A manager never closes or clears, so its
  compaction is the only point where a stretch of it ends. Every other session keeps close and clear, which now cover
  only what no earlier retro of it covered.
- **An old `queue.json` still parses** The new item fields are optional, so a queue an
  earlier build wrote is never dropped. A running entry an earlier build wrote with one `item` reads as a batch of
  that item, and a missing `served` reads as null.
- **Batched before the scheduled retro, not run at each close** R46.7 counted 342 auto-retros a week at a median
  $1.71, most of it each run's start-up. One run per profile per day pays it once. Asked retros batch too: 34 of 38
  finished runs from 2026-12-17 to 12-19 read one session, most of them asks, and the analyst reads a saved
  transcript, so running one at once bought no fresher read for its own start-up cost (about $145 a week).
- **Held while the scheduled retro is paused** The user's word: pausing the scheduled retro pauses the retros it would
  analyze, and they run once it is resumed.
- **The batch's split is the strategy's** The app sends every batched host id in one launch; the `wigley` retro
  strategy splits their digests into analyst batches by size, as its daily backfill does.
