import { compareText } from '../../../shared/key-hints';
import { type RoomMessage, sessionThread } from '../contract';
import type { RoomService } from './room-service';

// Every room's messages at or before `untilMs` that the row sent, that name it
// in `to`, or that a participant other than the system posted to no one in the
// row's session thread, ordered by `at`, then room name, then id. Rejects when
// a room read rejects.
export async function rowMessages(
  source: Pick<RoomService, 'rooms' | 'messages'>,
  rowId: string,
  untilMs: number,
): Promise<RoomMessage[]> {
  const rooms = await source.rooms();
  const roomMessages = await Promise.all(
    rooms.map((room) => source.messages(room, 0)),
  );
  return roomMessages
    .flat()
    .filter((message) => message.at <= untilMs && isRowMessage(message, rowId))
    .sort((a, b) => a.at - b.at || compareText(a.room, b.room) || a.id - b.id);
}

function isRowMessage(message: RoomMessage, rowId: string): boolean {
  const isFromRow = message.from.rowId === rowId;
  const isToRow = message.to.some((participant) => participant.rowId === rowId);
  const isUntargetedInRowThread =
    message.from.kind !== 'system' &&
    message.to.length === 0 &&
    message.thread === sessionThread(rowId);
  return isFromRow || isToRow || isUntargetedInRowThread;
}
