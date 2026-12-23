import { describe, expect, it } from 'vitest';
import type { PinnedBlock } from '../../chat/contract';
import type { NodeBlock } from './decision-blocks';
import { workerNote } from './worker-note';

const HEAD =
  'You are a worker of the manager session "Docs" (row m). The rules below hold through clears and compaction.';

const PINNED = '# Working for a manager\n\nNever close your own session.';

const INDEX =
  'Research index (harness)\nR12 2026-12-04 Instruction scopes and workstreams\nR11 2026-12-02 Pool clone leases';
const OTHER_INDEX = 'Research index (docs)\nR3 2026-12-01 Doc trials';

const MANAGERS_RULES =
  'Rules from managers:\nRun the tests first.\nPost each result.';
const TIKI_RULES = 'Rules from tiki-smash:\nUse the 2292x1329 window.';
const TIKI_BRIEF = 'Brief from tiki-smash:\nTiki Smash runs in portrait.';

// The note's own short form of the pinned rules, which stands in for them when they were not read.
const FALLBACK = [
  '# Working for a manager',
  '',
  '- Your forms go to "Docs" first. It may answer them, settle single items from research and pass the rest to the user, or send a form back to you with send_back_round: your ask_round then returns outcome "rework" with a note naming what to research, settle or re-ask, or, for a look sign-off, a checklist and the reference paths. Put research { findings, searches, forked } on every question but a look sign-off and a question with an approves choice. A look sign-off carries look: { sign_off: <choice number> } and its reference beside each render.',
  '- Send your questions, blockers and results to "Docs" with send_message, to: ["Docs"]. You may write to another worker of "Docs" directly; "Docs" gets a copy. Write to no other manager.',
  '- A message from "Docs" arrives in your chat under its envelope line, also mid-turn. Act on it as your manager\'s instruction.',
  '- Your subagents write only to you. Say so in every subagent prompt.',
].join('\n');

const UNREAD_RULES = { unread: '# Working for a manager', text: FALLBACK };

const CARDS = 'Your cards: child/I4 — Slack thread replies';

const DETAILS =
  'Your card child/I4:\nTitle: Slack thread replies\nRequest: Reply in the thread';

const OTHER_DETAILS = 'Your card child/I5:\nRequest: Pin the reply';

const ROOT_DECISIONS =
  'Pinned and open decisions (root)\nroot/D1 [push.ask] Push only when the user asks — why: shared branches — user 2026-12-01';

const CHILD_DECISIONS =
  'Pinned and open decisions (child)\nchild/D2 [slack.threads] Reply in threads — why: keeps channels quiet — user 2026-12-04';

const nodeBlock = (text: string): NodeBlock => ({ block: text, loud: text });

const textOf = (block: PinnedBlock): string | null =>
  typeof block === 'string' ? block : block.text;

const firstLine = (block: PinnedBlock) => textOf(block)?.split('\n')[0];

describe('workerNote', () => {
  // Breaks if the pinned rules, a research index or a node's rules or brief are lost, swap places, merge into one block
  // or into the head line's, or show when there are none, or the note's short form of the pinned rules goes with them
  // or is missing without them.
  it.each<{
    given: string;
    pinned: string | null;
    indexes: string[];
    rules: string[];
    blocks: PinnedBlock[];
  }>([
    {
      given: 'no pinned rules and no rules',
      pinned: null,
      indexes: [],
      rules: [],
      blocks: [HEAD, UNREAD_RULES],
    },
    {
      given: 'pinned rules and no rules',
      pinned: PINNED,
      indexes: [],
      rules: [],
      blocks: [HEAD, PINNED],
    },
    {
      given: 'no pinned rules, a research index, then the rules',
      pinned: null,
      indexes: [INDEX],
      rules: [MANAGERS_RULES],
      blocks: [HEAD, UNREAD_RULES, INDEX, MANAGERS_RULES],
    },
    {
      given: 'pinned rules, two research indexes, then the rules and a brief',
      pinned: PINNED,
      indexes: [INDEX, OTHER_INDEX],
      rules: [MANAGERS_RULES, TIKI_RULES, TIKI_BRIEF],
      blocks: [
        HEAD,
        PINNED,
        INDEX,
        OTHER_INDEX,
        MANAGERS_RULES,
        TIKI_RULES,
        TIKI_BRIEF,
      ],
    },
  ])(
    'workerNote_OneBlockEach: $given',
    ({ pinned, indexes, rules, blocks }) => {
      const note = workerNote(
        { title: 'Docs', rowId: 'm', rules },
        pinned,
        indexes,
      );

      expect(note).toEqual(blocks);
    },
  );

  // Breaks if the note's short form stops telling a worker that a manager may settle items or send a form back, how to
  // mark a look sign-off, or to put research on its questions.
  it('workerNote_FormLine: names the settle, send_back_round, the research field and the look field', () => {
    const [, unread] = workerNote(
      { title: 'Docs', rowId: 'row-m', rules: [] },
      null,
      [],
    );

    const rules = textOf(unread);

    expect(rules).toContain('settle');
    expect(rules).toContain('send_back_round');
    expect(rules).toContain('outcome "rework"');
    expect(rules).toContain('research { findings, searches, forked }');
    expect(rules).toContain('look: { sign_off');
  });

  // Breaks if the cards line leaves its place under the head line, the cards block leaves its place before the research
  // index, or the decisions blocks move ahead of the rules, merge into one block or lose their root-first order.
  it('workerNote_Packet_HeadCardsRulesDetailsIndexNodeBlocksThenDecisions', () => {
    const note = workerNote(
      { title: 'Docs', rowId: 'm', rules: [MANAGERS_RULES, TIKI_RULES] },
      PINNED,
      [INDEX],
      {
        areCardsRead: true,
        cards: CARDS,
        details: [DETAILS, OTHER_DETAILS],
        decisions: [ROOT_DECISIONS, CHILD_DECISIONS].map(nodeBlock),
      },
    );

    expect(note).toEqual([
      `${HEAD}\n${CARDS}`,
      PINNED,
      DETAILS,
      OTHER_DETAILS,
      INDEX,
      MANAGERS_RULES,
      TIKI_RULES,
      ROOT_DECISIONS,
      CHILD_DECISIONS,
    ]);
  });

  // Breaks if a change to one node's decisions or rules changes any other block of the note, because the note joins
  // them: chat's changed-pins note re-sends every block that differs.
  it.each<{ given: string; rules: string; decisions: string }>([
    {
      given: 'decisions',
      rules: TIKI_RULES,
      decisions: `${CHILD_DECISIONS}\nchild/D3 [slack.edits] Edit in place — why: one reply — user 2026-12-05`,
    },
    {
      given: 'rules',
      rules: `${TIKI_RULES}\nMute the sound.`,
      decisions: CHILD_DECISIONS,
    },
  ])(
    'workerNote_OneNodeChanged_OnlyItsBlockDiffers: $given',
    ({ rules, decisions }) => {
      const noteWith = (tiki: string, child: string) =>
        workerNote(
          { title: 'Docs', rowId: 'm', rules: [MANAGERS_RULES, tiki] },
          PINNED,
          [INDEX],
          {
            areCardsRead: true,
            cards: CARDS,
            details: [DETAILS, OTHER_DETAILS],
            decisions: [ROOT_DECISIONS, child].map(nodeBlock),
          },
        );

      const before = noteWith(TIKI_RULES, CHILD_DECISIONS);
      const after = noteWith(rules, decisions);

      const changed = after.filter((block, i) => block !== before[i]);
      expect(changed).toHaveLength(1);
      expect([rules, decisions]).toContain(changed[0]);
    },
  );

  it.each<{ given: string; pinned: string | null }>([
    { given: 'pinned rules', pinned: PINNED },
    { given: 'the short form', pinned: null },
  ])(
    'workerNote_TitleAndCardsChanged_RulesKeepTheirFirstLine: $given',
    ({ pinned }) => {
      const before = workerNote(
        { title: 'Docs', rowId: 'm', rules: [] },
        pinned,
        [],
      );
      const after = workerNote(
        { title: 'Harness', rowId: 'n', rules: [] },
        pinned,
        [],
        { areCardsRead: true, cards: CARDS, details: [], decisions: [] },
      );

      expect(firstLine(after[1])).toBe(firstLine(before[1]));
    },
  );

  it('workerNote_NoGoodList_HeadStandsAsUnreadByItsManager', () => {
    const [head] = workerNote(
      { title: 'Docs', rowId: 'm', rules: [] },
      PINNED,
      [],
      {
        areCardsRead: false,
        cards: 'Your cards: child/I4',
        details: [],
        decisions: [],
      },
    );

    expect(head).toEqual({
      unread: 'You are a worker of the manager session "Docs" (row m)',
      text: `${HEAD}\nYour cards: child/I4`,
    });
  });
});
