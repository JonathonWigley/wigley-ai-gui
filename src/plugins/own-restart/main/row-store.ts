import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import { isJsonObject } from '../../../shared/json';
import { createSerialQueue } from '../../../shared/serial-queue';

export interface RowStore<T extends { hostSessionId: string }> {
  of(rowId: string, hostSessionId: string): T | null;
  save(rowId: string, item: T): Promise<void>;
  drop(rowId: string): Promise<void>;
}

export interface RowStoreKind<T> {
  file: string;
  isItem(value: unknown): value is T;
  itemName: string;
  itemsName: string;
}

export async function loadRowStore<T extends { hostSessionId: string }>(
  data: Files,
  log: PluginLog,
  kind: RowStoreKind<T>,
): Promise<RowStore<T>> {
  const { file } = kind;
  const saved = await readSavedItems(data, log, kind);
  const items = saved ?? new Map<string, T>();
  const writes = createSerialQueue();

  const write = async (): Promise<void> => {
    if (saved === null) {
      return;
    }
    const text = JSON.stringify(Object.fromEntries(items), null, 2);
    try {
      await writes.run(() => data.write(file, text));
    } catch (error) {
      log(`${file} not written: ${errorText(error)}`);
    }
  };

  return {
    of(rowId, hostSessionId) {
      const item = items.get(rowId);
      return item?.hostSessionId === hostSessionId ? item : null;
    },
    save(rowId, item) {
      items.set(rowId, item);
      return write();
    },
    drop(rowId) {
      return items.delete(rowId) ? write() : Promise.resolve();
    },
  };
}

async function readSavedItems<T>(
  data: Files,
  log: PluginLog,
  kind: RowStoreKind<T>,
): Promise<Map<string, T> | null> {
  try {
    const text = await readIfPresent(data, kind.file);
    return text === null ? new Map() : parsedItems(text, log, kind);
  } catch (error) {
    log(
      `${kind.file} unreadable, so it is left as it is and ${kind.itemsName} last until the app quits: ${errorText(error)}`,
    );
    return null;
  }
}

function parsedItems<T>(
  text: string,
  log: PluginLog,
  { file, isItem, itemName, itemsName }: RowStoreKind<T>,
): Map<string, T> {
  const parsed: unknown = JSON.parse(text);
  if (!isJsonObject(parsed)) {
    throw new Error(`not an object of ${itemsName}`);
  }
  const items = new Map<string, T>();
  for (const [rowId, item] of Object.entries(parsed)) {
    if (isItem(item)) {
      items.set(rowId, item);
    } else {
      log(`${file}: the ${itemName} of ${rowId} left out: wrong shape`);
    }
  }
  return items;
}
