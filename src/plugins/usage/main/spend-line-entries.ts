import { isJsonObject } from '../../../shared/json';

export const DEFAULT_SPEND_INTERVAL_MINUTES = 15;

export type SpendLineEntry =
  | {
      label: string;
      key: string;
      command: string;
      args: readonly string[];
      minIntervalMs: number;
      problem: null;
    }
  | { label: string; key: string; problem: string };

export function readSpendLineEntries(
  setting: readonly unknown[],
): SpendLineEntry[] {
  const entries: SpendLineEntry[] = [];
  setting.forEach((raw, index) => {
    const fallbackLabel = `spend line ${index + 1}`;
    if (!isJsonObject(raw)) {
      entries.push(problemEntry(index, fallbackLabel, 'is not an object'));
      return;
    }
    if (raw.enabled === false) {
      return;
    }
    const label =
      typeof raw.label === 'string' && raw.label.trim() !== ''
        ? raw.label.trim()
        : null;
    const problem = entryProblem(raw);
    const shownLabel = label ?? fallbackLabel;
    if (label === null || problem !== null) {
      entries.push(problemEntry(index, shownLabel, problem ?? 'needs a label'));
      return;
    }
    const isRepeat = entries.some(
      (entry) => entry.problem === null && entry.label === label,
    );
    if (isRepeat) {
      entries.push(
        problemEntry(
          index,
          `${label} (${index + 1})`,
          `repeats the label ${label}`,
        ),
      );
      return;
    }
    const command = raw.command as string;
    const args = raw.args as string[];
    const minutes =
      (raw.minIntervalMinutes as number | undefined) ??
      DEFAULT_SPEND_INTERVAL_MINUTES;
    entries.push({
      label,
      key: JSON.stringify([label, command, args]),
      command,
      args,
      minIntervalMs: minutes * 60_000,
      problem: null,
    });
  });
  return entries;
}

function entryProblem(raw: Record<string, unknown>): string | null {
  if (typeof raw.command !== 'string' || raw.command.trim() === '') {
    return 'needs a command';
  }
  if (
    !Array.isArray(raw.args) ||
    !raw.args.every((arg) => typeof arg === 'string')
  ) {
    return 'needs args, a list of strings';
  }
  if (raw.enabled !== undefined && typeof raw.enabled !== 'boolean') {
    return 'enabled must be true or false';
  }
  const minutes = raw.minIntervalMinutes;
  if (
    minutes !== undefined &&
    (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes < 1)
  ) {
    return 'minIntervalMinutes must be a number of at least 1';
  }
  return null;
}

function problemEntry(
  index: number,
  label: string,
  problem: string,
): SpendLineEntry {
  return {
    label,
    key: JSON.stringify(['problem', index, label, problem]),
    problem: `${label} ${problem}`,
  };
}
