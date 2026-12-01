import type { WalkHold, WalkPart, WalkStep } from '../model/walk';
import type { Point } from './grid';

// A part's lane; `x` is its centre line.
export interface WalkLane {
  part: WalkPart;
  x: number;
}

// One step's message; the head is drawn at the last point.
export interface WalkMessage {
  step: WalkStep;
  index: number;
  y: number;
  isSelf: boolean;
  points: Point[];
  labelAt: Point;
}

// A hold's bar on its part's lane, from the step that opens it to its release,
// or to the bottom when nothing releases it.
export interface HoldSpan {
  hold: WalkHold;
  fromStep: number;
  toStep: number;
  released: boolean;
  depth: number;
  x: number;
  y1: number;
  y2: number;
}

// One scenario laid out in abstract units: lanes across, steps down.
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

export function layoutWalk(parts: WalkPart[], steps: WalkStep[]): WalkGeometry {
  const lanes = parts.map((part, index) => ({
    part,
    x: LANE_WIDTH / 2 + index * LANE_WIDTH,
  }));
  const laneX = new Map(lanes.map((lane) => [lane.part.id, lane.x]));
  const height = HEADER_HEIGHT + steps.length * STEP_HEIGHT;
  return {
    width: parts.length * LANE_WIDTH,
    height,
    headerHeight: HEADER_HEIGHT,
    lanes,
    messages: steps.map((step, index) => placeMessage(step, index, laneX)),
    holds: spanHolds(steps, laneX, height),
  };
}

function stepY(index: number): number {
  return HEADER_HEIGHT + (index + 0.5) * STEP_HEIGHT;
}

// A straight message between two lanes, or a loop right of its lane for a
// self step.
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
      labelAt: { x: loopX, y },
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
  };
}

// The skill's hold rule: a hold opens a span that the first later hold on the
// same part with the same label text releases; that release opens nothing. A
// span counts as open through its release step when nesting depth is counted.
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
      const depth = spans.filter(
        (span) =>
          span.hold.part === hold.part &&
          (!span.released || span.toStep === index),
      ).length;
      spans.push({
        hold,
        fromStep: index,
        toStep: steps.length - 1,
        released: false,
        depth,
        x: laneX.get(hold.part)! - HOLD_WIDTH / 2 + depth * HOLD_WIDTH,
        y1: stepY(index),
        y2: height,
      });
    }
  });
  return spans;
}
