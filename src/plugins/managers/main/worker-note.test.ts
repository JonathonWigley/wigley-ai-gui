import { describe, expect, it } from 'vitest';
import { workerNote } from './worker-note';

describe('workerNote', () => {
  // Breaks if the rules block is lost, or written for a manager that set no rules.
  it.each([
    { given: 'no rules', rules: '', block: '' },
    {
      given: 'rules of two lines',
      rules: 'Run the tests first.\nPost each result.',
      block: '\nRules from "Docs":\nRun the tests first.\nPost each result.',
    },
  ])('workerNote_RulesBlock: $given', ({ rules, block }) => {
    const note = workerNote({ title: 'Docs', rowId: 'row-m', rules });

    const fixedNote = note.slice(0, note.length - block.length);
    expect({
      fixedNote,
      block: note.slice(fixedNote.length),
    }).toEqual({
      fixedNote: expect.stringContaining('"Docs" (row row-m)'),
      block,
    });
    expect(fixedNote).not.toContain('Rules from');
  });

  // Breaks if the note stops telling a worker how a manager sends a look sign-off back, or how to mark one.
  it('workerNote_FormLine: names send_back_round and the look field', () => {
    const note = workerNote({ title: 'Docs', rowId: 'row-m', rules: '' });

    expect(note).toContain('send_back_round');
    expect(note).toContain('outcome "rework"');
    expect(note).toContain('look: { sign_off');
  });
});
