import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DemoStep } from '../../../contracts/demo';
import { createDemoStepRegistry } from '../../../shared/demo-step-registry';
import { startDrawingPagePart } from '../../../shared/page/layout-host/page-part-harness.test-support';
import { asFake, installFakeDom } from '../../../shared/page/test-dom';
import {
  fakeDependency,
  startPagePart,
} from '../../../shared/plugin-part-harness.test-support';
import {
  type SessionsPageExports,
  sessionsPageKey,
} from '../../sessions/contract';
import defaultLayout from '../layouts/default/layout.js';
import type { Layout } from '../layouts/layout';
import { explainPagePart } from './start';

// A sessions page whose `activate` does nothing.
const SESSIONS = [
  fakeDependency(
    sessionsPageKey,
    () => ({ activate: () => undefined }) as unknown as SessionsPageExports,
  ),
];

describe('explain page part', () => {
  beforeEach(() => {
    installFakeDom(vi.stubGlobal);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('start_AddsTheFourFences_StopRemovesThem', async () => {
    const harness = startPagePart(explainPagePart, { dependencies: SESSIONS });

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

  it('start_RegistersTheDemoStep', async () => {
    const demoSteps = createDemoStepRegistry<DemoStep>();
    const harness = startPagePart(explainPagePart, {
      dependencies: SESSIONS,
      services: { demoSteps },
    });

    expect(demoSteps.list().map(({ id }) => id)).toEqual([
      'explain.explanations',
    ]);

    await harness.stop();

    expect(demoSteps.list()).toEqual([]);
  });

  it('layouts_Set_RedrawsLiveViews', () => {
    const harness = startDrawingPagePart(explainPagePart, {
      dependencies: SESSIONS,
    });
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
