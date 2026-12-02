import type { RetroTrigger } from '../../../contracts/contributions';
import type { RoomMessage } from '../../chatroom/contract';
import type { ManagerRef, RetroItem } from './retro-queue';

// The plugin data folder that holds one request file per launch.
export const REQUESTS_FOLDER = 'requests';

// One chatroom message a session's row sent or received. `at` is ISO 8601 UTC, `from` and `to` participants' names,
// and `fromUser` true for the user's own words, a verified mirror's post included.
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
  return `${REQUESTS_FOLDER}/${item.hostIds[0]}.json`;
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
