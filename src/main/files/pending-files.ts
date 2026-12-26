import type { Files } from '../../contracts/files';

// How long `settled` waits on reads alone.
export const READ_HOLD_MS = 1000;

const BUSY_POLL_MS = 5;

// How many turns of the event loop in a row must find nothing pending: a save
// that reads first, or waits in a queue, starts its write a few promise steps
// after the call before it ends.
const QUIET_TURNS = 3;

export interface PendingFiles {
  // The files service handed in, each call counted until it settles. A watch
  // is not counted.
  files: Files;
  // Resolves once no call is pending, calls started meanwhile included, so a
  // save nobody awaits reaches the disk. A change to the disk is waited for with
  // no cap; reads hold it for `READ_HOLD_MS` at most, since a read matters here
  // only as the first step of a save.
  settled(): Promise<void>;
  // The changes to the disk still pending, each as `<call> <path>`.
  changes(): readonly string[];
}

export function trackPendingFiles(files: Files): PendingFiles {
  const changes = new Set<{ label: string }>();
  let readCount = 0;

  const read =
    <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      readCount += 1;
      try {
        return await call(...args);
      } finally {
        readCount -= 1;
      }
    };
  const change =
    <A extends [path: string, ...rest: unknown[]]>(
      name: string,
      call: (...args: A) => Promise<void>,
    ) =>
    async (...args: A): Promise<void> => {
      const pending = { label: `${name} ${args[0]}` };
      changes.add(pending);
      try {
        await call(...args);
      } finally {
        changes.delete(pending);
      }
    };

  return {
    files: {
      read: read(files.read),
      modified: read(files.modified),
      readStart: read(files.readStart),
      readEnd: read(files.readEnd),
      readBytes: read(files.readBytes),
      list: read(files.list),
      stat: read(files.stat),
      realPath: read(files.realPath),
      write: change('write', files.write),
      writePrivate: change('write', files.writePrivate),
      writeBytes: change('write', files.writeBytes),
      append: change('append', files.append),
      makeFolder: change('make folder', files.makeFolder),
      rename: change('rename', files.rename),
      copy: change('copy', files.copy),
      trash: change('trash', files.trash),
      deleteFile: change('delete', files.deleteFile),
      removeFolder: change('delete folder', files.removeFolder),
      watch: files.watch,
    },
    async settled() {
      const readsEnd = Date.now() + READ_HOLD_MS;
      let quietTurns = 0;
      while (quietTurns < QUIET_TURNS) {
        if (changes.size > 0 || (readCount > 0 && Date.now() < readsEnd)) {
          quietTurns = 0;
          await new Promise((resolve) => setTimeout(resolve, BUSY_POLL_MS));
        } else {
          quietTurns += 1;
          await new Promise((resolve) => setImmediate(resolve));
        }
      }
    },
    changes: () => [...changes].map(({ label }) => label),
  };
}
