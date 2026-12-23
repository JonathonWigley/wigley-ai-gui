# 19 — Self-test and demo

Status: done
Type: Task
Rung: standard · default
Wave: 7 · Depends on: 17
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/own-restart/main/stand-in.ts` · `src/plugins/own-restart/main/selftest-script.ts` · `src/plugins/own-restart/main/drive-actions.ts`
- modify `src/plugins/own-restart/main/start.ts` · `src/plugins/own-restart/manifest.ts` (`demoSkip`, when 14 did not write it)
- test (create) `src/plugins/own-restart/main/stand-in.test.ts` · `src/plugins/own-restart/main/selftest-script.test.ts` · `src/plugins/own-restart/main/drive-actions.test.ts`
- test `src/plugins/own-restart/main/start.test.ts`

Trees: wigley-ai-gui@main

Consumes:
- own-restart's `main/start.ts`, which makes its `CarryOver` over one `processes` value ← 17
- `ProgramName` `'carry-over'` ← 02
- `scriptReply`, `setRestartPlan`, `failNextStartLate`, `RestartPlan`, the `end` call's `termAfterMs` ← 05
- `writeNote` and `swapConversation`, through own-restart's gates ← 09, 15
- the restart entry, which `putEntry` in `chat-view.ts` logs as `restart entry added in <row>` ← 01
- a form that stays with its row after a swap ← 07

Produces, all inside the plugin:

```ts
// stand-in.ts
export function writeStandIn(deps: { files: Pick<Files, 'write' | 'makeFolder'>; paths: Pick<Paths, 'join'> }, homeDir: string): Promise<string>
export function withStandInCarryOver<P extends Pick<ProcessRunner, 'resolveProgram'>>(processes: P, script: Promise<string>, prefersReal: () => boolean): P
export const STAND_IN_PLAN: RestartPlan     // tier 'strong', the design's five default sizes
export const STAND_IN_NOTE: string          // the note a fake agent answers with

// selftest-script.ts
export function ownRestartSelfTestScript(deps: OwnRestartSelfTestDeps): SelfTestScript

// drive-actions.ts
drive action `own-restart.prepare`, args `{ failNextStart?: boolean }`
```

## Decisions

**The stand-in** (`withStandInIntake` in `src/plugins/managers/main/selftest-fixture.ts` is the model)
- `writeStandIn` writes one Python script at `dev/own-restart-fixture/carry-over` under the run's temp home and returns its
  path. `withStandInCarryOver` answers `resolveProgram('carry-over')` with the platform's `python` and that path, and null
  when there is no Python. Every other program resolves as before.
- `start.ts` wraps `services.processes` in the self-test and in a drive run only. A live run never sees the stand-in and
  writes no file for it.
- `prefersReal` is asked at each resolve. It is true in a drive run with no harness of the id `FAKE_HARNESS_ID` in the
  registry: the real `carry-over` is then used when the machine has it, and the stand-in when it does not (22 runs both). In
  the self-test and on the fake harness it is false, so no run on a fake agent writes to the user's real carry-over state.
- The script reads and writes UTF-8 and answers the contract's four calls:

| Call | Answer |
|---|---|
| `decide` | `note` with the reason `auto` when `contextTokens` is at or over `sizes[tier]`, `noteReady` is false and nothing in `busy` is set; else `none` with an empty reason. `checkAt` is always null |
| `note-prompt --role <role>` | one line that asks for a note |
| `note --live <file>` | exit 0 for a note with text, 1 for an empty one |
| `build --live <file>` | saves `<row>-<number>.md` beside the script and prints the contract's JSON |

- `build`'s text is the marker line `[carry-over v1 row <row> number <n>]`, a heading, one bullet for each open form's
  heading in the live JSON, and the line `[end of the carried text]`. `approvals` and `unread` are empty.
- A version other than 1, or an unknown call, exits 2 with one line on stderr. `build` exits 1 for a bad live
  JSON, as the real program does.

**The switch in the self-test**
- `SelfTestScript.settings` reaches the page's config alone. So the script turns `own-restart.on` on as forms' script changes
  a setting: a step's `writeFile` to `.config/wigley-ai-gui/settings.json` under the temp home. This reaches main: in
  `main.ts` a plugin's `pluginSettings()` reads `store.current()` at each call, and the store watches the file. 17 reads
  `api.settings().on` at each trigger.
- The last step writes `{}` back, so no later script runs with the switch on. `open` calls `emptyUserFiles(userConfig)`
  first, for a run that a page reload cut short.
- The fake harness's restart plan is null unless a script sets one. `open` sets `STAND_IN_PLAN` on the fake harness of the
  registry, and `problems` sets it back to null. With both guards, no other script's row can restart.

**The script** — one project folder, `own-restart-selftest`, made under the home's real path. `open(run)`:
1. empties the user files, closes the folder's earlier sessions (`chat.closeSessionsIn`), marks the harness's records (`markRun`)
2. launches a session with `FAKE_COLD_TEXT` and activates it. The first turn leaves 200,000 tokens and a cold cache, so
   auto-compact's gate would compact the next send: the restart in its place shows that own-restart is asked first
3. waits for that turn's end. The turn counter is made before the launch, as `idleTurnCounter` in
   `src/plugins/auto-compact/main/demo-steps.ts` is
4. connects a relay to the row (`sessions.connect` with `sessionId: null` and the `rowId`), asks a form of one question with
   `askFixtureRound`'s call shape, and ends the relay, as the old process's exit would
5. calls `scriptReply({ text: STAND_IN_NOTE })`, for the note turn
6. waits until the switch reads on, then sends `Go on with the plan.` through `chat.send`. It waits by asking
   `api.settings().on` on a short timer, as `wokenFor` in chat's script asks for its wake
7. resolves once a later process of the folder got a text that holds `round_id <the form's id>`

The shown line is `[chat] Chat tab shown in own-restart-selftest`; `alsoShown` holds the form's
`[forms] form shown: own-restart-selftest · <heading>`.

| Group | Step | Expects |
|---|---|---|
| restarts past its size | write `{"own-restart":{"on":true}}`, no keys, `timeoutMs: 15000` (Python starts four times), screenshot `restarted` | `[chat] restart entry added in own-restart-selftest` |
| the form is answered after it | `Space Space` | `[forms] review opened` |
| | `<D-Enter>` | `[chat] Chat tab shown in own-restart-selftest`; also `[chat] own-restart-selftest is idle` |
| switch off | write `{}`, no keys | `[config] applied a new config` |

The keys and lines of the form steps are those of `PERMISSION_CARD_STEPS` in `src/plugins/chat/main/selftest-script.ts`.

`problems` reads only this run's records of the folder, and lists each of these that fails:
- two processes started, and the second has another session id and `resume` false
- the first one ended, and its sends are the cold text and the note prompt, nothing else
- the second one's first send starts with the marker line, holds the end line, and ends with `Go on with the plan.`
- that message went out once over both processes
- the form's wake went to the second process, and `ask_round` answered `open`

**The drive action** — a drive run needs the same preparation, and 22's checks call it.
- `own-restart.prepare` sets `STAND_IN_PLAN` on the fake harness and scripts the next reply as `STAND_IN_NOTE`. With
  `failNextStart: true` it also calls `failNextStartLate`, so the next swap is undone.
- It returns `{ sizes }`. It rejects with `own-restart.prepare needs the fake harness` when the registry has none.
- It is called once for each restart, after the row's first turn and before the message, and again after a drive `restart`,
  since the fake starts new. Its description says so. The switch is set through the run's own `settings.json`.

**The demo** — no step. `manifest.ts` gets
`demoSkip: 'A demo session is never saved, so it never restarts; the chat preview shows the restart line.'`
- The demo launches every session `ephemeral` (`demo-run.ts`), `restartFacts` answers null and `writeNote` answers `busy` for
  such a row (08, 09), so a step could only fake the feature. The preview already holds the line (01).
- So the plugin has no page part: no `page/start.ts`, no `page/demo-steps.ts`, and no entry in `src/plugins/page.ts`.

## Behaviour

GIVEN the self-test's row at 200,000 tokens with a cold cache, the switch on and a form open WHEN a message is sent THEN the
row restarts, the line shows, no compaction runs, and the message is written once, after the carried text

GIVEN that restart WHEN the user submits the form THEN its wake reaches the new conversation's process

GIVEN a live run WHEN the plugin starts THEN `carry-over` resolves through the machine's own programs and no fixture is written

GIVEN a drive run on a real harness with no `carry-over` on the machine WHEN it is resolved THEN the stand-in answers

GIVEN the demo's coverage check WHEN it runs THEN own-restart is not among the missing plugins

## Tests

`stand-in.test.ts` (fake files and a fake runner; it imports nothing from `src/main`, whose layer exception would need
`scripts/check-layers.mts`, which 20 owns in this wave)
- `withStandInCarryOver_Resolve_PicksTheProgram`: rows for `carry-over` with `prefersReal` false; true with a real one; true
  with none; no Python (null); another program
- `writeStandIn_Home_WritesUnderIt`: the path and the one file

The script's own answers are proved by the self-test, which runs it.

`selftest-script.test.ts`
- `problems_Records_NamesEachFault`: rows for a good run (none), a compaction in place of the restart, the message written
  twice, the wake at the old process, a resumed second process
- `groups_Switch_OnFirstAndOffLast`: the first step's text parses to the switch on and the last step's to `{}`

`drive-actions.test.ts`
- `prepare_FakeHarness_ArmsIt`: rows for plain and `failNextStart`
- `prepare_NoFakeHarness_Rejects`

`start.test.ts`
- `start_RunMode_WrapsTheStandIn`: rows for live (no write, own runner), self-test, drive

Done when:
- `npm run typecheck` passes
- `npm test -- src/plugins/own-restart/main` passes
- `npm run selftest -- --plugin own-restart` and `npm run selftest -- --plugin demo` each exit 0
- `npm run lint` passes, except its changelog line

Commit: one commit for the group

## Proof

Commit 0df3e605a 3d427201a · proof: both filtered self-tests exit 0 (own-restart after its expected line was corrected, demo); whole npm test 28,026 pass; typecheck and lint pass · concerns: the stand-in copies CARRIED_TEXT_END_LINE; self-test waits poll every 20 ms; an undone swap also logs compaction ended, so the entries-read line and the result check tell the two apart
