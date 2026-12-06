import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import type { PageChannel } from '../../../contracts/plugin';
import type { ChatChannel } from '../contract';
import type { SlashCommands } from './slash-commands';

export interface RestartCommandDeps {
  commands: SlashCommands;
  channel: Pick<PageChannel<ChatChannel>, 'invoke'>;
  log: PluginLog;
}

const RESTART_NAME = 'restart';

// Registers `/restart`: it starts the session's agent again on the same
// conversation, so the session loads the current rules. Skipped when another
// command already holds the name.
export function addRestartCommand(deps: RestartCommandDeps): Disposable {
  const { commands, channel, log } = deps;
  if (commands.list().some((command) => command.name === RESTART_NAME)) {
    log(`/${RESTART_NAME} skipped: /${RESTART_NAME} is already registered`);
    return { dispose() {} };
  }
  return commands.add({
    name: RESTART_NAME,
    description:
      'Restart the agent on this conversation and load the current rules',
    run: ({ sessionId }) => channel.invoke('restart', sessionId),
  });
}
