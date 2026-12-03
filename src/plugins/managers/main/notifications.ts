import {
  type ChatEntry,
  MAIN_AGENT_ID,
  type MessageNotice,
} from '../../../contracts/agent';
import type { ManagerNotification } from '../contract';

// The most notifications a manager keeps.
export const MANAGER_NOTIFICATIONS_KEPT = 50;

// `list`, newest first, with `notice`, heard at `at`, first and not taken in, cut to the newest
// `MANAGER_NOTIFICATIONS_KEPT`.
export function withNotice(
  list: readonly ManagerNotification[],
  notice: MessageNotice,
  at: number,
): ManagerNotification[] {
  const { id, from, kind, summary } = notice;
  return [{ id, at, from, kind, summary, takenIn: false }, ...list].slice(
    0,
    MANAGER_NOTIFICATIONS_KEPT,
  );
}

// `list` with its newest item of id `noticeId` not yet taken in set taken in; `list` itself when it has none.
export function withTakenIn(
  list: readonly ManagerNotification[],
  noticeId: string,
): readonly ManagerNotification[] {
  const index = list.findIndex((item) => item.id === noticeId && !item.takenIn);
  if (index === -1) {
    return list;
  }
  return list.map((item, itemIndex) =>
    itemIndex === index ? { ...item, takenIn: true } : item,
  );
}

// `list` with `reply` on its newest item of id `noticeId`; `list` itself when it has none.
export function withReply(
  list: readonly ManagerNotification[],
  noticeId: string,
  reply: string,
): readonly ManagerNotification[] {
  const index = list.findIndex((item) => item.id === noticeId);
  if (index === -1) {
    return list;
  }
  return list.map((item, itemIndex) =>
    itemIndex === index ? { ...item, reply } : item,
  );
}

// The session's own agent's last reply after the last message it was sent, trimmed; null when it wrote none.
export function lastTurnReply(entries: readonly ChatEntry[]): string | null {
  const lastSent = entries.findLastIndex((entry) => entry.kind === 'user');
  const reply = entries
    .slice(lastSent + 1)
    .findLast(
      (entry) => entry.kind === 'assistant' && entry.agentId === MAIN_AGENT_ID,
    );
  const text = reply?.kind === 'assistant' ? reply.text.trim() : '';
  return text === '' ? null : text;
}
