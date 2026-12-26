# Changelog

Each landing on `main` adds a version heading, `## <version> — <YYYY-MM-DD>`, with the entries that were under
`## Unreleased`. The version is the one `package.json` and both `auri` plugin manifests carry, bumped together. Entries sit under `### Added`, `### Changed`, `### Fixed` or `### Removed`, one line each, saying what
changes for the user.

## Unreleased

## 1.151.0 — 2026-12-26

### Changed

- With the presenter on, the form tool and the forms skill send agents to the presenter's start note for what background a question holds.

## 1.150.0 — 2026-12-26

### Changed

- A manager no longer starts subagents, watches or background commands: the call is refused with a line that sends the job to a worker, so an idle manager has nothing of its own running and `/restart` does not wait on it. Its checks, research and look reviews go to workers.

## 1.149.0 — 2026-12-26

### Added

- An agent is told when its work was held up, for how long and why, on its next tool result or at the start of its next turn: the machine slept, a usage or spend limit, an expired sign-in, a full context window, the network or the provider was out, or the user stopped it.

## 1.148.3 — 2026-12-26

### Fixed

- `/restart` typed in a manager's chat shows its notices also while the manager works on its workers' messages; so do `/restart-all`, `/status` and `/logout`.
- `/restart` typed again while a restart waits shows what it waits on again, or restarts now when nothing keeps the session busy any more, instead of doing nothing.

## 1.148.2 — 2026-12-26

### Fixed

- App update: an update no longer fails because the app is slow to quit. The installer waits up to 2 minutes, then puts the new version in; an app that has hung gets a message saying to force-quit it.
- App update: the button runs the installer of the app's own clone, so a clone that is behind needs a `git pull` before its next update to get this fix.
- The app usually quits in well under a second on macOS, where it took 7 to 20 seconds with sessions open.
- Quitting waits for what was saved just before it: a note, a setting, a doc, a label, a message to a manager or a large message to a session.

## 1.148.1 — 2026-12-26

### Fixed

- With the session's terminal open, every chat key works again once you click out of the terminal: `Enter` sends the message instead of adding a line.
- Clicking a terminal in another pane types into that terminal, not into the pane's chat box.
- `Esc` leaves the terminal even after a form or another tab showed while you were in it, or after you opened it from the Sessions list.
- After you click Restart in the terminal, what you type goes to the new shell.

## 1.148.0 — 2026-12-26

### Changed

- Agents no longer ask before they delete or overwrite the user's own data: the manager rules and the mailbox skill drop it from what needs the user's word.

## 1.147.1 — 2026-12-25

### Fixed

- Docs index: the README is formatted, so `npm run lint` passes again.

## 1.147.0 — 2026-12-25

### Added

- Docs index: every load of a doc is kept in `~/.agents/wigley-docs/loads.db`, also after Claude Code deletes the transcript.
- Docs index: `docs_index.py usage --days <N> --doc-list <file>` prints how many runs loaded each doc, by role, manager area and project.

### Changed

- Docs index: `loads.db` replaces the `loads.json` cache. An existing `loads.json` is imported, then removed.

## 1.146.0 — 2026-12-25

### Added

- A click on a picture in chat, a form, a primer or a doc opens it full size, as an html page's expand control does, and `Esc` closes it. `v` on a chat entry opens its pictures as well.
- A look sign-off counts a live html page as its mock, its render or both, written in the form or named by its file path. The page says which it is in a comment, and one that draws nothing sends the form back. The app keeps a picture of each page for the look critic.

## 1.145.0 — 2026-12-25

### Added

- A plugin's manifest can list the design docs that say how the plugin is meant to work, in `designDocs`. Every built-in plugin does.

## 1.144.0 — 2026-12-25

### Changed

- A manager puts whatever is yours to decide in a form, and answers a question you wrote in a form's note in the follow-up form, or in chat when nothing is left to decide; its intent check prints your own words with what became of each, and checks that guidance meant to last lives in a rule, a skill or a decision; and you see the exact wording of every instruction change before it goes in, apart from a rule for a manager's own area and small fixes, which it lists.

## 1.143.0 — 2026-12-24

### Changed

- Own restart has a switch for worker sessions, `own-restart.workers`, and one for managers, `own-restart.managers`, in place of `own-restart.on`. Both are off by default, and a session whose switch is off is compacted as before. A session that is neither a worker nor a manager is always compacted.
- A manager passes an instruction meant for every manager to Auri, which looks after the managers domain.

### Fixed

- A session keeps the model and effort you set by typing a command, such as `/model`, over a `/restart` and each later start of its agent. A `/model opus[1m]` stays `opus[1m]`.
- A session that restarts itself on a large context no longer moves off its profile's own model, such as `opus[1m]`, to the plain one.
- After a failed restart whose compaction fails too, a message that waited meanwhile no longer puts off the next compaction by a turn.

## 1.142.2 — 2026-12-24

### Fixed

- A manager is no longer told that a worker went silent while a subagent the worker woke with a message still works, or while the worker compacts just before its next turn.
- A subagent that starts again on a message it got while working is shown as running until it ends.

## 1.142.1 — 2026-12-24

### Fixed

- A message sent to a session just before you quit the app no longer reaches it twice after the relaunch.

## 1.142.0 — 2026-12-24

### Added

- An agent can show a page from an html file on this computer by naming its full path in an `html` block, in chat, a form or a doc. It looks and works like a page written in the block, a form keeps its own copy of the page as it was sent, and a file that cannot be shown leaves one line naming it.

## 1.141.7 — 2026-12-23

### Fixed

- A manager's chat no longer shows the replies it wrote to its workers' messages once the chat is loaded again, after an app start, a resume or a restart. Those replies stay in the Messages section, which now keeps them over an app start too.
- A message you send while an agent works no longer disappears from the chat when the chat is loaded again.
- A refused turn, such as a usage limit or an expired sign-in, reads as an error once the chat is loaded again, not as the agent's own reply.
- The sample Build workflow the self-test and demo use counts only real review rounds, as the wigley plugin's does.

## 1.141.6 — 2026-12-23

### Fixed

- A long session reads `Restarting…`, and a waiting message `sends after restart`, only while the restart itself runs, not while its note is being written.
- A long session whose own restart failed is compacted at its next rest, and is asked for no second note before that compaction.
- A long session writes no restart note just before its chat is cleared, as at the move into make.

## 1.141.5 — 2026-12-23

### Fixed

- The app starts far fewer short-lived processes: on macOS it finds a program such as `git` once instead of trying every folder of the search path at each run, and it asks git which clone a folder is in only when the folders on disk changed.
- The system stats panel stops reading while the Auri window is minimised or fully covered; its graphs start fresh when you come back. On macOS, it runs fewer commands per reading, and the watch for stuck background tasks reads only the process list.
- The board and the checks read git again only after something that can have changed it, not on every change of a session's state or every shell command.

## 1.141.4 — 2026-12-23

### Fixed

- Open forms, primers and audio pickers come back by themselves after the app restarts, with what you had filled in, and answers a manager was reviewing go back to that manager.

## 1.141.3 — 2026-12-23

### Fixed

- With many long sessions running, the app now opens on the open chat within seconds instead of minutes.
- At app start the other sessions load after the open chat one by one, and a session you click loads next.
- A message you send while a session is still loading is kept if you quit before it is sent.
- Stop all now also stops a session that is still loading.

## 1.141.2 — 2026-12-23

### Fixed

- A card change no longer makes the app read every domain's decisions and worker rules again, about 45 processes each time: it reads only a domain whose own files changed. A form that opens or closes over several cards writes them in one `intake` run instead of one each.

## 1.141.1 — 2026-12-23

### Fixed

- A long session's own restart no longer fails because building the carried text took over 10 seconds: it now has 60. Why the last restart of a session failed is kept in `note-state.json` in the `own-restart` plugin's data folder.

## 1.141.0 — 2026-12-23

### Added

- A long Claude session can restart as a fresh conversation in the same row, and Chat shows one line for it that opens to what was carried over. The `own-restart.on` setting, off by default, turns it on, and it needs the `carry-over` program.

## 1.140.0 — 2026-12-23

### Changed

- The only picture in a paragraph of a form now uses the card's full width, however tall that makes it.
- Workers of a manager now start with a line naming the research search commands instead of the whole research index, about 5,000 fewer tokens per start.

### Fixed

- A manager can no longer settle a form item with a source of more than one line.

## 1.139.0 — 2026-12-23

### Changed

- A manager parks work you call a follow-up or put off with `later`, still starts an agent's own follow-ups at once, and keeps a spike's worker open for your next ask on that spike.

## 1.138.2 — 2026-12-23

### Fixed

- An agent that reads a form's answers back from its saved file gets the answers its manager filled in when it released the form, still marked as the reviewer's, instead of blanks.
- A card that waits on the user, such as an install, no longer shows under "Follow-ups not started" in a worker's result.
- A worker's stop that its stop gate let through is flagged even when the app could not read its facts, and any other stop with unread facts and nothing flagged reads "Flagged: unknown" instead of "no".

## 1.138.1 — 2026-12-23

### Fixed

- A stalled worker's message to its manager now names each subagent and background task it waits on, whether it still runs and when it was last active, and the manager is woken when nothing waited on still runs.
- A worker whose process crashes while it waits on its own work now wakes its manager.
- A worker whose wait ends with no turn of its own is now reported to its manager after a minute, not at the next stall mark.

## 1.138.0 — 2026-12-23

### Changed

- The app follows the Build and Spike workflows. A session saved on Small, Medium or Large moves to the plain checklist once the plugin drops them.
- The text a manager reads when it starts a worker or answers its escalation no longer names the old workflow sizes.

### Added

- A workflow's start can clear the old plan while keeping one its argument names.

### Fixed

- Features that read an installed plugin's settings have them from the start instead of a moment later.

## 1.137.0 — 2026-12-23

### Added

- A manager now does an intent check every 50 turns: it looks back over the work for drift, contradictions and lost asks, and asks you about anything that needs changing or reconfirming. It also runs the free manager check scripts and cards each real miss.

### Changed

- A manager now carries feedback that changes direction to every task in progress it affects, other managers' tasks included, and asks you which holds when it contradicts an earlier choice of yours.
- A manager now records a rule that binds only its own domains without a change card, and shows you one for any rule that reaches further.
- A manager now pins only what workers need from their first message, and reviews those pins before each worker start.

## 1.136.0 — 2026-12-23

### Changed

- Instructions that change while a manager or worker runs now reach it once, at its next turn, as only the lines that changed.
- Managers and workers now start with their domains' pinned and open decisions, and a count of the other decisions in force.

### Fixed

- After an app restart, a manager is no longer reminded to tell you about a worker's result it took in before the restart.

## 1.135.0 — 2026-12-23

### Changed

- Agents now put a past decision of yours back to you, with the evidence, when current practice or evidence contradicts it, and follow it until you answer.
- A manager with the Answers forms switch off may now answer a form itself when its remaining items are small forked ones the settle test leaves to its judgement.

### Fixed

- The mailbox skill now says a manager may write to sessions with no manager, as the app already allows.

## 1.134.0 — 2026-12-23

### Changed

- A manager's Initiatives list shows what needs you, what is in progress with its newest session, and what starts next in rank order, the first five with the rest behind a fold. Parked work and card ids are gone from the list.
- A card now stays with its work when you start a build by typing it in a new session, when a plan session with no manager passes it to its build session, and when you resume a closed session.
- A card whose session closes now says where the work stopped, and its manager is told which cards no session is working on.

### Added

- An install card for Auri now closes itself once the Auri you are running is at or above the version it asks for.
- A worker's note now holds each of its cards' goal and what makes that card done.

## 1.133.0 — 2026-12-23

### Added

- A session can clear retros that were already read out of the retro queue while the app runs, with the `auto-retro.removeQueued` command.

### Changed

- A worker's pinned rules say what each line of its result holds, where a check only you can run goes, and that an answer ends a run once its task list has no open item.

### Fixed

- A manager is reminded to tell you about a worker only when its result says the work is done or blocked, no longer at each stop or partial result.

## 1.132.1 — 2026-12-23

### Fixed

- A worker whose turn only answered its manager may stop once its task list has no open item, instead of being sent back for reporting nothing; one that answers in the middle of a task is still sent back, and told its open items remain.
- A call such as `wait.skip(` in a test file no longer counts as a skipped test, since a skip marker now matches only at the start of a word.

## 1.132.0 — 2026-12-23

### Changed

- A manager's pinned rules are shorter: a core, and ten reference files it reads when each is needed. A worker's rules are shorter too.

### Fixed

- An app started from a manager session's shell no longer marks every session it starts as a manager.

## 1.131.2 — 2026-12-23

### Fixed

- `/status` on a signed-out Claude profile says it is not signed in, instead of showing an error, and a sign-in you cancel or that fails no longer ends with that error.
- A session committing in its own worktree no longer raises a file-overlap alert for files another session has open in the shared clone.
- The Unity pool panel hides Hold on a clone while a reset runs on it, since a hold made then fails the reset.
- Space, Enter and Backspace in vim's normal and visual modes no longer change the text when no command uses them, for example Space after you move the leader key off it.
- A vim remap or key bind written with a space, such as `g x`, now uses all of it, not only the part before the space.

## 1.131.1 — 2026-12-23

### Fixed

- A worker's finished result closes its cards once the worker's own commits, and any the result names, are on a remote, so another session's unpushed commits in the same clone no longer keep them open, and a manager whose cards stay open is told why.
- A check run after a `cd` in an earlier command now counts for the folder it ran in, not the session's folder.
- An edit inside a submodule now makes a passing check run out of date, for a check with no `paths` or with `paths` that match the submodule's folder.
- A worker that ran without a manager and is linked to one again starts fresh at the stop gate, and a slow read can no longer make the gate judge a worker against old commits.

## 1.131.0 — 2026-12-23

### Added

- On macOS, the app stops a command that can never finish, such as one waiting for input nothing will send, within about a minute, and tells the session why.

## 1.130.0 — 2026-12-23

### Changed

- The Unity pool panel says `Resetting`, with a blue dot, on a clone a reset is running on, in place of `Free`, and leaves it out of the free count, so you can see why it blocks a waiting session.

### Fixed

- Changing a key binding or the leader key while text is selected in vim's visual mode keeps the selection, and `@:` still repeats your own last command.
- A turn that ended while the app could not see its process is noticed by itself, without you opening the session, so a plan revision cut off that way goes back to its manager.
- The notice that the app quit during a turn no longer shows for a turn that finished while the app was closed.
- A session that died while writing its plan stays in planning when you open it, instead of showing ready to make.

## 1.129.2 — 2026-12-23

### Fixed

- Signing in to Claude anywhere, a terminal included, now wakes every session of that profile that stopped when its login expired: each carries on by itself, even with no message waiting, and held messages go out.
- When a worker stops because its login expired or its limit was reached, its manager is told that reason instead of only that the worker ended its turn with nothing to show.

## 1.129.1 — 2026-12-23

### Fixed

- Make in new session keeps the plan session's manager and cards: the build session is linked to both before the plan session can close.
- The System Stats panel fits its box in a narrow window: the process columns stay inside the panel, and a long Network or Disk value wraps between its two rates instead of breaking the label.

## 1.129.0 — 2026-12-23

### Changed

- Forms no longer show you record ids, such as `R68` or `managers/D48`: a form, a manager's note or a callout that holds one goes back to the agent to say the point in plain words.

### Fixed

- A key sequence such as `Space b m` no longer does nothing when the app's config updates between its keys.
- A manager closed while the demo plays is named by its title, not its row id, in the note that its workers were released.

## 1.128.0 — 2026-12-23

### Changed

- A `/compact` you type now stops at the auto-compact deadline too, 10 minutes unless you change it, so a hung one no longer holds your messages and the mailbox's. The deadline setting at 0 turns the limit off for typed and automatic ones alike.

### Fixed

- A plan the manager sent back for changes is no longer held for review again unrevised, as it could be after an app restart or a compaction; it now waits for the worker to read the note and finish a turn.
- A plan revision cut off because its session stopped while the app was closed goes back to the manager, where it used to wait for ever.
- A plan revision that finishes while the managers demo runs now reaches the manager as a review request.
- Pressing or dragging a project header in the side bar, its star included, no longer takes focus from the message box.
- The Unity pool panel counts a clone under a running reset as blocking the queue.

## 1.127.0 — 2026-12-23

### Added

- The usage details can show extra spend after the profiles, such as a team agent's: each entry of the new `usage.spendLines` setting names a command that prints a spend report, and its card shows what you spent today and in the last 7 days.

## 1.126.0 — 2026-12-23

### Changed

- Text the app or another agent writes into a session no longer shows as your message: app notes, such as the changed pinned instructions, and launch briefs draw as collapsed rows reading "from the app" or "from" the session that wrote them, and open to the full text. Row titles skip app notes and show a brief's own words.

### Fixed

- The app's own `/compact`, `/model` and `/effort` no longer show as your messages after a session reloads.
- A form a manager cancelled still says who cancelled it and why after the app restarts.
- Playing the demo no longer changes what real managers and workers are told: their pinned rules, and where a worker's forms go, stay their own while it runs, and a message between real workers still copies their manager.

## 1.125.0 — 2026-12-23

### Added

- A manager's setting "Roles that need no card" (`managers.cardFreeRoles`, default `artifact-publisher`) names the roles a manager may start without an Initiatives card.

### Changed

- A manager's start in any role but its own and the card-free ones must now name a card, not only a start in the default worker role.
- The form tool and the app's session notes are shorter, so each session starts with less text.
- The forms and mailbox skills hold the rules on asking, approvals and shared trees themselves.
- A change card with no proof reads "Not checked yet against the edit challenges."

## 1.124.0 — 2026-12-23

### Added

- The drive's `drag` command takes an offset from the element's centre, for a card whose centre is covered, and a self-test step can drag an element.

### Fixed

- A plan revised just as the app quits, or while its workflow is turned off, is held for the manager again, where its review used to be dropped.
- A workflow added after a worker reached its reviewed stage now holds that stage for the manager.
- The Unity pool panel marks only the clones a claim cannot take as blocking the queue: a stranded clone whose session ended, or a free clone with uncommitted changes, no longer counts.
- The Unity pool panel reads a clone whose branch switch failed, where such a clone used to make the whole pool unreadable.
- A form with a choice that approves an action no longer tells the manager it can answer the form itself.
- Pressing or dragging a card in the side bar no longer moves focus to the list when the list does not hold the keys.
- A drag the drive cannot hold writes a log line saying why it never drops.

## 1.123.1 — 2026-12-23

### Fixed

- When the app keeps a plugin's last good `auri.json` section, it now finds that section's files in the plugin's current install folder, also after the plugin updates into a new one.
- A compaction the agent starts by itself, or one a session restart runs, now stops at the auto-compact deadline too, so a hung one no longer holds your messages and the mailbox's for hours. A `/compact` you type is still never stopped.
- A session you tag as a manager while it runs is guarded as a manager at once, not only after its next restart.
- A form hand-off to a manager that is still over its length limit after its cuts now leaves a line in the app log.

## 1.123.0 — 2026-12-23

### Added

- `read_board` shows which session holds the ledger writer lock, for how long, and the command it runs.

## 1.122.0 — 2026-12-23

### Changed

- A manager's change card for a standing instruction follows the factory card shape, its Lands in line naming the domain the record lands in.

## 1.121.3 — 2026-12-23

### Fixed

- Clicking a picture in a reply, form or doc no longer opens a website when a link wraps the picture: the link shows beside it, by its text or its address. A linked web image, which shows as its alt text, takes the link colour.

## 1.121.2 — 2026-12-22

### Fixed

- A session running Opus 5.6 no longer shows as Opus 5 in the model picker: a running model the list does not offer shows under its own name.

## 1.121.1 — 2026-12-22

### Fixed

- A subagent on Opus 5.6 or Sonnet 5.6 shows its cost, and a session running either model takes its tier's auto-compact window.

## 1.121.0 — 2026-12-21

### Changed

- A manager's after-compaction decisions and a worker's note now hold each decision record once, one block per domain node.

## 1.120.2 — 2026-12-21

### Fixed

- `npm test`, the self-test and drive runs hold a Mac awake while they run, so a closed MacBook on AC power no longer sleeps mid-run, stalling them for many minutes and timing tests out.

## 1.120.1 — 2026-12-21

### Fixed

- The self-test and drive runs use Chromium's fake audio output, so the audio picker's sounds end, and its self-test passes, when the machine's speakers render nothing (a closed MacBook), and an offscreen run plays nothing aloud.
- The drive's `managers.seed` titles its manager Managers Seed Boss and its workers Managers Seed Worker n, so a real-intake drive run's domain charter binds the seeded manager without a retitle.
- The settings self-test's leader item steps and the usage self-test's context line match today's default keymap and the reported autocompact limit.

## 1.120.0 — 2026-12-20

### Changed

- `npm run lint` holds oxlint's suspicious rules and fails on any warning

## 1.119.0 — 2026-12-20

### Added

- A role folder's `role.json` can list `preloadTools`: the app's tools a session of that role loads up front, so a worker or manager calls its forms, messages and board tools without first searching for them.
- `start_session` takes an optional `title`: the new session's row opens with that name, and the session is not told to name itself.
- A manager's worker starts with its cards named with their titles, the decisions in force for its cards' domains, and a domain's `worker-brief.md` after that domain's worker rules, so its manager pastes none of them into the start message.

## 1.118.0 — 2026-12-20

### Changed

- The Factory tab no longer asks you to approve proposals there: its intro, its Needs your attention line and its plugin description say your manager brings each proposal to you in a form, and the bottom bar's empty text drops its pointer to open a proposal.

## 1.117.1 — 2026-12-20

### Fixed

- Auto-retro marks the day's retro batch done when it launches it, so a retro queued while the batch runs waits for the next day's batch instead of launching right after it, and no session is retro'd twice in one day.

## 1.117.0 — 2026-12-20

### Changed

- The manager rules no longer send routine reviews of standing instructions to the Factory tab: the manager that owns the weekly decisions review brings them to the user in a form.

## 1.116.0 — 2026-12-20

### Changed

- A manager sends back, never passes, a worker's form item that rests on a broken or oversized test of agent docs or agent behaviour: the check moves to step 1 of the manager rules' form hand-off, every hand-off's Next line names it, and `send_back_round` takes `broken_run: true` to send such a form back past its two send-backs.

## 1.115.0 — 2026-12-20

### Added

- A worker's result needs a `Judged:` line: `none`, or one entry per card its proof, measurement or trial checked (`<ledger>/I<n> confirmed|changed|disproved — <measured> (<source>)`). The app records each entry as that card's verdict, and tells the manager about an entry it could not record.

## 1.114.0 — 2026-12-20

### Changed

- A manager now shows each standing instruction to the user on a change card and records it only once the user approves; handing over and taking over show unrecorded ones on a change card the same way.

## 1.113.0 — 2026-12-20

### Changed

- The Factory tab's change card colours each proof row by its result — a green bar and ✓ for a pass, an amber bar and ! for a caution, a red bar and ✗ for a fail — and edges the Proof block in its worst row's colour. Exact edit lines read as plain text with only the changed words coloured, red where removed and green where added.

## 1.112.0 — 2026-12-20

### Changed

- A manager reviewing a worker's form sends back any item asking you to expand, stop or judge a test when a run it rests on failed to give its proof, or when the test is larger than the smallest one that gives it, so the worker fixes the cause and re-runs before you are asked.

## 1.111.0 — 2026-12-19

### Changed

- The Factory tab's change card draws the card's size and its edit-challenge proof: a large card shows an overview, every proof row and its exact lines folded shut; a small card shows its exact edits and only the failed rows; an unchecked card says so. Exact edit lines wrap instead of scrolling sideways.

### Removed

- The change card's one-home line, which the proof rows replace.

## 1.110.0 — 2026-12-19

### Changed

- `ask_round` refuses a form whose text holds a raw HTML page (`<!doctype html>` or an `<html>` tag) outside a code fence, in the heading, the overview or any text field of an item of any kind (a question, finding, memory review or a plugin's kind), with an error naming each field and the ` ```html ` fence; such a page used to open and show as its source.

## 1.109.0 — 2026-12-19

### Changed

- `/restart` and `/restart-all` compact a session only when its context is above the auto-compact threshold (`auto-compact.minTokens`); any other restart posts the pinned rules that changed at the head of the session's next turn, and a manager also gets its decisions in force. A failed compaction no longer reads as a failed restart: the notice says the restart finished and the changed rules go with the next message.

### Fixed

- A stopped session woken by a new message, or one compacted after its rules changed, now gets the pinned rules that changed since its conversation began, at the head of its next turn; a resumed Claude process otherwise kept its first system prompt.

## 1.108.2 — 2026-12-19

### Fixed

- The manager rules' § Standing instructions name both arguments `decision decide --coexists` now takes: the id and what each record covers that the other does not.

## 1.108.1 — 2026-12-19

### Fixed

- In a manager row, `/rest` + Tab now completes `/restart-all` ahead of `/restart`, so it restarts every manager rather than only the row typed in.

## 1.108.0 — 2026-12-19

### Changed

- Auto-retro runs an asked retro (`auto-retro.retroNow`) in its profile's next daily batch with its note, instead of at once and alone, and records each launched run's sessions and triggers in `runs.jsonl` in its plugin data.

## 1.107.2 — 2026-12-19

### Fixed

- `/restart-all` restarts every open manager session; it failed with `chat.notice is not a function` and restarted
  none of them.

## 1.107.1 — 2026-12-19

### Fixed

- A burst of ledger writes sends each running manager one standing-instructions note, and each running worker one
  rules note, once the burst settles (2 s quiet, 10 s at most), rather than one note per write.

## 1.107.0 — 2026-12-19

### Added

- `/restart-all`, typed in any session's chat, runs `/restart` on every open manager session at once; the session it
  was typed in names the managers restarting, and a manager mid-turn restarts when its turn ends.

## 1.106.0 — 2026-12-19

### Added

- Sessions the app starts compact by model strength: 150k on Haiku, 200k on Sonnet, 300k on Opus and Fable, and 200k on
  any other model, following a mid-session model switch. The windows and the family rules that place a model in a tier
  are the `claude-code.compactWindows` setting; a change applies to sessions started after it.

### Changed

- The context bar measures against the compact point Claude Code reports running with, and no longer reads
  `CLAUDE_AUTOCOMPACT_PCT_OVERRIDE` from the profile's or role's settings.

### Fixed

- A session on Fable 5.2 shows its spend.

## 1.105.0 — 2026-12-19

### Changed

- The form tool and the forms skill now ask for only the context a question's answer turns on (how it works in one sentence, each choice's gain and cost in one sentence each), in place of a few short paragraphs, and let a choice use a code name only where the user needs it to act.

## 1.104.0 — 2026-12-16

### Changed

- A long form hand-off now drops the images of non-look items first, before its decision and research lines, and names the saved round in place of the items only last.
- A worker's agent-guard hook no longer calls the app: a session started in the worker role, which carries the `WIGLEY_SESSION_WORKER` flag, asks nothing.
- A manager's hand-off decisions are searched with `decision search --own` for each domain whose parent is also searched, so a decision a parent passes down is not found twice.

## 1.103.0 — 2026-12-16

### Added

- A manager now gets the decisions in force of its domains again after each compaction, in one `decisions-pinned` message, so it no longer re-runs `decision show` to recall them.
- A worker's form handed to its manager now lists, per item, the decisions in force that bear on it (the ones its research cites and the best `decision search` matches).
- A manager's agent guard now reminds it once per turn to hand a question to a worker or a background agent after its lookups pass the new `managers.lookupNudgeAfter` setting (default 6, 0 for none).
- A worker's result now carries a `Stale cards:` block listing the manager's open cards with no event for the new `managers.staleCardHours` setting (default 24 hours, 0 for none).

### Changed

- A presenter route may now add its own sections to a worker's form hand-off.

## 1.102.0 — 2026-12-16

### Added

- A worker whose turn ends flagged while it still waits on its own subagents or background tasks, after 3 flagged run-ending stops in a row (failing checks, a deleted or skipped test, or a stop the gate let through), now wakes its manager; the new `managers.flaggedWakeStreak` setting sets the count, 0 for never.

### Changed

- A worker's stall past `managers.stallMinutes` now leads its manager's next turn instead of waking it, except once per wait when the worker made no commit since its last stop.
- A manager's review reminder now waits while the manager's own subagents or background tasks run, and comes once none run: at its next turn end, when they finish while it is idle, or when its process ends.

## 1.101.0 — 2026-12-16

### Changed

- Manager sessions now autocompact at about 200k tokens instead of 300k: the manager role's settings set the autocompact percent to 20, and the context bar now measures a session against its role's autocompact percent when the role sets one.

## 1.100.0 — 2026-12-16

### Changed

- A manager's pinned rules now say plainly that a turn only mailbox messages started gets no reply text (anything the user must see goes through `tell_user` or a form), and that the research check's outcome goes only into a review call's `research` entries, never into a reply.

## 1.99.1 — 2026-12-16

### Fixed

- An auto compaction still running after 10 minutes (`auto-compact.deadlineMinutes`) is now stopped, so the messages and mail waiting on it go out instead of waiting hours on a compaction that hangs.

## 1.99.0 — 2026-12-16

### Changed

- A manager now chases its open cards that have not moved in a day, and asks for a retro on a correction in a form note or a complaint that what it shows you is untrue.

## 1.98.1 — 2026-12-16

### Fixed

- A malformed `ask_round` item now reports every bad field at once, not only its first, and a missing-research refusal arrives in the same numbered list as the other rules' refusals.

## 1.98.0 — 2026-12-16

### Added

- A round a manager releases with `release_round` now records, in its saved file, when the answers were held and released and the names of the manager's tool calls in between, so a retro can tell a reviewed release from a blind one.

## 1.97.0 — 2026-12-16

### Added

- A manager cannot start a worker without naming its cards, and a card you link by hand with `intake link --row` counts like one the manager linked at the start.

### Changed

- A manager's turn that took in a worker's finished result and told you nothing is sent back once at its stop to tell you.
- The app no longer posts a "Finished" line in a manager's chat, and closes a worker's cards only on a result that is done, pushed and owes you nothing beyond an install.

### Fixed

- A worker whose worktree was removed before its stop no longer blocks the close: its commits are read in the main clone, so the manager sees them in place of "Facts unknown".

## 1.96.2 — 2026-12-16

### Fixed

- A malformed `ask_round` call now returns every problem at once, numbered, instead of one per attempt: bad fields across items, the heading, the overview and the cards, and every ask-round rule that sends items back.

## 1.96.1 — 2026-12-16

### Fixed

- A form you re-send after submitting it no longer shows your already-submitted notes as a second card when you submit it again.

## 1.96.0 — 2026-12-16

### Added

- A manager can call `release_round` with its own answers for the items you left blank; the worker gets those items marked as the manager's, and the rest as you gave them.
- The notes of each form you answer through a manager become one intake card for the manager to route, so a note no longer depends on the manager reading it.

### Changed

- A worker's result reaches its manager after the worker's stop, with that stop's facts and flags and the manager's follow-up cards not yet started; a stop that has not landed within 60 seconds is reported as such.
- The manager rules route form notes, fill blank items on `release_round`, read the stop under a result and rank follow-ups as intake cards.

## 1.95.0 — 2026-12-16

### Added

- The command `managers.setManagerModel` sets the model and effort of any manager row from any session, so a manager's model can be changed without its own picker.

## 1.94.0 — 2026-12-16

### Changed

- The `managers.model` setting defaults to Opus, so a session tagged a manager takes Opus unless the setting says otherwise.

## 1.93.0 — 2026-12-15

### Changed

- The Factory tab draws a retro or watch finding as the slim card the review form shows: What changes with the build line, the one-home line and each exact edit under it, then Why, without Performance, Confidence or Risk and revert.
- A look that fails after its two send-backs reaches you with the look critic's own lines leading the item, word for word: the manager now hands over the critic's whole report, and the app refuses a summary in its place.

## 1.92.0 — 2026-12-15

### Removed

- A form no longer draws the "Posts as you" line under a choice that approves an action; picking that choice still posts the approval as before.

## 1.91.1 — 2026-12-15

### Fixed

- The chat self-test passes again: it checks its form the way a chat session now gets one, opened at once, then collected after the app's wake.

## 1.91.0 — 2026-12-15

### Added

- Workflow triggers in `auri.json` take a `planStarted` predicate (a plan box is ticked) and `{ "not": <predicate> }`, so a workflow can send a started plan straight back to make.

### Fixed

- A plugin's `auri.json` section the running app refuses, or a file it cannot load, keeps serving that plugin's last good copy for the app run, so a plugin written for a newer app no longer switches its workflows off.

## 1.90.0 — 2026-12-15

### Removed

- The forms page's notices stop is gone, and a form that still sends notices is refused.
- The Factory tab shows only its cards: the notice list and its Revert are gone.

## 1.89.0 — 2026-12-15

### Changed

- An agent's `start_session` refuses to start in a folder that is another project's extra working folder, such as the app clone beside `ai`, and names the project to start in.

## 1.88.0 — 2026-12-15

### Changed

- Agents stop sending notices: a call they settle alone rides one line in the question it bears on, and a manager's settle no longer shows in your form.

## 1.87.0 — 2026-12-15

### Changed

- The app holds card writes to a ledger it cannot read and tells that ledger's manager once, and refuses a card move on a ledger name intake does not know.

## 1.86.1 — 2026-12-15

### Fixed

- The manager rules' model example and amend test agree with the current spike-model decision and settle test.

## 1.86.0 — 2026-12-15

### Added

- A card write that intake refuses for good, a worker's link, a close on a worker's result or an install card, reaches the card's manager as a message.

### Changed

- A card in Needs you shows every reason it waits on, one tag and line for each.

### Fixed

- A worker's card link, a card's waits, a close on a worker's result, an install card and the reset list no longer go missing when the board's last read lags behind the ledger: intake decides each card write, and the app sends it again until a read shows it.

## 1.85.0 — 2026-12-15

### Changed

- A game mechanic the task's research answers clearly no longer has to reach the user: the forms settle test settles it like any other functional question.

## 1.84.0 — 2026-12-15

### Changed

- A manager hands any question that takes more than a lookup or two to the worker that owns its item, or to a background agent, instead of reading further itself.

## 1.83.0 — 2026-12-15

### Changed

- A manager checks every recommendation, Decided notice and mock in a worker's form against all the user's decisions on that subject, not only the ones the worker cited, and sends a conflicting item back to the worker.

## 1.82.0 — 2026-12-15

### Added

- A manager's Initiatives section is the board: Needs you cards each with a reason tag (Answer, Review, Input, Pick now or backlog, Install, Unrouted), In progress cards with their workers, and folds for At token reset, Parked and Done today.
- The app captures each message the user types to a manager as a hidden card, and a route gate sends a manager's stop back, twice at most, while a captured card is not routed; a card still unrouted then shows in Needs you.
- The app posts a worker's pushed result in its manager's chat as a completion notice, and opens an install card in Needs you for the install the result's `You need to:` line names.
- `ask_round` and `start_session` take `cards`: a form that names cards shows them in Needs you until it is answered, and a worker started with cards is linked to them.
- `intake relay` and `intake pick`: a manager relays work to another domain as an offered card, and the user picks it now or for the backlog.
- The reset list: a manager gets one message naming the cards parked until the token reset when the plan usage resets, and a reset that passed while the app was closed is sent at the next start.
- A stale-list gate sends a stop back, twice at most, while the task list shows tasks running past the run's close, every task pending after the agent wrote files, or none running while the turn works.

### Changed

- A worker's stop wakes its manager only when the worker went silent: a stop after a result, blocker, question, open form or plan hold leads the manager's next turn instead, and the worker stop gate sends back every silent stop.
- The hold-reminder Stop hook replaces the completion check: it only sends back a held manager's reply that does not name the stop hold, since the app posts completions itself.
- A workflow's step tag and task list follow what the session did, the main agent's writes, forms and review and wrap-up skills, and a finished run ends at the next work.
- Ledger writes return after committing locally and a background pusher sends the commits to origin, so a write no longer waits on the network.

## 1.81.0 — 2026-12-14

### Changed

- A manager's settle shows the user its plain reason on the Decided notice instead of the research or decision cite; `pass_round`'s settle takes a required `reason`.
- The Memory Review card no longer shows the rule's decision id; its Record block shows only Possibly stale.

## 1.80.0 — 2026-12-14

### Changed

- Forms never show the user a research or decision id: the forms skill and manager rules give the context in plain words and say a point is research backed, keeping ids in the `research` field and a settle's cite.

## 1.79.0 — 2026-12-14

### Changed

- A form, primer or audio picker cancelled by another session's `cancelForm` names that session and its reason in the asking session's wake and collect, rather than reading as the user's cancel; `forms.cancelForm`, `primer.cancelForm` and `audio-picker.cancelForm` take `{ round_id, reason }`.
- A worker's turn end that holds its plan for its manager's review counts as reported at the stop gate.
- Every session the app started gets its forms, primers and audio pickers back at once with outcome `open`, and the user's submit or cancel wakes it; a session the app cannot wake, such as a terminal session, still waits. `ask_round` and the collect tools no longer take `wait`.
- The mailbox refuses a manager's worker's `result` that lacks one of the final result's labelled lines, naming each missing label.
- The pinned worker rules give the final result's lines, send no `result` at plan ready, and say a ledger write gives up after about a minute.

## 1.78.1 — 2026-12-14

### Fixed

- The worker stop gate says a check is not proven, naming the run and how to make it count, when the worker hid its exit code behind a pipe or `;`, filtered it or ran it in the background, in place of "never ran". A piped check counts once the line sets pipefail (`set -o pipefail;`).

## 1.78.0 — 2026-12-14

### Added

- `ask_round` sends back an approval question with no `approves` choice.
- A Stop check sends back a turn the auto-mode classifier denied that ends with no form open.
- `ask_round` sends back a determined-fix finding unless it carries `kept_in_form`.

### Changed

- The agent guard refuses a manager's git runs that write history or switch a branch, `wigley-push`, `transport`, and edits inside a repo outside its domain folders.
- `pass_round`, `answer_round` and `send_back_round` take a research entry per item, in place of the `Research check:` line.

## 1.77.0 — 2026-12-14

### Changed

- Managers start their workers' follow-ups at once by default, ranked and batched into one fresh worker per domain and repo, and no longer ask the user "now or later" on design work a worker's question turns up.

## 1.76.1 — 2026-12-13

### Fixed

- A worker's stop facts no longer report a skipped test for a skip marker (`it.skip(`, `@unittest.skip`) that sits inside a string literal or a comment of a TypeScript, JavaScript, C# or Python test file; a real skipped test still flags.

## 1.76.0 — 2026-12-10

### Added

- A session whose turns are refused says why in the side bar: _Limit reached_ with the reset time and how many messages wait, or Needs you with what to do when the context is full or the sign-in ended. The chat adds one notice.

### Changed

- `chat.interrupt` runs without a page, so an agent can stop a session that is not shown; it needs a session named as its target. The key's own command is `chat.interruptShown`: a keymap that binds `chat.interrupt` names that one instead.
- Interrupting a session holds its mail: the session no longer starts again on the message it was interrupted over, and the mail goes out with the user's next message or with a new one from the session's manager. A manager keeps its own hold until `move_on`.

### Fixed

- A session that hits its spend or usage limit, fills its context or is signed out no longer starts again on every waiting message: its mail waits until the limit resets, or until the user sends a message, compacts, clears or signs in.
- Any other turn the API refuses is tried again after 30 seconds, then at longer waits up to 15 minutes, where before it was tried at once without end.
- A message sent again after a refused turn no longer fills the conversation with copies: the retry names the messages already there in one line.

## 1.75.1 — 2026-12-09

### Fixed

- Docs shows the user's own marketplace plugins under Mine from their clone, once each, with the Claude Code and Codex installs as installed copies: the index now finds a marketplace in a folder inside a repo and matches a marketplace added from a local folder to its clone, where before every such install showed under Third-party once per harness and version.

## 1.75.0 — 2026-12-09

### Changed

- The `auri` forms, visuals, explain and manager guidance hold each output's structure only (fields, formats, what the app draws); general writing style is left to the agent's own style guidance.

## 1.74.0 — 2026-12-09

### Added

- `start_session` takes `model` and `effort`, so a manager starts a worker on Sonnet (or any model and effort its profile offers) from its first turn; the reply names them.
- Managers change a running worker's model and effort with the `managers.setWorkerModel` command.

### Changed

- A project's own profile is now only the default: `start_session`, `schedule_task` and the schedule editor start a project's session under any profile they name.
- A session started as a manager with a named model or effort keeps it instead of taking the `managers.model` and `managers.effort` settings.

## 1.73.0 — 2026-12-07

### Changed

- Auto-retro batches closes, clears and manager compactions into one retro per profile an hour before the scheduled retro task (auto-retro.batchLeadMinutes), holds them while that task is paused or missing, and still runs asked retros at once.

## 1.72.0 — 2026-12-07

### Changed

- The Work tab no longer sweeps Slack and Jira on its own: `work.intervalMinutes` now defaults to 0, so a sweep (a model session) runs only when `W` is pressed in the Inbox or the Board, and app start sweeps only while the interval is above 0.

## 1.71.0 — 2026-12-07

### Added

- A manager's worker is stopped, twice at most, when its turn changed a clone and reported nothing to its manager, or when a check its change needs failed, went stale or never ran.
- The manager's stop event shows the worker's checks, diff, deleted or skipped tests, and commits with their push state, read from git and the worker's own check runs, plus the stop gate's outcome; flagged work goes back to the worker twice before the user is asked.
- `auri.json` takes a `checks` section naming a plugin's check commands and test files.

## 1.70.0 — 2026-12-07

### Added

- A manager's worker now waits at its plan for the manager's review, shown as "plan approval" on its row: the manager approves it, sends it back with a note (twice at most) or hands it to you, and your own Clear & make still overrides.

## 1.69.0 — 2026-12-06

### Changed

- A manager the user stopped always knows its held messages: each turn opens with a line naming how many wait, a reply that hides them is sent back once, and the manager moves on itself once it judges the matter closed, then asks whether the user wants anything more on it.
- A held manager's hub lists its held messages first under Initiatives.

## 1.68.0 — 2026-12-06

### Added

- Stale-rule reviews arrive as Memory Review cards, in forms and in the Factory tab, with Keep, Discard and Replace.

## 1.67.1 — 2026-12-06

### Fixed

- Manager cards in the side bar, and cards on the Board, drag again: pressing and dragging one moves it to where it is dropped, where before the press showed the grab cursor and nothing moved.
- The drive's `drag` carries an HTML5 drag the press starts and drops it at the end point, so a drive run can check a drag-to-reorder end to end.

## 1.67.0 — 2026-12-06

### Changed

- A manager's worker reports a wait on a lock, clone or tree another session holds, past one minute or at once when a tool refuses on it, as a `blocker` naming the holder, and the manager forwards it in the same turn to the holder's manager, or to the holder when it has none, to release it or coordinate.

## 1.66.0 — 2026-12-06

### Changed

- Managers no longer report each form they answer for the user in chat, answer a form whose items are all settled or small, and hand later follow-ups to a worker to write; the settle test sends a question about keeping or discarding a possibly stale rule to the user.

## 1.65.0 — 2026-12-06

### Changed

- Managers settle small, functional form questions themselves as Decided notices, search the research store before they draft a recommendation for another agent, leave every repo change, commit and push to their workers, and say in chat only what the user would act on.
- The settle test in the `auri:forms` skill sends a forked question to the user only when it is big or always the user's; a forked small question is settled on the agent's judgement as a Decided notice.
- The turn-end task list and plan reminders tell an agent whose work waits to leave the list out of its reply and say only what the work waits on.

## 1.64.1 — 2026-12-06

### Fixed

- The managers self-test attaches workers again: under the self-test, `intake` is a stand-in whose one domain names the self-test's manager, so the domain-pending gate no longer refuses its attaches, and the self-test no longer reads the user's own ledgers.

## 1.64.0 — 2026-12-06

### Added

- An agent can rename its own session when the user asks, even over a title the user set: the `sessions.setTitle` command, run through `run_command`, writes the title the rename box writes, with no box to type in. `set_session_title`'s reply over a user title now says so.

### Changed

- Renaming a manager, by hand or by an agent, moves its domains to the new title, so it keeps its domain, standing instructions and worker rules instead of turning domain pending.

## 1.63.0 — 2026-12-06

### Added

- Managers in the side bar reorder by dragging a manager's card, its workers moving with it; the order survives restarts, and a new manager joins at the bottom. A grip shows at the card's end on hover.
- Sessions lets a side bar section opt in to letting the user drag its top rows into their own order (`reorderTopRows`).

### Changed

- A drag to reorder draws its drop line as its own element, so it no longer fights a row's status edge or nested rule.

## 1.62.0 — 2026-12-06

### Added

- A manager's Agent call that would run in the foreground runs in the background instead, so a subagent never holds the manager's turn and you can reach it while the subagent works (the `agent-guard` PreToolUse hook).

## 1.61.0 — 2026-12-06

### Added

- A manager no domain charter names is domain pending: it is told once, in its next turn, to set up its domain with the user, its hub header shows `Domain: none yet`, and the app starts and attaches no workers for it until a domain is bound.
- A manager's hub header shows its domain (`Domain: <names>`).
- The chat plugin lets another plugin register a launch check that refuses a `start_session` call.

### Changed

- Manager rules: every manager owns a domain, and a new section, Setting up a domain, says how a domain pending manager asks the user and binds one; the hand-over skill's take-over sets one up before it starts workers.

## 1.60.0 — 2026-12-06

### Changed

- Managers and their workers ask the user every big question (design, architecture, user-facing, widespread, long-term or hard to change) unless a recorded decision or research done for the task points to one clear answer; older research found by search now only shapes the recommendation there. With the Answers forms switch on, a manager may still answer big questions itself.

### Fixed

- `npm run lint` passes again: one managers test file is formatted as `oxfmt` expects.

## 1.59.0 — 2026-12-06

### Added

- A running manager gets a `standing-changed` event in its next turn when a Standing instructions block on its chain changes, a domain's first read included.

### Changed

- A manager session may own several domains: its Initiatives show every domain's items, root first, and its pin holds one Standing instructions block per domain on its chain, the root first.
- A manager's worker rules come from each domain's `worker-rules.md` on the manager's chain, root first, each under `Rules from <domain>:`, and reach running workers as a `link-changed` event when a file changes.
- Manager rules: a manager may own several domains, picks a standing instruction's level by its subject, sets worker rules with `decision worker-rules`, and recommends a new manager when work keeps moving into another domain.
- The `auri:manager-handoff` skill hands one domain to a new manager as well as a whole manager.

### Removed

- The `set_worker_rules` tool and the `managers.setRules` drive action; worker rules saved in `managers.json` are dropped.

## 1.58.0 — 2026-12-06

### Changed

- Every agent's form questions now open by saying what each feature, rule or record they name is and where you meet it, written for a reader who knows the work in general but not its details.

## 1.57.0 — 2026-12-06

### Added

- `/restart` in a session's chat starts its agent again on the same conversation and compacts it, so the session loads the current rules, plugins and skills and keeps its forms and workers.

### Changed

- A manager asked in plain words to restart or reload points the user to `/restart` first, and hands off to a new session only when the user still wants one.

## 1.56.0 — 2026-12-06

### Added

- A manager tells you in its own chat when work you asked for is finished or takes a major turn, even when only a worker woke it, through the new `tell_user` tool; its row gets the dot and toast.
- A manager's turn that took in a worker's result or stop and told you nothing is sent back once at its stop with a reminder (the `completion-check` Stop hook).

## 1.55.0 — 2026-12-06

### Changed

- The chatroom is replaced by the mailbox and the board: every session's hub has a Messages section with what its agent sent and received (a manager's adds its workers' messages both ways), and the Chatroom mode and `<Leader>kc` are gone. An agent's message to another session always arrives, even when that session rests or the app restarted, under a line naming its sender; a manager gets typed events when a worker stops, ends or stalls, and a copy of what its workers send each other. Agents send with `send_message` and read the board and claims with `read_board`, `claim` and `release_claim`.

## 1.54.0 — 2026-12-05

### Changed

- A form a manager returns to the user with callouts shows only the items it questions, each with its callout and the user's earlier answer; the other answers are held back and reach the manager and the worker with the rest.

### Fixed

- A returned form left open over an app restart reopens with the manager's callouts.

## 1.53.0 — 2026-12-05

### Added

- A worker of a manager with a domain carries the domain's research index (`research cards --domain <domain>`) in its note.
- `ask_round` questions take a `research` field, which a reviewing manager reads.
- `pass_round` settles single items as Decided notices on the user's form; the asking agent gets each settled answer marked `settled_by`.
- `send_back_round` sends a form with no failing look back for research, with a note and per-item notes, at most twice per worker and form heading.
- A worker's form to a reviewing manager is refused when a question lacks `research`, and the manager's hand-off shows each question's research.

### Changed

- A manager's review hand-off names the per-item settle in pass_round and sending a form back for research with send_back_round.
- A form a reviewing manager passed, left open over an app restart, reopens straight to the user instead of waiting for review again.
- `answer_round` leaves the app's repeat question to the user: it no longer needs an answer for it and refuses one.

## 1.52.0 — 2026-12-05

### Changed

- The turn-end task reminder no longer fires after a turn that only read: Read, Grep, Glob, web fetches and searches, tool searches and skill loads count as no work.
- The turn-end task reminder names every task in progress, and skips a turn only while a form, primer or audio picker of the session is still open when the turn ends.
- After a compaction, the re-shown plan marks its running task (in progress).
- The edit gate's denial no longer lists open items carried over from before.
- When a new workflow run starts (another workflow, the same workflow after its run finished, the session's first workflow, or a /clear), the app closes the earlier run's unticked tasks in the session's task ledger, and the side pane, the turn-end reminder and the compaction re-show list only the new run's tasks; tasks added in the turn that started the session's first workflow carry into it.

## 1.51.0 — 2026-12-05

### Changed

- The manager card in the side bar keeps one height in every state: one thin row of the manager's name, a Headless
  tag on a headless manager, its profile (work or personal), a red Error tag on an error, and Needs you, which now
  also shows while the manager is held or any of its asks waits on you. The state words, the need-you count and the
  Move on button are gone; nothing on the card is clickable. A folded manager card lists every worker under it as a
  small dark card with its name and workflow stage.

## 1.50.0 — 2026-12-05

### Changed

- Manager rules: a manager decides whether each follow-up starts now in its own worker or waits, unless the user
  stated a timing (`now` or `later` tag), and asks the user now or later when its answer to a worker adds design work.

## 1.49.0 — 2026-12-05

### Added

- Hand off a manager to a new manager session on any profile, or restart it on its own, by telling the manager to hand off to a new manager it starts, or telling a new session to take over that manager's domain; the new manager takes over its workers, worker rules, answers switch and title with managers.takeOver, and the auri:manager-handoff skill walks both managers through it.
- A manager session with a domain carries the domain's standing instructions (its process decisions) pinned at each start, under "Standing instructions (<domain>)".

## 1.48.0 — 2026-12-04

### Added

- `forms.cancelForm`, `primer.cancelForm` and `audio-picker.cancelForm` cancel an open form by its round id, wherever it shows or is held, with no Allow and without moving the popup.

### Changed

- Cancelling a form, primer or audio picker no longer asks for an Allow, from any agent.
- A manager runs every `sessions` and `workflow` command with no Allow, on any session, closing a worker that still has a form open included: the close cancels the form.

### Fixed

- After an Allow, the popup goes back to the form and view it showed before, so the allowed command acts on the form it was aimed at.

## 1.47.0 — 2026-12-04

### Added

- Managers forward an approval the user gave in their form or chat to the worker that makes the gated call (managers.forwardFormApproval, managers.forwardChatApproval), so the user approves once.

### Fixed

- A form's approval posted by a wake that starts a turn at idle now reports approval_posted true.

## 1.46.0 — 2026-12-04

### Changed

- A manager adds work to a running worker only through the `amend` route, when the change passes a five-question same-spec test; every other new ask gets a new worker that starts with its spec, and a worker answers unplanned work with a question instead of building it.

## 1.45.0 — 2026-12-03

### Added

- A manager sends a worker's look back with `send_back_round` when its critic finds the render misses the reference: you never see the failed render, and the worker renders again against the checklist and reference paths, at most twice per look.
- A worker's form hand-off names each image its items show, in a question's summary or context, a finding's text or a notice's context, by path, marked reference or render, and each look sign-off with its send-backs used.

### Changed

- `pass_round` refuses a form with a look sign-off unless the manager records its critic's verdict for it, and refuses a failed verdict while send-backs remain; `answer_round` refuses any form with a look sign-off, so only you sign off a look. The critic's verdict shows under the look's rationale.
- A look sign-off is marked with a question's `look` field, naming its sign-off choice, in place of the `Sign off` and `Send back` choice wording (`auri:forms`); the app refuses a look question with no reference or no render.

### Removed

- `look-critic/record.py verdict`: the app records each look verdict from the manager's review call, and `record.py report` reads the sign-off choice from the `look` field.

## 1.44.0 — 2026-12-03

### Added

- The start prompt shows a Role step after the Profile step whenever the roles folder holds a role: its rows are the roles by name, each drawing its name, with the cursor on the first.
- Chat settings `rolesFolder`, the folder of role folders a new session can start as, and `defaultRole`, the role a session takes when nothing picks one (`worker` by default).
- `start_session` takes an optional `role`, a role folder's name; left out, the new session takes the default role, and an unknown name fails the call with the list of roles.

### Changed

- The manager tag is the session's role: tagging sets the `managers.role` setting's role (`manager` by default), untagging sets chat's default role, picking that role at start or in `start_session` makes the session a manager, and a session tagged or untagged mid-session is told once, in its running turn or its next one.
- A session starts as its role: each process start passes the role's `claude.settings.json` as `--settings` and adds the role's rules to its instructions, and the role is kept across `/clear`, a restart and a relaunch.
- The manager rules are pinned: every manager session carries `agent-plugin/rules/manager.md` at each process start, on every harness, after its role's rules, and a tag's note carries them too. A worker's note carries `agent-plugin/rules/worker-of-manager.md` before its manager's rules, and a manager-role session a manager starts gets no worker note.
- The role note draws as a notice, and a manager row hides it.
- A change of the managers `role` setting now notes every running row it re-tags.
- Connected terminal sessions can no longer be managers: the manager toggle refuses them, and one saved as a manager is untagged at load, its workers released.

### Removed

- The `auri:managing-workers` skill: its manager rules are the pinned `agent-plugin/rules/manager.md`, and its worker rules are the pinned `agent-plugin/rules/worker-of-manager.md`; its look critic prompt is `agent-plugin/rules/look-critic.md`.

## 1.43.0 — 2026-12-03

### Changed

- A manager's Initiatives section shows only the items that wait on the user, grouped by answer, review and input under each item's short title; the section, the manager card and the Manager flow tag count them (`2 need you`). Managers set the title and what an item waits on with `intake --title` and `--waits`.
- A manager's composer is the chat box alone; its border turns accent and it reads `Compacting… 0:42` while empty as the session compacts. Its context line, workflow strip, agent strip, build offer card and status line are gone (the model and mode keys still work). The manager card drops its context meter and shows `compacting` while the manager compacts.

## 1.42.0 — 2026-12-03

### Added

- Stopping a manager's turn now holds everything its workers send it until you say it can move on: the card reads `held · N waiting` with a Move on button, and the manager answers you first, then asks. The hold and what waits survive an app quit. A restart of the manager's process keeps the hold and its waiting notices; a held form goes to you instead, and a plain message returns to the box.

## 1.41.0 — 2026-12-03

### Added

- A form that asks the user to sign off a look is refused before it opens when its design question shows a render with no reference or mock beside it, or an image that is missing, blank, tiny, older than the session or mostly empty margin; the agent fixes the form and sends it again.
- A PreCompact hook tells a session's compaction summary to keep its open intake ids, form rounds, look attempt counts, reference and render paths, and the workflow step.
- `look-critic/record.py` records each look critic verdict and, in a report, joins it with the user's later answer to show how often the two agree.
- A manager sends every look sign-off a worker holds to a fresh critic, which compares the render with its reference, and reviews a worker's plan before clear-and-make (`auri:managing-workers`).

### Changed

- A look sign-off shows its reference beside each render and carries a send-back choice (`auri:forms`), and an app element capture is cropped at the live window size (`auri:visuals`).

### Fixed

- The worker note and `auri:managing-workers` no longer say a manager can send a form back to its worker: the manager recommends the send-back choice and posts its reasons to the worker.

## 1.40.0 — 2026-12-03

### Changed

- A manager never fills an answer in a worker's form that reaches you: `answer_round` now answers every item or none, and a manager that leaves items to you passes its picks as recommendations, so every answer filled in your form is your own.

## 1.39.0 — 2026-12-03

### Changed

- A manager turn that only a worker's report or post started draws nothing in the manager's chat and no longer marks the row: the manager's reply shows in the hub's Worker chat under the newest worker message the turn took in. A message of the user's that joins the turn draws the whole turn as before.

## 1.38.0 — 2026-12-03

### Changed

- The session hub's Skills and Context sections are off by default (`agent-skills` and `context-sources` join `plugins.disabled`); Settings' Plugins section turns either back on.
- A manager's hub no longer shows its own Checklist or Plan section: it holds the Session header, Main agent, Initiatives and Worker chat.

## 1.37.0 — 2026-12-03

### Changed

- A manager now closes each worker as soon as its work is done and committed, instead of leaving finished workers open; in a repo where pushes wait on the user, it closes them and names the unpushed commits.

## 1.36.0 — 2026-12-03

### Removed

- The recall hook no longer runs on form opens: its research-findings step was off, and no relevance design tried yet tells the forms research answers from unrelated ones.

## 1.35.0 — 2026-12-03

### Changed

- After the managers plugin restarts, a manager gets one reminder for the worker forms still waiting for its review, so such a form no longer waits with nothing to prompt the manager.
- Results from the primer and the audio picker now reach a session in the middle of a turn, as form results do, instead of waiting for the turn to end.

## 1.34.0 — 2026-12-03

### Added

- A recall hook is wired for form opens with its research-findings step off, since its relevance gate denied every form in measurement; turned on, it shows the agent the findings that bear on a form's questions once.

### Changed

- A manager searches the research store for every form item before passing, answering or sending it, writes one check line per item, and answers a question of fact only when a current finding settles it.

## 1.33.0 — 2026-12-03

### Added

- A session popup that holds several forms shows a tab per form in its header, with the form's heading and, for a form from another session, its sender; click a tab, or press `gt` / `gT` or `Alt+Shift+n` / `Alt+Shift+p`, to move between the forms.
- A session can send a form that returns at once and stays open beside its other forms. When the user finishes it, the app wakes the session with the form's round_id, and the wake carries any `Approved in form:` line.
- Agents can send a form without waiting (`wait: false`); the call returns at once with outcome `open` and a `round_id`, and `collect_last_round` takes a `round_id` to collect one form.
- Manager sessions send forms without waiting, and a manager gets one reminder for each worker form that waits for its review.

### Changed

- After an app quit, a collect reopens every form the session left open, not only the newest one.
- A worker form held for a manager's review now stays held until the manager reviews it or the manager's process stops; the end of the manager's turn no longer shows it to the user.

## 1.32.1 — 2026-12-03

### Fixed

- A worker whose turns keep ending while a long-lived background task runs, such as a dev server, now reaches its manager within `managers.stallMinutes` of the wait's start: later turns no longer restart the stall clock.

## 1.32.0 — 2026-12-03

### Changed

- A manager gets no stop report for a worker whose turn ended while its own subagents or background tasks still run; it hears from the worker when that wait ends in a turn of its own, or once the wait passes the new `managers.stallMinutes` setting (30 minutes by default, 0 for never).

### Fixed

- A worker's stop report no longer reaches its manager twice when the worker's next turn wrote no new reply.

## 1.31.0 — 2026-12-03

### Changed

- A manager session gets no turn-end task-list reminder, and outside a workflow run no edit gate or list re-show after a compaction: its list is its intake ledger.

## 1.30.0 — 2026-12-03

### Added

- The app reads each manager's initiatives from the `intake` tool's ledger, read only, and keeps them current as the ledger changes.
- A manager session runs on a built-in Manager flow: its tag in the session's header reads `Mg Managing · N open` with its open initiatives, Reviewing while it reviews a worker's form, and Waiting on you while it needs the user.
- A worker under its manager shows its workflow tag on its slim row, and its line no longer names its project.
- A manager session's side pane shows its Initiatives: each open ask the manager took on, with the worker that has it, its workflow size and step, a click opening that worker, and folded Parked and Done counts.
- A manager session's side pane shows its Worker chat: what its workers and the chatroom sent it as a running conversation, newest at the bottom, folded shut by default with the count its manager has not taken in, a click on a sender opening that worker.

### Changed

- A worker's chatroom question, blocker, handoff or result now starts its resting manager, unless the user stopped it; a chatroom post or wake held for a busy or resting session now opens that session's next message.
- A manager session's chat now shows only the user and the manager: the chatroom posts and wakes, worker stop reports, form hand-offs and worker messages the app sends the manager still reach its agent but no longer draw in its chat, also after a restart, and the auri:managing-workers skill has the manager report outcomes and what the user owes in its own words.
- A manager's card in the side bar is high level, three rows: its title with Needs you at the end, a quiet line saying whether it is working, reviewing a worker's form, idle or in error and how many initiatives are open, and its context. Its run time, profile, worker counts, Manager tag and workflow tag are gone, the Answers forms tag moves to its session's header, and a size run inside it shows only in its session.

### Fixed

- A risky command's Allow prompt no longer hides an open form or loses its answers: it shows first in the popup beside the form, a linked worker's Allow shows in its manager's popup for the user alone, and the form's answers still reach the agent.
- A resting or idle worker told of a new manager link or rules now reads the note at the start of its next message, so its first reply already follows them; a note never wakes a worker.
- A chatroom post a session read before it was delivered no longer arrives once more.
- A manager's turn end releases only the held forms whose hand-off that turn took in; another worker's held form or answers, and a hand-off that a later turn takes in, stay held for review.

### Removed

- Session rows no longer show the chatroom's unread badge (`@2`, `3 new`) or the `asks you` activity: unread chatroom posts show only in Chatroom mode and a manager's Worker chat.

## 1.29.0 — 2026-12-03

### Changed

- The turn-end task-list reminder skips a turn that ends while the session's own subagents still run.

## 1.28.2 — 2026-12-03

### Fixed

- A subagent's `intake task` write no longer lands on its main session's task list: the `auri` plugin's checklist hook refuses it, and the subagent leaves the list to the main agent.

## 1.28.1 — 2026-12-02

### Fixed

- A form, primer or audio picker that arrives while the user types in a session's chat box waits hidden in the popup bar instead of taking the focus and the rest of the typing.
- A risky command's Allow prompt no longer swallows the answers to a form the user finishes while the Allow waits: the agent's next `collect_last_round` returns that form's answers, never the Allow.

## 1.28.0 — 2026-12-02

### Changed

- The turn-end task-list reminder comes only after a turn that did work and left the list unchanged, and names the item in progress.
- The session task list is an `intake` session ledger the agent writes with `intake task`, and the app draws it; a new task's list carries over the open items, and the edit gate's denial lists them.

### Fixed

- The task list shows the item in progress as running on every step and in every wave.
- The task list's sent state resets when a workflow claims a new task and on `/clear` (open items carry over), so the edit gate, the turn-end reminder and the re-show after a compaction apply to the new task.
- In a plan run the turn-end reminder and the re-show after a compaction follow the plan's tasks.

### Removed

- The `runsTasks` stage field in a plugin's `auri.json`: every stage's task list now shows running.
- The `set_workflow_checklist` tool: the agent writes the session task list with `intake task`.

## 1.27.0 — 2026-12-02

### Added

- Every layout's kit draws Chat's step line (`kit.stepLine`), tool row (`kit.toolRow`) and a read-only forms question card (`kit.questionCard`), and names a step count as Chat does (`kit.stepCount`).
- Labels has a Read mode: the Read row above the criteria opens the Read queue and a read view of each example with no criterion, read as wrong (`w`) or fine (`f`) with a note, skipped (`s`) and undone (`u`); criterion rows show a `draft` or `parked` Tag and count bad answers by reason.

### Changed

- Labels reads doc-trial's version 2 labels JSON and its Read pass JSON, and the `labels.state` slot counts each criterion's bad answers by reason, its re-confirms and its status.
- The Labels judge view shows the grading block, the conversation in Chat's look and the answer rows, with bad example (`b`, then a reason `1`–`4`), keep for a re-confirm (`K`), the moments to look at (`Ctrl+h`/`Ctrl+l` or a pin), and what the judge reads folded on `za`.

## 1.26.0 — 2026-12-02

### Changed

- The `auri:managing-workers` skill's Intake section tells a manager to keep each request in the domain's intake ledger through the `intake` command, one call per change, with no intake block in replies and the app checklist as a mirror until the app shows the ledger.

## 1.25.1 — 2026-12-02

### Fixed

- The retro strategy docs (`writing-auri-json`, auto-retro and feature-contributions designs) now name every path that deletes a request file: the run closing, a failed launch, a dropped item and the sweep at start.

## 1.25.0 — 2026-12-02

### Added

- A manager session's compaction queues a background retro of the stretch since its last retro, when the retro strategy's `on` lists `managerCompaction`; a later stretch of a manager still in the queue moves that item's end rather than adding a second item.
- `auto-retro.retroNow` with `{ note }` queues a retro of the calling session from its last retro up to now (the `asked` trigger, when the strategy's `on` lists it), and the `auri:managing-workers` skill tells a manager to run it when the user corrects it or tells it how to work from now on.
- Each retro launch whose strategy command holds `{request}` writes a request file, naming each session's trigger, end time (none for a close or a clear), note, its manager when it was a worker, and the chatroom messages its row sent, that name it in `to`, or that a non-system participant posted to no one in its session thread.
- The chatroom's main export `messagesOf(rowId, untilMs)` lists the messages a row sent, that name it in `to`, or that a non-system participant posted to no one in its session thread.
- The managers plugin emits `managers.workerClosed` with the worker's and its manager's rows when a linked worker's row closes, before the link is dropped.
- Saved agent forms record the reviewing session in `reviewed_by` and its changed recommendations, note and the answers it gave itself in `review` when it runs `pass_round` or `answer_round`.

## 1.24.0 — 2026-12-02

### Added

- The Sessions side bar can show a plugin's section above Favorites, with rows nested under a parent row that `za` in the Sessions list or the row's chevron folds and unfolds, and plugins can put tags on a row.
- `start_session` records the session that started each new session, and the new row's `sessionOpened` event carries it as `startedBy`.
- Saved agent forms record who answered them in `answered_by`: `user`, or `reviewer` for a form another session answered.
- A session's forms can go to another session for review first: that session's agent shows each one to the user with `pass_round`, or answers the items it is sure of with `answer_round`; a choice that approves an action always goes to the user.
- The user's answers to a form another session reviewed go back to that session first: its agent sends them on unchanged with `release_round`, or sends the form back to the user with a callout on each item it questions with `return_round`.
- Tagging a session a manager sets its model and effort from the `managers.model` and `managers.effort` settings (`fable` and `medium` by default); the normal pickers change them per manager after that.
- A worker carries a note naming its manager, and the rules its manager set with `set_worker_rules`, at every process start: launch, resume, `/clear` and Clear & make.
- Manager sessions: `<Leader>bm` tags a session a manager, which shows in a Managers section at the top of the side bar with its workers nested under it on slim rows (running time, tokens, project, model and effort). A session a manager starts with `start_session` becomes its worker, and `<Leader>ba` attaches any other session to a manager.
- A worker's forms go to its manager first: the manager reviews them and passes them to the user in its own popup, headed `Form from <worker>`, while the worker's slim row goes idle and the manager's foot line counts it `at manager`. The manager's Answers forms switch (`<Leader>bf`) lets it answer design and scope questions too, and the `auri:managing-workers` skill teaches the manager the whole flow.
- The chatroom board names the manager each session reports to.
- The `auri:managing-workers` skill gives a manager an intake ledger: one row per user request with a route and a state, a line per new request at the top of each reply, and one standing checklist that mirrors the open rows and is never replaced by a single task's list.
- A manager gets a short report each time one of its workers finishes its turn or its process ends, with the worker's workflow stage and the end of its last reply, so it can nudge the worker or ask the user.

### Changed

- A session's popup holds several forms and shows them one at a time, oldest first; its status reads `<n> more` while others wait.
- The chatroom refuses an agent's post outside its reporting lines and names whom to address instead: a worker posts to its manager and the manager's other workers, and a subagent only to the session that started it.
- A manager runs clear-and-make on its own worker at plan ready without the user's Allow; every other risky command still asks.
- A manager closes its own idle worker without the user's Allow; the close queues the worker's retro as the user's close does.
- A manager's chatroom post reaches its worker, or another manager, at once and in full: any kind, also inside a running turn; a worker's question, blocker or handoff to its manager arrives the same way.

## 1.23.0 — 2026-12-01

### Added

- The factory view accepts the hill-climb track factories' reports.
- ask_round questions take an optional kind, choice_reasons (one line per choice) and settle_audit, which the app reads for its decision probes.
- Forms may show an eligible question blind (your pick before the agent's) or with reasons under every choice, at the rates the new forms probe settings set, and record each probe in the saved form.
- A blind question hides the agent's pick until you choose, then shows it with Keep and Switch (only while your first pick differs from the agent's, and never after Keep; Keep has the key `K`); a settle-audit question says the agent would have settled it.
- The forms layout preview's sample (`Space z l o`) shows four probe cards: a blind question, a settle-audit question, and a question in each reasons format.
- Forms probe only in a session where your earlier submitted forms carry your notes or notice comments on at least two items (a form note counts once per form); cancelled, open and auto-answered forms count for nothing.
- Forms occasionally ask the agent for a settle audit after a form with Decided notices, and now and then repeat a past blind question, choices shuffled and unrecommended, to check your picks stay consistent.
- A form the agent sends again after you submitted it no longer repeats its past blind question; one you cancelled still does, and a headless session never gets the settle-audit request.

## 1.22.0 — 2026-12-01

### Added

- The findings card: a shared primitive every layout draws with `kit.findingCard`, showing a factory or hill-climb finding's change, why, performance, confidence, risk and folded sources. The gallery shows its three kinds.

### Changed

- The Factory walk shows each finding as the findings card: what changes, why, performance beside confidence, risk, and sources folded shut. The app reads report schema `factory.report/2`; a layout's `evidence` part is gone, and its `card` part draws the finding with `kit.findingCard`.

## 1.21.2 — 2026-12-01

### Fixed

- A session started from an Inbox thread that names a Jira ticket now opens on that thread as the ask, with the tickets it names and their other threads after it, rather than as work on the ticket with the thread buried in a list.

## 1.21.1 — 2026-12-01

### Fixed

- Factory mode keeps labels and the Review button on one line at narrow widths (the task table scrolls sideways), sets its text to the 13px size, scrolls a long diff line inside the card, and shows the saved reason again after Esc in the reason box.

## 1.21.0 — 2026-12-01

### Added

- Chat replies and forms draw the four explanation blocks the `auri:explain` skill describes, `explain-lens`, `explain-compare`, `explain-walk` and `explain-tour`, as a decision lens, a proposal compare, a mechanism walkthrough and a change tour.
- A change tour reads its code from git at the commit it names, shows the diff's size, and warns when its branch has moved past that commit.

## 1.20.0 — 2026-12-01

### Added

- A toast can carry an action button, such as Open, that runs a command and closes the toast.
- Factory tab (`Space k f`): this week's scheduled agent runs, the changes they propose, a one-at-a-time review of each, and Apply, which carries out your decisions in one session.

## 1.19.0 — 2026-12-01

### Added

- Labels mode (`Space k l`) labels doc-trial grader examples: each criterion's progress, its examples filtered by home and state, the judge's text, and the keys y, n, a, s, i, x and u; a plugin binds it with the `labels` key in `auri.json`.

## 1.18.0 — 2026-12-01

### Changed

- The forms skill and relay README describe the planned form probes (blind first picks, reasons under every choice, settle audits and repeat questions) and the question fields `kind`, `choice_reasons` and `settle_audit`, marked planned until the app draws them.

## 1.17.0 — 2026-12-01

### Added

- The `fonts.terminal` and `fonts.terminalSize` settings pick the session terminal's font and size apart from the code font, such as a Nerd Font for prompt icons.

### Changed

- The session terminal draws with WebGL, so its text sits on an even grid and reads as sharp as a native terminal; it falls back to the old renderer when WebGL is unavailable.

## 1.16.0 — 2026-12-01

### Added

- The `auri:explain` skill describes the decision lens, proposal compare, mechanism walkthrough and change tour blocks, which the app will draw once the `explain` plugin is built.

## 1.15.1 — 2026-11-30

### Fixed

- The Sessions side bar scrolls to the selected session's row whenever the selection moves, as by the next and previous session keys.
- A forms choice picked by its number key or by Accept scrolls into view when it sits below the fold of a long card.
- Every text box scrolls its cursor into view when it takes focus by a key, as the forms notes box and the chat composer do.

## 1.15.0 — 2026-11-26

### Added

- Each session has a terminal in a drawer under its tabs: `Space b t` or Ctrl+backtick opens it, and an agent types a command there for you to run with Enter.

## 1.14.0 — 2026-11-26

### Added

- `docs_index.py loads-check <session id>` lists each file the session's folder loads at launch that a main, subagent or post-compaction instructions load left out.
- A scheduled task can be attended: its runs start with headless off, so a form waits for you, and run only while the app is open; a time missed while it is closed runs when the app next opens.

### Changed

- The session host starts at login only while an unattended scheduled task is active; attended tasks alone no longer turn it on.

### Fixed

- A restored retro row whose process ended before its history was read no longer closes as start-failed.
- A restored retro row whose history cannot be read yet (its harness or profile missing, or the session host not yet answering its list) stays open until chat reads it, and closes as soon as it can; one whose history this app can never read (its process runs in another app version) stays open without holding the retro queue, so the next retro starts.
- A restored row's history waiting on the session host is read once the host answers, also when the host first failed to start or let a list go unanswered; before, it could wait until the host restarted.
- A retro whose session ends before its first turn, or a restored retro row that never ran, closes with a log line naming the lost retro, and the next queued retro starts; before, the queue waited forever or the row read finished.

## 1.13.0 — 2026-11-25

### Changed

- The app's own tool descriptions, tool results, wake message and UI (labels, buttons, prompts, toasts, settings and the layout preview's sample) call a batch of questions a form rather than a round, so an agent and the user see one word; tool names, outcome values, saved files and command ids are unchanged.

## 1.12.0 — 2026-11-25

### Changed

- The sample Small, Medium and Spike workflows take the reported steps `make`, `review` and `close` in place of `build`, `check` and `land`, matching their stepper words; stage ids and slots are unchanged, so saved flows keep their place.

## 1.11.0 — 2026-11-25

### Changed

- The sample workflows' stepper words follow the sample plugin's renamed steps: Small reads Explore › Make › Review › Close, Medium Interview › Make › Review › Fix › Close, and Spike Interview › Make › Review › Close; the reported step values stay `build`, `check` and `land`.

## 1.10.0 — 2026-11-25

### Changed

- The `auri` skills, the relay README and the relay's and AskUserQuestion hook's messages to the agent call a batch of questions a form rather than a round, and use the user's other agreed words (approval, main agent, checklist pass, features folder, commit, merge or push); no rule or behaviour changes, and tool names such as `ask_round` stay, and the app's own tool descriptions and results still say round.

## 1.9.0 — 2026-11-25

### Added

- A permission review: each approval, a chat permission card or a risky app-command confirm, is read by a separate model, `sonnet` by default (`claude-code.askModel`), that sees only the call. The card shows its one-line summary and an approve or deny verdict with the risk.
- Permission cards show the call's target line and fold the full call into a Full call dropdown that wraps instead of scrolling sideways.

## 1.8.0 — 2026-11-25

### Added

- A chatroom post reaches a session in another project by its title; the conversation goes on in that project's room,
  and the reply, the unread line and the idle wake reach the sender there.

## 1.7.0 — 2026-11-25

### Added

- Inbox marks an item seen once the cursor rests on it, and shows unseen items with a dot and a bold title.
- Inbox groups its sections and the All list into Threads and Digest, with a `digest` tag on channel summaries.
- Inbox shows a thread as a chat: people's initials icons on the left, your own messages on the right.

### Changed

- Inbox shows compact one-line rows, and its head reads only when the work was last updated.
- Inbox section counts, the activity bar count and the Dock badge count only unseen items.
- The Board's status line reads only when the work was last updated.
- A failed update stays shown until a sweep succeeds, and a waiting sweep reads Update queued.
- A reply that fails to send stays in its box.

### Removed

- The worker no longer writes draft replies: the reply box starts empty.
- Digest items take no reply, in the Inbox or from the Board.

## 1.6.0 — 2026-11-25

### Added

- The shell.activityBar setting orders, groups and hides the activity bar's modes, overriding each plugin's suggested
  place.
- Space v p pins the activity bar open with each mode's name and key.
- A mode can show a count on its activity bar item.
- Inbox marks its activity bar item with its Needs you count.

### Changed

- The activity bar groups its modes with dividers, puts Practice, Gallery and Settings at its bottom, and peeks each
  mode's name on hover.

## 1.5.0 — 2026-11-24

### Added

- A detail pane on the Board and the Inbox: the cursor card's Jira ticket (fields, description, comments, subtasks and
  linked issues) or Slack thread (root message and replies), fetched by each sweep and shown beside the cards.
- Comments on Jira tickets from the Board pane: `i` enters the comment box, `Cmd+Enter` posts it through a worker job.
  A comment equal to one still posting is refused.
- A reply box on every open Inbox thread's pane, filled with the worker's draft where one exists.
- `work.detailComments` and `work.threadReplies` settings: how many recent Jira comments and Slack replies a detail
  keeps.

### Changed

- `Enter` on a Board or Inbox card opens and closes the detail pane instead of opening Jira or Slack.
- `gx` opens the card's Jira ticket or Slack thread.
- Inbox cards no longer carry the draft box or buttons, which moved into the detail pane, and hide their summary while
  the pane is open.

## 1.4.0 — 2026-11-24

### Added

- Builds mode shows the selected build beside the list: its links, its files and its jobs as boxes with arrows from
  each job's prerequisites. `Alt+l` or `Enter` moves into the graph, `h`/`j`/`k`/`l` step between the jobs, `gg`/`G`
  go to a column's first and last job, `s` saves the job's log to Downloads and `o` opens the job's own page in the
  backend.
- A tracked game's kinds take `downloads`: files such as a build's Android zip in a synced Drive folder. Each shows as
  a button once it exists, and `s` on a build copies it to Downloads and shows it in Finder or Explorer.
- Local builds save their log too.
- A build's finish message names the path of each file the build has ready.
- Each build in the session hub has an Open in Builds button.

### Changed

- `Enter` on a build moves the keys into its job graph; the build's detail no longer opens under its row.
- A layout's `buildDetail` part no longer applies: the detail pane is drawn by `detail`, `buildHeader`, `jobGraph`,
  `jobPanel` and `detailEmpty`.

### Removed

- The `builds.openDetail` command: a `keymap.json` bind naming it does nothing.

## 1.3.0 — 2026-11-24

### Changed

- Python bytecode (`__pycache__/`, `*.pyc`) is ignored in the app repo, as it was in `ai`: running the agent plugin's
  Python tests no longer leaves untracked files that fail the changelog lint.

## 1.2.0 — 2026-11-24

### Changed

- The app moved out of the `ai` repo into its own repo, `JonathonWigley/wigley-ai-gui`, with its history: clone it on
  its own, and install `auri` for terminal sessions from that clone.

## 1.1.0 — 2026-11-24

### Added

- Every code block in chat, docs, forms and practice shows a copy button in its corner on hover; a click copies
  the block's code and toasts Copied.
- The app ships its own agent plugin, `auri`, in `agent-plugin/`: the MCP relay, the chatroom, checklist and
  AskUserQuestion hooks, and skills for forms, visuals, chatroom, workflows and checklist, backlog format, primer,
  audio picker, live view and writing `auri.json`. App sessions load it through `--plugin-dir`; terminal and Codex
  sessions install it from `.claude-plugin/marketplace.json`.
- Any agent plugin can bind the app's workflows, plan format, retro, backlog, docs and live view through an
  `auri.json` at its root. Each feature shows an empty state until a plugin binds it.
- Settings choose between installed strategies: `auto-retro.strategy`, `backlog.strategy`, and an on/off list of
  declared workflows, `workflow.off`.
- Every app session starts on a built-in Checklist flow, and the `auri` hook holds edits until the session sends its
  checklist.
- `README.md`, this changelog and an MIT `LICENSE`. `npm run lint` fails when a branch changes app code without a
  changelog entry, and a test fails when the README leaves out a plugin, tool, setting, skill or hook.
- `npm run lint` also fails when app code names one user's setup (`npm run lint:boundary`), and
  `npm run changelog:release` moves the Unreleased entries under a version heading and bumps the app and `auri`
  plugin versions together.
- Inbox mode (`Space k i`): your Slack threads sorted by what needs you, with drafts ready to send, snooze, dismiss and
  restore, a ticket filter, and a Dock badge counting what needs you.
- Board mode (`Space k j`): your Jira tickets and local tasks in columns, with moves you make by key, button or drag and
  moves the app suggests from your branches, commits, pull requests and sessions.
- Background sweeps of Slack and Jira by unattended worker sessions every `work.intervalMinutes` while the app runs, or
  at once on `W`, with the `work.*` settings for channels, keywords, the Jira query, the Board columns and each signal's
  column. Worker sessions run with permission checks off, and launch only in the installed app's live run: the dev app
  queues jobs and logs each one not launched.
- Builds mode (`Space k m`) shows the CI and local builds of the games each machine tracks in
  `builds.backends`: a side bar of games, each build's branch, commit, progress and who queued it, and an All feed
  with All, Running and From sessions filters. `q` or `Space m q` queues a build or a build set on a branch.
- A session shows its newest build on its row (`building` while it runs) and every build it queued in the hub's
  Builds section, and the app messages the session when a build fails a job and when it ends.
- Agents queue builds with `builds.queue` and offer one at a wrap-up with `builds.offer`; the offer card above
  the composer queues it (`Space m m`) or dismisses it (`Space m x`). The `auri:builds` skill teaches both.
- Build backends are plugins: `builds-teamcity` over the TeamCity CLI, and `builds-local`, which runs a
  command per build kind in a game's clone.

### Changed

- The MCP server is `auri`, so Claude Code names its tools `mcp__plugin_auri_auri__<tool>`.
- Workflows are declarative config. `workflow.autoStart` replaces the Large workflow's auto Clear & make settings,
  and `workflow.layout` replaces the four level layouts.
- The Unity pool plugin is off by default, and `unity-pool.scriptPath` names its script.
- The `auri` skills and the docs-index README match the landed app: the workflows-and-checklist skill says how an
  unknown workflow step is refused and when to leave the checklist as it is, and the docs-index README names where the
  pointer check's parser copy lives.
- The "No workflow" tag on a working session is a per-workflow opt-in (`flagsUnclaimedWork` in `auri.json`); with no
  workflow opting in, a session on the Checklist flow is never tagged.
- Docs with no installed plugin naming a wiki page shows "No installed plugin names a wiki page", and the wiki's
  Main page follows a binding change without a restart.
- Docs no longer rebuilds its index at launch.
- `wigley-land` cuts the app release itself: after the rebase it runs `npm run changelog:release` and commits the
  version bump as the branch's last commit.

### Fixed

- The `auri` checklist hook shows the session's workflow step as well as its list again after a compaction.
- A missing hook script no longer blocks a session; the hook fails open.
- A session saved on one of the retired built-in Spike, Small, Medium or Large workflows opens on the Checklist flow with its checklist.

### Removed

- The built-in Spike, Small, Medium and Large workflow plugins, and the settings `auto-retro.folder`,
  `workflow-large.autoClearAndMake`, `workflow-large.autoStartSeconds` and `workflow-*.layout`.
