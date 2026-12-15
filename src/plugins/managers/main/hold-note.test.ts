import { describe, expect, it } from 'vitest';
import type { SessionInfo } from '../../sessions/contract';
import {
  createHeldPrefix,
  createHoldReminder,
  heldCountText,
  heldNote,
  holdReminderText,
} from './hold-note';
import { appNoteBlock } from '../../../shared/app-note';

describe('createHoldReminder', () => {
  // Breaks if a held manager's reply that hides the hold goes through, a reply naming it is sent back, or a row with
  // no hold, no manager, no reply or no stop is reminded.
  it.each<{
    given: string;
    reply?: string;
    held?: number | null;
    isManager?: boolean;
    mode?: string;
    text: string | null;
  }>([
    {
      given: 'a held manager whose reply says nothing waits',
      reply: 'Nothing needs you right now.',
      text: holdReminderText(2),
    },
    {
      given: 'a held manager whose reply names the held messages',
      reply: 'Fixed the brief.\n\n2 held messages wait.',
      text: null,
    },
    {
      given: 'a held manager whose reply says Held in another case',
      reply: 'HELD items are waiting.',
      text: null,
    },
    {
      given: 'a manager with no hold up',
      reply: 'Nothing needs you right now.',
      held: null,
      text: null,
    },
    {
      given: 'a held row that is no manager',
      reply: 'Done.',
      isManager: false,
      text: null,
    },
    {
      given: 'a held manager with nothing waiting yet',
      reply: 'Nothing needs you right now.',
      held: 0,
      text: null,
    },
    {
      given: "a held manager's stop that carries no reply",
      text: null,
    },
    {
      given: 'a request whose mode is not stop',
      reply: 'Done.',
      mode: 'other',
      text: null,
    },
  ])('holdReminder_AnswersAHeldStop: $given', async (row) => {
    const handler = createHoldReminder({
      isManager: () => row.isManager ?? true,
      heldCount: () => (row.held === undefined ? 2 : row.held),
    });

    const answer = await handler(
      { id: 'row-m', info: {} as SessionInfo },
      { mode: row.mode ?? 'stop', reply: row.reply },
    );

    expect(answer).toEqual(
      row.text === null ? { remind: false } : { remind: true, text: row.text },
    );
  });
});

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
