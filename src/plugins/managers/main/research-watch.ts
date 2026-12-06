import type { Timers } from '../../../contracts/ambient';
import type { Files, FileWatch } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type {
  ProcessResult,
  ProcessRunner,
} from '../../../contracts/processes';
import { errorText, exitText } from '../../../shared/error-text';
import { programNotFoundMessage } from '../../../shared/program-lookup';

// The ledger `research file` appends each filed report's event to, at the store's root.
const RESEARCH_LEDGER = 'research.jsonl';
const RUN_TIMEOUT_MS = 30_000;
const RETRY_MS = 60_000;

// The store's root `research root` printed, or why there is none.
type RootLookup =
  | { kind: 'root'; root: string }
  | { kind: 'failed'; reason: string };

// Watches the research store's ledger and calls `changed` when the watch opens, when the ledger changes and when the
// watch may have missed a change. Each open reads the store's root with `research root` first. It never makes the
// store's folder: no root, a missing folder, a failed start or a failed watch logs its line once and tries again a
// minute later. `dispose` closes the watch, stops a root read in flight and clears the retry.
export interface ResearchLedgerWatch {
  dispose(): void;
}

export function createResearchLedgerWatch(deps: {
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  files: Pick<Files, 'watch' | 'stat'>;
  timers: Timers;
  log: PluginLog;
  changed(): void;
}): ResearchLedgerWatch {
  const { processes, files, timers, log } = deps;
  const stopRuns = new AbortController();
  let watch: FileWatch | null = null;
  let retryTimer: number | null = null;
  let disposed = false;
  const logged = new Set<string>();

  const retryLater = (reason: string) => {
    const line = `${reason}; trying again in a minute`;
    if (!logged.has(line)) {
      logged.add(line);
      log(line);
    }
    retryTimer ??= timers.set(() => {
      retryTimer = null;
      void open();
    }, RETRY_MS);
  };

  const watchLedger = (root: string) => {
    try {
      watch = files.watch(
        root,
        (changedPath) => {
          if (changedPath === RESEARCH_LEDGER) {
            deps.changed();
          }
        },
        {
          recursive: false,
          onError: (error) => {
            watch = null;
            retryLater(
              `research store ${root} not watched: ${errorText(error)}`,
            );
          },
          onMissed: () => deps.changed(),
        },
      );
    } catch (error) {
      retryLater(`research store ${root} not watched: ${errorText(error)}`);
      return;
    }
    deps.changed();
  };

  const open = async () => {
    const lookup = await readResearchRoot(processes, stopRuns.signal);
    if (disposed) {
      return;
    }
    if (lookup.kind === 'failed') {
      retryLater(lookup.reason);
      return;
    }
    const { root } = lookup;
    let isFolder: boolean;
    try {
      isFolder = (await files.stat(root))?.isFolder === true;
    } catch (error) {
      if (!disposed) {
        retryLater(`research store ${root} not read: ${errorText(error)}`);
      }
      return;
    }
    if (disposed) {
      return;
    }
    if (!isFolder) {
      retryLater(`research store ${root} not found`);
      return;
    }
    watchLedger(root);
  };

  void open();

  return {
    dispose() {
      disposed = true;
      stopRuns.abort();
      watch?.dispose();
      watch = null;
      if (retryTimer !== null) {
        timers.clear(retryTimer);
        retryTimer = null;
      }
    },
  };
}

// The research store's root, read with `research root`, which prints it on one line.
async function readResearchRoot(
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>,
  signal: AbortSignal,
): Promise<RootLookup> {
  const program = await processes.resolveProgram('research');
  if (program === null) {
    return { kind: 'failed', reason: programNotFoundMessage('research') };
  }
  let result: ProcessResult;
  try {
    result = await processes.run(program.command, [...program.args, 'root'], {
      timeoutMs: RUN_TIMEOUT_MS,
      signal,
    });
  } catch (error) {
    return {
      kind: 'failed',
      reason: `research root not run: ${errorText(error)}`,
    };
  }
  if (result.code !== 0 || result.timedOut) {
    return { kind: 'failed', reason: `research root ${exitText(result)}` };
  }
  const root = result.stdout.trim();
  return root === ''
    ? { kind: 'failed', reason: 'research root printed no root' }
    : { kind: 'root', root };
}
