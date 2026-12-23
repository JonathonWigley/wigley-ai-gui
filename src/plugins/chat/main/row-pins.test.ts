import { describe, expect, it } from 'vitest';
import {
  NO_PINS,
  pinsAtCompaction,
  pinsAtStart,
  pinsChangedNote,
} from './row-pins';

const LEAD =
  'Pinned instructions changed since your system prompt was written. A whole block below replaces the block of the same heading. Under `Changed in "…":`, each entry replaces the one with the same record id or opening, or is new. Everything not named still holds.';
const UNKNOWN_LEAD =
  'Your system prompt may hold older pinned instructions. The blocks below are in force now and replace the blocks of the same heading there.';
const GONE =
  'No longer in force: the blocks of your system prompt that open with these lines.';

const DECISIONS = 'Pinned and open decisions (auri-engine)';
const FIRST_RECORD = 'auri-engine/D1 Frames are stored whole, never as deltas.';
const SECOND_RECORD =
  'auri-engine/D2 The renderer owns the clock and nothing else reads it.';
const THIRD_RECORD =
  'auri-engine/Q3 Open: whether a scene may hold two cameras at once.';
const NEW_RECORD = 'auri-engine/D9 The mixer owns the clock.';

const RULES = '# Worker rules';
const RULE_LINES = [
  '- Read the file before you change any line of it.',
  '- Report what blocked you and stop there.',
  '- Run the touched tests and say what they printed.',
  '- Never push without the word of the user.',
];

function block(...lines: string[]): string {
  return lines.join('\n');
}

function changedIn(head: string, ...lines: string[]): string {
  return block(`Changed in "${head}":`, ...lines);
}

function goneUnits(...names: string[]): string {
  return block(
    'No longer in force in this block:',
    ...names.map((name) => `- ${name}`),
  );
}

describe('pinsChangedNote', () => {
  // Breaks if an unchanged block or line is carried again, a gone block or line goes unnamed, a part longer than its
  // block replaces it, or an unknown conversation misses a block.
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
      name: 'a block shorter than its part',
      held: ['rules', 'Standing (a)\nold'],
      current: ['rules', 'Standing (a)\nnew'],
      expected: `${LEAD}\n\nStanding (a)\nnew`,
    },
    {
      name: 'one of two blocks under one heading gone',
      held: ['H\na', 'H\nb'],
      current: ['H\na'],
      expected: `${LEAD}\n\nH\na`,
    },
    {
      name: 'one block gone',
      held: ['rules', 'Standing (a)\nold', 'Standing (a)\nolder'],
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
    {
      name: 'one line of a long rules file changed',
      held: [block(RULES, '', ...RULE_LINES)],
      current: [
        block(RULES, '', ...RULE_LINES.slice(0, 3), '- Push when asked.'),
      ],
      expected: `${LEAD}\n\n${changedIn(RULES, '- Push when asked.')}\n\n${goneUnits('Never push without the word of the user.')}`,
    },
    {
      name: 'a record added and one withdrawn',
      held: [block(DECISIONS, FIRST_RECORD, SECOND_RECORD, THIRD_RECORD)],
      current: [block(DECISIONS, FIRST_RECORD, THIRD_RECORD, NEW_RECORD)],
      expected: `${LEAD}\n\n${changedIn(DECISIONS, NEW_RECORD)}\n\n${goneUnits('auri-engine/D2')}`,
    },
    {
      name: 'a record superseded by a new id',
      held: [block(DECISIONS, FIRST_RECORD, SECOND_RECORD, THIRD_RECORD)],
      current: [
        block(
          DECISIONS,
          FIRST_RECORD,
          SECOND_RECORD.replace('D2', 'D9'),
          THIRD_RECORD,
        ),
      ],
      expected: `${LEAD}\n\n${changedIn(DECISIONS, SECOND_RECORD.replace('D2', 'D9'))}\n\n${goneUnits('auri-engine/D2')}`,
    },
    {
      name: 'the same blocks moved and spaced anew',
      held: [block(RULES, '', ...RULE_LINES), 'Standing (a)\nD1 x'],
      current: [
        'Standing (a)\nD1 x  ',
        block(RULES, '', '', ...RULE_LINES.toReversed(), ''),
      ],
      expected: null,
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
