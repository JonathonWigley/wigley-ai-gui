export const FINAL_RESULT_LABELS = [
  'Status:',
  'You need to:',
  'Commits:',
  'Checks:',
  'Decided alone:',
  'Follow-ups:',
  'Paths:',
] as const;

function startsALine(body: string, label: string): boolean {
  return body.split('\n').some((line) => line.trimStart().startsWith(label));
}

// Presence only: the order of the lines is not checked.
export function finalResultRefusal(body: string): string | null {
  const missing = FINAL_RESULT_LABELS.filter(
    (label) => !startsALine(body, label),
  );
  return missing.length === 0
    ? null
    : `a worker's result needs the final result's lines, each label starting its own line: missing ${missing.join(', ')} (the pinned worker rules, \`worker-of-manager.md\`)`;
}
