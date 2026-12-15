import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest';
import { NO_FORM_WAKE } from '../../../../shared/agent-forms/chat-wake';
import { createAgentFormService } from '../../../../shared/agent-forms/form-service';
import { globalTimers } from '../../../../shared/agent-forms/global-timers.test-support';
import { createMemoryFormStore } from '../../../../shared/agent-forms/memory-form-store';
import { ScriptedFormPresenter } from '../../../../shared/agent-forms/scripted-presenter';
import { posixPaths } from '../../../../shared/paths/posix-paths';
import type {
  AgentSession,
  ConnectedSession,
  SessionInfo,
} from '../../../sessions/contract';
import type {
  AnswersPayload,
  FormBody,
  FormsService,
  FormsSession,
  Outcome,
  Round,
} from '../../contract';
import { useBuiltInFindingOrigins } from '../../finding-origins.test-support';
import { DEMO_ROUND_ARGS } from '../demo-steps';
import { BUILT_IN_KINDS } from '../kinds/formats';
import { createRoundType } from '../round-type';
import { createLayoutPreview, previewRoundType } from './layout-preview';
import { PREVIEW_ROUND_ARGS, PREVIEW_ROUND_PROBES } from './preview-round';

useBuiltInFindingOrigins();

interface Call {
  method: 'open' | 'collect';
  args: unknown;
  signal: AbortSignal;
  settle(outcome: Outcome): void;
  fail(error: Error): void;
}

const SAVED_QUESTION = {
  summary: 'Which name should win?',
  context: 'One line.',
  choices: ['module_a', 'module_b'],
  recommend: 1,
  rationale: 'module_a is older.',
};
const FIRST_SAVED = {
  heading: 'First saved',
  questions: [{ ...SAVED_QUESTION, title: 'One' }],
};
const SECOND_SAVED = {
  heading: 'Second saved',
  questions: [{ ...SAVED_QUESTION, title: 'Two' }],
};
const UNPARSEABLE = { heading: 'Broken', notices: [] };
const NAMING_GONE = {
  ...FIRST_SAVED,
  questions: [{ ...FIRST_SAVED.questions[0], layout: 'gone' }],
};

let connects: SessionInfo[];
let activated: string[];
let calls: Call[];
let connectionEnd: Mock<() => void>;
let logLines: string[];
let saved: unknown[];
let layoutNames: readonly string[];

function payload(outcome: Outcome): AnswersPayload {
  return {
    outcome,
    summary: '',
    next: '',
    answers: [],
    memory_reviews: [],
    findings: [],
  };
}

function record(
  method: Call['method'],
  args: unknown,
  signal: AbortSignal,
): Promise<AnswersPayload> {
  return new Promise((resolve, reject) => {
    calls.push({
      method,
      args,
      signal,
      settle: (outcome) => resolve(payload(outcome)),
      fail: reject,
    });
  });
}

const fakeFormsSession: FormsSession = {
  open: (args, _toolUseId, signal) => record('open', args, signal),
  collect: (_roundId, signal) => record('collect', undefined, signal),
  end: () => undefined,
};

const fakeForms: FormsService = {
  startSession: () => fakeFormsSession,
  detach: () => undefined,
};

function connect(info: SessionInfo): ConnectedSession {
  connects.push(info);
  const session: AgentSession = { id: 'preview-row', info };
  return {
    session,
    call: () => Promise.reject(new Error('the preview calls no tool')),
    end: connectionEnd,
  };
}

function preview() {
  return createLayoutPreview({
    sessions: {
      connect,
      activate: (sessionId) => activated.push(sessionId),
    },
    forms: fakeForms,
    savedArgs: () => saved,
    kinds: () => BUILT_IN_KINDS,
    layoutNames: () => layoutNames,
    log: (message: string) => logLines.push(message),
  });
}

// Lets the settled promise's handlers run.
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  connects = [];
  activated = [];
  calls = [];
  connectionEnd = vi.fn();
  logLines = [];
  saved = [FIRST_SAVED, SECOND_SAVED];
  layoutNames = ['default'];
});

describe('open', () => {
  it('open_First_ConnectsAndAsksSample', () => {
    preview().open();

    expect(connects).toEqual([
      {
        sessionId: 'layout-preview',
        projectDir: null,
        harness: null,
        rowId: null,
        label: 'Layout preview',
      },
    ]);
    expect(calls.map((call) => call.args)).toEqual([PREVIEW_ROUND_ARGS]);
  });

  it('open_Again_AbortsAndAsksNewestSaved', () => {
    const subject = preview();
    subject.open();

    subject.open();
    subject.open();

    expect(calls.map((call) => call.args)).toEqual([
      PREVIEW_ROUND_ARGS,
      FIRST_SAVED,
      SECOND_SAVED,
    ]);
    expect(calls.map((call) => call.signal.aborted)).toEqual([
      true,
      true,
      false,
    ]);
    expect(connects).toHaveLength(1);
  });

  it('open_EveryPress_ActivatesPreviewRow', () => {
    const subject = preview();

    subject.open();
    subject.open();

    expect(activated).toEqual(['preview-row', 'preview-row']);
  });

  it('open_PastLastSaved_WrapsToSample', () => {
    const subject = preview();
    subject.open();
    subject.open();
    subject.open();

    subject.open();

    expect(calls.at(-1)?.args).toBe(PREVIEW_ROUND_ARGS);
  });

  it('open_SavedArgsUnparseable_SkipsAndLogs', () => {
    saved = [UNPARSEABLE, SECOND_SAVED];
    const subject = preview();
    subject.open();

    subject.open();

    expect(calls.at(-1)?.args).toBe(SECOND_SAVED);
    expect(logLines).toHaveLength(1);
    expect(logLines[0]).toMatch(/preview skipped a saved form/);
  });

  it('open_SavedArgsNameMissingLayout_SkipsAndLogsItsLocation', () => {
    saved = [NAMING_GONE, SECOND_SAVED];
    layoutNames = ['default'];
    const subject = preview();
    subject.open();

    subject.open();

    expect(calls.at(-1)?.args).toBe(SECOND_SAVED);
    expect(logLines).toHaveLength(1);
    expect(logLines[0]).toMatch(
      /^preview skipped a saved form: Question 1: layout 'gone'/,
    );
  });

  it('open_NoSavedArgsParse_AsksSampleAgain', () => {
    saved = [UNPARSEABLE];
    const subject = preview();
    subject.open();

    subject.open();

    expect(calls.map((call) => call.args)).toEqual([
      PREVIEW_ROUND_ARGS,
      PREVIEW_ROUND_ARGS,
    ]);
  });
});

describe('settle', () => {
  it('submit_ThenOpen_ConnectsAgainWithSample', async () => {
    const subject = preview();
    subject.open();
    subject.open();
    calls[1].settle('cancelled');
    await flush();

    subject.open();

    expect(connects).toHaveLength(2);
    expect(calls.at(-1)?.args).toBe(PREVIEW_ROUND_ARGS);
  });
});

describe('dispose', () => {
  it.each([
    { state: 'opened, disposed', opens: 1, disposes: 1, ends: 1 },
    { state: 'opened, disposed twice', opens: 1, disposes: 2, ends: 1 },
    { state: 'never opened, disposed', opens: 0, disposes: 1, ends: 0 },
  ])(
    'dispose ends the connection the preview holds, once ($state)',
    ({ opens, disposes, ends }) => {
      const subject = preview();
      for (let open = 0; open < opens; open++) {
        subject.open();
      }

      for (let dispose = 0; dispose < disposes; dispose++) {
        subject.dispose();
      }

      expect(connectionEnd).toHaveBeenCalledTimes(ends);
    },
  );
});

describe('previewRoundType', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // The round a service over previewRoundType shows for `args`, as the
  // preview's own service in start.ts is built.
  async function shownFor(args: unknown): Promise<Round> {
    const presenter = new ScriptedFormPresenter<Round, FormBody>();
    let hexCount = 0;
    const service = createAgentFormService({
      type: previewRoundType(createRoundType(() => BUILT_IN_KINDS)),
      presenter,
      store: createMemoryFormStore(
        { now: () => 1_000_000 },
        () => (++hexCount).toString(16).padStart(8, '0'),
        posixPaths,
      ),
      wake: NO_FORM_WAKE,
      defaultDeadlineSeconds: () => 240,
      timers: globalTimers,
      clock: { now: () => 1_000_000 },
      log: () => {},
    });
    void service
      .startSession({
        id: 'preview-row',
        info: { sessionId: 'layout-preview', projectDir: null },
      })
      .open(args, null, new AbortController().signal);
    await vi.advanceTimersByTimeAsync(0);
    return presenter.latest().form;
  }

  // Catches: the preview's service left on the bare round type, so the sample
  // shows no probe card, or a saved round replayed with the sample's probes.
  it.each([
    {
      case: 'the sample',
      args: PREVIEW_ROUND_ARGS,
      expected: PREVIEW_ROUND_PROBES,
    },
    {
      case: "the demo's sample under its own heading",
      args: DEMO_ROUND_ARGS,
      expected: PREVIEW_ROUND_PROBES,
    },
    { case: 'a saved round', args: FIRST_SAVED, expected: undefined },
  ])(
    "the preview's service shows $case with its fixed probes or none",
    async ({ args, expected }) => {
      const shown = await shownFor(args);

      expect(shown.probes).toEqual(expected);
    },
  );
});
