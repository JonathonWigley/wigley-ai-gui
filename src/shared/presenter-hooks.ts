import type { PluginLog } from '../contracts/log';
import type {
  PresenterHook,
  PresenterHookEvent,
} from '../contracts/presenter-route';
import { errorText } from './error-text';

// A hook whose point matches the event's, as `hookLines` calls it: TypeScript cannot narrow the hook's and the
// event's unions together.
type MatchedHook = { line(event: PresenterHookEvent): string | null };

// The lines the hooks registered for the event's point add to its hand-off message, in list order: each line that
// holds more than white space, as written. A hook that throws is logged and skipped.
export function hookLines(
  hooks: readonly PresenterHook[],
  event: PresenterHookEvent,
  log: PluginLog,
): string[] {
  const lines: string[] = [];
  for (const hook of hooks) {
    if (hook.stop !== event.stop) {
      continue;
    }
    let line: string | null;
    try {
      line = (hook as MatchedHook).line(event);
    } catch (error) {
      log(`presenter hook failed at ${event.stop}: ${errorText(error)}`);
      continue;
    }
    if (line !== null && line.trim() !== '') {
      lines.push(line);
    }
  }
  return lines;
}
