import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  asFake,
  type FakeElement,
  installFakeDom,
} from '../../../shared/page/test-dom';
import { createExplainPreview } from './preview';

const flush = () => new Promise((resolve) => setImmediate(resolve));

// A preview over a fake overlay, a fake pushed scope and a `preview` part that
// keeps each markdown it drew and counts its disposals. Each `sample()` waits
// on its own answer, settled by `answer(index, markdown)`.
function previewFixture() {
  const logs: string[] = [];
  const contributed: FakeElement[] = [];
  const scope = { pushes: 0, pops: 0, baseChanged: [] as (() => void)[] };
  const drawn: string[] = [];
  const events: string[] = [];
  let disposals = 0;
  const samples: ((markdown: string) => void)[] = [];
  const preview = createExplainPreview({
    overlay: {
      contribute(element) {
        contributed.push(asFake(element));
        return { dispose: () => undefined };
      },
    },
    pushScope: () => {
      scope.pushes += 1;
      return {
        pop: () => {
          scope.pops += 1;
        },
        dispose: () => undefined,
        onBaseChanged: (listener) => {
          scope.baseChanged.push(() => listener('x'));
          return { dispose: () => undefined };
        },
      };
    },
    parts: {
      preview: (parent, input) => {
        drawn.push(input.markdown);
        const index = drawn.length;
        events.push(`draw ${index}`);
        return {
          element: parent,
          dispose: () => {
            disposals += 1;
            events.push(`dispose ${index}`);
          },
        };
      },
    },
    sample: () =>
      new Promise<string>((resolve) => {
        samples.push(resolve);
      }),
    log: (message) => logs.push(message),
  });
  const answer = async (index: number, markdown: string) => {
    samples[index](markdown);
    await flush();
  };
  return {
    preview,
    backdrop: contributed[0],
    logs,
    scope,
    drawn,
    events,
    disposals: () => disposals,
    answer,
  };
}

describe('createExplainPreview', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('toggle_OpenThenClose_PushesAndPopsTheScope', async () => {
    const test = previewFixture();

    test.preview.toggle();
    await test.answer(0, 'sample');
    expect(test.backdrop.hidden).toBe(false);
    test.preview.toggle();

    expect(test.logs).toEqual(['preview opened', 'preview closed']);
    expect(test.drawn).toEqual(['sample']);
    expect(test.disposals()).toBe(1);
    expect(test.backdrop.hidden).toBe(true);
    expect([test.scope.pushes, test.scope.pops]).toEqual([1, 1]);
  });

  it('baseChanged_WhileOpen_Closes', async () => {
    const test = previewFixture();
    test.preview.toggle();
    await test.answer(0, 'sample');

    test.scope.baseChanged[0]();

    expect(test.logs).toEqual(['preview opened', 'preview closed']);
    expect(test.backdrop.hidden).toBe(true);
    expect(test.scope.pops).toBe(1);
  });

  it('close_WhileSampleLoads_DrawsNothing', async () => {
    const test = previewFixture();
    test.preview.toggle();

    test.preview.close();
    await test.answer(0, 'sample');

    expect(test.drawn).toEqual([]);
    expect(test.logs).toEqual(['preview closed']);
  });

  it('toggle_ReopenedWhileSampleLoads_DrawsOnce', async () => {
    const test = previewFixture();
    test.preview.toggle();
    test.preview.close();
    test.preview.toggle();

    await test.answer(0, 'A');
    await test.answer(1, 'B');

    expect(test.drawn).toEqual(['B']);
    expect(test.logs).toEqual(['preview closed', 'preview opened']);
  });

  it('redraw_OpenSheet_DrawsTheNewOneBeforeDisposingTheOld', async () => {
    const test = previewFixture();
    test.preview.toggle();
    await test.answer(0, 'sample');

    test.preview.redraw();

    expect(test.drawn).toEqual(['sample', 'sample']);
    expect(test.events).toEqual(['draw 1', 'draw 2', 'dispose 1']);
  });

  it('redraw_ClosedOrLoading_DoesNothing', async () => {
    const test = previewFixture();

    test.preview.redraw();
    test.preview.toggle();
    test.preview.redraw();
    await test.answer(0, 'sample');
    test.preview.toggle();
    test.preview.redraw();

    expect(test.drawn).toEqual(['sample']);
    expect(test.events).toEqual(['draw 1', 'dispose 1']);
  });
});
