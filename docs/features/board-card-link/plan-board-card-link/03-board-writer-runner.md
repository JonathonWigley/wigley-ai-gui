# 03 — Board writer: a plain runner returning the tool's outcome

Status: not started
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

## Proof
