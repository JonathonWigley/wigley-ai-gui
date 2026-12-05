// A live row as a recipient list names it: `title` is the mailbox's one
// title for the row, `project` the project its row shows.
export interface RecipientRow {
  rowId: string;
  title: string;
  project: string;
}

export type RecipientsResult =
  | { ok: true; rowIds: readonly string[] }
  | { ok: false; refusal: string };

function sameTitle(title: string, asked: string): boolean {
  return title.trim().toLowerCase() === asked.trim().toLowerCase();
}

function candidatesText(matches: readonly RecipientRow[]): string {
  return matches
    .map(({ rowId, title, project }) => `${title} in ${project} (row ${rowId})`)
    .join(', ');
}

// The row one asked entry names: an exact row id, else the one row whose
// title matches, trimmed and in any case, across every project.
function resolveOne(
  asked: string,
  rows: readonly RecipientRow[],
): { rowId: string } | { refusal: string } {
  const byId = rows.find((row) => row.rowId === asked);
  if (byId !== undefined) {
    return { rowId: byId.rowId };
  }
  const matches = rows.filter((row) => sameTitle(row.title, asked));
  if (matches.length === 0) {
    return { refusal: `no open session titled "${asked}"` };
  }
  if (matches.length > 1) {
    return {
      refusal: `"${asked}" names ${matches.length} open sessions: ${candidatesText(matches)}; send to a row id instead`,
    };
  }
  return { rowId: matches[0].rowId };
}

// The rows `asked` names, in the order first named, each once; refused at the
// first entry that names no row or several.
export function resolveRecipients(
  asked: readonly string[],
  rows: readonly RecipientRow[],
): RecipientsResult {
  const rowIds: string[] = [];
  for (const entry of asked) {
    const resolved = resolveOne(entry, rows);
    if ('refusal' in resolved) {
      return { ok: false, refusal: resolved.refusal };
    }
    if (!rowIds.includes(resolved.rowId)) {
      rowIds.push(resolved.rowId);
    }
  }
  return { ok: true, rowIds };
}
