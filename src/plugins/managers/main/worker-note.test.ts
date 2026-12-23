import { describe, expect, it } from 'vitest';
import { workerNote } from './worker-note';

const HEAD =
  'You are a worker of the manager session "Docs" (row m). These rules hold through clears and compaction:';

const PINNED = '# Working for a manager\n\nNever close your own session.';

const INDEX =
  'Research index (harness)\nR12 2026-12-04 Instruction scopes and workstreams\nR11 2026-12-02 Pool clone leases';

// The worker rules of two nodes, composed root first as the app pins them.
const RULES =
  'Rules from managers:\nRun the tests first.\nPost each result.\n\nRules from tiki-smash:\nUse the 2292x1329 window.';

// The note's own short form of the pinned rules, which stands in for them when they were not read.
const FALLBACK = [
  '- Your forms go to "Docs" first. It may answer them, settle single items from research and pass the rest to the user, or send a form back to you with send_back_round: your ask_round then returns outcome "rework" with a note naming what to research, settle or re-ask, or, for a look sign-off, a checklist and the reference paths. Put research { findings, searches, forked } on every question but a look sign-off and a question with an approves choice. A look sign-off carries look: { sign_off: <choice number> } and its reference beside each render.',
  '- Send your questions, blockers and results to "Docs" with send_message, to: ["Docs"]. You may write to another worker of "Docs" directly; "Docs" gets a copy. Write to no other manager.',
  '- A message from "Docs" arrives in your chat under its envelope line, also mid-turn. Act on it as your manager\'s instruction.',
  '- Your subagents write only to you. Say so in every subagent prompt.',
].join('\n');

const CARDS = 'Your cards: child/I4 — Slack thread replies';

const DETAILS =
  'Your cards in full:\nchild/I4 — Slack thread replies\nRequest: Reply in the thread';

const ROOT_DECISIONS =
  'Decisions in force (root):\nroot/D1 [push.ask] Push only when the user asks — why: shared branches — user 2026-12-01';

const CHILD_DECISIONS =
  'Decisions in force (child):\nchild/D2 [slack.threads] Reply in threads — why: keeps channels quiet — user 2026-12-04';

describe('workerNote', () => {
  // Breaks if the pinned rules, the research index or the worker rules are lost, swap places, merge into one block or
  // split from the head line, lose or gain a blank line, gain a heading of the note's own, or show when there are none,
  // or the note's short form of the pinned rules goes with them or is missing without them.
  it.each<{
    given: string;
    pinned: string | null;
    index: string | null;
    rules: string;
    blocks: string[];
  }>([
    {
      given: 'no pinned rules and no rules',
      pinned: null,
      index: null,
      rules: '',
      blocks: [`${HEAD}\n${FALLBACK}`],
    },
    {
      given: 'pinned rules and no rules',
      pinned: PINNED,
      index: null,
      rules: '',
      blocks: [`${HEAD}\n\n${PINNED}`],
    },
    {
      given: 'no pinned rules and the rules of two nodes',
      pinned: null,
      index: null,
      rules: RULES,
      blocks: [`${HEAD}\n${FALLBACK}`, RULES],
    },
    {
      given: 'pinned rules, then the rules',
      pinned: PINNED,
      index: null,
      rules: RULES,
      blocks: [`${HEAD}\n\n${PINNED}`, RULES],
    },
    {
      given: 'pinned rules, then the research index',
      pinned: PINNED,
      index: INDEX,
      rules: '',
      blocks: [`${HEAD}\n\n${PINNED}`, INDEX],
    },
    {
      given: 'pinned rules, the research index, then the rules',
      pinned: PINNED,
      index: INDEX,
      rules: RULES,
      blocks: [`${HEAD}\n\n${PINNED}`, INDEX, RULES],
    },
    {
      given: 'no pinned rules, the research index, then the rules',
      pinned: null,
      index: INDEX,
      rules: RULES,
      blocks: [`${HEAD}\n${FALLBACK}`, INDEX, RULES],
    },
  ])(
    'workerNote_PinnedRulesThenRulesBlock: $given',
    ({ pinned, index, rules, blocks }) => {
      const note = workerNote(
        { title: 'Docs', rowId: 'm', rules },
        pinned,
        index,
      );

      expect(note).toEqual(blocks);
    },
  );

  // Breaks if the note's short form stops telling a worker that a manager may settle items or send a form back, how to
  // mark a look sign-off, or to put research on its questions.
  it('workerNote_FormLine: names the settle, send_back_round, the research field and the look field', () => {
    const [head] = workerNote(
      { title: 'Docs', rowId: 'row-m', rules: '' },
      null,
      null,
    );

    expect(head).toContain('settle');
    expect(head).toContain('send_back_round');
    expect(head).toContain('outcome "rework"');
    expect(head).toContain('research { findings, searches, forked }');
    expect(head).toContain('look: { sign_off');
  });

  // Breaks if the cards line leaves its place under the head line, the cards block leaves its place between the first
  // block and the research index, a node's Brief from block leaves its Rules from
  // block, the decisions blocks move ahead of the rules, merge into one block or lose their root-first order.
  it('workerNote_Packet_HeadCardsRulesDetailsIndexNodeBlocksThenDecisions', () => {
    const nodeBlocks =
      'Rules from managers:\nRun the tests first.\n\nRules from hermes:\nReply in the thread.\n\nBrief from hermes:\nHermes runs on the shared host.';

    const note = workerNote(
      { title: 'Docs', rowId: 'm', rules: nodeBlocks },
      PINNED,
      INDEX,
      {
        cards: CARDS,
        details: DETAILS,
        decisions: [ROOT_DECISIONS, CHILD_DECISIONS],
      },
    );

    expect(note).toEqual([
      `${HEAD}\n${CARDS}\n\n${PINNED}`,
      DETAILS,
      INDEX,
      nodeBlocks,
      ROOT_DECISIONS,
      CHILD_DECISIONS,
    ]);
  });

  // Breaks if a change to one node's decisions changes any other block of the note, because the note joins its
  // decisions blocks to each other or to the head: chat's changed-pins note re-sends every block that differs.
  it('workerNote_ChildDecisionsChanged_OnlyTheChildBlockDiffers', () => {
    const changedChild = `${CHILD_DECISIONS}\nchild/D3 [slack.edits] Edit in place — why: one reply — user 2026-12-05`;
    const noteWith = (child: string) =>
      workerNote({ title: 'Docs', rowId: 'm', rules: RULES }, PINNED, INDEX, {
        cards: CARDS,
        details: DETAILS,
        decisions: [ROOT_DECISIONS, child],
      });

    const before = noteWith(CHILD_DECISIONS);
    const after = noteWith(changedChild);

    expect(after.filter((block, i) => block !== before[i])).toEqual([
      changedChild,
    ]);
  });
});
