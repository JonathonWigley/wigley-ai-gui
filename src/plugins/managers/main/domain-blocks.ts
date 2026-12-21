import type { PluginLog } from '../../../contracts/log';
import type { ProgramName } from '../../../contracts/platform';
import type {
  ProcessResult,
  ProcessRunner,
} from '../../../contracts/processes';
import { errorText, exitText } from '../../../shared/error-text';
import { programNotFoundMessage } from '../../../shared/program-lookup';

const RUN_TIMEOUT_MS = 30_000;

// What one kind of domain block reads and how it builds and logs the block: the program run for a domain, its args
// after the program's own, the name its log lines give a run, whether a run's result means the program does not know
// the domain, the block built from a run's stdout, and the line logged when a domain's block changed.
export interface DomainBlockSource {
  program: ProgramName;
  runName(domain: string): string;
  args(domain: string): readonly string[];
  knowsNoDomain(result: ProcessResult): boolean;
  block(domain: string, output: string): string | null;
  changedLine(domain: string, block: string | null): string;
}

// A source's `block`: `<heading> (<domain>)`, then a run's stdout verbatim, its trailing whitespace trimmed; null when
// nothing is left.
export function headedBlock(heading: string): DomainBlockSource['block'] {
  return (domain, output) => {
    const records = output.trimEnd();
    return records === '' ? null : `${heading} (${domain})\n${records}`;
  };
}

// The block's record lines, its heading and blank lines left out; 0 for no block.
export function recordCount(block: string | null): number {
  if (block === null) {
    return 0;
  }
  return block
    .split('\n')
    .slice(1)
    .filter((line) => line.trim() !== '').length;
}

// Holds each domain's block, read by running the source's program, so a synchronous reader can pin it at a process
// start. `refresh` runs every listed domain again and forgets each domain not listed; `ensure` runs only listed
// domains with no run started since they were last forgotten, or whose every run so far failed. One run per domain at
// a time, and a request during it runs it once more after it. Exit 0 holds the source's block, and logs the source's
// changed line when the block changed; a result the source reads as an unknown domain, or no program, holds null; any
// other exit, a timeout or a failed run keeps the last good block. Each failure line is logged once. `changed` hears
// each domain whose held value was set for the first time or to another value, once the new value is held. `dispose`
// kills every run, and nothing settling after it is held.
export interface DomainBlocks {
  refresh(domains: readonly string[]): void;
  ensure(domains: readonly string[]): void;
  // The domain's last good block; null before its first read, when its read built none, or once it is forgotten.
  textOf(domain: string): string | null;
  // Whether the domain holds a value, null included: false before its first read and once it is forgotten.
  isRead(domain: string): boolean;
  // Whether the domain's last good read knew the domain and built no block: false before a read, after one the source
  // reads as an unknown domain or no program, and once it is forgotten.
  isEmpty(domain: string): boolean;
  // Whether a run for the domain has ended, failed or not: false before its first run ends and once it is forgotten.
  isSettled(domain: string): boolean;
  dispose(): void;
}

// What one run found: a block to hold, null to hold, or a passing failure that keeps the last good block.
type RunOutcome =
  | { kind: 'read'; block: string | null }
  | { kind: 'dropped'; line: string }
  | { kind: 'kept'; line: string };

export function createDomainBlocks(deps: {
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  log: PluginLog;
  source: DomainBlockSource;
  // `before` is null when the domain held no value.
  changed?: (
    domain: string,
    before: string | null,
    after: string | null,
  ) => void;
}): DomainBlocks {
  const { processes, log, source } = deps;
  const stopRuns = new AbortController();
  // Each domain's last good block, by domain; a domain whose read built no block holds null.
  const blocks = new Map<string, string | null>();
  // Each held domain whose last good read built no block.
  const empty = new Set<string>();
  // Each domain with a run started since it was last forgotten, but for one whose every run failed: `ensure` leaves
  // these be.
  const started = new Set<string>();
  // Each domain whose run is in flight, true once a request asked for one more run after it.
  const running = new Map<string, boolean>();
  // Each domain with a run ended since it was last forgotten.
  const settled = new Set<string>();
  const logged = new Set<string>();
  let disposed = false;

  const logOnce = (line: string) => {
    if (!logged.has(line)) {
      logged.add(line);
      log(line);
    }
  };

  const readDomain = async (domain: string): Promise<RunOutcome> => {
    const name = source.runName(domain);
    const program = await processes.resolveProgram(source.program);
    if (program === null) {
      return { kind: 'dropped', line: programNotFoundMessage(source.program) };
    }
    let result: ProcessResult;
    try {
      result = await processes.run(
        program.command,
        [...program.args, ...source.args(domain)],
        { timeoutMs: RUN_TIMEOUT_MS, signal: stopRuns.signal },
      );
    } catch (error) {
      return { kind: 'kept', line: `${name} not run: ${errorText(error)}` };
    }
    if (!result.timedOut && source.knowsNoDomain(result)) {
      return { kind: 'dropped', line: `${name} ${exitText(result)}` };
    }
    if (result.code !== 0 || result.timedOut) {
      return { kind: 'kept', line: `${name} ${exitText(result)}` };
    }
    return { kind: 'read', block: source.block(domain, result.stdout) };
  };

  const tellChanged = (
    domain: string,
    before: string | null,
    after: string | null,
  ) => {
    try {
      deps.changed?.(domain, before, after);
    } catch (error) {
      logOnce(
        `${source.runName(domain)} changed callback failed: ${errorText(error)}`,
      );
    }
  };

  // Holds `block` for the domain; when the domain held no value before or another one, logs `changedLine` when given,
  // then tells `changed`.
  const setHeld = (
    domain: string,
    block: string | null,
    changedLine: string | null,
  ): void => {
    const isChanged = !blocks.has(domain) || blocks.get(domain) !== block;
    const before = blocks.get(domain) ?? null;
    blocks.set(domain, block);
    if (!isChanged) {
      return;
    }
    if (changedLine !== null) {
      log(changedLine);
    }
    tellChanged(domain, before, block);
  };

  const hold = (domain: string, outcome: RunOutcome) => {
    switch (outcome.kind) {
      case 'read':
        if (outcome.block === null) {
          empty.add(domain);
        } else {
          empty.delete(domain);
        }
        setHeld(
          domain,
          outcome.block,
          source.changedLine(domain, outcome.block),
        );
        return;
      case 'dropped':
        logOnce(outcome.line);
        empty.delete(domain);
        setHeld(domain, null, null);
        return;
      case 'kept':
        logOnce(outcome.line);
        if (!blocks.has(domain)) {
          started.delete(domain);
        }
        return;
    }
  };

  // Runs the source's program for the domain, or, while one runs for it, once more after that one.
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
        line: `${source.runName(domain)} not run: ${errorText(error)}`,
      }),
    );
    if (disposed) {
      return;
    }
    const runsAgain = running.get(domain) === true;
    running.delete(domain);
    if (started.has(domain)) {
      settled.add(domain);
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
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
      for (const domain of [...settled]) {
        if (!listed.has(domain)) {
          settled.delete(domain);
        }
      }
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
      for (const domain of [...started]) {
        if (!listed.has(domain)) {
          started.delete(domain);
          blocks.delete(domain);
          empty.delete(domain);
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
    isRead: (domain) => blocks.has(domain),
    isEmpty: (domain) => empty.has(domain),
    isSettled: (domain) => settled.has(domain),
    dispose() {
      disposed = true;
      stopRuns.abort();
    },
  };
}
