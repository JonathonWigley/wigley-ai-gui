# 03 — App takeover and hand-off commands

Status: done
Type: Task
Rung: deep · crosses the managers change queue, chat's close and sessions' title through async lifecycle steps whose order decides whether workers are released
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files (app):
- modify `src/plugins/managers/manifest.ts` (two commands, manifest comment)
- modify `src/plugins/managers/contract.ts` (channel `handOff`)
- modify `src/plugins/managers/main/managers-state.ts` (reducer `tookOver`)
- test `src/plugins/managers/main/managers-state.test.ts`
- create `src/plugins/managers/main/take-over.ts`
- test `src/plugins/managers/main/take-over.test.ts`
- modify `src/plugins/managers/main/start.ts` (wire `takeOver` command and `handOff` channel)
- test `src/plugins/managers/main/start.test.ts`
- create `src/plugins/managers/page/hand-off.ts`
- test `src/plugins/managers/page/hand-off.test.ts`
- modify `src/plugins/managers/page/start.ts` (page command `handOff`, picker)
- test `src/plugins/managers/page/start.test.ts`
- modify `src/plugins/managers/main/selftest-script.ts` (group `hand off picker`)
- modify `README.md` (skills table row, managers plugin row)
- modify `CHANGELOG.md` (`## Unreleased`)
- modify `AGENTS.md` (§ Running and testing: the managers self-test line names the hand-off picker; the chat-contract paragraph's list of chat exports to managers, near line 616)

Consumes: nothing from another task. Existing members: `chat.launch(LaunchRequest)`, `chat.close(sessionId, 'user')`,
`chat.profileOf(sessionId)`, `sessions.setTitle(sessionId, 'user', title)`, `coreAgentHarnessesSlot`
(`src/contracts/core-state.ts`), `chatSessionSlot` (`ChatSessionInfo.projectDir`, `.profile`), the list picker
(`services.picker.create()`, as `openPicker` in `src/plugins/managers/page/start.ts` uses it).

Produces:
- `export function tookOver(state: ManagersState, managerId: string, fromId: string): ManagersOutcome` in `src/plugins/managers/main/managers-state.ts`
- `export const TAKE_OVER_COMMAND = 'managers.takeOver';` in `src/plugins/managers/main/take-over.ts`
- `export function takeoverPrompt(from: { title: string; rowId: string; hostSessionId: string; profile: string }): string` in `src/plugins/managers/main/take-over.ts`
- `export interface TakeOverArg { from: string; title: string }` in `src/plugins/managers/main/take-over.ts`
- `export interface TakeOverDeps` and `export function createTakeOver(deps: TakeOverDeps): (run: { arg: TakeOverArg; callerSessionId?: string }) => Promise<void>` in `src/plugins/managers/main/take-over.ts`
- `handOff(rowId: string, profile: string): Promise<string>` in `ManagersChannel['invoke']`, `src/plugins/managers/contract.ts` (resolves to the new row id)
- `export interface HandOffChoice { profile: string; label: string }` and `export function handOffChoices(harnesses: Iterable<AgentHarnessInfo>, ownProfile: string | null): HandOffChoice[]` in `src/plugins/managers/page/hand-off.ts`
- manifest command `takeOver`: `{ label: "take over another manager's workers", group: 'sessions', runsIn: 'main', arg: { from: 'string', title: 'string' } }`
- manifest command `handOff`: `{ label: 'hand off to a new manager', group: 'sessions', runsIn: 'page', targets: true }`

Decisions:
- **`title` is a required string; `''` keeps `from`'s title.** plan.md writes `"title"?`, but a command's record arg
  cannot hold an optional field: `checkCommandArg` (`src/shared/command-args.ts`) refuses a missing field. This
  matches `managers.attach`, whose `''` means "open the picker". Reported to the planner as a contract change.
- **The reply line is logged, not returned.** A command handler returns no result, and `run_command` answers
  `Ran managers.takeOver.` (`src/plugins/agent-commands/main/tools.ts`). Main logs the plan's line verbatim, and
  the agent checks the effect with `read_state managers.state` (the skill says so). Pinned line:
  `Took over from "<old title>" (row <id>): moved <n> workers (<row ids joined by ", ">), copied worker rules and the answers switch, closed row <id>, this row is now "<title>".`
  With no worker moved, `(<row ids>)` is `()`.
- **Caller check.** A main command knows the caller's row (`callerSessionId`) and not its agent, so "main agent
  only" cannot be checked; any agent of a manager row may run it, as with `forwardFormApproval`. Reported.
- **`tookOver` reducer**: moves every `workers` entry whose value is `fromId` to `managerId`; sets
  `managers[managerId]` to `{ answersForms: managers[fromId].answersForms, workerRules: managers[fromId].workerRules }`
  (the caller's own values are replaced); keeps `managers[fromId]`, now with no worker, so the later close untags it
  with `workers: 0`; `released: null`. Refusals: `'self'` when the two ids are equal, `'not-a-manager'` when either
  is no manager. `'same'` when nothing would change. Leaves its input unchanged.
- **`same` still closes and retitles (Decided).** A manager with no workers whose switch and rules equal the
  caller's is still a real handoff, so `same` skips only the commit (step 3) and the link notes (step 6); steps 4,
  5 and 7 run, and the reply line reads `moved 0 workers ()`.
- **Order inside one change-queue step** (the run waits on the queue as `queued` does, as an async step through
  `changes.run`):
  1. Refuse, in this order, each with `throw new Error(text)` and a log line, changing nothing:
     no `callerSessionId` → `managers.takeOver: run it from a manager's session`;
     the caller or `from` is a demo row → `managers.takeOver: "<title>" is a demo session`;
     the caller is no real manager → `managers.takeOver: this session is not a manager`;
     `from` equals the caller → `managers.takeOver: a manager cannot take over from itself`;
     `from` is no real manager → `managers.takeOver: "<title of from>" is not a manager`.
  2. Read `from`'s title now (`titleOf`), before the close.
  3. Commit the `tookOver` outcome with `commit` (publish, `route.changed()`, save) and **no** link notes yet, so held
     worker forms re-route to the caller before the close.
  4. `await chat.close(from, 'user')`. The managers `closed` handler queues behind this step and finds `from` with no
     worker: it untags `from`, emits `released` with `workers: 0` (the page toasts nothing for 0), and queues its retro
     through auto-retro's user-close rule.
  5. `sessions.setTitle(caller, 'user', arg.title === '' ? fromTitle : arg.title)`, then read the caller's title
     back with `titleOf`.
  6. `linkNotes.changed(stateBeforeStep3, stateAfterStep3, null)`, so a running worker's note names the final title.
  7. Log the reply line.

  When `setTitle` throws, or the title read back in step 5 is not the wanted one (`setTitle` of a session that is not
  connected is logged and ignored), step 6 still runs, the reply line is not logged, and the command logs and rejects
  with `managers.takeOver: setting the title of row <caller id> to "<title>" failed: <reason, or 'title unchanged'>`.
  No rollback (Decided): the close already ran, so the links stay with the caller, where they belong. The successor
  retries the title with the existing `sessions.renameSession` command through `run_command`; the skill's check
  through `read_state` `sessions.rows` finds the wrong title.

  A `chat.close` that rejects still runs step 6, sets no title, and rejects with
  `managers.takeOver: closing row <id> failed: <reason>`: the workers stay with the caller, which is where they belong.
  Nothing in this step may await anything that waits on the managers change queue.
- **No title length check.** `sessions.setTitle` checks none and managers reads no `sessions` setting. The title is
  `from`'s, which already fit, or one the user gave through the skill.
- **What the plugin's docs name.** The manifest comment names chat's `close` for the takeover (beside the existing
  launch, close and clear events), chat's `launch` and `profileOf` for the hand-off, sessions' `setTitle`, and the
  page's read of `coreAgentHarnessesSlot`. `AGENTS.md`'s chat-contract paragraph (near line 616) lists the chat
  exports each plugin uses: its managers list gains `launch`, `close` and `profileOf`, each it does not name yet.
- **`takeOver` is not `risky`.** It acts only between two real manager rows, it is the successor's own takeover
  step, and a risky command is refused for a headless caller.
- **`handOff` flow.** Page command, acting on the run's target, else the caller, else the row in focus (`rowOf`).
  The page refuses a row that is no manager in `managers.state` with the toast `<title> is not a manager`. Else it
  opens the picker titled `Hand off "<title>" to` with `handOffChoices(harnesses, ownProfile)`, where `ownProfile`
  is `chatSessionSlot`'s `profile` for the row (null when absent). When `handOffChoices` returns `[]` (no listed
  harness), the page toasts `No profile to hand off to` and opens no picker. A pick runs
  `api.channel.invoke('handOff', rowId, choice.profile)` through `invoked` (refusal toasted).
- **`handOffChoices`**: every profile of every harness in `coreAgentHarnessesSlot` whose info has no `unlisted`,
  in slot order, then profile order; the own profile first with label `<profile> · restart here`, every other with
  label `<profile>`. An own profile no listed harness declares adds no choice.
- **Main `handOff(rowId, profile)`** on the change queue's order is not needed (it changes no managers state); it
  refuses a demo or unknown row (existing `refuseDemoOrUnknownRow`), a row that is no real manager
  (`<title> is not a manager`), a row with no host session id (`<title> has no session yet`) and a row chat does not
  own (`<title> has no chat session`). Then `chat.launch({ projectDir: chatSessions.get(rowId).projectDir, profile,
  role: api.settings().role, message: { text: takeoverPrompt(...), images: [] } })`, with no `startedBy` (the
  successor is no one's worker) and no `headless`. `takeoverPrompt` gets the row's title, id, host session id and
  `chat.profileOf(rowId)`. A rejected launch rejects with chat's reason. Log `hand off: <title> → <profile>, row <new id>`.
- **`takeoverPrompt` text** (pinned by plan.md):
  `Take over as manager from "<title>" (row <rowId>, session <hostSessionId>, profile <profile>). Run the auri:manager-handoff skill, § Taking over.`
- **No key** (user's answer, form 1796501937-5f0e664a): `managers.handOff` runs from the command list only;
  `src/plugins/keymap.ts` and `docs/keymap.md` stay unchanged.
- **No demo step.** The command draws only the shared list picker; the self-test screenshot covers its look.
- **Changelog** under `## Unreleased`, `### Added`, one line:
  `- Hand off a manager to a new manager session on any profile, or restart it on its own (managers.handOff, from the command list); the new manager takes over its workers, worker rules, answers switch and title with managers.takeOver, and the auri:manager-handoff skill walks both managers through it.`
- **README**: a skills-table row `| \`auri:manager-handoff\` | Handing a manager's domain and workers to a new manager session, or restarting it. |`
  (after `auri:chatroom`, column widths kept), and the managers plugin row gains `` `managers.handOff` hands off to a new manager. ``
- **No version bump**: landing runs `npm run changelog:release` through `wigley-push` (AGENTS.md § README,
  changelog and boundary).

GIVEN manager `m1` "Work Harness" with workers `w1`, `w2`, rules `R`, answers on, and caller manager `m2` with worker `w3`
WHEN `m2` runs `managers.takeOver` `{ from: m1, title: '' }`
THEN `managers.state` maps `w1`, `w2`, `w3` to `m2`, `m2` holds `{ answersForms: true, workerRules: 'R' }`, `m1` is closed with reason `user` and released 0 workers, `m2`'s user title is `Work Harness`, and the reply line is logged

GIVEN a manager row on profile `work` and the harnesses list `work`, `personal`
WHEN the user runs `managers.handOff` from the command list on it and picks `personal`
THEN chat launches a `manager`-role session on `personal` in the row's folder whose first message is the takeover prompt naming the row's title, id, host session id and profile `work`

Tests:
- `managers-state.test.ts` `tookOver_MovesLinksAndCopiesTheRules` (it.each):

  | case | state | call | expect |
  |---|---|---|---|
  | moves and copies | m1 {true,'R'} w1,w2→m1; m2 {false,''} w3→m2 | (m2, m1) | changed; w1,w2,w3→m2; m2 {true,'R'}; m1 {true,'R'} kept; released null |
  | no workers | m1 {false,'R'}; m2 {false,''} | (m2, m1) | changed; m2 {false,'R'} |
  | nothing to change | m1 {false,''}; m2 {false,''} | (m2, m1) | same |
  | itself | m1 | (m1, m1) | refused self |
  | from no manager | m2; row x | (m2, x) | refused not-a-manager |
  | caller no manager | m1; row x | (x, m1) | refused not-a-manager |

  and a `tookOver` row in `every function leaves its input unchanged`.
- `take-over.test.ts` over fake deps that record calls:
  - `takeOver_RunsInOrder` — calls are commit (w1→m2), close(m1, user), setTitle(m2, user, `Work Harness`), link notes(before, after); then the pinned reply line with `moved 1 workers (w1)`.
  - `takeOver_NewTitle_SetsIt` — title `Personal Harness` reaches setTitle and the reply line.
  - `takeOver_Refused` (it.each over the five refusals and their exact texts) — no commit, close, title or notes call.
  - `takeOver_CloseFails_NotesWorkersAndRejects` — close rejects `gone`; notes still sent; no setTitle; rejects `managers.takeOver: closing row m1 failed: gone`.
  - `takeOver_TitleNotSet_NotesWorkersAndRejects` (it.each: setTitle throws `gone`; setTitle leaves the title unchanged) — commit and close called; notes still sent; no reply line; rejects `managers.takeOver: setting the title of row m2 to "Work Harness" failed: gone` / `…: title unchanged`.
  - `takeOver_NothingToMove_StillClosesAndRetitles` — `from` with no workers and the caller's switch and rules: no commit, no notes call; close(m1, user) and setTitle(m2, user, `Work Harness`) called; reply line `moved 0 workers ()`.
  - `takeoverPrompt_IsThePinnedText` — `takeoverPrompt({ title: 'Work Harness', rowId: 'r1', hostSessionId: 'h1', profile: 'work' })` equals `Take over as manager from "Work Harness" (row r1, session h1, profile work). Run the auri:manager-handoff skill, § Taking over.`
- `start.test.ts`:
  - `takeOver_RunsFromTheManagersCommands` — beside `forwardFormApproval_RunsFromTheManagersCommands`: the part's `commands.takeOver` publishes the moved links, calls chat's `close('m1','user')` and sessions' `setTitle('m2','user','Docs')`; emitting `chat.sessionClosed` for `m1` then emits `released` with `workers: 0`.
  - `handOff_LaunchesAManagerOnTheProfile` — invoke `handOff('m','personal')`: `chat.launch` gets `projectDir` of `m`, `profile: 'personal'`, `role: 'manager'`, the prompt, and no `startedBy`; resolves the launched id.
  - `handOff_Refused` (it.each: demo row and unknown row → `refuseDemoOrUnknownRow`'s texts; no manager → `<title> is not a manager`; no host session id → `<title> has no session yet`; a connected row chat does not own → `<title> has no chat session`) — no launch.
- `hand-off.test.ts` `handOffChoices_OwnProfileFirst` (it.each): own `work` among `work`,`personal` → `work · restart here`, `personal`; own null → listed order, no restart label; an `unlisted` harness's profiles left out; own profile in an unlisted harness → no restart choice; no harness at all → `[]`.
- `page/start.test.ts` `handOff_PickInvokesMainWithTheProfile` — run on a manager row opens the picker titled `Hand off "Docs" to`; choosing row 1 invokes `handOff(row, 'personal')`; on a non-manager row it toasts `<title> is not a manager` and opens no picker; with no listed harness it toasts `No profile to hand off to` and opens no picker.
- Self-test group `hand off picker` in `selftest-script.ts`, placed right after `tag and attach`, `why`: `Space b o on a manager opens the profile picker, its own profile first; Escape closes it and launches nothing.` Steps: step to the boss row (`stepToSessionRow('<A-S-o>', \`[sessions] activated ${BOSS_FOLDER}\`, STEP_TO_ROW_PRESSES_MAX)`); keys `[' ', 'b', 'o']` expect `[managers] picker shown: Hand off "managers self-test boss" to`, screenshot `hand-off-picker`; `Escape`; step back to the worker row with `[sessions] activated ${WORKER_FOLDER}` so `fold, answers and untag` starts where it did.

Done when: `npm test` passes the tests above; `npm run lint` passes (changelog, boundary, readme coverage); `npm run selftest -- --plugin managers` passes; `takeOver` and `handOff` are in the manifest.
Commit: one commit for the group.

## Proof

Commit app e88046666 · proof: diff read: tookOver, take-over.ts exports, handOff channel/manifest, handOffChoices present; tsc passes, oxfmt clean; tests and self-test deferred to the test gate · concerns: no command list exists, so handOff without a key is reachable only by run_command or a Settings bind (asked the user, form 1796503156-e8d8ce3b); title read-back is an exact compare though setTitle normalises whitespace; chat.close awaited inside the change-queue step — the review checks it cannot wait on the managers queue
