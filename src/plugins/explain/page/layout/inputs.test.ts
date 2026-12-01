import { describe, expect, it } from 'vitest';
import type { TourStatus } from '../../contract';
import { layoutWalk } from '../geometry/lanes';
import { parseCompare } from '../model/compare';
import { parseLens } from '../model/lens';
import {
  type RawBody,
  validCompare,
  validLens,
  validTour,
} from '../model/model.test-support';
import type { ParseResult } from '../model/parse-result';
import type { TextTag } from '../model/shared';
import { parseTour } from '../model/tour';
import { parseWalk } from '../model/walk';
import {
  compareInput,
  imageInput,
  lensFirstTab,
  lensInput,
  textInput,
  tourInput,
  type TourData,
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

const NO_ACTIONS = { selectScenario: () => undefined, goTo: () => undefined };
const SIZE = { files: 4, added: 30, removed: 12 };

describe('lensInput', () => {
  it.each([
    {
      name: 'with Today',
      hasToday: true,
      titles: ['Today', 'A', 'B'],
      numbers: [null, 1, 2],
      firstTab: 2,
    },
    {
      name: 'without Today',
      hasToday: false,
      titles: ['A', 'B'],
      numbers: [1, 2],
      firstTab: 1,
    },
  ])(
    'lensInput_TodayAndOptions_NumbersOptionsFromOne $name',
    ({ hasToday, titles, numbers, firstTab }) => {
      const body = validLens();
      body.options[0].title = 'A';
      delete body.options[0].recommended;
      body.options[1].title = 'B';
      body.options[1].recommended = true;
      if (!hasToday) {
        delete body.today;
      }
      const model = modelOf(parseLens, body);

      const input = lensInput(model, 0, () => undefined);

      expect(input.tabs.map((tab) => tab.title.text)).toEqual(titles);
      expect(input.tabs.map((tab) => tab.number)).toEqual(numbers);
      expect(lensFirstTab(model)).toBe(firstTab);
    },
  );

  it('lensInput_Visual_DiagramOrImage', () => {
    const body = validLens();
    body.options[1].image = '/a/b.png';
    const model = modelOf(parseLens, body);

    const [, diagramTab, imageTab] = lensInput(model, 0, () => undefined).tabs;

    expect(diagramTab.diagram?.boxes).toHaveLength(
      body.options[0].diagram.boxes.length,
    );
    expect(diagramTab.image).toBeNull();
    expect(imageTab.image?.path).toBe('/a/b.png');
    expect(imageTab.diagram).toBeNull();
  });
});

describe('textInput', () => {
  it.each<TextTag | null>([null, 'not stated', 'guessed', 'unchecked'])(
    'textInput_Tag_KeepsItsWords %s',
    (tag) => {
      expect(textInput({ text: 'a claim', tag })).toEqual({
        text: 'a claim',
        tag,
      });
    },
  );
});

describe('imageInput', () => {
  it.each([
    { path: '/a/b.png', url: 'wigley-visual://visual/a/b.png' },
    { path: 'b.png', url: null },
    { path: '/a/clip.mp4', url: null },
  ])('imageInput_Path_UrlOnlyForALocalImage $path', ({ path, url }) => {
    expect(imageInput(path)).toEqual({ url, path });
  });
});

describe('walkInput', () => {
  // Three steps between two parts; a `lock` hold on `b` opens at step 0 and
  // is named again, releasing it, at step 2.
  function threeStepWalk(): RawBody {
    return {
      eyebrow: 'How it works',
      title: 'A lock',
      summary: 'B holds a lock',
      parts: [
        { id: 'a', label: 'A' },
        { id: 'b', label: 'B' },
      ],
      scenarios: [
        {
          name: 'Only',
          steps: [
            {
              from: 'a',
              to: 'b',
              message: 'take',
              note: 'B locks',
              holds: [{ part: 'b', label: 'lock' }],
            },
            { from: 'b', to: 'a', message: 'work', note: 'B works' },
            {
              from: 'a',
              to: 'b',
              message: 'free',
              note: 'B unlocks',
              holds: [{ part: 'b', label: 'lock' }],
            },
          ],
        },
      ],
      sources: [],
      asOf: '2026-12-01',
    };
  }

  it.each([
    {
      step: 0,
      places: ['current', 'future', 'future'],
      holdEnd: 'current message',
    },
    {
      step: 1,
      places: ['past', 'current', 'future'],
      holdEnd: 'current message',
    },
    { step: 2, places: ['past', 'past', 'current'], holdEnd: 'geometry' },
  ] as const)(
    'walkInput_Step_PlacesStepsAndHolds at step $step',
    ({ step, places, holdEnd }) => {
      const model = modelOf(parseWalk, threeStepWalk());
      const geometry = layoutWalk(model.parts, model.scenarios[0].steps);

      const input = walkInput(model, 0, step, NO_ACTIONS);

      expect(input.steps.map((each) => each.place)).toEqual(places);
      expect(input.holds).toHaveLength(1);
      expect(input.holds[0].y2).toBe(
        holdEnd === 'geometry'
          ? geometry.holds[0].y2
          : geometry.messages[step].y,
      );
    },
  );
});

describe('tourInput', () => {
  it.each<{
    name: string;
    status: TourStatus | 'loading';
    expected: Record<string, unknown>;
  }>([
    {
      name: 'loading',
      status: 'loading',
      expected: { status: 'loading', size: null, commitsPast: null },
    },
    {
      name: 'behind 3',
      status: { state: 'behind', commitsPast: 3, size: SIZE },
      expected: { status: 'behind', size: SIZE, commitsPast: 3, reason: null },
    },
    {
      name: 'no-branch',
      status: { state: 'no-branch', size: SIZE },
      expected: { status: 'no-branch', size: SIZE, commitsPast: null },
    },
    {
      name: 'unreachable',
      status: { state: 'unreachable', reason: 'no clone' },
      expected: { status: 'unreachable', size: null, reason: 'no clone' },
    },
  ])('tourInput_Data_ReadsTheStatus $name', ({ status, expected }) => {
    const model = modelOf(parseTour, validTour());
    const data: TourData = {
      status,
      lines: status === 'loading' ? [] : [['x', 'y'], null],
    };

    const input = tourInput(model, data);

    expect(input).toMatchObject({ ...expected, commit: '3F2A91C' });
    const codes = input.stops.map((stop) => stop.code);
    if (status === 'loading') {
      expect(codes).toEqual(['loading', 'loading']);
    } else if (status.state === 'unreachable') {
      expect(codes).toEqual([null, null]);
    } else {
      expect(codes).toEqual([{ start: 120, lines: ['x', 'y'] }, null]);
    }
  });
});

describe('compareInput', () => {
  it('compareInput_Cells_InProposalOrder', () => {
    const body = validCompare();
    body.stages[1].cells = { run: 'run cell', sam: 'sam cell' };
    const model = modelOf(parseCompare, body);

    const input = compareInput(model);

    expect(input.stages[1].cells.map((cell) => cell.text)).toEqual([
      'sam cell',
      'run cell',
    ]);
  });
});
