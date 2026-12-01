import { describe, expect, it } from 'vitest';
import type { WalkInput } from '../../layouts/layout';
import type { ExplainText } from '../model/shared';
import type { WalkModel, WalkScenario } from '../model/walk';
import { createWalkView } from './walk-view';

const HOST = {} as HTMLElement;

const text = (value: string): ExplainText => ({ text: value, tag: null });

function scenario(name: string): WalkScenario {
  return {
    name: text(name),
    steps: ['one', 'two', 'three'].map((message) => ({
      from: 'a',
      to: 'b',
      message: text(message),
      note: text(`${message} note`),
      holds: [],
    })),
  };
}

// A walk of two scenarios, three steps each.
function walkModel(): WalkModel {
  return {
    eyebrow: text('eyebrow'),
    title: text('title'),
    summary: text('summary'),
    parts: [
      { id: 'a', label: text('A') },
      { id: 'b', label: text('B') },
    ],
    scenarios: [scenario('first'), scenario('second')],
    sources: [],
    asOf: '2026-12-01',
  };
}

// The view over a part that keeps every input it was drawn with.
function startView() {
  const inputs: WalkInput[] = [];
  const logs: string[] = [];
  const view = createWalkView(
    HOST,
    walkModel(),
    {
      walk: (parent, input) => {
        inputs.push(input);
        return { element: parent, dispose: () => undefined };
      },
    },
    (message) => logs.push(message),
  );
  const last = () => inputs[inputs.length - 1];
  return { view, inputs, logs, last };
}

describe('createWalkView', () => {
  it.each([
    { name: 'a step inside', from: 0, to: 1, drawn: 1 },
    { name: 'past the last step', from: 0, to: 5, drawn: 2 },
    { name: 'before the first step', from: 0, to: -1, drawn: null },
    { name: 'next at the last step', from: 2, to: 3, drawn: null },
  ])('goTo_Bounds_ClampsAndSkipsNoChange: $name', ({ from, to, drawn }) => {
    const test = startView();
    if (from !== 0) {
      test.last().goTo(from);
    }
    const drawsBefore = test.inputs.length;

    test.last().goTo(to);

    if (drawn === null) {
      expect(test.inputs).toHaveLength(drawsBefore);
    } else {
      expect(test.inputs).toHaveLength(drawsBefore + 1);
      expect(test.last().step).toBe(drawn);
      expect(test.logs.at(-1)).toBe(`walk step ${drawn}`);
    }
  });

  it('selectScenario_Other_ResetsTheStep', () => {
    const test = startView();
    test.last().goTo(2);

    test.last().selectScenario(1);
    expect([test.last().scenario, test.last().step]).toEqual([1, 0]);
    expect(test.logs.at(-1)).toBe('walk scenario 1');
    const draws = test.inputs.length;

    test.last().selectScenario(1);
    expect(test.inputs).toHaveLength(draws);

    test.last().goTo(2);
    test.view.redraw();
    expect([test.last().scenario, test.last().step]).toEqual([1, 2]);
  });
});
