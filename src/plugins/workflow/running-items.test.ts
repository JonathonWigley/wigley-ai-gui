import { describe, expect, it } from 'vitest';
import type { PlanFormat } from '../../contracts/contributions';
import type { ChecklistItem, SessionFlow } from './contract';
import { samplePlan, taskLine } from './declared/sample-fixtures.test-support';
import { newFlow } from './flow';
import {
  planIsList,
  planItems,
  planTasksMoved,
  runningItems,
} from './running-items';

function flowWith(fields: Partial<SessionFlow>): SessionFlow {
  return { ...newFlow('s1', '/r'), ...fields };
}

const GROUPED: PlanFormat = {
  groupHeading: { pattern: '^### Wave (\\d+)', title: 'Wave {1}' },
  taskDocs: {
    link: 'bareMd',
    statusField: 'Status',
    statusLines: 5,
    statuses: ['todo', 'in progress', 'done'],
    running: 'in progress',
  },
};

describe('runningItems', () => {
  it.each<{ name: string; groups: ChecklistItem[][]; running: string[] }>([
    {
      name: 'an unmarked list runs its first open item',
      groups: [
        [
          { text: 'a', done: true },
          { text: 'b', done: false },
          { text: 'c', done: false },
        ],
      ],
      running: ['b'],
    },
    {
      name: 'a marked item runs in place of the first open one',
      groups: [
        [
          { text: 'a', done: false },
          { text: 'b', done: false, running: true },
          { text: 'c', done: false },
        ],
      ],
      running: ['b'],
    },
    {
      name: 'with none marked, an item marked not running is skipped',
      groups: [
        [
          { text: 'a', done: false, running: false },
          { text: 'b', done: false },
          { text: 'c', done: false },
        ],
      ],
      running: ['b'],
    },
    {
      name: 'every marked item runs, across groups',
      groups: [
        [
          { text: 'a', done: false, running: true },
          { text: 'b', done: false },
        ],
        [{ text: 'c', done: false, running: true }],
      ],
      running: ['a', 'c'],
    },
    {
      name: 'a done item never runs',
      groups: [
        [
          { text: 'a', done: true, running: true },
          { text: 'b', done: false, running: false },
        ],
      ],
      running: [],
    },
  ])('$name', ({ groups, running }) => {
    const picked = runningItems(
      groups.map((items, index) => ({ title: `G${index}`, items })),
    );

    expect([...picked].map((item) => item.text)).toEqual(running);
  });
});

describe('planIsList', () => {
  it.each<{ name: string; flow: SessionFlow; isList: boolean }>([
    { name: 'no plan', flow: flowWith({}), isList: false },
    {
      name: 'a plan not read yet',
      flow: flowWith({ plan: samplePlan(null) }),
      isList: false,
    },
    {
      name: 'a read plan, unreported',
      flow: flowWith({
        plan: samplePlan({ tasks: [] }, { reported: false }),
      }),
      isList: true,
    },
  ])('$name → $isList', ({ flow, isList }) => {
    expect(planIsList(flow)).toBe(isList);
  });
});

describe('planItems', () => {
  it.each<{
    name: string;
    flow: SessionFlow;
    format: PlanFormat | null;
    items: ChecklistItem[];
  }>([
    {
      name: 'no read plan gives none',
      flow: flowWith({ checklist: [{ text: 'a', done: false }] }),
      format: GROUPED,
      items: [],
    },
    {
      name: "the task whose status is the format's running one runs",
      flow: flowWith({
        plan: samplePlan({
          tasks: [
            taskLine('t1', true, { status: 'done' }),
            taskLine('t2', false, { status: 'in progress' }),
            taskLine('t3', false, { status: 'todo' }),
          ],
        }),
      }),
      format: GROUPED,
      items: [
        { text: 't1', done: true, running: false },
        { text: 't2', done: false, running: true },
        { text: 't3', done: false, running: false },
      ],
    },
    {
      name: 'a format with no running status runs none',
      flow: flowWith({
        plan: samplePlan({
          tasks: [taskLine('t1', false, { status: 'in progress' })],
        }),
      }),
      format: null,
      items: [{ text: 't1', done: false, running: false }],
    },
    {
      name: 'tasks come in the order their groups first appear',
      flow: flowWith({
        plan: samplePlan({
          tasks: [
            taskLine('w2a', false, { group: 2 }),
            taskLine('w1a', false, { group: 1 }),
            taskLine('w2b', false, { group: 2 }),
          ],
        }),
      }),
      format: GROUPED,
      items: [
        { text: 'w2a', done: false, running: false },
        { text: 'w2b', done: false, running: false },
        { text: 'w1a', done: false, running: false },
      ],
    },
    {
      name: 'a format with no group heading keeps the plan order',
      flow: flowWith({
        plan: samplePlan({
          tasks: [
            taskLine('w2a', false, { group: 2 }),
            taskLine('w1a', false, { group: 1 }),
            taskLine('w2b', false, { group: 2 }),
          ],
        }),
      }),
      format: null,
      items: [
        { text: 'w2a', done: false, running: false },
        { text: 'w1a', done: false, running: false },
        { text: 'w2b', done: false, running: false },
      ],
    },
  ])('$name', ({ flow, format, items }) => {
    expect(planItems(flow, format)).toEqual(items);
  });
});

describe('planTasksMoved', () => {
  const planOf = (...tasks: ReturnType<typeof taskLine>[]) =>
    flowWith({ plan: samplePlan({ tasks }) });
  const TWO_TASKS = planOf(
    taskLine('t1', true, { status: 'done' }),
    taskLine('t2', false, { status: 'todo' }),
  );

  it.each<{ name: string; after: SessionFlow; moved: boolean }>([
    {
      name: 'the same tasks',
      after: planOf(
        taskLine('t1', true, { status: 'done' }),
        taskLine('t2', false, { status: 'todo' }),
      ),
      moved: false,
    },
    {
      name: 'a renamed task with the same boxes',
      after: planOf(
        taskLine('t1', true, { status: 'done' }),
        taskLine('t2 renamed', false, { status: 'todo' }),
      ),
      moved: false,
    },
    {
      name: 'a box ticked',
      after: planOf(
        taskLine('t1', true, { status: 'done' }),
        taskLine('t2', true, { status: 'todo' }),
      ),
      moved: true,
    },
    {
      name: 'a task started',
      after: planOf(
        taskLine('t1', true, { status: 'done' }),
        taskLine('t2', false, { status: 'in progress' }),
      ),
      moved: true,
    },
    {
      name: 'a task added',
      after: planOf(
        taskLine('t1', true, { status: 'done' }),
        taskLine('t2', false, { status: 'todo' }),
        taskLine('t3', false, { status: 'todo' }),
      ),
      moved: true,
    },
    { name: 'the plan no longer read', after: flowWith({}), moved: true },
  ])('$name → $moved', ({ after, moved }) => {
    expect(planTasksMoved(TWO_TASKS, after, GROUPED)).toBe(moved);
  });
});
