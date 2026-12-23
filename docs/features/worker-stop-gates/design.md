# Worker stop gates

**Contents**

- **Intent** — why a worker's stop is gated and its result checked.
- **Practice** — where this follows other harnesses and where it differs (research R44).
- **Check runs** — the `checks` plugin: which Bash calls are checks, when a check is fresh, and which of a session's
  commits reached a remote.
- **The stop gate** — what blocks a worker's stop, the nudge text, and the two-nudge limit.
- **Worker facts** — what a `worker-stopped` event carries, read from git and the check runs.
- **The manager's send-back** — what the manager does with the facts.
- **Out of scope** — what this design leaves to other work.

## Intent

A worker of a manager must not stop with failing checks or with work it never reported, and its manager must see
what the worker did as facts the app read, not as the worker's claim. Manager drag reorder shipped in 1.63.0 with
tests green and renders signed off, yet a real press-and-drag did nothing: a passing unit run is not proof that a
UI change works, so a live drive run is a check like any other, and a change to UI files needs a fresh one.

The user settled the design in form 1796590457-7df1a057: block an unreported changed turn; block on a failed or
stale check run, read from the worker's own tool calls, with check commands named in the plugin's `auri.json`; two
nudges, then let the stop through, marked; the manager sees tests, diff stat, deleted or skipped tests, commits with
push state and the gate's outcome; the manager sends work back by rule, at most twice, then raises it to the user; a
live drive run is a check kind; only workers of a manager are gated.

## Practice

Research R44 (`~/Documents/ai/wigley-agents/research/reports/2026-12-06-worker-stop-gates/report.md`) checked how
other harnesses gate a stop and review a result.

**Follows:**

- **The stop gate is a bounded nudge, not a verdict.** Hermes's verify-on-stop nudges a worker at most twice, and
  only when edited code has no fresh passing check (R44.1); its Kanban worker must end on a terminal board call, gets
  two nudges, then is booked as a protocol violation (R44.4). Here: two nudges, then the stop goes through, marked on
  the manager's event with what was missing.
- **Evidence is read, not claimed.** Hermes reads command exit codes and required CI checks (R44.2, R44.7); Gas Town's
  `gt done` reads a clean tree and a commit (R44.19). Here the check runs come from the worker's Bash calls and their
  results, and the diff, deleted tests and commits come from git.
- **The send-back goes to the same worker.** Hermes's `kanban_request_changes` returns the card to the worker that
  did it (R44.5). Here the manager sends a `handoff` to the worker naming the fact.

**Differs:**

- **The send-back is capped at two, then the user decides.** Hermes has no round cap (R44.6); Grok Build, Cursor,
  OpenHands and CrewAI cap their loops at 3 to 5 (R44.20, R44.22, R44.23). The user's managers already cap form
  send-backs at two (managers/D29), and this cap matches it.
- **Freshness is the tree's content, not a clock.** Hermes's exit codes go stale after an edit only by time order
  (R44.2). Here a check run records the work tree's content id when it finishes, and it is fresh while the tree still
  has that content.
- **Deleted and skipped tests are read at every stop.** No harness found does this at a stop; it exists only as a
  reviewer's practice card (R44.9).
- **A live run counts as a check.** Only evaluators that drive the running app with real input catch "tests green but
  it does not work" (R44.24, R44.25), and none of them sits in a stop gate. Here a project names its live-run command
  as a check kind, with the UI paths whose change needs it, and the drive skill holds the real-gesture rule (R44.26).

## Check runs

The `checks` plugin owns which Bash calls are checks and whether each is fresh. It reads the `checks` section of
every installed plugin's `auri.json` (merged, like `liveView`; the `writing-auri-json` skill, checks):

- `commands`: each `{ "kind", "repo"?, "paths"?, "whole"?, "program", "words", "valueFlags"? }`. `kind` is any name
  (`tests`, `live`, `typecheck`); `repo` limits the entry to clones whose origin repo name it is; `paths` are
  repo-relative globs whose change needs a fresh passing run of this kind; `whole` makes a run with arguments past the
  pattern's words (a filtered run, `npm test -- a.test.ts`) count for nothing; the rest is a command pattern, matched
  as `liveView` matches.
- `testFiles`: each `{ "repo"?, "files", "skipMarkers" }`: the globs of test files, and the line texts that skip a test
  (`it.skip(`, `[Ignore`).

A **check run** is a main-agent or subagent Bash call of a session whose command matches a `commands` entry, read
from the chat's tool entry when its result arrives: its kind, the command, `passed` (the result is not an error, which
Claude Code sets on a non-zero exit), the time, and the **root**, the clone the command ran in (the folder its line
`cd`s into, else the folder the call started in, taken to its git top folder; a line whose `cd` the matcher cannot
read, such as `cd "$X"`, records no run, since the root is unknown). Brackets end a segment: a `cd` inside `( … )` does not
reach the segments after the `)`, a `cd` inside `{ … }` does, and an unquoted `#` at a word's start comments out the
rest of the line. The folder a call started in is the one the `checks.bashCall` hook
(`agent-plugin/scripts/checks/hook.py`, before each Bash call) reports, so a `cd` carried over from an earlier call
counts; a call with no report starts in the session's folder. When the run finishes the plugin records the
root's **content id**: the tree id of the working tree, untracked files included and ignored files left out, written
through a temporary index so the clone's own index is untouched.

The line's exit code speaks for a matching segment only when the segment is last, or only `&&` joins follow it (then
only a passing line counts); a segment followed by `|`, `;`, `||` or `&` records no counted run, so `npm test | tail`
proves nothing, and neither does a backgrounded call. Once the line turns pipefail on (`set -o pipefail`, a
`set -euo pipefail` flag group, or zsh's `setopt pipefail`, run unconditionally in the line's own shell: outside any
group, not after `&&` or `||`, not piped or backgrounded), a `|` no longer hides the exit code: `set -o pipefail; npm
test | tail` proves a pass, and a failing such line records an uncounted run. A line records one run per kind and
root, its last matching segment winning.

A matching segment that ran but proves nothing is kept as an **uncounted run** with its reason: `exitHidden` (its
exit code hidden by a `|`, `;`, `||` or `&`), `filtered` (arguments past a `whole` command's words), `backgrounded`
(the call ran in the background) or `pipeFailed` (piped under pipefail on a line that failed, which a segment after
it may have failed), and the command as a worker would run it (`npm test`, `python3 unity.py …` for a script). A
segment `&&` joins to a line that failed records neither, since it may never have run, and a counted run of the same
kind and root on the line wins over an uncounted one. The record keeps an uncounted run only while no counted run of
its kind and root came after it.

A session's **roots** are the clones it may change: the git top folder of the session's own folder, of each file its
agents wrote (`fileWritten`), and of each check run. A session's record starts when chat opens the session, so a
session opened before the checks plugin started (the plugin enabled or restarted at runtime) has no record.

The plugin also records the **commits** each session's own Bash calls make (`own-commits.ts`), in `commits.jsonl` in
its data folder (`commit-store.ts`), each with the session, clone and branch, kept 30 days and past the session's end.
It reads git when a call that runs `git commit`, `cherry-pick` or `revert` (after a shell keyword such as `then` too),
or prints git's `[<branch> <sha>]` commit line, gets its result or ends without one, one call of a session at a time.
It fails closed, since a commit missed reads as pushed:

- A commit command records every commit its folders' HEAD reflogs got while the call ran, a peer's in the same
  checkout included. An unreadable folder adds the session's clones, unless the call runs `git init`.
- A printed sha no reflog gave is looked up in the clones the session and the call used, and recorded if no older than
  the call. If none holds it, a commit command without `git init` keeps it as unresolved.
- A commit in a clone with no remote is left out everywhere: it could never be pushed.
- A commit command leaves an **unread** sentence, saved until the call is dealt with, when git cannot be read for it
  (retried on each `commitsOf` until a restart), or when: no commit or printed sha; a folder's reflog does not reach
  back past its start; no `nothing to commit`, `git init` or failure with output. With a spelled-out folder in no clone,
  another clone's commit does not count, nor a failure that does not call the folder or repository missing. An
  unreadable saved file leaves one too.
- A re-attach replays the calls made while the app was closed, skipping those dealt with. A replayed call older than the
  record leaves no unresolved sha or sentence. Check runs drop replayed calls: the content they ran on is gone.

`commitsOf` answers with the recorded commits and the shas its caller names, each `pushed`, `unpushed`, `lost` or
`unknown`, and the `unread` sentences. It first waits for the session's commit commands running when it is asked, until
their result, or their turn or process ends. A session chat has not opened since the app or this plugin started, with
nothing on record, is unread.

It judges (`commit-push-state.ts`) by the refs each clone holds, with no fetch:

- A commit a remote holds is `pushed`.
- Otherwise the newest of its copies on refs (same author, author date and subject, itself included) decides,
  `unpushed` winning a tie.
- With no copy, its rewordings (same author and author date) are `pushed` only when all of them are; failing those,
  the newest later commit with its author and subject, a `fixup! ` or `squash! ` prefix aside, decides.
- Otherwise it is `lost`, as when neither its checkout nor main clone is still one.
- An unresolved or named sha no clone holds is `unknown`, but a named run of digits is skipped as a count.

A recorded commit judged pushed is saved and never judged again, so a squash-merge or deleted branch cannot make it `lost`.

Known gaps:

- A commit a background Bash run makes after its call settles is not recorded (a follow-up).
- Two sessions committing in one checkout at once each record, and are held by, the other's commit.
- A quiet commit in a folder the command does not spell out goes unnoticed when the call records another from the
  session's clones, made in the same seconds.

A kind is **required** in a root when the root's files changed since its base (below) match the `paths` of the kind's
entries (pooled; a rename counts by its old and new path), or when the kind has no `paths` and its last run failed.
Its **state** in that root is `passed` when its last run there passed and no file matching its `paths` changed between
the run's content id and the root's now (a kind with no `paths`: the ids are equal), `failed` when its last run
failed, `stale` when its last run passed but such a file changed since (or its content id could not be read), and `none` when
it never ran there. Each state also lists the changed `paths` that require the kind, which the never-ran line names,
and carries the kind's last uncounted run in the root, when one came after its last counted run there.

## The stop gate

The `stop-gate` Stop hook (`agent-plugin/scripts/stop-gate/hook.py`) asks the app's `managers.stopGate` handler at
each stop of a main agent in an app session, a continuation of an earlier block included, never for a subagent. The
handler answers only for a worker of a manager; any other session passes. It lets the stop through when the facts
take over 2 s to read.

A stop is **blocked** when either holds:

Both rules judge the work since the worker's last stop that went through, its **window**: a blocked stop's
continuation is the same piece of work, and a let-through or a clean stop closes it. The gate compares each root's
HEAD and content id with a **baseline**. A baseline is read at a window's start only for the worker's first window or
after a forget (the session closed, ended or cleared, or the gate heard an event of it while it had no manager);
after that it carries from the last stop that went through, judged or not, so a change made by a Bash call alone
counts. Of the baseline reads started for a worker, only the last one records. Two limits follow, both as built: a change another session makes to the clone between windows
counts against the worker, and a Bash edit in a root the gate first sees, made before its first baseline read
settles, is in that baseline and so missed. A stop whose read spans a forget or a
finished turn answers no block and records nothing.

- **Silent stop.** The turn ends with no terminal action: none of a result, blocker or question sent to the manager
  from the worker's main agent since the run started (the run start of `docs/features/managers/design.md` § Worker stop events, not the window's), an open form the worker owns, or a plan hold that the turn's
  end begins (a plan ready, or a revision held again: the workflow plugin's `reviewerAtTurnEnd`, since the hold comes
  after the stop; a hold from an earlier turn tells the manager nothing new and does not count). A ticked plan box
  is no terminal action. An `answer` sent to the manager counts once the worker has no open work: no open item on its
  task list, or on its plan once one is read (the workflow plugin's `hasOpenWork`, which reads the ledger again first).
  A plan held for review, and a list that cannot be read in time, count as no open work.
  A silent stop blocks whether or not the work changed a root, since the manager learns of a run only
  through its terminal action. A stop while the worker's own subagents or background tasks still run is quiet: no
  nudge, and no wake of the manager.
- **Check not passing.** A required kind's state is `failed`, `stale` or `none` in a root the work changed, and the
  worker sent the manager no `blocker` or `question` since then (a worker that asks for help may stop with a failing
  check).

The block's reason names each missing item and how to clear it, one line each, then `Stop blocked <n> of 2 by the
worker stop gate.` `<root>` is the clone's folder name:

- `You ended your turn with no result, blocker, question, open form or plan hold. Send your manager a result, blocker or question, or ask the user in a form.` (the silent stop, one line whether or not the work changed a root)
- `You answered your manager, but your task list still has open items. Go on with them, mark the finished ones done, or send your manager a result, blocker or question.` (the silent stop of a worker that sent an `answer` with open work left)
- `This work changed <root> and reported nothing: send your manager a result, question or blocker, or tick the plan box.` (work changed a root with no mail since the run started, no open form, no hold for its manager and no plan box ticked since the window began, and no subagent or background task running)
- `<kind> is not proven: the last \`<command>\` in <root> at <HH:MM> <reason and fix>`, in place of the lines below
  when the state carries an uncounted run. By reason: `hid its exit code behind a \`|\`, \`;\`, \`||\` or \`&\`. Run
  \`<check>\` again with only \`&&\` after it, or start the line with \`set -o pipefail;\` to pipe its output.`; `ran
  part of the check, which counts for nothing. Run the whole \`<check>\` with no arguments past it and only \`&&\`
  after it.`; `ran in the background, so its exit code never arrived. Run \`<check>\` in the foreground.`; `failed
  under pipefail, and the failure may be a command piped after it. Run \`<check>\` again with only \`&&\` after it to
  see its own result.`
- `<kind> failed: the last \`<command>\` in <root> failed at <HH:MM>. Fix it and run it again, or send your manager a blocker naming the failure.`
- `<kind> is stale: <root> changed after the last passing \`<command>\` at <HH:MM>. Run it again.`
- `<kind> never ran: <root> changed <path> and more, which need a passing <kind> run.` (` and more` only when more
  than one path needs the kind; with no path known, `<kind> never ran: <root> changed files that need a passing <kind>
  run.`)

**Two nudges.** The handler counts the blocks of one worker since its last stop that went through. The first two
stops with something missing are blocked; the third goes through, and the gate's outcome (`letThrough`, with what
was still missing) rides on the manager's event. A blocked stop's outcome rides there too. The gate keeps an outcome
until an event carrying that same outcome is sent: a deduped repeat clears nothing, and an outcome set while an
earlier event's facts were being read waits for the next event. A stop with nothing missing goes through and resets
the count. A let-through silent stop wakes the manager (`docs/features/managers/design.md` § Worker stop events). Claude Code's own block cap (8 in a row, R44.10) is never reached.

**Unjudged stops.** A finished turn (`chat.turnFinished`) reaches the gate before the stop reports do, and tells it
that the turn's stop went through even when no verdict came back: the hook gave up, the user interrupted, a facts read
timed out or failed, or the process ended. The gate closes the open window and re-reads every root's baseline, and
the next window's stops wait on that read. A block still standing becomes a let-through, flagged, naming what was
missing, and the next turn's stop counts from `Stop blocked 1 of 2 by the worker stop gate.`

## Worker facts

Each `worker-stopped` event's `data.worker` carries the worker's facts (`facts`, `gate`, `flagged`), read when the
event is built and waited on for 5 s (past that: `Facts not read: timed out.`), for each root:

- `branch` and `base`: the merge base of HEAD with the clone's default remote branch (`origin/HEAD`, else
  `origin/main`); with no such branch or no common ancestor (an unrelated or shallow history), the first HEAD the
  session saw; with an unborn HEAD, the empty tree. `base` is never null for a root that reads.
- `diff`: files changed, lines added and removed, from `base` to the working tree, untracked files included.
  A submodule whose files differ from its checked-out commit counts in the content id by its own content id, nested
  submodules included. The diff and the changed paths show it as one path, the submodule's own, never the files inside
  it: a kind's `paths` and the `testFiles.files` globs match that path alone. So an edit inside it makes a passing run
  stale for a kind with no `paths` or with `paths` that match the submodule's path, and a test deleted or skipped
  inside it shows in neither list below.
- `deletedTests`: test files (`testFiles.files`) deleted since `base`, and test files renamed to a path no
  `testFiles.files` glob matches, by their old path.
- `skippedTests`: lines added since `base` in test files that hold a `skipMarkers` text, as `path:line`. A
  text that starts with a word character counts only at a word start, so `wait.skip(` holds no `it.skip(`. In a
  TypeScript or JavaScript, C# or Python file the text counts only as code: the file is read whole at the content id
  and every string literal and comment blanked (`checks/main/code-text.ts`, which maps extensions to syntaxes), so a
  marker a test writes into a fixture string or names in a comment is no skipped test. In a file of any other
  extension the text counts anywhere on the line.
- `commits`: the commits since the HEAD of the worker's last run-ending `worker-stopped` event, whether or not it
  needed the manager (since `base` on the first), newest first, each with its subject and `pushed`, true when a remote
  branch holds it. It lists every commit of the clone in that range, the worker's own or not.

and for the worker: `checks`, each required kind's state per root with its last command, time and the changed paths
that require it; `gate`, the outcome (`nudges`, `letThrough`, `missing`) of the stop the gate last blocked or let
through, or null when the gate has blocked nothing since the last run-ending `worker-stopped` event; and `flagged`,
how many of this worker's run-ending events, in a row, carried a flag, whether or not they needed the manager. `facts` is null when the read
timed out or failed. An event is **flagged** when a check is not `passed`, a test is deleted or skipped, or the gate
let the stop through, which flags it whether or not the facts were read. An event with no flag whose facts, or one
root's, were not read is **unknown**, never clean. A deleted or skipped test flags every such event while it lasts, like a check that does not
pass; nothing remembers which tests an earlier event reported. Unpushed commits flag nowhere, by decision: the event
shows each commit's push state and the manager judges it. A run-ending event, whether or not it needs the manager (a worker that handed on through a terminal action
included), carries the facts, advances the streak (a flagged event adds one, a clean one resets it, an unknown one leaves it as it was) and moves the
commit heads, so the next event's commits are the work done since. An event of a stop while the worker's own tasks
still run carries the facts but leaves the streak and the commit heads as they were. A held event carries the earlier streak without
counting itself.

The event's body adds, after the worker's last reply, one line per fact and root, prefixed with the clone's name when
there are several roots: `Checks: tests passed 14:02 · live stale (14:05).`, `Diff since <sha> on <branch>: <n>
files, +<added> −<removed>.`, `Deleted tests: …`, `Skipped tests: …` and `Commits since the last report: <n> (<m>
pushed): …` (each list shows five entries, then `and <n> more`; the kinds share one `Checks:` line, joined by ` · `).
Then one gate line (`Stop gate: blocked 1 time, cleared.`, `Stop gate: blocked <n> times, cleared.` or `Stop gate:
let through after <n> nudge|nudges; missing: <first line>`, with ` (and <k> more)` when more than one line was missing)
and `Flagged stops in a row: <n>.` when `flagged`
is past 0.

A root that fails to read (git missing, a root deleted) shows as `Facts unknown for <root>: <reason>.` and never holds
back the event. A removed linked worktree whose last live read the runs kept (`SessionRoot` in `check-runs.ts`) reads
its commits from its main clone instead (`session-facts.ts`): its commits and their push state show, with no diff,
tests or check states. The runs stop reading such a root once a read after a good one fails with its folder gone, and
log a failed read only while the folder is there. A failed read of one fact is narrower: a check run whose tree git can no longer read is
`stale`, and a `since` commit git no longer holds falls back to `base`. When facts are null the body says why in place of the fact
lines, `Facts not read: timed out.` or `Facts not read: <error>.`, and the log carries `stop report: facts of <title>
timed out` or `stop report: facts of <title> not read: <error>`.

## The manager's send-back

`agent-plugin/rules/manager-reference/worker-events.md` § A stop's facts and flags holds the rule: a flagged event
goes back to the worker as a `handoff` naming each flag, unless the worker's own message accounts for that flag in so
many words (a test the plan deletes, a check the user waived). From `Flagged stops in a row: 3` the manager asks the
user in its own form about each flag, with what the worker said, unless the worker's own message accounts for that
flag the same way: a flag the worker accounted for goes neither back to the worker nor to the user, so a test deleted
on purpose, which flags every event while it stays deleted, never reaches the user.

## The result hold

A linked worker's `result` to its manager is held until the stop report of the turn that sent it, so the manager reads
the result and its stop in one message (`managers/main/result-hold.ts`; the mailbox's `holdResults` and
`releaseMessage`).

- **When it holds**: a main-agent `result` from a real worker row to the manager it is linked to. The message is stored
  and logged as sent, and its cards close from the send, not the release, by the result's text and the push state of
  the worker's commits (`docs/features/managers/design.md` § Result cards and install cards); only delivery waits.
- **The release**: each turn end of the worker tells the hold once its stop report is handled, whether a report was sent
  or not. A held result is tied to its turn: the stop releases only the results sent in that turn or earlier, in send
  order. A stall mark releases nothing; only the stop or the cap does. The last result released carries `Stop of this
  turn:` and one of these lines:
  - the fact lines with `Flagged: yes|no|unknown`
  - `not reported (<reason>)`: the turn ended and no report was sent
  - `worker-ended`: the worker process ended
  - `worker closed`: the worker was unlinked
  - `manager closed`
  - `not landed after 60 s`: the cap

  Then comes `Follow-ups not started:`, a fresh read of the manager's cards on the `follow-up` route in state `new` or `routed` with no worker
  row and nothing waiting on the user (no `ask`, no `waits`), by `rank`, unranked last, ties by id number. A gate-blocked turn is no stop, so it waits for the final one.
- **The cap**: 60 s from the first held result of a turn, per turn. A result still held then releases with `Stop of this turn: not landed
  after 60 s`.
- **Every recipient waits, one gets the blocks**: each recipient of a held result waits for the same release, but only
  the manager's copy carries the appended blocks.
- **Other releases**: a worker unlinked, or a manager closed, releases at once with `worker closed` or `manager
  closed` as the stop line; disposing the hold, on a hot reload or quit, owes each held message with no block. The suffix lives in memory only, so
  an app restart re-owes a held or released result without its blocks.
- **The appended blocks**: the follow-ups list shows ten cards, `- <id> · rank <n>|unranked · <name>`, then `- and <n>
  more`. The read waits 10 s; past that or on an error the block reads `Follow-ups not started: unavailable (<why>)`;
  with no card, `Follow-ups not started: none`. A ledger that cannot be read never reads `none`.
- **Stale cards**: after the follow-ups block, from the same read,
  `Stale cards:` lists the manager's open cards whose `updated` is older than the managers `staleCardHours` setting
  (default 24), oldest first: ten lines `- <id> · <state> · <n> h since its last event · <name>`, then `- and <n>
  more`. It skips a card in the follow-ups block, a parked or captured card, a card with `waits`, a card with a
  `when`, and a card whose `due` is still ahead. The same `unavailable (<why>)` and `none` forms apply; a `staleCardHours` of 0 leaves the block out.

## Out of scope

- The look sign-off gate (V6), the subagent finish seam (G5), commit and push events (G3), the close-time check
  (G10) and prompt or agent hooks (G12): their own follow-ups in `docs/features/followups.md`.
- The drag-reorder root cause: fixed in 1.67.1 by its own worker. This design adds only the check kind and the drive
  skill's real-gesture rule.
- Sessions with no manager: no gate.
