import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FenceContribution } from '../../../contracts/markdown';
import { installFakeDom } from '../../../shared/page/test-dom';
import {
  createExplainFence,
  type ExplainParsed,
  type FenceDrawn,
  type FenceViews,
} from './fence-view';
import type { ExplainLanguage } from './model/formats';
import { parseLens } from './model/lens';
import { validLens } from './model/model.test-support';
import type { FieldError } from './model/parse-result';

type ViewCall =
  | { view: 'card'; language: ExplainLanguage }
  | {
      view: 'error';
      language: ExplainLanguage;
      source: string;
      errors: readonly FieldError[];
    }
  | { view: 'format'; parsed: ExplainParsed };

// A fence over views that record each call in `calls` and each drawn's
// redraws and disposes in `drawn`, in the order drawn; log lines go to `logs`.
function fenceFixture() {
  const calls: ViewCall[] = [];
  const drawn: { redraws: number; disposes: number }[] = [];
  const logs: string[] = [];
  const recorded = (call: ViewCall): FenceDrawn => {
    calls.push(call);
    const counts = { redraws: 0, disposes: 0 };
    drawn.push(counts);
    return {
      redraw() {
        counts.redraws += 1;
      },
      dispose() {
        counts.disposes += 1;
      },
    };
  };
  const views: FenceViews = {
    card: (_host, language) => recorded({ view: 'card', language }),
    error: (_host, language, source, errors) =>
      recorded({ view: 'error', language, source, errors }),
    format: (_host, parsed) => recorded({ view: 'format', parsed }),
  };
  const fence = createExplainFence({
    views,
    log: (message) => logs.push(message),
  });
  return { fence, calls, drawn, logs };
}

function contributionFor(
  contributions: readonly FenceContribution[],
  language: ExplainLanguage,
): FenceContribution {
  const found = contributions.find(
    (contribution) => contribution.language === language,
  );
  if (found === undefined) {
    throw new Error(`no ${language} fence`);
  }
  return found;
}

const VALID_LENS_SOURCE = JSON.stringify(validLens());

// What the lens parser reads from `source`: its model, or its errors.
function modelOf(source: string): unknown {
  const result = parseLens(source);
  if (!result.ok) {
    throw new Error(`fixture: ${source} must parse`);
  }
  return result.model;
}

function errorsOf(source: string): readonly FieldError[] {
  const result = parseLens(source);
  if (result.ok) {
    throw new Error(`fixture: ${source} must not parse`);
  }
  return result.errors;
}

describe('createExplainFence', () => {
  beforeEach(() => installFakeDom((name, value) => vi.stubGlobal(name, value)));
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    {
      name: 'open lens draws the card',
      language: 'explain-lens',
      source: '{"title"',
      closed: false,
      call: { view: 'card', language: 'explain-lens' },
      log: null,
    },
    {
      name: 'closed valid lens draws the format',
      language: 'explain-lens',
      source: VALID_LENS_SOURCE,
      closed: true,
      call: {
        view: 'format',
        parsed: { language: 'explain-lens', model: modelOf(VALID_LENS_SOURCE) },
      },
      log: 'drew explain-lens',
    },
    {
      name: 'closed lens {} draws the errors',
      language: 'explain-lens',
      source: '{}',
      closed: true,
      call: {
        view: 'error',
        language: 'explain-lens',
        source: '{}',
        errors: errorsOf('{}'),
      },
      log: 'explain-lens has ',
    },
    {
      name: 'closed tour not json draws the errors',
      language: 'explain-tour',
      source: 'not json',
      closed: true,
      call: { view: 'error', language: 'explain-tour', source: 'not json' },
      log: 'explain-tour has ',
    },
  ] satisfies {
    name: string;
    language: ExplainLanguage;
    source: string;
    closed: boolean;
    call: Partial<Record<string, unknown>>;
    log: string | null;
  }[])('mount_ClosedAndParse_PicksTheView: $name', (row) => {
    const { fence, calls, logs } = fenceFixture();

    const view = contributionFor(fence.contributions, row.language).mount(
      row.source,
      row.closed,
    );

    expect(view.element.className).toBe('explain-host');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject(row.call);
    if (row.log === null) {
      expect(logs).toEqual([]);
    } else {
      expect(logs).toHaveLength(1);
      expect(logs[0].startsWith(row.log)).toBe(true);
    }
  });

  it('redraw_LiveViews_RedrawsEachOnce', () => {
    const { fence, drawn } = fenceFixture();
    const lens = contributionFor(fence.contributions, 'explain-lens');
    const first = lens.mount('{', false);
    lens.mount('{', false);
    first.dispose();

    fence.redraw();

    expect(drawn).toEqual([
      { redraws: 0, disposes: 1 },
      { redraws: 1, disposes: 0 },
    ]);
  });

  it('dispose_Twice_DisposesTheDrawnOnce', () => {
    const { fence, drawn } = fenceFixture();
    const view = contributionFor(fence.contributions, 'explain-walk').mount(
      '{',
      false,
    );

    view.dispose();
    view.dispose();
    fence.dispose();

    expect(drawn).toEqual([{ redraws: 0, disposes: 1 }]);
  });
});
