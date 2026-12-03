import {
  type BoardRow,
  type Claim,
  participantKey,
  type RoomMessage,
  type RoomView,
  type ThreadView,
  USER_PARTICIPANT,
} from '../contract';
import type { ThreadSummary } from './room-service';

// What one room's view is built from: the room service's threads, claims and
// the user's unread posts, and the board's rows.
export interface RoomViewInput {
  readonly room: string;
  readonly threads: readonly ThreadSummary[];
  readonly board: readonly BoardRow[];
  readonly claims: readonly Claim[];
  readonly userUnread: readonly RoomMessage[];
}

const USER_KEY = participantKey(USER_PARTICIPANT);

function addressesUser(message: RoomMessage): boolean {
  return message.to.some((target) => participantKey(target) === USER_KEY);
}

function threadView(
  summary: ThreadSummary,
  userUnread: readonly RoomMessage[],
): ThreadView {
  const unread = userUnread.filter(
    (message) => message.thread === summary.thread,
  );
  return {
    thread: summary.thread,
    resolved: summary.resolved,
    lastId: summary.lastId,
    userUnread: unread.length,
    userMentions: unread.filter(addressesUser).length,
  };
}

export function buildRoomView(input: RoomViewInput): RoomView {
  return {
    room: input.room,
    threads: input.threads.map((summary) =>
      threadView(summary, input.userUnread),
    ),
    board: input.board,
    claims: input.claims,
  };
}
