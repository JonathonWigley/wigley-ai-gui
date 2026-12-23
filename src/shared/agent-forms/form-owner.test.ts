import { describe, expect, it } from 'vitest';
import { type FormOwner, ownsForm, type PastIdClaims } from './form-owner';
import { claimsOf, NO_CLAIMS } from './form-owner.test-support';

const OWNER: FormOwner = {
  rowId: 'row-1',
  sessionId: 'host-now',
  pastSessionIds: ['host-first', 'host-second'],
};

describe('ownsForm', () => {
  it.each<{
    case: string;
    owner?: FormOwner;
    form: { session_id: string | null; row_id?: string | null };
    claims?: PastIdClaims;
    expected: boolean;
  }>([
    {
      case: 'the present id',
      form: { session_id: 'host-now', row_id: 'row-1' },
      expected: true,
    },
    {
      case: 'a past id',
      form: { session_id: 'host-second', row_id: 'row-1' },
      expected: true,
    },
    {
      case: 'an id the owner never held',
      form: { session_id: 'host-other', row_id: 'row-1' },
      expected: false,
    },
    {
      case: 'a null session_id',
      form: { session_id: null, row_id: 'row-1' },
      expected: false,
    },
    {
      case: 'a null session_id and an owner with none',
      owner: { rowId: 'row-1', sessionId: null },
      form: { session_id: null, row_id: 'row-1' },
      expected: false,
    },
    {
      case: 'a null row_id',
      form: { session_id: 'host-first', row_id: null },
      expected: true,
    },
    {
      case: 'an absent row_id',
      form: { session_id: 'host-first' },
      expected: true,
    },
    {
      case: 'the own row_id, whose row holds the id',
      form: { session_id: 'host-first', row_id: 'row-1' },
      claims: claimsOf('row-1', 'host-first'),
      expected: true,
    },
    {
      case: 'another row that holds the id',
      form: { session_id: 'host-first', row_id: 'row-2' },
      claims: claimsOf('row-2', 'host-first'),
      expected: false,
    },
    {
      case: 'another row that no longer holds the id',
      form: { session_id: 'host-first', row_id: 'row-2' },
      claims: claimsOf('row-2', 'host-second'),
      expected: true,
    },
    {
      case: 'the present id of an owner with no pastSessionIds',
      owner: { rowId: 'row-1', sessionId: 'host-now' },
      form: { session_id: 'host-now', row_id: 'row-1' },
      expected: true,
    },
    {
      case: 'an earlier id of an owner with no pastSessionIds',
      owner: { rowId: 'row-1', sessionId: 'host-now' },
      form: { session_id: 'host-first', row_id: 'row-1' },
      expected: false,
    },
  ])(
    'ownsForm_Table: $case → $expected',
    ({ owner = OWNER, form, claims = NO_CLAIMS, expected }) => {
      expect(ownsForm(owner, form, claims)).toBe(expected);
    },
  );
});
