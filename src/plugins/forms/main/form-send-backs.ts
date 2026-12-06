import { type Files, readIfPresent } from '../../../contracts/files';
import { type JsonObject, parsedObject } from '../../../shared/json';
import { createSerialQueue } from '../../../shared/serial-queue';
import { MAX_SEND_BACKS } from './look-verdicts';

// One line of the form send-back store: `at` in epoch seconds, `worker_row`
// the worker's row id, `heading` the form's heading.
export interface FormSendBackLine {
  at: number;
  round: string;
  worker: string;
  worker_row: string;
  heading: string;
  action: 'send_back';
}

// The append-only store of the reviewer's form send-backs, one JSON object
// per line. Appends and reads run in call order, and a read started after an
// append sees its line. A failed append rejects with the files error and
// later calls still run.
export interface FormSendBacks {
  appendSendBack(line: FormSendBackLine): Promise<void>;
  // The `send_back` lines for this worker row and form heading, capped at
  // `MAX_SEND_BACKS`. A missing store counts 0; a line that is not a JSON
  // object never counts; any other read failure rejects with the error.
  sendBacksOf(workerRow: string, heading: string): Promise<number>;
}

export function createFormSendBacks(deps: {
  files: Pick<Files, 'read' | 'append'>;
  path: string;
}): FormSendBacks {
  const { files, path } = deps;
  const queue = createSerialQueue();
  return {
    appendSendBack: (line) =>
      queue.run(() => files.append(path, storeLine(line))),
    sendBacksOf: (workerRow, heading) =>
      queue.run(async () => {
        const text = await readIfPresent(files, path);
        if (text === null) {
          return 0;
        }
        let count = 0;
        for (const line of text.split('\n')) {
          if (isSendBackOf(parsedObject(line), workerRow, heading)) {
            count += 1;
          }
        }
        return Math.min(count, MAX_SEND_BACKS);
      }),
  };
}

// Built key by key so the stored order stays the pinned one.
function storeLine(line: FormSendBackLine): string {
  const ordered: FormSendBackLine = {
    at: line.at,
    round: line.round,
    worker: line.worker,
    worker_row: line.worker_row,
    heading: line.heading,
    action: line.action,
  };
  return `${JSON.stringify(ordered)}\n`;
}

function isSendBackOf(
  entry: JsonObject | null,
  workerRow: string,
  heading: string,
): boolean {
  if (entry === null) {
    return false;
  }
  const isThisForm =
    entry.worker_row === workerRow && entry.heading === heading;
  return isThisForm && entry.action === 'send_back';
}
