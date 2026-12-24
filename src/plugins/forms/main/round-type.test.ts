import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AgentFormApproval,
  AgentFormOwnerInfo,
  AgentFormPostedApproval,
  AgentFormSubmitContext,
  AgentFormWake,
} from '../../../contracts/agent-forms';
import { NO_FORM_WAKE } from '../../../shared/agent-forms/chat-wake';
import {
  createAgentFormService,
  MESSAGE_QUEUE_TIMEOUT_MS,
} from '../../../shared/agent-forms/form-service';
import {
  type AgentFormOwnerRef,
  type AgentFormStore,
  createFolderFormStore,
  type SavedAgentForm,
  type SavedOutcome,
  savedFormJson,
} from '../../../shared/agent-forms/form-store';
import { appNoteBlock } from '../../../shared/app-note';
import { globalTimers } from '../../../shared/agent-forms/global-timers.test-support';
import { ScriptedFormPresenter } from '../../../shared/agent-forms/scripted-presenter';
import {
  createMemoryFiles,
  type MemoryFiles,
} from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import {
  type AnswerEntry,
  type AnswersPayload,
  type FormBody,
  type FormsSession,
  PROBE_PICKS_BODY_KEY,
  type Round,
  RoundError,
  type SavedProbe,
} from '../contract';
import { BUILT_IN_KINDS } from './kinds/formats';
import { type ProbeSettings, SETTLE_AUDIT_LINE } from './probes';
import {
  fingerprint,
  parseRound,
  returnedRound,
  type ReviewedItem,
  settledRound,
} from './round';
import {
  createRoundType,
  type ProbeTypeDeps,
  withKnownLayouts,
  withProbes,
} from './round-type';
import { useBuiltInFindingOrigins } from '../finding-origins.test-support';

useBuiltInFindingOrigins();

const roundType = createRoundType(() => BUILT_IN_KINDS);

const DEFAULT_DEADLINE_SECONDS = 240;

const SESSION: AgentFormOwnerInfo = {
  sessionId: 'session-1',
  projectDir: '/work/wigley',
};

const OWNER: AgentFormOwnerRef = { ...SESSION, rowId: 'app-1' };

function question(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Naming',
    summary: 'Which name should win?',
    context: 'Two modules do the same thing under different names.',
    choices: ['module_a', 'module_b'],
    recommend: 1,
    rationale: 'module_a is older and already referenced elsewhere.',
    ...overrides,
  };
}

const NAMING_ARGS = {
  heading: 'Naming decisions',
  overview: 'Tidying modules. This round: names.',
  questions: [question()],
};

const PLACEMENT_ARGS = {
  heading: 'Placement decisions',
  overview: 'Tidying modules. This round: places.',
  questions: [
    question({ title: 'Placement', summary: 'Where should it live?' }),
  ],
};

const FINDING_ARGS = {
  heading: 'Review findings',
  overview: 'Reviewing the cache. This round: one finding.',
  findings: [
    {
      title: 'Stale cache',
      origin: 'caused',
      severity: 'important',
      impact: 'Users see stale data after a reload.',
      finding: 'The cache keeps entries after a reload.',
      proof: '- `cache.ts:40` never clears',
      choices: [
        { text: 'Fix it now', reason: 'It is one line.' },
        { text: 'Keep the cache', reason: 'Reloads are rare.' },
      ],
      recommend: 1,
      recommend_action: 'fix_now',
    },
  ],
};

const REASON = 'The user picked this last time.';

function answer(entry: Partial<AnswerEntry>): AnswerEntry {
  return {
    index: 1,
    choice: 0,
    not_applicable: false,
    notes: '',
    dont_ask: false,
    dont_ask_reason: '',
    ...entry,
  };
}

function oneAnswer(entry: Partial<AnswerEntry>, note = ''): FormBody {
  return {
    note,
    answers: [answer(entry)],
    finding_answers: [],
    memory_review_answers: [],
  };
}

const HALF_BODY = oneAnswer({ choice: 2, notes: 'half done' });

const roundsDir = '/rounds';
let files: MemoryFiles;
let nowMs: number;
let hexCount: number;
let presenter: ScriptedFormPresenter<Round, FormBody>;
let store: AgentFormStore;
// The layouts folder's names `withKnownLayouts` reads; a test may set its own.
let layoutNames: readonly string[];

function startSession(
  info: Partial<AgentFormOwnerInfo> = {},
  wake: AgentFormWake = NO_FORM_WAKE,
): FormsSession {
  return withKnownLayouts(
    createAgentFormService({
      type: roundType,
      presenter,
      store,
      wake,
      defaultDeadlineSeconds: () => DEFAULT_DEADLINE_SECONDS,
      timers: globalTimers,
      clock: { now: () => nowMs },
      log: () => {},
    }),
    () => BUILT_IN_KINDS,
    () => layoutNames,
  ).startSession({ id: 'app-1', info: { ...SESSION, ...info } });
}

function live(): AbortSignal {
  return new AbortController().signal;
}

// The round's file once every queued write has landed.
async function savedFile(roundId: string): Promise<Record<string, unknown>> {
  await store.flushed();
  return JSON.parse(await files.read(`${roundsDir}/${roundId}.json`));
}

// The draft the latest shown round opened with, which the test expects to exist.
function latestDraft(): FormBody {
  const { draft } = presenter.latest();
  expect(draft).not.toBeNull();
  return draft as FormBody;
}

// A round an earlier app run left on disk.
function saveEarlier(
  args: unknown,
  outcome: SavedOutcome,
  body: FormBody,
): SavedAgentForm {
  const record = store.create(
    OWNER,
    fingerprint(BUILT_IN_KINDS, parseRound(BUILT_IN_KINDS, args)),
    args,
    body,
    null,
  );
  if (outcome !== 'open') {
    store.finish(record, outcome, body);
  }
  return record;
}

// Runs out the soft deadline of every call waiting now.
async function expireDeadline(seconds = DEFAULT_DEADLINE_SECONDS) {
  await vi.advanceTimersByTimeAsync(seconds * 1000);
}

// Tracks whether a call has answered yet.
function watch(pending: Promise<AnswersPayload>): { settled: boolean } {
  const state = { settled: false };
  void pending.then(() => {
    state.settled = true;
  });
  return state;
}

beforeEach(() => {
  vi.useFakeTimers();
  nowMs = 1_000_000;
  files = createMemoryFiles({ now: () => nowMs });
  hexCount = 0;
  presenter = new ScriptedFormPresenter();
  layoutNames = ['default'];
  store = createFolderFormStore({
    files,
    dir: roundsDir,
    clock: { now: () => nowMs },
    randomHex: () => (++hexCount).toString(16).padStart(8, '0'),
    paths: posixPaths,
    log: () => {},
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('roundType', () => {
  // Breaks if the round type drops its rework payload, changes the rework,
  // reads the held draft as answers, or loses the context's round_id.
  it('reworkPayload_PassesTheReworkThrough', () => {
    const round = parseRound(BUILT_IN_KINDS, NAMING_ARGS);
    const rework = {
      items: [
        {
          kind: 'question',
          index: 1,
          title: 'Naming',
          checklist: ['Label clipped'],
          references: ['/refs/naming.png'],
        },
      ],
      note: null,
      send_backs: { used: 2, of: 2 },
    };

    const payload = roundType.reworkPayload?.(round, rework, {
      formId: 'round-7',
      finishedWaiting: 0,
    });

    expect({
      outcome: payload?.outcome,
      round_id: payload?.round_id,
      answers: payload?.answers,
      rework: payload?.rework,
    }).toEqual({
      outcome: 'rework',
      round_id: 'round-7',
      answers: [],
      rework,
    });
  });

  // Breaks if a lambda drops the fifth parameter: the reviewer's answers
  // would read as the user's.
  it.each([
    {
      case: "the reviewer's answers",
      payload: (round: Round, body: FormBody) =>
        roundType.payload(round, 'submitted', body, false, 'reviewer', {
          formId: 'round-1',
          finishedWaiting: 0,
        }),
      answeredBy: 'reviewer',
      handedBack: false,
    },
    {
      case: "the reviewer's answers handed back",
      payload: (round: Round, body: FormBody) =>
        roundType.handedBackPayload(
          round,
          'submitted',
          body,
          false,
          'reviewer',
          { formId: 'round-1', finishedWaiting: 0 },
        ),
      answeredBy: 'reviewer',
      handedBack: true,
    },
    {
      case: "the user's answers",
      payload: (round: Round, body: FormBody) =>
        roundType.payload(round, 'submitted', body, false, 'user', {
          formId: 'round-1',
          finishedWaiting: 0,
        }),
      answeredBy: undefined,
      handedBack: false,
    },
  ])(
    'the round type passes who answered into the payload: $case',
    ({ payload, answeredBy, handedBack }) => {
      const round = parseRound(BUILT_IN_KINDS, NAMING_ARGS);
      const body: FormBody = {
        note: '',
        answers: [],
        finding_answers: [],
      };

      const result = payload(round, body);

      expect(result.answered_by).toBe(answeredBy);
      expect(Object.hasOwn(result, 'answered_by')).toBe(
        answeredBy !== undefined,
      );
      expect(result.earlier_heading !== undefined).toBe(handedBack);
    },
  );

  // Breaks if a saved partial draft leaks into a result that claims no
  // answers.
  it('payload_OutcomeOpen_ReturnsNoAnswersWhateverTheDraftHolds', () => {
    const round = parseRound(BUILT_IN_KINDS, NAMING_ARGS);
    const body: FormBody = {
      note: 'half done',
      answers: [answer({ choice: 2 })],
      finding_answers: [],
    };

    const payload = roundType.payload(round, 'open', body, false, 'user', {
      formId: 'round-1',
      finishedWaiting: 0,
    });

    expect(payload).toMatchObject({
      outcome: 'open',
      round_id: 'round-1',
      answers: [],
      memory_reviews: [],
      findings: [],
    });
    expect(payload).not.toHaveProperty('note');
  });

  it('notShownPayload names the blocking round', () => {
    const payload = roundType.notShownPayload(
      parseRound(BUILT_IN_KINDS, PLACEMENT_ARGS),
      'Naming decisions',
    );

    expect(payload.summary).toContain("'Placement decisions'");
    expect(payload.summary).toContain("'Naming decisions'");
    expect(payload.next).toContain('ask_round');
    expect(payload.next).toContain('earlier_heading');
    expect(payload.earlier_heading).toBeUndefined();
    expect(payload.answers[0].status).toBe('untouched');
  });

  it('notShownPayload names another round when none blocks', () => {
    const payload = roundType.notShownPayload(
      parseRound(BUILT_IN_KINDS, PLACEMENT_ARGS),
      null,
    );

    expect(payload.summary).toContain('another form is still open in the app.');
  });

  // Breaks if a user-folder plugin, which cannot construct the class, loses
  // its worded error.
  it.each([
    {
      case: 'a RoundError',
      error: new RoundError({
        path: { at: 'item', kind: 'question', number: 2 },
        problem: 'needs a title.',
      }),
      text: 'Question 2: needs a title.',
    },
    {
      case: 'a plain object named RoundError',
      error: {
        name: 'RoundError',
        path: { at: 'item', kind: 'question', number: 2 },
        problem: 'needs a title.',
        detail: 'Give it one.',
      },
      text: 'Question 2: needs a title. Give it one.',
    },
    {
      case: 'a plain object with a malformed path',
      error: { name: 'RoundError', path: { at: 'item' }, problem: 'x.' },
      text: null,
    },
    {
      case: 'a call path',
      error: new RoundError({ path: { at: 'call' }, problem: 'needs items.' }),
      text: 'ask_round needs items.',
    },
    {
      case: 'a field path',
      error: new RoundError({
        path: { at: 'field', field: 'layout' },
        problem: 'names no folder.',
      }),
      text: "ask_round's names no folder.",
    },
    {
      case: 'a plain object with a non-string detail',
      error: {
        name: 'RoundError',
        path: { at: 'call' },
        problem: 'x.',
        detail: 7,
      },
      text: null,
    },
    {
      case: 'another error',
      error: new Error('needs a title.'),
      text: null,
    },
  ])('argsErrorText words $case', ({ error, text }) => {
    expect(roundType.argsErrorText(error)).toBe(text);
  });
});

describe('open', () => {
  it('rejects a malformed round with its RoundError and shows nothing', async () => {
    const rejection = startSession().open(
      { heading: 'H', questions: [] },
      null,
      live(),
    );

    await expect(rejection).rejects.toBeInstanceOf(RoundError);
    expect(presenter.shown).toEqual([]);
  });
});

// A wake that records each message, reporting each wake heard, and each send
// ahead of the answers, holding each such send until `release` says whether
// the agent queued it.
function recordingWake() {
  const sentAhead: [string, string][] = [];
  const unheard: [string, string][] = [];
  const approvals: (readonly AgentFormPostedApproval[] | undefined)[] = [];
  let release = (_isQueued: boolean) => {};
  const wake: AgentFormWake = {
    canWake: () => false,
    formFinishedUnheard: (sessionId, text, posted) => {
      unheard.push([sessionId, text]);
      approvals.push(posted);
      return Promise.resolve(true);
    },
    sendBeforeAnswers: (sessionId, text, posted) => {
      sentAhead.push([sessionId, text]);
      approvals.push(posted);
      return new Promise((resolve) => {
        release = resolve;
      });
    },
  };
  return {
    wake,
    sentAhead,
    unheard,
    approvals,
    release: (isQueued: boolean) => release(isQueued),
  };
}

const PUSH_ACTION =
  'push `main` of new-games-prototypes to origin past PR protection';

const PUSH_APPROVAL: AgentFormApproval = {
  action: PUSH_ACTION,
  text: `Approved in form: ${PUSH_ACTION}`,
};

const SETTLE_AUDIT_NOTE = appNoteBlock('forms', SETTLE_AUDIT_LINE);

const APPROVAL_ARGS = {
  heading: 'Landing',
  overview: 'Landing the fix. This round: the push.',
  questions: [
    question({
      title: 'Push',
      choices: ['Push main now', 'Open a PR instead'],
      approves: [{ choice: 1, action: PUSH_ACTION }],
    }),
    question({ title: 'Tag', summary: 'Tag the release?' }),
  ],
};

function twoAnswers(first: Partial<AnswerEntry>): FormBody {
  return {
    note: '',
    answers: [answer(first), answer({ index: 2, choice: 1 })],
    finding_answers: [],
  };
}

describe('approval message on submit', () => {
  it.each([
    { given: 'the agent queues it', isQueued: true },
    { given: 'it could not join the turn', isQueued: false },
  ])(
    "sends the approved action as the user's message and returns the answers once $given, saying so",
    async ({ isQueued }) => {
      const recorded = recordingWake();
      const pending = startSession({}, recorded.wake).open(
        APPROVAL_ARGS,
        null,
        live(),
      );
      const call = watch(pending);
      const { formId } = presenter.latest();

      presenter.submit(formId, twoAnswers({ choice: 1 }));
      await vi.advanceTimersByTimeAsync(0);

      expect(recorded.sentAhead).toEqual([
        ['app-1', `Approved in form: ${PUSH_ACTION}`],
      ]);
      expect(recorded.approvals).toEqual([
        [{ roundId: formId, ...PUSH_APPROVAL }],
      ]);
      expect(call.settled).toBe(false);
      recorded.release(isQueued);
      const payload = await pending;
      expect(payload.answers[0]).toMatchObject({
        status: 'answered',
        choice: 1,
        approval_posted: isQueued,
      });
      expect(payload.answers[1]).not.toHaveProperty('approval_posted');
      expect(recorded.unheard).toEqual([]);
    },
  );

  it('returns the answers with approval_posted false once the queue wait times out', async () => {
    const recorded = recordingWake();
    const pending = startSession({}, recorded.wake).open(
      APPROVAL_ARGS,
      null,
      live(),
    );
    const call = watch(pending);

    presenter.submit(presenter.latest().formId, twoAnswers({ choice: 1 }));
    await vi.advanceTimersByTimeAsync(MESSAGE_QUEUE_TIMEOUT_MS - 1);
    expect(call.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect((await pending).answers[0]).toMatchObject({
      approval_posted: false,
    });
  });

  it.each([
    {
      case: 'an untagged choice',
      args: APPROVAL_ARGS,
      body: twoAnswers({ choice: 2 }),
      end: 'submit',
    },
    {
      case: 'the tagged choice marked not applicable',
      args: APPROVAL_ARGS,
      body: twoAnswers({ choice: 1, not_applicable: true }),
      end: 'submit',
    },
    {
      case: 'a cancel with the tagged choice picked',
      args: APPROVAL_ARGS,
      body: twoAnswers({ choice: 1 }),
      end: 'cancel',
    },
    {
      case: 'a round with no approves',
      args: NAMING_ARGS,
      body: oneAnswer({ choice: 1 }),
      end: 'submit',
    },
  ])(
    'sends nothing and returns at once for $case',
    async ({ args, body, end }) => {
      const recorded = recordingWake();
      const pending = startSession({}, recorded.wake).open(args, null, live());
      const { formId } = presenter.latest();

      if (end === 'submit') {
        presenter.submit(formId, body);
      } else {
        presenter.cancel(formId, body);
      }
      await pending;

      expect(recorded.sentAhead).toEqual([]);
    },
  );

  it('posts the approval in the wake when no call waits on the round, and its collect says it was posted', async () => {
    const recorded = recordingWake();
    const session = startSession({}, recorded.wake);
    const pending = session.open(APPROVAL_ARGS, null, live());
    await expireDeadline();
    await pending;
    const { formId } = presenter.latest();

    presenter.submit(formId, twoAnswers({ choice: 1 }));
    const collected = await session.collect(null, live());

    expect(recorded.sentAhead).toEqual([]);
    expect(recorded.unheard).toHaveLength(1);
    expect(recorded.unheard[0][1]).toContain(
      `Approved in form: ${PUSH_ACTION}`,
    );
    expect(recorded.approvals).toEqual([
      [{ roundId: formId, ...PUSH_APPROVAL }],
    ]);
    expect(collected.answers[0]).toMatchObject({ approval_posted: true });
  });
});

describe('layouts a round names', () => {
  it('fails ask_round naming a layout the folder lacks, showing nothing and writing no file', async () => {
    layoutNames = ['default', 'compact'];
    const args = {
      ...FINDING_ARGS,
      findings: [
        FINDING_ARGS.findings[0],
        { ...FINDING_ARGS.findings[0], title: 'Dense', layout: 'dense' },
      ],
    };

    const rejection = startSession().open(args, null, live());

    await expect(rejection).rejects.toBeInstanceOf(RoundError);
    expect(presenter.shown).toEqual([]);
    await store.flushed();
    expect(await files.list(roundsDir)).toEqual([]);
  });

  it('fails a round naming a layout the folder lacks before it queues behind an open round', async () => {
    layoutNames = ['default'];
    const session = startSession();
    const first = watch(session.open(NAMING_ARGS, null, live()));

    const rejection = session.open(
      { ...PLACEMENT_ARGS, layout: 'dense' },
      null,
      live(),
    );

    await expect(rejection).rejects.toBeInstanceOf(RoundError);
    expect(first.settled).toBe(false);
    expect(presenter.shown).toHaveLength(1);
  });

  it('opens a round whose layouts the folder holds', () => {
    layoutNames = ['default', 'compact'];

    void startSession().open(
      { ...NAMING_ARGS, layout: 'compact' },
      null,
      live(),
    );

    expect(presenter.latest().form.layout).toBe('compact');
  });

  it('re-attaches a re-send that differs only in layout, keeping the layouts it opened with', async () => {
    layoutNames = ['default', 'compact'];
    const session = startSession();
    const first = session.open(NAMING_ARGS, null, live());
    const shown = presenter.latest();
    await expireDeadline();
    await first;

    const second = session.open(
      { ...NAMING_ARGS, layout: 'compact' },
      null,
      live(),
    );
    presenter.submit(shown.formId, oneAnswer({ choice: 1 }));

    expect((await second).outcome).toBe('submitted');
    expect(presenter.shown).toHaveLength(1);
    expect(presenter.latest().form.layout).toBeNull();
  });

  it('returns the answers of a saved round whose layout left the folder', async () => {
    saveEarlier({ ...NAMING_ARGS, layout: 'gone' }, 'submitted', HALF_BODY);

    const payload = await startSession().collect(null, live());

    expect(payload.outcome).toBe('submitted');
  });
});

describe('saved rounds from an earlier app run', () => {
  // A finding saved before findings carried an origin.
  const OLD_SHAPE_ARGS = {
    heading: 'Old review',
    overview: 'Reviewing the cache. This round: one finding.',
    findings: [{ ...FINDING_ARGS.findings[0], origin: undefined }],
  };

  it('reports a saved round that no longer parses to collect_last_round and leaves it unreturned', async () => {
    const record = store.create(
      OWNER,
      'unparseable',
      OLD_SHAPE_ARGS,
      HALF_BODY,
      null,
    );
    store.finish(record, 'submitted', HALF_BODY);
    const session = startSession();

    const failed = session.collect(null, live());

    await expect(failed).rejects.toThrow('Old review');
    await expect(failed).rejects.toThrow(`${record.id}.json`);
    await expect(failed).rejects.toThrow('origin');
    expect((await savedFile(record.id)).returned).toBe(false);
  });
});

describe('pre-fill', () => {
  it("drops a finished round's Don't ask presses", () => {
    const pressed = oneAnswer({
      choice: 2,
      notes: 'half done',
      dont_ask: true,
      dont_ask_reason: 'obvious',
    });
    store.markReturned(saveEarlier(NAMING_ARGS, 'submitted', pressed));

    void startSession().open(NAMING_ARGS, null, live());

    expect(latestDraft().answers).toEqual([
      answer({ choice: 2, notes: 'half done' }),
    ]);
  });

  it("drops a finished round's Don't ask presses on finding answers", () => {
    const pressed: FormBody = {
      note: '',
      answers: [],
      finding_answers: [
        {
          ...answer({
            choice: 2,
            notes: 'half done',
            dont_ask: true,
            dont_ask_reason: 'obvious',
          }),
          action: 'follow_up',
          action_label: 'Follow-up',
          recommend_action_label: 'Fix now',
        },
      ],
    };
    store.markReturned(saveEarlier(FINDING_ARGS, 'submitted', pressed));

    void startSession().open(FINDING_ARGS, null, live());

    expect(latestDraft().finding_answers).toEqual([
      {
        ...answer({ choice: 2, notes: 'half done' }),
        action: 'follow_up',
        action_label: '',
        recommend_action_label: 'Fix now',
      },
    ]);
  });

  it("pre-fills an old file's what and why as joined notes", () => {
    const oldBody = {
      note: '',
      answers: [{ index: 1, choice: 2, what: 'half', why: 'done' }],
    };
    saveEarlier(NAMING_ARGS, 'open', oldBody as unknown as FormBody);

    void startSession().open(NAMING_ARGS, null, live());

    const [entry] = latestDraft().answers;
    expect(entry.notes).toBe('half\n\ndone');
    expect(entry).not.toHaveProperty('what');
  });

  it("keeps an open draft's Don't ask presses", () => {
    const pressed = oneAnswer({
      choice: 2,
      dont_ask: true,
      dont_ask_reason: 'obvious',
    });
    saveEarlier(NAMING_ARGS, 'open', pressed);

    void startSession().open(NAMING_ARGS, null, live());

    expect(presenter.latest().draft).toEqual(pressed);
  });

  it('restores the choice number kept on a not-applicable answer', () => {
    const kept = oneAnswer({ choice: 2, not_applicable: true });
    saveEarlier(NAMING_ARGS, 'open', kept);

    void startSession().open(NAMING_ARGS, null, live());

    expect(presenter.latest().draft).toEqual(kept);
  });
});

describe('withProbes', () => {
  // Local noon, so an hour before stays on the same local day.
  const NOW = new Date(2026, 5, 15, 12).getTime();
  const HOST: AgentFormOwnerInfo = { sessionId: 'host-1', projectDir: '/p' };

  const ownsFile: AgentFormSubmitContext['owns'] = (file) =>
    file.session_id === 'host-1' || file.session_id === 'host-past';

  const SETTINGS: ProbeSettings = {
    probeBlindEnabled: true,
    probeBlindRate: 0.1,
    probeBlindMaxPerDay: 3,
    probeFormatEnabled: true,
    probeFormatRate: 0.5,
    probeSettleAuditEnabled: true,
    probeSettleAuditRate: 0.05,
    probeSettleAuditMaxPerDay: 1,
    probeRepeatEnabled: true,
    probeRepeatShare: 0.05,
    probeRepeatMaxPerDay: 1,
  };

  // A long-past submitted file of HOST holding two answer notes.
  const ENGAGING = {
    id: 'engaging',
    session_id: 'host-1',
    fingerprint: 'fp-engaging',
    created: (NOW - 100 * 24 * 60 * 60 * 1000) / 1000,
    outcome: 'submitted',
    args: { questions: [question(), question()] },
    body: {
      answers: [
        { index: 1, notes: 'one' },
        { index: 2, notes: 'two' },
      ],
    },
  };

  // A file of HOST that asked the agent for a settle audit an hour ago.
  const POSTED_MARKER = {
    id: 'marker',
    session_id: 'host-1',
    fingerprint: 'fp-marker',
    created: (NOW - 60 * 60 * 1000) / 1000,
    outcome: 'submitted',
    args: { questions: [question()] },
    body: {},
    settle_audit_posted: (NOW - 60 * 60 * 1000) / 1000,
  };

  function blind(index: number, picked: Partial<SavedProbe> = {}): SavedProbe {
    return {
      index,
      probe: 'blind',
      arm: 'blind',
      propensity: 0.1,
      first_pick: null,
      revealed_at: null,
      ...picked,
    };
  }

  // `withProbes`'s hooks, each required: a missing one fails here.
  function probeHooks(
    random: number[] = [],
    savedById: ProbeTypeDeps['savedById'] = () => null,
  ) {
    const {
      openFields,
      shownForm,
      fieldsAfterSave,
      submitMessage,
      submitMessageSent,
    } = probedType(random, savedById);
    if (
      openFields === undefined ||
      shownForm === undefined ||
      fieldsAfterSave === undefined ||
      submitMessage === undefined ||
      submitMessageSent === undefined
    ) {
      throw new Error('withProbes left a hook off');
    }
    return {
      openFields,
      shownForm,
      fieldsAfterSave,
      submitMessage,
      submitMessageSent,
    };
  }

  function probedType(
    random: number[],
    savedById: ProbeTypeDeps['savedById'] = () => null,
  ) {
    const queue = [...random];
    return withProbes(roundType, {
      settings: () => SETTINGS,
      random: () => {
        const next = queue.shift();
        if (next === undefined) {
          throw new Error('random drawn past the script');
        }
        return next;
      },
      clock: { now: () => NOW },
      // Headless under any id but the app's, so passing the host id shows.
      isHeadless: (sessionId) => sessionId !== 'app-1',
      savedById,
    });
  }

  // `savedById` over `saved`.
  function byId(saved: Record<string, unknown>[]): ProbeTypeDeps['savedById'] {
    return (id) => saved.find((file) => file.id === id) ?? null;
  }

  function roundWith(questions: Record<string, unknown>[]): Round {
    return parseRound(BUILT_IN_KINDS, { heading: 'H', questions });
  }

  const THREE_CHOICES = question({ choices: ['a', 'b', 'c'] });

  it('shownForm attaches well-formed probes and drops malformed ones', () => {
    const round = roundWith([THREE_CHOICES, THREE_CHOICES]);
    const format: SavedProbe = {
      index: 1,
      probe: 'format',
      arm: 'reasons_all',
      propensity: 0.5,
      first_pick: null,
      revealed_at: null,
    };
    const shown = probeHooks().shownForm;

    const attached = shown(round, {
      probes: [
        blind(0),
        null,
        { ...blind(0), index: 2 },
        { ...blind(0), probe: 'guess' },
        { ...blind(0), first_pick: '2' },
        format,
      ],
    });

    expect(attached.probes).toEqual([blind(0), format]);
    expect(shown(round, {})).toBe(round);
    expect(shown(round, { probes: [null, 'x'] })).toBe(round);
  });

  it('fieldsAfterSave sets a first pick and its time once', () => {
    const round = { ...roundWith([THREE_CHOICES]), probes: [blind(0)] };
    const fields = {
      probes: [blind(0)],
      repeat_probes: [],
      settle_audit_due: false,
    };
    const withPick = (firstPick: number): FormBody => ({
      ...oneAnswer({}),
      [PROBE_PICKS_BODY_KEY]: [{ index: 0, first_pick: firstPick }],
    });
    const afterSave = probeHooks().fieldsAfterSave;

    const picked = afterSave(round, withPick(2), fields, 1_700_000_000);
    const later = afterSave(round, withPick(3), picked, 1_700_000_500);

    expect(picked).toEqual({
      ...fields,
      probes: [blind(0, { first_pick: 2, revealed_at: 1_700_000_000 })],
    });
    expect(later).toEqual(picked);
    expect(afterSave(round, oneAnswer({}), fields, 1_700_000_000)).toBe(fields);
  });

  // Breaks if a first pick on a shown question is written to the probe of the
  // same index in the sent round, which a settle before it shifts.
  it.each<{ case: string; settles: ReviewedItem[]; expected: SavedProbe[] }>([
    {
      case: 'no settle',
      settles: [],
      expected: [blind(0, { first_pick: 2, revealed_at: 1_700_000_000 })],
    },
    {
      case: 'A and B settled before the picked C',
      settles: [
        {
          kind: 'question',
          index: 1,
          settle: { choice: 1, cite: 'R1', reason: REASON },
        },
        {
          kind: 'question',
          index: 2,
          settle: { choice: 2, cite: 'R2', reason: REASON },
        },
      ],
      expected: [blind(2, { first_pick: 2, revealed_at: 1_700_000_000 })],
    },
  ])(
    'fieldsAfterSave_FirstPick_WritesTheSentProbe: $case',
    ({ settles, expected }) => {
      const probe = blind(settles.length);
      const sent = {
        ...roundWith([
          question({ title: 'A' }),
          question({ title: 'B' }),
          THREE_CHOICES,
        ]),
        probes: [probe],
      };
      const shown = settledRound(BUILT_IN_KINDS, sent, settles, {
        isLive: true,
      });
      const fields = { probes: [probe], repeat_probes: [] };
      const body: FormBody = {
        ...oneAnswer({}),
        [PROBE_PICKS_BODY_KEY]: [{ index: 0, first_pick: 2 }],
      };

      const saved = probeHooks().fieldsAfterSave(
        shown,
        body,
        fields,
        1_700_000_000,
      );

      expect(saved.probes).toEqual(expected);
    },
  );

  // Breaks if the type drops its settledForm hook, applies review items that
  // settle nothing, or refuses a saved settle with no reason on replay.
  it('settledForm_ReviewItems_AppliesTheSettles', () => {
    const { settledForm } = probedType([]);
    if (settledForm === undefined) {
      throw new Error('withProbes left settledForm off');
    }
    const round = roundWith([question({ title: 'A' }), question()]);

    const settled = settledForm(round, [
      {
        kind: 'question',
        index: 1,
        settle: { choice: 2, cite: 'R1', reason: '' },
      },
    ]);
    const unchanged = settledForm(round, [
      { kind: 'question', index: 2, recommend: 2 },
    ]);

    expect(settled.items.question?.length).toBe(1);
    expect(settled.items.notice).toBeUndefined();
    expect(settled.settled?.map((each) => each.index)).toEqual([1]);
    expect(unchanged).toBe(round);
  });

  it.each<{
    case: string;
    questions: Record<string, unknown>[];
    resent: Record<string, unknown> | null;
    saved: Record<string, unknown>[];
    random: number[];
    expected: Record<string, unknown>;
  }>([
    {
      case: 'gives empty probes for a form with nothing to probe',
      questions: [question()],
      resent: null,
      saved: [ENGAGING],
      random: [],
      expected: { probes: [], repeat_probes: [], settle_audit_due: false },
    },
    {
      case: "draws the probed questions only, in order, read over the session's own files",
      questions: [
        question(),
        question({ kind: 'design' }),
        question({ kind: 'design' }),
      ],
      resent: null,
      saved: [ENGAGING],
      random: [0.05],
      expected: {
        probes: [blind(1)],
        repeat_probes: [],
        settle_audit_due: false,
      },
    },
    {
      case: "keeps a re-send's probes, reading settle_audit_due again",
      questions: [question({ kind: 'design' })],
      resent: {
        probes: [blind(0)],
        repeat_probes: [],
        settle_audit_due: false,
      },
      saved: [ENGAGING, POSTED_MARKER],
      random: [],
      expected: {
        probes: [blind(0)],
        repeat_probes: [],
        settle_audit_due: true,
      },
    },
    {
      case: "keeps a re-send's first pick",
      questions: [question({ kind: 'design' })],
      resent: {
        probes: [blind(0, { first_pick: 2, revealed_at: 1_700_000_000 })],
        repeat_probes: [],
        settle_audit_due: false,
      },
      saved: [ENGAGING],
      random: [],
      expected: {
        probes: [blind(0, { first_pick: 2, revealed_at: 1_700_000_000 })],
        repeat_probes: [],
        settle_audit_due: false,
      },
    },
  ])('openFields $case', ({ questions, resent, saved, random, expected }) => {
    const round = roundWith(questions);

    const fields = probeHooks(random).openFields(round, {
      sessionId: 'app-1',
      owner: HOST,
      owns: ownsFile,
      saved,
      resent,
      draft: null,
    });

    expect(fields).toEqual(expected);
  });

  it.each<{
    case: string;
    outcome: string | null;
    hostId?: string;
    keepsRepeat: boolean;
  }>([
    {
      case: 'keeps the repeat of a cancelled form',
      outcome: 'cancelled',
      keepsRepeat: true,
    },
    {
      case: 'keeps the repeat of a form left open',
      outcome: null,
      keepsRepeat: true,
    },
    {
      case: 'drops the repeat of a submitted form',
      outcome: 'submitted',
      keepsRepeat: false,
    },
    {
      case: 'drops the repeat of a form submitted in a past conversation',
      outcome: 'submitted',
      hostId: 'host-past',
      keepsRepeat: false,
    },
    {
      case: 'keeps the repeat of a form another session submitted',
      outcome: 'submitted',
      hostId: 'host-2',
      keepsRepeat: true,
    },
  ])('openFields of a re-send $case', ({ outcome, hostId, keepsRepeat }) => {
    const round = roundWith([question()]);
    const repeat = {
      source_round: 'src-1',
      source_index: 0,
      order: [3, 1, 2],
      pick: null,
    };
    const copied = {
      id: 'copied',
      session_id: hostId ?? 'host-1',
      fingerprint: roundType.fingerprint(round),
      created: (NOW - 60 * 60 * 1000) / 1000,
      updated: (NOW - 60 * 60 * 1000) / 1000,
      outcome,
      args: { questions: [question()] },
      body: {},
      probes: [],
      repeat_probes: [repeat],
    };

    const fields = probeHooks().openFields(round, {
      sessionId: 'app-1',
      owner: HOST,
      owns: ownsFile,
      saved: [ENGAGING, copied],
      resent: { probes: [], repeat_probes: [repeat], settle_audit_due: false },
      draft: null,
    });

    expect(fields.repeat_probes).toEqual(keepsRepeat ? [repeat] : []);
  });

  // A past round of another session whose one question, recommending choice
  // 2 and approving a push on choice 1, the repeat asks again.
  const SOURCE = {
    id: 'src-1',
    session_id: 'host-old',
    fingerprint: 'fp-src',
    created: (NOW - 20 * 24 * 60 * 60 * 1000) / 1000,
    outcome: 'submitted',
    args: {
      heading: 'Old',
      questions: [
        question({
          choices: ['a', 'b', 'c'],
          recommend: 2,
          approves: [{ choice: 1, action: PUSH_ACTION }],
        }),
      ],
    },
    body: {},
  };

  function repeatFields(
    entry: Record<string, unknown> = {},
  ): Record<string, unknown> {
    return {
      probes: [],
      repeat_probes: [
        {
          source_round: 'src-1',
          source_index: 0,
          order: [3, 1, 2],
          pick: null,
          ...entry,
        },
      ],
      settle_audit_due: false,
    };
  }

  it('shownForm repeats a question over the page copies its round kept', () => {
    const page = (path: string) => `Look:\n\`\`\`html\n${path}\n\`\`\``;
    const source = {
      ...SOURCE,
      args: {
        heading: 'Old',
        questions: [
          question({ choices: ['a', 'b', 'c'], context: page('/w/a.html') }),
        ],
      },
      pages: { '/w/a.html': '/copy/a.html' },
    };
    const shown = probeHooks([], byId([source])).shownForm;

    const repeated = shown(roundWith([question()]), repeatFields());

    expect(repeated.items.question[1]).toMatchObject({
      context: page('/copy/a.html'),
    });
  });

  it('shownForm appends the repeat question with its choices in order and no recommendation', () => {
    const round = roundWith([question()]);
    const shown = probeHooks([], byId([SOURCE])).shownForm;

    const repeated = shown(round, repeatFields());

    expect(repeated.items.question).toEqual([
      round.items.question[0],
      {
        title: 'Naming',
        summary: 'Which name should win?',
        context: 'Two modules do the same thing under different names.',
        choices: ['c', 'a', 'b'],
        recommend: 0,
        rationale: '',
        approves: [],
        layout: null,
      },
    ]);
    expect(repeated.repeat).toEqual({
      index: 1,
      source_round: 'src-1',
      source_index: 0,
      order: [3, 1, 2],
    });
  });

  it.each<{
    case: string;
    saved: Record<string, unknown>[];
    fields: Record<string, unknown>;
  }>([
    { case: 'its source round is gone', saved: [], fields: repeatFields() },
    {
      case: 'its source index is past the source questions',
      saved: [SOURCE],
      fields: repeatFields({ source_index: 1 }),
    },
    {
      case: 'its source question no longer parses',
      saved: [{ ...SOURCE, args: { questions: [{ title: '' }] } }],
      fields: repeatFields(),
    },
    {
      case: 'its order does not fit the source choices',
      saved: [SOURCE],
      fields: repeatFields({ order: [2, 1] }),
    },
    {
      case: 'its entry is malformed',
      saved: [SOURCE],
      fields: repeatFields({ source_round: 7 }),
    },
  ])('shownForm shows no repeat when $case', ({ saved, fields }) => {
    const round = roundWith([question()]);

    expect(probeHooks([], byId(saved)).shownForm(round, fields)).toBe(round);
  });

  // The repeat shows source choices [3, 1, 2], so shown choice k is source
  // choice order[k - 1].
  it.each<{
    case: string;
    fromPick: number | null;
    entry: Partial<AnswerEntry>;
    expected: number | null;
  }>([
    {
      case: 'the first shown choice to source choice 3',
      fromPick: null,
      entry: { choice: 1 },
      expected: 3,
    },
    {
      case: 'the last shown choice to source choice 2',
      fromPick: null,
      entry: { choice: 3 },
      expected: 2,
    },
    {
      case: 'a cleared pick to null',
      fromPick: 3,
      entry: { choice: 0 },
      expected: null,
    },
    {
      case: 'a not-applicable answer to null',
      fromPick: 3,
      entry: { choice: 1, not_applicable: true },
      expected: null,
    },
  ])('fieldsAfterSave maps $case', ({ fromPick, entry, expected }) => {
    const hooks = probeHooks([], byId([SOURCE]));
    const fields = repeatFields({ pick: fromPick });
    const repeated = hooks.shownForm(roundWith([question()]), fields);
    const saved: FormBody = {
      ...oneAnswer({ choice: 2 }),
      answers: [answer({ choice: 2 }), answer({ index: 2, ...entry })],
    };

    const after = hooks.fieldsAfterSave(repeated, saved, fields, 1000);

    expect(after.repeat_probes).toEqual([
      {
        source_round: 'src-1',
        source_index: 0,
        order: [3, 1, 2],
        pick: expected,
      },
    ]);
  });

  // A round of the approval question and the tag question.
  function approvalRound(): Round {
    return parseRound(BUILT_IN_KINDS, APPROVAL_ARGS);
  }

  it.each<{
    case: string;
    settles?: ReviewedItem[];
    first: Partial<AnswerEntry>;
    random: number[];
    appSessionId?: string;
    returned?: boolean;
    expected: string | null;
  }>([
    {
      case: 'the line alone on a form with a settled item, drawn once',
      settles: [
        {
          kind: 'question',
          index: 2,
          settle: { choice: 1, cite: 'R1', reason: REASON },
        },
      ],
      first: { choice: 2 },
      random: [0.01],
      expected: SETTLE_AUDIT_NOTE,
    },
    {
      case: 'the approval alone when the one draw is at the rate',
      first: { choice: 1 },
      random: [0.05],
      expected: `Approved in form: ${PUSH_ACTION}`,
    },
    {
      case: 'the line alone, drawn once',
      first: { choice: 2 },
      random: [0.01],
      expected: SETTLE_AUDIT_NOTE,
    },
    {
      case: 'the approval, then the line',
      first: { choice: 1 },
      random: [0.01],
      expected: `Approved in form: ${PUSH_ACTION}\n${SETTLE_AUDIT_NOTE}`,
    },
    {
      case: 'null when the one draw is above the rate',
      first: { choice: 2 },
      random: [0.5],
      expected: null,
    },
    {
      case: 'the line alone on a returned round, drawn once',
      first: { choice: 2 },
      random: [0.01],
      returned: true,
      expected: SETTLE_AUDIT_NOTE,
    },
    {
      case: 'the approval alone in a headless session',
      first: { choice: 1 },
      random: [],
      appSessionId: 'app-headless',
      expected: `Approved in form: ${PUSH_ACTION}`,
    },
  ])(
    "submitMessage gives $case, read over the session's own files",
    ({ settles, first, random, appSessionId, returned, expected }) => {
      const settled = settledRound(
        BUILT_IN_KINDS,
        approvalRound(),
        settles ?? [],
        { isLive: true },
      );
      // A returned round shows only the Tag question, answered again.
      const round =
        returned === true
          ? returnedRound(BUILT_IN_KINDS, settled, twoAnswers(first), [
              { kind: 'question', index: 2, text: 'Why?' },
            ])
          : settled;
      const body =
        returned === true
          ? { ...twoAnswers(first), answers: [answer({ choice: 1 })] }
          : twoAnswers(first);
      const message = probeHooks(random).submitMessage(round, body, {
        sessionId: appSessionId ?? 'app-1',
        owner: HOST,
        owns: ownsFile,
        saved: [ENGAGING],
      });

      expect(message).toBe(expected);
    },
  );

  const TAG_ACTION = 'tag the release of new-games-prototypes';

  it.each<{
    case: string;
    round: () => Round;
    body: FormBody;
    random?: number[];
    expected: AgentFormApproval[];
  }>([
    {
      case: 'none for an untagged choice',
      round: approvalRound,
      body: twoAnswers({ choice: 2 }),
      expected: [],
    },
    {
      case: 'one for the tagged choice',
      round: approvalRound,
      body: twoAnswers({ choice: 1 }),
      expected: [PUSH_APPROVAL],
    },
    {
      case: 'two on two questions, in question order',
      round: () =>
        roundWith([
          question({ approves: [{ choice: 2, action: PUSH_ACTION }] }),
          question({
            title: 'Tag',
            approves: [{ choice: 1, action: TAG_ACTION }],
          }),
        ]),
      body: twoAnswers({ choice: 2 }),
      expected: [
        PUSH_APPROVAL,
        { action: TAG_ACTION, text: `Approved in form: ${TAG_ACTION}` },
      ],
    },
    {
      case: 'the held-back approval of a form returned to the user',
      round: () =>
        returnedRound(
          BUILT_IN_KINDS,
          approvalRound(),
          twoAnswers({ choice: 1 }),
          [{ kind: 'question', index: 2, text: 'Why?' }],
        ),
      body: { ...twoAnswers({}), answers: [answer({ choice: 2 })] },
      expected: [PUSH_APPROVAL],
    },
    {
      case: 'the approval alone through withProbes with the settle-audit line drawn',
      round: approvalRound,
      body: twoAnswers({ choice: 1 }),
      random: [0.01],
      expected: [PUSH_APPROVAL],
    },
  ])(
    'submitApprovals_Submit_OnePerApprovedAction: $case',
    ({ round, body, random, expected }) => {
      const type = random === undefined ? roundType : probedType(random);
      const form = round();
      const message = type.submitMessage?.(form, body, {
        sessionId: 'app-1',
        owner: HOST,
        owns: ownsFile,
        saved: [ENGAGING],
      });

      expect(type.submitApprovals?.(form, body)).toEqual(expected);
      expect(message?.includes(SETTLE_AUDIT_NOTE) ?? false).toBe(
        random !== undefined,
      );
    },
  );

  it.each<{
    case: string;
    random: number[];
    queued: boolean;
    expected: Record<string, unknown> | null;
  }>([
    {
      case: 'the marker once a drawn line was queued',
      random: [0.01],
      queued: true,
      expected: { settle_audit_posted: 1234 },
    },
    {
      case: 'null when a drawn line was not queued',
      random: [0.01],
      queued: false,
      expected: null,
    },
    {
      case: 'null when no line was drawn',
      random: [0.5],
      queued: true,
      expected: null,
    },
  ])('submitMessageSent gives $case', ({ random, queued, expected }) => {
    const hooks = probeHooks(random);
    const round = approvalRound();
    const submitted = twoAnswers({ choice: 2 });
    hooks.submitMessage(round, submitted, {
      sessionId: 'app-1',
      owner: HOST,
      owns: ownsFile,
      saved: [ENGAGING],
    });

    expect(hooks.submitMessageSent(round, submitted, queued, 1234)).toEqual(
      expected,
    );
  });

  // A session of the agents' service over `withProbes`, reading a repeat's
  // source from the store as the app does.
  function probedSession(
    random: number[],
    wake: AgentFormWake = NO_FORM_WAKE,
  ): FormsSession {
    return createAgentFormService({
      type: probedType(random, (id) => {
        const record = store.all().find((saved) => saved.id === id);
        return record === undefined ? null : savedFormJson(record);
      }),
      presenter,
      store,
      wake,
      defaultDeadlineSeconds: () => DEFAULT_DEADLINE_SECONDS,
      timers: globalTimers,
      clock: { now: () => nowMs },
      log: () => {},
    }).startSession({ id: 'app-1', info: SESSION });
  }

  const TWO_QUESTION_ARGS = {
    heading: 'Two',
    overview: 'Tidying modules. This round: two names.',
    questions: [question(), question({ title: 'Tag' })],
  };

  it('a re-send shows the repeat after the questions, saves its pick through the order, and leaves it out of the answers and the next pre-fill', async () => {
    const source = store.create(
      { rowId: 'app-old', sessionId: 'host-old', projectDir: '/p' },
      'fp-src',
      SOURCE.args,
      null,
      null,
    );
    store.finish(source, 'submitted', oneAnswer({ choice: 1 }));
    const earlier = store.create(
      OWNER,
      fingerprint(
        BUILT_IN_KINDS,
        parseRound(BUILT_IN_KINDS, TWO_QUESTION_ARGS),
      ),
      TWO_QUESTION_ARGS,
      null,
      null,
      repeatFields({ source_round: source.id }),
    );
    store.finish(earlier, 'cancelled', oneAnswer({}));
    store.markReturned(earlier);
    const session = probedSession([]);

    const pending = session.open(TWO_QUESTION_ARGS, null, live());
    const shown = presenter.latest();
    presenter.submit(shown.formId, {
      ...oneAnswer({}),
      answers: [
        answer({ choice: 1 }),
        answer({ index: 2, choice: 2 }),
        answer({ index: 3, choice: 1 }),
      ],
    });
    const payload = await pending;
    const saved = await savedFile(shown.formId);
    void session.open(TWO_QUESTION_ARGS, null, live());

    expect(shown.form.repeat).toMatchObject({ index: 2, order: [3, 1, 2] });
    expect(payload.answers.map((each) => each.index)).toEqual([1, 2]);
    expect(saved.repeat_probes).toEqual([
      {
        source_round: source.id,
        source_index: 0,
        order: [3, 1, 2],
        pick: 3,
      },
    ]);
    expect(latestDraft().answers.map((each) => each.index)).toEqual([1, 2]);
  });

  it.each([
    { isQueued: true, posted: 1000 },
    { isQueued: false, posted: undefined },
  ])(
    'posts the settle-audit line on submit and marks the file only once queued: $isQueued',
    async ({ isQueued, posted }) => {
      store.markReturned(
        saveEarlier(APPROVAL_ARGS, 'submitted', {
          ...oneAnswer({}),
          answers: [
            answer({ notes: 'one' }),
            answer({ index: 2, notes: 'two' }),
          ],
        }),
      );
      const recorded = recordingWake();
      const pending = probedSession([0.01], recorded.wake).open(
        NAMING_ARGS,
        null,
        live(),
      );
      const { formId } = presenter.latest();

      presenter.submit(formId, oneAnswer({ choice: 1 }));
      await vi.advanceTimersByTimeAsync(0);
      recorded.release(isQueued);
      await pending;

      expect(recorded.sentAhead).toEqual([['app-1', SETTLE_AUDIT_NOTE]]);
      expect(recorded.approvals).toEqual([[]]);
      expect((await savedFile(formId)).settle_audit_posted).toBe(posted);
    },
  );
});
