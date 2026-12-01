import { describe, expect, it } from 'vitest';
import type { LensInput } from '../../layouts/layout';
import type { LensModel, LensOption } from '../model/lens';
import type { ExplainText } from '../model/shared';
import { createLensView } from './lens-view';

const HOST = {} as HTMLElement;

const text = (value: string): ExplainText => ({ text: value, tag: null });

function option(title: string, recommended: boolean): LensOption {
  return {
    title: text(title),
    summary: text(`${title} summary`),
    gets: [],
    costs: [],
    why: text(`${title} why`),
    recommended,
    kind: 'option',
    visual: { kind: 'image', path: `/renders/${title}.png` },
    caption: null,
    changes: [],
  };
}

// A lens with Today and three options, the second recommended: its tab is 2.
function lensModel(): LensModel {
  return {
    eyebrow: text('eyebrow'),
    title: text('title'),
    problem: text('problem'),
    why: text('why'),
    owners: [],
    constraints: [],
    defaults: [],
    today: { summary: text('today'), visual: null, caption: null },
    options: [option('a', false), option('b', true), option('c', false)],
    sources: [],
    asOf: '2026-12-01',
  };
}

describe('createLensView', () => {
  it('select_Index_RedrawsOnlyOnAChange', () => {
    const inputs: LensInput[] = [];
    const logs: string[] = [];
    const view = createLensView(
      HOST,
      lensModel(),
      {
        lens: (parent, input) => {
          inputs.push(input);
          return { element: parent, dispose: () => undefined };
        },
      },
      (message) => logs.push(message),
    );
    const selected = () => inputs.map((input) => input.selected);
    expect(selected()).toEqual([2]);

    inputs[0].select(0);
    expect(selected()).toEqual([2, 0]);
    expect(logs).toEqual(['lens tab 0']);

    inputs[1].select(0);
    expect(selected()).toEqual([2, 0]);

    view.redraw();
    expect(selected()).toEqual([2, 0, 0]);
  });
});
