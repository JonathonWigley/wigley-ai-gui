import type { Diagram, DiagramArrow, DiagramBox } from '../model/shared';

export interface Point {
  x: number;
  y: number;
}

// A box's rect; `x` and `y` are its top-left corner.
export interface BoxRect {
  box: DiagramBox;
  x: number;
  y: number;
  width: number;
  height: number;
}

// An arrow's route, from the source box's edge to the target box's edge; the
// head is drawn at the last point. Its label is centred at `labelAt` and takes
// at most `labelWidth`; both are null for an arrow with no label.
export interface ArrowPath {
  arrow: DiagramArrow;
  points: Point[];
  labelAt: Point | null;
  labelWidth: number | null;
}

// A diagram laid out in abstract units, boxes and arrows in the diagram's order.
export interface DiagramGeometry {
  width: number;
  height: number;
  boxes: BoxRect[];
  arrows: ArrowPath[];
}

export const CELL_WIDTH = 160;
export const CELL_HEIGHT = 64;
export const COL_GAP = 80;
export const ROW_GAP = 56;
export const RECIPROCAL_OFFSET = Math.min(COL_GAP, ROW_GAP) / 4;
export const LABEL_LINE_HEIGHT = 14;

// Each box in its grid cell with a gutter around every cell, and each arrow
// routed along the gutters in right angles. Empty rows and columns keep their
// space.
export function layoutDiagram(diagram: Diagram): DiagramGeometry {
  const cols = Math.max(...diagram.boxes.map((box) => box.col)) + 1;
  const rows = Math.max(...diagram.boxes.map((box) => box.row)) + 1;
  const boxes = diagram.boxes.map(boxRect);
  const rectById = new Map(boxes.map((rect) => [rect.box.id, rect]));
  const arrows = diagram.arrows.map((arrow, index) => {
    const source = rectById.get(arrow.from)!;
    const target = rectById.get(arrow.to)!;
    return placeArrow(
      arrow,
      route(source, target, boxes),
      reciprocalOffset(diagram.arrows, index),
    );
  });
  return {
    width: cols * CELL_WIDTH + (cols + 1) * COL_GAP,
    height: rows * CELL_HEIGHT + (rows + 1) * ROW_GAP,
    boxes,
    arrows,
  };
}

function boxRect(box: DiagramBox): BoxRect {
  return {
    box,
    x: COL_GAP + box.col * (CELL_WIDTH + COL_GAP),
    y: ROW_GAP + box.row * (CELL_HEIGHT + ROW_GAP),
    width: CELL_WIDTH,
    height: CELL_HEIGHT,
  };
}

// The points from `source`'s edge to `target`'s edge, each segment horizontal
// or vertical, through no other box.
function route(source: BoxRect, target: BoxRect, rects: BoxRect[]): Point[] {
  const s = source.box;
  const t = target.box;
  if (s.row === t.row) {
    const isBlocked = rects.some(
      (rect) => rect.box.row === s.row && isBetween(rect.box.col, s.col, t.col),
    );
    return isBlocked
      ? aroundBelow(source, target)
      : [sideFacing(source, target), sideFacing(target, source)];
  }
  if (s.col === t.col) {
    const isBlocked = rects.some(
      (rect) => rect.box.col === s.col && isBetween(rect.box.row, s.row, t.row),
    );
    return isBlocked
      ? aroundRight(source, target)
      : [endFacing(source, target), endFacing(target, source)];
  }
  return acrossGutters(source, target);
}

// Same row: down to the gutter below the row, across, and up into the target.
function aroundBelow(source: BoxRect, target: BoxRect): Point[] {
  const start = bottomMid(source);
  const end = bottomMid(target);
  const gutterY = gutterYAbove(source.box.row + 1);
  return [start, { x: start.x, y: gutterY }, { x: end.x, y: gutterY }, end];
}

// Same column: across to the gutter right of the column, along, and back into
// the target.
function aroundRight(source: BoxRect, target: BoxRect): Point[] {
  const start = rightMid(source);
  const end = rightMid(target);
  const gutterX = gutterXLeftOf(source.box.col + 1);
  return [start, { x: gutterX, y: start.y }, { x: gutterX, y: end.y }, end];
}

// Different row and column: out of the source's side facing the target, along
// the vertical gutter on that side to the horizontal gutter on the target's
// side facing the source, across to the target's centre, and into it.
function acrossGutters(source: BoxRect, target: BoxRect): Point[] {
  const s = source.box;
  const t = target.box;
  const start = sideFacing(source, target);
  const end = endFacing(target, source);
  const gutterX =
    t.col > s.col ? gutterXLeftOf(s.col + 1) : gutterXLeftOf(s.col);
  const gutterY = t.row > s.row ? gutterYAbove(t.row) : gutterYAbove(t.row + 1);
  return [
    start,
    { x: gutterX, y: start.y },
    { x: gutterX, y: gutterY },
    { x: end.x, y: gutterY },
    end,
  ];
}

// The middle of the gutter left of column `col`; column `cols` names the
// outer gutter right of the last column.
function gutterXLeftOf(col: number): number {
  return col * (CELL_WIDTH + COL_GAP) + COL_GAP / 2;
}

// The middle of the gutter above row `row`; row `rows` names the outer gutter
// below the last row.
function gutterYAbove(row: number): number {
  return row * (CELL_HEIGHT + ROW_GAP) + ROW_GAP / 2;
}

function isBetween(value: number, a: number, b: number): boolean {
  return value > Math.min(a, b) && value < Math.max(a, b);
}

// The midpoint of `rect`'s left or right edge, whichever faces `other`.
function sideFacing(rect: BoxRect, other: BoxRect): Point {
  return other.box.col > rect.box.col ? rightMid(rect) : leftMid(rect);
}

// The midpoint of `rect`'s top or bottom edge, whichever faces `other`.
function endFacing(rect: BoxRect, other: BoxRect): Point {
  return other.box.row > rect.box.row ? bottomMid(rect) : topMid(rect);
}

function leftMid(rect: BoxRect): Point {
  return { x: rect.x, y: rect.y + rect.height / 2 };
}

function rightMid(rect: BoxRect): Point {
  return { x: rect.x + rect.width, y: rect.y + rect.height / 2 };
}

function topMid(rect: BoxRect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y };
}

function bottomMid(rect: BoxRect): Point {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height };
}

// `+RECIPROCAL_OFFSET` for the first arrow of a reciprocal pair in input order,
// `-RECIPROCAL_OFFSET` for the second, and 0 for an arrow with no partner.
function reciprocalOffset(arrows: DiagramArrow[], index: number): number {
  const arrow = arrows[index];
  const partner = arrows.findIndex(
    (other) => other.from === arrow.to && other.to === arrow.from,
  );
  if (partner === -1) {
    return 0;
  }
  return partner > index ? RECIPROCAL_OFFSET : -RECIPROCAL_OFFSET;
}

// `arrow` on `points` moved by `offset` across each segment, its label at the
// midpoint of its label segment: moved the same way on a horizontal segment,
// and a label line along a vertical one, so a reciprocal pair's labels sit one
// above the other rather than side by side.
function placeArrow(
  arrow: DiagramArrow,
  points: Point[],
  offset: number,
): ArrowPath {
  const moved = points.map((point, index) => {
    const shift = { x: 0, y: 0 };
    for (const neighbour of [points[index - 1], points[index + 1]]) {
      if (neighbour !== undefined) {
        setCrossShift(shift, point, neighbour, offset);
      }
    }
    return { x: point.x + shift.x, y: point.y + shift.y };
  });
  if (arrow.label === null) {
    return { arrow, points: moved, labelAt: null, labelWidth: null };
  }
  const { index, width } = labelSegment(points);
  const from = points[index];
  const to = points[index + 1];
  const isHorizontal = from.y === to.y;
  const labelShift = isHorizontal
    ? offset
    : Math.sign(offset) * LABEL_LINE_HEIGHT;
  const labelAt = {
    x: (from.x + to.x) / 2,
    y: (from.y + to.y) / 2 + labelShift,
  };
  return { arrow, points: moved, labelAt, labelWidth: width };
}

// The segment a label sits on, by the index of its first point, and the width
// the label may take there: the longest horizontal segment at least a gutter
// long, its label as wide as the segment up to a cell; else the longest
// segment, a vertical one whose label is centred on it and fits the room it
// runs in: a gutter's width in a gutter, a cell's on a column's centre line.
function labelSegment(points: Point[]): { index: number; width: number } {
  const horizontal = longestSegment(points, (from, to) => from.y === to.y);
  const horizontalLength =
    horizontal === -1
      ? 0
      : Math.abs(points[horizontal + 1].x - points[horizontal].x);
  if (horizontalLength >= COL_GAP) {
    return {
      index: horizontal,
      width: Math.min(horizontalLength, CELL_WIDTH),
    };
  }
  const index = longestSegment(points, () => true);
  return {
    index,
    width: isOnGutter(points[index].x) ? COL_GAP : CELL_WIDTH,
  };
}

// Whether `x` is the middle of a vertical gutter rather than a column's centre.
function isOnGutter(x: number): boolean {
  return (x - COL_GAP / 2) % (CELL_WIDTH + COL_GAP) === 0;
}

// Sets `shift` to `offset` on the axis across the segment from `a` to `b`: y
// for a horizontal segment, x for a vertical one.
function setCrossShift(shift: Point, a: Point, b: Point, offset: number) {
  if (a.y === b.y) {
    shift.y = offset;
  } else {
    shift.x = offset;
  }
}

// The index of the first point of the longest segment `isCandidate` accepts;
// the first on a tie, -1 when it accepts none.
function longestSegment(
  points: Point[],
  isCandidate: (from: Point, to: Point) => boolean,
): number {
  let longest = -1;
  let longestLength = -1;
  for (let index = 0; index < points.length - 1; index++) {
    const from = points[index];
    const to = points[index + 1];
    const length = Math.abs(to.x - from.x) + Math.abs(to.y - from.y);
    if (isCandidate(from, to) && length > longestLength) {
      longest = index;
      longestLength = length;
    }
  }
  return longest;
}
