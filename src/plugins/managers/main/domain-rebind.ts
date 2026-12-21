import type { PluginLog } from '../../../contracts/log';
import type { ProcessRunner } from '../../../contracts/processes';
import { errorText, exitText } from '../../../shared/error-text';
import { programNotFoundMessage } from '../../../shared/program-lookup';

// A rebind commits and pushes the domain's charter under the ledgers' writer lock, so it may wait on another write.
const RUN_TIMEOUT_MS = 120_000;

export interface DomainRebindDeps {
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  log: PluginLog;
  // The domains whose charter names `title` in the last good `intake ledgers` list; null while no good list is held.
  domainsNamedBy(title: string): readonly string[] | null;
  // Whether a real manager row other than `rowId` shows `title`.
  isShownByOther(rowId: string, title: string): boolean;
  // A move ended, done or failed: the row's domains read differently now.
  settled(rowId: string): void;
}

// Moves a manager's domains to its row's new title, so a rename, by the user's dialog or an agent's
// `sessions.setTitle`, never leaves the manager domain pending. Domains bind to the title a manager row shows
// (`decision domain --session`), and each title change of a real manager runs `decision rebind <domain> --manager
// "<new title>"` for every domain its last title held, one run at a time across rows.
export interface DomainRebind {
  // A real manager row's shown title. The first one heard for a row is remembered; another moves the domains the
  // last one held. A row whose move is still open moves the same domains on to the newest title, unless another
  // manager shows it: then the move ends, logged, and the row's next title is only remembered. A rename refused
  // because another manager shows the title keeps the old title as the row's last, where its domains still are.
  titleSeen(rowId: string, title: string): void;
  // The domains a row's move carries, which the row keeps from its rename until the good list names its new title,
  // so it is never domain pending in between; null for a row with no move.
  movingDomains(rowId: string): readonly string[] | null;
  // A new good list: ends each finished move whose every domain the list names under the row's title, and, logged,
  // each finished move the second good list since its run still does not name so.
  listed(): void;
  // The row is no longer a real manager: its title and any move are dropped.
  forget(rowId: string): void;
  dispose(): void;
}

interface Move {
  domains: readonly string[];
  // The title the domains go to: the row's newest.
  title: string;
  // The title the last finished run bound them to; null before one finished.
  boundTo: string | null;
  // The good lists read since that run finished.
  listsSinceBound: number;
}

// The good lists after a finished run that may still not name its title: the first may have been read before the run
// wrote. A move still unnamed past them ends anyway, so a domain moved elsewhere since never stays on the row.
const LISTS_TO_NAME_A_MOVE = 2;

export function createDomainRebind(deps: DomainRebindDeps): DomainRebind {
  const { processes, log } = deps;
  const lastTitles = new Map<string, string>();
  const moves = new Map<string, Move>();
  let queue: Promise<void> = Promise.resolve();
  let disposed = false;

  // The first failure of a domain's run, as a log line; null when every domain moved. The rebind never aborts a run,
  // but the plugin host stops a stopping plugin's processes, so a quit mid-move can split the domains between two
  // titles: judged too unlikely to guard, and the manager rule's check of `decision domain --session` catches it.
  const rebind = async (
    domains: readonly string[],
    title: string,
  ): Promise<string | null> => {
    const program = await processes.resolveProgram('decision');
    if (program === null) {
      return programNotFoundMessage('decision');
    }
    for (const domain of domains) {
      const name = `decision rebind ${domain}`;
      try {
        const result = await processes.run(
          program.command,
          [...program.args, 'rebind', domain, '--manager', title],
          { timeoutMs: RUN_TIMEOUT_MS },
        );
        if (result.code !== 0 || result.timedOut) {
          return `${name} ${exitText(result)}`;
        }
      } catch (error) {
        return `${name} not run: ${errorText(error)}`;
      }
    }
    return null;
  };

  const isNamedUnder = (move: Move): boolean => {
    const named = deps.domainsNamedBy(move.title);
    return (
      named !== null && move.domains.every((domain) => named.includes(domain))
    );
  };

  // Runs the row's move to its newest title, when no finished run bound it there already.
  const runMove = async (rowId: string): Promise<void> => {
    const move = moves.get(rowId);
    if (disposed || move === undefined || move.boundTo === move.title) {
      return;
    }
    const title = move.title;
    const failure = await rebind(move.domains, title);
    if (disposed) {
      return;
    }
    // Logged even for a move dropped mid-run, so the log says where its domains went.
    log(
      failure === null
        ? `domains moved: ${move.domains.join(', ')} → "${title}"`
        : `domains of row ${rowId} not moved to "${title}": ${failure}`,
    );
    if (moves.get(rowId) !== move) {
      return;
    }
    if (failure !== null) {
      moves.delete(rowId);
      deps.settled(rowId);
      return;
    }
    move.boundTo = title;
    move.listsSinceBound = 0;
    if (move.title === title && isNamedUnder(move)) {
      moves.delete(rowId);
    }
    deps.settled(rowId);
  };

  const enqueue = (rowId: string): void => {
    queue = queue.then(() =>
      runMove(rowId).catch((error: unknown) =>
        log(`domain move of row ${rowId} failed: ${errorText(error)}`),
      ),
    );
  };

  return {
    titleSeen(rowId, title) {
      const last = lastTitles.get(rowId);
      lastTitles.set(rowId, title);
      if (disposed || last === undefined || last === title) {
        return;
      }
      const move = moves.get(rowId);
      if (move !== undefined) {
        if (deps.isShownByOther(rowId, title)) {
          log(
            `domains ${move.domains.join(', ')} not moved on to "${title}": another manager shows it`,
          );
          moves.delete(rowId);
          // Where the domains end up turns on the run in flight, so the row's next title is only remembered: read
          // as a rename, it would move the other manager's domains.
          lastTitles.delete(rowId);
          return;
        }
        move.title = title;
        enqueue(rowId);
        return;
      }
      const domains = deps.domainsNamedBy(last);
      if (domains === null) {
        log(
          `"${last}" renamed "${title}" before the domain list was read: no domain moved`,
        );
        return;
      }
      if (domains.length === 0) {
        return;
      }
      if (deps.isShownByOther(rowId, title)) {
        log(`domains of "${last}" not moved: another manager shows "${title}"`);
        // The domains stay on the old title, so the row's next rename moves them and never the other manager's.
        lastTitles.set(rowId, last);
        return;
      }
      moves.set(rowId, { domains, title, boundTo: null, listsSinceBound: 0 });
      enqueue(rowId);
    },
    movingDomains: (rowId) => moves.get(rowId)?.domains ?? null,
    listed() {
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
      for (const [rowId, move] of [...moves]) {
        if (move.boundTo !== move.title) {
          continue;
        }
        move.listsSinceBound += 1;
        if (isNamedUnder(move)) {
          moves.delete(rowId);
        } else if (move.listsSinceBound >= LISTS_TO_NAME_A_MOVE) {
          log(
            `domains ${move.domains.join(', ')} not listed under "${move.title}" after the move: row ${rowId} lets them go`,
          );
          moves.delete(rowId);
        }
      }
    },
    forget(rowId) {
      lastTitles.delete(rowId);
      moves.delete(rowId);
    },
    dispose() {
      disposed = true;
    },
  };
}
