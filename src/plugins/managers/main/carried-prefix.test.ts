import { describe, expect, it } from 'vitest';
import { appNoteBlock } from '../../../shared/app-note';
import { createCarriedPrefix } from './carried-prefix';
import { reviewReminderText, type TakenIn } from './review-reminder';

const ROW = 'm';
const NO_ITEMS: TakenIn = { forms: [], stages: [] };
const ONE_FORM: TakenIn = {
  forms: [
    {
      heading: 'Pick a name',
      workerRowId: 'w',
      workerTitle: 'Docs audit',
      roundId: 'r1',
      wasReminded: false,
    },
  ],
  stages: [],
};
const REMINDER = appNoteBlock(
  'managers',
  reviewReminderText(ONE_FORM.forms, []),
);

function startPrefix(items: TakenIn) {
  const reminded: string[] = [];
  const restart = { isRunning: true };
  const prefix = createCarriedPrefix({
    isManager: (rowId) => rowId === ROW,
    isRestarting: () => restart.isRunning,
    unremind: () => {
      reminded.push('unremind');
    },
    takenIn: () => items,
    markReminded: (_managerId, marked) => {
      expect(marked).toBe(items);
      reminded.push('mark');
    },
    unmarkReminded: (_managerId, unmarked) => {
      expect(unmarked).toBe(items);
      reminded.push('unmark');
    },
    mailbox: { dropOwed: () => undefined },
  });
  const endRestart = () => {
    restart.isRunning = false;
    prefix.sessionChanged(ROW);
  };
  return {
    prefix,
    reminded,
    endRestart,
    read: () => prefix.read({ rowId: ROW }),
  };
}

type Started = ReturnType<typeof startPrefix>;

describe('createCarriedPrefix', () => {
  it.each<{
    name: string;
    items?: TakenIn;
    act: (started: Started) => void;
    next: string | null;
    isMarked: boolean;
    reminded: string[];
  }>([
    {
      name: 'delivered',
      act: ({ read }) => read()?.delivered(5),
      next: null,
      isMarked: false,
      reminded: ['unremind', 'mark'],
    },
    {
      name: 'returned',
      act: ({ read }) => read()?.returned?.(),
      next: REMINDER,
      isMarked: true,
      reminded: ['unremind', 'mark', 'unmark', 'mark'],
    },
    {
      name: 'a second carried change',
      act: ({ prefix }) => prefix.carried(ROW),
      next: REMINDER,
      isMarked: true,
      reminded: ['unremind', 'unremind', 'mark'],
    },
    {
      name: 'forget',
      act: ({ prefix }) => prefix.forget(ROW),
      next: null,
      isMarked: false,
      reminded: ['unremind'],
    },
    {
      name: 'the restart ends with no message',
      act: ({ endRestart }) => endRestart(),
      next: null,
      isMarked: false,
      reminded: ['unremind'],
    },
    {
      name: 'the restart ends with its message in flight',
      act: ({ read, endRestart }) => {
        read();
        endRestart();
      },
      next: REMINDER,
      isMarked: true,
      reminded: ['unremind', 'mark', 'mark'],
    },
    {
      name: 'the restart ends after its message came back',
      act: ({ read, endRestart }) => {
        read()?.returned?.();
        endRestart();
      },
      next: null,
      isMarked: false,
      reminded: ['unremind', 'mark', 'unmark'],
    },
    {
      name: 'no item',
      items: NO_ITEMS,
      act: () => undefined,
      next: null,
      isMarked: false,
      reminded: ['unremind'],
    },
  ])(
    'carriedPrefix_Mark_$name',
    ({ items = ONE_FORM, act, next, isMarked, reminded }) => {
      const started = startPrefix(items);
      started.prefix.carried(ROW);

      act(started);
      const text = started.read()?.text ?? null;

      expect({
        text,
        isMarked: started.prefix.isMarked(ROW),
        reminded: started.reminded,
      }).toEqual({ text: next, isMarked, reminded });
    },
  );
});
