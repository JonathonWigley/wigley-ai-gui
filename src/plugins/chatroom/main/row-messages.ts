import { compareText } from '../../../shared/key-hints';
import type { RoomMessage } from '../contract';
import type { RoomService } from './room-service';

// Every room's messages the row sent or received at or before `untilMs`,
// ordered by `at`, then room name, then id. Rejects when a room read rejects.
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
  return (
    message.from.rowId === rowId ||
    message.to.some((participant) => participant.rowId === rowId)
  );
}
