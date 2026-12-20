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
export function clockTime(at: number): string {
  const date = new Date(at);
  return `${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

// A clone's top folder as its last segment, `/` or `\` separated.
export function rootLabel(root: string): string {
  return root.slice(
    Math.max(root.lastIndexOf('/'), root.lastIndexOf('\\')) + 1,
  );
}

// `at` (epoch ms) as the local month and day, `Dec 1`.
export function monthDayText(at: number): string {
  const date = new Date(at);
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

// `at` (epoch ms) as the local date, `2026-12-01`.
export function isoDayText(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())}`;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

// `at` (epoch ms) as the local `4:00 AM`, after its date and a comma
// (`Dec 1, 4:00 AM`) when that is not `now`'s day.
export function resetTimeText(at: number, now: number): string {
  const date = new Date(at);
  const hours = date.getHours();
  const half = hours < 12 ? 'AM' : 'PM';
  const time = `${hours % 12 || 12}:${twoDigits(date.getMinutes())} ${half}`;
  return isSameDay(date, new Date(now)) ? time : `${monthDayText(at)}, ${time}`;
}

// The day line `at` (epoch ms) falls under against `now`: `Today`, also for an
// `at` later than `now`; `Yesterday`; else the local date as `Dec 1`.
export function dayText(at: number, now: number): string {
  const day = new Date(at);
  if (at > now || isSameDay(day, new Date(now))) {
    return 'Today';
  }
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  if (isSameDay(day, yesterday)) {
    return 'Yesterday';
  }
  return monthDayText(at);
}
