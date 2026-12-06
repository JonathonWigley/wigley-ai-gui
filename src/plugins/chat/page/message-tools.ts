import { type ChatEntry, MAIN_AGENT_ID } from '../../../contracts/agent';
import type { Disposable } from '../../../contracts/disposable';
import { createListeners } from '../../../shared/listeners';

// The tools plugins added whose calls chat draws as the agent's messages.
// `add` registers a tool name until its `dispose`; a name added more than once
// stays registered until its last registration is disposed, and a second
// `dispose` of one registration does nothing. `isMessageTool` is whether
// `entry` is a call of a registered tool. `onChanged` hears each first add of a
// name and each last `dispose` of one.
export interface MessageTools {
  add(toolName: string): Disposable;
  isMessageTool(entry: ChatEntry): boolean;
  onChanged(listener: () => void): Disposable;
}

export function createMessageTools(): MessageTools {
  const registrations = new Map<string, number>();
  const changed = createListeners<void>();
  return {
    add(toolName) {
      const count = registrations.get(toolName) ?? 0;
      registrations.set(toolName, count + 1);
      if (count === 0) {
        changed.tell();
      }
      let isDisposed = false;
      return {
        dispose() {
          if (isDisposed) {
            return;
          }
          isDisposed = true;
          const left = registrations.get(toolName)! - 1;
          if (left > 0) {
            registrations.set(toolName, left);
            return;
          }
          registrations.delete(toolName);
          changed.tell();
        },
      };
    },
    isMessageTool: (entry) =>
      entry.kind === 'tool' && registrations.has(entry.name),
    onChanged: (listener) => changed.add(listener),
  };
}

// The text of a message tool entry: the main agent's call of a tool
// `isMessageTool` names, whose call did not fail and whose `input.text` is a
// non-blank string, that text trimmed; null for every other entry. Chat draws
// such a call as a message, never as a step.
export function messageToolText(
  entry: ChatEntry,
  isMessageTool: (entry: ChatEntry) => boolean,
): string | null {
  if (entry.kind !== 'tool' || entry.agentId !== MAIN_AGENT_ID) {
    return null;
  }
  const hasFailed = entry.result?.isError === true;
  if (hasFailed || !isMessageTool(entry)) {
    return null;
  }
  const { input } = entry;
  const text =
    typeof input === 'object' && input !== null && 'text' in input
      ? input.text
      : null;
  return typeof text === 'string' && text.trim() !== '' ? text.trim() : null;
}
