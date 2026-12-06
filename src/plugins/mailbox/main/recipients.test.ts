import { describe, expect, it } from 'vitest';
import {
  type RecipientRow,
  type RecipientsResult,
  resolveRecipients,
} from './recipients';

const ROWS: readonly RecipientRow[] = [
  { rowId: 'row-1', title: 'Form Filter', project: 'app' },
  { rowId: 'row-2', title: 'Form Filter', project: 'game' },
  { rowId: 'row-3', title: 'Messaging Rebuild', project: 'app' },
  { rowId: 'row-4', title: 'Build Doctor', project: 'tools' },
];

describe('resolveRecipients', () => {
  it.each<{
    name: string;
    asked: string[];
    expected: RecipientsResult;
  }>([
    {
      name: 'a row id',
      asked: ['row-4'],
      expected: { ok: true, rowIds: ['row-4'] },
    },
    {
      name: 'an exact title',
      asked: ['Messaging Rebuild'],
      expected: { ok: true, rowIds: ['row-3'] },
    },
    {
      name: 'a title in another case with outer spaces',
      asked: ['  build DOCTOR '],
      expected: { ok: true, rowIds: ['row-4'] },
    },
    {
      name: 'an unknown title',
      asked: ['row-3', 'Nobody'],
      expected: { ok: false, refusal: 'no open session titled "Nobody"' },
    },
    {
      name: 'a title held by two rows in two projects',
      asked: ['form filter'],
      expected: {
        ok: false,
        refusal:
          '"form filter" names 2 open sessions: Form Filter in app (row row-1), Form Filter in game (row row-2); send to a row id instead',
      },
    },
    {
      name: 'the same row by id and by title',
      asked: ['row-3', 'messaging rebuild', 'Build Doctor'],
      expected: { ok: true, rowIds: ['row-3', 'row-4'] },
    },
  ])('$name', ({ asked, expected }) => {
    expect(resolveRecipients(asked, ROWS)).toEqual(expected);
  });
});
