import { describe, expect, it } from 'vitest';
import { stoppedMessage } from './stopped-message';
import type { StuckCause } from './stuck-test';

const READING: StuckCause = { how: 'reading', program: 'eza' };

function messageFor(
  change: Partial<Parameters<typeof stoppedMessage>[0]>,
): string {
  return stoppedMessage({
    taskId: 'b1x2',
    description: 'List the folder',
    isBackground: true,
    subagentName: null,
    cause: READING,
    ...change,
  });
}

describe('stoppedMessage', () => {
  it('names the program that waited for standard input', () => {
    expect(messageFor({})).toBe(
      'I stopped background command "List the folder" (task b1x2): it was stuck and could not finish. `eza` was waiting to read standard input, and nothing feeds it. Give that program a file or path to read, or add `</dev/null` to it, and run the command again.',
    );
  });

  it('names the pipe a search was opening', () => {
    const message = messageFor({
      cause: { how: 'opening', program: 'grep', pipe: '/tmp/done.fifo' },
    });

    expect(message).toContain(
      '`grep` was opening the named pipe `/tmp/done.fifo`, and nothing writes to it. Leave that folder or file out.',
    );
  });

  it.each([
    { isBackground: true, subagentName: null, exit: false, subagent: false },
    { isBackground: false, subagentName: null, exit: true, subagent: false },
    { isBackground: true, subagentName: 'scout', exit: false, subagent: true },
  ])(
    'adds what a background=$isBackground command of subagent $subagentName needs',
    ({ isBackground, subagentName, exit, subagent }) => {
      const message = messageFor({ isBackground, subagentName });

      expect(message.includes('Its exit code 137 is this stop.')).toBe(exit);
      expect(
        message.includes(
          'Subagent "scout" started it and was told only that it was stopped, so pass the reason on if it still works.',
        ),
      ).toBe(subagent);
      expect(message.startsWith('I stopped background command')).toBe(
        isBackground,
      );
    },
  );
});
