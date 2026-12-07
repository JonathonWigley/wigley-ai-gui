import type { CommandPattern } from '../../contracts/contributions';
import { matchCommand } from '../../shared/command-match';

export type PlaytestSignal =
  | { kind: 'start'; projectPath: string | null }
  | { kind: 'stop'; projectPath: string | null };

// The command patterns whose segments open a session's Live view (`open`) and
// close it (`close`), each list in match order.
export interface PlaytestPatterns {
  open: readonly CommandPattern[];
  close: readonly CommandPattern[];
}

// Whether a Bash command's text starts a playtest (a segment that runs a
// pattern in `patterns.open`) or stops one (a pattern in `patterns.close`),
// with the project folder it names, read by `matchCommand`'s rules with open
// patterns before close.
export function parsePlaytestCommand(
  command: string,
  patterns: PlaytestPatterns,
): PlaytestSignal | null {
  const match = matchCommand(command, [...patterns.open, ...patterns.close]);
  if (match === null) {
    return null;
  }
  const kind = patterns.open.includes(match.pattern) ? 'start' : 'stop';
  return { kind, projectPath: match.projectPath };
}
