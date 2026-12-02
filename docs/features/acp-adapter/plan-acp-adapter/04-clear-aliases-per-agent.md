# 04 — Per-agent clear aliases

Status: not started
Type: Task
Rung: hard · adds a per-session filter to the slash-command registry and an alias that must come back when a command's dispose frees its name
Wave: 1 · Depends on: none
Plan: [plan.md](plan.md)

Spec: `docs/features/acp-adapter/design.md` § The `acp` plugin, the `/clear` aliases bullet: "an agent's aliases show
and run only in that agent's sessions". `/clear` itself stays for every session.

Files:
- modify `src/plugins/chat/page/slash-commands.ts`
- modify `src/plugins/chat/page/clear-commands.ts`
- modify `src/plugins/chat/page/chat-commands.ts` (`ranSlashCommand`, about line 571)
- modify `src/plugins/chat/page/chat-view.ts` (`ChatViewDeps.slashCommands`, about line 303; `boxCompletions`, about line 1492)
- modify `src/plugins/chat/page/start.ts` (the `slashCommands` dep, about line 340)
- modify `src/contracts/agent.ts` (the `clearAliases` comment only, about line 573)
- test `src/plugins/chat/page/slash-commands.test.ts`
- test `src/plugins/chat/page/clear-commands.test.ts`
- test `src/plugins/chat/page/chat-commands.test.ts`

Bookkeeping:
- remove "Clear aliases are app-wide" (about line 299) and "A clear alias dropped for a conflicting command does not
  return when that command goes" (about line 323) from `docs/features/followups.md` § Harness seams.
- `CHANGELOG.md` under `## Unreleased`: `### Changed` `- A harness's \`/clear\` aliases (Claude's \`/reset\` and \`/new\`) show in the \`/\` completion and run only in that harness's sessions; in another agent's session the name goes to the agent.` and `### Fixed` `- A clear alias skipped or dropped for another command of the same name comes back when that command goes.`

Consumes: `AgentHarnessInfo.clearAliases` (tree: `src/contracts/agent.ts`) · `ChatSessionInfo.harness` (tree:
`src/plugins/chat/contract.ts`, about line 307; `ChatSessionState` extends it, so `session.state.harness` and
`tab.state.harness` hold it) · `KeyedSlotReader<AgentHarnessInfo>` (tree)

Produces (all in `src/plugins/chat/page/slash-commands.ts`, on `SlashCommands`):
- `addAlias(command: AppSlashCommand, onDropped: () => void, appliesTo: (harness: string) => boolean): Disposable`
- `match(text: string, harness: string): { command: AppSlashCommand; args: string } | null`
- `listFor(harness: string): AppSlashCommand[]`
- `onRemoved(listener: (name: string) => void): Disposable`
- `list(): AppSlashCommand[]` stays: every registered command, whatever its filter.

No other task consumes these.

## What changes

**Now:** `addClearCommands` (`clear-commands.ts`) registers `/clear` and the union of every harness's
`clearAliases` as app-wide aliases. `match` and `list` know no session. An alias skipped because another command holds
its name (about line 33), or dropped when another command takes it (about line 38), stays gone until the next
`core.agentHarnesses` change.

**After:**

1. `createSlashCommands` keeps, per alias command, its `appliesTo`. A command registered with `add` applies to every
   harness. `match(text, harness)` answers null for a registered name whose command does not apply to `harness`.
   `listFor(harness)` is `list()` without the commands that do not apply to `harness`, in registration order.
2. `onRemoved(listener)` calls `listener(name)` after a command's own `dispose` removed it, so the name is free. It is
   not called when `add` drops an alias, since the name passes straight to the new command, and not for a `dispose`
   of a command that no longer held its name. The listener's handle removes it.
3. `addClearCommands`:
   - Keeps `wanted: readonly string[]` (the result of `clearAliasesOf`, as now) and `held: Map<string, Disposable>`
     (the alias registrations alive now).
   - `ensureAliases()` adds every name of `wanted` that `held` lacks and no command holds (`commands.list()` names),
     in `wanted` order. Each alias is `commands.addAlias(clearCommand(name), onDropped, appliesTo)`, where
     `appliesTo = (harness) => harnesses.get(harness)?.clearAliases.includes(name) === true`, read from the slot at
     each call. `onDropped` deletes `name` from `held` and logs as now. A name held by another command is skipped and
     logged as now: `clear alias /<name> skipped: /<name> is already registered`, once: a `skipped` set keeps each
     name logged, and a name leaves it when it is held or no longer wanted, so a later pass does not log it again.
   - On a `core.agentHarnesses` change: compute the new `wanted`. When it equals the old (`sameNames`), do nothing.
     Else set `wanted` first, then dispose and delete from `held` each name no longer wanted, then `ensureAliases()`.
   - `commands.onRemoved((name) => …)`: when `name` is in `wanted` and not in `held`, `ensureAliases()`. A name the
     task itself disposed is no longer in `wanted`, so it is not re-added.
   - `dispose` disposes, in this order through `callEach`: the slot listener, the `onRemoved` listener, every alias in
     `held`, then `/clear`.
4. `/clear` is registered with `add`, so it applies to every harness.
5. `chat-commands.ts` `ranSlashCommand` passes `session.state.harness` to `match`. A text naming an alias that does not
   apply goes on to the agent as a normal message.
6. `ChatViewDeps.slashCommands` becomes `slashCommands(harness: string): AppSlashCommand[]`. `boxCompletions` calls it
   with `tab.state.harness`. `start.ts` passes `(harness) => slashCommands.listFor(harness)`. `completionCommands` is
   unchanged: with the filtered list, an alias that does not apply no longer hides the agent's own command of that
   name.
7. The `clearAliases` comment in `src/contracts/agent.ts` says: the names typed after `/` that clear a session of this
   harness, beside the app's own `clear`, which every session has.

## Decisions

- The filter is a predicate given at `addAlias`, not a field on `AppSlashCommand`: only clear aliases need it, and
  `addSlashCommand` (chat's export to other plugins) stays as it is.
- One registration per alias name, whose predicate reads the slot at each call. Two harnesses that declare one name
  share one alias that applies to both. A harness that changes its aliases changes the predicate's answer at once.
- An alias still yields its name to any command added later (the existing `add` rule), for every harness. Scoping a
  conflict per harness is not in scope.
- A row whose harness is not registered (the harness left) gets `/clear` and no alias.
- `docs/features/agent-chat/design.md` § Clear (about line 496) says "an alias clears any session, whatever its
  harness"; it goes stale with this task. Task 03 edits the same file in this wave, so this task does not edit it.
  Task 15 (doc re-read) fixes that line.

## GIVEN / WHEN / THEN

- GIVEN harness `claude` with aliases `reset`, `new` and harness `auri` with none WHEN the `/` completion opens in an
  `auri` row THEN it lists `clear` and not `reset` or `new`.
- GIVEN the same WHEN `/reset` is sent in an `auri` row THEN no app command runs and the text goes to the agent.
- GIVEN alias `reset` skipped because a plugin registered `/reset` first WHEN that plugin's command is disposed THEN
  `/reset` is a clear alias again for `claude` rows.

## Tests

`slash-commands.test.ts` (`describe('slash commands')`):

- `match_AliasNotForTheHarness_IsNull` (table): alias `reset` with `appliesTo: (h) => h === 'claude'`;
  `match('/reset', 'claude')` → the alias; `match('/reset', 'auri')` → null; `add`-registered `login`:
  `match('/login', 'auri')` → `login`.
- `listFor_LeavesOutCommandsNotForTheHarness`: commands `clear` (add), `reset` (alias for `claude`). `listFor('claude')`
  names `['clear', 'reset']`; `listFor('auri')` names `['clear']`; `list()` names `['clear', 'reset']`.
- `onRemoved_OnlyADisposeThatFreesTheName_CallsTheListener`: dispose of `a` → listener got `['a']`; alias `b` then
  `add` of `b` → still `['a']` (`onDropped` ran); dispose of the dropped alias's handle → still `['a']`; dispose of
  the new `b` → `['a', 'b']`; a disposed listener hears nothing more.
- Update every existing `match('/x')` call to pass a harness (`'claude'`); assertions stay.

`clear-commands.test.ts` (`clearCommands` helper: harness ids are `harness-<index>`):

- `addClearCommands_AliasRun_OnlyInItsHarnessesRows`: harnesses `[['reset'], []]`.
  `match('/reset', 'harness-0')` runs `clear` for the session (`invoked` is `[['clear', 'row-1']]`);
  `match('/reset', 'harness-1')` is null; `match('/clear', 'harness-1')` is the clear command.
- `addClearCommands_SharedAliasName_AppliesToBothHarnesses`: harnesses `[['new'], ['new']]`; `names()` is
  `['clear', 'new']`; `listFor('harness-0')` and `listFor('harness-1')` both hold `new`.
- `addClearCommands_SlotChangesAliases_PredicateFollowsAtOnce`: harnesses `[['reset']]`, then `slot.set('harness-1',
  ['reset'])`: `match('/reset', 'harness-1')` is the alias, with no re-registration (`names()` unchanged).
- `addClearCommands_SkippedAliasReturnsWhenTheHolderGoes`: `before: [command('reset')]`, harnesses `[['reset']]`;
  dispose the plugin's `reset` registration; `match('/reset', 'harness-0')?.command.description` is
  `Clear the conversation and restart the agent`; `logged` holds the skip line once.
- `addClearCommands_DroppedAliasReturnsWhenTheCommandGoes`: harnesses `[['reset']]`; `commands.add(command('reset'))`
  then dispose it; the clear alias holds `/reset` again; `logged` is
  `['clear alias /reset dropped: /reset is registered by another command']`.
- Add `addClearCommands_TwoSkippedNames_EachLoggedOnce`: `before: [command('a'), command('b')]`, harnesses
  `[['a', 'b']]`; dispose the plugin's `a`: `logged` holds `b`'s skip line once.
- `chat-commands.test.ts`: add `ranSlashCommand_AliasFollowsTheRowsHarness` (table): a `claude` row (aliases
  `reset`) sending `/reset` clears it; an `auri` row (no aliases) sending `/reset` sends the text to the agent as a
  message. Add `boxCompletions_PassesTheTabsHarness`: an agent command `reset` shows in the `auri` row's completion
  and the clear alias in the `claude` row's.
- Keep `addClearCommands_SlotChanges_ReregistersTheAliases`, `…_AliasHeldByAnotherCommand_SkipsAndLogs`,
  `…_AliasThenPluginCommand_AliasYieldsAndLogs` and the dispose table; pass a harness to each `match`. The dispose
  table also asserts that disposing the handle and then disposing another command re-adds nothing (`list()` stays
  `[]` or `[reset]`).

## Done when

`npm run typecheck`, `npm run lint` and the tests above pass.

## Deferred to 16

- In a drive run on `acp-fake` (task 14), the `/` completion of a `Fake` row lists `/reset` (the fake harness's
  alias); that of a `fake-acp` row does not.

## Commit

One commit for the group: code, tests, the contract comment, the follow-up removals and the CHANGELOG lines.

## Proof
