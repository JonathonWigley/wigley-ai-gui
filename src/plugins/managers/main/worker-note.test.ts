import { describe, expect, it } from 'vitest';
import { workerNote } from './worker-note';

const PINNED = '# Working for a manager\n\nNever close your own session.';

// The note's own short form of the pinned rules, which stands in for them when they were not read.
const FALLBACK = [
  '- Your forms go to "Docs" first. It may answer them or pass them to the user. To send a look back, it recommends the form\'s send-back choice and posts its reasons to you. A look sign-off carries an approving choice that starts "Sign off" and that send-back choice.',
  '- Send your questions, blockers and results to "Docs" with chatroom_post, to: ["Docs"]. Address no other manager.',
  '- A post or message from "Docs" arrives in your chat, also mid-turn. Act on it as your manager\'s instruction.',
  '- Your subagents post only to you. Say so in every subagent prompt.',
].join('\n');

describe('workerNote', () => {
  // Breaks if the pinned rules or the manager's rules block are lost, swap places, or show when there are none, or
  // the note's short form of the pinned rules goes with them or is missing without them.
  it.each([
    {
      given: 'no pinned rules and no rules',
      pinned: null,
      rules: '',
      tail: `\n${FALLBACK}`,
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
      tail: `\n${FALLBACK}\nRules from "Docs":\nRun the tests first.\nPost each result.`,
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

      expect(note).toBe(
        `You are a worker of the manager session "Docs" (row m). These rules hold through clears and compaction:${tail}`,
      );
    },
  );

  // Breaks if a later edit puts back the claim that a manager sends a form back: no manager tool does.
  it('workerNote_FormLine: states what the manager does with a form, without claiming a send back', () => {
    const note = workerNote({ title: 'Docs', rowId: 'row-m', rules: '' }, null);

    expect(note).toContain('send-back choice');
    expect(note).not.toContain('send them back');
  });
});
