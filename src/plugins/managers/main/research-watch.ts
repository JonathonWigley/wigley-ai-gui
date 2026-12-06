import type { Timers } from '../../../contracts/ambient';
import type { Files, FileWatch } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import { errorText } from '../../../shared/error-text';

// The ledger `research file` appends each filed report's event to, at the store's root.
const RESEARCH_LEDGER = 'research.jsonl';
const RETRY_MS = 60_000;

// The research store's root as the `research` tool resolves it: `RESEARCH_ROOT`, else `~/wigley-agents/research`.
export function researchStoreRoot(
  env: Readonly<Record<string, string>>,
  homeDir: string,
  paths: Pick<Paths, 'join' | 'expandTilde'>,
): string {
  const root = env.RESEARCH_ROOT;
  return root === undefined || root === ''
    ? paths.join(homeDir, 'wigley-agents', 'research')
    : paths.expandTilde(root, homeDir);
}

// Watches the research store's ledger and calls `changed` when the watch opens, when the ledger changes and when the
// watch may have missed a change. It never makes the store's folder: a missing folder, a failed start or a failed
// watch logs its line once and tries again a minute later. `dispose` closes the watch and clears the retry.
export interface ResearchLedgerWatch {
  dispose(): void;
}

export function createResearchLedgerWatch(deps: {
  files: Pick<Files, 'watch' | 'stat'>;
  timers: Timers;
  log: PluginLog;
  root: string;
  changed(): void;
}): ResearchLedgerWatch {
  const { files, timers, log, root } = deps;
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

  const open = async () => {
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

  void open();

  return {
    dispose() {
      disposed = true;
      watch?.dispose();
      watch = null;
      if (retryTimer !== null) {
        timers.clear(retryTimer);
        retryTimer = null;
      }
    },
  };
}
