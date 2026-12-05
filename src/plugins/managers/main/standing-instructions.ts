import type { PluginLog } from '../../../contracts/log';
import type {
  ProcessResult,
  ProcessRunner,
} from '../../../contracts/processes';
import { errorText, exitText } from '../../../shared/error-text';
import { programNotFoundMessage } from '../../../shared/program-lookup';

const HEADING = 'Standing instructions';
const RUN_TIMEOUT_MS = 30_000;
// `decision show`'s exit for a domain it does not know.
const UNKNOWN_DOMAIN_EXIT = 2;

// The pinned block of a domain's standing instructions: `Standing instructions (<domain>)`, then `output` verbatim,
// its trailing whitespace trimmed; null when nothing is left.
export function standingBlock(domain: string, output: string): string | null {
  const records = output.trimEnd();
  return records === '' ? null : `${HEADING} (${domain})\n${records}`;
}

// Holds each domain's standing instructions, read with `decision show <domain> --kind process --brief`, so a
// synchronous reader can pin them at a process start. `refresh` runs every listed domain again and forgets each domain
// not listed; `ensure` runs only listed domains with no run started since they were last forgotten, or whose every run
// so far failed. One run per domain at a time, and a request during it runs it once more after it. Exit 0 holds the
// block (`standingBlock`, null for no record), and logs `standing instructions <domain>: <n> records` when the block
// changed; exit 2 or no `decision` program holds null; any other exit, a timeout or a failed run keeps the last good
// block. Each failure line is logged once. `dispose` kills every run, and nothing settling after it is held.
export interface StandingInstructions {
  refresh(domains: readonly string[]): void;
  ensure(domains: readonly string[]): void;
  // The domain's last good block; null before its first read, when it has no record, or once it is forgotten.
  textOf(domain: string): string | null;
  dispose(): void;
}

// What one run found: a block to hold, null to hold, or a passing failure that keeps the last good block.
type RunOutcome =
  | { kind: 'read'; block: string | null }
  | { kind: 'dropped'; line: string }
  | { kind: 'kept'; line: string };

export function createStandingInstructions(deps: {
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  log: PluginLog;
}): StandingInstructions {
  const { processes, log } = deps;
  const stopRuns = new AbortController();
  // Each domain's last good block, by domain; a domain read with no record holds null.
  const blocks = new Map<string, string | null>();
  // Each domain with a run started since it was last forgotten, but for one whose every run failed: `ensure` leaves
  // these be.
  const started = new Set<string>();
  // Each domain whose run is in flight, true once a request asked for one more run after it.
  const running = new Map<string, boolean>();
  const logged = new Set<string>();
  let disposed = false;

  const logOnce = (line: string) => {
    if (!logged.has(line)) {
      logged.add(line);
      log(line);
    }
  };

  const readDomain = async (domain: string): Promise<RunOutcome> => {
    const name = `decision show ${domain}`;
    const program = await processes.resolveProgram('decision');
    if (program === null) {
      return { kind: 'dropped', line: programNotFoundMessage('decision') };
    }
    let result: ProcessResult;
    try {
      result = await processes.run(
        program.command,
        [...program.args, 'show', domain, '--kind', 'process', '--brief'],
        { timeoutMs: RUN_TIMEOUT_MS, signal: stopRuns.signal },
      );
    } catch (error) {
      return { kind: 'kept', line: `${name} not run: ${errorText(error)}` };
    }
    if (result.code === UNKNOWN_DOMAIN_EXIT && !result.timedOut) {
      return { kind: 'dropped', line: `${name} ${exitText(result)}` };
    }
    if (result.code !== 0 || result.timedOut) {
      return { kind: 'kept', line: `${name} ${exitText(result)}` };
    }
    return { kind: 'read', block: standingBlock(domain, result.stdout) };
  };

  const hold = (domain: string, outcome: RunOutcome) => {
    switch (outcome.kind) {
      case 'read': {
        const isChanged =
          !blocks.has(domain) || blocks.get(domain) !== outcome.block;
        blocks.set(domain, outcome.block);
        if (isChanged) {
          log(
            `standing instructions ${domain}: ${recordCount(outcome.block)} records`,
          );
        }
        return;
      }
      case 'dropped':
        logOnce(outcome.line);
        blocks.set(domain, null);
        return;
      case 'kept':
        logOnce(outcome.line);
        if (!blocks.has(domain)) {
          started.delete(domain);
        }
        return;
    }
  };

  // Runs `decision show` for the domain, or, while one runs for it, once more after that one.
  const requestRun = (domain: string) => {
    started.add(domain);
    if (running.has(domain)) {
      running.set(domain, true);
      return;
    }
    running.set(domain, false);
    void runDomain(domain);
  };

  const runDomain = async (domain: string) => {
    const outcome = await readDomain(domain).catch(
      (error: unknown): RunOutcome => ({
        kind: 'kept',
        line: `decision show ${domain} not run: ${errorText(error)}`,
      }),
    );
    if (disposed) {
      return;
    }
    const runsAgain = running.get(domain) === true;
    running.delete(domain);
    if (started.has(domain)) {
      hold(domain, outcome);
    }
    if (runsAgain) {
      requestRun(domain);
    }
  };

  return {
    refresh(domains) {
      if (disposed) {
        return;
      }
      const listed = new Set(domains);
      for (const domain of [...started]) {
        if (!listed.has(domain)) {
          started.delete(domain);
          blocks.delete(domain);
        }
      }
      for (const domain of listed) {
        requestRun(domain);
      }
    },
    ensure(domains) {
      if (disposed) {
        return;
      }
      for (const domain of new Set(domains)) {
        if (!started.has(domain)) {
          requestRun(domain);
        }
      }
    },
    textOf: (domain) => blocks.get(domain) ?? null,
    dispose() {
      disposed = true;
      stopRuns.abort();
    },
  };
}

// The block's record lines, its heading left out; 0 for no block.
function recordCount(block: string | null): number {
  return block === null ? 0 : block.split('\n').length - 1;
}
