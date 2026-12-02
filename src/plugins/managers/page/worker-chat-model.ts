import type { ManagerNotification } from '../contract';
import type { WorkerChatInput, WorkerChatMessage } from '../layouts/layout';

// How many of the newest messages the worker chat shows until the user asks for all.
export const WORKER_CHAT_SHOWN = 5;

const WARNING_KINDS: ReadonlySet<string> = new Set(['question', 'blocker']);

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function twoDigits(value: number): string {
  return String(value).padStart(2, '0');
}

// `at` (epoch ms) as the local 24-hour `HH:MM`.
export function clockText(at: number): string {
  const date = new Date(at);
  return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

// The day line `at` falls under against `now`: `Today`, also for an `at` later than `now`; `Yesterday`; else the
// local date as `Dec 1`.
function dayText(at: number, now: number): string {
  const day = new Date(at);
  const today = new Date(now);
  if (at > now || isSameDay(day, today)) {
    return 'Today';
  }
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (isSameDay(day, yesterday)) {
    return 'Yesterday';
  }
  return `${MONTHS[day.getMonth()]} ${day.getDate()}`;
}

// A manager's notifications (`list`, newest first) as its worker chat shows them: oldest at the top, the newest
// `WORKER_CHAT_SHOWN` unless `showAll`, each sender matched to the first of `workers` (the manager's own, in the side
// bar's order) with its title.
export function workerChatModel(
  list: readonly ManagerNotification[],
  workers: readonly { rowId: string; title: string }[],
  showAll: boolean,
  now: number,
): WorkerChatInput {
  const oldestFirst = [...list].reverse();
  const shown = showAll ? oldestFirst : oldestFirst.slice(-WORKER_CHAT_SHOWN);
  const messages = shown.map(
    (notification): WorkerChatMessage => ({
      id: notification.id,
      takenIn: notification.takenIn,
      kind: notification.kind,
      warn: WARNING_KINDS.has(notification.kind),
      from: notification.from,
      text: notification.summary,
      time: clockText(notification.at),
      day: dayText(notification.at, now),
      workerRowId:
        workers.find(({ title }) => title === notification.from)?.rowId ??
        null,
    }),
  );
  const dividerIndex = messages.findIndex(({ takenIn }) => !takenIn);
  const seenIndex = messages.findLastIndex(({ takenIn }) => takenIn);
  const isSeenAboveDivider =
    seenIndex >= 0 && (dividerIndex < 0 || seenIndex < dividerIndex);
  return {
    messages,
    earlier: oldestFirst.length - shown.length,
    firstNotTakenIn: dividerIndex < 0 ? null : messages[dividerIndex].id,
    lastTakenIn: isSeenAboveDivider ? messages[seenIndex].id : null,
  };
}
