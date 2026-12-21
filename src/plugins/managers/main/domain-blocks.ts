import type { PluginLog } from '../../../contracts/log';
import type { ProgramName } from '../../../contracts/platform';
import type {
  ProcessResult,
  ProcessRunner,
} from '../../../contracts/processes';
import { errorText, exitText } from '../../../shared/error-text';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import { createHeldReads, type ReadOutcome } from './held-reads';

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
// start; its reads are held as `createHeldReads` holds them, a run killed at `dispose`. Exit 0 holds the source's
// block, and logs the source's changed line when the block changed; a result the source reads as an unknown domain, or
// no program, holds null; any other exit, a timeout or a failed run keeps the last good block. Each failure line is
// logged once. `changed` hears each domain whose held block was set for the first time or to another value, once the
// new block is held.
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
  // Whether the domain holds null because its last good read found no program.
  isProgramMissing(domain: string): boolean;
  // Whether a run for the domain has ended, failed or not: false before its first run ends and once it is forgotten.
  isSettled(domain: string): boolean;
  dispose(): void;
}

// What a domain holds: its block, and whether a run built it, the source read the domain as unknown, or no program was
// found.
interface HeldBlock {
  block: string | null;
  from: 'run' | 'unknown-domain' | 'no-program';
}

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

  const readDomain = async (
    domain: string,
    signal: AbortSignal,
  ): Promise<ReadOutcome<HeldBlock>> => {
    const name = source.runName(domain);
    const program = await processes.resolveProgram(source.program);
    if (program === null) {
      return {
        kind: 'held',
        value: { block: null, from: 'no-program' },
        line: programNotFoundMessage(source.program),
      };
    }
    let result: ProcessResult;
    try {
      result = await processes.run(
        program.command,
        [...program.args, ...source.args(domain)],
        { timeoutMs: RUN_TIMEOUT_MS, signal },
      );
    } catch (error) {
      return { kind: 'kept', line: `${name} not run: ${errorText(error)}` };
    }
    if (!result.timedOut && source.knowsNoDomain(result)) {
      return {
        kind: 'held',
        value: { block: null, from: 'unknown-domain' },
        line: `${name} ${exitText(result)}`,
      };
    }
    if (result.code !== 0 || result.timedOut) {
      return { kind: 'kept', line: `${name} ${exitText(result)}` };
    }
    return {
      kind: 'held',
      value: { block: source.block(domain, result.stdout), from: 'run' },
      line: null,
    };
  };

  const reads = createHeldReads<HeldBlock>({
    read: (domain, signal) =>
      readDomain(domain, signal).catch(
        (error: unknown): ReadOutcome<HeldBlock> => ({
          kind: 'kept',
          line: `${source.runName(domain)} not run: ${errorText(error)}`,
        }),
      ),
    name: (domain) => source.runName(domain),
    isSame: (before, after) =>
      before.block === after.block && before.from === after.from,
    log,
    changed(domain, before, after) {
      if (after.from === 'run') {
        log(source.changedLine(domain, after.block));
      }
      deps.changed?.(domain, before?.block ?? null, after.block);
    },
  });

  return {
    refresh: (domains) => reads.refresh(domains),
    ensure: (domains) => reads.ensure(domains),
    textOf: (domain) => reads.valueOf(domain)?.block ?? null,
    isRead: (domain) => reads.valueOf(domain) !== undefined,
    isEmpty(domain) {
      const held = reads.valueOf(domain);
      return held?.from === 'run' && held.block === null;
    },
    isProgramMissing: (domain) => reads.valueOf(domain)?.from === 'no-program',
    isSettled: (domain) => reads.isSettled(domain),
    dispose: () => reads.dispose(),
  };
}
