import { describe, expect, it } from 'vitest';
import {
  errorPaths,
  type Fault,
  faultedSource,
  validDiagram,
  validDiagramModel,
} from './model.test-support';
import { parseDiagram } from './shared';

describe('parseDiagram', () => {
  it.each([
    {
      given: 'the full builder',
      body: validDiagram(),
      expected: validDiagramModel(),
    },
    {
      given: 'a minimal body',
      body: {
        boxes: [
          { id: 'a', label: 'A', row: 0, col: 1, kind: 'same' },
          { id: 'b', label: 'B', row: 2, col: 0, kind: 'theirs' },
        ],
        arrows: [{ from: 'b', to: 'a' }],
      },
      expected: {
        boxes: [
          {
            id: 'a',
            label: { text: 'A', tag: null },
            sub: null,
            row: 0,
            col: 1,
            kind: 'same',
          },
          {
            id: 'b',
            label: { text: 'B', tag: null },
            sub: null,
            row: 2,
            col: 0,
            kind: 'theirs',
          },
        ],
        arrows: [{ from: 'b', to: 'a', label: null, kind: 'same' }],
      },
    },
  ])(
    'parseDiagram_ValidBody_NormalizedModel given $given',
    ({ body, expected }) => {
      expect(parseDiagram(JSON.stringify(body))).toEqual({
        ok: true,
        model: expected,
      });
    },
  );

  // Run through the first box's label.
  it.each([
    {
      case: 'text with spaces',
      value: '  x  ',
      expected: { text: '  x  ', tag: null },
    },
    {
      case: 'tagged text',
      value: { text: 'x', tag: 'unchecked' },
      expected: { text: 'x', tag: 'unchecked' },
    },
  ])('text field reads $case', ({ value, expected }) => {
    const body = validDiagram();
    body.boxes[0].label = value;

    const result = parseDiagram(JSON.stringify(body));

    expect(result.ok && result.model.boxes[0].label).toEqual(expected);
  });

  it.each([
    { case: 'empty string', value: '  ', paths: ['label'] },
    { case: 'number', value: 3, paths: ['label'] },
    {
      case: 'unknown tag',
      value: { text: 'x', tag: 'maybe' },
      paths: ['label.tag'],
    },
    { case: 'missing tag', value: { text: 'x' }, paths: ['label.tag'] },
    {
      case: 'extra key',
      value: { text: 'x', tag: 'guessed', why: 'y' },
      paths: ['label.why'],
    },
  ])('text field rejects $case', ({ value, paths }) => {
    const body = validDiagram();
    body.boxes[0].label = value;

    const result = parseDiagram(JSON.stringify(body));

    expect(errorPaths(result)).toEqual(paths.map((path) => `boxes[0].${path}`));
  });

  it.each<{ case: string; paths: string[]; fault: Fault }>([
    { case: 'not JSON', paths: [''], fault: () => '{ boxes: ' },
    { case: 'an array body', paths: [''], fault: () => [] },
    {
      case: 'no boxes',
      paths: ['boxes'],
      fault: (d) => {
        d.boxes = [];
      },
    },
    {
      case: 'row -1',
      paths: ['boxes[1].row'],
      fault: (d) => {
        d.boxes[1].row = -1;
      },
    },
    {
      case: 'col 1.5',
      paths: ['boxes[0].col'],
      fault: (d) => {
        d.boxes[0].col = 1.5;
      },
    },
    {
      case: 'box kind old',
      paths: ['boxes[0].kind'],
      fault: (d) => {
        d.boxes[0].kind = 'old';
      },
    },
    {
      case: 'two boxes in one cell',
      paths: ['boxes[1]'],
      fault: (d) => {
        d.boxes[1].row = d.boxes[0].row;
        d.boxes[1].col = d.boxes[0].col;
      },
    },
    {
      case: 'repeated id',
      paths: ['boxes[1].id'],
      fault: (d) => {
        d.boxes[1].id = d.boxes[0].id;
      },
    },
    {
      case: 'arrow to a missing box',
      paths: ['arrows[0].to'],
      fault: (d) => {
        d.arrows[0].to = 'gone';
      },
    },
    {
      case: 'arrow from a box to itself',
      paths: ['arrows[1].to'],
      fault: (d) => {
        d.arrows[1].to = d.arrows[1].from;
      },
    },
    {
      case: 'arrow kind changed',
      paths: ['arrows[0].kind'],
      fault: (d) => {
        d.arrows[0].kind = 'changed';
      },
    },
    {
      case: 'unknown box field color',
      paths: ['boxes[0].color'],
      fault: (d) => {
        d.boxes[0].color = 'red';
      },
    },
    {
      case: 'missing box label',
      paths: ['boxes[1].label'],
      fault: (d) => {
        delete d.boxes[1].label;
      },
    },
    {
      // The boxes read with an error, so no arrow is checked against them.
      case: 'a bad box and an arrow naming a box not there',
      paths: ['boxes[0].kind'],
      fault: (d) => {
        d.boxes[0].kind = 'old';
        d.arrows[0].from = 'gone';
      },
    },
    {
      case: 'row -1 and col "a" on two boxes',
      paths: ['boxes[0].row', 'boxes[1].col'],
      fault: (d) => {
        d.boxes[0].row = -1;
        d.boxes[1].col = 'a';
      },
    },
  ])('parseDiagram rejects $case', ({ paths, fault }) => {
    const result = parseDiagram(faultedSource(validDiagram, fault));

    expect(errorPaths(result)).toEqual(paths);
  });
});
