import type { WalkHold, WalkPart, WalkStep } from '../model/walk';
import type { Point } from './grid';

// A part's lane; `x` is its centre line.
export interface WalkLane {
  part: WalkPart;
  x: number;
}

// One step's message; the head is drawn at the last point. Its label takes
// `labelWidth` at `labelAt`: centred there on a message between lanes,
// starting there right of a self step's loop.
export interface WalkMessage {
  step: WalkStep;
  index: number;
  y: number;
  isSelf: boolean;
  points: Point[];
  labelAt: Point;
  labelAnchor: 'middle' | 'start';
  labelWidth: number;
}

// A hold's bar on its part's lane, from the step that opens it to its release,
// or to the bottom when nothing releases it. Its label starts at `labelX`,
// right of every bar open on its part at its step, and takes `labelWidth`, up
// to the next lane's line.
export interface HoldSpan {
  hold: WalkHold;
  fromStep: number;
  toStep: number;
  released: boolean;
  depth: number;
  x: number;
  y1: number;
  y2: number;
  labelX: number;
  labelWidth: number;
}

// One scenario laid out in abstract units: lanes across, steps down, and
// right of the last lane the room a middle lane has before the next one, so
// the last lane's labels fit as a middle lane's do.
export interface WalkGeometry {
  width: number;
  height: number;
  headerHeight: number;
  lanes: WalkLane[];
  messages: WalkMessage[];
  holds: HoldSpan[];
}

export const LANE_WIDTH = 160;
export const HEADER_HEIGHT = 48;
export const STEP_HEIGHT = 56;
export const SELF_LOOP_WIDTH = 32;
export const HOLD_WIDTH = 8;
export const SELF_LABEL_GAP = 4;
export const HOLD_LABEL_GAP = 4;

export function layoutWalk(parts: WalkPart[], steps: WalkStep[]): WalkGeometry {
  const lanes = parts.map((part, index) => ({
    part,
    x: LANE_WIDTH / 2 + index * LANE_WIDTH,
  }));
  const laneX = new Map(lanes.map((lane) => [lane.part.id, lane.x]));
  const width = parts.length * LANE_WIDTH + LANE_WIDTH / 2;
  const height = HEADER_HEIGHT + steps.length * STEP_HEIGHT;
  const holds = spanHolds(steps, laneX, height);
  placeHoldLabels(holds, laneX);
  return {
    width,
    height,
    headerHeight: HEADER_HEIGHT,
    lanes,
    messages: steps.map((step, index) => placeMessage(step, index, laneX)),
    holds,
  };
}

function stepY(index: number): number {
  return HEADER_HEIGHT + (index + 0.5) * STEP_HEIGHT;
}

// A straight message between two lanes, or a loop right of its lane for a
// self step, its label right of the loop up to the next lane's line.
function placeMessage(
  step: WalkStep,
  index: number,
  laneX: ReadonlyMap<string, number>,
): WalkMessage {
  const y = stepY(index);
  const fromX = laneX.get(step.from)!;
  const toX = laneX.get(step.to)!;
  if (step.from === step.to) {
    const quarter = STEP_HEIGHT / 4;
    const loopX = fromX + SELF_LOOP_WIDTH;
    const labelX = loopX + SELF_LABEL_GAP;
    return {
      step,
      index,
      y,
      isSelf: true,
      points: [
        { x: fromX, y: y - quarter },
        { x: loopX, y: y - quarter },
        { x: loopX, y: y + quarter },
        { x: fromX, y: y + quarter },
      ],
      labelAt: { x: labelX, y },
      labelAnchor: 'start',
      labelWidth: fromX + LANE_WIDTH - labelX,
    };
  }
  return {
    step,
    index,
    y,
    isSelf: false,
    points: [
      { x: fromX, y },
      { x: toX, y },
    ],
    labelAt: { x: (fromX + toX) / 2, y },
    labelAnchor: 'middle',
    labelWidth: LANE_WIDTH,
  };
}

// The skill's hold rule: a hold opens a span that the first later hold on the
// same part with the same label text releases; that release opens nothing. A
// span takes the smallest depth that no span open on its part at its step
// uses, a span counting as open through its release step. Labels are placed
// once every span is known.
function spanHolds(
  steps: WalkStep[],
  laneX: ReadonlyMap<string, number>,
  height: number,
): HoldSpan[] {
  const spans: HoldSpan[] = [];
  steps.forEach((step, index) => {
    for (const hold of step.holds) {
      const opened = spans.find(
        (span) =>
          !span.released &&
          span.fromStep < index &&
          span.hold.part === hold.part &&
          span.hold.label.text === hold.label.text,
      );
      if (opened !== undefined) {
        opened.toStep = index;
        opened.released = true;
        opened.y2 = stepY(index);
        continue;
      }
      const usedDepths = new Set(
        spans
          .filter(
            (span) =>
              span.hold.part === hold.part &&
              (!span.released || span.toStep === index),
          )
          .map((span) => span.depth),
      );
      let depth = 0;
      while (usedDepths.has(depth)) {
        depth++;
      }
      spans.push({
        hold,
        fromStep: index,
        toStep: steps.length - 1,
        released: false,
        depth,
        x: laneX.get(hold.part)! - HOLD_WIDTH / 2 + depth * HOLD_WIDTH,
        y1: stepY(index),
        y2: height,
        labelX: 0,
        labelWidth: 0,
      });
    }
  });
  return spans;
}

// Sets each span's label right of the rightmost bar open on its part at its
// step, bars opened at that same step included and a bar released there left
// out, since it ends above the label; the label runs to the next lane's line.
function placeHoldLabels(
  spans: HoldSpan[],
  laneX: ReadonlyMap<string, number>,
): void {
  for (const span of spans) {
    const openBarEnds = spans
      .filter(
        (other) =>
          other.hold.part === span.hold.part &&
          other.fromStep <= span.fromStep &&
          (!other.released || other.toStep > span.fromStep),
      )
      .map((other) => other.x + HOLD_WIDTH);
    span.labelX = Math.max(...openBarEnds) + HOLD_LABEL_GAP;
    span.labelWidth = laneX.get(span.hold.part)! + LANE_WIDTH - span.labelX;
  }
}
