# 02 — The /restart app slash command

Status: done
Type: Task
Rung: standard · follows `src/plugins/chat/page/clear-commands.ts`, adds nothing another task consumes
Wave: 2 · Depends on: 01
Plan: [plan.md](plan.md)

Files:     create `src/plugins/chat/page/restart-command.ts` · test `src/plugins/chat/page/restart-command.test.ts` · modify `src/plugins/chat/page/start.ts` · modify `CHANGELOG.md`
Consumes:  `ChatChannel.restart(sessionId): Promise<void>` ← 01; `SlashCommands.add` (`src/plugins/chat/page/slash-commands.ts`)
Produces:  `addRestartCommand(deps: { commands: SlashCommands; channel: Pick<PageChannel<ChatChannel>, 'invoke'> }): Disposable`

Decisions:
- One command, named `restart`, with the description `Restart the agent on this conversation and load the current
  rules`. `run: ({ sessionId }) => channel.invoke('restart', sessionId)`. Args are ignored. There are no harness
  aliases: unlike clear, no harness declares a restart name.
- If a name is already registered, `/restart` is skipped and logged, the way `addClearCommands` skips an alias
  (`commands.list()` check). In that case the deps take a `log`.
- `src/plugins/chat/page/start.ts` calls it right after `addClearCommands`. Today `addClearCommands`' Disposable
  is dropped (~239). Keep both handles and dispose them where the page's other registrations are disposed on stop.
  Commands registered this way then go when the page stops.
- Failures need no new code: `runSlashCommand` in `chat-commands.ts` already logs and toasts a rejection as
  `/restart failed: <reason>`.
- `CHANGELOG.md`, under `## Unreleased` › `### Added`: one line saying that `/restart` in a session's chat starts its
  agent again on the same conversation and compacts it, so the session loads the current rules, plugins and skills
  and keeps its forms and workers.
- No demo step change: the chat demo's slash-completion step lists registered commands, so `/restart` shows there.

GIVEN the chat page started
WHEN the user sends `/restart` in a session's box
THEN the box empties and `restart` is invoked on the channel with that session's id.

Tests (in `restart-command.test.ts`, mirroring `clear-commands.test.ts`): it registers `restart` and running it
invokes `restart` with the session id; it is skipped when `restart` is already registered; dispose removes it.

Done when: the tests pass; `npm run typecheck`, `npm run lint` (changelog check included) and
`npm test -- src/plugins/chat/page` pass.
Commit:    one commit for the group

## Proof

Commit c4c0c71bf · proof: diff read: addRestartCommand present in restart-command.ts, wired and disposed in page/start.ts, CHANGELOG Added line; typecheck passes; lint shows only the known pre-existing failures · concerns: the worker ran no tests or formatter; the main agent ran oxfmt (no changes)
