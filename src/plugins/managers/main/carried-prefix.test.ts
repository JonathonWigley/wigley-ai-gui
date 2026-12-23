import { describe, expect, it } from 'vitest';
import { appNoteBlock } from '../../../shared/app-note';
import { createCarriedPrefix } from './carried-prefix';
import { decisionsText } from './decision-pins';
import type { RowNode } from './domain-tree';
import { reviewReminderText, type TakenIn } from './review-reminder';

const ROW = 'm';
const NODE: RowNode = { node: 'tiki-smash', owned: true };
const BLOCKS = {
  blockOf: () => 'Decisions in force (tiki-smash)\nD7 [score] Count down',
  isEmpty: () => false,
};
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
const DECISIONS = decisionsText('restart', [NODE], BLOCKS);
const REMINDER = reviewReminderText(ONE_FORM.forms, []);
const BOTH = appNoteBlock('managers', `${DECISIONS}\n\n${REMINDER}`);

function startPrefix(nodes: readonly RowNode[], items: TakenIn) {
  const reminded: string[] = [];
  const prefix = createCarriedPrefix({
    ...BLOCKS,
    isManager: (rowId) => rowId === ROW,
    nodesOf: () => nodes,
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
  return { prefix, reminded, read: () => prefix.read({ rowId: ROW }) };
}

type Started = ReturnType<typeof startPrefix>;

describe('createCarriedPrefix', () => {
  it.each<{
    name: string;
    nodes?: readonly RowNode[];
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
      reminded: ['mark'],
    },
    {
      name: 'returned',
      act: ({ read }) => read()?.returned?.(),
      next: BOTH,
      isMarked: true,
      reminded: ['mark', 'unmark', 'mark'],
    },
    {
      name: 'a second carried change',
      act: ({ prefix }) => prefix.carried(ROW),
      next: BOTH,
      isMarked: true,
      reminded: ['mark'],
    },
    {
      name: 'forget',
      act: ({ prefix }) => prefix.forget(ROW),
      next: null,
      isMarked: false,
      reminded: [],
    },
    {
      name: 'no nodes with an item',
      nodes: [],
      act: () => undefined,
      next: appNoteBlock('managers', REMINDER),
      isMarked: true,
      reminded: ['mark'],
    },
    {
      name: 'no nodes and no item',
      nodes: [],
      items: NO_ITEMS,
      act: () => undefined,
      next: null,
      isMarked: false,
      reminded: [],
    },
  ])(
    'carriedPrefix_Mark_$name',
    ({ nodes = [NODE], items = ONE_FORM, act, next, isMarked, reminded }) => {
      const started = startPrefix(nodes, items);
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
