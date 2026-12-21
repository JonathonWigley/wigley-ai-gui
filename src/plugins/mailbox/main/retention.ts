const DAY_MS = 86_400_000;

// Whole days from `YYYY-MM-DD` `day` to `today`, counted on the calendar.
function daysBefore(day: string, today: string): number {
  return (calendarMs(today) - calendarMs(day)) / DAY_MS;
}

function calendarMs(day: string): number {
  const [year, month, date] = day.split('-').map(Number);
  return Date.UTC(year, month - 1, date);
}

// The day files retention deletes: a messages day more than `keepDays` before
// `today` and not in `owedDays` (the days holding a message owed to a live
// row), and a receipts day more than `keepDays` before `today` and before the
// oldest messages day kept, so a kept message keeps its receipts.
export function daysToDelete(input: {
  messageDays: readonly string[];
  receiptDays: readonly string[];
  today: string;
  keepDays: number;
  owedDays: ReadonlySet<string>;
}): { messages: readonly string[]; receipts: readonly string[] } {
  const isPastKeep = (day: string) =>
    daysBefore(day, input.today) > input.keepDays;
  const messages = input.messageDays.filter(
    (day) => isPastKeep(day) && !input.owedDays.has(day),
  );
  const oldestKept = input.messageDays
    .filter((day) => !messages.includes(day))
    .toSorted()[0];
  const receipts = input.receiptDays.filter(
    (day) => isPastKeep(day) && (oldestKept === undefined || day < oldestKept),
  );
  return { messages, receipts };
}
