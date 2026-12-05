import { type Files, readIfPresent } from '../../../contracts/files';
import { isJsonObject, type JsonObject } from '../../../shared/json';
import { createSerialQueue } from '../../../shared/serial-queue';

// How many times a worker's form may go back to it: per look title on a
// failing verdict, and per form heading on a form send-back
// (form-send-backs.ts).
export const MAX_SEND_BACKS = 2;

// One line of the verdict store: `at` in epoch seconds, `worker_row` the
// worker's row id, `look` the question's title, `regions` the critic's
// REGIONS line as sent.
export interface LookVerdictLine {
  at: number;
  round: string;
  worker: string;
  worker_row: string;
  look: string;
  verdict: 'pass' | 'fail';
  regions: string;
  action: 'pass' | 'send_back';
}

// The append-only store of the critic's look verdicts, one JSON object per
// line. Appends and reads run in call order: one call's lines are written
// together, never interleaved with another's, and a read started after an
// append sees its lines. A failed append rejects with the files error and
// later calls still run.
export interface LookVerdicts {
  // An empty list writes nothing.
  appendVerdicts(lines: readonly LookVerdictLine[]): Promise<void>;
  // The `send_back` lines of failing verdicts for this worker row and look,
  // capped at `MAX_SEND_BACKS`. A missing store counts 0; a line that is not a
  // JSON object, or has no `action`, never counts; any other read failure
  // rejects with the error.
  sendBacksOf(workerRow: string, look: string): Promise<number>;
}

export function createLookVerdicts(deps: {
  files: Pick<Files, 'read' | 'append'>;
  path: string;
}): LookVerdicts {
  const { files, path } = deps;
  const queue = createSerialQueue();
  return {
    appendVerdicts: (lines) =>
      queue.run(async () => {
        if (lines.length === 0) {
          return;
        }
        await files.append(path, lines.map(storeLine).join(''));
      }),
    sendBacksOf: (workerRow, look) =>
      queue.run(async () => {
        const text = await readIfPresent(files, path);
        if (text === null) {
          return 0;
        }
        let count = 0;
        for (const line of text.split('\n')) {
          if (isSendBackOf(parsedObject(line), workerRow, look)) {
            count += 1;
          }
        }
        return Math.min(count, MAX_SEND_BACKS);
      }),
  };
}

// Built key by key so the stored order stays the pinned one.
function storeLine(line: LookVerdictLine): string {
  const ordered: LookVerdictLine = {
    at: line.at,
    round: line.round,
    worker: line.worker,
    worker_row: line.worker_row,
    look: line.look,
    verdict: line.verdict,
    regions: line.regions,
    action: line.action,
  };
  return `${JSON.stringify(ordered)}\n`;
}

// The store line's JSON object; null for a blank line, a line that is not
// JSON, or JSON that is not an object.
export function parsedObject(line: string): JsonObject | null {
  if (line.trim() === '') {
    return null;
  }
  try {
    const value: unknown = JSON.parse(line);
    return isJsonObject(value) ? value : null;
  } catch {
    return null;
  }
}

function isSendBackOf(
  entry: JsonObject | null,
  workerRow: string,
  look: string,
): boolean {
  if (entry === null) {
    return false;
  }
  const isThisLook = entry.worker_row === workerRow && entry.look === look;
  const isSentBackFail =
    entry.verdict === 'fail' && entry.action === 'send_back';
  return isThisLook && isSentBackFail;
}
