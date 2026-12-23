import { describe, expect, it } from 'vitest';
import type { PinnedBlock } from '../../chat/contract';
import {
  loudTexts,
  managerDecisionBlocks,
  type NodeRead,
} from './decision-blocks';

interface Held {
  text?: string;
  notShown?: number;
  unread?: 'failed' | 'no-program' | 'reading';
}

function readOf(held: Held): NodeRead {
  return {
    textOf: () => held.text ?? null,
    notShownOf: () => held.notShown ?? 0,
    isRead: () => held.unread !== 'failed' && held.unread !== 'reading',
    isProgramMissing: () => held.unread === 'no-program',
    isSettled: () => held.unread !== 'reading',
  };
}

const ROOT = { node: 'root', owned: false };
const CHILD = { node: 'child', owned: true };

const STANDING_ROOT = 'Standing instructions (root)\nroot/D1 Ask';
const STANDING_CHILD = 'Standing instructions (child)\nchild/D2 Test';
const BEYOND_ROOT = 'Pinned and open decisions (root)\nroot/D3 Own';
const BEYOND_CHILD = 'Pinned and open decisions (child)\nchild/D4 Name';

const NOT_READ_ROOT =
  'Not read: run decision show root --own --passed-down --brief';
const UNREAD_BEYOND_ROOT: PinnedBlock = {
  unread: 'Pinned and open decisions (root)',
  text: `Pinned and open decisions (root)\n${NOT_READ_ROOT}`,
};

function build(
  standing: Readonly<Record<string, Held>>,
  beyond: Readonly<Record<string, Held>>,
) {
  const blocks = managerDecisionBlocks(
    [ROOT, CHILD],
    ({ node }) => readOf(standing[node] ?? {}),
    ({ node }) => readOf(beyond[node] ?? {}),
  );
  return { texts: blocks.map(({ block }) => block), loud: loudTexts(blocks) };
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

  it.each<{
    given: string;
    standing: Held;
    beyond: Held;
    texts: PinnedBlock[];
  }>([
    {
      given: 'standing failed',
      standing: { unread: 'failed' },
      beyond: {},
      texts: [
        {
          unread: 'Standing instructions (root)',
          text: `Standing instructions (root)\n${NOT_READ_ROOT}`,
        },
      ],
    },
    {
      given: 'beyond failed',
      standing: { text: STANDING_ROOT },
      beyond: { unread: 'failed' },
      texts: [STANDING_ROOT, UNREAD_BEYOND_ROOT],
    },
    {
      given: 'no program for either',
      standing: { unread: 'no-program' },
      beyond: { unread: 'no-program' },
      texts: [
        { unread: 'Standing instructions (root)', text: null },
        UNREAD_BEYOND_ROOT,
      ],
    },
    {
      given: 'both in flight',
      standing: { unread: 'reading' },
      beyond: { unread: 'reading' },
      texts: [
        { unread: 'Standing instructions (root)', text: null },
        { unread: 'Pinned and open decisions (root)', text: null },
      ],
    },
    {
      given: 'standing failed, beyond in flight',
      standing: { unread: 'failed' },
      beyond: { unread: 'reading' },
      texts: [
        {
          unread: 'Standing instructions (root)',
          text: `Standing instructions (root)\n${NOT_READ_ROOT}`,
        },
        { unread: 'Pinned and open decisions (root)', text: null },
      ],
    },
  ])(
    'managerDecisionBlocks_NoGoodRead_UnreadUnderItsHeadingAndLoudAsUnread: $given',
    ({ standing, beyond, texts }) => {
      const built = build({ root: standing }, { root: beyond });

      expect(built).toEqual({
        texts,
        loud: texts.map((block) =>
          typeof block === 'string' ? block : `Not read: ${block.unread}`,
        ),
      });
    },
  );
});
