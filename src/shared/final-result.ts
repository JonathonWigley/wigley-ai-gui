export const FINAL_RESULT_LABELS = [
  'Status:',
  'You need to:',
  'Commits:',
  'Checks:',
  'Decided alone:',
  'Follow-ups:',
  'Paths:',
] as const;

export type FinalResultLabel = (typeof FINAL_RESULT_LABELS)[number];

const BOLD_MARKS = /\*\*/g;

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

// Each label's value from the first line it starts, without `**` marks; a label no line starts is absent.
export function finalResultFields(
  text: string,
): ReadonlyMap<FinalResultLabel, string> {
  const lines = text.split('\n').map((line) => line.trimStart());
  const fields = new Map<FinalResultLabel, string>();
  for (const label of FINAL_RESULT_LABELS) {
    const line = lines.find((each) => each.startsWith(label));
    if (line !== undefined) {
      fields.set(label, line.slice(label.length).replace(BOLD_MARKS, '').trim());
    }
  }
  return fields;
}
