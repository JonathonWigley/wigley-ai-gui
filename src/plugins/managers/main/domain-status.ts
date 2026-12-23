// Which managers have no domain: `pending`, the manager rows no domain charter names, in the managers' order. Each
// pending row has been sent the domain note in its current spell.
export interface DomainStatus {
  pending: readonly string[];
}

// One step's status, with `tell`, the rows whose spell starts now and get the note, and `ended`, the rows whose spell
// ended because a domain now names them.
export interface DomainStatusStep {
  status: DomainStatus;
  tell: readonly string[];
  ended: readonly string[];
}

export const NO_DOMAIN_STATUS: DomainStatus = { pending: [] };

// The status after `last`, from each manager row's domains in the last good `intake ledgers` list (`domainsByRow`: its
// keys are the managers, in their order, `[]` for one with no domain) and whether a good list has gone through
// (`isListed`); before one, no row is pending. A row leaving pending, or no longer a manager, ends its spell, so its
// next spell is told again.
export function nextDomainStatus(
  last: DomainStatus,
  domainsByRow: Readonly<Record<string, readonly string[]>>,
  isListed: boolean,
): DomainStatusStep {
  const pending = isListed
    ? Object.keys(domainsByRow).filter(
        (rowId) => domainsByRow[rowId].length === 0,
      )
    : [];
  return {
    status: { pending },
    tell: pending.filter((rowId) => !last.pending.includes(rowId)),
    ended: last.pending.filter(
      (rowId) => Object.hasOwn(domainsByRow, rowId) && !pending.includes(rowId),
    ),
  };
}

export const DOMAIN_PENDING_OPENING =
  'This session is a manager with no domain';

// The note a manager with no domain gets, through the mailbox and pinned at each of its process starts while pending.
export function domainPendingNote(title: string): string {
  return (
    `${DOMAIN_PENDING_OPENING}: no domain charter names its title, "${title}". Set up its domain ` +
    "with the user before any other work, as the manager rules' `manager-reference/domains.md` § Setting up a domain says. Until a domain charter " +
    'names this title, the app starts and attaches no workers for it.'
  );
}

// What `start_session` returns to a manager with no domain that starts a session other than a manager.
export const LAUNCH_REFUSAL =
  "This session is a manager with no domain, so it starts no workers yet. Set up its domain first, as the manager rules' " +
  "`manager-reference/domains.md` § Setting up a domain says. If it was just bound, wait until the app's managers.domainPending state no longer lists " +
  'this session, then try again.';

// What `start_session` returns to a manager that names no cards and starts a role that needs them: any role but the
// manager's and those of the `cardFreeRoles` setting.
export const CARDS_REFUSAL =
  'This session is a manager, so a start_session needs `cards`: the ids of the Initiatives cards the worker works ' +
  'on, each `<ledger>/I<n>` (such as managers/I29). When the work has no card yet, add one with `intake add` first. ' +
  'Only the manager role and the roles in the managers setting `cardFreeRoles` start without one.';

// Why the page cannot attach a worker to a manager with no domain.
export function attachRefusal(managerTitle: string): string {
  return `${managerTitle} has no domain yet: it takes workers once its domain is set up and the app has read it`;
}
