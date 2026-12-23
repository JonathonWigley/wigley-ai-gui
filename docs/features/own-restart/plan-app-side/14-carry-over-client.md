# 14 — The carry-over client

Status: done
Type: Task
Rung: hard · adds the client, the facts and the note state that 17 wires and 19 stands in for
Wave: 4 · Depends on: 02, 05, 07, 08
Plan: [plan.md](plan.md)

Files:
- create `src/plugins/own-restart/manifest.ts`
- create `src/plugins/own-restart/main/carry-over.ts` · `src/plugins/own-restart/main/facts.ts` · `src/plugins/own-restart/main/note-state.ts`
- modify `src/plugins/manifests.ts`
- modify `src/plugins/board/contract.ts` · `src/plugins/board/main/claim-targets.ts` · `src/plugins/board/main/board-tools.ts` · `src/plugins/board/main/claims.ts`
- modify `README.md`
- test (create) `src/plugins/own-restart/main/carry-over.test.ts` · `src/plugins/own-restart/main/facts.test.ts` · `src/plugins/own-restart/main/note-state.test.ts`
- test `src/plugins/board/main/claim-targets.test.ts` · `src/plugins/board/main/board-tools.test.ts` (imports only)

Trees: wigley-ai-gui@main

Read first: `tools/carry-over/README.md` § The commands and § The live JSON, at the path `plan.md` § Preconditions picks: the
copy on `main` may be an older draft. It is the contract; its field names are used word for word.

Consumes:
- `ProcessRunOptions.input`, `Files.writePrivate`, program name `'carry-over'`, `FakeRun.input` ← 02
- `RestartPlan`, `ModelTierName`, `UsageAgentEvent.cacheLifetimeSeconds` ← 05
- `RowForm` ← 07
- `RestartFacts`, `PostedApproval` ← 08

Produces:

```ts
// manifest.ts
export const ownRestartManifest            // id 'own-restart', settings { on: false }

// main/carry-over.ts
export type CarryRole = 'worker' | 'manager' | 'none'
export interface Verdict { action: 'none' | 'note' | 'compact'; reason: string; checkAt: number | null }
export interface CarriedApproval { roundId: string | null; action: string }
export interface BuiltText { text: string; path: string; number: number; tokens: number; unread: readonly string[];
  approvals: readonly CarriedApproval[] }
export interface DecideFacts {
  version: 1; event: 'rest' | 'send' | 'restart'; now: number; row: string; role: CarryRole;
  tier: ModelTierName | 'unplaced'; contextTokens: number | null; startTokens: number | null;
  cacheExpiresAt: number | null; cacheLifetimeSeconds: number | null;
  sizes: Readonly<Record<ModelTierName | 'unplaced', number>>; coldSendTokens: number;
  busy: { turn: boolean; subagents: number; background: number; pendingPrompt: boolean };
  workflow: { flow: string; step: string } | null; openForms: number; scheduledRun: boolean;
  noteReady: boolean; noteFailures: number; text: 'slash' | 'plain' | null }
export interface LiveFacts {
  version: 1; row: string; title: string; role: CarryRole; manager: { title: string; row: string } | null;
  cards: readonly string[]; ledgers: readonly string[];
  workflow: { flow: string; step: string; planFolder: string | null; heldFor: string | null } | null;
  forms: readonly RowForm[]; approvals: readonly CarriedApproval[]; claims: readonly string[];
  workers: readonly { title: string; row: string; step: string | null; tasksDone: number; tasksTotal: number; state: string }[];
  needsUser: readonly string[]; hosts: readonly { id: string; transcript: string }[];
  configDir: string; cwd: string; directories: readonly string[] }
export interface CarryOver { … }           // word for word as plan.md
export interface CarryOverDeps {
  processes: Pick<ProcessRunner, 'resolveProgram' | 'run'>;
  files: Pick<Files, 'makeFolder' | 'writePrivate' | 'removeFolder'>;
  tempFolders: readonly string[]; dataFolder: string; paths: Paths; randomUuid: RandomUuid; log: PluginLog }
export function createCarryOver(deps: CarryOverDeps): CarryOver

// main/facts.ts
export function decideFacts(input: DecideInput): DecideFacts
export function liveFacts(input: LiveInput): LiveFacts
export function carryRoleOf(rowId: string, managers: ManagersState): CarryRole      // 17 passes it to notePrompt

// main/note-state.ts
export const NOTE_STATE_FILE = 'note-state.json'
export interface NoteState { hostSessionId: string; isReady: boolean; reason: string; failures: number }
export interface NoteStates {
  of(rowId: string, hostSessionId: string): NoteState | null;
  save(rowId: string, state: NoteState): Promise<void>;
  drop(rowId: string): Promise<void> }
export function loadNoteStates(data: Files, log: PluginLog): Promise<NoteStates>

// plugins/board/contract.ts, moved from board/main/claim-targets.ts
export const BRANCH_PREFIX, RESOURCE_PREFIX
export function claimTargetText(target: ClaimTarget): string
```

## Decisions

**The manifest**
- `dependsOn.main`: `chat`, `sessions`, `forms`, `workflow`, `board`. `reads.main`: `managers`. Both `page` lists are empty.
  17 adds `auto-compact` to `reads.main` with the contract it creates, and any `page` entry it needs.
- `settings: { on: false }`, with a `settingInfo` row: label `Restart long sessions`; the description says that a long session
  goes on as a fresh conversation in the same row, and that it needs the `carry-over` program.
- `ownRestartManifest` goes in `builtInManifests` right after `autoCompactManifest`. `main.ts` and `page.ts` stay as they
  are: the layer check expects an entry there only for a plugin with a `start.ts`, which 17 creates.
- README: a row for `own-restart` in § Settings (`own-restart.on`) and one in § Built-in plugins, each after `auto-compact`'s.
  The second says it is off by default. No line names a path of the user's.
- The demo's own self-test lists the plugin as one with no demo step until 19 adds it. No `demoSkip` is added for that time.

**The four calls**

| Method | Arguments | stdin | Limit | Null or false when |
|---|---|---|---|---|
| `decide` | `decide` | the facts as JSON | 2,000 ms | any failure below, or a bad verdict |
| `notePrompt` | `note-prompt --role <role>` | none | 2,000 ms | any failure, or blank text |
| `checkNote` | `note --live <file>` | the note | 5,000 ms | any failure; true at exit 0 |
| `build` | `build --live <file>` | none | 10,000 ms | any failure, or a bad reply |

- Each call asks `resolveProgram('carry-over')`, and puts the candidate's own args before these. 19's stand-in needs that.
- The first null from `resolveProgram` logs one line, `programNotFoundMessage('carry-over')` and that own restart is off
  until the app starts again. From then on `isMissing()` is true and every method answers at once with no lookup, no
  file and no log line.
- No method ever rejects. A failure is one of: the run rejects, `timedOut`, a code other than 0, output that does not
  parse. Each logs one line that names the subcommand and the reason; for an exit code, the last non-empty line of stderr.
  stdout, the facts, the note and the carried text are never logged: they hold private text.
- A verdict is good when it is an object with `version` 1, a known `action`, a string `reason`, and `checkAt` a finite
  number or null. A built text needs `version` 1, `text` and `path` as non-blank strings, `number` and `tokens` as numbers,
  `unread` as strings, and `approvals` whose `roundId` is a string or null and whose `action` is a string. Extra keys are
  ignored. Any other shape is a failure whose line names the first wrong field. `notePrompt` has no version: it is text.
- A good `build` with `unread` items logs them in one line, and still answers the text.

**The live file**
- Each `checkNote` and `build` makes its own folder, `own-restart-<uuid>`, in `tempFolders[0]`, or in `dataFolder` when
  `tempFolders` is empty (the self-test). It writes `live.json` there with `writePrivate`, runs, and removes the folder in a
  `finally`: after a success, a failure, a timeout, and a write that failed.
- A folder that cannot be made or a file that cannot be written is a failure: nothing runs. A removal that fails is logged
  and changes no answer.

**`DecideInput`**, every field; 17 gathers them

| Field | Type | Source |
|---|---|---|
| `event` | `DecideFacts['event']` | the trigger |
| `text` | `'slash' \| 'plain' \| null` | the send gate's message; null for the other events |
| `now` | `number` | `services.clock.now()` |
| `row` | `string` | the row id |
| `facts` | `RestartFacts` | chat's `restartFacts(row)`, not null |
| `plan` | `RestartPlan` | the row's harness, `restartPlan(facts.model)`, not null |
| `usage` | `UsageAgentEvent \| null` | the fold of `shared/latest-usage.ts` at `facts.hostSessionId` |
| `startTokens` | `number \| null` | the context of the conversation's first usage above 0, which 17 keeps |
| `coldSendTokens` | `number` | auto-compact's slot, or `Number.MAX_SAFE_INTEGER` |
| `flow` | `SessionFlow \| null` | `workflowFlowsSlot` at the row |
| `forms` | `readonly RowForm[]` | forms' `formsOf(row)` |
| `managers` | `ManagersState` | `managersStateSlot` |
| `note` | `NoteState \| null` | `NoteStates.of(row, facts.hostSessionId)` |

- `role`: `manager` when `managers.managers` has the row, `worker` when `managers.workers` has it, else `none`. The role folder's
  name is not used: most rows run as the default role with no manager, and the script treats `none` as a worker.
- `workflow` is `{ flow: workflow, step: stage }` of `flow.base ?? flow`; null with no flow.
- `openForms` counts the forms whose `state` is `open` or `held`. A `finished` one only waits to be collected.
- `scheduledRun` is `facts.isUnattended`. `busy` is `facts.busy`. `noteReady` and `noteFailures` are false and 0 with no note.
- With no `usage`, `contextTokens`, `cacheExpiresAt` and `cacheLifetimeSeconds` are null. An absent lifetime is null.
- Every key is always written: the script exits 2 for a missing one, and `JSON.stringify` drops `undefined`.

**`LiveInput`**, every field

| Field | Type | Source |
|---|---|---|
| `row`, `facts`, `forms`, `managers` | as above | as above |
| `transcripts` | `ReadonlyMap<string, string \| null>` | the harness's `transcriptPath` for each id in `facts.hosts` |
| `configDir` | `string` | the harness's `configRoots(facts.profileDir).configDir` |
| `extraFolders` | `readonly string[]` | the harness's `extraFolders(facts.projectDir)` |
| `flows` | `ReadonlyMap<string, SessionFlow>` | `workflowFlowsSlot`, `all()` |
| `initiatives` | `ReadonlyMap<string, readonly Initiative[]>` | `managersInitiativesSlot`, `all()` |
| `domains` | `readonly string[]` | `managersDomainsSlot` at the row; `[]` with none |
| `board` | `readonly BoardRow[]` | board's `rows(null)` |

- `cards`: the id of each initiative, of any manager, whose `rows` holds this row; each once, in the slots' order. Which of them
  to show is the script's rule, so none is left out here.
- `ledgers`: `domains` for a manager, `[]` for the others. `needsUser`: for a manager, `<card id>: <title, else text>` of its own
  initiatives that `needsYou` accepts; `[]` for the others.
- `manager`: the row in `managers.workers` for this row. Every other row's title (manager, worker, reviewer) is its board row's
  title, or its row id when the board has none.
- `workflow`: flow and step as in `decideFacts`. `planFolder` is `flow.plan?.dir`, from the flow itself and not its base.
  `heldFor` is the reviewer's title while `flow.review.state` is `held`, else null.
- `workers`: each row whose manager is this one. `step` is its flow's as above, or null. `tasksDone` and `tasksTotal` count its
  flow's `checklist`, 0 and 0 with none. `state` is its board state, `gone` with no board row.
- `hosts` keeps `facts.hosts`' order. A transcript that is null or missing is sent as `''`, not left out: the script names the
  brief by the oldest conversation and must see that the newest one cannot be read.
- `claims`: this row's board claims, each `<claimTargetText> — <reason>`, or the target alone for a blank reason.
- `approvals` drop `text`. `title` and `cwd` are `facts.title` and `facts.projectDir`. `directories` is `cwd`, then each extra
  folder not equal to it.
- `claimTargetText` moves to board's contract, unchanged, with its two prefixes: a plugin may import only another's contract. `claim-targets.ts`,
  `board-tools.ts`, `claims.ts` and the two tests import what they use of it from there.

**The note state**
- `note-state.json` in the plugin's data folder: an object from row id to `NoteState`. `loadNoteStates` always resolves. A missing
  file is empty. An unreadable one is logged, never overwritten, and the states then live in memory for this run. One bad item
  is left out with a log line.
- `of` answers null when the saved `hostSessionId` is another one: the state is then as if dropped, count of failures included.
  It does not delete it, so an undone swap finds its note ready again. The next `save` replaces it.
- `save` and `drop` change memory at once, write after the earlier write has ended, and always resolve. `save` resolves once the
  file is written, since 17 stores the state inside `writeNote`'s `save`. A failed write is logged; the state still holds until the
  app quits.

GIVEN no `carry-over` on the machine WHEN `decide` and then `build` run THEN both answer null and one line is logged in all
GIVEN `build` that times out WHEN it returns THEN the answer is null, the reason is logged, and its folder is gone
GIVEN a verdict with `version` 2 WHEN `decide` reads it THEN it answers null and logs `version`
GIVEN a manager with a base flow over its claimed run WHEN its facts are made THEN `step` is the base's stage and `planFolder` the run's
GIVEN a note ready for conversation A WHEN the row is on B THEN `of` answers null, and on A again it answers the note
GIVEN a transcript that is missing for the oldest of two conversations THEN `hosts` holds both, the first with `''`

Tests:

`carry-over.test.ts`, over `FakeProcesses` and memory files
- `calls_Program_ArgsInputAndLimit`: a row per method: whole argument list after a candidate with args of its own, `input`, `timeoutMs`
- `calls_Failure_AnswersNullAndLogsOnce`: rows for a rejected run, a timeout, exit 1 with stderr, exit 2, not JSON, a wrong
  version, each wrong field; no log line holds stdout or the note
- `missingProgram_OffUntilRestart`: one line, no later lookup, `isMissing` true
- `liveFile_EveryOutcome_FolderRemoved`: rows for success, exit 1, a rejected run, a failed write; the file's text is the facts while
  the run is open
- `liveFile_NoTempFolder_UsesTheDataFolder`
- `build_Unread_LoggedAndAnswered`

`facts.test.ts`
- `decideFacts_Full_MatchesTheContract` and `liveFacts_Full_MatchesTheContract`: one full input each, compared whole after a JSON
  round trip, so a missing key fails
- `decideFacts_…`: rows for no usage, no flow, a base flow, each form state, each role, no note
- `liveFacts_…`: rows for no manager, a manager's own cards, ledgers and needs, a card in two managers' lists, a worker with no board
  row, a held review, a missing transcript, a blank claim reason

`note-state.test.ts`
- `of_OtherConversation_NullAndKept` · `save_ThenLoad_ReadsBack` · `load_File_Reads` (missing, one bad item, not JSON) ·
  `save_AfterUnreadableLoad_LeavesTheFile` · `save_WriteFails_ResolvesAndLogs` · `save_Twice_WritesInOrder`

`claim-targets.test.ts` keeps its rows and imports from the contract.

Done when:
- `npm run typecheck` passes
- `npm test -- src/plugins/own-restart src/plugins/board src/plugins/manifests.test.ts scripts/readme-coverage.test.mts` passes
- `npm run lint` passes, except its changelog line

Commit: one commit for the group

## Proof

Commit eb41c8bc1 · proof: 577 tests of own-restart, board, manifests and readme coverage pass; typecheck and lint owed at the wave's end · concerns: README's list of needed programs has no carry-over line; AGENTS.md still marks own-restart/ as planned (21); a live folder that cannot be removed adds a second log line to a failed call, and no test covers a failed removal
