import './step-line.css';
import { formatDuration } from '../../format-duration';
import { button, element } from '../dom';
import type { ToolRowCall, ToolRowHandle, ToolStatus } from './tool-row';

// One step the line counts: a tool call by its name, or a step that is no
// call with `name` null.
export interface StepLineStep {
  name: string | null;
  status: ToolStatus;
}

export interface StepLineInput {
  steps: readonly StepLineStep[];
  durationMs: number | null;
}

// `calls` given, the summary toggles a tool row per call under it.
export interface StepLineOptions {
  calls?: readonly ToolRowCall[];
  open?: boolean;
}

export interface StepLineHandle {
  element: HTMLElement;
  update(next: StepLineInput): void;
  isOpen(): boolean;
  setOpen(open: boolean): void;
}

// `toolRow` appends a call's row to `parent`.
export interface StepLineDeps {
  toolRow(parent: HTMLElement, call: ToolRowCall): ToolRowHandle;
}

export function stepCountText(count: number): string {
  return count === 1 ? '1 step' : `${count} steps`;
}

// A run's summary line. With `options.calls` it opens to their rows, built on
// the first open and kept; without, it opens nothing. `update` redraws the
// summary alone.
export function createStepLine(
  input: StepLineInput,
  options: StepLineOptions,
  deps: StepLineDeps,
): StepLineHandle {
  const { calls } = options;
  const root = element('div', 'ui-step-line');
  let open = false;
  let rows: HTMLElement | null = null;
  const summary =
    calls === undefined
      ? element('div', 'ui-step-line-summary')
      : button('ui-step-line-summary', '', () => line.setOpen(!open));
  if (calls !== undefined) {
    root.classList.add('ui-step-line--foldable');
  }
  fillSummary(summary, input);
  root.append(summary);
  const line: StepLineHandle = {
    element: root,
    update: (next) => fillSummary(summary, next),
    isOpen: () => open,
    setOpen(next) {
      if (calls === undefined || next === open) {
        return;
      }
      open = next;
      root.classList.toggle('is-open', open);
      if (rows === null) {
        rows = element('div', 'ui-step-line-calls');
        for (const call of calls) {
          deps.toolRow(rows, call);
        }
        root.append(rows);
      }
      rows.hidden = !open;
    },
  };
  if (options.open === true) {
    line.setOpen(true);
  }
  return line;
}

// Each tool's name with its count, most used first, ties in order of first
// use. `names` is one entry per call, in call order.
export function toolCounts(names: readonly string[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const name of names) {
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].sort((left, right) => right[1] - left[1]);
}

// The step count and the tools, a tool used once named alone, then the failed
// count, then the time.
function fillSummary(summary: HTMLElement, input: StepLineInput) {
  const names = toolCounts(
    input.steps.flatMap((step) => (step.name === null ? [] : [step.name])),
  ).map(([name, count]) =>
    count === 1 ? name : `${name} ${count}`,
  );
  summary.replaceChildren(
    element(
      'span',
      'ui-step-line-steps',
      [stepCountText(input.steps.length), ...names].join(' · '),
    ),
  );
  const failed = input.steps.filter((step) => step.status === 'error').length;
  if (failed > 0) {
    summary.append(
      element('span', 'ui-step-line-failed', `· ${failed} failed`),
    );
  }
  if (input.durationMs !== null) {
    summary.append(
      element(
        'span',
        'ui-step-line-time',
        `· ${formatDuration(input.durationMs)}`,
      ),
    );
  }
}
