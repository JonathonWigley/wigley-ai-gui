import { describe, expect, it } from 'vitest';
import {
  clockTime,
  dayText,
  isoDayText,
  monthDayText,
  resetTimeText,
  rootLabel,
} from './clock-text';

// Local times, so the text reads the same in any time zone.
function localAt(month: number, day: number, hour: number, minute = 0) {
  return new Date(2026, month - 1, day, hour, minute).getTime();
}

describe('clock text', () => {
  // Breaks on 12-hour text, an unpadded hour or minute, a padded or zero-based day or month, or UTC in place of local
  // time.
  it.each<{
    case: string;
    at: number;
    clock: string;
    monthDay: string;
  }>([
    {
      case: 'a morning time',
      at: localAt(12, 2, 9, 5),
      clock: '09:05',
      monthDay: 'Dec 2',
    },
    {
      case: 'an afternoon time',
      at: localAt(12, 2, 14, 30),
      clock: '14:30',
      monthDay: 'Dec 2',
    },
    {
      case: 'just after midnight',
      at: localAt(1, 1, 0, 7),
      clock: '00:07',
      monthDay: 'Jan 1',
    },
    {
      case: 'a two-digit day',
      at: localAt(11, 30, 23, 59),
      clock: '23:59',
      monthDay: 'Nov 30',
    },
  ])('clockTime_And_monthDayText ($case)', ({ at, clock, monthDay }) => {
    expect({ clock: clockTime(at), monthDay: monthDayText(at) }).toEqual({
      clock,
      monthDay,
    });
  });

  // Breaks if yesterday reads as a date, a time just past midnight reads by the 24 hours before now rather than the
  // calendar day, or a clock running ahead of `now` drops the day line to a date.
  it.each<{ case: string; at: number; day: string }>([
    { case: 'two days ago', at: localAt(11, 30, 23, 59), day: 'Nov 30' },
    { case: 'yesterday', at: localAt(12, 1, 0, 5), day: 'Yesterday' },
    { case: 'earlier today', at: localAt(12, 2, 0, 7), day: 'Today' },
    { case: 'later than now', at: localAt(12, 3, 1, 0), day: 'Today' },
  ])('dayText ($case)', ({ at, day }) => {
    expect(dayText(at, localAt(12, 2, 9, 30))).toBe(day);
  });

  // Breaks on an unpadded or zero-based month or day, or the UTC date in place of the local one near midnight.
  it.each<{ case: string; at: number; day: string }>([
    {
      case: 'one-digit month and day',
      at: localAt(1, 5, 9),
      day: '2026-01-05',
    },
    {
      case: 'just before midnight',
      at: localAt(12, 20, 23, 59),
      day: '2026-12-20',
    },
    {
      case: 'just after midnight',
      at: localAt(12, 21, 0, 1),
      day: '2026-12-21',
    },
  ])('isoDayText ($case)', ({ at, day }) => {
    expect(isoDayText(at)).toBe(day);
  });

  it.each<{ case: string; at: number; text: string }>([
    { case: 'today', at: localAt(12, 2, 4, 0), text: '4:00 AM' },
    { case: 'midnight', at: localAt(12, 2, 0, 0), text: '12:00 AM' },
    { case: 'past noon', at: localAt(12, 2, 12, 5), text: '12:05 PM' },
    { case: 'another day', at: localAt(12, 3, 16, 30), text: 'Dec 3, 4:30 PM' },
  ])('resetTimeText ($case)', ({ at, text }) => {
    expect(resetTimeText(at, localAt(12, 2, 9, 30))).toBe(text);
  });

  // Breaks if `/` or `\` is not a separator, or the first separator kind found wins over the last separator.
  it.each<{ case: string; root: string; label: string }>([
    { case: 'a / path', root: '/Users/a/app', label: 'app' },
    { case: 'a \\ path', root: 'C:\\Users\\a\\lib', label: 'lib' },
    {
      case: 'a mixed path ending on \\',
      root: 'C:/Users/a\\web',
      label: 'web',
    },
    {
      case: 'a mixed path ending on /',
      root: 'C:\\Users\\a/tools',
      label: 'tools',
    },
  ])('rootLabel ($case)', ({ root, label }) => {
    expect(rootLabel(root)).toBe(label);
  });
});
