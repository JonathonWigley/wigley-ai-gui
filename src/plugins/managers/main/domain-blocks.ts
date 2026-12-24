import type { PluginLog } from '../../../contracts/log';
import type {
  ProgramCandidate,
  ProgramName,
} from '../../../contracts/platform';
import type {
  ProcessResult,
  ProcessRunner,
} from '../../../contracts/processes';
import { errorText, exitText } from '../../../shared/error-text';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import { createHeldReads, type ReadOutcome } from './held-reads';

const RUN_TIMEOUT_MS = 30_000;
const DAY_MS = 86_400_000;
// How `decision show` prints the end of a record that ends by itself: a UTC date, held through that day, or a UTC time.
const RECORD_END = /\(until (\d{4}-\d{2}-\d{2})(T\d{2}:\d{2}(?::\d{2})?Z)?\)/g;

// What one kind of domain block reads and how it builds and logs the block: the program run for a domain, its args
// after the program's own, the flag that makes the run print the records it leaves out too, when it leaves any out, the
// name its log lines give a run, whether a run's result means the program does not know the domain, the block built from
// a run's stdout, and the line logged when a domain's block changed.
export interface DomainBlockSource {
  program: ProgramName;
  runName(domain: string): string;
  args(domain: string): readonly string[];
  everyRecordFlag?: string;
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
  return filledLineCount(block) - 1;
}

function filledLineCount(text: string): number {
  return text.split('\n').filter((line) => line.trim() !== '').length;
}

// When the first record `output` prints ends by itself, in epoch ms after `readAt`; infinite when none does.
function firstEndAfter(readAt: number, output: string): number {
  const ends = [...output.matchAll(RECORD_END)].map(
    ([, day, time]: (string | undefined)[]) =>
      time === undefined
        ? Date.parse(`${day}`) + DAY_MS
        : Date.parse(`${day}${time}`),
  );
  return Math.min(...ends.filter((end) => end > readAt));
}

// Holds each domain's block, read by running the source's program, so a synchronous reader can pin it at a process
// start; its reads are held as `createHeldReads` holds them, a run killed at `dispose`. A source with an
// `everyRecordFlag` runs twice per read, the second time with the flag, and holds how many records that run printed
// beyond the first. `follow` reads a domain again once a record its last read printed has ended by itself, and one held
// as unknown or for want of the program. Exit 0 of each run holds the source's block, and logs the source's changed line when the block
// changed; a result the source reads as an unknown domain, or no program, holds null; any other exit, a timeout or a
// failed run, of either run, keeps the last good block and count. Each failure line is logged once. `changed` hears
// each domain whose held block was set for the first time or to another value, once the new block is held; a change of
// the count alone tells nothing.
export interface DomainBlocks {
  refresh(domains: readonly string[]): void;
  ensure(domains: readonly string[]): void;
  follow(domains: readonly string[]): void;
  reread(domain: string | null): void;
  // The domain's last good block; null before its first read, when its read built none, or once it is forgotten.
  textOf(domain: string): string | null;
  // Whether the domain holds a value, null included: false before its first read and once it is forgotten.
  isRead(domain: string): boolean;
  // How many records in force the domain's block leaves out; 0 before its first read and once it is forgotten.
  notShownOf(domain: string): number;
  // Whether the domain holds null because its last good read found no program.
  isProgramMissing(domain: string): boolean;
  // Whether a run for the domain has ended, failed or not: false before its first run ends and once it is forgotten.
  isSettled(domain: string): boolean;
  dispose(): void;
}

// What a domain holds: its block, how many records in force it leaves out, and whether a run built it, the source read
// the domain as unknown, or no program was found.
interface HeldBlock {
  block: string | null;
  notShown: number;
  from: 'run' | 'unknown-domain' | 'no-program';
}

export function createDomainBlocks(deps: {
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  log: PluginLog;
  source: DomainBlockSource;
  now(): number;
  // `before` is null when the domain held no value.
  changed?: (
    domain: string,
    before: string | null,
    after: string | null,
  ) => void;
  endedUnread?: () => void;
}): DomainBlocks {
  const { processes, log, source } = deps;

  const runFor = async (
    program: ProgramCandidate,
    name: string,
    args: readonly string[],
    signal: AbortSignal,
  ): Promise<{ stdout: string } | ReadOutcome<HeldBlock>> => {
    let result: ProcessResult;
    try {
      result = await processes.run(
        program.command,
        [...program.args, ...args],
        { timeoutMs: RUN_TIMEOUT_MS, signal },
      );
    } catch (error) {
      return { kind: 'kept', line: `${name} not run: ${errorText(error)}` };
    }
    if (!result.timedOut && source.knowsNoDomain(result)) {
      return {
        kind: 'held',
        value: { block: null, notShown: 0, from: 'unknown-domain' },
        line: `${name} ${exitText(result)}`,
        goodUntil: 0,
      };
    }
    if (result.code !== 0 || result.timedOut) {
      return { kind: 'kept', line: `${name} ${exitText(result)}` };
    }
    return { stdout: result.stdout };
  };

  const readDomain = async (
    domain: string,
    signal: AbortSignal,
  ): Promise<ReadOutcome<HeldBlock>> => {
    const readAt = deps.now();
    const name = source.runName(domain);
    const args = source.args(domain);
    const program = await processes.resolveProgram(source.program);
    if (program === null) {
      return {
        kind: 'held',
        value: { block: null, notShown: 0, from: 'no-program' },
        line: programNotFoundMessage(source.program),
        goodUntil: 0,
      };
    }
    const shown = await runFor(program, name, args, signal);
    if ('kind' in shown) {
      return shown;
    }
    let notShown = 0;
    let printed = shown.stdout;
    if (source.everyRecordFlag !== undefined) {
      const every = await runFor(
        program,
        `${name} ${source.everyRecordFlag}`,
        [...args, source.everyRecordFlag],
        signal,
      );
      if ('kind' in every) {
        return every;
      }
      printed = every.stdout;
      notShown = Math.max(
        0,
        filledLineCount(every.stdout) - filledLineCount(shown.stdout),
      );
    }
    return {
      kind: 'held',
      value: {
        block: source.block(domain, shown.stdout),
        notShown,
        from: 'run',
      },
      line: null,
      goodUntil: firstEndAfter(readAt, printed),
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
    now: () => deps.now(),
    log,
    changed(domain, before, after) {
      if (after.from === 'run') {
        log(source.changedLine(domain, after.block));
      }
      deps.changed?.(domain, before?.block ?? null, after.block);
    },
    endedUnread() {
      deps.endedUnread?.();
    },
  });

  return {
    refresh: (domains) => reads.refresh(domains),
    ensure: (domains) => reads.ensure(domains),
    follow: (domains) => reads.follow(domains),
    reread: (domain) => reads.reread(domain),
    textOf: (domain) => reads.valueOf(domain)?.block ?? null,
    isRead: (domain) => reads.valueOf(domain) !== undefined,
    notShownOf: (domain) => reads.valueOf(domain)?.notShown ?? 0,
    isProgramMissing: (domain) => reads.valueOf(domain)?.from === 'no-program',
    isSettled: (domain) => reads.isSettled(domain),
    dispose: () => reads.dispose(),
  };
}
