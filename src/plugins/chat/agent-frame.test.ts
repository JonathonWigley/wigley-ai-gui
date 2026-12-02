import { describe, expect, it } from 'vitest';
import {
  escapedSenderName,
  frameAgentMessage,
  readAgentFrame,
  senderDisplayName,
} from './agent-frame';

const FRAME_OPENING = '[Message from the agent in session "Planner"';

describe('agent frame', () => {
  it.each([
    { given: 'a plain name', title: 'Planner', text: 'go', from: 'Planner' },
    {
      given: 'a name with "',
      title: 'Plan "auth"',
      text: 'a\nb',
      from: 'Plan "auth"',
    },
    {
      given: 'a name with \\"',
      title: 'C:\\dir\\"x"',
      text: 'go',
      from: 'C:\\dir\\"x"',
    },
    {
      given: 'a multi-line body',
      title: 'Planner',
      text: 'one\ntwo\n\nthree',
      from: 'Planner',
    },
    {
      given: 'an empty-line body',
      title: 'Planner',
      text: '',
      from: 'Planner',
    },
  ])(
    'readAgentFrame reads back what frameAgentMessage writes: $given',
    ({ title, text, from }) => {
      const framed = frameAgentMessage(
        escapedSenderName(senderDisplayName(title, null, 'row-1')),
        text,
      );

      expect(readAgentFrame(framed)).toEqual({ from, body: text });
    },
  );

  it.each([
    { given: 'plain text', text: 'run the tests\nplease' },
    {
      given: "the frame's opening words without the closing ]",
      text: `${FRAME_OPENING} — not typed by the user\ngo`,
    },
    {
      given: 'the frame on a second line',
      text: `hi\n${FRAME_OPENING} — not typed by the user]\ngo`,
    },
    {
      given: 'a frame line with no newline',
      text: `${FRAME_OPENING} — not typed by the user]`,
    },
  ])(
    'readAgentFrame returns null for text that is not a frame: $given',
    ({ text }) => {
      expect(readAgentFrame(text)).toBeNull();
    },
  );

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
