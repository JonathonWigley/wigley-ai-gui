import type { RetroTrigger } from '../../../contracts/contributions';
import type { FileEntry, Files } from '../../../contracts/files';
import { errorText } from '../../../shared/error-text';
import type { RoomMessage } from '../../chatroom/contract';
import type { ManagerRef, RetroItem } from './retro-queue';

// The plugin data folder that holds one request file per launch.
export const REQUESTS_FOLDER = 'requests';

// One chatroom message a session's row sent, that names it in `to`, or that a non-system participant posted to no one
// in its session thread. `at` is ISO 8601 UTC, `from` and `to` participants' names, and `fromUser` true for the
// user's own words, a verified mirror's post included.
export interface RequestMessage {
  at: string;
  from: string;
  fromUser: boolean;
  to: string[];
  kind: string;
  body: string;
}

// One session a retro run reads: `until` (ISO 8601 UTC) ends its range, null for a close or a clear, which reads to
// the transcript's end; `note` is an asked retro's, `manager` a closed worker's.
export interface RequestSession {
  hostId: string;
  until: string | null;
  trigger: RetroTrigger;
  note: string | null;
  manager: ManagerRef | null;
  messages: RequestMessage[];
}

// The JSON file a strategy's `{request}` names.
export interface RetroRequest {
  version: 1;
  sessions: RequestSession[];
}

// The request file of `item`, relative to the plugin data folder, named by its first host id.
export function requestFilePath(item: RetroItem): string {
  return requestsPath(`${item.hostIds[0]}.json`);
}

function requestsPath(fileName: string): string {
  return `${REQUESTS_FOLDER}/${fileName}`;
}

// The request files in `requests/` of the plugin data `data`. `write` writes an item's request with its chatroom
// messages, false when the write fails; `remove` deletes an item's file, nothing there no error; `sweep` deletes every
// file but `keep`'s, a file a quit or a dropped run left. Each failure is logged through `log`, never thrown.
export function createRequestFiles(
  data: Files,
  log: (line: string) => void,
): {
  write(item: RetroItem, messages: readonly RoomMessage[]): Promise<boolean>;
  remove(item: RetroItem): Promise<void>;
  sweep(keep: RetroItem | null): Promise<void>;
} {
  const deleteFile = async (path: string) => {
    try {
      await data.deleteFile(path);
    } catch (error) {
      log(`retro request ${path} not deleted: ${errorText(error)}`);
    }
  };
  return {
    async write(item, messages) {
      try {
        await data.write(
          requestFilePath(item),
          JSON.stringify(retroRequest(item, messages), null, 2),
        );
        return true;
      } catch (error) {
        log(
          `retro request not written for ${item.hostIds.join(' ')}: ${errorText(error)}`,
        );
        return false;
      }
    },
    remove: (item) => deleteFile(requestFilePath(item)),
    async sweep(keep) {
      const kept = keep === null ? null : requestFilePath(keep);
      let entries: FileEntry[];
      try {
        entries = await data.list(REQUESTS_FOLDER);
      } catch (error) {
        log(`retro requests not listed: ${errorText(error)}`);
        return;
      }
      for (const entry of entries) {
        const path = requestsPath(entry.path);
        if (entry.kind === 'file' && path !== kept) {
          await deleteFile(path);
        }
      }
    },
  };
}

// The request of `item`, one session per host id, each with `messages`. An item an earlier build queued reads as a
// close with no range, note or manager.
export function retroRequest(
  item: RetroItem,
  messages: readonly RoomMessage[],
): RetroRequest {
  const trigger = item.trigger ?? 'close';
  const readsToTheEnd = trigger === 'close' || trigger === 'clear';
  const requestMessages = messages.map(requestMessage);
  return {
    version: 1,
    sessions: item.hostIds.map((hostId) => ({
      hostId,
      until: readsToTheEnd ? null : (item.until ?? null),
      trigger,
      note: item.note ?? null,
      manager: item.manager ?? null,
      messages: requestMessages,
    })),
  };
}

function requestMessage(message: RoomMessage): RequestMessage {
  return {
    at: new Date(message.at).toISOString(),
    from: message.from.name,
    fromUser: message.userWord,
    to: message.to.map((participant) => participant.name),
    kind: message.kind,
    body: message.body,
  };
}
