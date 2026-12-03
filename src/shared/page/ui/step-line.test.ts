import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asFake,
  asHtml,
  FakeElement,
  findAll,
  installFakeDom,
} from '../test-dom';
import {
  createStepLine,
  type StepLineDeps,
  type StepLineInput,
  type StepLineStep,
  stepCountText,
  toolCounts,
} from './step-line';
import type { ToolRowCall } from './tool-row';

function tool(
  name: string,
  status: StepLineStep['status'] = 'success',
): StepLineStep {
  return { name, status };
}

const other: StepLineStep = { name: null, status: 'success' };

const CALLS: ToolRowCall[] = [
  { name: 'Read', summary: 'a.ts', status: 'success' },
  { name: 'Bash', summary: 'ls', status: 'error', result: 'denied' },
];

// A `toolRow` dep appending a `div.ui-tool-row` tagged with the call's name.
function fakeDeps() {
  return {
    toolRow: vi.fn<StepLineDeps['toolRow']>((parent, call) => {
      const row = new FakeElement('div');
      row.className = 'ui-tool-row';
      row.dataset.call = call.name;
      asFake(parent).append(row);
      return {
        element: asHtml(row),
        update: vi.fn(),
        isOpen: () => false,
        setOpen: vi.fn(),
      };
    }),
  };
}

// The summary's parts, each as `<class>:<text>`.
function summaryParts(root: HTMLElement): string[] {
  const [summary] = findAll(asFake(root), 'ui-step-line-summary');
  return summary.children.map(
    (part) => `${part.className}:${part.textContent}`,
  );
}

// The rows under the line, by call name, and whether they hide.
function drawnRows(root: HTMLElement): { names: string[]; hidden: boolean } {
  const [rows] = findAll(asFake(root), 'ui-step-line-calls');
  return {
    names: rows.children.map((row) => row.dataset.call),
    hidden: rows.hidden,
  };
}

describe('createStepLine', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each<{ case: string; input: StepLineInput; parts: string[] }>([
    {
      case: '6 steps with a failure',
      input: {
        steps: [
          tool('Read'),
          tool('Bash'),
          tool('Read'),
          tool('Edit'),
          tool('Bash', 'error'),
          tool('Read'),
        ],
        durationMs: 42000,
      },
      parts: [
        'ui-step-line-steps:6 steps · Read 3 · Bash 2 · Edit',
        'ui-step-line-failed:· 1 failed',
        'ui-step-line-time:· 42s',
      ],
    },
    {
      case: 'one step',
      input: { steps: [tool('Read')], durationMs: 8000 },
      parts: ['ui-step-line-steps:1 step · Read', 'ui-step-line-time:· 8s'],
    },
    {
      case: 'no tool steps',
      input: { steps: [other, other], durationMs: 8000 },
      parts: ['ui-step-line-steps:2 steps', 'ui-step-line-time:· 8s'],
    },
    {
      case: 'seven steps, ties in order of first use',
      input: {
        steps: [
          tool('Read'),
          tool('Read'),
          other,
          tool('Grep', 'error'),
          tool('Edit'),
          other,
          tool('Bash', 'running'),
        ],
        durationMs: 12000,
      },
      parts: [
        'ui-step-line-steps:7 steps · Read 2 · Grep · Edit · Bash',
        'ui-step-line-failed:· 1 failed',
        'ui-step-line-time:· 12s',
      ],
    },
    {
      case: 'a null time',
      input: { steps: [tool('Read', 'running'), other], durationMs: null },
      parts: ['ui-step-line-steps:2 steps · Read'],
    },
  ])('stepLine_Steps_SummaryText ($case)', ({ input, parts }) => {
    const line = createStepLine(input, {}, fakeDeps());

    expect(summaryParts(line.element)).toEqual(parts);
  });

  it.each([
    { count: 0, text: '0 steps' },
    { count: 1, text: '1 step' },
    { count: 2, text: '2 steps' },
  ])('stepCountText ($count → $text)', ({ count, text }) => {
    expect(stepCountText(count)).toBe(text);
  });

  it.each<{ case: string; names: string[]; counts: [string, number][] }>([
    { case: 'no calls', names: [], counts: [] },
    {
      case: 'most used first, ties in order of first use',
      names: ['Grep', 'Read', 'Edit', 'Read', 'Bash', 'Edit', 'Read'],
      counts: [
        ['Read', 3],
        ['Edit', 2],
        ['Grep', 1],
        ['Bash', 1],
      ],
    },
  ])('toolCounts_Names_MostUsedFirst ($case)', ({ names, counts }) => {
    expect(toolCounts(names)).toEqual(counts);
  });

  it('setOpen_WithCalls_BuildsARowPerCallOnce', () => {
    const deps = fakeDeps();
    const line = createStepLine(
      { steps: [tool('Read'), tool('Bash', 'error')], durationMs: 3000 },
      { calls: CALLS, open: true },
      deps,
    );
    const root = asFake(line.element);
    const opened = drawnRows(line.element);

    line.setOpen(false);
    const closed = drawnRows(line.element);
    const [summary] = findAll(root, 'ui-step-line-summary');
    summary.click();

    expect(deps.toolRow).toHaveBeenCalledTimes(2);
    expect(opened).toEqual({ names: ['Read', 'Bash'], hidden: false });
    expect(closed).toEqual({ names: ['Read', 'Bash'], hidden: true });
    expect(drawnRows(line.element)).toEqual({
      names: ['Read', 'Bash'],
      hidden: false,
    });
    expect(line.isOpen()).toBe(true);
    expect(root.className).toBe('ui-step-line ui-step-line--foldable is-open');
  });

  it('setOpen_WithoutCalls_OpensNothing', () => {
    const deps = fakeDeps();
    const line = createStepLine(
      { steps: [tool('Read')], durationMs: 3000 },
      { open: true },
      deps,
    );

    line.setOpen(true);

    expect(line.isOpen()).toBe(false);
    expect(asFake(line.element).className).toBe('ui-step-line');
    expect(findAll(asFake(line.element), 'ui-step-line-calls')).toEqual([]);
    expect(deps.toolRow).not.toHaveBeenCalled();
  });

  it('update_RedrawsTheSummaryOnly', () => {
    const deps = fakeDeps();
    const line = createStepLine(
      { steps: [tool('Read', 'running')], durationMs: 1000 },
      { calls: CALLS, open: true },
      deps,
    );
    const root = asFake(line.element);
    const [rows] = findAll(root, 'ui-step-line-calls');

    line.update({
      steps: [tool('Read'), tool('Bash', 'error')],
      durationMs: 5000,
    });

    expect(summaryParts(line.element)).toEqual([
      'ui-step-line-steps:2 steps · Read · Bash',
      'ui-step-line-failed:· 1 failed',
      'ui-step-line-time:· 5s',
    ]);
    expect(findAll(root, 'ui-step-line-calls')).toEqual([rows]);
    expect(deps.toolRow).toHaveBeenCalledTimes(2);
    expect(line.isOpen()).toBe(true);
  });
});
