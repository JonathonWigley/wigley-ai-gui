import { describe, expect, it } from 'vitest';
import type { DiagramArrow, DiagramBox } from '../model/shared';
import {
  type BoxRect,
  CELL_HEIGHT,
  CELL_WIDTH,
  COL_GAP,
  LABEL_LINE_HEIGHT,
  layoutDiagram,
  type Point,
  RECIPROCAL_OFFSET,
  ROW_GAP,
} from './grid';

type Cell = [row: number, col: number];

const box = (id: string, [row, col]: Cell): DiagramBox => ({
  id,
  label: { text: id, tag: null },
  sub: null,
  row,
  col,
  kind: 'same',
});

const arrow = (from: string, to: string, label?: string): DiagramArrow => ({
  from,
  to,
  label: label === undefined ? null : { text: label, tag: null },
  kind: 'same',
});

// Boxes named `s`, `t` and `o1`, `o2`, … at `others`.
const boxesAt = (source: Cell, target: Cell, others: Cell[]): DiagramBox[] => [
  box('s', source),
  box('t', target),
  ...others.map((cell, index) => box(`o${index + 1}`, cell)),
];

const overlaps = (a: BoxRect, b: BoxRect): boolean =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

const edgeMidpoints = (rect: BoxRect): Point[] => [
  { x: rect.x, y: rect.y + rect.height / 2 },
  { x: rect.x + rect.width, y: rect.y + rect.height / 2 },
  { x: rect.x + rect.width / 2, y: rect.y },
  { x: rect.x + rect.width / 2, y: rect.y + rect.height },
];

const direction = (a: Point, b: Point): string => {
  if (a.y === b.y) {
    return b.x > a.x ? 'R' : 'L';
  }
  if (a.x === b.x) {
    return b.y > a.y ? 'D' : 'U';
  }
  return 'slanted';
};

// Whether the axis-aligned segment from `a` to `b` enters `rect`'s interior.
const crossesInterior = (a: Point, b: Point, rect: BoxRect): boolean =>
  Math.min(a.x, b.x) < rect.x + rect.width &&
  Math.max(a.x, b.x) > rect.x &&
  Math.min(a.y, b.y) < rect.y + rect.height &&
  Math.max(a.y, b.y) > rect.y;

const segments = (points: Point[]): [Point, Point][] =>
  points.slice(1).map((point, index) => [points[index], point]);

describe('layoutDiagram', () => {
  it('layoutDiagram_GeneralCells_RectsInGridOrderWithinBounds', () => {
    const boxes = [
      box('a', [0, 0]),
      box('b', [0, 2]),
      box('c', [1, 1]),
      box('d', [3, 2]),
    ];

    const geometry = layoutDiagram({ boxes, arrows: [] });

    for (const a of geometry.boxes) {
      for (const b of geometry.boxes) {
        if (a === b) {
          continue;
        }
        expect(overlaps(a, b)).toBe(false);
        const isRowNeighbour = a.box.row === b.box.row && a.box.col < b.box.col;
        if (isRowNeighbour) {
          expect(b.x - (a.x + a.width)).toBeGreaterThanOrEqual(COL_GAP);
        }
        const isColNeighbour = a.box.col === b.box.col && a.box.row < b.box.row;
        if (isColNeighbour) {
          expect(b.y - (a.y + a.height)).toBeGreaterThanOrEqual(ROW_GAP);
        }
        expect(Math.sign(b.x - a.x)).toBe(Math.sign(b.box.col - a.box.col));
        expect(Math.sign(b.y - a.y)).toBe(Math.sign(b.box.row - a.box.row));
      }
    }
    for (const rect of geometry.boxes) {
      expect(rect.x).toBeGreaterThanOrEqual(COL_GAP);
      expect(rect.y).toBeGreaterThanOrEqual(ROW_GAP);
      expect(rect.x + rect.width).toBeLessThanOrEqual(geometry.width - COL_GAP);
      expect(rect.y + rect.height).toBeLessThanOrEqual(
        geometry.height - ROW_GAP,
      );
    }
    const rowOne = geometry.boxes[2];
    const rowThree = geometry.boxes[3];
    expect(rowThree.y - rowOne.y).toBeGreaterThan(CELL_HEIGHT + ROW_GAP);
  });

  it.each([
    {
      case: 'same row, right',
      source: [1, 0],
      target: [1, 1],
      others: [
        [0, 0],
        [2, 1],
      ],
      directions: ['R'],
    },
    {
      case: 'same row, left, gap empty',
      source: [0, 3],
      target: [0, 1],
      others: [[1, 2]],
      directions: ['L'],
    },
    {
      case: 'same column, down',
      source: [0, 2],
      target: [1, 2],
      others: [
        [0, 0],
        [1, 0],
      ],
      directions: ['D'],
    },
    {
      case: 'same column, up',
      source: [2, 1],
      target: [0, 1],
      others: [
        [1, 0],
        [1, 2],
      ],
      directions: ['U'],
    },
    {
      case: 'same row, box between',
      source: [1, 0],
      target: [1, 2],
      others: [[1, 1]],
      directions: ['D', 'R', 'U'],
    },
    {
      case: 'same column, box between',
      source: [0, 1],
      target: [2, 1],
      others: [[1, 1]],
      directions: ['R', 'D', 'L'],
    },
    {
      case: 'down-right',
      source: [0, 0],
      target: [2, 3],
      others: [
        [1, 1],
        [2, 2],
      ],
      directions: ['R', 'D', 'R', 'D'],
    },
    {
      case: 'up-left',
      source: [2, 3],
      target: [0, 1],
      others: [[1, 2]],
      directions: ['L', 'U', 'L', 'U'],
    },
  ] satisfies {
    case: string;
    source: Cell;
    target: Cell;
    others: Cell[];
    directions: string[];
  }[])(
    'layoutDiagram routes $case',
    ({ source, target, others, directions }) => {
      const geometry = layoutDiagram({
        boxes: boxesAt(source, target, others),
        arrows: [arrow('s', 't')],
      });

      const [sourceRect, targetRect, ...otherRects] = geometry.boxes;
      const { points } = geometry.arrows[0];
      expect(points).toHaveLength(directions.length + 1);
      expect(segments(points).map(([a, b]) => direction(a, b))).toEqual(
        directions,
      );
      expect(edgeMidpoints(sourceRect)).toContainEqual(points[0]);
      expect(edgeMidpoints(targetRect)).toContainEqual(points.at(-1));
      for (const [a, b] of segments(points)) {
        for (const rect of otherRects) {
          expect(crossesInterior(a, b, rect)).toBe(false);
        }
      }
    },
  );

  it.each([
    {
      case: 'down-right, on the longest horizontal',
      source: [0, 0],
      target: [2, 3],
      others: [[1, 1]],
      segment: 2,
      width: CELL_WIDTH,
    },
    {
      case: 'same row neighbours',
      source: [1, 0],
      target: [1, 1],
      others: [[0, 0]],
      segment: 0,
      width: COL_GAP,
    },
    {
      case: 'same column, box between, round the last column',
      source: [0, 1],
      target: [2, 1],
      others: [
        [1, 1],
        [1, 0],
      ],
      segment: 1,
      width: COL_GAP,
    },
    {
      case: 'same column neighbours',
      source: [0, 2],
      target: [1, 2],
      others: [[0, 0]],
      segment: 0,
      width: CELL_WIDTH,
    },
  ] satisfies {
    case: string;
    source: Cell;
    target: Cell;
    others: Cell[];
    segment: number;
    width: number;
  }[])(
    'layoutDiagram arrow label fits clear of boxes: $case',
    ({ source, target, others, segment, width }) => {
      const geometry = layoutDiagram({
        boxes: boxesAt(source, target, others),
        arrows: [arrow('s', 't', 'reads')],
      });

      const [{ points, labelAt, labelWidth }] = geometry.arrows;
      const [from, to] = segments(points)[segment];
      expect(labelAt).toEqual({
        x: (from.x + to.x) / 2,
        y: (from.y + to.y) / 2,
      });
      const left = { x: labelAt!.x - labelWidth! / 2, y: labelAt!.y };
      const right = { x: labelAt!.x + labelWidth! / 2, y: labelAt!.y };
      expect(labelWidth).toBe(width);
      expect(left.x).toBeGreaterThanOrEqual(0);
      expect(right.x).toBeLessThanOrEqual(geometry.width);
      for (const rect of geometry.boxes) {
        expect(crossesInterior(left, right, rect)).toBe(false);
      }
    },
  );

  it('layoutDiagram_Arrows_InDiagramOrderUnlabelledWithoutLabel', () => {
    const diagram = {
      boxes: boxesAt([0, 0], [2, 3], [[1, 1]]),
      arrows: [arrow('s', 't', 'reads'), arrow('o1', 't')],
    };

    const geometry = layoutDiagram(diagram);

    const [labelled, unlabelled] = geometry.arrows;
    expect(labelled.labelAt).not.toBeNull();
    expect(unlabelled.labelAt).toBeNull();
    expect(unlabelled.labelWidth).toBeNull();
    expect(geometry.boxes).toHaveLength(diagram.boxes.length);
    geometry.boxes.forEach((rect, index) => {
      expect(rect.box).toBe(diagram.boxes[index]);
    });
    expect(geometry.arrows).toHaveLength(diagram.arrows.length);
    geometry.arrows.forEach((path, index) => {
      expect(path.arrow).toBe(diagram.arrows[index]);
    });
  });

  it.each([
    { case: 'in a row', b: [0, 1], across: 'y' },
    { case: 'in a column', b: [1, 0], across: 'x' },
  ] satisfies { case: string; b: Cell; across: 'x' | 'y' }[])(
    'layoutDiagram_ReciprocalPair_OffsetToOppositeSidesLabelsApart $case',
    ({ b, across }) => {
      const along = across === 'x' ? 'y' : 'x';
      const boxes = [box('a', [0, 0]), box('b', b), box('c', [1, 1])];

      const pair = layoutDiagram({
        boxes,
        arrows: [arrow('a', 'b', 'asks'), arrow('b', 'a', 'answers')],
      });
      const lone = layoutDiagram({ boxes, arrows: [arrow('a', 'b', 'asks')] });

      const [request, response] = pair.arrows;
      const [alone] = lone.arrows;
      const responseForward = [...response.points].toReversed();
      expect(request.points).toHaveLength(responseForward.length);
      request.points.forEach((point, index) => {
        const partner = responseForward[index];
        expect(point[along]).toBe(partner[along]);
        expect(point[across] - partner[across]).toBe(2 * RECIPROCAL_OFFSET);
        expect(alone.points[index][across]).toBe(
          (point[across] + partner[across]) / 2,
        );
      });
      expect(request.labelAt!.x).toBe(response.labelAt!.x);
      expect(
        Math.abs(request.labelAt!.y - response.labelAt!.y),
      ).toBeGreaterThanOrEqual(LABEL_LINE_HEIGHT);
      expect(alone.labelAt!.y).toBe(
        (request.labelAt!.y + response.labelAt!.y) / 2,
      );
    },
  );
});
