import type { LedgersReadState } from './initiatives-watch';

// Which managers have no domain, and who was told: `pending`, the manager rows no domain charter names, in the
// managers' order; `told`, the rows already sent the domain note in their current spell.
export interface DomainStatus {
  pending: readonly string[];
  told: readonly string[];
}

// One step's status, with `tell`, the rows whose spell starts now and get the note, and `ended`, the rows whose spell
// ended because a domain now names them.
export interface DomainStatusStep {
  status: DomainStatus;
  tell: readonly string[];
  ended: readonly string[];
}

export const NO_DOMAIN_STATUS: DomainStatus = { pending: [], told: [] };

// The status after `last`, from each manager row's domains (`domainsByRow`: its keys are the managers, in their order,
// `[]` for one with no domain) and how far the watch read the ledgers. Only a finished read (`read`) marks a row
// pending; a read in flight (`settling`) keeps the rows already pending that are still unbound and clears a row the
// snapshot finds bound; a failed or absent read (`unread`) marks none, yet keeps who was told so a read that returns
// tells no one again. A row that stops being a manager leaves `told`, so its next spell is told again.
export function nextDomainStatus(
  last: DomainStatus,
  domainsByRow: Readonly<Record<string, readonly string[]>>,
  ledgersRead: LedgersReadState,
): DomainStatusStep {
  const isManager = (rowId: string): boolean =>
    Object.hasOwn(domainsByRow, rowId);
  const isUnbound = (rowId: string): boolean =>
    isManager(rowId) && domainsByRow[rowId].length === 0;
  const toldManagers = last.told.filter(isManager);
  switch (ledgersRead) {
    case 'read': {
      const pending = Object.keys(domainsByRow).filter(isUnbound);
      return {
        status: { pending, told: pending },
        tell: pending.filter((rowId) => !last.told.includes(rowId)),
        ended: toldManagers.filter((rowId) => !pending.includes(rowId)),
      };
    }
    case 'settling':
      return {
        status: {
          pending: last.pending.filter(isUnbound),
          told: toldManagers,
        },
        tell: [],
        ended: last.pending.filter(
          (rowId) => isManager(rowId) && !isUnbound(rowId),
        ),
      };
    case 'unread':
      return {
        status: { pending: [], told: toldManagers },
        tell: [],
        ended: [],
      };
  }
}

// The note a manager with no domain gets, through the mailbox and pinned at each of its process starts while pending.
export function domainPendingNote(title: string): string {
  return (
    `This session is a manager with no domain: no domain charter names its title, "${title}". Set up its domain ` +
    "with the user before any other work, as the manager rules' § Setting up a domain says. Until a domain charter " +
    'names this title, the app starts and attaches no workers for it.'
  );
}

// What `start_session` returns to a manager with no domain that starts a session other than a manager.
export const LAUNCH_REFUSAL =
  "This session is a manager with no domain, so it starts no workers yet. Set up its domain first, as the manager rules' " +
  "§ Setting up a domain says. If it was just bound, wait until the app's managers.domainPending state no longer lists " +
  'this session, then try again.';

// Why the page cannot attach a worker to a manager with no domain.
export function attachRefusal(managerTitle: string): string {
  return `${managerTitle} has no domain yet: it takes workers once its domain is set up and the app has read it`;
}
