import { describe, expect, it } from 'vitest';
import {
  loudTexts,
  managerDecisionBlocks,
  type NodeRead,
} from './decision-blocks';

interface Held {
  text?: string;
  notShown?: number;
  unread?: 'failed' | 'no-program';
}

function readOf(held: Held): NodeRead {
  return {
    textOf: () => held.text ?? null,
    notShownOf: () => held.notShown ?? 0,
    isRead: () => held.unread !== 'failed',
    isProgramMissing: () => held.unread === 'no-program',
    isSettled: () => true,
  };
}

const ROOT = { node: 'root', owned: false };
const CHILD = { node: 'child', owned: true };

const STANDING_ROOT = 'Standing instructions (root)\nroot/D1 Ask';
const STANDING_CHILD = 'Standing instructions (child)\nchild/D2 Test';
const BEYOND_ROOT = 'Pinned and open decisions (root)\nroot/D3 Own';
const BEYOND_CHILD = 'Pinned and open decisions (child)\nchild/D4 Name';

function build(
  standing: Readonly<Record<string, Held>>,
  beyond: Readonly<Record<string, Held>>,
) {
  const blocks = managerDecisionBlocks(
    [ROOT, CHILD],
    ({ node }) => readOf(standing[node] ?? {}),
    ({ node }) => readOf(beyond[node] ?? {}),
  );
  return { texts: blocks.map(({ text }) => text), loud: loudTexts(blocks) };
}

describe('managerDecisionBlocks', () => {
  it('managerDecisionBlocks_EveryNode_StandingRootFirstThenDecisions', () => {
    const blocks = [STANDING_ROOT, STANDING_CHILD, BEYOND_ROOT, BEYOND_CHILD];

    const built = build(
      { root: { text: STANDING_ROOT }, child: { text: STANDING_CHILD } },
      { root: { text: BEYOND_ROOT }, child: { text: BEYOND_CHILD } },
    );

    expect(built).toEqual({ texts: blocks, loud: blocks });
  });

  it('managerDecisionBlocks_NoRecordInForce_NoBlock', () => {
    expect(build({}, {})).toEqual({ texts: [], loud: [] });
  });

  it('managerDecisionBlocks_RecordsLeftOut_SaysHowManyAndIsNotLoud', () => {
    const built = build(
      { child: { text: STANDING_CHILD, notShown: 38 } },
      { root: { notShown: 12 } },
    );

    expect(built).toEqual({
      texts: [
        `${STANDING_CHILD}\nNot shown: 38 more in force. Find one with \`decision search child "<words>"\`, or list them all with \`decision show child --kind process\`.`,
        'Pinned and open decisions (root)\nNot shown: 12 more in force. Find one with `decision search root "<words>"`, or list them all with `decision show root --passed-down --not-kind process`.',
      ],
      loud: [STANDING_CHILD],
    });
  });

  it.each<{ given: string; standing: Held; beyond: Held }>([
    { given: 'standing failed', standing: { unread: 'failed' }, beyond: {} },
    { given: 'beyond failed', standing: {}, beyond: { unread: 'failed' } },
    { given: 'no program', standing: {}, beyond: { unread: 'no-program' } },
  ])(
    'managerDecisionBlocks_NeverReadWell_SaysNotReadOnce: $given',
    ({ standing, beyond }) => {
      const built = build({ root: standing }, { root: beyond });

      const line =
        'Not read: run decision show root --own --passed-down --brief';
      expect(built).toEqual({ texts: [line], loud: [line] });
    },
  );
});
