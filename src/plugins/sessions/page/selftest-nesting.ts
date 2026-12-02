import type { SessionRow, SidebarSection } from '../contract';

const PARENT_DIR = 'nest-parent';
const CHILD_DIR = 'nest-child';

// The self-test's own top section: it claims the `nest-parent` and
// `nest-child` rows the nesting script opens, nesting the child under the
// parent row `rows` holds.
export function nestingSelfTestSection(
  rows: () => Iterable<SessionRow>,
): SidebarSection {
  return {
    id: 'selftest-nesting',
    label: 'Nesting',
    order: 0,
    placement: 'top',
    claims: (row) =>
      row.projectDir === PARENT_DIR || row.projectDir === CHILD_DIR,
    parentOf(row) {
      if (row.projectDir !== CHILD_DIR) {
        return null;
      }
      for (const candidate of rows()) {
        if (candidate.projectDir === PARENT_DIR) {
          return candidate.sessionId;
        }
      }
      return null;
    },
  };
}
