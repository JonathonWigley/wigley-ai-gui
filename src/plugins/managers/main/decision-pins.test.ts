import { describe, expect, it } from 'vitest';
import type { SendResult } from '../../mailbox/contract';
import { createDecisionPins, decisionsBlock } from './decision-pins';

const ROW = 'm';
const TITLE = 'Tiki Smash';
const ROOT_LINE = 'managers/D2 [push] Push only when the user asks';
const CHILD_LINE = 'D7 [score] Score counts down from 100';
const ROOT_BLOCK = `Decisions in force (managers)\n${ROOT_LINE}`;
const CHILD_BLOCK = `Decisions in force (tiki-smash)\n${CHILD_LINE}`;
const LEAD =
  'Decisions in force after the compaction, as `decision show <domain> --brief` prints them now:';

// One `decisions-pinned` send as the fake mailbox took it.
interface Sent {
  to: string;
  body: string;
  domains: readonly string[];
  important: boolean;
}

// Decision pins over a fake mailbox that records each `decisions-pinned` send, and refuses each with `r` when
// `refuses` is set. Row `m` is a real manager whose process runs, with domains `managers` then `tiki-smash`; `block`
// reads a domain, and a domain never set is not read.
function pinsOver(options: { refuses?: boolean } = {}) {
  const sent: Sent[] = [];
  const lines: string[] = [];
  let isManager = true;
  let running = true;
  let domains: readonly string[] = ['managers', 'tiki-smash'];
  const blocks = new Map<string, string | null>();
  const pins = createDecisionPins({
    mailbox: {
      send: async (request): Promise<SendResult> => {
        const { data } = request;
        if (data?.kind === 'decisions-pinned') {
          sent.push({
            to: request.to.join(','),
            body: request.body,
            domains: data.domains,
            important: request.important,
          });
        }
        return options.refuses === true
          ? { ok: false, refusal: 'r' }
          : { ok: true, id: sent.length, receipts: Promise.resolve([]) };
      },
    },
    isManager: (rowId) => rowId === ROW && isManager,
    domainsOf: (rowId) => (rowId === ROW ? domains : []),
    blockOf: (domain) => blocks.get(domain) ?? null,
    isRead: (domain) => blocks.has(domain),
    processRuns: () => running,
    title: () => TITLE,
    log: (line) => {
      lines.push(line);
    },
  });
  return {
    pins,
    sent,
    lines,
    block: (domain: string, text: string | null) => {
      blocks.set(domain, text);
    },
    setManager: (next: boolean) => {
      isManager = next;
    },
    setRunning: (next: boolean) => {
      running = next;
    },
    setDomains: (next: readonly string[]) => {
      domains = next;
    },
  };
}

type Pins = ReturnType<typeof pinsOver>;

const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

// Whether each send was important, after `act` and then a compaction of `m`.
async function importantAfter(act: (pins: Pins) => void): Promise<boolean[]> {
  const pins = pinsOver();
  pins.block('managers', ROOT_BLOCK);
  pins.block('tiki-smash', CHILD_BLOCK);
  act(pins);
  pins.pins.compacted(ROW);
  await settle();
  return pins.sent.map(({ important }) => important);
}

describe('createDecisionPins', () => {
  // Breaks if a domain's block is left out, the domains go out of root-first order, the lead line is dropped, or the
  // event's data names other domains.
  it('compacted_SendsEachDomainBlockRootFirst', async () => {
    const pins = pinsOver();
    pins.block('managers', ROOT_BLOCK);
    pins.block('tiki-smash', CHILD_BLOCK);

    pins.pins.compacted(ROW);
    await settle();

    expect({ sent: pins.sent, lines: pins.lines }).toEqual({
      sent: [
        {
          to: ROW,
          body: `${LEAD}\n\n${ROOT_BLOCK}\n\n${CHILD_BLOCK}`,
          domains: ['managers', 'tiki-smash'],
          important: false,
        },
      ],
      lines: [`decisions pinned: ${TITLE}`],
    });
  });

  // Breaks if a compaction inside a running turn is sent as next-turn mail, which that turn would never read.
  it('compacted_DuringTurn_SendsImportant', async () => {
    const important = await importantAfter(({ pins }) => pins.turnStarted(ROW));

    expect(important).toEqual([true]);
  });

  // Breaks if a finished turn still counts as running, so an idle manager's compaction starts a turn.
  it('compacted_AfterTurnFinished_SendsNotImportant', async () => {
    expect(
      await importantAfter(({ pins }) => {
        pins.turnStarted(ROW);
        pins.turnFinished(ROW);
      }),
    ).toEqual([false]);
  });

  // Breaks if `forget` keeps a turn that ended with its process, so the next process's compaction is sent important.
  it('forget_ClearsTurnState', async () => {
    expect(
      await importantAfter(({ pins }) => {
        pins.turnStarted(ROW);
        pins.forget(ROW);
      }),
    ).toEqual([false]);
  });

  // Breaks if a domain not read, or read as no block, is left out or pinned as a bare heading, so the manager never
  // learns to read it itself.
  it.each<{ case: string; childRead: boolean }>([
    { case: 'not read', childRead: false },
    { case: 'read as none', childRead: true },
  ])(
    'compacted_UnreadDomain_SaysRunDecisionShow ($case)',
    async ({ childRead }) => {
      const pins = pinsOver();
      pins.block('managers', ROOT_BLOCK);
      if (childRead) {
        pins.block('tiki-smash', null);
      }

      pins.pins.compacted(ROW);
      await settle();

      expect(pins.sent.map(({ body }) => body)).toEqual([
        `${LEAD}\n\n${ROOT_BLOCK}\n\nDecisions in force (tiki-smash): not read; run decision show tiki-smash.`,
      ]);
    },
  );

  // Breaks if a worker, a resting manager or a manager with no domain is sent a pin.
  it.each<{ case: string; act: (pins: Pins) => void }>([
    { case: 'not a manager', act: (pins) => pins.setManager(false) },
    { case: 'no process', act: (pins) => pins.setRunning(false) },
    { case: 'no domain', act: (pins) => pins.setDomains([]) },
  ])(
    'compacted_NotManagerOrNoProcessOrNoDomain_SendsNothing ($case)',
    async ({ act }) => {
      const pins = pinsOver();
      pins.block('managers', ROOT_BLOCK);
      act(pins);

      pins.pins.compacted(ROW);
      await settle();

      expect({ sent: pins.sent, lines: pins.lines }).toEqual({
        sent: [],
        lines: [],
      });
    },
  );

  // Breaks if a refused pin goes unlogged.
  it('compacted_SendRefused_LogsReason', async () => {
    const pins = pinsOver({ refuses: true });
    pins.block('managers', ROOT_BLOCK);
    pins.block('tiki-smash', CHILD_BLOCK);

    pins.pins.compacted(ROW);
    await settle();

    expect(pins.lines).toEqual([
      `decisions pinned: ${TITLE}`,
      `decisions not pinned to ${TITLE}: r`,
    ]);
  });
});

describe('decisionsBlock', () => {
  // Breaks if an empty read pins a bare heading.
  it.each<{ case: string; output: string }>([
    { case: 'empty', output: '' },
    { case: 'whitespace', output: ' \n\n' },
  ])('decisionsBlock_EmptyOutput_IsNull ($case)', ({ output }) => {
    expect(decisionsBlock('tiki-smash', output)).toBeNull();
  });

  // Breaks if the heading loses its domain, or the output keeps its trailing newline.
  it('decisionsBlock_TrailingNewline_Trimmed', () => {
    expect(decisionsBlock('tiki-smash', `${CHILD_LINE}\n`)).toBe(CHILD_BLOCK);
  });
});
