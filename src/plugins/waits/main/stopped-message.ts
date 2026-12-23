import type { StuckCause } from './stuck-test';

export function stoppedMessage(stop: {
  taskId: string;
  description: string;
  isBackground: boolean;
  subagentName: string | null;
  cause: StuckCause;
}): string {
  const command = stop.isBackground ? 'background command' : 'command';
  const parts = [
    `I stopped ${command} "${stop.description}" (task ${stop.taskId}): it was stuck and could not finish.`,
    reasonOf(stop.cause),
  ];
  if (!stop.isBackground) {
    parts.push('Its exit code 137 is this stop.');
  }
  if (stop.subagentName !== null) {
    parts.push(
      `Subagent "${stop.subagentName}" started it and was told only that it was stopped, so pass the reason on if it still works.`,
    );
  }
  return parts.join(' ');
}

function reasonOf(cause: StuckCause): string {
  if (cause.how === 'opening') {
    return `\`${cause.program}\` was opening the named pipe \`${cause.pipe}\`, and nothing writes to it. Leave that folder or file out.`;
  }
  return `\`${cause.program}\` was waiting to read standard input, and nothing feeds it. Give that program a file or path to read, or add \`</dev/null\` to it, and run the command again.`;
}
