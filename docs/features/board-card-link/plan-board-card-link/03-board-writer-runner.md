# 03 — Board writer: a plain runner returning the tool's outcome

Status: done
Type: Task
Rung: hard · adds the `WriteOutcome` and `CardMove` contracts that 04, 05, 06 and 07 consume
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Files:     modify `src/plugins/managers/contract.ts` · modify `src/plugins/managers/main/board-writer.ts` ·
           test `src/plugins/managers/main/board-writer.test.ts`
Trees:     wigley-ai-gui@board-card-link · ai@board-card-link (the intake README, the outcome contract)
Consumes:  none
Produces:  in `contract.ts`: `INITIATIVE_WAITS_KINDS` in the order `answer, review, input, install, pick` ·
           `HeldWaitsKind` · `HeldWaits` · `Initiative.waits: readonly InitiativeWaits[]` · `isUnroutedWaits(waits: InitiativeWaits)` ·
           `needsYou` · the new `CardMove` union — each exactly as plan.md § File Structure gives it
           in `board-writer.ts`: `WriteOutcome`, `BoardWriter { capture, write }`, `createBoardWriter(deps)` as plan.md gives
Decisions: the writer decides nothing — `isNoOp`, `SETTABLE_STATES`, the overlay (`OverlayEntry`, `withOverlay`,
           `remember`, `changesOf`) and `renamed` go, with their tests (form 1797348358-0c58874d Q1) · every run passes
           `--json`; `update`, `close`, `link`, `unlink` also pass `--since-renumber <seq>` when `renumberSeqOf(ledger)`
           is not null · one run at a time in call order stays (`createSerialQueue`)
Done when: `board-writer.test.ts` passes, run through the repo's npm test script filtered to the file (`npx` is denied);
           the typecheck shows errors only in files that read `Initiative.waits`, `isUnroutedWaits`, `CardMove` or
           the writer's `apply`/`renamed`, each listed in 05's, 06's or 07's Files — the series is green from 07 on
           (`deciding.md` § The agent decides, unpushed commits)
Commit:    one commit for the group

## What changes

**contract.ts.** Reorder `INITIATIVE_WAITS_KINDS` to the tool's order. `Initiative.waits` becomes the list; its doc
comment says `[]` for nothing and one entry per kind. `isUnroutedWaits` takes one entry. `needsYou` tests
`waits.length > 0`. `CardMove`'s `waits` member sets one kind; the new `clearWaits` member clears one held kind; the
`waits: null` / `clears?` form goes; the `waits` member takes `HeldWaits`, so a move can set no `install` or `pick`.
`UNROUTED_WAITS` is retyped `HeldWaits` (its kind is `input`), so the route gate can pass it to `setWaits` (05).
Callers that no longer type-check (intake-state, card-moves, form-card-waits, route-gate, completion-notice,
card-links, initiatives-model, hub-sections, start, demo-steps, and the waits fixtures 06 lists) are fixed by 05, 06
and 07; leave them.

**board-writer.ts.** `write(move)` runs one move and resolves with its `WriteOutcome`; it never rejects.

- Args per move: `start` → `update <ledger> <id> --state "in progress" --actor app`; `waits` → `update … --waits <kind>
  [<text>] --actor app`; `clearWaits` → `update … --clear-waits <kind> --actor app`; `close`, `link`, `unlink`,
  `install` as today. Each run's args end `… <today's args> --since-renumber <seq> --json`: `--since-renumber` only on
  `update`, `close`, `link`, `unlink` and only when `renumberSeqOf(ledger)` is not null; `--json` on every run.
- Parse stdout's last non-empty line as JSON. `ledger` and `id` come from the line. `outcome` `written`/`unchanged` →
  `{kind, card: cardIdOf(ledger, id)}`; `not-yet`/`refused` → `{kind, card: id === null ? null : cardIdOf(ledger,
  id), reasons}`. For `install` the card is the new card. The exit code is not read for the class: the line is.
- The outcome shape: an object with `version` 1, `outcome` one of the four words, `ledger` a non-empty string, `id` a
  string (null allowed only on `not-yet`/`refused`), `reasons` an array of strings. Anything else is not the shape.
- No program, a run that throws or times out, a last line that is not the shape (a usage error's empty stdout, an
  older tool's `I9 link` line), or a disposed writer → `{kind: 'failed', error}`, logged once per distinct line as
  today (`logOnce`). A move whose card is no card id → `failed` without a run.
- `capture` runs `capture … --json` and reads the id from the outcome line (`written`), else rejects with the reasons
  or the failure, as today.
- Doc comment on `BoardWriter`: what each call returns, one line each; it names no read.

## Tests

Rewrite `board-writer.test.ts` around the outcome (`writing-tests` § One test per behaviour):

- `apply_RunsEachMoveAsIntakeArgs` (about lines 174–183) → `write_RunsEachMoveAsIntakeArgs ($case)`: rows for every
  move kind, with a seq (flag present on the four that take it, before `--json`) and with `renumberSeqOf` null (flag
  absent); the long install title row stays.
- new `write_ReadsTheOutcomeLine ($case)`: rows for written, unchanged, not-yet with reasons, refused with a null id,
  an outcome naming another id than asked (the card is the named one), install naming the new card, stdout with a
  stderr-like note before the JSON line, a `not-yet` line with exit 0 and a `written` line with exit 1 (the line
  wins).
- `apply_LogsFailureAndGoesOn` (about line 397) → `write_FailsAndGoesOn ($case)`: no program, a throw, a timeout,
  unparseable stdout, a version other than 1, an unknown outcome word, `written` with a null id, `reasons` not a string
  array, exit 2 with empty stdout, an older tool's `I9 link` line, a bad card id; each resolves `failed`, the next
  write still runs, one log line per distinct failure.
- `capture_ReadsTheNewId ($case)`: from the JSON line; a refused capture rejects naming the reason; an older tool's
  `I7 add` line rejects.
- `writes_RunOneAtATime` and `dispose_StopsWrites` stay (dispose: a later write resolves `failed`, capture rejects).
- Delete `apply_SkipsNoOpMoves`, `apply_OverlayHoldsUntilTheReadChanges`, `renamed_DropsTheOverlayAndPassesItOn`.

## Premises

| Premise | Tree | Kind | Verdict | Evidence |
|---|---|---|---|---|
| `contract.ts` holds `INITIATIVE_WAITS_KINDS`, `InitiativeWaits`, `CardWaits`, `CardMove`, `isUnroutedWaits`, `needsYou`, `Initiative.waits` to change | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/contract.ts` 60–66, 70–73, 76, 81–88, 107–111, 145, 155–157 |
| `INITIATIVE_WAITS_KINDS` today differs from the tool's order (`pick, install` last two), so a reorder is needed | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/contract.ts` 60–66: `answer, review, input, pick, install` |
| the tool's order of kinds is `answer, review, input, install, pick` | ai@board-card-link | world | holds | `wigley-agents/tools/intake/README.md` 79: "in that order of kinds" |
| `CardMove`'s `waits` member today has the `waits: null` / `clears?` form to remove | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/contract.ts` 83 |
| `isUnroutedWaits` and `needsYou` read a single `waits` today | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/contract.ts` 107 (`InitiativeWaits \| null`), 156 (`waits !== null`) |
| `board-writer.ts` holds `isNoOp`, `SETTABLE_STATES`, `OverlayEntry`, `withOverlay`, `remember`, `changesOf`, `renamed` and `apply` to remove | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/board-writer.ts` 25, 42–43, 53, 97, 110, 214, 246, 196 |
| `createBoardWriter` deps take `processes: Pick<ProcessRunner, 'run' \| 'resolveProgram'>` and `log: PluginLog` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/board-writer.ts` 58–63; `src/contracts/processes.ts` 45, 91 |
| one run at a time in call order via `createSerialQueue` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/board-writer.ts` 11, 65; `src/shared/serial-queue.ts` |
| failures logged once per distinct line (`logOnce`) "as today" | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/board-writer.ts` 72–77 |
| `close`, `link`, `unlink`, `install` args "as today" exist to keep | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/board-writer.ts` 285–316 |
| `start` runs `update … --state "in progress" --actor app` today | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/board-writer.ts` 271 |
| `cardIdOf` and `cardRefOf` exist for the card id and the no-card-id check | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/contract.ts` 49–57 |
| `Disposable` contract exists for `BoardWriter & Disposable` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/board-writer.ts` 1, 205 |
| intake `update` takes `--waits <kind> [<text>]` and `--clear-waits <kind>`, each with `--actor app` | ai@board-card-link | world | holds | `wigley-agents/tools/intake/README.md` 135, 180 |
| `--clear-waits` accepts every `HeldWaitsKind` (`answer`, `review`, `input`) | ai@board-card-link | world | holds | `wigley-agents/tools/intake/README.md` 135 |
| `--since-renumber <seq>` is taken by exactly `update`, `close`, `link`, `unlink` | ai@board-card-link | world | holds | `wigley-agents/tools/intake/README.md` 135, 136, 139, 140, 148 |
| `--json` is taken by every run the writer makes: `capture`, `add`, `update`, `close`, `link`, `unlink` | ai@board-card-link | world | holds | `wigley-agents/tools/intake/README.md` 133–140, 274 |
| the outcome line is one JSON object with `version` 1, `outcome`, `ledger`, `id`, `reasons` | ai@board-card-link | world | holds | `wigley-agents/tools/intake/README.md` 274–278 |
| outcomes are `written`, `unchanged`, `not-yet`, `refused`; exit 0 for the first two, 1 for the others | ai@board-card-link | world | holds | `wigley-agents/tools/intake/README.md` 281–286 |
| `id` is null only when the id names no item (a refusal); `reasons` is `[]` on `written`/`unchanged` | ai@board-card-link | world | holds | `wigley-agents/tools/intake/README.md` 286, 288–290 |
| the outcome's `id` names the id after `--since-renumber` mapping, which may differ from the id asked | ai@board-card-link | world | holds | `wigley-agents/tools/intake/README.md` 148–151, 288 |
| for `capture` and `add` (install) the outcome's `id` is the new card | ai@board-card-link | world | holds | `wigley-agents/tools/intake/README.md` 289 |
| a usage error (exit 2) prints no JSON | ai@board-card-link | world | holds | `wigley-agents/tools/intake/README.md` 291 |
| an older tool prints event lines such as `I9 link`, `I7 add` | ai@board-card-link | world | holds | `wigley-agents/tools/intake/README.md` 270–271 |
| the install move runs `add … --route follow-up --source <card> --waits install <text> --actor app` | ai@board-card-link | world | holds | `wigley-agents/tools/intake/README.md` 134; `src/plugins/managers/main/board-writer.ts` 299–316 |
| test `apply_RunsEachMoveAsIntakeArgs` about lines 174–183, with the long install title row | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/board-writer.test.ts` 174, 183 |
| test `apply_LogsFailureAndGoesOn` about line 397 | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/board-writer.test.ts` 397 |
| tests `capture_ReadsTheNewId`, `writes_RunOneAtATime`, `dispose_StopsWrites` exist to keep | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/board-writer.test.ts` 453, 419, 530 |
| tests `apply_SkipsNoOpMoves`, `apply_OverlayHoldsUntilTheReadChanges`, `renamed_DropsTheOverlayAndPassesItOn` exist to delete | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/board-writer.test.ts` 319, 342, 518 |
| the repo's npm test script runs vitest, so it filters to one file | wigley-ai-gui@board-card-link | tree | holds | `package.json` 23: `"test": "vitest run"`; 22: `"typecheck": "tsc --noEmit"` |
| `npx` is denied | world | world | holds | `~/.agents/AGENTS.local.md` § Claude Code settings (machine settings deny `npx`) |
| the callers that stop type-checking are intake-state, card-moves, form-card-waits, route-gate, completion-notice, card-links, initiatives-model, hub-sections, start, demo-steps and 06's waits fixtures | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/intake-state.ts` 4, 8, 253; `main/card-links.ts` 3, 26; `main/completion-notice.ts` 77; `main/start.ts` 870, 885, 970, 1637; `page/hub-sections.ts` 243; `page/demo-steps.ts` 14, 64–99; card-moves, form-card-waits, route-gate read `CardMove`/`waits` |
| every file the typecheck flags is in 05's, 06's or 07's Files | plan | sibling | holds | a grep of `src/plugins/managers` for `waits`, `CardMove`, `isUnroutedWaits`, `needsYou`, `apply`, `renamed` finds no other file using them as types (others are prose); `05-sources-to-wants.md`, `06-waits-list-read-side.md`, `07-wire-the-sync.md` Files list the rest, `card-links.ts` deleted by 07 |
| the shapes to produce (`HeldWaitsKind`, `HeldWaits`, `CardMove`, `WriteOutcome`, `BoardWriter`, `createBoardWriter` deps with `renumberSeqOf`) are given in plan.md § File Structure | plan | sibling | holds | `plan.md` § File Structure, Shared names |
| a renumber seq per ledger exists for 07 to feed `renumberSeqOf` | wigley-ai-gui@board-card-link | tree | holds | `src/plugins/managers/main/managers-store.ts` 48, 289 (`loadedRenamedSeq`) |
| form `1797348358-0c58874d` Q1 decided that intake decides every move and the writer drops its skip check and overlay | world | world | holds | round file `1797348358-0c58874d.json` question 1 choice 1 (recommended), answered 1 by the user |
| `writing-tests` § One test per behaviour exists to follow | ai@board-card-link | tree | holds | `wigley-ai-marketplace/plugins/wigley/skills/writing-tests/SKILL.md` exists (read from the main `ai` clone; section not opened) |

## Proof

Commit 499b4c01c, 3596e9347 · proof: diff read: every Produces present in contract.ts/board-writer.ts; tsc shows no error in 03's files (87 elsewhere, owned by 05-07); oxfmt applied, oxlint clean · concerns: multi-line doc comments on WriteOutcome/BoardWriter/createBoardWriter (writing-code § Comments); readOutcome narrows unknown; failure tests assert the logged line, not each wording
