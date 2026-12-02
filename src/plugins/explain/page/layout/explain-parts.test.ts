import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { noLayoutState } from '../../../../shared/page/layout-host/fake-layout-state.test-support';
import {
  recordingAnchors,
  withUser,
} from '../../../../shared/page/layout-host/test-layouts';
import { NO_FENCES } from '../../../../shared/page/markdown-mount.test-support';
import {
  asHtml,
  FakeElement,
  findAll,
  installFakeDom,
} from '../../../../shared/page/test-dom';
import defaultLayout from '../../layouts/default/layout.js';
import type { Layout, LensInput, TourInput } from '../../layouts/layout';
import { parseCompare } from '../model/compare';
import { parseLens } from '../model/lens';
import {
  type RawBody,
  validCompare,
  validLens,
  validTour,
  validWalk,
} from '../model/model.test-support';
import type { ParseResult } from '../model/parse-result';
import { parseTour } from '../model/tour';
import { parseWalk } from '../model/walk';
import { createExplainParts, type ExplainParts } from './explain-parts';
import {
  compareInput,
  lensFirstTab,
  lensInput,
  type TourData,
  tourInput,
  walkInput,
} from './inputs';

// The model `parse` reads `body` into; throws naming the first error.
function modelOf<T>(
  parse: (source: string) => ParseResult<T>,
  body: RawBody,
): T {
  const result = parse(JSON.stringify(body));
  if (!result.ok) {
    throw new Error(`${result.errors[0].path}: ${result.errors[0].message}`);
  }
  return result.model;
}

// Explain parts over the real `default` layout and the kit services the html
// fence's tests build, their log lines kept in `logs`.
function partsFixture() {
  const logs: string[] = [];
  const parts = createExplainParts({
    defaultLayout,
    kit: {
      markdown: {
        block: (text) => text,
        inline: (text) => text,
        document: async (text) => text,
        ...NO_FENCES,
      },
      keys: recordingAnchors().keys,
      commands: {
        exists: () => true,
        argShape: () => undefined,
        run: () => undefined,
      },
      platform: 'macos',
      state: noLayoutState,
    },
    log: (message: string) => logs.push(message),
  });
  return { parts, logs };
}

// The lens of `body` on `selected` (its recommended tab when left out), each
// `select` call kept in `selected`.
function lensOf(body: RawBody = validLens(), selected?: number) {
  const model = modelOf(parseLens, body);
  const picks: number[] = [];
  const input = lensInput(model, selected ?? lensFirstTab(model), (index) =>
    picks.push(index),
  );
  return { input, picks };
}

function tourOf(data: TourData): TourInput {
  return tourInput(modelOf(parseTour, validTour()), data);
}

// The texts of the elements of `className` under `root`.
function textsOf(root: FakeElement, className: string): string[] {
  return findAll(root, className).map((node) => node.textContent);
}

// `part` drawn into a fresh host; the host.
function drawn(draw: (parts: ExplainParts, host: HTMLElement) => unknown) {
  const host = new FakeElement('div');
  draw(partsFixture().parts, asHtml(host));
  return host;
}

const SIZE = { files: 4, added: 30, removed: 12 };

// Mirrors layout.js's LABEL_LINE_HEIGHT.
const WALK_LABEL_LINE_HEIGHT = 14;

describe('explain parts', () => {
  beforeEach(() => {
    installFakeDom(vi.stubGlobal);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lens_DefaultLayout_DrawsTabsAndTheSelectedBody', () => {
    const { input, picks } = lensOf();
    const host = drawn((parts, parent) => parts.lens(parent, input));

    const tabs = findAll(host, 'ui-tab');
    expect(tabs).toHaveLength(3);
    expect(tabs.map((tab) => tab.classList.contains('is-active'))).toEqual([
      false,
      true,
      false,
    ]);
    const [gets] = findAll(host, 'explain-lens-column');
    expect(gets.querySelectorAll('li').map((item) => item.textContent)).toEqual(
      ['One home', 'Less code'],
    );
    expect(textsOf(host, 'ui-tag')).toContain('guessed');

    tabs[2].click();

    expect(picks).toEqual([2]);
  });

  it('diagram_UserLayoutThrows_FallsBackToDefault', () => {
    const { parts, logs } = partsFixture();
    const mine: Layout = {
      diagram() {
        throw new Error('no diagram');
      },
      text(parent, input, kit) {
        return kit.el(parent, 'span', 'mine-text', input.text);
      },
    };
    parts.setLayouts(withUser(defaultLayout, mine));
    const host = new FakeElement('div');

    parts.lens(asHtml(host), lensOf().input);

    expect(host.querySelectorAll('svg')).toHaveLength(1);
    expect(textsOf(host, 'explain-title')).toEqual(['Where a binding lives']);
    expect(
      findAll(host, 'explain-title')[0].classList.contains('mine-text'),
    ).toBe(true);
    expect(
      findAll(host, 'explain-source').map(
        (row) => findAll(row, 'mine-text').length,
      ),
    ).toEqual([1, 1]);
    expect(
      logs.some((line) => line.startsWith('layout mine diagram failed')),
    ).toBe(true);
  });

  it.each([
    { step: 0, back: true, next: false, goes: [] as number[] },
    { step: 1, back: false, next: false, goes: [0, 2] },
    { step: 2, back: false, next: true, goes: [] as number[] },
  ])(
    'walk_Buttons_DisabledAtTheEnds at step $step',
    ({ step, back, next, goes }) => {
      const body = validWalk();
      body.scenarios[0].steps.push({
        from: 'a',
        to: 'host',
        message: 'again',
        note: 'A asks again',
      });
      const gone: number[] = [];
      const input = walkInput(modelOf(parseWalk, body), 0, step, {
        selectScenario: () => undefined,
        goTo: (index) => gone.push(index),
      });
      const host = drawn((parts, parent) => parts.walk(parent, input));
      const buttons = findAll(host, 'ui-button');
      const backButton = buttons.find((each) => each.textContent === 'Back');
      const nextButton = buttons.find((each) => each.textContent === 'Next');

      expect([
        (backButton as unknown as HTMLButtonElement).disabled,
        (nextButton as unknown as HTMLButtonElement).disabled,
      ]).toEqual([back, next]);

      if (goes.length > 0) {
        backButton?.click();
        nextButton?.click();
      }

      expect(gone).toEqual(goes);
    },
  );

  it('walk_HoldsOpenedAtOneStepOnOnePart_LabelsStackedByLineBarsAsWide', () => {
    const body = validWalk();
    body.scenarios[0].steps[0].holds = [
      { part: 'host', label: 'lock' },
      { part: 'host', label: 'key' },
    ];
    const input = walkInput(modelOf(parseWalk, body), 0, 0, {
      selectScenario: () => undefined,
      goTo: () => undefined,
    });

    const host = drawn((parts, parent) => parts.walk(parent, input));

    const labelY = (text: string) =>
      Number(
        findAll(host, 'explain-hold-label')
          .find((label) => label.childNodes.at(-1)?.textContent === text)!
          .getAttribute('y'),
      );
    expect(labelY('key') - labelY('lock')).toBe(WALK_LABEL_LINE_HEIGHT);
    expect(
      findAll(host, 'explain-hold').map((bar) =>
        Number(bar.getAttribute('width')),
      ),
    ).toEqual(input.holds.map((hold) => hold.width));
  });

  it.each<{
    name: string;
    draw: (parts: ExplainParts, parent: HTMLElement) => unknown;
    check: (host: FakeElement) => void;
  }>([
    {
      name: 'card',
      draw: (parts, parent) => parts.card(parent, { language: 'explain-lens' }),
      check: (host) =>
        expect(host.textContent).toContain('drawing explanation…'),
    },
    {
      name: 'error on the body and two fields',
      draw: (parts, parent) =>
        parts.error(parent, {
          language: 'explain-lens',
          source: '{"title": 3}',
          errors: [
            { path: '', message: 'has an unknown field' },
            { path: 'title', message: 'must be text' },
            { path: 'options', message: 'is required' },
          ],
        }),
      check(host) {
        expect(textsOf(host, 'explain-error-line')).toEqual([
          'has an unknown field',
          'title: must be text',
          'options: is required',
        ]);
        expect(host.querySelectorAll('pre')[0].textContent).toBe(
          '{"title": 3}',
        );
      },
    },
    {
      name: 'tour loading',
      draw: (parts, parent) =>
        parts.tour(parent, tourOf({ status: 'loading', lines: [] })),
      check: (host) => expect(host.textContent).toContain('reading git…'),
    },
    {
      name: 'tour behind 1',
      draw: (parts, parent) =>
        parts.tour(
          parent,
          tourOf({
            status: { state: 'behind', commitsPast: 1, size: SIZE },
            lines: [],
          }),
        ),
      check: (host) =>
        expect(host.textContent).toContain('main is 1 commit past this tour'),
    },
    {
      name: 'tour of one file',
      draw: (parts, parent) =>
        parts.tour(
          parent,
          tourOf({
            status: { state: 'current', size: { ...SIZE, files: 1 } },
            lines: [],
          }),
        ),
      check: (host) =>
        expect(textsOf(host, 'explain-tour-size')).toEqual([
          '1 file · +30 −12',
        ]),
    },
    {
      name: 'tour behind 3',
      draw: (parts, parent) =>
        parts.tour(
          parent,
          tourOf({
            status: { state: 'behind', commitsPast: 3, size: SIZE },
            lines: [],
          }),
        ),
      check: (host) =>
        expect(host.textContent).toContain('main is 3 commits past this tour'),
    },
    {
      name: 'tour no-branch',
      draw: (parts, parent) =>
        parts.tour(
          parent,
          tourOf({ status: { state: 'no-branch', size: SIZE }, lines: [] }),
        ),
      check: (host) =>
        expect(host.textContent).toContain(
          'branch main not found: staleness unknown',
        ),
    },
    {
      name: 'tour unreachable',
      draw: (parts, parent) =>
        parts.tour(
          parent,
          tourOf({
            status: { state: 'unreachable', reason: 'no clone' },
            lines: [],
          }),
        ),
      check(host) {
        expect(host.textContent).toContain('Code not shown: no clone');
        expect(findAll(host, 'explain-tour-size')).toEqual([]);
      },
    },
    {
      name: 'compare verdicts',
      draw(parts, parent) {
        const body = validCompare();
        body.stages.push({
          name: 'Retries',
          cells: { sam: 'three', run: 'none' },
          verdict: 'only-one',
        });
        return parts.compare(parent, compareInput(modelOf(parseCompare, body)));
      },
      check: (host) =>
        expect(
          findAll(host, 'explain-compare-stage').map(
            (row) => findAll(row, 'ui-tag').at(-1)?.textContent,
          ),
        ).toEqual(['clash', 'agree', 'only one']),
    },
    {
      name: 'sources with two',
      draw: (parts, parent) => parts.lens(parent, lensOf().input),
      check(host) {
        const [details] = host.querySelectorAll('details');
        expect((details as unknown as HTMLDetailsElement).open).toBeFalsy();
        expect(
          details
            .querySelectorAll('summary')[0]
            .textContent.startsWith('Sources (2)'),
        ).toBe(true);
      },
    },
    {
      name: 'sources empty',
      draw(parts, parent) {
        const body = validLens();
        body.sources = [];
        return parts.lens(parent, lensOf(body).input);
      },
      check: (host) =>
        expect(textsOf(host, 'explain-sources')).toEqual(['As of 2026-12-01']),
    },
    {
      name: 'image with no url',
      draw(parts, parent) {
        const { input } = lensOf(validLens(), 2);
        const tabs = [...input.tabs];
        tabs[2] = { ...tabs[2], image: { url: null, path: '/x/y.png' } };
        const shown: LensInput = { ...input, tabs };
        return parts.lens(parent, shown);
      },
      check: (host) =>
        expect(host.textContent).toContain('Image not shown: /x/y.png'),
    },
    {
      name: 'walk scenario tabs with a tagged name',
      draw(parts, parent) {
        const body = validWalk();
        body.scenarios[1].name = { text: 'One alone', tag: 'guessed' };
        const input = walkInput(modelOf(parseWalk, body), 0, 0, {
          selectScenario: () => undefined,
          goTo: () => undefined,
        });
        return parts.walk(parent, input);
      },
      check: (host) =>
        expect(
          findAll(host, 'ui-tab').map((tab) => textsOf(tab, 'ui-tag')),
        ).toEqual([[], ['guessed']]),
    },
    {
      name: 'preview',
      draw: (parts, parent) => parts.preview(parent, { markdown: 'text' }),
      check: (host) =>
        expect(findAll(host, 'explain-preview-sheet')).toHaveLength(1),
    },
    {
      name: 'lens on its Today tab',
      draw: (parts, parent) => parts.lens(parent, lensOf(validLens(), 0).input),
      check(host) {
        const headings = textsOf(host, 'ui-section-header');
        expect(headings).not.toContain('Gets you');
        expect(headings).not.toContain('Costs you');
        expect(headings).not.toContain('Why pick it / why not');
      },
    },
    {
      name: 'a box label of 80 characters',
      draw(parts, parent) {
        const body = validLens();
        body.today.diagram.boxes[0].label = 'x'.repeat(80);
        return parts.lens(parent, lensOf(body, 0).input);
      },
      check(host) {
        const [label] = host.querySelectorAll('text');
        expect(label.childNodes[0].textContent.endsWith('…')).toBe(true);
        expect(label.querySelectorAll('title')[0].textContent).toBe(
          'x'.repeat(80),
        );
      },
    },
  ])('defaultParts_Inputs_DrawPinnedCopy $name', ({ draw, check }) => {
    check(drawn(draw));
  });
});
