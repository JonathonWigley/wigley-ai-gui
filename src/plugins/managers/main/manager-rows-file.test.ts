import { describe, expect, it } from 'vitest';
import type { Files } from '../../../contracts/files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import { createManagerRowsFile } from './manager-rows-file';

function rowsFileOf(failures = 0) {
  const writes: [string, string][] = [];
  const logs: string[] = [];
  let left = failures;
  const write: Files['write'] = (path, text) => {
    if (left > 0) {
      left -= 1;
      return Promise.reject(new Error('disk full'));
    }
    writes.push([path, String(text)]);
    return Promise.resolve();
  };
  const file = createManagerRowsFile({
    files: { write },
    paths: posixPaths,
    dir: '/home/.agents/app',
    log: (line) => logs.push(line),
  });
  return { file, writes, logs };
}

function textOf(rows: readonly string[]): string {
  return `${JSON.stringify({ rows }, null, 2)}\n`;
}

describe('createManagerRowsFile', () => {
  it('write_SortsTheIdsAndSkipsARepeat', async () => {
    const { file, writes } = rowsFileOf();

    file.write(['row-9', 'row-2']);
    file.write(['row-2', 'row-9']);
    file.write([]);
    await file.settled();

    expect(writes).toEqual([
      ['/home/.agents/app/manager-rows.json', textOf(['row-2', 'row-9'])],
      ['/home/.agents/app/manager-rows.json', textOf([])],
    ]);
  });

  it('write_AfterAFailure_LogsAndWritesTheSameIdsAgain', async () => {
    const { file, writes, logs } = rowsFileOf(1);

    file.write(['row-2']);
    await file.settled();
    file.write(['row-2']);
    await file.settled();

    expect({ writes, logs }).toEqual({
      writes: [['/home/.agents/app/manager-rows.json', textOf(['row-2'])]],
      logs: ['manager-rows.json not written: disk full'],
    });
  });
});
