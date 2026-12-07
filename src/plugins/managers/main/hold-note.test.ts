import { describe, expect, it } from 'vitest';
import { createHeldPrefix, heldCountText, heldNote } from './hold-note';
import { appNoteBlock } from '../../../shared/app-note';

describe('createHeldPrefix', () => {
  // Breaks if a held manager's turn opens without the hold or its count, or a row with no hold or no manager gets it.
  it.each<{
    given: string;
    isManager: boolean;
    held: number | null;
    text: string | null;
  }>([
    {
      given: 'a held manager',
      isManager: true,
      held: 2,
      text: appNoteBlock('managers', heldNote(2)),
    },
    {
      given: 'a manager held with nothing waiting yet',
      isManager: true,
      held: 0,
      text: appNoteBlock('managers', heldNote(0)),
    },
    {
      given: 'a manager with no hold up',
      isManager: true,
      held: null,
      text: null,
    },
    {
      given: 'a held row that is no manager',
      isManager: false,
      held: 2,
      text: null,
    },
  ])('$given', ({ isManager, held, text }) => {
    const read = createHeldPrefix({
      isManager: () => isManager,
      heldCount: () => held,
    });

    expect(read({ rowId: 'row-m' })?.text ?? null).toBe(text);
  });

  // Breaks if the note stops naming the count or the way out the manager rules give.
  it('heldNote_NamesTheCountAndMoveOn', () => {
    const note = heldNote(1);

    expect(note).toContain(heldCountText(1));
    expect(note).toContain('move_on');
    expect(heldCountText(1)).toBe('1 held message waits');
    expect(heldCountText(3)).toBe('3 held messages wait');
  });
});
