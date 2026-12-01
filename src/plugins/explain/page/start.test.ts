import { afterEach, describe, expect, it, vi } from 'vitest';
import { startDrawingPagePart } from '../../../shared/page/layout-host/page-part-harness.test-support';
import { asFake, installFakeDom } from '../../../shared/page/test-dom';
import { startPagePart } from '../../../shared/plugin-part-harness.test-support';
import defaultLayout from '../layouts/default/layout.js';
import type { Layout } from '../layouts/layout';
import { explainPagePart } from './start';

describe('explain page part', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('start_AddsTheFourFences_StopRemovesThem', async () => {
    const harness = startPagePart(explainPagePart);

    expect(harness.fences.map((fence) => [fence.language, fence.live])).toEqual(
      [
        ['explain-lens', false],
        ['explain-compare', false],
        ['explain-walk', false],
        ['explain-tour', false],
      ],
    );

    await harness.stop();

    expect(harness.fences).toEqual([]);
  });

  it('layouts_Set_RedrawsLiveViews', () => {
    installFakeDom(vi.stubGlobal);
    const harness = startDrawingPagePart(explainPagePart);
    const view = harness.fences[0].mount('{"title": "open', false);
    const mine: Layout = {
      card: (parent, _input, kit) => kit.el(parent, 'div', 'mine-card', 'mine'),
    };

    harness.showLayouts({
      layouts: new Map<string, Layout>([
        ['default', defaultLayout],
        ['mine', mine],
      ]),
      user: 'mine',
    });

    expect(asFake(view.element).textContent).toBe('mine');
  });
});
