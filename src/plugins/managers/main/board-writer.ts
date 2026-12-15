import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import type { ProgramCandidate } from '../../../contracts/platform';
import type {
  ProcessResult,
  ProcessRunner,
} from '../../../contracts/processes';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { errorText, exitText } from '../../../shared/error-text';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import { createSerialQueue } from '../../../shared/serial-queue';
import {
  type CardId,
  cardIdOf,
  type CardMove,
  cardRefOf,
  type Initiative,
} from '../contract';

const RUN_TIMEOUT_MS = 30_000;
// intake's longest title, in code points.
const TITLE_MAX = 40;
const NEW_ITEM_LINE = /^(I\d+)(\s|$)/;
// The states intake links a card in, its settable states.
const SETTABLE_STATES: readonly Initiative['state'][] = [
  'new',
  'routed',
  'in progress',
  'parked',
];

// The one place the app writes the board: every write runs the `intake` tool, one at a time in call order.
//
// `capture` opens a hidden captured card in `ledger` and resolves with its card id; it rejects with the reason when the
// tool does not run, fails or prints no new id. `apply` runs its moves in order, skips each move that would change
// nothing on the card as last read (with the writer's own earlier writes laid over it until a read of the card
// changes), or that intake would refuse for the card's state, and never rejects: a failed move is logged once and the
// next one runs. `renamed` passes one renumber on.
// `dispose` stops every run in flight; later calls run nothing, `capture` rejecting.
export interface BoardWriter {
  capture(ledger: string, text: string, source: string): Promise<CardId>;
  apply(moves: readonly CardMove[]): Promise<void>;
  renamed(renamed: ReadonlyMap<CardId, CardId>): void;
}

// How one write went: ran with a result, found no program, or did not run.
type IntakeRun =
  | { kind: 'exited'; result: ProcessResult }
  | { kind: 'notFound' }
  | { kind: 'notRun'; error: string };

// What the writer changed on a card, with the card as read when the write ran, as JSON.
interface OverlayEntry {
  read: string;
  changes: Partial<Pick<Initiative, 'state' | 'open' | 'waits' | 'rows'>>;
}

export function createBoardWriter(deps: {
  processes: Pick<ProcessRunner, 'run' | 'resolveProgram'>;
  initiativeOf(card: CardId): Initiative | null;
  renamed(renamed: ReadonlyMap<CardId, CardId>): void;
  log: PluginLog;
}): BoardWriter & Disposable {
  const { processes, log } = deps;
  const queue = createSerialQueue();
  const stopRuns = new AbortController();
  const overlay = new Map<CardId, OverlayEntry>();
  const logged = new Set<string>();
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
        { timeoutMs: RUN_TIMEOUT_MS, signal: stopRuns.signal },
      );
      return { kind: 'exited', result };
    } catch (error) {
      return { kind: 'notRun', error: errorText(error) };
    }
  };

  // `read` with the writer's own writes laid over it; an entry made over any other read of the card is dropped.
  const withOverlay = (read: Initiative): Initiative => {
    const entry = overlay.get(read.id);
    if (entry === undefined) {
      return read;
    }
    if (entry.read !== JSON.stringify(read)) {
      overlay.delete(read.id);
      return read;
    }
    return { ...read, ...entry.changes };
  };

  // Lays what `move` changed on `card`, the overlaid view of `read`, over `read` until a read of the card changes.
  const remember = (read: Initiative, card: Initiative, move: CardMove) => {
    const changes = changesOf(card, move);
    if (changes === null) {
      return;
    }
    const held = overlay.get(read.id);
    overlay.set(read.id, {
      read: JSON.stringify(read),
      changes: { ...held?.changes, ...changes },
    });
  };

  const applyMove = async (move: CardMove) => {
    const ref = cardRefOf(move.card);
    if (ref === null) {
      logOnce(`board move skipped: ${move.card} is no card id`);
      return;
    }
    const read = deps.initiativeOf(move.card);
    const card = read === null ? null : withOverlay(read);
    if (isNoOp(move, card)) {
      return;
    }
    const args = argsOf(move, ref);
    const run = await runIntake(args);
    if (disposed) {
      return;
    }
    const failure = failureOf(run, `intake ${args[0]} ${move.card}`);
    if (failure !== null) {
      logOnce(failure);
    } else if (read !== null && card !== null) {
      remember(read, card, move);
    }
  };

  const runCapture = async (
    ledger: string,
    text: string,
    source: string,
  ): Promise<CardId> => {
    if (disposed) {
      throw new Error('board writer stopped');
    }
    const run = await runIntake([
      'capture',
      ledger,
      '--text',
      text,
      '--source',
      source,
      '--actor',
      'app',
    ]);
    const failure = failureOf(run, `intake capture ${ledger}`);
    if (failure !== null) {
      throw new Error(failure);
    }
    const stdout = run.kind === 'exited' ? run.result.stdout.trim() : '';
    const id = NEW_ITEM_LINE.exec(stdout)?.[1];
    if (id === undefined) {
      throw new Error(`intake capture ${ledger} printed no new id: ${stdout}`);
    }
    return cardIdOf(ledger, id);
  };

  return {
    capture(ledger, text, source) {
      if (disposed) {
        return Promise.reject(new Error('board writer stopped'));
      }
      return queue.run(() => runCapture(ledger, text, source));
    },
    async apply(moves) {
      if (disposed) {
        return;
      }
      await queue.run(async () => {
        for (const move of moves) {
          if (disposed) {
            return;
          }
          await applyMove(move);
        }
      });
    },
    renamed(renamed) {
      if (disposed) {
        return;
      }
      for (const old of renamed.keys()) {
        overlay.delete(old);
      }
      deps.renamed(renamed);
    },
    dispose() {
      disposed = true;
      stopRuns.abort();
    },
  };
}

// Whether `move` would change nothing on `card`, or intake would refuse it for the card's state; a card no read knows
// is written as asked.
function isNoOp(move: CardMove, card: Initiative | null): boolean {
  if (card === null || move.kind === 'install') {
    return false;
  }
  switch (move.kind) {
    case 'start':
      return (
        card.state === 'in progress' || !SETTABLE_STATES.includes(card.state)
      );
    case 'waits': {
      const takesWaits = card.open || card.state === 'captured';
      const isSame =
        card.waits?.kind === move.waits?.kind &&
        (card.waits?.text ?? null) === (move.waits?.text ?? null);
      const clearsOther =
        move.waits === null &&
        move.clears !== undefined &&
        card.waits?.kind !== move.clears;
      return !takesWaits || isSame || clearsOther;
    }
    case 'close':
      return !card.open;
    case 'link':
      return (
        card.rows.includes(move.row) || !SETTABLE_STATES.includes(card.state)
      );
    case 'unlink':
      return !card.rows.includes(move.row) || card.state === 'moved';
  }
}

// What a write of `move` that exited 0 changed on `card`; null for a move that leaves the card as it was.
function changesOf(
  card: Initiative,
  move: CardMove,
): OverlayEntry['changes'] | null {
  switch (move.kind) {
    case 'start':
      return { state: 'in progress', open: true };
    case 'waits':
      return { waits: move.waits };
    case 'close':
      return { state: 'done', open: false };
    case 'link':
      return { rows: [...card.rows, move.row] };
    case 'unlink':
      return { rows: card.rows.filter((row) => row !== move.row) };
    case 'install':
      return null;
  }
}

// The intake arguments that write `move` on the card `ref` names.
function argsOf(move: CardMove, ref: { ledger: string; id: string }): string[] {
  const { ledger, id } = ref;
  switch (move.kind) {
    case 'start':
      return ['update', ledger, id, '--state', 'in progress', '--actor', 'app'];
    case 'waits':
      return move.waits === null
        ? ['update', ledger, id, '--waits', 'none', '--actor', 'app']
        : [
            'update',
            ledger,
            id,
            '--waits',
            move.waits.kind,
            ...(move.waits.text === null ? [] : [move.waits.text]),
            '--actor',
            'app',
          ];
    case 'close':
      return [
        'close',
        ledger,
        id,
        '--evidence',
        move.evidence,
        '--actor',
        'app',
      ];
    case 'link':
      return ['link', ledger, id, '--row', move.row];
    case 'unlink':
      return ['unlink', ledger, id, '--row', move.row];
    case 'install':
      return [
        'add',
        ledger,
        '--request',
        move.text,
        '--title',
        installTitle(move.text),
        '--route',
        'follow-up',
        '--source',
        move.card,
        '--waits',
        'install',
        move.text,
        '--actor',
        'app',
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

// The line naming why the run failed, `name` its command and card; null for a run that exited 0.
function failureOf(run: IntakeRun, name: string): string | null {
  switch (run.kind) {
    case 'notFound':
      return programNotFoundMessage('intake');
    case 'notRun':
      return `${name} not run: ${run.error}`;
    case 'exited':
      return run.result.code === 0 ? null : `${name} ${exitText(run.result)}`;
  }
}
