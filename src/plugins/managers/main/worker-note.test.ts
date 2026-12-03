import { describe, expect, it } from 'vitest';
import { workerNote } from './worker-note';

const PINNED = '# Working for a manager\n\nNever close your own session.';

describe('workerNote', () => {
  // Breaks if the pinned rules or the manager's rules block are lost, swap places, or show when there are none.
  it.each([
    {
      given: 'no pinned rules and no rules',
      pinned: null,
      rules: '',
      tail: '',
    },
    {
      given: 'pinned rules and no rules',
      pinned: PINNED,
      rules: '',
      tail: `\n\n${PINNED}`,
    },
    {
      given: 'no pinned rules and rules of two lines',
      pinned: null,
      rules: 'Run the tests first.\nPost each result.',
      tail: '\nRules from "Docs":\nRun the tests first.\nPost each result.',
    },
    {
      given: 'pinned rules, then the rules',
      pinned: PINNED,
      rules: 'Run the tests first.',
      tail: `\n\n${PINNED}\nRules from "Docs":\nRun the tests first.`,
    },
  ])(
    'workerNote_PinnedRulesThenRulesBlock: $given',
    ({ pinned, rules, tail }) => {
      const note = workerNote({ title: 'Docs', rowId: 'm', rules }, pinned);

      const fixedNote = note.slice(0, note.length - tail.length);
      expect({ fixedNote, tail: note.slice(fixedNote.length) }).toEqual({
        fixedNote: expect.stringContaining('"Docs" (row m)'),
        tail,
      });
      expect(fixedNote).not.toMatch(
        /Rules from|Working for a manager|skills\//,
      );
    },
  );
});
