import { describe, expect, it } from 'vitest';
import type { WalkHold, WalkPart, WalkStep } from '../model/walk';
import {
  HOLD_LABEL_GAP,
  HOLD_WIDTH,
  LANE_WIDTH,
  layoutWalk,
  SELF_LABEL_GAP,
  SELF_LOOP_WIDTH,
  type WalkGeometry,
} from './lanes';

const part = (id: string): WalkPart => ({
  id,
  label: { text: id, tag: null },
});

const hold = (spec: string): WalkHold => {
  const [partId, label] = spec.split('/');
  return { part: partId, label: { text: label, tag: null } };
};

const step = (from: string, to: string, holds: string[] = []): WalkStep => ({
  from,
  to,
  message: { text: `${from} to ${to}`, tag: null },
  note: { text: 'note', tag: null },
  holds: holds.map(hold),
});

const PARTS = [part('a'), part('b'), part('c')];

const differences = (values: number[]): number[] =>
  values.slice(1).map((value, index) => value - values[index]);

// Where the room right of `partId`'s lane ends: the next lane's line, or the
// svg's edge past the last lane.
const roomEnd = (geometry: WalkGeometry, partId: string): number => {
  const index = geometry.lanes.findIndex((lane) => lane.part.id === partId);
  return geometry.lanes[index + 1]?.x ?? geometry.width;
};

describe('layoutWalk', () => {
  it('layoutWalk_PartsAndSteps_EvenLanesAndRows', () => {
    const steps = [
      step('a', 'b'),
      step('b', 'b'),
      step('c', 'a'),
      step('b', 'c'),
    ];

    const geometry = layoutWalk(PARTS, steps);

    expect(geometry.lanes.map((lane) => lane.part)).toEqual(PARTS);
    const laneSteps = differences(geometry.lanes.map((lane) => lane.x));
    expect(laneSteps[0]).toBeGreaterThan(0);
    expect(new Set(laneSteps).size).toBe(1);
    const rowSteps = differences(geometry.messages.map((message) => message.y));
    expect(rowSteps[0]).toBeGreaterThan(0);
    expect(new Set(rowSteps).size).toBe(1);
    expect(geometry.messages[0].y).toBeGreaterThan(geometry.headerHeight);
    expect(geometry.height).toBeGreaterThan(geometry.messages[3].y);

    const laneX = (id: string) =>
      geometry.lanes.find((lane) => lane.part.id === id)!.x;
    for (const message of geometry.messages.filter((each) => !each.isSelf)) {
      const fromX = laneX(message.step.from);
      const toX = laneX(message.step.to);
      expect(message.points).toEqual([
        { x: fromX, y: message.y },
        { x: toX, y: message.y },
      ]);
      expect(message.labelAt).toEqual({ x: (fromX + toX) / 2, y: message.y });
      expect(message.labelAnchor).toBe('middle');
    }
    const backwards = geometry.messages[2];
    expect(backwards.points[0].x).toBeGreaterThan(backwards.points[1].x);

    const self = geometry.messages[1];
    expect(geometry.messages.map((message) => message.isSelf)).toEqual([
      false,
      true,
      false,
      false,
    ]);
    expect(self.points).toHaveLength(4);
    for (const point of self.points) {
      expect(point.x).toBeGreaterThanOrEqual(laneX('b'));
      expect(point.x).toBeLessThanOrEqual(geometry.width);
    }
  });

  it.each([
    { case: 'a middle lane', lane: 'b' },
    { case: 'the last lane', lane: 'c' },
  ])(
    'layoutWalk_SelfStep_LabelRightOfLoopWithinRoomLeft on $case',
    ({ lane }) => {
      const geometry = layoutWalk(PARTS, [step('a', 'b'), step(lane, lane)]);

      const self = geometry.messages[1];
      const loopRight = Math.max(...self.points.map((point) => point.x));
      expect(self.labelAnchor).toBe('start');
      expect(self.labelAt.y).toBe(self.y);
      expect(self.labelAt.x).toBeGreaterThan(loopRight);
      expect(self.labelWidth).toBeGreaterThanOrEqual(
        LANE_WIDTH - SELF_LOOP_WIDTH - SELF_LABEL_GAP,
      );
      expect(self.labelAt.x + self.labelWidth).toBe(roomEnd(geometry, lane));
    },
  );

  it.each([
    {
      case: 'never released',
      holdsByStep: [[], ['a/lock'], [], []],
      spans: [['a', 1, 3, false, 0]],
    },
    {
      case: 'released later',
      holdsByStep: [['b/lock'], [], ['b/lock'], []],
      spans: [['b', 0, 2, true, 0]],
    },
    {
      case: 'nested on one part',
      holdsByStep: [['a/lock'], ['a/token'], [], ['a/lock']],
      spans: [
        ['a', 0, 3, true, 0],
        ['a', 1, 3, false, 1],
      ],
    },
    {
      case: 'same label on another part',
      holdsByStep: [['a/lock'], [], ['c/lock'], []],
      spans: [
        ['a', 0, 3, false, 0],
        ['c', 2, 3, false, 0],
      ],
    },
    {
      case: 'opened at a release step',
      holdsByStep: [['b/lock'], [], ['b/lock', 'b/token'], []],
      spans: [
        ['b', 0, 2, true, 0],
        ['b', 2, 3, false, 1],
      ],
    },
    {
      case: 'opened beside a span still open after a release',
      holdsByStep: [['a/lock'], ['a/token'], ['a/lock'], ['a/key']],
      spans: [
        ['a', 0, 2, true, 0],
        ['a', 1, 3, false, 1],
        ['a', 3, 3, false, 0],
      ],
    },
    {
      case: 'two opened at one step on the last lane',
      holdsByStep: [[], ['c/lock', 'c/token'], [], []],
      spans: [
        ['c', 1, 3, false, 0],
        ['c', 1, 3, false, 1],
      ],
    },
    {
      case: 'release does not reopen',
      holdsByStep: [['b/lock'], ['b/lock'], [], ['b/lock']],
      spans: [
        ['b', 0, 1, true, 0],
        ['b', 3, 3, false, 0],
      ],
    },
    {
      case: 'a bar released at the label step stays out of its label x',
      holdsByStep: [['a/x'], ['a/y'], ['a/x'], ['a/y', 'a/z']],
      spans: [
        ['a', 0, 2, true, 0],
        ['a', 1, 3, true, 1],
        ['a', 3, 3, false, 0],
      ],
    },
  ] satisfies {
    case: string;
    holdsByStep: string[][];
    spans: [string, number, number, boolean, number][];
  }[])('layoutWalk holds $case', ({ holdsByStep, spans }) => {
    const steps = holdsByStep.map((holds) => step('a', 'c', holds));

    const geometry = layoutWalk(PARTS, steps);

    expect(
      geometry.holds.map((span) => [
        span.hold.part,
        span.fromStep,
        span.toStep,
        span.released,
        span.depth,
      ]),
    ).toEqual(spans);
    for (const span of geometry.holds) {
      expect(span.y1).toBe(geometry.messages[span.fromStep].y);
      expect(span.y2).toBe(
        span.released ? geometry.messages[span.toStep].y : geometry.height,
      );
    }
    for (const inner of geometry.holds) {
      for (const outer of geometry.holds) {
        const isNestedInside =
          inner.hold.part === outer.hold.part && inner.depth > outer.depth;
        if (isNestedInside) {
          expect(inner.x).toBeGreaterThan(outer.x);
        }
      }
    }
    for (const span of geometry.holds) {
      const barEndsPastLabelStart = geometry.holds
        .filter(
          (bar) =>
            bar.hold.part === span.hold.part &&
            bar.y1 <= span.y1 &&
            bar.y2 > span.y1,
        )
        .map((bar) => bar.x + HOLD_WIDTH);
      expect(span.labelX).toBe(
        Math.max(...barEndsPastLabelStart) + HOLD_LABEL_GAP,
      );
      expect(span.labelWidth).toBeGreaterThanOrEqual(LANE_WIDTH / 2);
      expect(span.labelX + span.labelWidth).toBe(
        roomEnd(geometry, span.hold.part),
      );
    }
  });
});
