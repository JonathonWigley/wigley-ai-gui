import { describe, expect, it } from 'vitest';
import {
  NO_PINS,
  pinsAtCompaction,
  pinsAtStart,
  pinsChangedNote,
} from './row-pins';

const LEAD =
  'Pinned instructions changed since your system prompt was written. Each block below is in force now and replaces the block of the same heading in your system prompt.';
const UNKNOWN_LEAD =
  'Your system prompt may hold older pinned instructions. The blocks below are in force now and replace the blocks of the same heading there.';
const GONE =
  'No longer in force: the blocks of your system prompt that open with these lines.';

describe('pinsChangedNote', () => {
  // Breaks if an unchanged block is carried again, a gone block goes unnamed or is named past its first line, or an
  // unknown conversation misses a block.
  it.each<{
    name: string;
    held: string[] | null;
    current: string[];
    expected: string | null;
  }>([
    {
      name: 'the same blocks',
      held: ['rules', 'standing'],
      current: ['rules', 'standing'],
      expected: null,
    },
    {
      name: 'one block changed',
      held: ['rules', 'Standing (a)\nold'],
      current: ['rules', 'Standing (a)\nnew'],
      expected: `${LEAD}\n\nStanding (a)\nnew`,
    },
    {
      name: 'one of two blocks under one heading gone',
      held: ['H\na', 'H\nb'],
      current: ['H\na'],
      expected: null,
    },
    {
      name: 'one block gone',
      held: ['rules', 'Standing (a)\nold'],
      current: ['rules'],
      expected: `${LEAD}\n\n${GONE}\n- Standing (a)`,
    },
    {
      name: 'one block added',
      held: ['rules'],
      current: ['rules', 'Research index (a)\nR1'],
      expected: `${LEAD}\n\nResearch index (a)\nR1`,
    },
    {
      name: 'an unknown conversation',
      held: null,
      current: ['rules', 'standing'],
      expected: `${UNKNOWN_LEAD}\n\nrules\n\nstanding`,
    },
  ])('pinsChangedNote: $name', ({ held, current, expected }) => {
    expect(pinsChangedNote(held, current)).toBe(expected);
  });
});

describe('row pins', () => {
  // Breaks if a resume trusts the conversation to hold the blocks it passed, a new conversation is left due, or a
  // compaction forgets the blocks it wrote into the system prompt.
  it('pinsAtStartAndCompaction_TrackWhatTheConversationHolds', () => {
    const fresh = pinsAtStart(NO_PINS, ['v1'], false);
    const resumed = pinsAtStart(fresh, ['v2'], true);

    expect({
      fresh,
      resumed,
      compacted: pinsAtCompaction(resumed),
    }).toEqual({
      fresh: { held: ['v1'], launch: ['v1'], due: false },
      resumed: { held: ['v1'], launch: ['v2'], due: true },
      compacted: { held: ['v2'], launch: ['v2'], due: true },
    });
  });
});
