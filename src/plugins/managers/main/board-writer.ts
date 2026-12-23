import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import type { ProgramCandidate } from '../../../contracts/platform';
import type {
  ProcessResult,
  ProcessRunner,
} from '../../../contracts/processes';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import {
  errorText,
  exitText,
  lastNonEmptyLine,
} from '../../../shared/error-text';
import {
  isNonEmptyString,
  isStringArray,
  parsedObject,
} from '../../../shared/json';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import { createSerialQueue } from '../../../shared/serial-queue';
import { type CardId, cardIdOf, type CardMove, cardRefOf } from '../contract';

const RUN_TIMEOUT_MS = 30_000;
// intake's wait for the writer lock and for a free main, in seconds: under RUN_TIMEOUT_MS so intake gives up first.
const INTAKE_WAIT_SECONDS = '20';
const INTAKE_WAITS: Readonly<Record<string, string>> = {
  INTAKE_COMMIT_WAIT: INTAKE_WAIT_SECONDS,
  INTAKE_LOCK_WAIT: INTAKE_WAIT_SECONDS,
};
// intake's longest title, in code points.
const TITLE_MAX = 40;
// The `version` of intake's write outcome line.
const OUTCOME_VERSION = 1;
const STOPPED = 'board writer stopped';

// What intake made of one write: `written` or `unchanged` on `card`, the card the tool wrote or found holding it;
// `not-yet` or `refused` with the tool's reasons, `card` null when the id named no item; `failed` when the tool gave
// no outcome.
export type WriteOutcome =
  | { kind: 'written' | 'unchanged'; card: CardId }
  | {
      kind: 'not-yet' | 'refused';
      card: CardId | null;
      reasons: readonly string[];
    }
  | { kind: 'failed'; error: string };

// The one place the app writes the board: every write runs the `intake` tool with `--json`, one at a time in call
// order, and the writer decides nothing.
//
// `capture` resolves with the new captured card's id, and rejects with the tool's reasons or the failure.
// `write` resolves with the tool's outcome for `move`, `failed` when there is none, and never rejects.
// `dispose` stops every run in flight: later writes resolve `failed`, later captures reject.
export interface BoardWriter {
  capture(ledger: string, text: string, source: string): Promise<CardId>;
  write(move: CardMove): Promise<WriteOutcome>;
}

// How one write went: ran with a result, found no program, or did not run.
type IntakeRun =
  | { kind: 'exited'; result: ProcessResult }
  | { kind: 'notFound' }
  | { kind: 'notRun'; error: string };

export function createBoardWriter(deps: {
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  renumberSeqOf(ledger: string): number | null;
  log: PluginLog;
}): BoardWriter & Disposable {
  const { processes, log } = deps;
  const queue = createSerialQueue();
  const stopRuns = new AbortController();
  const logged = new Set<string>();
  const stopped: WriteOutcome = { kind: 'failed', error: STOPPED };
  let program: ProgramCandidate | null = null;
  let disposed = false;

  const logOnce = (line: string) => {
    if (!logged.has(line)) {
      logged.add(line);
      log(line);
    }
  };

  const runIntake = async (args: string[]): Promise<IntakeRun> => {
    try {
      program ??= await processes.resolveProgram('intake');
      if (program === null) {
        return { kind: 'notFound' };
      }
      const result = await processes.run(
        program.command,
        [...program.args, ...args],
        {
          timeoutMs: RUN_TIMEOUT_MS,
          signal: stopRuns.signal,
          setEnv: INTAKE_WAITS,
        },
      );
      return { kind: 'exited', result };
    } catch (error) {
      return { kind: 'notRun', error: errorText(error) };
    }
  };

  // The outcome of an intake run of `args`, `name` its command and card for a failure's line.
  const runForOutcome = async (
    args: string[],
    name: string,
  ): Promise<WriteOutcome> => {
    if (disposed) {
      return stopped;
    }
    const run = await runIntake(args);
    return disposed ? stopped : outcomeOf(run, name);
  };

  const writeMove = async (
    move: CardMove,
    ref: ReturnType<typeof cardRefOf>,
    seq: number | null,
  ): Promise<WriteOutcome> => {
    if (ref === null) {
      const error = `board move not run: ${move.card} is no card id`;
      logOnce(error);
      return { kind: 'failed', error };
    }
    const args = argsOf(move, ref, seq);
    const outcome = await runForOutcome(args, `intake ${args[0]} ${move.card}`);
    if (outcome.kind === 'failed' && outcome !== stopped) {
      logOnce(outcome.error);
    }
    return outcome;
  };

  const runCapture = async (
    ledger: string,
    text: string,
    source: string,
  ): Promise<CardId> => {
    const name = `intake capture ${ledger}`;
    const outcome = await runForOutcome(
      [
        'capture',
        ledger,
        `--text=${text}`,
        `--source=${source}`,
        '--actor',
        'app',
        '--json',
      ],
      name,
    );
    switch (outcome.kind) {
      case 'written':
        return outcome.card;
      case 'failed':
        throw new Error(outcome.error);
      case 'unchanged':
        throw new Error(`${name} wrote no new card`);
      case 'not-yet':
      case 'refused':
        throw new Error(
          `${name} ${outcome.kind}: ${outcome.reasons.join('; ')}`,
        );
    }
  };

  return {
    capture(ledger, text, source) {
      if (disposed) {
        return Promise.reject(new Error(STOPPED));
      }
      return queue.run(() => runCapture(ledger, text, source));
    },
    write(move) {
      if (disposed) {
        return Promise.resolve(stopped);
      }
      const ref = cardRefOf(move.card);
      const seq = ref === null ? null : deps.renumberSeqOf(ref.ledger);
      return queue.run(() => writeMove(move, ref, seq));
    },
    dispose() {
      disposed = true;
      stopRuns.abort();
    },
  };
}

// The intake arguments that write `move` on the card `ref` names, `seq` the renumber its id was read at.
function argsOf(
  move: CardMove,
  ref: { ledger: string; id: string },
  seq: number | null,
): string[] {
  const { ledger, id } = ref;
  const sinceRenumber = seq === null ? [] : ['--since-renumber', String(seq)];
  switch (move.kind) {
    case 'start':
      return [
        'update',
        ledger,
        id,
        '--state',
        'in progress',
        '--actor',
        'app',
        ...sinceRenumber,
        '--json',
      ];
    case 'waits':
      return [
        'update',
        ledger,
        id,
        '--waits',
        move.waits.kind,
        ...(move.waits.text === null ? [] : [move.waits.text]),
        '--actor',
        'app',
        ...sinceRenumber,
        '--json',
      ];
    case 'clearWaits':
      return [
        'update',
        ledger,
        id,
        '--clear-waits',
        move.clears,
        '--actor',
        'app',
        ...sinceRenumber,
        '--json',
      ];
    case 'close':
      return [
        'close',
        ledger,
        id,
        `--evidence=${move.evidence}`,
        '--actor',
        'app',
        ...sinceRenumber,
        '--json',
      ];
    case 'link':
      return [
        'link',
        ledger,
        id,
        '--row',
        move.row,
        ...sinceRenumber,
        '--json',
      ];
    case 'unlink':
      return [
        'unlink',
        ledger,
        id,
        '--row',
        move.row,
        ...(move.stopped === null ? [] : [`--stopped=${move.stopped}`]),
        ...sinceRenumber,
        '--json',
      ];
    case 'plan':
      return [
        'update',
        ledger,
        id,
        `--plan=${move.folder ?? 'none'}`,
        '--actor',
        'app',
        ...sinceRenumber,
        '--json',
      ];
    case 'verdict':
      return [
        'verdict',
        ledger,
        id,
        '--verdict',
        move.verdict.kind,
        `--measured=${move.verdict.measured}`,
        `--source=${move.verdict.source}`,
        '--actor',
        'app',
        ...sinceRenumber,
        '--json',
      ];
    case 'install':
      return [
        'add',
        ledger,
        `--request=${move.text}`,
        `--title=${installTitle(move.text)}`,
        '--route',
        'follow-up',
        `--source=${move.card}`,
        '--waits',
        'install',
        move.text,
        '--actor',
        'app',
        '--json',
      ];
  }
}

// The text on one line, its first letter capitalized, cut to intake's title limit. The text is the result's install
// item, which already starts with the verb: `install Auri 1.79.0` is titled `Install Auri 1.79.0`.
function installTitle(text: string): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  const title = oneLine.charAt(0).toUpperCase() + oneLine.slice(1);
  return cutToCodePoints(title, TITLE_MAX);
}

// The outcome on `run`'s last stdout line, whatever its exit code; `failed` naming why for a run with none.
function outcomeOf(run: IntakeRun, name: string): WriteOutcome {
  switch (run.kind) {
    case 'notFound':
      return { kind: 'failed', error: programNotFoundMessage('intake') };
    case 'notRun':
      return { kind: 'failed', error: `${name} not run: ${run.error}` };
    case 'exited': {
      if (run.result.timedOut) {
        return { kind: 'failed', error: `${name} timed out` };
      }
      const line = lastNonEmptyLine(run.result.stdout);
      const outcome = line === null ? null : readOutcome(line);
      return (
        outcome ?? {
          kind: 'failed',
          error: `${name} ${exitText(run.result)} with no outcome: ${line ?? 'nothing printed'}`,
        }
      );
    }
  }
}

// The outcome `line` holds; null for a line that is not intake's outcome shape or names no card id.
function readOutcome(line: string): WriteOutcome | null {
  const fields = parsedObject(line);
  if (fields === null || fields.version !== OUTCOME_VERSION) {
    return null;
  }
  const { outcome, ledger, id, reasons } = fields;
  if (
    !isNonEmptyString(ledger) ||
    (id !== null && typeof id !== 'string') ||
    !isStringArray(reasons)
  ) {
    return null;
  }
  const card = id === null ? null : cardIdOf(ledger, id);
  if (card !== null && cardRefOf(card) === null) {
    return null;
  }
  if (outcome === 'written' || outcome === 'unchanged') {
    return card === null ? null : { kind: outcome, card };
  }
  if (outcome === 'not-yet' || outcome === 'refused') {
    return { kind: outcome, card, reasons };
  }
  return null;
}
