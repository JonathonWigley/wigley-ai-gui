import { describe, expect, it } from 'vitest';
import {
  NO_PINS,
  pinsAtCompaction,
  pinsAtStart,
  pinsChangedNote,
} from './row-pins';

const LEAD =
  'Pinned instructions changed since your system prompt was written. A whole block below replaces the block of the same heading. Under `Changed in "…":`, each entry replaces the one with the same record id or opening, or is new. An entry under `No longer in this block:` was withdrawn or is no longer listed there; a decision that was only unpinned is still in force. Everything not named still holds.';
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
  return block('No longer in this block:', ...names.map((name) => `- ${name}`));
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
    {
      name: 'only the Not shown line of a block changed',
      held: ['Decisions (a)\nNot shown: 3 more'],
      current: ['Decisions (a)\nNot shown: 4 more'],
      expected: null,
    },
    {
      name: 'a Not shown line changed beside another block',
      held: [
        'rules v1',
        block(DECISIONS, FIRST_RECORD, SECOND_RECORD, 'Not shown: 3 more'),
      ],
      current: [
        'rules v2',
        block(DECISIONS, FIRST_RECORD, SECOND_RECORD, 'Not shown: 4 more'),
      ],
      expected: `${LEAD}\n\nrules v2\n\n${changedIn(DECISIONS, 'Not shown: 4 more')}\n\n${GONE}\n- rules v1`,
    },
    {
      name: 'a Not read stand-in gone beside another change',
      held: ['rules', 'Decisions (your nodes)\nNot read: run it.'],
      current: ['rules', 'Decisions (a)\nD1 x'],
      expected: `${LEAD}\n\nDecisions (a)\nD1 x`,
    },
    {
      name: 'a Not read stand-in gone alone',
      held: ['rules', 'Decisions (your nodes)\nNot read: run it.'],
      current: ['rules'],
      expected: null,
    },
    {
      name: 'a block with a record beside its Not read line gone',
      held: ['rules', 'Decisions (a)\nD1 x\nNot read: run it.'],
      current: ['rules'],
      expected: `${LEAD}\n\n${GONE}\n- Decisions (a)`,
    },
    {
      name: 'a Not read line that a Not shown line replaced',
      held: ['Decisions (a)\nNot read: run it.'],
      current: ['Decisions (a)\nNot shown: 1 more'],
      expected: `${LEAD}\n\nDecisions (a)\nNot shown: 1 more`,
    },
    {
      name: 'a block of a Not shown line alone added',
      held: ['rules'],
      current: ['rules', 'Decisions (a)\nNot shown: 1 more'],
      expected: null,
    },
    {
      name: 'a block of a Not shown line alone gone',
      held: ['rules', 'Decisions (a)\nNot shown: 1 more'],
      current: ['rules'],
      expected: null,
    },
    {
      name: 'blocks of a Not shown line alone added and gone beside another change',
      held: ['rules', 'Decisions (a)\nNot shown: 1 more'],
      current: ['rules', 'Decisions (b)\nNot shown: 2 more', 'Cards\nI1 x'],
      expected: `${LEAD}\n\nDecisions (b)\nNot shown: 2 more\n\nCards\nI1 x`,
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
