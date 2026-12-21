import { describe, expect, it } from 'vitest';
import type { ProcessResult } from '../../../contracts/processes';
import { FakeProcesses } from '../../../shared/fake-processes';
import {
  type CardLabel,
  cardsLine,
  createWorkerDecisions,
  type DomainDecisions,
  decisionsBlocks,
} from './worker-decisions';

const settled = () => new Promise((settle) => setImmediate(settle));

// managers/D54 is in force at both domains: software-factory-work inherits it.
const SHARED =
  'managers/D54 [app.changes-owner] The app owns its changes — why: one owner — user 2026-12-01';
const FACTORY_OWN =
  'software-factory-work/D8 [factory.gate] Gate every change — why: review first — user 2026-12-02';
const MANAGERS_OWN =
  'managers/D60 [workers.cards] Name the cards — why: tracking — user 2026-12-03';

const REQUEST = `Build the packet that ${'carries the cards and decisions '.repeat(4)}`;

const SHOW_ARGS = ['show', 'managers', '--brief', '--qualified'];

function ok(stdout: string): ProcessResult {
  return { code: 0, stdout, stderr: '', timedOut: false };
}

function exited(code: number, stderr: string): ProcessResult {
  return { code, stdout: '', stderr, timedOut: false };
}

describe('cardsLine', () => {
  // Breaks if a title loses to the request, an untitled card shows its whole request or cuts it by UTF-16 units, the
  // cards lose their order or separator, or a worker with no cards gets a line.
  it.each<{ case: string; cards: CardLabel[]; line: string | null }>([
    {
      case: 'titled',
      cards: [
        {
          id: 'software-factory-work/I8',
          title: 'Worker start packet',
          text: REQUEST,
        },
      ],
      line: 'Your cards: software-factory-work/I8 — Worker start packet',
    },
    {
      case: 'untitled, the request cut to 80 code points',
      cards: [{ id: 'managers/I3', title: null, text: REQUEST }],
      line: `Your cards: managers/I3 — ${REQUEST.slice(0, 80)}`,
    },
    {
      case: 'untitled, the cut counting code points',
      cards: [{ id: 'managers/I3', title: null, text: '🙂'.repeat(100) }],
      line: `Your cards: managers/I3 — ${'🙂'.repeat(80)}`,
    },
    {
      case: 'two cards, in order',
      cards: [
        {
          id: 'software-factory-work/I8',
          title: 'Worker start packet',
          text: '',
        },
        { id: 'managers/I3', title: 'Brief merge', text: '' },
      ],
      line: 'Your cards: software-factory-work/I8 — Worker start packet; managers/I3 — Brief merge',
    },
    { case: 'none', cards: [], line: null },
  ])('cardsLine_Labels ($case)', ({ cards, line }) => {
    expect(cardsLine(cards)).toBe(line);
  });
});

describe('decisionsBlocks', () => {
  // Breaks if a record shared by two domains prints twice or in the later block, a block left empty keeps its heading,
  // a domain with no good read loses its Not read line, or the blocks lose their order or blank line.
  it.each<{ case: string; reads: DomainDecisions[]; blocks: string | null }>([
    {
      case: 'one domain',
      reads: [{ domain: 'managers', lines: [SHARED, MANAGERS_OWN] }],
      blocks: `Decisions in force (managers):\n${SHARED}\n${MANAGERS_OWN}`,
    },
    {
      case: 'a shared record printed once, in the first block',
      reads: [
        { domain: 'software-factory-work', lines: [FACTORY_OWN, SHARED] },
        { domain: 'managers', lines: [SHARED, MANAGERS_OWN] },
      ],
      blocks: `Decisions in force (software-factory-work):\n${FACTORY_OWN}\n${SHARED}\n\nDecisions in force (managers):\n${MANAGERS_OWN}`,
    },
    {
      case: 'a block left with no lines dropped',
      reads: [
        { domain: 'software-factory-work', lines: [SHARED] },
        { domain: 'managers', lines: [SHARED] },
      ],
      blocks: `Decisions in force (software-factory-work):\n${SHARED}`,
    },
    {
      case: 'no good read ever',
      reads: [
        { domain: 'software-factory-work', lines: [FACTORY_OWN] },
        { domain: 'managers', lines: null },
      ],
      blocks: `Decisions in force (software-factory-work):\n${FACTORY_OWN}\n\nNot read: run decision show managers --brief`,
    },
    { case: 'no reads', reads: [], blocks: null },
  ])('decisionsBlocks_DedupedInOrder ($case)', ({ reads, blocks }) => {
    expect(decisionsBlocks(reads)).toBe(blocks);
  });
});

describe('createWorkerDecisions', () => {
  // Each entry is one `refresh(['managers'])` answered by that result, or by no `decision` program for null; a row's
  // `hermes` read then runs `ensure(['hermes'])` with the program found, answered by that result.
  // Breaks if a failed read drops the last good lines, a domain never read well shows a block of lines, a missing
  // program is taken for an unknown domain, a later domain's lookup finding the program makes a domain read while it
  // was missing unknown, or an unknown domain shows a Not read line.
  it.each<{
    case: string;
    reads: (ProcessResult | null)[];
    hermes?: ProcessResult;
    read: DomainDecisions | null;
  }>([
    {
      case: 'a good read',
      reads: [ok(`${SHARED}\n${MANAGERS_OWN}\n`)],
      read: { domain: 'managers', lines: [SHARED, MANAGERS_OWN] },
    },
    {
      case: 'a failed read after a good one keeps the lines',
      reads: [ok(`${MANAGERS_OWN}\n`), exited(1, 'ValueError: bad line\n')],
      read: { domain: 'managers', lines: [MANAGERS_OWN] },
    },
    {
      case: 'only failed reads',
      reads: [exited(1, 'ValueError: bad line\n')],
      read: { domain: 'managers', lines: null },
    },
    {
      case: 'no decision program',
      reads: [null],
      read: { domain: 'managers', lines: null },
    },
    {
      case: 'no decision program, then another domain read with it',
      reads: [null],
      hermes: ok(`${FACTORY_OWN}\n`),
      read: { domain: 'managers', lines: null },
    },
    {
      case: 'an unknown domain',
      reads: [exited(2, "decision: unknown domain 'managers'\n")],
      read: null,
    },
    {
      case: 'a known domain with no records',
      reads: [ok('')],
      read: { domain: 'managers', lines: [] },
    },
  ])(
    'createWorkerDecisions_ReadOf ($case)',
    async ({ reads, hermes, read }) => {
      const processes = new FakeProcesses();
      const decisions = createWorkerDecisions({ processes, log: () => {} });

      for (const result of reads) {
        if (result === null) {
          processes.scriptProgram('decision', null);
        } else {
          processes.scriptProgram('decision', {
            command: 'decision',
            args: [],
          });
          processes.script('decision', SHOW_ARGS, result);
        }
        decisions.refresh(['managers']);
        await settled();
      }
      if (hermes !== undefined) {
        processes.scriptProgram('decision', { command: 'decision', args: [] });
        processes.script(
          'decision',
          ['show', 'hermes', '--brief', '--qualified'],
          hermes,
        );
        decisions.ensure(['hermes']);
        await settled();
      }

      expect(decisions.readOf('managers')).toEqual(read);
    },
  );

  // Breaks if a read that changes the held lines is not told, so a running worker never gets its new decisions.
  it('createWorkerDecisions_Changed_TellsEachChange', async () => {
    const processes = new FakeProcesses();
    let changes = 0;
    const decisions = createWorkerDecisions({
      processes,
      log: () => {},
      changed: () => {
        changes += 1;
      },
    });

    processes.script('decision', SHOW_ARGS, ok(`${SHARED}\n`));
    decisions.refresh(['managers']);
    await settled();
    decisions.refresh(['managers']);
    await settled();
    processes.script('decision', SHOW_ARGS, ok(`${SHARED}\n${MANAGERS_OWN}\n`));
    decisions.refresh(['managers']);
    await settled();

    expect(changes).toBe(2);
  });
});
