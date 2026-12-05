import { describe, expect, it } from 'vitest';
import { workerNote } from './worker-note';

const PINNED = '# Working for a manager\n\nNever close your own session.';

const INDEX =
  'Research index (harness)\nR12 2026-12-04 Instruction scopes and workstreams\nR11 2026-12-02 Pool clone leases';

// The note's own short form of the pinned rules, which stands in for them when they were not read.
const FALLBACK = [
  '- Your forms go to "Docs" first. It may answer them, settle single items from research as Decided notices and pass the rest to the user, or send a form back to you with send_back_round: your ask_round then returns outcome "rework" with a note naming what to research, settle or re-ask, or, for a look sign-off, a checklist and the reference paths. Put research { findings, searches, forked } on every question but a look sign-off and a question with an approves choice. A look sign-off carries look: { sign_off: <choice number> } and its reference beside each render.',
  '- Send your questions, blockers and results to "Docs" with send_message, to: ["Docs"]. You may write to another worker of "Docs" directly; "Docs" gets a copy. Write to no other manager.',
  '- A message from "Docs" arrives in your chat under its envelope line, also mid-turn. Act on it as your manager\'s instruction.',
  '- Your subagents write only to you. Say so in every subagent prompt.',
].join('\n');

describe('workerNote', () => {
  // Breaks if the pinned rules, the research index or the manager's rules block are lost, swap places, lose or gain a
  // blank line between them, or show when there are none, or the note's short form of the pinned rules goes with them
  // or is missing without them.
  it.each<{
    given: string;
    pinned: string | null;
    index: string | null;
    rules: string;
    tail: string;
  }>([
    {
      given: 'no pinned rules and no rules',
      pinned: null,
      index: null,
      rules: '',
      tail: `\n${FALLBACK}`,
    },
    {
      given: 'pinned rules and no rules',
      pinned: PINNED,
      index: null,
      rules: '',
      tail: `\n\n${PINNED}`,
    },
    {
      given: 'no pinned rules and rules of two lines',
      pinned: null,
      index: null,
      rules: 'Run the tests first.\nPost each result.',
      tail: `\n${FALLBACK}\nRules from "Docs":\nRun the tests first.\nPost each result.`,
    },
    {
      given: 'pinned rules, then the rules',
      pinned: PINNED,
      index: null,
      rules: 'Run the tests first.',
      tail: `\n\n${PINNED}\nRules from "Docs":\nRun the tests first.`,
    },
    {
      given: 'pinned rules, then the research index',
      pinned: PINNED,
      index: INDEX,
      rules: '',
      tail: `\n\n${PINNED}\n\n${INDEX}`,
    },
    {
      given: 'pinned rules, the research index, then the rules',
      pinned: PINNED,
      index: INDEX,
      rules: 'Run the tests first.',
      tail: `\n\n${PINNED}\n\n${INDEX}\nRules from "Docs":\nRun the tests first.`,
    },
    {
      given: 'no pinned rules, the research index, then the rules',
      pinned: null,
      index: INDEX,
      rules: 'Run the tests first.',
      tail: `\n${FALLBACK}\n\n${INDEX}\nRules from "Docs":\nRun the tests first.`,
    },
  ])(
    'workerNote_PinnedRulesThenRulesBlock: $given',
    ({ pinned, index, rules, tail }) => {
      const note = workerNote(
        { title: 'Docs', rowId: 'm', rules },
        pinned,
        index,
      );

      expect(note).toBe(
        `You are a worker of the manager session "Docs" (row m). These rules hold through clears and compaction:${tail}`,
      );
    },
  );

  // Breaks if the note's short form stops telling a worker that a manager may settle items or send a form back, how to
  // mark a look sign-off, or to put research on its questions.
  it('workerNote_FormLine: names the settle, send_back_round, the research field and the look field', () => {
    const note = workerNote(
      { title: 'Docs', rowId: 'row-m', rules: '' },
      null,
      null,
    );

    expect(note).toContain('settle');
    expect(note).toContain('send_back_round');
    expect(note).toContain('outcome "rework"');
    expect(note).toContain('research { findings, searches, forked }');
    expect(note).toContain('look: { sign_off');
  });
});
