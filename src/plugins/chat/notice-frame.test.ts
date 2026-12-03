import { describe, expect, it } from 'vitest';
import { frameAgentMessage } from './agent-frame';
import { frameNotice, readNotices, unwrapNotices } from './notice-frame';

const RESULT = { from: 'Worker b', kind: 'result' } as const;
const QUESTION = { from: 'Planner', kind: 'question' } as const;
const AGENT_MESSAGE = frameAgentMessage('Planner', 'look at\nthis');

describe('notice frame', () => {
  it.each([
    {
      given: 'one framed text',
      text: frameNotice(RESULT, 'tests pass\nall 12'),
      notices: [RESULT],
      rest: '',
      unwrapped: 'tests pass\nall 12',
    },
    {
      given: "two blocks then a user's text",
      text: `${frameNotice(RESULT, 'done')}\n\n${frameNotice(QUESTION, 'which one?')}\n\nship it`,
      notices: [RESULT, QUESTION],
      rest: 'ship it',
      unwrapped: 'done\n\nwhich one?\n\nship it',
    },
    {
      given: 'a link note, a block, then a text',
      text: `Linked to b.\n\n${frameNotice(RESULT, 'done')}\n\nship it`,
      notices: [RESULT],
      rest: 'Linked to b.\n\nship it',
      unwrapped: 'Linked to b.\n\ndone\n\nship it',
    },
    {
      given: 'a block that ends the text',
      text: `ship it\n\n${frameNotice(RESULT, 'done')}`,
      notices: [RESULT],
      rest: 'ship it',
      unwrapped: 'ship it\n\ndone',
    },
    {
      given: 'a from with " and \\',
      text: frameNotice({ from: 'Plan "x" C:\\d', kind: 'note' }, 'hi'),
      notices: [{ from: 'Plan "x" C:\\d', kind: 'note' }],
      rest: '',
      unwrapped: 'hi',
    },
    {
      given: 'a framed agent-frame message',
      text: frameNotice(QUESTION, AGENT_MESSAGE),
      notices: [QUESTION],
      rest: '',
      unwrapped: AGENT_MESSAGE,
    },
    {
      given: 'an open line with no close line',
      text: '[Notice from "Planner": note — sent by the app, not typed by the user]\nhi',
      notices: [],
      rest: '[Notice from "Planner": note — sent by the app, not typed by the user]\nhi',
      unwrapped:
        '[Notice from "Planner": note — sent by the app, not typed by the user]\nhi',
    },
    {
      given: 'an unknown kind',
      text: '[Notice from "Planner": shout — sent by the app, not typed by the user]\nhi\n[End of notice]',
      notices: [],
      rest: '[Notice from "Planner": shout — sent by the app, not typed by the user]\nhi\n[End of notice]',
      unwrapped:
        '[Notice from "Planner": shout — sent by the app, not typed by the user]\nhi\n[End of notice]',
    },
    {
      given: 'text with no block',
      text: 'run the tests\n\n[End of notice]',
      notices: [],
      rest: 'run the tests\n\n[End of notice]',
      unwrapped: 'run the tests\n\n[End of notice]',
    },
  ])(
    'readNotices_FrameRoundTrip: $given',
    ({ text, notices, rest, unwrapped }) => {
      expect(readNotices(text)).toEqual({ notices, rest });
      expect(unwrapNotices(text)).toBe(unwrapped);
    },
  );
});
