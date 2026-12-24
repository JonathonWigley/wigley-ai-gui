import { describe, expect, it } from 'vitest';
import type { UsageAgentEvent } from '../../../contracts/agent';
import { readAppNotes } from '../../../shared/app-note';
import { fakeTimers } from '../../../shared/fake-timers.test-support';
import { createMemoryFiles } from '../../../shared/memory-files';
import { deferred } from '../../../shared/plugin-part-harness.test-support';
import type {
  CarriedStart,
  NoteOutcome,
  RestartFacts,
  SwapOutcome,
  WaitOutcome,
  WaitVerdict,
} from '../../chat/contract';
import type {
  BuiltText,
  CarryOver,
  CarryRole,
  DecideFacts,
  OnFailed,
  Verdict,
} from './carry-over';
import type { DecideInput, LiveInput } from './facts';
import { loadNoteStates, type NoteState } from './note-state';
import { createRowRuns, GO_ON_TEXT } from './row-runs';

const ROW = 'row-1';
const HOST = 'host-1';
const NEXT_HOST = 'host-2';
const NOW = 1_000_000;
const NOTE_TEXT = 'the note';
const PROMPT = 'write the note';
const SAVED_REASON = 'the saved reason';

const SEND: WaitOutcome = { action: 'send' };
const NEXT: WaitOutcome = { action: 'next' };
const TAKEN: WaitOutcome = { action: 'taken' };

const NONE: Verdict = { action: 'none', reason: 'small', checkAt: null };
const NOTE: Verdict = { action: 'note', reason: 'large', checkAt: null };
const COMPACT: Verdict = { action: 'compact', reason: 'stuck', checkAt: null };

const FACTS: RestartFacts = {
  hostSessionId: HOST,
  harness: 'claude-code',
  profileDir: '/profile',
  projectDir: '/repo',
  role: null,
  model: 'opus',
  isUnattended: false,
  hosts: [HOST],
  approvals: [],
  busy: { turn: false, subagents: 0, background: 0, pendingPrompt: false },
};

const USAGE: UsageAgentEvent = {
  type: 'usage',
  agentId: 'main',
  at: 4000,
  contextTokens: 202_000,
  contextWindow: 1_000_000,
  autocompact: { configured: null, reported: null },
  cacheExpiresAt: null,
  spendUsd: null,
};

const DECIDE_INPUT: DecideInput = {
  event: 'rest',
  text: null,
  now: NOW,
  row: ROW,
  facts: FACTS,
  plan: {
    tier: 'strong',
    sizes: {
      weakest: 100_000,
      weak: 150_000,
      strong: 200_000,
      strongest: 210_000,
      unplaced: 160_000,
    },
  },
  usage: USAGE,
  startTokens: null,
  coldSendTokens: 150_000,
  flow: null,
  forms: [],
  managers: { managers: {}, workers: { [ROW]: 'boss' }, ended: {} },
  note: null,
};

const LIVE_INPUT: LiveInput = {
  row: ROW,
  facts: FACTS,
  forms: [],
  managers: DECIDE_INPUT.managers,
  transcripts: new Map([[HOST, '/logs/host-1.jsonl']]),
  configDir: '/config',
  flows: new Map(),
  initiatives: new Map(),
  domains: [],
  board: [],
};

const CARRIED: CarriedStart = {
  text: 'the carried text',
  path: '/carried/1.md',
  approvals: [{ roundId: null, action: 'push main' }],
};

const BUILT: BuiltText = { ...CARRIED, number: 1, tokens: 9000, unread: [] };

type Call =
  | 'decide'
  | 'notePrompt'
  | 'writeNote'
  | 'checkNote'
  | 'swap'
  | 'build'
  | 'compact';

interface Replies {
  decide(): Promise<Verdict | null>;
  notePrompt(): Promise<string | null>;
  checkNote(): Promise<boolean>;
  build(onFailed: OnFailed): Promise<BuiltText | null>;
  writeNote(save: (text: string) => Promise<boolean>): Promise<NoteOutcome>;
  swap(
    build: () => Promise<CarriedStart | null>,
    onFailed?: OnFailed,
  ): Promise<SwapOutcome>;
  compact(): boolean;
}

interface SwapAsk {
  rowId: string;
  reason: string;
  beforeTokens: number | null;
  goOnText: string;
}

const NOTE_AND_SWAP: Call[] = [
  'decide',
  'notePrompt',
  'writeNote',
  'checkNote',
  'swap',
  'build',
];

function tick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

async function setUp(saved: Partial<NoteState> | null = null) {
  const data = createMemoryFiles();
  const logged: string[] = [];
  const log = (line: string) => {
    logged.push(line);
  };
  const notes = await loadNoteStates(data, log);
  if (saved !== null) {
    await notes.save(ROW, {
      hostSessionId: HOST,
      isReady: false,
      reason: SAVED_REASON,
      failures: 0,
      ...saved,
    });
  }

  const calls: Call[] = [];
  const asked: DecideFacts[] = [];
  const roles: CarryRole[] = [];
  const prompts: string[] = [];
  const checkedNotes: string[] = [];
  const swaps: SwapAsk[] = [];
  const builtStarts: (CarriedStart | null)[] = [];
  const compactReasons: string[] = [];
  const row: {
    isCovered: boolean;
    hasQueued: boolean;
    clearsNext: boolean;
    host: string;
    usage: UsageAgentEvent | null;
  } = {
    isCovered: true,
    hasQueued: false,
    clearsNext: false,
    host: HOST,
    usage: USAGE,
  };
  const gather = {
    decide: (input: DecideInput) => Promise.resolve(input),
    live: () => Promise.resolve(LIVE_INPUT),
  };
  const replies: Replies = {
    decide: () => Promise.resolve(NONE),
    notePrompt: () => Promise.resolve(PROMPT),
    checkNote: () => Promise.resolve(true),
    build: () => Promise.resolve(BUILT),
    writeNote: async (save) => ((await save(NOTE_TEXT)) ? 'saved' : 'failed'),
    swap: async (build) => ((await build()) === null ? 'refused' : 'swapped'),
    compact: () => true,
  };

  const carryOver: CarryOver = {
    decide(facts) {
      calls.push('decide');
      asked.push(facts);
      return replies.decide();
    },
    notePrompt(role) {
      calls.push('notePrompt');
      roles.push(role);
      return replies.notePrompt();
    },
    checkNote(_live, note) {
      calls.push('checkNote');
      checkedNotes.push(note);
      return replies.checkNote();
    },
    build(_live, onFailed) {
      calls.push('build');
      return replies.build(onFailed);
    },
    isMissing: () => false,
  };

  const timers = fakeTimers();
  const runs = createRowRuns({
    carryOver,
    chat: {
      writeNote(_rowId, { prompt, save }) {
        calls.push('writeNote');
        prompts.push(prompt);
        return replies.writeNote(save);
      },
      swapConversation(rowId, { build, onFailed, ...ask }) {
        calls.push('swap');
        return replies.swap(async () => {
          const start = await build();
          builtStarts.push(start);
          swaps.push({ rowId, ...ask, beforeTokens: ask.beforeTokens() });
          return start;
        }, onFailed);
      },
      compact(_rowId, reason) {
        calls.push('compact');
        compactReasons.push(reason);
        return replies.compact();
      },
    },
    notes: Promise.resolve(notes),
    clock: { now: () => NOW },
    timers: timers.timers,
    log,
    isCovered: () => row.isCovered,
    hasQueued: () => row.hasQueued,
    clearsNext: () => row.clearsNext,
    hostOf: () => row.host,
    contextTokensOf: (hostSessionId) =>
      hostSessionId === row.host ? (row.usage?.contextTokens ?? null) : null,
    decideInput: (rowId, ask) =>
      gather.decide({
        ...DECIDE_INPUT,
        ...ask,
        row: rowId,
        usage: row.usage,
        note: notes.of(rowId, row.host),
      }),
    liveInput: () => gather.live(),
  });

  const sendGate = (text = 'hello') =>
    runs.sendGate({
      sessionId: ROW,
      hostSessionId: row.host,
      text,
      now: NOW,
    });
  const restartGate = () =>
    runs.restartGate({ rowId: ROW, hostSessionId: row.host });
  const storedNote = async (): Promise<NoteState | null> =>
    (await loadNoteStates(data, log)).of(ROW, row.host);

  return {
    data,
    runs,
    timers,
    calls,
    asked,
    roles,
    prompts,
    checkedNotes,
    swaps,
    builtStarts,
    compactReasons,
    logged,
    row,
    gather,
    replies,
    sendGate,
    restartGate,
    storedNote,
    send: (text?: string) => answerOf(sendGate(text)),
    restart: () => answerOf(restartGate()),
    async rest() {
      runs.rest(ROW);
      await tick();
    },
    async keptNote() {
      await tick();
      const note = await storedNote();
      return (
        note && {
          isReady: note.isReady,
          failures: note.failures,
          restartFailed: note.restartFailed,
        }
      );
    },
  };
}

type Test = Awaited<ReturnType<typeof setUp>>;
type KeptNote = Pick<NoteState, 'isReady' | 'failures' | 'restartFailed'>;

function answerOf(verdict: WaitVerdict | null): Promise<WaitOutcome> {
  if (verdict === null) {
    throw new Error('the gate did not ask to wait');
  }
  return verdict.run();
}

interface VerdictRow {
  given: string;
  verdict: Verdict | null;
  noteOutcome?: NoteOutcome;
  facts?: Partial<RestartFacts>;
  usage?: null;
  answer: WaitOutcome;
  calls: Call[];
}

const VERDICT_ROWS: VerdictRow[] = [
  { given: 'null', verdict: null, answer: NEXT, calls: ['decide'] },
  { given: 'none', verdict: NONE, answer: SEND, calls: ['decide'] },
  ...[
    { given: 'a turn', facts: { busy: { ...FACTS.busy, turn: true } } },
    { given: 'a subagent', facts: { busy: { ...FACTS.busy, subagents: 2 } } },
    {
      given: 'background work',
      facts: { busy: { ...FACTS.busy, background: 3 } },
    },
    {
      given: 'a waiting prompt',
      facts: { busy: { ...FACTS.busy, pendingPrompt: true } },
    },
    { given: 'a scheduled run', facts: { isUnattended: true } },
  ].map(({ given, facts }): VerdictRow => ({
    given: `none, ${given}`,
    verdict: NONE,
    facts,
    answer: NEXT,
    calls: ['decide'],
  })),
  {
    given: 'compact',
    verdict: COMPACT,
    answer: { action: 'compact', reason: 'stuck · 202k' },
    calls: ['decide'],
  },
  {
    given: 'compact with no usage',
    verdict: COMPACT,
    usage: null,
    answer: { action: 'compact', reason: 'stuck' },
    calls: ['decide'],
  },
  {
    given: 'note, saved',
    verdict: NOTE,
    answer: TAKEN,
    calls: NOTE_AND_SWAP,
  },
  ...(['failed', 'stopped', 'busy'] as const).map(
    (noteOutcome): VerdictRow => ({
      given: `note, ${noteOutcome}`,
      verdict: NOTE,
      noteOutcome,
      answer: SEND,
      calls: ['decide', 'notePrompt', 'writeNote'],
    }),
  ),
];

function giveVerdict(test: Test, row: VerdictRow) {
  const { verdict, noteOutcome, facts, usage } = row;
  test.replies.decide = () => Promise.resolve(verdict);
  test.gather.decide = (input) =>
    Promise.resolve({ ...input, facts: { ...input.facts, ...facts } });
  if (noteOutcome !== undefined) {
    test.replies.writeNote = () => Promise.resolve(noteOutcome);
  }
  if (usage === null) {
    test.row.usage = null;
  }
}

describe('the gates', () => {
  it('gates_UncoveredRow_Null', async () => {
    const test = await setUp({ isReady: true });
    test.row.isCovered = false;

    expect(test.sendGate()).toBeNull();
    expect(test.restartGate()).toBeNull();
    await test.rest();

    expect(test.calls).toEqual([]);
  });

  it.each<VerdictRow & { text?: string }>([
    ...VERDICT_ROWS,
    {
      given: 'note for a slash message',
      text: '/review',
      verdict: NOTE,
      answer: NEXT,
      calls: ['decide'],
    },
  ])('sendGate_Verdict_Answers: $given', async (row) => {
    const test = await setUp();
    giveVerdict(test, row);

    await expect(test.send(row.text)).resolves.toEqual(row.answer);

    expect(test.calls).toEqual(row.calls);
    expect(test.asked).toEqual([
      expect.objectContaining({
        event: 'send',
        text: row.text === undefined ? 'plain' : 'slash',
      }),
    ]);
  });

  it.each(VERDICT_ROWS)('restartGate_Verdict_Answers: $given', async (row) => {
    const test = await setUp();
    giveVerdict(test, row);

    await expect(test.restart()).resolves.toEqual(row.answer);

    expect(test.calls).toEqual(row.calls);
    expect(test.asked).toEqual([
      expect.objectContaining({ event: 'restart', text: null }),
    ]);
  });

  it.each<{
    given: string;
    ask: (test: Test) => Promise<WaitOutcome>;
    answer: WaitOutcome;
    swaps: number;
  }>([
    {
      given: 'plain',
      ask: (test) => test.send('hello'),
      answer: TAKEN,
      swaps: 1,
    },
    {
      given: 'a slash later in the text',
      ask: (test) => test.send('read /tmp/a'),
      answer: TAKEN,
      swaps: 1,
    },
    {
      given: 'slash',
      ask: (test) => test.send('/review'),
      answer: NEXT,
      swaps: 0,
    },
    {
      given: 'slash after blanks',
      ask: (test) => test.send(' \n /review'),
      answer: NEXT,
      swaps: 0,
    },
    {
      given: '/restart',
      ask: (test) => test.restart(),
      answer: TAKEN,
      swaps: 1,
    },
  ])('readyNote_Message_SwapsOrPasses: $given', async (row) => {
    const test = await setUp({ isReady: true });
    test.row.usage = null;
    test.replies.build = () => {
      test.row.usage = USAGE;
      return Promise.resolve(BUILT);
    };

    await expect(row.ask(test)).resolves.toEqual(row.answer);

    expect(test.asked).toEqual([]);
    expect(test.swaps).toEqual(
      Array.from({ length: row.swaps }, () => ({
        rowId: ROW,
        reason: SAVED_REASON,
        beforeTokens: 202_000,
        goOnText: GO_ON_TEXT,
      })),
    );
    expect(test.builtStarts).toEqual(
      Array.from({ length: row.swaps }, () => CARRIED),
    );
  });

  it('goOnText_ReadByChat_OneNote', () => {
    const { notes, rest } = readAppNotes(GO_ON_TEXT);

    expect(notes.map(({ plugin }) => plugin)).toEqual(['own-restart']);
    expect(rest).toBe('');
  });
});

describe('the switch turned off during a run', () => {
  it.each<{
    given: string;
    saved?: Partial<NoteState>;
    during?: 'decide' | 'notePrompt' | 'writeNote';
    verdict?: Verdict;
    isRest?: boolean;
    calls: Call[];
    kept: KeptNote | null;
  }>([
    {
      given: 'during decide',
      during: 'decide',
      verdict: NONE,
      calls: ['decide'],
      kept: null,
    },
    {
      given: 'in a rest, during decide',
      during: 'decide',
      verdict: COMPACT,
      isRest: true,
      calls: ['decide'],
      kept: null,
    },
    {
      given: 'before the note turn',
      during: 'notePrompt',
      calls: ['decide', 'notePrompt'],
      kept: null,
    },
    {
      given: 'in the note turn',
      during: 'writeNote',
      calls: ['decide', 'notePrompt', 'writeNote', 'checkNote'],
      kept: { isReady: true, failures: 0 },
    },
    {
      given: 'with a ready note, before the run',
      saved: { isReady: true },
      calls: [],
      kept: { isReady: true, failures: 0 },
    },
    {
      given: 'in a rest, before the note turn',
      during: 'notePrompt',
      isRest: true,
      calls: ['decide', 'notePrompt'],
      kept: null,
    },
  ])('run_SwitchedOff_StopsThere: $given', async (row) => {
    const test = await setUp(row.saved ?? null);
    const switchOff = () => {
      test.row.isCovered = false;
    };
    test.replies.decide = () => {
      if (row.during === 'decide') {
        switchOff();
      }
      return Promise.resolve(row.verdict ?? NOTE);
    };
    test.replies.notePrompt = () => {
      if (row.during === 'notePrompt') {
        switchOff();
      }
      return Promise.resolve(PROMPT);
    };
    test.replies.writeNote = async (save) => {
      const isSaved = await save(NOTE_TEXT);
      if (row.during === 'writeNote') {
        switchOff();
      }
      return isSaved ? 'saved' : 'failed';
    };

    if (row.isRest) {
      await test.rest();
    } else {
      const verdict = test.sendGate();
      if (row.during === undefined) {
        switchOff();
      }
      await expect(answerOf(verdict)).resolves.toEqual(NEXT);
    }

    expect(test.calls).toEqual(row.calls);
    await expect(test.keptNote()).resolves.toEqual(row.kept);
  });
});

describe('the swap', () => {
  it.each<{
    given: string;
    failures: number;
    act: (test: Test) => void;
    answer: WaitOutcome;
    kept: KeptNote | null;
  }>([
    {
      given: 'swapped',
      failures: 1,
      act: () => undefined,
      answer: TAKEN,
      kept: null,
    },
    {
      given: 'undone, with no failed note',
      failures: 0,
      act: answerSwap('undone'),
      answer: TAKEN,
      kept: { isReady: false, failures: 0, restartFailed: true },
    },
    {
      given: 'undone, after two failed notes',
      failures: 2,
      act: answerSwap('undone'),
      answer: TAKEN,
      kept: { isReady: false, failures: 2, restartFailed: true },
    },
    {
      given: 'refused, build answered null',
      failures: 1,
      act: (test) => {
        test.replies.build = () => Promise.resolve(null);
      },
      answer: SEND,
      kept: { isReady: false, failures: 1, restartFailed: true },
    },
    {
      given: 'refused for another reason',
      failures: 1,
      act: answerSwap('refused'),
      answer: SEND,
      kept: { isReady: true, failures: 1, restartFailed: true },
    },
    {
      given: 'refused for another reason, a turn started in it',
      failures: 1,
      act: (test) => {
        test.replies.swap = () => {
          test.runs.turnStarted(ROW);
          return Promise.resolve('refused');
        };
      },
      answer: SEND,
      kept: { isReady: false, failures: 1, restartFailed: true },
    },
    {
      given: 'stopped',
      failures: 1,
      act: answerSwap('stopped'),
      answer: SEND,
      kept: { isReady: false, failures: 1 },
    },
  ])('swap_Outcome_SettlesTheNote: $given', async (row) => {
    const test = await setUp({ isReady: true, failures: row.failures });
    row.act(test);

    await expect(test.send()).resolves.toEqual(row.answer);

    await expect(test.keptNote()).resolves.toEqual(row.kept);
  });

  it.each<{
    given: string;
    act: (test: Test) => void;
    why: string;
  }>([
    {
      given: "a failed build, not chat's word for it",
      act: (test) => {
        test.replies.build = (onFailed) => {
          onFailed('timed out');
          return Promise.resolve(null);
        };
        test.replies.swap = async (build, onFailed) => {
          await build();
          onFailed?.('nothing was built to carry');
          return 'refused';
        };
      },
      why: 'swap: timed out',
    },
    {
      given: 'an undone swap',
      act: (test) => {
        test.replies.swap = (_build, onFailed) => {
          onFailed?.('its turn did not start');
          return Promise.resolve('undone');
        };
      },
      why: 'swap: its turn did not start',
    },
    {
      given: 'a refused swap',
      act: (test) => {
        test.replies.swap = (_build, onFailed) => {
          onFailed?.('not started: background work');
          return Promise.resolve('refused');
        };
      },
      why: 'swap: not started: background work',
    },
  ])('swap_Failure_WhyOutlivesACompaction: $given', async (row) => {
    const test = await setUp({ isReady: true });
    row.act(test);

    await test.send();
    await tick();
    const failed = await test.storedNote();
    test.runs.compacted(ROW);
    await tick();

    const lastFailure = { at: NOW, why: row.why };
    expect(failed).toMatchObject({
      failures: 0,
      restartFailed: true,
      lastFailure,
    });
    const compacted = await test.storedNote();
    expect(compacted).toMatchObject({ failures: 0, lastFailure });
    expect(compacted).not.toHaveProperty('restartFailed');
  });
});

function answerSwap(outcome: SwapOutcome): (test: Test) => void {
  return (test) => {
    test.replies.swap = () => Promise.resolve(outcome);
  };
}

const FAILED: Partial<NoteState> = {
  failures: 1,
  restartFailed: true,
  lastFailure: { at: NOW, why: 'swap: timed out' },
};

describe('a rest', () => {
  it.each<{
    given: string;
    verdict: Verdict | null;
    isCompactRefused?: boolean;
    calls: Call[];
    timers: number[];
    kept: KeptNote | null;
  }>([
    {
      given: 'none with checkAt',
      verdict: { ...NONE, checkAt: NOW + 60_000 },
      calls: ['decide'],
      timers: [60_000],
      kept: { isReady: false, failures: 1 },
    },
    {
      given: 'none without checkAt',
      verdict: NONE,
      calls: ['decide'],
      timers: [],
      kept: { isReady: false, failures: 1 },
    },
    {
      given: 'note',
      verdict: NOTE,
      calls: ['decide', 'notePrompt', 'writeNote', 'checkNote'],
      timers: [],
      kept: { isReady: true, failures: 1 },
    },
    {
      given: 'compact, taken',
      verdict: COMPACT,
      calls: ['decide', 'compact'],
      timers: [],
      kept: null,
    },
    {
      given: 'compact, refused',
      verdict: COMPACT,
      isCompactRefused: true,
      calls: ['decide', 'compact'],
      timers: [],
      kept: { isReady: false, failures: 1 },
    },
    {
      given: 'null',
      verdict: null,
      calls: ['decide'],
      timers: [],
      kept: { isReady: false, failures: 1 },
    },
  ])('rest_Verdict_Acts: $given', async (row) => {
    const test = await setUp({ failures: 1 });
    test.replies.decide = () => Promise.resolve(row.verdict);
    test.replies.compact = () => row.isCompactRefused !== true;

    await test.rest();

    expect(test.calls).toEqual(row.calls);
    expect(test.compactReasons).toEqual(
      row.calls.includes('compact') ? ['stuck · 202k'] : [],
    );
    expect([...test.timers.armed.values()].map(({ ms }) => ms)).toEqual(
      row.timers,
    );
    await expect(test.keptNote()).resolves.toEqual(row.kept);
  });

  it.each<{ given: string; isQueuedFirst: boolean; calls: Call[] }>([
    { given: 'before decide', isQueuedFirst: true, calls: [] },
    { given: 'during decide', isQueuedFirst: false, calls: ['decide'] },
  ])('rest_QueuedMessage_NothingStarts: $given', async (row) => {
    const test = await setUp();
    test.row.hasQueued = row.isQueuedFirst;
    test.replies.decide = () => {
      test.row.hasQueued = true;
      return Promise.resolve(NOTE);
    };

    await test.rest();

    expect(test.calls).toEqual(row.calls);
  });

  it.each<{
    given: string;
    saved: Partial<NoteState> | null;
    answer: WaitOutcome;
    calls: Call[];
  }>([
    {
      given: 'no failure',
      saved: null,
      answer: TAKEN,
      calls: ['decide', ...NOTE_AND_SWAP],
    },
    {
      given: 'after a failed restart',
      saved: FAILED,
      answer: NEXT,
      calls: ['decide', 'decide'],
    },
  ])('rest_ClearsNext_TakesNoNoteTheSendDoes: $given', async (row) => {
    const test = await setUp(row.saved);
    test.row.clearsNext = true;
    test.replies.decide = () => Promise.resolve(NOTE);

    await test.rest();
    const callsAtRest = [...test.calls];
    await expect(test.send()).resolves.toEqual(row.answer);

    expect(callsAtRest).toEqual(['decide']);
    expect(test.calls).toEqual(row.calls);
  });
});

describe('a failed restart', () => {
  it.each<{ given: string; isTaken: boolean }>([
    { given: 'the compaction taken', isTaken: true },
    { given: 'the compaction refused', isTaken: false },
  ])('rest_NoteVerdict_CompactsUntilOneFinishes: $given', async (row) => {
    const test = await setUp(FAILED);
    test.replies.decide = () => Promise.resolve(NOTE);
    test.replies.compact = () => row.isTaken;

    await test.rest();

    expect(test.calls).toEqual(['decide', 'compact']);
    expect(test.compactReasons).toEqual(['large · 202k']);
    await expect(test.keptNote()).resolves.toEqual({
      isReady: false,
      failures: 1,
      restartFailed: true,
    });

    test.runs.compacted(ROW);
    await tick();
    await test.rest();

    expect(test.calls).toEqual([
      'decide',
      'compact',
      'decide',
      'notePrompt',
      'writeNote',
      'checkNote',
    ]);
  });

  it.each<{ given: string; ask: (test: Test) => Promise<WaitOutcome> }>([
    { given: 'a send', ask: (test) => test.send() },
    { given: '/restart', ask: (test) => test.restart() },
  ])('gate_NoteVerdict_PassesOn: $given', async ({ ask }) => {
    const test = await setUp(FAILED);
    test.replies.decide = () => Promise.resolve(NOTE);

    await expect(ask(test)).resolves.toEqual(NEXT);

    expect(test.calls).toEqual(['decide']);
  });

  it.each<{
    given: string;
    ask: (test: Test) => unknown;
    calls: Call[];
  }>([
    {
      given: 'at rest',
      ask: (test) => test.rest(),
      calls: ['decide', 'compact'],
    },
    {
      given: 'at a send',
      ask: (test) => test.send(),
      calls: ['decide'],
    },
  ])('compactVerdict_Started_StateKept: $given', async ({ ask, calls }) => {
    const test = await setUp(FAILED);
    test.replies.decide = () => Promise.resolve(COMPACT);

    await ask(test);

    expect(test.calls).toEqual(calls);
    await expect(test.keptNote()).resolves.toEqual({
      isReady: false,
      failures: 1,
      restartFailed: true,
    });
  });

  it.each<{ given: string; verdict: Verdict }>([
    { given: 'note', verdict: NOTE },
    { given: 'compact', verdict: COMPACT },
  ])(
    'rest_CompactionFailed_NextTryWaitsForATurn: $given',
    async ({ verdict }) => {
      const test = await setUp(FAILED);
      test.replies.decide = () => Promise.resolve(verdict);

      await test.rest();
      test.runs.compactionFailed(ROW);
      await test.rest();
      const callsWithNoTurn = [...test.calls];
      test.runs.turnStarted(ROW);
      await test.rest();

      expect(callsWithNoTurn).toEqual(['decide', 'compact', 'decide']);
      expect(test.calls).toEqual([...callsWithNoTurn, 'decide', 'compact']);
    },
  );

  // Breaks if an ask chat refuses, since a compaction runs, forgets the message
  // sent into that compaction.
  it('rest_CompactRefusedAfterAMessage_TheFailureAllowsTheNextTry', async () => {
    const test = await setUp(FAILED);
    test.replies.decide = () => Promise.resolve(COMPACT);
    await test.rest();
    test.runs.messageSent(ROW);

    test.replies.compact = () => false;
    await test.rest();
    test.runs.compactionFailed(ROW);
    await test.rest();

    expect(test.calls.filter((call) => call === 'compact')).toHaveLength(3);
  });

  it.each<{
    given: string;
    saved: Partial<NoteState>;
    at: number;
    expected: Pick<Partial<NoteState>, 'isReady' | 'restartFailed'>;
  }>([
    {
      given: 'before the failure',
      saved: FAILED,
      at: NOW - 1,
      expected: { isReady: false, restartFailed: true },
    },
    {
      given: 'after the failure',
      saved: FAILED,
      at: NOW + 1,
      expected: { isReady: false, restartFailed: undefined },
    },
    {
      given: 'a note taken since',
      saved: { isReady: true, lastFailure: FAILED.lastFailure },
      at: NOW + 1,
      expected: { isReady: true, restartFailed: undefined },
    },
  ])(
    'compactedWhileClosed_ForgetsOnlyAnEarlierFailure: $given',
    async ({ saved, at, expected }) => {
      const test = await setUp(saved);

      test.runs.compactedWhileClosed(ROW, at);
      await tick();

      const note = await test.storedNote();
      expect({
        isReady: note?.isReady,
        restartFailed: note?.restartFailed,
      }).toEqual(expected);
    },
  );

  it('failedBuild_LaterRest_CompactsWithNoSecondNote', async () => {
    const test = await setUp({ isReady: true });
    test.replies.build = () => Promise.resolve(null);
    await expect(test.send()).resolves.toEqual(SEND);
    test.runs.turnStarted(ROW);
    test.replies.decide = () => Promise.resolve(NOTE);

    await test.rest();

    expect(test.calls).toEqual(['swap', 'build', 'decide', 'compact']);
  });
});

describe('the timer', () => {
  it.each([
    { given: 'a later time', checkAt: NOW + 60_000, ms: 60_000 },
    { given: 'a past time', checkAt: NOW - 60_000, ms: 1_000 },
  ])('timer_CheckAt_AsksOnce: $given', async ({ checkAt, ms }) => {
    const test = await setUp();
    test.replies.decide = () => Promise.resolve({ ...NONE, checkAt });
    await test.rest();
    test.replies.decide = () => Promise.resolve(NONE);

    test.timers.runAfter(ms);
    await tick();

    expect(test.asked.map(({ event }) => event)).toEqual(['rest', 'rest']);
    expect(test.timers.armed.size).toBe(0);
  });

  it.each<{ given: string; act: (test: Test) => unknown }>([
    { given: 'a turn', act: ({ runs }) => runs.turnStarted(ROW) },
    { given: 'a send', act: (test) => test.send() },
    { given: 'a clear', act: ({ runs }) => runs.gone(ROW) },
    { given: "a process's end", act: ({ runs }) => runs.processEnded(ROW) },
    { given: 'a later verdict', act: (test) => test.rest() },
    { given: 'a stop', act: ({ runs }) => runs.stop() },
  ])('timer_CheckAt_AsksOnce: cleared by $given', async ({ act }) => {
    const test = await setUp();
    test.replies.decide = () =>
      Promise.resolve({ ...NONE, checkAt: NOW + 60_000 });
    await test.rest();
    expect(test.timers.armed.size).toBe(1);
    test.replies.decide = () => Promise.resolve(NONE);

    await act(test);

    expect(test.timers.armed.size).toBe(0);
  });

  it('timer_RowNoLongerCovered_AsksNothing', async () => {
    const test = await setUp();
    test.replies.decide = () =>
      Promise.resolve({ ...NONE, checkAt: NOW + 60_000 });
    await test.rest();
    test.row.isCovered = false;

    test.timers.fireAll();
    await tick();

    expect(test.calls).toEqual(['decide']);
  });
});

describe('one run per row', () => {
  it("run_Overtaken_StartsNothing: a send during a rest's decide", async () => {
    const test = await setUp();
    const ofRest = deferred<Verdict | null>();
    const ofSend = deferred<Verdict | null>();
    test.replies.decide = () => ofRest.promise;
    await test.rest();
    test.replies.decide = () => ofSend.promise;
    const answer = test.send();
    await tick();

    ofRest.resolve(NOTE);
    await tick();
    expect(test.calls).toEqual(['decide', 'decide']);

    ofSend.resolve(NOTE);
    await expect(answer).resolves.toEqual(TAKEN);
    expect(test.calls).toEqual(['decide', ...NOTE_AND_SWAP]);
  });

  it("run_Overtaken_StartsNothing: a send during a rest's notePrompt", async () => {
    const test = await setUp();
    const prompt = deferred<string | null>();
    test.replies.decide = () => Promise.resolve(NOTE);
    test.replies.notePrompt = () => prompt.promise;
    await test.rest();
    test.replies.decide = () => Promise.resolve(NONE);

    await expect(test.send()).resolves.toEqual(SEND);
    prompt.resolve(PROMPT);
    await tick();

    expect(test.calls).toEqual(['decide', 'notePrompt', 'decide']);
  });

  it.each<{ given: string; act: (test: Test) => void }>([
    { given: 'a turn', act: ({ runs }) => runs.turnStarted(ROW) },
    { given: "a process's end", act: ({ runs }) => runs.processEnded(ROW) },
    { given: 'a clear', act: ({ runs }) => runs.gone(ROW) },
  ])(
    "run_Overtaken_StartsNothing: $given during a gate's decide",
    async ({ act }) => {
      const test = await setUp();
      const verdict = deferred<Verdict | null>();
      test.replies.decide = () => verdict.promise;
      const answer = test.send();
      await tick();

      act(test);
      verdict.resolve({ ...NOTE, checkAt: NOW + 60_000 });

      await expect(answer).resolves.toEqual(SEND);
      expect(test.calls).toEqual(['decide']);
      expect(test.timers.armed.size).toBe(0);
    },
  );

  it("run_Overtaken_StartsNothing: a rest during a gate's run", async () => {
    const test = await setUp();
    const verdict = deferred<Verdict | null>();
    test.replies.decide = () => verdict.promise;
    const answer = test.send();
    await tick();

    await test.rest();
    verdict.resolve(NOTE);

    await expect(answer).resolves.toEqual(TAKEN);
    expect(test.calls).toEqual(NOTE_AND_SWAP);
  });

  it('openChatCall_TurnAndProcessEnd_RunGoesOn', async () => {
    const test = await setUp();
    const turnAndProcessEnd = async () => {
      test.runs.turnStarted(ROW);
      test.runs.processEnded(ROW);
      await tick();
    };
    test.replies.decide = () => Promise.resolve(NOTE);
    test.replies.writeNote = async (save) => {
      await turnAndProcessEnd();
      return (await save(NOTE_TEXT)) ? 'saved' : 'failed';
    };
    test.replies.swap = async (build) => {
      await turnAndProcessEnd();
      return (await build()) === null ? 'refused' : 'swapped';
    };

    await expect(test.send()).resolves.toEqual(TAKEN);

    expect(test.calls).toEqual(NOTE_AND_SWAP);
  });

  it('gate_RightAfterAFailedRestNote_ReadsTheCount', async () => {
    const test = await setUp({ failures: 1 });
    const outcome = deferred<NoteOutcome>();
    test.replies.decide = () => Promise.resolve(NOTE);
    test.replies.writeNote = () => outcome.promise;
    await test.rest();
    test.replies.decide = () => Promise.resolve(NONE);

    outcome.resolve('failed');
    await expect(test.send()).resolves.toEqual(SEND);

    expect(test.asked.map(({ noteFailures }) => noteFailures)).toEqual([1, 2]);
  });
});

describe('the note', () => {
  it.each<{ given: string; isAccepted: boolean; stored: NoteState }>([
    {
      given: 'accepted',
      isAccepted: true,
      stored: {
        hostSessionId: HOST,
        isReady: true,
        reason: NOTE.reason,
        failures: 1,
      },
    },
    {
      given: 'refused',
      isAccepted: false,
      stored: {
        hostSessionId: HOST,
        isReady: false,
        reason: SAVED_REASON,
        failures: 1,
      },
    },
  ])('save_StoresBeforeItAnswers: $given', async ({ isAccepted, stored }) => {
    const test = await setUp({ failures: 1 });
    const seen: { answer: boolean; stored: NoteState | null }[] = [];
    const write = test.data.write.bind(test.data);
    test.data.write = async (path, text) => {
      await tick();
      await write(path, text);
    };
    test.replies.decide = () => Promise.resolve(NOTE);
    test.replies.checkNote = () => Promise.resolve(isAccepted);
    test.replies.writeNote = async (save) => {
      const answer = await save(NOTE_TEXT);
      seen.push({ answer, stored: await test.storedNote() });
      return answer ? 'saved' : 'failed';
    };

    await test.send();

    expect(seen).toEqual([{ answer: isAccepted, stored }]);
    expect(test.roles).toEqual(['worker']);
    expect(test.prompts).toEqual([PROMPT]);
    expect(test.checkedNotes).toEqual([NOTE_TEXT]);
  });

  it.each<{
    given: string;
    failures: number;
    act: (test: Test) => void;
    kept: KeptNote | null;
  }>([
    {
      given: 'a turn, no failure before',
      failures: 0,
      act: ({ runs }) => runs.turnStarted(ROW),
      kept: null,
    },
    {
      given: 'a turn, failures before',
      failures: 2,
      act: ({ runs }) => runs.turnStarted(ROW),
      kept: { isReady: false, failures: 2 },
    },
    {
      given: 'a lost turn',
      failures: 2,
      act: ({ runs }) => runs.turnLost(ROW),
      kept: { isReady: false, failures: 2 },
    },
    {
      given: 'a finished compaction',
      failures: 2,
      act: ({ runs }) => runs.compacted(ROW),
      kept: null,
    },
    {
      given: 'a clear or a close',
      failures: 2,
      act: ({ runs }) => runs.gone(ROW),
      kept: null,
    },
    {
      given: 'a carried conversation',
      failures: 2,
      act: ({ runs }) => runs.carried(ROW, NEXT_HOST),
      kept: null,
    },
  ])('note_Dropped: $given', async (row) => {
    const test = await setUp({ isReady: true, failures: row.failures });

    row.act(test);

    await expect(test.keptNote()).resolves.toEqual(row.kept);
  });

  it('note_Dropped: a stopped note turn, its stored note included', async () => {
    const test = await setUp({ failures: 1 });
    test.replies.decide = () => Promise.resolve(NOTE);
    test.replies.writeNote = async (save) => {
      await save(NOTE_TEXT);
      return 'stopped';
    };

    await expect(test.send()).resolves.toEqual(SEND);

    await expect(test.keptNote()).resolves.toEqual({
      isReady: false,
      failures: 1,
    });
  });

  it('note_Dropped: not by a turn start inside the swap', async () => {
    const test = await setUp({ isReady: true });
    const outcome = deferred<SwapOutcome>();
    test.replies.swap = () => outcome.promise;
    const answer = test.send();
    await tick();

    test.runs.turnStarted(ROW);
    await expect(test.keptNote()).resolves.toEqual({
      isReady: true,
      failures: 0,
    });

    outcome.resolve('swapped');
    await expect(answer).resolves.toEqual(TAKEN);
    await expect(test.keptNote()).resolves.toBeNull();
  });

  it('note_Dropped: not by a second carried for the same id', async () => {
    const test = await setUp({ isReady: true });
    test.runs.carried(ROW, NEXT_HOST);
    test.row.host = NEXT_HOST;
    test.replies.decide = () => Promise.resolve(NOTE);
    await test.rest();

    test.runs.carried(ROW, NEXT_HOST);

    await expect(test.keptNote()).resolves.toEqual({
      isReady: true,
      failures: 0,
    });
  });

  it.each<{
    given: string;
    isReady?: boolean;
    act: (test: Test) => unknown;
    failures: number;
  }>([
    {
      given: 'a missing prompt adds one',
      act: (test) => {
        test.replies.decide = () => Promise.resolve(NOTE);
        test.replies.notePrompt = () => Promise.resolve(null);
        return test.rest();
      },
      failures: 3,
    },
    {
      given: 'a failed note adds one',
      act: (test) => restWithNote(test, 'failed'),
      failures: 3,
    },
    {
      given: 'an undone swap adds none',
      isReady: true,
      act: (test) => {
        answerSwap('undone')(test);
        return test.send();
      },
      failures: 2,
    },
    {
      given: 'a failed build adds none',
      isReady: true,
      act: (test) => {
        test.replies.build = () => Promise.resolve(null);
        return test.send();
      },
      failures: 2,
    },
    {
      given: 'a stopped note adds none',
      act: (test) => restWithNote(test, 'stopped'),
      failures: 2,
    },
    {
      given: 'a busy note adds none',
      act: (test) => restWithNote(test, 'busy'),
      failures: 2,
    },
    {
      given: 'a stopped swap adds none',
      isReady: true,
      act: (test) => {
        answerSwap('stopped')(test);
        return test.send();
      },
      failures: 2,
    },
    {
      given: 'a failed decide adds none',
      act: (test) => {
        test.replies.decide = () => Promise.resolve(null);
        return test.send();
      },
      failures: 2,
    },
    {
      given: 'a compact verdict at a send sets 0',
      act: (test) => {
        test.replies.decide = () => Promise.resolve(COMPACT);
        return test.send();
      },
      failures: 0,
    },
    {
      given: 'a compaction started at rest sets 0',
      act: (test) => {
        test.replies.decide = () => Promise.resolve(COMPACT);
        return test.rest();
      },
      failures: 0,
    },
    {
      given: 'a finished compaction sets 0',
      act: ({ runs }) => runs.compacted(ROW),
      failures: 0,
    },
    {
      given: 'a swap sets 0',
      isReady: true,
      act: (test) => test.send(),
      failures: 0,
    },
    {
      given: 'a clear sets 0',
      act: ({ runs }) => runs.gone(ROW),
      failures: 0,
    },
  ])('failures_Count: $given', async ({ isReady = false, act, failures }) => {
    const test = await setUp({ isReady, failures: 2 });
    await act(test);
    await tick();
    test.replies.decide = () => Promise.resolve(NONE);

    await test.restart();

    expect(test.asked.at(-1)).toMatchObject({
      noteReady: false,
      noteFailures: failures,
    });
  });
});

function restWithNote(test: Test, outcome: NoteOutcome): Promise<void> {
  test.replies.decide = () => Promise.resolve(NOTE);
  test.replies.writeNote = () => Promise.resolve(outcome);
  return test.rest();
}

describe('a gather that throws', () => {
  it.each<{
    script: string;
    isReady: boolean;
    answer: WaitOutcome;
    calls: Call[];
    failures: number;
    restartFailed?: true;
  }>([
    {
      script: 'decide',
      isReady: false,
      answer: NEXT,
      calls: [],
      failures: 1,
    },
    {
      script: 'note',
      isReady: false,
      answer: SEND,
      calls: ['decide', 'notePrompt', 'writeNote'],
      failures: 2,
    },
    {
      script: 'build',
      isReady: true,
      answer: SEND,
      calls: ['swap'],
      failures: 1,
      restartFailed: true,
    },
  ])('gather_Throws_IsThatScriptsFailure: $script', async (row) => {
    const test = await setUp({ isReady: row.isReady, failures: 1 });
    test.replies.decide = () => Promise.resolve(NOTE);
    const fail = () => Promise.reject(new Error('no facts'));
    if (row.script === 'decide') {
      test.gather.decide = fail;
    } else {
      test.gather.live = fail;
    }

    await expect(test.send()).resolves.toEqual(row.answer);

    expect(test.calls).toEqual(row.calls);
    expect(test.logged).toEqual([expect.stringContaining('no facts')]);
    await expect(test.keptNote()).resolves.toEqual({
      isReady: false,
      failures: row.failures,
      restartFailed: row.restartFailed,
    });
  });
});

type Hold = (test: Test) => () => void;

const holdCheckNote: Hold = (test) => {
  const isAccepted = deferred<boolean>();
  test.replies.checkNote = () => isAccepted.promise;
  return () => isAccepted.resolve(true);
};

function holdSwap(outcome: SwapOutcome): Hold {
  return (test) => {
    const held = deferred<SwapOutcome>();
    test.replies.swap = () => held.promise;
    return () => held.resolve(outcome);
  };
}

describe('a row that is gone', () => {
  it.each<{ given: string; isReady: boolean; hold: Hold }>([
    {
      given: 'an open note that then fails',
      isReady: false,
      hold: (test) => {
        const outcome = deferred<NoteOutcome>();
        test.replies.writeNote = () => outcome.promise;
        return () => outcome.resolve('failed');
      },
    },
    {
      given: 'a note whose check then passes',
      isReady: false,
      hold: holdCheckNote,
    },
    {
      given: 'an open swap that is then undone',
      isReady: true,
      hold: holdSwap('undone'),
    },
  ])('gone_OpenChatCall_StoresNothing: $given', async ({ isReady, hold }) => {
    const test = await setUp({ isReady, failures: 1 });
    test.replies.decide = () => Promise.resolve(NOTE);
    const release = hold(test);
    const answer = test.send();
    await tick();

    test.runs.gone(ROW);
    await expect(test.keptNote()).resolves.toBeNull();
    release();
    await answer;

    await expect(test.keptNote()).resolves.toBeNull();
  });
});

describe('stop', () => {
  it.each<{
    given: string;
    isReady: boolean;
    hold: Hold;
    calls: Call[];
    builtStarts?: null[];
  }>([
    {
      given: 'decide',
      isReady: false,
      hold: (test) => {
        const verdict = deferred<Verdict | null>();
        test.replies.decide = () => verdict.promise;
        return () => verdict.resolve({ ...NOTE, checkAt: NOW + 60_000 });
      },
      calls: ['decide'],
    },
    {
      given: 'notePrompt',
      isReady: false,
      hold: (test) => {
        const prompt = deferred<string | null>();
        test.replies.notePrompt = () => prompt.promise;
        return () => prompt.resolve(PROMPT);
      },
      calls: ['decide', 'notePrompt'],
    },
    {
      given: 'checkNote',
      isReady: false,
      hold: holdCheckNote,
      calls: ['decide', 'notePrompt', 'writeNote', 'checkNote'],
    },
    {
      given: 'build',
      isReady: true,
      hold: (test) => {
        const built = deferred<BuiltText | null>();
        test.replies.build = () => built.promise;
        return () => built.resolve(BUILT);
      },
      calls: ['swap', 'build'],
      builtStarts: [null],
    },
    {
      given: 'an open swap that then answers stopped',
      isReady: true,
      hold: holdSwap('stopped'),
      calls: ['swap'],
    },
  ])('stop_WhileRunning_ChangesNothing: $given', async (row) => {
    const test = await setUp({ isReady: row.isReady, failures: 1 });
    test.replies.decide = () => Promise.resolve(NOTE);
    const release = row.hold(test);
    const answer = test.send();
    await tick();

    test.runs.stop();
    release();

    await expect(answer).resolves.toEqual(NEXT);
    expect(test.calls).toEqual(row.calls);
    expect(test.builtStarts).toEqual(row.builtStarts ?? []);
    expect(test.timers.armed.size).toBe(0);
    await expect(test.keptNote()).resolves.toEqual({
      isReady: row.isReady,
      failures: 1,
    });
  });

  it('stop_LaterTriggers_ChangeNothing', async () => {
    const test = await setUp({ isReady: true, failures: 1 });
    const askedBefore = test.sendGate();
    test.runs.stop();

    await expect(answerOf(askedBefore)).resolves.toEqual(NEXT);
    expect(test.sendGate()).toBeNull();
    expect(test.restartGate()).toBeNull();
    await test.rest();
    test.runs.turnStarted(ROW);
    test.runs.turnLost(ROW);
    test.runs.compacted(ROW);
    test.runs.carried(ROW, NEXT_HOST);
    test.runs.gone(ROW);

    expect(test.calls).toEqual([]);
    await expect(test.keptNote()).resolves.toEqual({
      isReady: true,
      failures: 1,
    });
  });
});
