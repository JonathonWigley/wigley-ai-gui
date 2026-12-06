import { describe, expect, it } from 'vitest';
import type { AppSlashCommand } from '../contract';
import { addRestartCommand } from './restart-command';
import { createSlashCommands } from './slash-commands';

function restartCommand(before: AppSlashCommand[] = []) {
  const commands = createSlashCommands();
  for (const command of before) {
    commands.add(command);
  }
  const invoked: unknown[][] = [];
  const logged: string[] = [];
  const handle = addRestartCommand({
    commands,
    channel: {
      invoke: (...args: unknown[]) => {
        invoked.push(args);
        return Promise.resolve(undefined);
      },
    } as unknown as Parameters<typeof addRestartCommand>[0]['channel'],
    log: (message) => logged.push(message),
  });
  return { commands, invoked, logged, handle };
}

describe('restart command', () => {
  it('addRestartCommand_Run_InvokesRestartForTheSession', async () => {
    const restart = restartCommand();

    await restart.commands
      .match('/restart')
      ?.command.run({ sessionId: 'row-1', profile: 'work', args: 'ignored' });

    expect(restart.invoked).toEqual([['restart', 'row-1']]);
  });

  it('addRestartCommand_NameHeldByAnotherCommand_SkipsAndLogs', () => {
    const held: AppSlashCommand = {
      name: 'restart',
      description: 'the restart command',
      run: () => undefined,
    };

    const restart = restartCommand([held]);

    expect(restart.commands.list()).toEqual([held]);
    expect(restart.logged).toEqual([
      '/restart skipped: /restart is already registered',
    ]);
    restart.handle.dispose();
    expect(restart.commands.list()).toEqual([held]);
  });

  it('addRestartCommand_Dispose_RemovesTheCommand', () => {
    const restart = restartCommand();

    restart.handle.dispose();

    expect(restart.commands.list()).toEqual([]);
  });
});
