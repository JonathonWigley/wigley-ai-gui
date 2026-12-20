import { describe, expect, it } from 'vitest';
import type { CompactionTrigger } from '../../../contracts/agent';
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
// reads a domain, null as a read with no records, and a domain never set is not read.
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
    isEmpty: (domain) => blocks.has(domain) && blocks.get(domain) === null,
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

// Whether each send was important, after `act` and then a compaction of `m` with `trigger`.
async function importantAfter(
  act: (pins: Pins) => void,
  trigger: CompactionTrigger,
): Promise<boolean[]> {
  const pins = pinsOver();
  pins.block('managers', ROOT_BLOCK);
  pins.block('tiki-smash', CHILD_BLOCK);
  act(pins);
  pins.pins.compacted(ROW, trigger);
  await settle();
  return pins.sent.map(({ important }) => important);
}

describe('createDecisionPins', () => {
  // Breaks if a restart that loaded no rules by a compaction sends no decisions, wakes the row, or keeps the
  // compaction's lead line.
  it('restarted_SendsEachDomainBlockForTheNextTurn', async () => {
    const pins = pinsOver();
    pins.block('managers', ROOT_BLOCK);
    pins.block('tiki-smash', CHILD_BLOCK);
    pins.pins.turnStarted(ROW);

    pins.pins.restarted(ROW);
    await settle();

    expect(pins.sent).toEqual([
      {
        to: ROW,
        body: `${LEAD.replace('compaction', 'restart')}\n\n${ROOT_BLOCK}\n\n${CHILD_BLOCK}`,
        domains: ['managers', 'tiki-smash'],
        important: false,
      },
    ]);
  });

  // Breaks if a domain's block is left out, the domains go out of root-first order, the lead line is dropped, or the
  // event's data names other domains.
  it('compacted_SendsEachDomainBlockRootFirst', async () => {
    const pins = pinsOver();
    pins.block('managers', ROOT_BLOCK);
    pins.block('tiki-smash', CHILD_BLOCK);

    pins.pins.compacted(ROW, 'harness');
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

  // Breaks if a compaction inside a running turn is sent as next-turn mail, which that turn would never read; or if an
  // app compaction, whose crossing fires a turn start on an idle process, a finished turn or a forgotten one wakes the
  // row with an important pin.
  it.each<{
    case: string;
    act: (pins: Pins) => void;
    trigger: CompactionTrigger;
    important: boolean[];
  }>([
    {
      case: 'a harness compaction inside a turn',
      act: ({ pins }) => pins.turnStarted(ROW),
      trigger: 'harness',
      important: [true],
    },
    {
      case: 'a manual compaction inside a turn',
      act: ({ pins }) => pins.turnStarted(ROW),
      trigger: 'manual',
      important: [true],
    },
    {
      case: 'an app compaction in its own crossing',
      act: ({ pins }) => pins.turnStarted(ROW),
      trigger: 'app',
      important: [false],
    },
    {
      case: 'an app compaction after a crossing whose turnFinished never came',
      act: ({ pins }) => {
        pins.turnStarted(ROW);
        pins.compacted(ROW, 'app');
      },
      trigger: 'app',
      important: [false, false],
    },
    {
      case: 'after the turn finished',
      act: ({ pins }) => {
        pins.turnStarted(ROW);
        pins.turnFinished(ROW);
      },
      trigger: 'harness',
      important: [false],
    },
    {
      case: 'after forget',
      act: ({ pins }) => {
        pins.turnStarted(ROW);
        pins.forget(ROW);
      },
      trigger: 'harness',
      important: [false],
    },
  ])(
    'compacted_ImportantOnlyForANonAppCompactionInATurn ($case)',
    async ({ act, trigger, important }) => {
      expect(await importantAfter(act, trigger)).toEqual(important);
    },
  );

  // Breaks if a domain not read, or read with no records, is left out or pinned as a bare heading, or the two are told
  // apart wrongly, so the manager runs `decision show` for nothing or never learns to read a domain itself.
  it.each<{ case: string; childRead: boolean; line: string }>([
    {
      case: 'not read',
      childRead: false,
      line: 'Decisions in force (tiki-smash): not read; run decision show tiki-smash.',
    },
    {
      case: 'read with no records',
      childRead: true,
      line: 'Decisions in force (tiki-smash): none.',
    },
  ])(
    'compacted_DomainWithNoBlock_SaysNoneOrRunDecisionShow ($case)',
    async ({ childRead, line }) => {
      const pins = pinsOver();
      pins.block('managers', ROOT_BLOCK);
      if (childRead) {
        pins.block('tiki-smash', null);
      }

      pins.pins.compacted(ROW, 'harness');
      await settle();

      expect(pins.sent.map(({ body }) => body)).toEqual([
        `${LEAD}\n\n${ROOT_BLOCK}\n\n${line}`,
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

      pins.pins.compacted(ROW, 'harness');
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

    pins.pins.compacted(ROW, 'harness');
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
