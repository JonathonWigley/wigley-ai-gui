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
  isJsonObject,
  isNonEmptyString,
  isStringArray,
  type JsonObject,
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
// intake's exit for a call it could not read, which writes nothing.
const INPUT_ERROR_EXIT = 2;
// intake's longest title, in code points.
const TITLE_MAX = 40;
// The `version` of intake's write outcome line, a batch's included.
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

// The one place the app writes the board: every write runs the `intake` tool with `--json`, one run at a time in call
// order, and the writer decides nothing.
//
// Moves on one ledger that wait for the same run are written by one `intake batch`, so the ledger's file changes once.
// A batch writes all its moves or none: when it wrote none because a move was refused, each move runs alone, in order,
// so one refusal stops no other move. A verdict and a capture, which a batch does not take, run alone.
//
// `capture` resolves with the new captured card's id, and rejects with the tool's reasons or the failure.
// `write` resolves with the tool's outcome for `move`, `failed` when there is none, and never rejects.
// `settled` resolves once every write asked for has run, those asked for while it waits included.
// `dispose` stops every run in flight: later writes resolve `failed`, later captures reject.
export interface BoardWriter {
  capture(ledger: string, text: string, source: string): Promise<CardId>;
  write(move: CardMove): Promise<WriteOutcome>;
  settled(): Promise<void>;
}

// How one write went: ran with a result, found no program, or did not run.
type IntakeRun =
  | { kind: 'exited'; result: ProcessResult }
  | { kind: 'notFound' }
  | { kind: 'notRun'; error: string };

// One intake call that writes a move: its command, the item it names, null for a new one, its own flags, whether it
// takes `--actor`, and the renumber its id was read at.
interface MoveCall {
  command: string;
  id: string | null;
  flags: readonly MoveFlag[];
  takesActor: boolean;
  sinceRenumber: number | null;
}

// A flag by its name without the dashes; `list` marks one that takes several values, and `joined` one whose value the
// command line gives as `--name=value`, since it may start with a dash.
interface MoveFlag {
  name: string;
  values: readonly string[];
  form: 'plain' | 'joined' | 'list';
}

// A move waiting to run, `call` how intake writes it.
interface QueuedMove {
  move: CardMove;
  call: MoveCall;
  resolve(outcome: WriteOutcome): void;
}

// Moves of one ledger that run together, in order.
interface MoveGroup {
  ledger: string;
  moves: QueuedMove[];
}

// What a batch run gave: an outcome per move, nothing written because a move was refused, or no answer, so its moves
// may have been written.
type BatchRead =
  | { kind: 'applied'; outcomes: readonly WriteOutcome[] }
  | { kind: 'refused' }
  | { kind: 'failed'; error: string };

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
  // The last queued group, while its run has not started: a move on its ledger joins it.
  let openGroup: MoveGroup | null = null;
  let disposed = false;

  const logOnce = (line: string) => {
    if (!logged.has(line)) {
      logged.add(line);
      log(line);
    }
  };

  const runIntake = async (
    args: string[],
    input?: string,
  ): Promise<IntakeRun> => {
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
          input,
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
    { move, call }: QueuedMove,
    ledger: string,
  ): Promise<WriteOutcome> => {
    const outcome = await runForOutcome(
      argsOf(call, ledger),
      `intake ${call.command} ${move.card}`,
    );
    if (outcome.kind === 'failed' && outcome !== stopped) {
      logOnce(outcome.error);
    }
    return outcome;
  };

  const writeBatch = async ({
    ledger,
    moves,
  }: MoveGroup): Promise<BatchRead> => {
    if (disposed) {
      return { kind: 'failed', error: STOPPED };
    }
    const run = await runIntake(
      ['batch', ledger, '--actor', 'app', '--json'],
      JSON.stringify(moves.map(({ call }) => opOf(call))),
    );
    return disposed
      ? { kind: 'failed', error: STOPPED }
      : batchOf(run, `intake batch ${ledger}`, moves.length);
  };

  const writeGroup = async (group: MoveGroup): Promise<void> => {
    const { ledger, moves } = group;
    if (moves.length > 1) {
      const batch = await writeBatch(group);
      if (batch.kind === 'applied') {
        moves.forEach(({ resolve }, at) => resolve(batch.outcomes[at]));
        return;
      }
      if (batch.kind === 'failed') {
        if (!disposed) {
          logOnce(batch.error);
        }
        for (const { resolve } of moves) {
          resolve({ kind: 'failed', error: batch.error });
        }
        return;
      }
    }
    for (const queued of moves) {
      queued.resolve(await writeMove(queued, ledger));
    }
  };

  // Queues the move, in the last queued group when it may join it.
  const queueMove = (ledger: string, queued: QueuedMove): void => {
    const isBatched = queued.move.kind !== 'verdict';
    if (isBatched && openGroup?.ledger === ledger) {
      openGroup.moves.push(queued);
      return;
    }
    const group: MoveGroup = { ledger, moves: [queued] };
    openGroup = isBatched ? group : null;
    void queue.run(() => {
      if (openGroup === group) {
        openGroup = null;
      }
      return writeGroup(group);
    });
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
      openGroup = null;
      return queue.run(() => runCapture(ledger, text, source));
    },
    write(move) {
      if (disposed) {
        return Promise.resolve(stopped);
      }
      const ref = cardRefOf(move.card);
      if (ref === null) {
        const error = `board move not run: ${move.card} is no card id`;
        logOnce(error);
        return Promise.resolve({ kind: 'failed', error });
      }
      const call = callOf(move, ref.id, deps.renumberSeqOf(ref.ledger));
      return new Promise((resolve) => {
        queueMove(ref.ledger, { move, call, resolve });
      });
    },
    settled: () => queue.settled(),
    dispose() {
      disposed = true;
      stopRuns.abort();
    },
  };
}

// How intake writes `move` on the item `id`, `seq` the renumber its id was read at.
function callOf(
  move: CardMove,
  id: string,
  sinceRenumber: number | null,
): MoveCall {
  const update = (flag: MoveFlag): MoveCall => ({
    command: 'update',
    id,
    flags: [flag],
    takesActor: true,
    sinceRenumber,
  });
  switch (move.kind) {
    case 'start':
      return update(plain('state', 'in progress'));
    case 'waits':
      return update(waitsFlag(move.waits.kind, move.waits.text));
    case 'clearWaits':
      return update(plain('clear-waits', move.clears));
    case 'plan':
      return update(joined('plan', move.folder ?? 'none'));
    case 'close':
      return {
        command: 'close',
        id,
        flags: [joined('evidence', move.evidence)],
        takesActor: true,
        sinceRenumber,
      };
    case 'link':
      return {
        command: 'link',
        id,
        flags: [plain('row', move.row)],
        takesActor: false,
        sinceRenumber,
      };
    case 'unlink':
      return {
        command: 'unlink',
        id,
        flags: [
          plain('row', move.row),
          ...(move.stopped === null ? [] : [joined('stopped', move.stopped)]),
        ],
        takesActor: false,
        sinceRenumber,
      };
    case 'verdict':
      return {
        command: 'verdict',
        id,
        flags: [
          plain('verdict', move.verdict.kind),
          joined('measured', move.verdict.measured),
          joined('source', move.verdict.source),
        ],
        takesActor: true,
        sinceRenumber,
      };
    case 'install':
      return {
        command: 'add',
        id: null,
        flags: [
          joined('request', move.text),
          joined('title', installTitle(move.text)),
          plain('route', 'follow-up'),
          joined('source', move.card),
          waitsFlag('install', move.text),
        ],
        takesActor: true,
        sinceRenumber: null,
      };
  }
}

function plain(name: string, value: string): MoveFlag {
  return { name, values: [value], form: 'plain' };
}

function joined(name: string, value: string): MoveFlag {
  return { name, values: [value], form: 'joined' };
}

function waitsFlag(kind: string, text: string | null): MoveFlag {
  return {
    name: 'waits',
    values: text === null ? [kind] : [kind, text],
    form: 'list',
  };
}

// The command line of the call on its own.
function argsOf(call: MoveCall, ledger: string): string[] {
  return [
    call.command,
    ledger,
    ...(call.id === null ? [] : [call.id]),
    ...call.flags.flatMap(({ name, values, form }) =>
      form === 'joined' ? [`--${name}=${values[0]}`] : [`--${name}`, ...values],
    ),
    ...(call.takesActor ? ['--actor', 'app'] : []),
    ...(call.sinceRenumber === null
      ? []
      : ['--since-renumber', String(call.sinceRenumber)]),
    '--json',
  ];
}

// The call as one op of a batch, whose own `--actor` reaches each op that takes one.
function opOf(call: MoveCall): Record<string, string | readonly string[]> {
  return {
    op: call.command,
    ...(call.id === null ? {} : { id: call.id }),
    ...Object.fromEntries(
      call.flags.map(({ name, values, form }) => [
        name,
        form === 'list' ? values : values[0],
      ]),
    ),
    ...(call.sinceRenumber === null
      ? {}
      : { 'since-renumber': String(call.sinceRenumber) }),
  };
}

// What a batch of `count` moves gave, from its outcomes object on the last stdout line. An input error prints none and
// writes nothing.
function batchOf(run: IntakeRun, name: string, count: number): BatchRead {
  if (run.kind !== 'exited' || run.result.timedOut) {
    return { kind: 'failed', error: failureOf(run, name) };
  }
  const line = lastNonEmptyLine(run.result.stdout);
  if (line === null && run.result.code === INPUT_ERROR_EXIT) {
    return { kind: 'refused' };
  }
  const read = line === null ? null : readBatchOutcomes(line);
  if (read?.some(({ outcome }) => isRefusal(outcome)) === true) {
    return { kind: 'refused' };
  }
  const outcomes = (read ?? [])
    .map(readOutcome)
    .filter((outcome) => outcome !== null);
  return outcomes.length === count
    ? { kind: 'applied', outcomes }
    : { kind: 'failed', error: failureOf(run, name) };
}

// Whether the outcome word says a batch wrote nothing: `not-written` marks the ops beside a refused one.
function isRefusal(outcome: unknown): boolean {
  return (
    outcome === 'refused' || outcome === 'not-yet' || outcome === 'not-written'
  );
}

// The outcome objects on `line`; null for a line that is no batch's.
function readBatchOutcomes(line: string): JsonObject[] | null {
  const fields = parsedObject(line);
  return fields !== null &&
    fields.version === OUTCOME_VERSION &&
    Array.isArray(fields.outcomes) &&
    fields.outcomes.every(isJsonObject)
    ? fields.outcomes
    : null;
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
  const line =
    run.kind === 'exited' && !run.result.timedOut
      ? lastNonEmptyLine(run.result.stdout)
      : null;
  const outcome = line === null ? null : readOutcome(parsedObject(line));
  return outcome ?? { kind: 'failed', error: failureOf(run, name) };
}

// Why a run gave no outcome.
function failureOf(run: IntakeRun, name: string): string {
  switch (run.kind) {
    case 'notFound':
      return programNotFoundMessage('intake');
    case 'notRun':
      return `${name} not run: ${run.error}`;
    case 'exited':
      return run.result.timedOut
        ? `${name} timed out`
        : `${name} ${exitText(run.result)} with no outcome: ${lastNonEmptyLine(run.result.stdout) ?? 'nothing printed'}`;
  }
}

// The outcome the parsed line or batch entry holds; null for one that is not intake's outcome shape or names no card
// id.
function readOutcome(fields: JsonObject | null): WriteOutcome | null {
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
