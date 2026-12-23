import type { Files } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import { errorText } from '../../../shared/error-text';
import { createSerialQueue } from '../../../shared/serial-queue';

export const MANAGER_ROWS_FILE = 'manager-rows.json';

export function createManagerRowsFile(deps: {
  files: Pick<Files, 'write'>;
  paths: Paths;
  dir: string;
  log: PluginLog;
}): {
  write(rowIds: readonly string[]): void;
  settled(): Promise<void>;
} {
  const queue = createSerialQueue();
  const file = deps.paths.join(deps.dir, MANAGER_ROWS_FILE);
  let asked: string | null = null;
  return {
    write(rowIds) {
      const text = `${JSON.stringify({ rows: rowIds.toSorted() }, null, 2)}\n`;
      if (text === asked) {
        return;
      }
      asked = text;
      queue
        .run(() => deps.files.write(file, text))
        .catch((error: unknown) => {
          if (asked === text) {
            asked = null;
          }
          deps.log(`manager-rows.json not written: ${errorText(error)}`);
        });
    },
    settled: () => queue.settled(),
  };
}
