import { describe, expect, it } from 'vitest';
import { escapedSenderName, senderDisplayName } from './sender-name';

describe('sender name', () => {
  it.each([
    {
      given: 'newlines and runs of spaces',
      title: ' fix the\nlogin  bug ',
      label: 'alpha 2',
      expected: 'fix the login bug',
      display: 'fix the login bug',
    },
    {
      given: 'a long title',
      title: 'é'.repeat(100),
      label: 'alpha 2',
      expected: `${'é'.repeat(79)}…`,
      display: `${'é'.repeat(79)}…`,
    },
    {
      given: 'a blank title with a label',
      title: ' \n ',
      label: ' alpha\t2 ',
      expected: 'alpha 2',
      display: 'alpha 2',
    },
    {
      given: 'a blank title and label',
      title: null,
      label: '  ',
      expected: 'row-7',
      display: 'row-7',
    },
    {
      given: 'a title with " and \\',
      title: ' Plan  "auth" C:\\x ',
      label: null,
      expected: 'Plan \\"auth\\" C:\\\\x',
      display: 'Plan "auth" C:\\x',
    },
  ])(
    'senderDisplayName cleans, caps and falls back, and escapedSenderName escapes it: $given',
    ({ title, label, expected, display }) => {
      const name = senderDisplayName(title, label, 'row-7');
      expect(name).toBe(display);
      expect(escapedSenderName(name)).toBe(expected);
    },
  );
});
