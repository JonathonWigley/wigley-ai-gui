import { describe, expect, it } from 'vitest';
import { parseLens } from './lens';
import {
  errorPaths,
  type Fault,
  faultedSource,
  validDiagram,
  validDiagramModel,
  validLens,
} from './model.test-support';
import type { ExplainText, TextTag } from './shared';

const text = (value: string, tag: TextTag | null = null): ExplainText => ({
  text: value,
  tag,
});

describe('parseLens', () => {
  it.each([
    {
      given: 'the full builder',
      body: validLens(),
      expected: {
        eyebrow: text('Architecture · app'),
        title: text('Where a binding lives', 'guessed'),
        problem: text('Two homes hold one binding'),
        why: text('The first plugin wrote its own'),
        owners: [
          { who: text('Sam'), owns: text('the IAM variable') },
          { who: text('Ana'), owns: text('the weekly cap', 'not stated') },
        ],
        constraints: [
          { text: text('One file per plugin'), source: text('the loader') },
          { text: text('No network at load'), source: text('the sandbox') },
        ],
        defaults: [
          { text: text('Five a week'), source: text("the agent's pick") },
          { text: text('Two retries'), source: text('Ana') },
        ],
        today: {
          summary: text('Each skill names its own file'),
          visual: { kind: 'diagram', diagram: validDiagramModel() },
          caption: text('Today'),
        },
        options: [
          {
            title: text("Sam's version"),
            summary: text('Adopt the PR'),
            gets: [text('One home'), text('Less code')],
            costs: [text('A migration'), text('A review')],
            why: text('It is already written'),
            recommended: true,
            kind: 'take-theirs',
            visual: { kind: 'diagram', diagram: validDiagramModel() },
            caption: text('After'),
            changes: [
              { setting: 'weekly cap', before: '5', after: '7', reset: false },
              { setting: 'retries', before: '2', after: '3', reset: false },
            ],
          },
          {
            title: text('Lift the weekly cap'),
            summary: text('Keep the plan, raise the cap'),
            gets: [text('No migration'), text('Fast')],
            costs: [text('More runs'), text('More cost')],
            why: text('The cap is a pick'),
            recommended: false,
            kind: 'lift-default',
            visual: { kind: 'image', path: '/abs/settings-after.png' },
            caption: text('Settings after', 'unchecked'),
            changes: [
              {
                setting: 'weekly cap',
                before: '5',
                after: 'default',
                reset: true,
              },
              { setting: 'window', before: '7d', after: '14d', reset: false },
            ],
          },
        ],
        sources: [
          { label: text('design'), path: 'docs/design.md' },
          { label: text('the chat', 'unchecked'), path: null },
        ],
        asOf: '2026-12-01',
      },
    },
    {
      given: 'a minimal body',
      body: {
        eyebrow: 'e',
        title: 't',
        problem: 'p',
        why: 'w',
        options: [
          {
            title: 'One',
            summary: 's1',
            gets: [],
            costs: [],
            why: 'w1',
            recommended: true,
            image: 'C:\\shots\\one.png',
          },
          {
            title: 'Two',
            summary: 's2',
            gets: [],
            costs: [],
            why: 'w2',
            diagram: {
              boxes: [{ id: 'x', label: 'X', row: 0, col: 0, kind: 'new' }],
              arrows: [],
            },
          },
        ],
        sources: [],
        asOf: '2026-01-31',
      },
      expected: {
        eyebrow: text('e'),
        title: text('t'),
        problem: text('p'),
        why: text('w'),
        owners: [],
        constraints: [],
        defaults: [],
        today: null,
        options: [
          {
            title: text('One'),
            summary: text('s1'),
            gets: [],
            costs: [],
            why: text('w1'),
            recommended: true,
            kind: 'option',
            visual: { kind: 'image', path: 'C:\\shots\\one.png' },
            caption: null,
            changes: [],
          },
          {
            title: text('Two'),
            summary: text('s2'),
            gets: [],
            costs: [],
            why: text('w2'),
            recommended: false,
            kind: 'option',
            visual: {
              kind: 'diagram',
              diagram: {
                boxes: [
                  {
                    id: 'x',
                    label: text('X'),
                    sub: null,
                    row: 0,
                    col: 0,
                    kind: 'new',
                  },
                ],
                arrows: [],
              },
            },
            caption: null,
            changes: [],
          },
        ],
        sources: [],
        asOf: '2026-01-31',
      },
    },
  ])(
    'parseLens_ValidBody_NormalizedModel given $given',
    ({ body, expected }) => {
      expect(parseLens(JSON.stringify(body))).toEqual({
        ok: true,
        model: expected,
      });
    },
  );

  it.each<{ case: string; paths: string[]; fault: Fault }>([
    {
      case: 'one option',
      paths: ['options'],
      fault: (l) => {
        l.options.splice(1, 1);
      },
    },
    {
      case: 'no option recommended',
      paths: ['options'],
      fault: (l) => {
        l.options[0].recommended = false;
      },
    },
    {
      case: 'two recommended',
      paths: ['options'],
      fault: (l) => {
        l.options[1].recommended = true;
      },
    },
    {
      case: 'option with neither diagram nor image',
      paths: ['options[1].diagram'],
      fault: (l) => {
        delete l.options[1].image;
      },
    },
    {
      case: 'option with both',
      paths: ['options[0].image'],
      fault: (l) => {
        l.options[0].image = '/abs/also.png';
      },
    },
    {
      case: 'relative image path',
      paths: ['options[1].image'],
      fault: (l) => {
        l.options[1].image = 'shots/after.png';
      },
    },
    {
      case: 'lift-default with no defaults',
      paths: ['options[1].kind'],
      fault: (l) => {
        delete l.defaults;
      },
    },
    {
      case: 'take-theirs with no owners',
      paths: ['options[0].kind'],
      fault: (l) => {
        delete l.owners;
      },
    },
    {
      case: 'option kind other',
      paths: ['options[0].kind'],
      fault: (l) => {
        l.options[0].kind = 'other';
      },
    },
    {
      case: 'empty changes',
      paths: ['options[0].changes'],
      fault: (l) => {
        l.options[0].changes = [];
      },
    },
    {
      case: 'change missing after',
      paths: ['options[0].changes[0].after'],
      fault: (l) => {
        delete l.options[0].changes[0].after;
      },
    },
    {
      case: 'change reset "yes"',
      paths: ['options[0].changes[0].reset'],
      fault: (l) => {
        l.options[0].changes[0].reset = 'yes';
      },
    },
    {
      // The owners read with an error, so the take-theirs option is not
      // checked against them.
      case: 'empty owners',
      paths: ['owners'],
      fault: (l) => {
        l.owners = [];
      },
    },
    {
      case: 'constraint missing source',
      paths: ['constraints[0].source'],
      fault: (l) => {
        delete l.constraints[0].source;
      },
    },
    {
      case: 'unknown option field colour',
      paths: ['options[0].colour'],
      fault: (l) => {
        l.options[0].colour = 'red';
      },
    },
    {
      case: 'nested box row "2"',
      paths: ['options[1].diagram.boxes[0].row'],
      fault: (l) => {
        delete l.options[1].image;
        l.options[1].diagram = validDiagram();
        l.options[1].diagram.boxes[0].row = '2';
      },
    },
    {
      case: 'today missing summary',
      paths: ['today.summary'],
      fault: (l) => {
        delete l.today.summary;
      },
    },
    {
      case: 'asOf "1 Dec"',
      paths: ['asOf'],
      fault: (l) => {
        l.asOf = '1 Dec';
      },
    },
    {
      case: 'missing sources',
      paths: ['sources'],
      fault: (l) => {
        delete l.sources;
      },
    },
    {
      // The defaults read with an error and leave no item, so the
      // lift-default option is not checked against them.
      case: 'defaults with one bad item and a lift-default option',
      paths: ['defaults[0]'],
      fault: (l) => {
        l.defaults = [7];
      },
    },
    {
      case: 'two faults in separate fields',
      paths: ['eyebrow', 'options[1].why'],
      fault: (l) => {
        delete l.eyebrow;
        l.options[1].why = '';
      },
    },
  ])('parseLens rejects $case', ({ paths, fault }) => {
    const result = parseLens(faultedSource(validLens, fault));

    expect(errorPaths(result)).toEqual(paths);
  });
});
