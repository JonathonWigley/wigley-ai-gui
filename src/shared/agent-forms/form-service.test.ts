import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  AgentFormAnsweredBy,
  AgentFormAutoAnswer,
  AgentFormOwnerInfo,
  AgentFormPayloadContext,
  AgentFormPostedApproval,
  AgentFormReview,
  AgentFormRoute,
  AgentFormRouting,
  AgentFormSession,
  AgentFormSubmitContext,
  AgentFormType,
  AgentFormWake,
  HeldAgentAnswers,
  HeldAgentForm,
  PresentedAgentForm,
} from '../../contracts/agent-forms';
import type { Timers } from '../../contracts/ambient';
import type { PluginLog } from '../../contracts/log';
import { appNoteBlock } from '../app-note';
import { isJsonObject } from '../json';
import { createMemoryFiles, type MemoryFiles } from '../memory-files';
import { posixPaths } from '../paths/posix-paths';
import { NO_CLAIMS } from './form-owner.test-support';
import {
  createFormPages,
  type KeepFormPages,
  type TakePagePictures,
} from './form-pages';
import {
  afterLoad,
  cancelOpenForm,
  createAgentFormService,
  MESSAGE_QUEUE_TIMEOUT_MS,
} from './form-service';
import {
  type AgentFormOwnerRef,
  type AgentFormStore,
  createFolderFormStore,
  type SavedAgentForm,
  type SavedOutcome,
} from './form-store';
import { globalTimers } from './global-timers.test-support';
import { ScriptedFormPresenter } from './scripted-presenter';
import {
  recordingFieldsHooks,
  TEST_FORM_ERROR_NAME,
  TEST_FORM_TYPE,
  type TestBody,
  type TestForm,
  type TestPayload,
} from './test-form-type';

const DEFAULT_DEADLINE_SECONDS = 240;

const SESSION: AgentFormOwnerInfo = {
  sessionId: 'session-1',
  projectDir: '/work/wigley',
};

const OWNER: AgentFormOwnerRef = { ...SESSION, rowId: 'app-1' };

const NAMING_ARGS = {
  heading: 'Naming decisions',
  items: ['module_a or module_b'],
};

const PLACEMENT_ARGS = {
  heading: 'Placement decisions',
  items: ['where it lives'],
};

const SCOPE_ARGS = {
  heading: 'Scope decisions',
  items: ['what it covers'],
};

function body(note: string): TestBody {
  return { note };
}

const HALF_BODY = body('half done');

// A payload context naming any form, for a payload whose form id the test
// does not check.
const ANY_FORM: AgentFormPayloadContext = {
  formId: expect.any(String),
  finishedWaiting: 0,
};

function parse(args: unknown): TestForm {
  return TEST_FORM_TYPE.parse(args);
}

function fingerprintOf(args: unknown): string {
  return TEST_FORM_TYPE.fingerprint(parse(args));
}

const formsDir = '/forms';
let files: MemoryFiles;
let nowMs: number;
let hexCount: number;
let presenter: ScriptedFormPresenter<TestForm, TestBody>;
let store: AgentFormStore;
// Each `(sessionId, text)` the service woke its session with.
let wakes: [string, string][];
// Whether the test wakes can wake their session, so each call it makes
// returns at once; false at the start of every test.
let canWake: boolean;

const wake: AgentFormWake = {
  canWake: () => canWake,
  formFinishedUnheard: (sessionId, text) => {
    wakes.push([sessionId, text]);
    return Promise.resolve(true);
  },
  sendBeforeAnswers: () => Promise.resolve(false),
};

function newService(
  timers: Timers = globalTimers,
  more: {
    routing?: AgentFormRouting<TestForm, TestBody>;
    type?: AgentFormType<TestForm, TestBody, TestPayload>;
    wake?: AgentFormWake;
    log?: PluginLog;
    autoAnswer?: AgentFormAutoAnswer<TestForm, TestBody, TestPayload>;
    clock?: { now: () => number };
    keepPages?: KeepFormPages;
    takePictures?: TakePagePictures;
  } = {},
) {
  return createAgentFormService({
    type: TEST_FORM_TYPE,
    presenter,
    store,
    wake,
    defaultDeadlineSeconds: () => DEFAULT_DEADLINE_SECONDS,
    timers,
    ...more,
  });
}

// A folder store over the test's files, as an app run opens it.
function newStore(): AgentFormStore {
  return createFolderFormStore({
    files,
    dir: formsDir,
    clock: { now: () => nowMs },
    randomHex: () => (++hexCount).toString(16).padStart(8, '0'),
    paths: posixPaths,
    log: () => {},
  });
}

// A session of a service built with `more`, on the test clock and logging
// nowhere unless `more` names them, for the app id `appId`.
function sessionOf(
  more: Parameters<typeof newService>[1],
  appId = 'app-1',
  info: AgentFormOwnerInfo = SESSION,
): AgentFormSession<TestPayload> {
  return newService(globalTimers, {
    log: () => {},
    clock: { now: () => nowMs },
    ...more,
  }).startSession({
    id: appId,
    info,
  });
}

function startSession(
  info: Partial<AgentFormOwnerInfo> = {},
): AgentFormSession<TestPayload> {
  return newService().startSession({
    id: 'app-1',
    info: { ...SESSION, ...info },
  });
}

// Every form goes to 'app-1''s popup with `flags`, another session's included.
function routingTo(
  flags: Pick<AgentFormRoute, 'hold' | 'holdAnswers'>,
): AgentFormRouting<TestForm, TestBody> {
  return {
    routeOf: () => ({
      presentIn: 'app-1',
      label: 'Form from gamma 2',
      ...flags,
    }),
    onChanged: () => ({ dispose: () => {} }),
    held: () => {},
    answersHeld: () => {},
  };
}

const SHOWN_HERE = routingTo({ hold: false, holdAnswers: false });

function live(): AbortSignal {
  return new AbortController().signal;
}

// The form's file once every queued write has landed.
async function savedFile(formId: string): Promise<Record<string, unknown>> {
  await store.flushed();
  return JSON.parse(await files.read(`${formsDir}/${formId}.json`));
}

// The newest saved file for a form, which the test expects to exist.
function newestSaved(formFingerprint: string): SavedAgentForm {
  const record = store.newestFor(formFingerprint);
  expect(record).not.toBeNull();
  return record as SavedAgentForm;
}

// The draft the latest shown form opened with, which the test expects to exist.
function latestDraft(): TestBody {
  const { draft } = presenter.latest();
  expect(draft).not.toBeNull();
  return draft as TestBody;
}

// The ids of the forms the presenter showed, in show order.
function shownIds(): string[] {
  return presenter.shown.map((shown) => shown.formId);
}

// Naming and placement forms an earlier app run left open, the placement one
// later.
function saveTwoLeftOpen(): {
  naming: SavedAgentForm;
  placement: SavedAgentForm;
} {
  const naming = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
  nowMs += 1_000_000;
  const placement = saveEarlier(PLACEMENT_ARGS, 'open', HALF_BODY);
  return { naming, placement };
}

// A form an earlier app run left on disk.
function saveEarlier(
  args: unknown,
  outcome: SavedOutcome,
  saved: TestBody,
  owner: AgentFormOwnerRef = OWNER,
  answeredBy: AgentFormAnsweredBy = 'user',
  rework: unknown = null,
): SavedAgentForm {
  const record = store.create(owner, fingerprintOf(args), args, saved, null);
  if (outcome !== 'open') {
    store.finish(record, outcome, saved, answeredBy, rework);
  }
  return record;
}

// Runs out the soft deadline of every call waiting now.
async function expireDeadline(seconds = DEFAULT_DEADLINE_SECONDS) {
  await vi.advanceTimersByTimeAsync(seconds * 1000);
}

// The naming form left open after its only call returned a draft.
async function openPastDraft(session: AgentFormSession<TestPayload>) {
  const first = session.open(NAMING_ARGS, null, live());
  const naming = presenter.latest();
  await expireDeadline();
  expect((await first).outcome).toBe('draft');
  return naming.formId;
}

// Sends `args` in a call that returns at once, its wake able to wake the
// session for that call alone, returning the id of the form it shows.
async function sendAtOnce(
  session: AgentFormSession<TestPayload>,
  args: unknown,
): Promise<string> {
  const before = canWake;
  canWake = true;
  try {
    await session.open(args, null, live());
  } finally {
    canWake = before;
  }
  return presenter.latest().formId;
}

// Tracks whether a call has answered yet.
function watch(pending: Promise<TestPayload>): { settled: boolean } {
  const state = { settled: false };
  const markSettled = () => {
    state.settled = true;
  };
  void pending.then(markSettled, markSettled);
  return state;
}

beforeEach(() => {
  vi.useFakeTimers();
  nowMs = 1_000_000;
  files = createMemoryFiles({ now: () => nowMs });
  hexCount = 0;
  wakes = [];
  canWake = false;
  presenter = new ScriptedFormPresenter();
  store = newStore();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('a form whose html block names a page file', () => {
  const PAGE = '/work/page.html';
  const PAGE_ARGS = {
    heading: 'Pick a look',
    items: [`Two looks:\n\`\`\`html\n${PAGE}\n\`\`\``],
  };

  function pageSession(
    routing?: AgentFormRouting<TestForm, TestBody>,
    info?: AgentFormOwnerInfo,
    takePictures?: TakePagePictures,
  ): AgentFormSession<TestPayload> {
    canWake = true;
    const more = {
      ...(routing === undefined ? {} : { routing }),
      ...(takePictures === undefined ? {} : { takePictures }),
      keepPages: createFormPages({
        files,
        paths: posixPaths,
        homeDir: '/home/me',
        dir: formsDir,
      }),
    };
    return sessionOf(more, 'app-1', info);
  }

  // The page the latest shown form's block names, as the window reads it.
  function shownPage(): Promise<string> {
    return files.read(presenter.latest().form.items[0].split('\n')[2]);
  }

  it('shows the page as it was when sent, and saves the args as sent', async () => {
    await files.write(PAGE, '<p>first</p>');
    await pageSession().open(PAGE_ARGS, null, live());
    await files.write(PAGE, '<p>later</p>');

    const { formId } = presenter.latest();
    expect(await shownPage()).toBe('<p>first</p>');
    const saved = await savedFile(formId);
    expect(saved.args).toEqual(PAGE_ARGS);
    expect(JSON.stringify(saved)).not.toContain('<p>');
  });

  it('shows the same copy when an app restart reopens the form', async () => {
    await files.write(PAGE, '<p>first</p>');
    await pageSession().open(PAGE_ARGS, null, live());
    await store.flushed();
    files.remove(PAGE);
    presenter = new ScriptedFormPresenter();
    store = newStore();
    await store.load();

    await pageSession().collect(null, live());

    expect(await shownPage()).toBe('<p>first</p>');
  });

  it('hands a held form over with the path as sent', async () => {
    await files.write(PAGE, '<p>first</p>');
    const held: HeldAgentForm<TestForm>[] = [];
    const session = pageSession({
      ...routingTo({ hold: true, holdAnswers: false }),
      held: (form) => held.push(form),
    });

    await session.open(PAGE_ARGS, null, live());

    expect(held.map(({ form }) => form)).toEqual([parse(PAGE_ARGS)]);
  });

  it('takes pictures off the copies, hands them over with the held form and keeps them over a restart', async () => {
    await files.write(PAGE, '<p>first</p>');
    const held: HeldAgentForm<TestForm>[] = [];
    const routing = {
      ...routingTo({ hold: true, holdAnswers: false }),
      held: (form: HeldAgentForm<TestForm>) => held.push(form),
    };
    const session = pageSession(routing, undefined, {
      needs: () => true,
      take: async (args, copies) => ({
        [PAGE]: [
          {
            path: '/shot.png',
            alt: `${(args as TestForm).heading}: ${await files.read(copies[PAGE])}`,
            isReference: true,
          },
        ],
      }),
    });
    await session.open(PAGE_ARGS, null, live());
    await store.flushed();
    files.remove(PAGE);
    store = newStore();
    await store.load();
    await pageSession(routing).collect(null, live());

    const pagePictures = {
      [PAGE]: [
        {
          path: '/shot.png',
          alt: 'Pick a look: <p>first</p>',
          isReference: true,
        },
      ],
    };
    expect(held.map((form) => form.pagePictures)).toEqual([
      pagePictures,
      pagePictures,
    ]);
  });

  it('opens nothing when a page cannot count', async () => {
    await files.write(PAGE, '<p>first</p>');
    const session = pageSession(undefined, undefined, {
      needs: () => true,
      take: () => Promise.reject(new Error('draws nothing')),
    });

    await expect(session.open(PAGE_ARGS, null, live())).rejects.toThrow(
      'draws nothing',
    );
    expect(presenter.shown).toEqual([]);
  });

  it('re-attaches the same send, and opens another form once the page changed', async () => {
    await files.write(PAGE, '<p>first</p>');
    const session = pageSession();
    await session.open(PAGE_ARGS, null, live());
    await session.open(PAGE_ARGS, null, live());
    expect(presenter.shown).toHaveLength(1);

    await files.write(PAGE, '<p>second</p>');
    await session.open(PAGE_ARGS, null, live());

    expect(presenter.shown).toHaveLength(2);
    expect(await shownPage()).toBe('<p>second</p>');
  });

  it('opens before a plain form sent right after it', async () => {
    await files.write(PAGE, '<p>first</p>');
    const session = pageSession();

    await Promise.all([
      session.open(PAGE_ARGS, null, live()),
      session.open({ heading: 'Plain', items: ['x'] }, null, live()),
    ]);

    expect(presenter.shown.map(({ form }) => form.heading)).toEqual([
      PAGE_ARGS.heading,
      'Plain',
    ]);
  });

  it('opens before a collect sent right after it', async () => {
    await files.write(PAGE, '<p>first</p>');
    const session = pageSession();

    const [, collected] = await Promise.all([
      session.open(PAGE_ARGS, null, live()),
      session.collect(null, live()),
    ]);

    expect(collected).toMatchObject({ outcome: 'open' });
  });

  it('goes back when its session moved to a new host id during the copy', async () => {
    await files.write(PAGE, '<p>first</p>');
    const info = { ...SESSION };
    const session = pageSession(undefined, info);

    const pending = session.open(PAGE_ARGS, null, live());
    info.sessionId = 'host-moved';

    await expect(pending).rejects.toThrow(/new host id/);
    expect(presenter.shown).toEqual([]);
  });

  it('goes back naming a page that never reads, and lets the next form open', async () => {
    vi.spyOn(files, 'readStart').mockReturnValue(new Promise(() => {}));
    await files.write(PAGE, '<p>first</p>');
    const session = pageSession();

    const stuck = expect(session.open(PAGE_ARGS, null, live())).rejects.toThrow(
      PAGE,
    );
    const next = session.open({ heading: 'Plain', items: ['x'] }, null, live());
    await vi.runOnlyPendingTimersAsync();

    await stuck;
    await next;
    expect(presenter.shown.map(({ form }) => form.heading)).toEqual(['Plain']);
  });

  it('goes back naming a page that cannot be read, opening nothing', async () => {
    await expect(pageSession().open(PAGE_ARGS, null, live())).rejects.toThrow(
      PAGE,
    );

    expect(presenter.shown).toEqual([]);
    expect(store.all()).toEqual([]);
  });
});

describe('open', () => {
  it('returns the submitted answers as the payload', async () => {
    const session = startSession();

    const pending = session.open(NAMING_ARGS, null, live());
    presenter.submit(presenter.latest().formId, body('choice 1'));

    expect(await pending).toEqual(
      TEST_FORM_TYPE.payload(
        parse(NAMING_ARGS),
        'submitted',
        body('choice 1'),
        false,
        'user',
        ANY_FORM,
      ),
    );
  });

  it('shows a new form for its session, labelled with its project folder and no draft', () => {
    void startSession().open(NAMING_ARGS, null, live());

    expect(presenter.latest()).toMatchObject({
      sessionId: 'app-1',
      label: 'wigley · Naming decisions',
      form: parse(NAMING_ARGS),
      draft: null,
    });
  });

  it('labels a form with its heading alone when the session has no project', () => {
    void startSession({ projectDir: null }).open(NAMING_ARGS, null, live());

    expect(presenter.latest().label).toBe('Naming decisions');
  });

  it("saves a new form's file with its calling tool use id, or null without one", async () => {
    const session = startSession();
    void session.open(NAMING_ARGS, 'toolu_first', live());
    const first = presenter.latest().formId;
    void startSession().open(PLACEMENT_ARGS, null, live());
    const second = presenter.latest().formId;

    expect((await savedFile(first)).tool_use_id).toBe('toolu_first');
    expect((await savedFile(second)).tool_use_id).toBeNull();
  });

  it("opens a second call's form only once the user finishes the first", async () => {
    const session = startSession();
    const first = session.open(NAMING_ARGS, null, live());
    const second = session.open(PLACEMENT_ARGS, null, live());
    await vi.advanceTimersByTimeAsync(0);
    expect(presenter.shown).toHaveLength(1);
    const naming = presenter.latest();

    presenter.submit(naming.formId, body('choice 1'));
    expect(await first).toEqual(
      TEST_FORM_TYPE.payload(
        parse(NAMING_ARGS),
        'submitted',
        body('choice 1'),
        false,
        'user',
        ANY_FORM,
      ),
    );
    await vi.advanceTimersByTimeAsync(0);

    expect(presenter.shown).toHaveLength(2);
    expect(presenter.latest().form).toEqual(parse(PLACEMENT_ARGS));
    presenter.submit(presenter.latest().formId, body('choice 2'));
    expect((await second).note).toBe('choice 2');
  });

  it('runs the next call after one that rejected', async () => {
    const session = startSession();
    const malformed = session.open({ heading: 'H' }, null, live());
    void session.open(NAMING_ARGS, null, live());

    await expect(malformed).rejects.toMatchObject({
      name: TEST_FORM_ERROR_NAME,
    });
    await vi.advanceTimersByTimeAsync(0);
    expect(presenter.shown).toHaveLength(1);
  });

  it('closes the form in the window once the user cancels it', async () => {
    const pending = startSession().open(NAMING_ARGS, null, live());
    const shown = presenter.latest();
    presenter.cancel(shown.formId, body(''));

    expect((await pending).outcome).toBe('cancelled');
    expect(presenter.closed).toEqual([shown.formId]);
  });

  it.each([
    { typed: 'half', note: 'half' },
    { typed: null, note: '' },
  ])(
    'cancel returns cancelled to the waiting call with the latest body: $typed',
    async ({ typed, note }) => {
      const pending = startSession().open(NAMING_ARGS, null, live());
      const shown = presenter.latest();
      if (typed !== null) {
        presenter.draft(shown.formId, body(typed));
      }

      presenter.cancelHold(shown.formId);
      presenter.cancelHold(shown.formId);
      const payload = await pending;

      expect(payload.outcome).toBe('cancelled');
      expect(payload.note).toBe(note);
      expect(presenter.closed).toEqual([shown.formId]);
    },
  );
});

describe('the soft deadline', () => {
  it('hands back a draft at the default deadline and leaves the form open', async () => {
    const pending = startSession().open(NAMING_ARGS, null, live());
    const call = watch(pending);

    await vi.advanceTimersByTimeAsync(DEFAULT_DEADLINE_SECONDS * 1000 - 1);
    expect(call.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    const payload = await pending;
    expect(payload.outcome).toBe('draft');
    expect(presenter.closed).toEqual([]);
  });

  it.each([
    { case: 'held at start', isSetAfterStart: false },
    { case: 'set after start, as a relay join does', isSetAfterStart: true },
  ])(
    "waits as long as the host record's deadline says: $case",
    async ({ isSetAfterStart }) => {
      const host = { deadline_seconds: 300 };
      const info: AgentFormOwnerInfo = isSetAfterStart
        ? { ...SESSION }
        : { ...SESSION, host };
      const session = newService().startSession({ id: 'app-1', info });
      if (isSetAfterStart) {
        info.host = host;
      }
      const pending = session.open(NAMING_ARGS, null, live());
      const call = watch(pending);

      await expireDeadline(DEFAULT_DEADLINE_SECONDS);
      expect(call.settled).toBe(false);
      await expireDeadline(300 - DEFAULT_DEADLINE_SECONDS);

      expect((await pending).outcome).toBe('draft');
    },
  );

  it.each([0, -5, '300', null, Number.NaN])(
    'uses the default for a host deadline of %s',
    async (deadlineSeconds) => {
      const pending = startSession({
        host: { deadline_seconds: deadlineSeconds },
      }).open(NAMING_ARGS, null, live());
      const call = watch(pending);

      await vi.advanceTimersByTimeAsync(DEFAULT_DEADLINE_SECONDS * 1000 - 1);
      expect(call.settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);

      expect(call.settled).toBe(true);
      expect((await pending).outcome).toBe('draft');
    },
  );

  it('waits the longest timer delay for a host deadline past the 32-bit limit', async () => {
    const longestDelayMs = 2147483647;
    const pending = startSession({
      host: { deadline_seconds: 2_147_484 },
    }).open(NAMING_ARGS, null, live());
    const call = watch(pending);

    await expireDeadline();
    expect(call.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(
      longestDelayMs - DEFAULT_DEADLINE_SECONDS * 1000 - 1,
    );
    expect(call.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect((await pending).outcome).toBe('draft');
  });

  it('runs its deadline through the timers it is given', async () => {
    const runs: { run: () => void; ms: number }[] = [];
    const timers: Timers = {
      set(run, ms) {
        runs.push({ run, ms });
        return runs.length;
      },
      clear: () => {},
    };
    const pending = newService(timers)
      .startSession({ id: 'app-1', info: SESSION })
      .open(NAMING_ARGS, null, live());

    expect(runs.map(({ ms }) => ms)).toEqual([DEFAULT_DEADLINE_SECONDS * 1000]);
    runs[0].run();

    expect((await pending).outcome).toBe('draft');
  });

  it('leaves no timer pending once a call settles', async () => {
    const session = startSession();
    const first = session.open(NAMING_ARGS, null, live());
    const queued = session.open(PLACEMENT_ARGS, null, live());
    presenter.submit(presenter.latest().formId, body('choice 1'));
    await first;
    await vi.advanceTimersByTimeAsync(0);
    presenter.submit(presenter.latest().formId, body('choice 2'));

    await queued;

    expect(vi.getTimerCount()).toBe(0);
  });

  it('carries the latest draft the user saved', async () => {
    const pending = startSession().open(NAMING_ARGS, null, live());
    presenter.draft(presenter.latest().formId, body('w'));

    await expireDeadline();
    const payload = await pending;

    expect(payload.outcome).toBe('draft');
    expect(payload.note).toBe('w');
  });
});

describe('collect', () => {
  it('returns no_form when nothing was sent', async () => {
    const payload = await startSession().collect(null, live());

    expect(payload.outcome).toBe('no_form');
  });

  it('re-attaches to a draft without showing the form again', async () => {
    const session = startSession();
    const first = session.open(NAMING_ARGS, null, live());
    const shown = presenter.latest();
    await expireDeadline();
    expect((await first).outcome).toBe('draft');

    const second = session.collect(null, live());
    presenter.submit(shown.formId, body('choice 1'));

    expect((await second).outcome).toBe('submitted');
    expect(presenter.shown).toHaveLength(1);
  });

  it('wakes two calls waiting on one form with the same answers, marking the file returned', async () => {
    const session = startSession();
    const asking = session.open(NAMING_ARGS, null, live());
    const collecting = session.collect(null, live());
    const shown = presenter.latest();

    presenter.submit(shown.formId, body('choice 1'));
    const [fromAsk, fromCollect] = await Promise.all([asking, collecting]);

    expect(fromAsk.outcome).toBe('submitted');
    expect(fromCollect.outcome).toBe('submitted');
    expect(fromCollect.note).toEqual(fromAsk.note);
    expect(newestSaved(fingerprintOf(NAMING_ARGS)).returned).toBe(true);
    expect(presenter.closed).toEqual([shown.formId]);
  });

  it('replays the last submitted answers', async () => {
    const session = startSession();
    const pending = session.open(NAMING_ARGS, null, live());
    presenter.submit(presenter.latest().formId, body('choice 2'));
    const first = await pending;

    expect(await session.collect(null, live())).toEqual(first);
    expect(presenter.shown).toHaveLength(1);
  });

  it('returns the open form at once in a session the wake can wake', async () => {
    const session = startSession();
    void session.open(NAMING_ARGS, null, live());
    presenter.draft(presenter.latest().formId, body('still checking'));

    canWake = true;
    const payload = await session.collect(null, live());

    expect(payload.outcome).toBe('open');
    expect(payload.note).toBe('still checking');
  });

  it('reports a form the user submitted after its draft', async () => {
    const session = startSession();
    const first = session.open(NAMING_ARGS, null, live());
    const shown = presenter.latest();
    await expireDeadline();
    await first;
    presenter.submit(shown.formId, body('done'));

    const payload = await session.collect(null, live());

    expect(payload.outcome).toBe('submitted');
    expect(payload.note).toBe('done');
  });

  it('answers an aborted call with a draft', async () => {
    const session = startSession();
    const controller = new AbortController();
    const first = session.open(NAMING_ARGS, null, controller.signal);
    presenter.draft(presenter.latest().formId, body('choice 2'));

    controller.abort();
    const payload = await first;

    expect(payload.outcome).toBe('draft');
    expect(payload.note).toBe('choice 2');
  });

  // Breaks if collect returns the wrong form, waits when it should not, or
  // takes a form a live session holds.
  it.each<{
    case: string;
    collect: () => Promise<{ call: Promise<TestPayload>; formId: string }>;
    waits?: boolean;
    expected: (formId: string) => Partial<TestPayload>;
  }>([
    {
      case: 'an open form, waiting on it',
      collect: async () => {
        const session = startSession();
        const formId = await sendAtOnce(session, NAMING_ARGS);
        return { call: session.collect(formId, live()), formId };
      },
      waits: true,
      expected: (formId) => ({
        outcome: 'submitted',
        note: 'answered',
        formId,
      }),
    },
    {
      case: 'an open form in a session the wake can wake, open and not draft',
      collect: async () => {
        canWake = true;
        const session = startSession();
        const formId = await sendAtOnce(session, NAMING_ARGS);
        return { call: session.collect(formId, live()), formId };
      },
      expected: (formId) => ({ outcome: 'open', formId }),
    },
    {
      case: 'a finished form',
      collect: async () => {
        const session = startSession();
        const formId = await sendAtOnce(session, NAMING_ARGS);
        presenter.submit(formId, body('done'));
        return { call: session.collect(formId, live()), formId };
      },
      expected: (formId) => ({ outcome: 'submitted', note: 'done', formId }),
    },
    {
      case: 'a returned form again',
      collect: async () => {
        const session = startSession();
        const asking = session.open(NAMING_ARGS, null, live());
        const formId = presenter.latest().formId;
        presenter.submit(formId, body('done'));
        await asking;
        const placement = await sendAtOnce(session, PLACEMENT_ARGS);
        presenter.submit(placement, body('later'));
        await session.collect(placement, live());
        return { call: session.collect(formId, live()), formId };
      },
      expected: (formId) => ({ outcome: 'submitted', note: 'done', formId }),
    },
    {
      case: 'a form an earlier app run left open, reopened',
      collect: async () => {
        const formId = saveEarlier(NAMING_ARGS, 'open', HALF_BODY).id;
        canWake = true;
        return {
          call: startSession().collect(formId, live()),
          formId,
        };
      },
      expected: (formId) => ({ outcome: 'open', note: 'half done', formId }),
    },
    {
      case: 'the open re-send of a form an earlier app run left open, not that file reopened',
      collect: async () => {
        const leftOpen = saveEarlier(NAMING_ARGS, 'open', HALF_BODY).id;
        const session = startSession();
        const formId = await sendAtOnce(session, NAMING_ARGS);
        canWake = true;
        return { call: session.collect(leftOpen, live()), formId };
      },
      expected: (formId) => ({ outcome: 'open', formId }),
    },
    {
      case: 'no form for an open file another live session holds',
      collect: async () => {
        const { id: formId } = saveEarlier(NAMING_ARGS, 'open', HALF_BODY, {
          ...OWNER,
          rowId: null,
        });
        const service = newService();
        const other = service.startSession({ id: 'app-2', info: SESSION });
        canWake = true;
        await other.collect(null, live());
        const session = service.startSession({ id: 'app-1', info: SESSION });
        return { call: session.collect(formId, live()), formId };
      },
      expected: () => ({ outcome: 'no_form' }),
    },
    {
      case: 'no form for an open file reported unreadable',
      collect: async () => {
        const formId = store.create(
          OWNER,
          'unparseable',
          { heading: 'Old review', items: [] },
          HALF_BODY,
          null,
        ).id;
        const session = startSession();
        await expect(session.collect(formId, live())).rejects.toThrow(
          /Old review/,
        );
        return { call: session.collect(formId, live()), formId };
      },
      expected: () => ({ outcome: 'no_form' }),
    },
    {
      case: "no form for another session's id",
      collect: async () => {
        const formId = saveEarlier(NAMING_ARGS, 'submitted', body('theirs'), {
          rowId: 'app-9',
          sessionId: 'session-9',
          projectDir: SESSION.projectDir,
        }).id;
        return {
          call: startSession().collect(formId, live()),
          formId,
        };
      },
      expected: () => ({ outcome: 'no_form' }),
    },
  ])('with a round id returns $case', async ({ collect, waits, expected }) => {
    const { call, formId } = await collect();
    const state = watch(call);
    await vi.advanceTimersByTimeAsync(0);

    expect(state.settled).toBe(waits !== true);
    if (waits === true) {
      presenter.submit(formId, body('answered'));
    }
    expect(await call).toMatchObject(expected(formId));
  });

  // Breaks if finished forms go out in open order, the second is lost, or
  // the count of those still waiting is wrong.
  it.each<{ case: string; finishOrder: ('naming' | 'placement')[] }>([
    { case: 'finished in open order', finishOrder: ['naming', 'placement'] },
    { case: 'finished in reverse', finishOrder: ['placement', 'naming'] },
  ])(
    'without a round id returns finished forms oldest first, counting the rest: $case',
    async ({ finishOrder }) => {
      const session = startSession();
      const ids = {
        naming: await sendAtOnce(session, NAMING_ARGS),
        placement: await sendAtOnce(session, PLACEMENT_ARGS),
      };
      const [first, second] = finishOrder.map((form) => ids[form]);
      presenter.submit(first, body('first'));
      nowMs = 2_000_000;
      presenter.submit(second, body('second'));

      expect(await session.collect(null, live())).toMatchObject({
        formId: first,
        note: 'first',
        finishedWaiting: 1,
      });
      expect(await session.collect(null, live())).toMatchObject({
        formId: second,
        note: 'second',
        finishedWaiting: 0,
      });
    },
  );

  // Breaks if a map form jumps ahead of an older finished file.
  it('without a round id puts a store file before a later map form', async () => {
    const session = startSession();
    const placement = await sendAtOnce(session, PLACEMENT_ARGS);
    const earlier = saveEarlier(NAMING_ARGS, 'submitted', HALF_BODY);
    nowMs = 2_000_000;
    presenter.submit(placement, body('placed'));

    expect(await session.collect(null, live())).toMatchObject({
      formId: earlier.id,
      finishedWaiting: 1,
    });
    expect(await session.collect(null, live())).toMatchObject({
      formId: placement,
      finishedWaiting: 0,
    });
  });

  // Breaks if a session the wake can wake blocks in collect, or a type that
  // takes no round ids, as the primer and the audio picker, gets a draft
  // there instead of `open`.
  const { takesRoundIds: _takesRoundIds, ...withoutRoundIds } = TEST_FORM_TYPE;
  it.each<{
    case: string;
    type: AgentFormType<TestForm, TestBody, TestPayload>;
  }>([
    { case: 'a type that takes round ids', type: TEST_FORM_TYPE },
    { case: 'a type that takes no round ids', type: withoutRoundIds },
  ])(
    'in a session the wake can wake returns the open form at once: $case',
    async ({ type }) => {
      canWake = true;
      const session = sessionOf({ type });
      const naming = await sendAtOnce(session, NAMING_ARGS);

      const collecting = session.collect(null, live());
      const state = watch(collecting);
      await vi.advanceTimersByTimeAsync(0);

      expect(state.settled).toBe(true);
      expect(await collecting).toMatchObject({
        outcome: 'open',
        formId: naming,
      });
    },
  );
});

describe('a call the host cancels', () => {
  it('closes its form in the window and keeps the draft in the open file', async () => {
    const session = startSession();
    const host = new AbortController();
    const asking = session.open(NAMING_ARGS, null, host.signal);
    const naming = presenter.latest();
    presenter.draft(naming.formId, body('half'));

    host.abort();
    await asking;

    expect(presenter.closed).toEqual([naming.formId]);
    expect(await savedFile(naming.formId)).toMatchObject({
      outcome: 'open',
      body: { note: 'half' },
    });
  });

  it("shows the session's next form at once", async () => {
    const session = startSession();
    const host = new AbortController();
    const asking = session.open(NAMING_ARGS, null, host.signal);

    host.abort();
    await asking;
    void session.open(PLACEMENT_ARGS, null, live());
    await vi.advanceTimersByTimeAsync(0);

    expect(presenter.shown).toHaveLength(2);
    expect(presenter.latest().form).toEqual(parse(PLACEMENT_ARGS));
  });

  it('opens a different form queued behind it at once', async () => {
    const session = startSession();
    const host = new AbortController();
    const asking = session.open(NAMING_ARGS, null, host.signal);
    const naming = presenter.latest();
    void session.open(PLACEMENT_ARGS, null, live());

    host.abort();
    await asking;
    await vi.advanceTimersByTimeAsync(0);

    expect(presenter.closed).toEqual([naming.formId]);
    expect(presenter.latest().form).toEqual(parse(PLACEMENT_ARGS));
  });

  it('keeps the form open for a re-send of it queued behind the cancelled call', async () => {
    const session = startSession();
    const host = new AbortController();
    const asking = session.open(NAMING_ARGS, null, host.signal);
    const naming = presenter.latest();
    const resent = session.open(NAMING_ARGS, null, live());

    host.abort();
    await asking;
    await vi.advanceTimersByTimeAsync(0);

    expect(presenter.closed).toEqual([]);
    expect(presenter.shown).toHaveLength(1);
    presenter.submit(naming.formId, body('choice 1'));
    expect((await resent).outcome).toBe('submitted');
  });

  it('stops counting a queued re-send the host cancels, so cancelling the call ahead closes the form', async () => {
    const session = startSession();
    const host = new AbortController();
    const asking = session.open(NAMING_ARGS, null, host.signal);
    const naming = presenter.latest();
    const resendHost = new AbortController();
    const resent = session.open(NAMING_ARGS, null, resendHost.signal);

    resendHost.abort();
    await expect(resent).rejects.toThrow(/open_form/);
    expect(presenter.closed).toEqual([]);
    host.abort();
    await asking;

    expect(presenter.closed).toEqual([naming.formId]);
  });

  it('closes a form left open after its deadline draft once a collect on it is cancelled', async () => {
    const session = startSession();
    const asking = session.open(NAMING_ARGS, null, live());
    const naming = presenter.latest();
    await expireDeadline();
    await asking;
    const host = new AbortController();
    const collecting = session.collect(null, host.signal);

    host.abort();
    await collecting;

    expect(presenter.closed).toEqual([naming.formId]);
  });

  it('answers a collect with no_form and shows nothing new', async () => {
    const session = startSession();
    const host = new AbortController();
    const asking = session.open(NAMING_ARGS, null, host.signal);
    presenter.draft(presenter.latest().formId, body('choice 2'));
    host.abort();
    await asking;

    const payload = await session.collect(null, live());

    expect(payload.outcome).toBe('no_form');
    expect(presenter.shown).toHaveLength(1);
  });

  it('opens the form pre-filled when it is sent again', async () => {
    const session = startSession();
    const host = new AbortController();
    const asking = session.open(NAMING_ARGS, null, host.signal);
    presenter.draft(presenter.latest().formId, body('choice 2'));
    host.abort();
    await asking;

    void session.open(NAMING_ARGS, null, live());

    expect(presenter.shown).toHaveLength(2);
    expect(latestDraft()).toEqual(body('choice 2'));
  });

  it('keeps the form open while another call still waits on it', async () => {
    const session = startSession();
    const host = new AbortController();
    const asking = session.open(NAMING_ARGS, null, host.signal);
    const naming = presenter.latest();
    const collecting = session.collect(null, live());

    host.abort();
    await asking;

    expect(presenter.closed).toEqual([]);
    presenter.submit(naming.formId, body('choice 1'));
    expect((await collecting).outcome).toBe('submitted');
  });

  it('returns and marks returned a form the user finished in the same tick', async () => {
    const session = startSession();
    const host = new AbortController();
    const asking = session.open(NAMING_ARGS, null, host.signal);
    const naming = presenter.latest();
    presenter.submit(naming.formId, body('choice 1'));

    host.abort();

    expect((await asking).outcome).toBe('submitted');
    expect((await savedFile(naming.formId)).returned).toBe(true);
  });

  it('leaves the open form be when a call queued behind it is cancelled', async () => {
    const session = startSession();
    void session.open(NAMING_ARGS, null, live());
    const host = new AbortController();
    const queued = session.open(PLACEMENT_ARGS, null, host.signal);

    host.abort();
    await expect(queued).rejects.toThrow(/open_form/);

    expect(presenter.closed).toEqual([]);
  });

  it("leaves the form open when a queued re-send's own deadline wakes it", async () => {
    const session = startSession();
    void session.open(NAMING_ARGS, null, live());
    const naming = presenter.latest();
    await vi.advanceTimersByTimeAsync(100_000);
    const resent = session.open(NAMING_ARGS, null, live());

    await expireDeadline();
    expect((await resent).outcome).toBe('draft');

    expect(presenter.closed).toEqual([]);
    expect((await savedFile(naming.formId)).outcome).toBe('open');
  });
});

describe('re-sending a form', () => {
  it('re-attaches to the open form under a reworded heading, keeping its first tool use id', async () => {
    const session = startSession();
    const first = session.open(NAMING_ARGS, 'toolu_first', live());
    const shown = presenter.latest();
    await expireDeadline();
    await first;

    const second = session.open(
      { ...NAMING_ARGS, heading: 'Reworded heading' },
      'toolu_resent',
      live(),
    );
    presenter.submit(shown.formId, body('choice 1'));

    expect((await second).outcome).toBe('submitted');
    expect(presenter.shown).toHaveLength(1);
    expect((await savedFile(shown.formId)).tool_use_id).toBe('toolu_first');
  });

  // Breaks if the re-send opens the form again for a second answer. A
  // finished form opened at once that no reply carried is handed back first:
  // the hand-back table's re-send row.
  it('replays the form just submitted', async () => {
    const session = startSession();
    const pending = session.open(NAMING_ARGS, null, live());
    presenter.submit(presenter.latest().formId, body('choice 2'));
    const first = await pending;

    expect(await session.open(NAMING_ARGS, null, live())).toEqual(first);
    const namingShown = presenter.shown.filter(
      (shown) => shown.form.heading === 'Naming decisions',
    );
    expect(namingShown).toHaveLength(1);
  });

  it('opens a fresh form pre-filled from the form just cancelled', async () => {
    const session = startSession();
    const cancelledBody = body('stop here');
    const pending = session.open(NAMING_ARGS, null, live());
    const first = presenter.latest();
    presenter.cancel(first.formId, cancelledBody);
    await pending;

    void session.open(NAMING_ARGS, null, live());

    expect(presenter.shown).toHaveLength(2);
    expect(presenter.latest().formId).not.toBe(first.formId);
    expect(presenter.latest().draft).toEqual(body('finished: stop here'));
  });

  // Breaks if a presenter cannot tell submitted answers, whose notes went out
  // already, from a draft the user only typed.
  it('shows a new form with the last submitted answers only when a save was submitted', async () => {
    store.markReturned(saveEarlier(NAMING_ARGS, 'submitted', HALF_BODY));
    void startSession().open(NAMING_ARGS, null, live());
    expect(presenter.latest().draft).not.toBeNull();
    expect(presenter.latest().lastSubmitted).toEqual(presenter.latest().draft);

    saveEarlier(PLACEMENT_ARGS, 'open', HALF_BODY);
    void startSession().open(PLACEMENT_ARGS, null, live());
    expect(presenter.latest().draft).not.toBeNull();
    expect(presenter.latest().lastSubmitted).toBeUndefined();

    const pending = startSession().open(SCOPE_ARGS, null, live());
    presenter.cancel(presenter.latest().formId, body('stop'));
    await pending;
    void startSession().open(SCOPE_ARGS, null, live());
    expect(presenter.latest().draft).not.toBeNull();
    expect(presenter.latest().lastSubmitted).toBeUndefined();
  });
});

describe('hand-back', () => {
  async function submitAfterDraft(
    session: AgentFormSession<TestPayload>,
    note: string,
  ) {
    const first = session.open(NAMING_ARGS, null, live());
    const shown = presenter.latest();
    await expireDeadline();
    await first;
    presenter.submit(shown.formId, body(note));
    return shown;
  }

  it('hands back an earlier form submitted after its draft, and opens nothing', async () => {
    const session = startSession();
    const naming = await submitAfterDraft(session, 'choice 2');

    const handed = await session.open(PLACEMENT_ARGS, null, live());

    expect(handed.outcome).toBe('submitted');
    expect(handed.note).toBe('choice 2');
    expect(handed.earlier_heading).toBe('Naming decisions');
    expect(presenter.shown).toHaveLength(1);
    expect(presenter.closed).toEqual([naming.formId]);
  });

  it('opens the new form when it is sent again after the hand-back', async () => {
    const session = startSession();
    await submitAfterDraft(session, 'choice 2');
    await session.open(PLACEMENT_ARGS, null, live());

    const opened = session.open(PLACEMENT_ARGS, null, live());
    presenter.submit(presenter.latest().formId, body('choice 1'));
    const payload = await opened;

    expect(presenter.shown).toHaveLength(2);
    expect(payload.note).toBe('choice 1');
    expect(payload).not.toHaveProperty('earlier_heading');
  });

  it('replays the hand-back to collect_last_form', async () => {
    const session = startSession();
    await submitAfterDraft(session, 'choice 2');
    const handed = await session.open(PLACEMENT_ARGS, null, live());

    const replayed = await session.collect(null, live());

    expect(replayed).toEqual(handed);
    expect(replayed.earlier_heading).toBe('Naming decisions');
  });

  it('hands back a cancelled earlier form with its note', async () => {
    const session = startSession();
    const first = session.open(NAMING_ARGS, null, live());
    const shown = presenter.latest();
    await expireDeadline();
    await first;
    presenter.cancel(shown.formId, body('stop here'));

    const handed = await session.open(PLACEMENT_ARGS, null, live());

    expect(handed.outcome).toBe('cancelled');
    expect(handed.note).toBe('stop here');
    expect(presenter.shown).toHaveLength(1);
  });

  // Breaks if a session the wake can wake loses the answers of a form whose
  // wake no turn took in: its next send of another form, or its next collect,
  // must carry them.
  it.each<{
    case: string;
    finish: (session: AgentFormSession<TestPayload>) => Promise<string>;
    next: (session: AgentFormSession<TestPayload>) => Promise<TestPayload>;
    expected: Partial<TestPayload>;
  }>([
    {
      case: 'a form opened at once, then a send at once of another form',
      finish: async (session) => {
        const { formId } = await session.open(NAMING_ARGS, null, live());
        presenter.submit(formId as string, body('named'));
        return formId as string;
      },
      next: (session) => session.open(PLACEMENT_ARGS, null, live()),
      expected: { outcome: 'submitted', earlier_heading: 'Naming decisions' },
    },
    {
      case: 'a form opened at once, then a collect with no round id',
      finish: async (session) => {
        const { formId } = await session.open(NAMING_ARGS, null, live());
        presenter.submit(formId as string, body('named'));
        return formId as string;
      },
      next: (session) => session.collect(null, live()),
      expected: { outcome: 'submitted' },
    },
    {
      case: "a waiting call's form past its draft, then a send at once of another form",
      finish: async (session) => {
        canWake = false;
        const naming = await openPastDraft(session);
        presenter.submit(naming, body('named'));
        canWake = true;
        return naming;
      },
      next: (session) => session.open(PLACEMENT_ARGS, null, live()),
      expected: { outcome: 'submitted', earlier_heading: 'Naming decisions' },
    },
    {
      case: 'a form opened at once, then a waiting re-send of the form last submitted',
      finish: async (session) => {
        canWake = false;
        const placing = session.open(PLACEMENT_ARGS, null, live());
        presenter.submit(presenter.latest().formId, body('placed'));
        await placing;
        canWake = true;
        const { formId } = await session.open(NAMING_ARGS, null, live());
        presenter.submit(formId as string, body('named'));
        return formId as string;
      },
      next: (session) => {
        canWake = false;
        return session.open(PLACEMENT_ARGS, null, live());
      },
      expected: { outcome: 'submitted', earlier_heading: 'Naming decisions' },
    },
  ])(
    "returns a lost wake's answers to the next call: $case",
    async ({ finish, next, expected }) => {
      canWake = true;
      const lostWake: AgentFormWake = {
        ...wake,
        formFinishedUnheard: (sessionId, text) => {
          wakes.push([sessionId, text]);
          return Promise.resolve(false);
        },
      };
      const session = sessionOf({ wake: lostWake });
      const naming = await finish(session);
      await vi.advanceTimersByTimeAsync(0);
      expect(wakes).toHaveLength(1);
      const shownBefore = presenter.shown.length;

      const payload = await next(session);

      expect(payload).toMatchObject({
        ...expected,
        heading: 'Naming decisions',
        note: 'named',
        formId: naming,
      });
      expect(payload.earlier_heading).toBe(expected.earlier_heading);
      expect(presenter.shown).toHaveLength(shownBefore);
      expect((await savedFile(naming)).returned).toBe(true);
    },
  );
});

describe('a send at once', () => {
  // Breaks if a send at once waits on the queue or a deadline, makes a
  // hand-back with no finished form waiting, or loses a cancelled form on a
  // re-send.
  it.each<{
    case: string;
    send: () => Promise<{
      session: AgentFormSession<TestPayload>;
      call: Promise<TestPayload>;
    }>;
    expected: Partial<TestPayload>;
    shownHeadings: string[];
  }>([
    {
      case: "beside a form open from a waiting call's draft",
      send: async () => {
        const session = startSession();
        await openPastDraft(session);
        canWake = true;
        const call = session.open(PLACEMENT_ARGS, null, live());
        return { session, call };
      },
      expected: { outcome: 'open', heading: 'Placement decisions' },
      shownHeadings: ['Naming decisions', 'Placement decisions'],
    },
    {
      case: 'beside another form opened at once',
      send: async () => {
        canWake = true;
        const session = startSession();
        await session.open(NAMING_ARGS, null, live());
        return { session, call: session.open(PLACEMENT_ARGS, null, live()) };
      },
      expected: { outcome: 'open', heading: 'Placement decisions' },
      shownHeadings: ['Naming decisions', 'Placement decisions'],
    },
    {
      case: 'a re-send of its own unfinished form',
      send: async () => {
        canWake = true;
        const session = startSession();
        await session.open(NAMING_ARGS, null, live());
        const call = session.open(NAMING_ARGS, null, live());
        return { session, call };
      },
      expected: { outcome: 'open', heading: 'Naming decisions' },
      shownHeadings: ['Naming decisions'],
    },
    {
      case: 'a re-send of its own finished form',
      send: async () => {
        canWake = true;
        const session = startSession();
        presenter.submit(await sendAtOnce(session, NAMING_ARGS), body('done'));
        const call = session.open(NAMING_ARGS, null, live());
        return { session, call };
      },
      expected: { outcome: 'submitted', note: 'done' },
      shownHeadings: ['Naming decisions'],
    },
    {
      case: 'its own form cancelled, then sent again',
      send: async () => {
        canWake = true;
        const session = startSession();
        presenter.cancel(await sendAtOnce(session, NAMING_ARGS), body('half'));
        expect(await session.open(NAMING_ARGS, null, live())).toMatchObject({
          outcome: 'cancelled',
          note: 'half',
        });
        const call = session.open(NAMING_ARGS, null, live());
        return { session, call };
      },
      expected: { outcome: 'open', note: 'finished: half' },
      shownHeadings: ['Naming decisions', 'Naming decisions'],
    },
  ])(
    'returns at once and opens beside the open forms: $case',
    async ({ send, expected, shownHeadings }) => {
      const { call } = await send();
      const state = watch(call);
      await vi.advanceTimersByTimeAsync(0);

      expect(state.settled).toBe(true);
      const payload = await call;
      expect(payload).toMatchObject({
        ...expected,
        formId: presenter.latest().formId,
      });
      expect(payload).not.toHaveProperty('earlier_heading');
      expect(presenter.shown.map((shown) => shown.form.heading)).toEqual(
        shownHeadings,
      );
    },
  );

  // Breaks if a waiting call passes over the answers of a form opened at once
  // that no reply carried, before or after an app quit.
  it.each([
    { case: 'the form in the open forms', isRestarted: false },
    { case: 'the form saved by an earlier app run', isRestarted: true },
  ])(
    'a waiting call hands back a form opened at once that no reply carried: $case',
    async ({ isRestarted }) => {
      let session = startSession();
      const placement = await sendAtOnce(session, PLACEMENT_ARGS);
      presenter.submit(placement, body('placed'));
      await vi.advanceTimersByTimeAsync(0);
      if (isRestarted) {
        await store.flushed();
        store = newStore();
        await store.load();
        session = startSession();
      }

      const payload = await session.open(SCOPE_ARGS, null, live());

      expect(payload).toMatchObject({
        outcome: 'submitted',
        note: 'placed',
        formId: placement,
        earlier_heading: 'Placement decisions',
      });
      expect(presenter.shown.map((shown) => shown.form.heading)).toEqual([
        'Placement decisions',
      ]);
    },
  );

  // Breaks if a waiting re-send turns the form into one a cancel abandons.
  it('a waiting re-send of an at-once form leaves it at once', async () => {
    const session = startSession();
    const placement = await sendAtOnce(session, PLACEMENT_ARGS);
    const host = new AbortController();
    const resend = session.open(PLACEMENT_ARGS, null, host.signal);
    await vi.advanceTimersByTimeAsync(0);

    host.abort();
    await resend.catch(() => {});

    expect(presenter.closed).toEqual([]);
    expect((await savedFile(placement)).outcome).toBe('open');
  });

  // Breaks if the user's half-answered form vanishes with a collect the
  // host cancels.
  it('never counts as a caller, so a host cancel of a collect on it leaves it open', async () => {
    const session = startSession();
    const placement = await sendAtOnce(session, PLACEMENT_ARGS);
    const host = new AbortController();
    const collecting = session.collect(placement, host.signal);
    await vi.advanceTimersByTimeAsync(0);

    host.abort();
    await collecting.catch(() => {});

    expect(presenter.closed).toEqual([]);
    expect((await savedFile(placement)).outcome).toBe('open');
  });

  // Breaks if a waiting call jumps the queue while another form is still
  // waiting on the user, or opens past the answers of the form it waited on.
  it('leaves a waiting call queued behind another form waiting', async () => {
    const session = startSession();
    const naming = session.open(NAMING_ARGS, null, live());
    const namingId = presenter.latest().formId;
    const placement = await sendAtOnce(session, PLACEMENT_ARGS);
    const scoping = session.open(SCOPE_ARGS, null, live());
    watch(scoping);
    await vi.advanceTimersByTimeAsync(0);
    expect(shownIds()).toEqual([namingId, placement]);

    presenter.submit(namingId, body('named'));
    await naming;
    await vi.advanceTimersByTimeAsync(0);
    expect(shownIds()).toEqual([namingId, placement]);

    presenter.submit(placement, body('placed'));
    await vi.advanceTimersByTimeAsync(0);
    expect(shownIds()).toEqual([namingId, placement]);
    expect(await scoping).toMatchObject({
      formId: placement,
      earlier_heading: 'Placement decisions',
    });
  });

  // Breaks if an at-once call blocks under auto-answer, or auto-answers over
  // the user's answers no reply carried.
  it.each<{
    case: string;
    leave: (session: AgentFormSession<TestPayload>) => Promise<void>;
    args: unknown;
    expected: Partial<TestPayload>;
    formIdOf: () => string | undefined;
  }>([
    {
      case: 'with no form open',
      leave: async () => {},
      args: NAMING_ARGS,
      expected: { outcome: 'auto_answered', heading: 'Naming decisions' },
      formIdOf: () => store.all().find((record) => record.auto_answered)?.id,
    },
    {
      case: 'a re-send of its own unfinished form',
      leave: async (session) => {
        autoAnswerOn = false;
        await sendAtOnce(session, NAMING_ARGS);
      },
      args: NAMING_ARGS,
      expected: { outcome: 'open', heading: 'Naming decisions' },
      formIdOf: () => presenter.latest().formId,
    },
    {
      case: 'another form finished and not returned',
      leave: async (session) => {
        autoAnswerOn = false;
        presenter.submit(await openPastDraft(session), body('named'));
      },
      args: PLACEMENT_ARGS,
      expected: {
        outcome: 'submitted',
        heading: 'Naming decisions',
        note: 'named',
        earlier_heading: 'Naming decisions',
      },
      formIdOf: () => store.newestFor(fingerprintOf(NAMING_ARGS))?.id,
    },
    {
      case: 'a re-send of its own form the user finished, saved by an earlier app run',
      leave: async () => {
        saveEarlier(NAMING_ARGS, 'submitted', body('named'));
      },
      args: NAMING_ARGS,
      expected: {
        outcome: 'submitted',
        heading: 'Naming decisions',
        note: 'named',
      },
      formIdOf: () => store.newestFor(fingerprintOf(NAMING_ARGS))?.id,
    },
  ])(
    "with auto-answer on, returns at once, the user's answers first: $case",
    async ({ leave, args, expected, formIdOf }) => {
      const session = sessionOf({ autoAnswer: AUTO_ANSWER_AT_ONCE });
      await leave(session);
      autoAnswerOn = true;
      canWake = true;

      const call = session.open(args, null, live());
      const state = watch(call);
      await vi.advanceTimersByTimeAsync(0);

      expect(state.settled).toBe(true);
      const payload = await call;
      expect(payload).toMatchObject({ ...expected, formId: formIdOf() });
      expect(payload.earlier_heading).toBe(expected.earlier_heading);
    },
  );

  let autoAnswerOn: boolean;
  const AUTO_ANSWER_AT_ONCE: AgentFormAutoAnswer<
    TestForm,
    TestBody,
    TestPayload
  > = {
    isOn: () => autoAnswerOn,
    body: (form) => body(`recommended for ${form.heading}`),
    payload: (form, answered, context) => ({
      outcome: 'auto_answered',
      heading: form.heading,
      note: answered.note,
      formId: context.formId,
    }),
  };

  beforeEach(() => {
    autoAnswerOn = true;
  });
});

const payloadWithMessagePosted: AgentFormType<
  TestForm,
  TestBody,
  TestPayload
>['payload'] = (
  form,
  outcome,
  answered,
  messagePosted,
  answeredBy,
  context,
) => ({
  ...TEST_FORM_TYPE.payload(
    form,
    outcome,
    answered,
    messagePosted,
    answeredBy,
    context,
  ),
  messagePosted,
});

// A type whose submit message is 'Settle up', recording each `queued` its
// `submitMessageSent` got, and whose payload says whether the message was
// posted.
function approvalType() {
  const sent: boolean[] = [];
  const type: AgentFormType<TestForm, TestBody, TestPayload> = {
    ...TEST_FORM_TYPE,
    submitMessage: () => 'Settle up',
    submitMessageSent: (_form, _body, queued) => {
      sent.push(queued);
      return { sent_queued: queued };
    },
    payload: payloadWithMessagePosted,
  };
  return { type, sent };
}

// A wake that records each text in `wakes` and settles each send with
// `heard`, and can wake its session while `canWake` holds.
function wakeHeard(heard: () => Promise<boolean>): AgentFormWake {
  return {
    canWake: () => canWake,
    formFinishedUnheard: (sessionId, text) => {
      wakes.push([sessionId, text]);
      return heard();
    },
    sendBeforeAnswers: () => Promise.resolve(false),
  };
}

describe('the wake', () => {
  function wakeText(
    kind: 'submitted' | 'cancelled',
    heading: string,
    id: string,
  ): string {
    return appNoteBlock(
      TEST_FORM_TYPE.plugin,
      `The user ${kind} the form "${heading}" (round_id ${id}) in the forms app. Call collect_last_form with round_id "${id}" for its answers.`,
    );
  }

  it.each<{
    case: string;
    finishWithCallsAround: (
      session: AgentFormSession<TestPayload>,
    ) => Promise<void>;
    // The wakes sent, given the ids of the forms shown, in show order.
    expected: (shown: string[]) => [string, string][];
  }>([
    {
      case: 'submitted after its only call returned a draft',
      finishWithCallsAround: async (session) => {
        const formId = await openPastDraft(session);
        presenter.submit(formId, body('choice 1'));
      },
      expected: ([naming]) => [
        ['app-1', wakeText('submitted', 'Naming decisions', naming)],
      ],
    },
    {
      case: 'submitted while its open call waits',
      finishWithCallsAround: async (session) => {
        void session.open(NAMING_ARGS, null, live());
        presenter.submit(presenter.latest().formId, body('choice 1'));
      },
      expected: () => [],
    },
    {
      case: 'submitted while a collect call waits',
      finishWithCallsAround: async (session) => {
        const formId = await openPastDraft(session);
        void session.collect(null, live());
        presenter.submit(formId, body('choice 1'));
      },
      expected: () => [],
    },
    {
      case: 'submitted with a re-send of it queued',
      finishWithCallsAround: async (session) => {
        void session.open(NAMING_ARGS, null, live());
        const formId = presenter.latest().formId;
        void session.open(NAMING_ARGS, null, live());
        presenter.submit(formId, body('choice 1'));
      },
      expected: () => [],
    },
    {
      case: 'submitted with a call for another form queued',
      finishWithCallsAround: async (session) => {
        const formId = await openPastDraft(session);
        void session.open(PLACEMENT_ARGS, null, live());
        presenter.submit(formId, body('choice 1'));
      },
      expected: () => [],
    },
    {
      case: 'opened at once, submitted with a call for another form queued',
      finishWithCallsAround: async (session) => {
        await openPastDraft(session);
        const placement = await sendAtOnce(session, PLACEMENT_ARGS);
        void session.open(SCOPE_ARGS, null, live());
        presenter.submit(placement, body('choice 1'));
      },
      expected: () => [],
    },
    {
      case: 'opened at once, submitted while a collect on it waits',
      finishWithCallsAround: async (session) => {
        const formId = await sendAtOnce(session, NAMING_ARGS);
        void session.collect(formId, live());
        presenter.submit(formId, body('choice 1'));
      },
      expected: () => [],
    },
    {
      case: 'cancelled after its only call returned a draft',
      finishWithCallsAround: async (session) => {
        const formId = await openPastDraft(session);
        presenter.cancel(formId, body('stop here'));
      },
      expected: ([naming]) => [
        ['app-1', wakeText('cancelled', 'Naming decisions', naming)],
      ],
    },
    {
      case: "cancelled by its session's close after its only call returned a draft",
      finishWithCallsAround: async (session) => {
        const formId = await openPastDraft(session);
        presenter.cancelHold(formId);
      },
      expected: () => [],
    },
  ])(
    'wakes the session only when no call will return the form: $case',
    async ({ finishWithCallsAround, expected }) => {
      await finishWithCallsAround(startSession());
      await vi.advanceTimersByTimeAsync(0);

      expect(wakes).toEqual(expected(shownIds()));
    },
  );

  // Breaks if the approval rides no wake, or is marked posted when no turn
  // took the wake in.
  it.each([
    { case: 'a turn takes the wake in', isHeard: true },
    { case: 'no turn takes the wake in', isHeard: false },
  ])(
    'carries the approval line and marks it posted once the wake is sent: $case',
    async ({ isHeard }) => {
      const { type, sent } = approvalType();
      const session = sessionOf({
        type,
        wake: wakeHeard(() => Promise.resolve(isHeard)),
      });
      const naming = await sendAtOnce(session, NAMING_ARGS);

      presenter.submit(naming, body('done'));
      const collected = await session.collect(naming, live());

      expect(wakes).toEqual([
        [
          'app-1',
          `${wakeText('submitted', 'Naming decisions', naming)}\nSettle up`,
        ],
      ]);
      expect(collected).toMatchObject({
        outcome: 'submitted',
        formId: naming,
        messagePosted: isHeard,
      });
      expect(sent).toEqual([isHeard]);
      expect(await savedFile(naming)).toMatchObject({
        message_posted: isHeard,
        sent_queued: isHeard,
      });
    },
  );

  // Breaks if a lost wake holds every call for good.
  it('releases the held calls when the wake send never settles', async () => {
    const { type, sent } = approvalType();
    const session = sessionOf({
      type,
      wake: wakeHeard(() => new Promise(() => {})),
    });
    const naming = await sendAtOnce(session, NAMING_ARGS);
    presenter.submit(naming, body('done'));

    const collecting = session.collect(null, live());
    const state = watch(collecting);
    await vi.advanceTimersByTimeAsync(MESSAGE_QUEUE_TIMEOUT_MS - 1);
    expect(state.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);

    expect(await collecting).toMatchObject({
      formId: naming,
      messagePosted: false,
    });
    expect(sent).toEqual([false]);
  });

  // A wake send that settles `isHeard` a second after the queue timeout, as
  // a wake that starts a turn at idle can.
  function settlesAfterTimeout(isHeard: boolean): () => Promise<boolean> {
    return () =>
      new Promise((resolve) => {
        setTimeout(() => resolve(isHeard), MESSAGE_QUEUE_TIMEOUT_MS + 1000);
      });
  }

  // Breaks if a submit message a turn takes in after the timeout stays
  // unposted, on the wake, into a waiting call's turn, or once the session
  // ended, or a late send no turn took in marks it posted.
  it.each([
    {
      case: 'a late true on the wake marks the approval posted',
      waits: false,
      endsSession: false,
      isHeard: true,
      sentQueued: [false, true],
    },
    {
      case: 'a late false on the wake changes nothing',
      waits: false,
      endsSession: false,
      isHeard: false,
      sentQueued: [false],
    },
    {
      case: 'a late true on the wake marks it posted after the session ended',
      waits: false,
      endsSession: true,
      isHeard: true,
      sentQueued: [false, true],
    },
    {
      case: "a late true into the waiting call's turn marks it posted",
      waits: true,
      endsSession: false,
      isHeard: true,
      sentQueued: [false, true],
    },
  ])(
    'a submit message send that settles after the queue timeout: $case',
    async ({ waits, endsSession, isHeard, sentQueued }) => {
      const { type, sent } = approvalType();
      const late = settlesAfterTimeout(isHeard);
      const session = sessionOf({
        type,
        wake: { ...wakeHeard(late), sendBeforeAnswers: late },
      });
      canWake = !waits;
      void session.open(NAMING_ARGS, null, live());
      await vi.advanceTimersByTimeAsync(0);
      const naming = presenter.latest().formId;
      presenter.submit(naming, body('done'));

      await vi.advanceTimersByTimeAsync(MESSAGE_QUEUE_TIMEOUT_MS);
      if (endsSession) {
        session.end();
      }
      await vi.advanceTimersByTimeAsync(1000);

      expect(sent).toEqual(sentQueued);
      expect(await savedFile(naming)).toMatchObject({
        message_posted: isHeard,
        sent_queued: isHeard,
      });
    },
  );

  // Breaks if a late wake reaches the file but not the answers a replay
  // returns.
  it('a replay after the timeout reports the late approval', async () => {
    const { type } = approvalType();
    const session = sessionOf({
      type,
      wake: wakeHeard(settlesAfterTimeout(true)),
    });
    const naming = await sendAtOnce(session, NAMING_ARGS);
    presenter.submit(naming, body('done'));

    const collecting = session.collect(naming, live());
    await vi.advanceTimersByTimeAsync(MESSAGE_QUEUE_TIMEOUT_MS);
    expect(await collecting).toMatchObject({
      formId: naming,
      messagePosted: false,
    });
    await vi.advanceTimersByTimeAsync(1000);

    expect(await session.collect(naming, live())).toMatchObject({
      formId: naming,
      messagePosted: true,
    });
  });

  // Breaks if a plain wake delays every call by the queue timeout.
  it('a wake with no approval message holds nothing', async () => {
    const { type } = approvalType();
    const session = sessionOf({
      type,
      wake: wakeHeard(() => new Promise(() => {})),
    });
    presenter.cancel(await sendAtOnce(session, NAMING_ARGS), body('stop'));

    const asking = session.open(SCOPE_ARGS, null, live());
    const state = watch(asking);
    await vi.advanceTimersByTimeAsync(0);

    expect(wakes).toHaveLength(1);
    expect(state.settled).toBe(true);
    expect(await asking).toMatchObject({
      outcome: 'cancelled',
      earlier_heading: 'Naming decisions',
    });
  });

  // Breaks if the agent is asked again for an approval it already has.
  it('a replay from the store keeps approval_posted', async () => {
    const { type } = approvalType();
    const session = sessionOf({
      type,
      wake: wakeHeard(() => Promise.resolve(true)),
    });
    const naming = await sendAtOnce(session, NAMING_ARGS);
    presenter.submit(naming, body('done'));
    await session.collect(naming, live());
    const placement = await sendAtOnce(session, PLACEMENT_ARGS);
    presenter.submit(placement, body('later'));
    await session.collect(placement, live());

    expect(await session.collect(naming, live())).toMatchObject({
      outcome: 'submitted',
      formId: naming,
      messagePosted: true,
    });
    expect(await savedFile(naming)).toMatchObject({ message_posted: true });
  });
});

describe('routing', () => {
  type RoutedService = ReturnType<typeof newService>;

  const SHOWN_ROUTE: AgentFormRoute = {
    presentIn: 'app-m',
    label: 'Form from gamma 2',
    hold: false,
    holdAnswers: false,
  };
  const HELD_ROUTE: AgentFormRoute = {
    presentIn: 'app-m',
    label: 'Form from gamma 2',
    hold: true,
    holdAnswers: false,
  };
  const ANSWERS_ROUTE: AgentFormRoute = {
    presentIn: 'app-m',
    label: 'Form from gamma 2',
    hold: false,
    holdAnswers: true,
  };
  const REVIEWED: TestForm = {
    heading: 'Naming decisions, reviewed',
    items: ['module_a or module_b'],
  };
  const OWN_LABEL = 'wigley · Naming decisions';
  const REVIEW: AgentFormReview = {
    reviewedBy: 'host-m',
    items: [{ kind: 'question', index: 1, recommend: 2 }],
    answers: null,
    note: 'check',
  };
  // REVIEW as the saved file holds it.
  const SAVED_REVIEW = {
    reviewed_by: 'host-m',
    review: {
      items: [{ kind: 'question', index: 1, recommend: 2 }],
      answers: null,
      note: 'check',
    },
  };

  // A routing whose route the test sets: `change` sets it and tells every
  // listener, as the routing's owner does on a route change. Each held submit
  // is kept with the forms the presenter had closed when it was heard.
  function fakeRouting(first: AgentFormRoute | null) {
    let route = first;
    const listeners = new Set<() => void>();
    const held: HeldAgentForm<TestForm>[] = [];
    const answersHeld: {
      answers: HeldAgentAnswers<TestForm, TestBody>;
      closed: string[];
    }[] = [];
    const routing: AgentFormRouting<TestForm, TestBody> = {
      routeOf: () => route,
      onChanged: (listener) => {
        listeners.add(listener);
        return {
          dispose: () => {
            listeners.delete(listener);
          },
        };
      },
      held: (form) => {
        held.push(form);
      },
      answersHeld: (answers) => {
        answersHeld.push({ answers, closed: [...presenter.closed] });
      },
    };
    const change = (next: AgentFormRoute | null) => {
      route = next;
      for (const listener of listeners) {
        listener();
      }
    };
    return { routing, held, answersHeld, change };
  }

  // Owner 'app-1' under a routing that starts on `route`, logging nowhere
  // unless `more` names a log.
  function startRouted(
    route: AgentFormRoute | null,
    more: Parameters<typeof newService>[1] = {},
  ) {
    const routed = fakeRouting(route);
    const service = newService(globalTimers, {
      routing: routed.routing,
      log: () => {},
      ...more,
    });
    const session = service.startSession({ id: 'app-1', info: SESSION });
    return { ...routed, service, session };
  }

  // The naming form held for 'app-m', its open call waiting under `host`.
  function openHeld() {
    const routed = startRouted(HELD_ROUTE);
    const host = new AbortController();
    const asking = routed.session.open(NAMING_ARGS, null, host.signal);
    return { ...routed, host, asking, id: routed.held[0].formId };
  }

  function placesOf(shown: readonly PresentedAgentForm<TestForm, TestBody>[]) {
    return shown.map(({ sessionId, ownerSessionId, label }) => ({
      sessionId,
      ownerSessionId,
      label,
    }));
  }

  it.each([
    {
      case: 'no routing dep',
      routes: false,
      route: null,
      shown: [
        { sessionId: 'app-1', ownerSessionId: 'app-1', label: OWN_LABEL },
      ],
      isHeld: false,
    },
    {
      case: 'a null route',
      routes: true,
      route: null,
      shown: [
        { sessionId: 'app-1', ownerSessionId: 'app-1', label: OWN_LABEL },
      ],
      isHeld: false,
    },
    {
      case: 'a route that shows',
      routes: true,
      route: SHOWN_ROUTE,
      shown: [
        {
          sessionId: 'app-m',
          ownerSessionId: 'app-1',
          label: 'Form from gamma 2',
        },
      ],
      isHeld: false,
    },
    {
      case: 'a route that holds',
      routes: true,
      route: HELD_ROUTE,
      shown: [],
      isHeld: true,
    },
  ])(
    'shows a form where its route says: $case',
    ({ routes, route, shown, isHeld }) => {
      const routed = fakeRouting(route);
      const service = newService(
        globalTimers,
        routes ? { routing: routed.routing } : {},
      );

      void service
        .startSession({ id: 'app-1', info: SESSION })
        .open(NAMING_ARGS, null, live());
      const { id } = newestSaved(fingerprintOf(NAMING_ARGS));

      expect(placesOf(presenter.shown)).toEqual(shown);
      expect(routed.held).toEqual(
        isHeld
          ? [
              {
                formId: id,
                ownerSessionId: 'app-1',
                form: parse(NAMING_ARGS),
                pagePictures: {},
              },
            ]
          : [],
      );
    },
  );

  it.each<{
    case: string;
    check: (opened: ReturnType<typeof openHeld>) => Promise<void>;
  }>([
    {
      case: 'a re-send re-attaches',
      check: async ({ service, session, held, asking, id }) => {
        await expireDeadline();
        expect((await asking).outcome).toBe('draft');
        const resent = session.open(NAMING_ARGS, null, live());
        service.finishHeld(id, body('done'), REVIEW);

        expect((await resent).note).toBe('done');
        expect(presenter.shown).toEqual([]);
        expect(held).toHaveLength(1);
      },
    },
    {
      case: 'the deadline returns a draft and the form stays held',
      check: async ({ service, asking, id }) => {
        await expireDeadline();

        expect((await asking).outcome).toBe('draft');
        expect(service.heldForm(id)).not.toBeNull();
      },
    },
    {
      case: 'another form waits until the held form ends',
      check: async ({ service, session, held, asking, id }) => {
        const placement = watch(session.open(PLACEMENT_ARGS, null, live()));
        await vi.advanceTimersByTimeAsync(0);
        expect(placement.settled).toBe(false);
        expect(held).toHaveLength(1);

        service.finishHeld(id, body('done'), REVIEW);
        await asking;
        await vi.advanceTimersByTimeAsync(0);

        expect(held.map((each) => each.form)).toEqual([
          parse(NAMING_ARGS),
          parse(PLACEMENT_ARGS),
        ]);
      },
    },
    {
      case: 'the host cancelling its only call closes it',
      check: async ({ service, host, asking, id }) => {
        host.abort();
        await asking;

        expect(presenter.closed).toEqual([id]);
        expect(service.heldForm(id)).toBeNull();
      },
    },
  ])("a held form keeps its owner's rules: $case", async ({ check }) => {
    await check(openHeld());
  });

  // Breaks if present fills the user's form with anything but the draft it
  // opened with, or the owner's call misses the user's answers.
  it("present shows the held form with the reviewer's form and no reviewer draft, and the owner's call gets its answers", async () => {
    const { service, asking, id } = openHeld();

    expect(service.present(id, REVIEWED, REVIEW)).toBe('shown');
    expect(presenter.latest()).toEqual({
      formId: id,
      sessionId: 'app-m',
      ownerSessionId: 'app-1',
      label: 'Form from gamma 2',
      ownerLabel: 'wigley · Naming decisions, reviewed',
      form: REVIEWED,
      draft: null,
    });
    presenter.submit(id, body('user pick'));

    expect(await asking).toEqual({
      outcome: 'submitted',
      heading: 'Naming decisions, reviewed',
      note: 'user pick',
      formId: id,
      finishedWaiting: 0,
    });
    expect(service.heldForm(id)).toBeNull();
  });

  // Breaks if cancel by id reaches only shown forms or only held ones, leaves
  // the owner's call waiting, or cancels a form twice.
  it.each<{ case: string; open: () => ReturnType<typeof openHeld> }>([
    { case: 'a held form', open: openHeld },
    {
      case: 'a shown form',
      open: () => {
        const routed = startRouted(null);
        const host = new AbortController();
        const asking = routed.session.open(NAMING_ARGS, null, host.signal);
        return { ...routed, host, asking, id: presenter.latest().formId };
      },
    },
  ])('cancel ends $case by its id', async ({ open }) => {
    const { service, asking, id } = open();

    const first = service.cancel(id, null);
    const again = service.cancel(id, null);

    expect({ first, again, outcome: (await asking).outcome }).toEqual({
      first: 'cancelled',
      again: 'not-open',
      outcome: 'cancelled',
    });
    expect(service.cancel('no-such-form', null)).toBe('not-open');
  });

  // Breaks if a cancel command's canceller and reason reach neither the wake
  // nor the collect, so the asking agent reads it as the user's cancel.
  it('cancel by a command names its canceller and reason in the wake and the collect', async () => {
    const service = newService(globalTimers, {
      log: () => {},
      clock: { now: () => nowMs },
    });
    const session = service.startSession({ id: 'app-1', info: SESSION });
    const id = await sendAtOnce(session, NAMING_ARGS);
    const cancelledBy = { by: 'Managers', reason: 'The plan changed.' };

    cancelOpenForm(
      service,
      { round_id: id, reason: ' The plan changed. ' },
      'form',
      'Managers',
    );
    const collected = await session.collect(id, live());

    expect(wakes).toEqual([
      [
        'app-1',
        appNoteBlock(
          TEST_FORM_TYPE.plugin,
          `"Managers" cancelled your form "Naming decisions" (round_id ${id}): The plan changed. Call collect_last_form with round_id "${id}" for the answers saved so far.`,
        ),
      ],
    ]);
    expect(collected).toMatchObject({ outcome: 'cancelled', cancelledBy });
  });

  // Breaks if a form read back from its file loses who cancelled it and why.
  it('cancel by a command names its canceller and reason to a collect after a restart', async () => {
    const service = newService();
    const session = service.startSession({ id: 'app-1', info: SESSION });
    const id = await sendAtOnce(session, NAMING_ARGS);
    const cancelledBy = { by: 'Managers', reason: 'The plan changed.' };
    service.cancel(id, cancelledBy);
    await store.flushed();
    service.detach();
    store = newStore();
    await store.load();

    const collected = await startSession().collect(id, live());

    expect(collected).toMatchObject({ outcome: 'cancelled', cancelledBy });
  });

  // Breaks if the canceller reaches the wake but not a call waiting on the
  // form, or a later collect that replays it.
  it('cancel by a command names its canceller to a waiting call and its replay', async () => {
    const { service, session, asking, id } = openHeld();
    const cancelledBy = { by: 'Managers', reason: 'Superseded.' };

    service.cancel(id, cancelledBy);
    const answered = await asking;
    const replayed = await session.collect(id, live());

    expect(answered).toMatchObject({ outcome: 'cancelled', cancelledBy });
    expect(replayed).toMatchObject({ outcome: 'cancelled', cancelledBy });
  });

  // Breaks if a cancel command runs with no reason for the asking agent, or
  // names no one when no session ran it.
  it.each([
    {
      case: 'a blank reason',
      reason: '  ',
      byTitle: 'Managers',
      cancelled: [],
      error:
        'Give the reason the form is cancelled: the session that asked reads it.',
    },
    {
      case: 'no running session and no full stop',
      reason: 'stale',
      byTitle: null,
      cancelled: [['r1', { by: null, reason: 'stale.' }]],
      error: null,
    },
  ])('cancelOpenForm with $case', ({ reason, byTitle, cancelled, error }) => {
    const calls: unknown[] = [];
    const holds = {
      cancel: (formId: string, by: unknown) => {
        calls.push([formId, by]);
        return 'cancelled' as const;
      },
    };

    const run = () =>
      cancelOpenForm(holds, { round_id: 'r1', reason }, 'form', byTitle);

    if (error === null) {
      run();
    } else {
      expect(run).toThrow(error);
    }
    expect(calls).toEqual(cancelled);
  });

  it.each([
    { case: 'nothing saved earlier', saved: null, draft: null },
    { case: 'a draft saved earlier', saved: HALF_BODY, draft: HALF_BODY },
  ])(
    'present shows the draft the form opened with: $case',
    ({ saved, draft }) => {
      if (saved !== null) {
        saveEarlier(NAMING_ARGS, 'open', saved);
      }
      const { service, id } = openHeld();

      service.present(id, REVIEWED, REVIEW);

      expect(presenter.latest().draft).toEqual(draft);
    },
  );

  it.each<{
    case: string;
    finish: (service: RoutedService, id: string) => void;
    expected: [string, string][];
    messagePosted: boolean;
  }>([
    {
      case: "the user's submit of the presented form",
      finish: (service, id) => {
        service.present(id, REVIEWED, REVIEW);
        presenter.submit(id, body('ship it'));
      },
      expected: [['app-1', 'Approved in form: ship it']],
      messagePosted: true,
    },
    {
      case: "the reviewer's finish",
      finish: (service, id) => {
        service.finishHeld(id, body('ship it'), REVIEW);
      },
      expected: [],
      messagePosted: false,
    },
  ])(
    "the submit message goes into its owner's turn only for the user's submit: $case",
    async ({ finish, expected, messagePosted }) => {
      const sent: [string, string][] = [];
      const { service, session, held } = startRouted(HELD_ROUTE, {
        type: {
          ...TEST_FORM_TYPE,
          payload: payloadWithMessagePosted,
          submitMessage: (_form, answers) =>
            `Approved in form: ${answers.note}`,
        },
        log: () => {},
        wake: {
          ...wake,
          sendBeforeAnswers: (sessionId, text) => {
            sent.push([sessionId, text]);
            return Promise.resolve(true);
          },
        },
      });
      const asking = session.open(NAMING_ARGS, null, live());

      finish(service, held[0].formId);
      const answered = await asking;

      expect(sent).toEqual(expected);
      expect(answered).toMatchObject({ messagePosted });
    },
  );

  it.each<{
    case: string;
    route: AgentFormRoute;
    idOf: (service: RoutedService, heldIds: string[]) => string;
  }>([
    { case: 'an unknown id', route: HELD_ROUTE, idOf: () => 'nope' },
    {
      case: 'a form its route shows',
      route: SHOWN_ROUTE,
      idOf: () => presenter.latest().formId,
    },
    {
      case: 'a held form already presented',
      route: HELD_ROUTE,
      idOf: (service, heldIds) => {
        service.present(heldIds[0], REVIEWED, REVIEW);
        return heldIds[0];
      },
    },
  ])(
    'present and finishHeld refuse a form that is not held: $case',
    ({ route, idOf }) => {
      const { service, session, held } = startRouted(route);
      void session.open(NAMING_ARGS, null, live());
      const id = idOf(
        service,
        held.map((each) => each.formId),
      );
      const shown = [...presenter.shown];
      const closed = [...presenter.closed];
      const reviews = store.all().map((record) => record.review);
      const refused: AgentFormReview = { ...REVIEW, note: 'refused' };

      expect(service.present(id, REVIEWED, refused)).toBe('not-held');
      expect(service.finishHeld(id, body('x'), refused)).toBe('not-held');
      expect(presenter.shown).toEqual(shown);
      expect(presenter.closed).toEqual(closed);
      expect(store.all().map((record) => record.review)).toEqual(reviews);
    },
  );

  it("finishHeld returns the reviewer's answers to the waiting call, marked as the reviewer's", async () => {
    const { service, asking, id } = openHeld();

    expect(service.finishHeld(id, body('done'), REVIEW)).toBe('finished');

    expect(await asking).toEqual({
      outcome: 'submitted',
      heading: 'Naming decisions',
      note: 'done',
      answeredBy: 'reviewer',
      formId: id,
      finishedWaiting: 0,
    });
    expect(await savedFile(id)).toMatchObject({
      answered_by: 'reviewer',
      ...SAVED_REVIEW,
    });
    expect(presenter.closed).toEqual([id]);
  });

  // Breaks if present shows the reviewer's copy without saving the review, or
  // a turn-end release saves an empty review the retro reads as the manager's.
  it.each([
    { case: 'a review', review: REVIEW, saved: SAVED_REVIEW },
    {
      case: 'a null review',
      review: null,
      saved: { reviewed_by: null, review: null },
    },
  ])('present_WritesTheReview: $case', async ({ review, saved }) => {
    const { service, id } = openHeld();

    expect(service.present(id, REVIEWED, review)).toBe('shown');

    expect(presenter.shown.map(({ form }) => form)).toEqual([REVIEWED]);
    expect(await savedFile(id)).toMatchObject({
      outcome: 'open',
      answered_by: 'user',
      ...saved,
    });
  });

  it("finishHeld after the call returned a draft wakes the owner, and a collect returns the reviewer's answers", async () => {
    const { service, session, asking, id } = openHeld();
    await expireDeadline();
    expect((await asking).outcome).toBe('draft');

    service.finishHeld(id, body('done'), REVIEW);

    expect(wakes).toEqual([
      [
        'app-1',
        appNoteBlock(
          TEST_FORM_TYPE.plugin,
          `Your form "Naming decisions" (round_id ${id}) was answered in the forms app. Call collect_last_form with round_id "${id}" for its answers.`,
        ),
      ],
    ]);
    expect(await session.collect(null, live())).toEqual({
      outcome: 'submitted',
      heading: 'Naming decisions',
      note: 'done',
      answeredBy: 'reviewer',
      formId: id,
      finishedWaiting: 0,
    });
  });

  it.each<{
    case: string;
    returnAnswers: () => Promise<TestPayload>;
    expected: TestPayload;
  }>([
    {
      case: 'a re-send replays them',
      returnAnswers: async () => {
        const { service, session, asking, id } = openHeld();
        service.finishHeld(id, body('done'), REVIEW);
        await asking;
        return session.open(NAMING_ARGS, null, live());
      },
      expected: {
        outcome: 'submitted',
        heading: 'Naming decisions',
        note: 'done',
        answeredBy: 'reviewer',
      },
    },
    {
      case: 'a call for another form hands them back',
      returnAnswers: async () => {
        const { service, session, asking, id } = openHeld();
        await expireDeadline();
        await asking;
        service.finishHeld(id, body('done'), REVIEW);
        return session.open(PLACEMENT_ARGS, null, live());
      },
      expected: {
        outcome: 'submitted',
        heading: 'Naming decisions',
        note: 'done',
        earlier_heading: 'Naming decisions',
        answeredBy: 'reviewer',
      },
    },
    {
      case: 'a later app run finds them unreturned on disk',
      returnAnswers: () => {
        saveEarlier(NAMING_ARGS, 'submitted', body('done'), OWNER, 'reviewer');
        return startSession().collect(null, live());
      },
      expected: {
        outcome: 'submitted',
        heading: 'Naming decisions',
        note: 'done',
        answeredBy: 'reviewer',
      },
    },
    {
      case: "a later app run finds the user's answers unreturned on disk",
      returnAnswers: () => {
        saveEarlier(NAMING_ARGS, 'submitted', body('done'), OWNER, 'user');
        return startSession().collect(null, live());
      },
      expected: {
        outcome: 'submitted',
        heading: 'Naming decisions',
        note: 'done',
      },
    },
  ])(
    "every later return of the reviewer's answers keeps the mark: $case",
    async ({ returnAnswers, expected }) => {
      expect(await returnAnswers()).toEqual({ ...ANY_FORM, ...expected });
    },
  );

  it('a collect reopens a form left open into a hold', async () => {
    const earlier = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
    const { session, held } = startRouted(HELD_ROUTE);

    canWake = true;
    const payload = await session.collect(null, live());

    expect(presenter.shown).toEqual([]);
    expect(held).toEqual([
      {
        formId: earlier.id,
        ownerSessionId: 'app-1',
        form: parse(NAMING_ARGS),
        pagePictures: {},
      },
    ]);
    expect(payload.outcome).toBe('open');
  });

  it.each<{
    case: string;
    first: AgentFormRoute;
    before?: (service: RoutedService, id: string) => void;
    next: AgentFormRoute | null;
    shown: Partial<PresentedAgentForm<TestForm, TestBody>>[];
    isClosed: boolean;
    heldCalls: number;
  }>([
    {
      case: 'held, its route ends',
      first: HELD_ROUTE,
      next: null,
      shown: [
        { sessionId: 'app-1', ownerSessionId: 'app-1', label: OWN_LABEL },
      ],
      isClosed: false,
      heldCalls: 1,
    },
    {
      case: 'held, its route now shows',
      first: HELD_ROUTE,
      next: SHOWN_ROUTE,
      shown: [
        {
          sessionId: 'app-m',
          ownerSessionId: 'app-1',
          label: 'Form from gamma 2',
        },
      ],
      isClosed: false,
      heldCalls: 1,
    },
    {
      case: 'held, the same hold again',
      first: HELD_ROUTE,
      next: { ...HELD_ROUTE },
      shown: [],
      isClosed: false,
      heldCalls: 1,
    },
    {
      case: 'held, the hold moves to another session',
      first: HELD_ROUTE,
      next: { ...HELD_ROUTE, presentIn: 'app-n' },
      shown: [],
      isClosed: false,
      heldCalls: 2,
    },
    {
      case: 'shown, its route ends',
      first: SHOWN_ROUTE,
      next: null,
      shown: [
        { sessionId: 'app-1', ownerSessionId: 'app-1', label: OWN_LABEL },
      ],
      isClosed: true,
      heldCalls: 0,
    },
    {
      case: 'shown, its route moves to another session and holds',
      first: SHOWN_ROUTE,
      next: {
        presentIn: 'app-n',
        label: 'Form from delta',
        hold: true,
        holdAnswers: false,
      },
      shown: [
        {
          sessionId: 'app-n',
          ownerSessionId: 'app-1',
          label: 'Form from delta',
        },
      ],
      isClosed: true,
      heldCalls: 0,
    },
    {
      case: 'shown, the same route again',
      first: SHOWN_ROUTE,
      next: { ...SHOWN_ROUTE },
      shown: [],
      isClosed: false,
      heldCalls: 0,
    },
    {
      case: 'presented, its route ends',
      first: HELD_ROUTE,
      before: (service, id) => {
        service.present(id, REVIEWED, REVIEW);
      },
      next: null,
      shown: [
        {
          sessionId: 'app-1',
          ownerSessionId: 'app-1',
          label: 'wigley · Naming decisions, reviewed',
          form: REVIEWED,
          draft: body(''),
        },
      ],
      isClosed: true,
      heldCalls: 1,
    },
    {
      case: 'finished',
      first: HELD_ROUTE,
      before: (service, id) => {
        service.finishHeld(id, body('done'), REVIEW);
      },
      next: null,
      shown: [],
      isClosed: false,
      heldCalls: 1,
    },
    {
      case: 'after a detach',
      first: HELD_ROUTE,
      before: (service) => {
        service.detach();
      },
      next: null,
      shown: [],
      isClosed: false,
      heldCalls: 1,
    },
  ])(
    'moves an open form when its route changes: $case',
    ({ first, before, next, shown, isClosed, heldCalls }) => {
      const { service, session, held, change } = startRouted(first);
      void session.open(NAMING_ARGS, null, live());
      const { id } = newestSaved(fingerprintOf(NAMING_ARGS));
      before?.(service, id);
      const shownBefore = presenter.shown.length;
      const closedBefore = presenter.closed.length;

      change(next);

      expect(presenter.shown.slice(shownBefore)).toMatchObject(shown);
      expect(presenter.closed.slice(closedBefore)).toEqual(
        isClosed ? [id] : [],
      );
      expect(held.map((each) => each.formId)).toEqual(
        Array.from({ length: heldCalls }, () => id),
      );
    },
  );

  // The naming form shown in 'app-m' under `route`, its open call watched.
  function openShownForReview(route: AgentFormRoute = ANSWERS_ROUTE) {
    const routed = startRouted(route);
    const asking = routed.session.open(NAMING_ARGS, null, live());
    return {
      ...routed,
      asking,
      watched: watch(asking),
      id: presenter.latest().formId,
    };
  }

  function naming(note: string): HeldAgentAnswers<TestForm, TestBody> {
    return {
      formId: newestSaved(fingerprintOf(NAMING_ARGS)).id,
      ownerSessionId: 'app-1',
      form: parse(NAMING_ARGS),
      pagePictures: {},
      body: body(note),
      answeredAt: nowMs / 1000,
    };
  }

  // Breaks if a held submit returns early, closes the popup after the routing
  // hears of it, or leaves the answers unsaved.
  it('answersHold_SubmitUnderHoldAnswers_WaitsForReview', async () => {
    const { service, watched, answersHeld, id } = openShownForReview();

    presenter.submit(id, body('user pick'));
    await vi.advanceTimersByTimeAsync(0);

    expect(watched.settled).toBe(false);
    expect(answersHeld).toEqual([
      { answers: naming('user pick'), closed: [id] },
    ]);
    expect(service.heldAnswers(id)).toEqual(naming('user pick'));
    expect(await savedFile(id)).toMatchObject({
      outcome: 'open',
      body: body('user pick'),
    });
  });

  // Breaks if the held answers' save failure is swallowed again.
  it('answersHold_SaveFails_LogsTheLoss', async () => {
    const logLines: string[] = [];
    const routed = startRouted(ANSWERS_ROUTE, {
      log: (line) => logLines.push(line),
    });
    void routed.session.open(NAMING_ARGS, null, live());
    const id = presenter.latest().formId;
    vi.spyOn(files, 'write').mockRejectedValue(new Error('EACCES'));

    presenter.submit(id, body('user pick'));
    await vi.advanceTimersByTimeAsync(0);

    expect(logLines).toContain(
      `form held answers not saved: could not save form ${id}: EACCES`,
    );
    expect(routed.service.heldAnswers(id)).toEqual(naming('user pick'));
  });

  // Breaks if a submit the route does not hold, or a cancel, waits.
  it.each<{
    case: string;
    route: AgentFormRoute;
    end: (id: string) => void;
    outcome: string;
  }>([
    {
      case: 'a submit under a route that does not hold answers',
      route: SHOWN_ROUTE,
      end: (id) => presenter.submit(id, body('pick')),
      outcome: 'submitted',
    },
    {
      case: 'a cancel under a route that holds answers',
      route: ANSWERS_ROUTE,
      end: (id) => presenter.cancel(id, body('pick')),
      outcome: 'cancelled',
    },
  ])(
    'answersHold_EndThatDoesNotWait_ReturnsAtOnce: $case',
    async ({ route, end, outcome }) => {
      const { asking, answersHeld, id } = openShownForReview(route);

      end(id);

      expect(await asking).toEqual({
        outcome,
        heading: 'Naming decisions',
        note: 'pick',
        formId: id,
        finishedWaiting: 0,
      });
      expect(answersHeld).toEqual([]);
    },
  );

  // Breaks if the release with a body ends the form with the held body, marks
  // it the reviewer's, skips the review, leaves the answers held, or releases
  // a form whose answers are not held.
  it('answersHold_ReleaseAnswersWith_ReturnsTheGivenBodyAsTheUsers', async () => {
    const { service, asking, id } = openShownForReview();
    presenter.submit(id, body('user pick'));

    expect(service.releaseAnswersWith(id, body('filled'), REVIEW)).toBe(
      'released',
    );

    expect(await asking).toEqual({
      outcome: 'submitted',
      heading: 'Naming decisions',
      note: 'filled',
      formId: id,
      finishedWaiting: 0,
    });
    expect(await savedFile(id)).toMatchObject({
      outcome: 'submitted',
      answered_by: 'user',
      body: body('filled'),
      ...SAVED_REVIEW,
    });
    expect(service.releaseAnswersWith(id, body('again'), REVIEW)).toBe(
      'not-held',
    );
    expect(service.heldAnswers(id)).toBeNull();
  });

  // Breaks if a release with a trail leaves the saved form without the time of
  // the release, the time the answers were held, the reviewer or its calls, or
  // a release with no trail writes a `released` field.
  it('answersHold_ReleaseAnswersWithTrail_SavesWhenAndWhatTheReviewerDid', async () => {
    const routed = startRouted(ANSWERS_ROUTE, {
      clock: { now: () => nowMs },
    });
    const { service } = routed;
    void routed.session.open(NAMING_ARGS, null, live());
    const id = presenter.latest().formId;
    presenter.submit(id, body('user pick'));
    const heldAt = nowMs / 1000;
    nowMs += 5_000;

    service.releaseAnswers(id, { reviewer: 'host-1', calls: ['Bash', 'Read'] });

    expect(await savedFile(id)).toHaveProperty('released', {
      at: heldAt + 5,
      answered_at: heldAt,
      reviewer: 'host-1',
      calls: ['Bash', 'Read'],
    });
  });

  it('answersHold_ReleaseAnswersWithoutTrail_SavesNoReleasedField', async () => {
    const { service, id } = openShownForReview();
    presenter.submit(id, body('user pick'));

    service.releaseAnswers(id);

    expect(await savedFile(id)).not.toHaveProperty('released');
  });

  // Breaks if the release loses the body, marks it the reviewer's, or leaves
  // the answers held.
  it('answersHold_ReleaseAnswers_ReturnsTheUsersAnswers', async () => {
    const { service, asking, id } = openShownForReview();
    presenter.submit(id, body('user pick'));

    expect(service.releaseAnswers(id)).toBe('released');

    expect(await asking).toEqual({
      outcome: 'submitted',
      heading: 'Naming decisions',
      note: 'user pick',
      formId: id,
      finishedWaiting: 0,
    });
    expect(await savedFile(id)).toMatchObject({
      outcome: 'submitted',
      answered_by: 'user',
    });
    expect(service.releaseAnswers(id)).toBe('not-held');
    expect(service.heldAnswers(id)).toBeNull();
  });

  // Breaks if a return drops the user's answers from the draft or the saved
  // form, or the next submit ends the form.
  it('answersHold_ReturnAnswers_ShowsTheFormAgainAndHoldsTheNextSubmit', async () => {
    const { service, watched, answersHeld, id } = openShownForReview();
    presenter.submit(id, body('user pick'));
    const shownBefore = presenter.shown.length;

    expect(service.returnAnswers(id, REVIEWED, ['check item 1'])).toBe('shown');

    expect(presenter.shown.slice(shownBefore)).toMatchObject([
      {
        formId: id,
        sessionId: 'app-m',
        form: REVIEWED,
        draft: body('user pick'),
      },
    ]);
    expect((await savedFile(id)).sent_back).toEqual([
      { at: 1000, body: body('user pick'), callouts: ['check item 1'] },
    ]);
    presenter.submit(id, body('second pick'));
    await vi.advanceTimersByTimeAsync(0);
    expect(watched.settled).toBe(false);
    expect(answersHeld.map((each) => each.answers.body)).toEqual([
      body('user pick'),
      body('second pick'),
    ]);
  });

  // Breaks if held answers wait on a route that no longer holds them there,
  // or a route change that still holds them releases them.
  it.each<{ case: string; next: AgentFormRoute | null; isReleased: boolean }>([
    { case: 'the route goes', next: null, isReleased: true },
    {
      case: 'the route stops holding answers',
      next: SHOWN_ROUTE,
      isReleased: true,
    },
    {
      case: 'the route moves to another session',
      next: { ...ANSWERS_ROUTE, presentIn: 'app-n' },
      isReleased: true,
    },
    {
      case: 'the same route again',
      next: { ...ANSWERS_ROUTE },
      isReleased: false,
    },
  ])(
    'answersHold_RouteChanges_ReleasesWhenNoLongerHeldThere: $case',
    async ({ next, isReleased }) => {
      const { service, change, asking, watched, id } = openShownForReview();
      presenter.submit(id, body('user pick'));
      const shownBefore = presenter.shown.length;

      change(next);
      await vi.advanceTimersByTimeAsync(0);

      expect(watched.settled).toBe(isReleased);
      expect(presenter.shown.length).toBe(shownBefore);
      if (isReleased) {
        expect(await asking).toEqual({
          outcome: 'submitted',
          heading: 'Naming decisions',
          note: 'user pick',
          formId: id,
          finishedWaiting: 0,
        });
      } else {
        expect(service.heldAnswers(id)).toEqual(naming('user pick'));
      }
    },
  );

  describe('send back', () => {
    const REWORK = {
      items: [{ kind: 'question', index: 1, checklist: ['crop the header'] }],
    };

    // The test type's rework payload for the naming form `id`.
    function reworkOf(id: string, rework: unknown = REWORK): TestPayload {
      return {
        outcome: 'rework',
        heading: 'Naming decisions',
        note: '',
        rework,
        formId: id,
      };
    }

    // The naming form sent back after its open call returned a draft, so no
    // call waits on it.
    async function sentBackUnwaited() {
      const held = openHeld();
      await expireDeadline();
      expect((await held.asking).outcome).toBe('draft');
      held.service.sendBack(held.id, REVIEW, REWORK);
      return held;
    }

    // Breaks if the waiting call gets answers instead of the rework, the held
    // form is left in the window, or the file misses the end, review or rework.
    it('sendBack_CallWaiting_ReturnsTheReworkPayload', async () => {
      const { service, asking, id } = openHeld();

      expect(service.sendBack(id, REVIEW, REWORK)).toBe('sent-back');

      expect(await asking).toEqual(reworkOf(id));
      expect(presenter.closed).toEqual([id]);
      expect(await savedFile(id)).toMatchObject({
        outcome: 'rework',
        answered_by: 'reviewer',
        ...SAVED_REVIEW,
        rework: REWORK,
        returned: true,
      });
      expect(wakes).toEqual([]);
    });

    // Breaks if a form no call waits on is sent back without a wake, as one
    // whose call returned at once.
    it.each([
      {
        case: 'its open call returned a draft',
        isAtOnce: false,
        outcome: 'draft',
      },
      {
        case: 'its session returns every call at once',
        isAtOnce: true,
        outcome: 'open',
      },
    ])(
      'sendBack_NoCallWaiting_WakesWithTheSentBackText: $case',
      async ({ isAtOnce, outcome }) => {
        canWake = isAtOnce;
        const { service, asking, id } = openHeld();
        await expireDeadline();
        expect((await asking).outcome).toBe(outcome);

        service.sendBack(id, REVIEW, REWORK);

        expect(wakes).toEqual([
          [
            'app-1',
            appNoteBlock(
              TEST_FORM_TYPE.plugin,
              `Your form "Naming decisions" (round_id ${id}) was sent back unanswered by its reviewer. Call collect_last_form with round_id "${id}" for what to fix.`,
            ),
          ],
        ]);
      },
    );

    // Breaks if a collect reads a rework end through the answer hooks, leaves
    // it unreturned, or a replay loses the rework.
    it('sendBack_CollectAfterWake_ReturnsReworkThenAgain', async () => {
      const { session, id } = await sentBackUnwaited();

      expect(await session.collect(id, live())).toEqual(reworkOf(id));
      expect(store.ownedForm(OWNER, id, NO_CLAIMS)?.returned).toBe(true);
      expect(await session.collect(id, live())).toEqual(reworkOf(id));
    });

    // Breaks if a re-send after the rework was returned replays it forever
    // instead of opening the form again.
    it('sendBack_ResendSameFingerprint_GetsReworkOnceThenOpens', async () => {
      const { session, change, id } = await sentBackUnwaited();
      change(null);

      expect(await session.open(NAMING_ARGS, null, live())).toEqual(
        reworkOf(id),
      );
      expect(presenter.shown).toEqual([]);
      void session.open(NAMING_ARGS, null, live());

      expect(presenter.shown).toHaveLength(1);
      expect(presenter.latest()).toMatchObject({
        form: { heading: 'Naming decisions' },
      });
      expect(presenter.latest().formId).not.toBe(id);
      expect(presenter.latest().draft).toEqual(body(''));
    });

    // Breaks if the re-rendered form, whose fingerprint differs, gets the
    // rework handed back as an earlier form's answers, or opens unseen.
    it('sendBack_ResendOtherFingerprint_GetsReworkAndNothingOpens', async () => {
      const { session, change, id } = await sentBackUnwaited();
      change(null);

      expect(await session.open(PLACEMENT_ARGS, null, live())).toEqual(
        reworkOf(id),
      );
      expect(presenter.shown).toEqual([]);
      void session.open(PLACEMENT_ARGS, null, live());

      expect(presenter.shown).toHaveLength(1);
      expect(presenter.latest()).toMatchObject({
        form: { heading: 'Placement decisions' },
      });
    });

    // Breaks if a rework file read after an app restart loses its `rework`,
    // or a collect of it once returned stops returning it.
    it('sendBack_ReworkFromSavedFile_ReturnsReworkThenAgain', async () => {
      const rework = { items: ['x'] };
      const record = saveEarlier(
        NAMING_ARGS,
        'rework',
        body(''),
        OWNER,
        'reviewer',
        rework,
      );

      expect(await startSession().collect(record.id, live())).toEqual(
        reworkOf(record.id, rework),
      );
      expect(store.ownedForm(OWNER, record.id, NO_CLAIMS)?.returned).toBe(true);
      expect(await startSession().collect(record.id, live())).toEqual(
        reworkOf(record.id, rework),
      );
    });

    it.each<{
      case: string;
      route: AgentFormRoute;
      idOf: (service: RoutedService, heldIds: string[]) => string;
    }>([
      {
        case: 'a shown form',
        route: SHOWN_ROUTE,
        idOf: () => presenter.latest().formId,
      },
      { case: 'an unknown id', route: HELD_ROUTE, idOf: () => 'nope' },
      {
        case: 'after a detach',
        route: HELD_ROUTE,
        idOf: (service, heldIds) => {
          service.detach();
          return heldIds[0];
        },
      },
    ])('sendBack_NotHeld: $case', ({ route, idOf }) => {
      const { service, session, held } = startRouted(route);
      void session.open(NAMING_ARGS, null, live());
      const id = idOf(
        service,
        held.map((each) => each.formId),
      );
      const closed = [...presenter.closed];
      const records = store.all().map((record) => structuredClone(record));

      expect(service.sendBack(id, REVIEW, REWORK)).toBe('not-held');

      expect(presenter.closed).toEqual(closed);
      expect(store.all()).toEqual(records);
      expect(wakes).toEqual([]);
    });

    it('sendBack_TypeWithoutReworkPayload_Throws', () => {
      const { service, session, held } = startRouted(HELD_ROUTE, {
        type: { ...TEST_FORM_TYPE, reworkPayload: undefined },
      });
      void session.open(NAMING_ARGS, null, live());
      const id = held[0].formId;

      expect(() => service.sendBack(id, REVIEW, REWORK)).toThrow(
        new Error(
          'The form type has no reworkPayload, so its forms cannot be sent back.',
        ),
      );
      expect(service.heldForm(id)).not.toBeNull();
      expect(store.ownedForm(OWNER, id, NO_CLAIMS)).toMatchObject({
        outcome: 'open',
        review: null,
        rework: null,
      });
    });
  });

  describe("the type's saved-body hooks", () => {
    // TEST_FORM_TYPE with body hooks that mark what they touch: `savedBody`
    // adds ` @sent` to the note, `shownBody` reads the body and adds
    // ` @shown`, and `settledForm` adds the count of settles to the heading.
    const BODY_HOOKS_TYPE: AgentFormType<TestForm, TestBody, TestPayload> = {
      ...TEST_FORM_TYPE,
      savedBody: (_form, saved) => ({ ...saved, note: `${saved.note} @sent` }),
      shownBody: (form, saved) => {
        const read = TEST_FORM_TYPE.readBody(form, saved);
        return { ...read, note: `${read.note} @shown` };
      },
      settledForm: (form, items) => {
        const count = items.filter((item) => item.settle !== undefined).length;
        return { ...form, heading: `${form.heading} (${count} settled)` };
      },
    };
    // TEST_FORM_TYPE whose `picks` hold one answer per item: `settledForm`
    // drops each settled item and lists its 0-based index in `marks`, the
    // shown picks skip the settled items, and the saved picks hold null in
    // their place.
    const settledIndexesOf = (form: TestForm): number[] =>
      Array.isArray(form.marks) ? (form.marks as number[]) : [];
    const INDEX_HOOKS_TYPE: AgentFormType<TestForm, TestBody, TestPayload> = {
      ...TEST_FORM_TYPE,
      settledForm: (form, items) => {
        const settled = items
          .filter((item) => item.settle !== undefined)
          .map((item) => item.index - 1);
        return {
          ...form,
          items: form.items.filter((_, i) => !settled.includes(i)),
          marks: settled,
        };
      },
      shownBody: (form, saved) => {
        const settled = settledIndexesOf(form);
        const picks =
          isJsonObject(saved) && Array.isArray(saved.picks) ? saved.picks : [];
        return {
          note: TEST_FORM_TYPE.readBody(form, saved).note,
          picks: picks.filter((_, i) => !settled.includes(i)),
        };
      },
      savedBody: (form, shown) => {
        const settled = settledIndexesOf(form);
        const rest = [...(shown.picks ?? [])];
        const sentCount = form.items.length + settled.length;
        return {
          ...shown,
          picks: Array.from({ length: sentCount }, (_, i) =>
            settled.includes(i) ? null : (rest.shift() ?? null),
          ),
        };
      },
    };
    const SETTLE_REVIEW: AgentFormReview = {
      reviewedBy: 'host-m',
      items: [
        { kind: 'question', index: 1, recommend: 2 },
        {
          kind: 'question',
          index: 2,
          settle: {
            choice: 2,
            cite: 'R30.4',
            reason: 'Research backed: saves stay apart.',
          },
        },
      ],
      answers: null,
      note: null,
    };

    // Breaks if a write path saves the shown body as it is, or a type
    // without the hook has its body changed.
    it.each<{
      case: string;
      type: AgentFormType<TestForm, TestBody, TestPayload>;
      route: AgentFormRoute | null;
      act: (service: RoutedService, id: string) => Promise<unknown>;
      saved: (file: Record<string, unknown>) => unknown;
      expected: string;
    }>([
      {
        case: 'a draft',
        type: BODY_HOOKS_TYPE,
        route: null,
        act: (_service, id) => presenter.draft(id, body('x')),
        saved: (file) => file.body,
        expected: 'x @sent',
      },
      {
        case: 'a finish',
        type: BODY_HOOKS_TYPE,
        route: null,
        act: async (_service, id) => {
          presenter.submit(id, body('x'));
        },
        saved: (file) => file.body,
        expected: 'x @sent',
      },
      {
        case: 'a held submit',
        type: BODY_HOOKS_TYPE,
        route: ANSWERS_ROUTE,
        act: async (_service, id) => {
          presenter.submit(id, body('x'));
        },
        saved: (file) => file.body,
        expected: 'x @sent',
      },
      {
        case: 'a send-back of held answers',
        type: BODY_HOOKS_TYPE,
        route: ANSWERS_ROUTE,
        act: async (service, id) => {
          presenter.submit(id, body('x'));
          service.returnAnswers(id, REVIEWED, ['check']);
        },
        saved: (file) => (file.sent_back as { body: unknown }[])[0].body,
        expected: 'x @sent',
      },
      {
        case: 'a draft, the type without the hook',
        type: TEST_FORM_TYPE,
        route: null,
        act: (_service, id) => presenter.draft(id, body('x')),
        saved: (file) => file.body,
        expected: 'x',
      },
    ])(
      'savedBody shapes the saved body: $case',
      async ({ type, route, act, saved, expected }) => {
        const { service, session } = startRouted(route, { type });
        void session.open(NAMING_ARGS, null, live());
        const id = presenter.latest().formId;

        await act(service, id);

        expect(saved(await savedFile(id))).toEqual(body(expected));
      },
    );

    // Breaks if present shows the opened draft unread for the reviewer's
    // copy, or a form that opened with no draft shows a blank one.
    it.each([
      { case: 'nothing saved earlier', saved: null, draft: null },
      {
        // Read from the file, saved back as the held form showed it, then
        // read for the reviewer's copy.
        case: 'a draft saved earlier',
        saved: HALF_BODY,
        draft: body('half done @shown @sent @shown'),
      },
    ])(
      'present reads the opened draft through shownBody: $case',
      ({ saved, draft }) => {
        if (saved !== null) {
          saveEarlier(NAMING_ARGS, 'open', saved);
        }
        const { service, session, held } = startRouted(HELD_ROUTE, {
          type: BODY_HOOKS_TYPE,
        });
        void session.open(NAMING_ARGS, null, live());
        const id = held[0].formId;

        service.present(id, REVIEWED, REVIEW);

        expect(presenter.latest().draft).toEqual(draft);
      },
    );

    // Breaks if a replay of a saved finished form skips the settles its
    // review holds, or reads its body without shownBody.
    it.each([
      {
        case: 'a first return',
        review: SETTLE_REVIEW,
        returned: false,
        heading: 'Naming decisions (1 settled)',
      },
      {
        case: 'a return again',
        review: SETTLE_REVIEW,
        returned: true,
        heading: 'Naming decisions (1 settled)',
      },
      {
        case: 'a review with no settle',
        review: REVIEW,
        returned: false,
        heading: 'Naming decisions',
      },
    ])(
      'a collect by id of a finished file builds its payload from settledForm and shownBody: $case',
      async ({ review, returned, heading }) => {
        const record = saveEarlier(NAMING_ARGS, 'submitted', body('picked'));
        store.reviewed(record, review);
        if (returned) {
          store.markReturned(record);
        }
        const session = sessionOf({ type: BODY_HOOKS_TYPE });

        const payload = await session.collect(record.id, live());

        expect(payload).toMatchObject({
          outcome: 'submitted',
          heading,
          note: 'picked @shown',
        });
      },
    );

    // Breaks if a file a reviewer returned reopens without its newest return
    // applied after its settles, reads an older return's callouts, applies a
    // return to a form whose settles failed, fails to open when the type's
    // returnedForm throws, or is held for review before the user again.
    const RETURNED_FORM = (
      form: TestForm,
      saved: unknown,
      callouts: unknown,
    ) => ({
      ...form,
      heading: `${form.heading} returned ${JSON.stringify(callouts)} from ${(saved as TestBody).note}`,
    });
    it.each([
      {
        case: 'the newest return applied',
        type: { ...BODY_HOOKS_TYPE, returnedForm: RETURNED_FORM },
        heading: 'Naming decisions (1 settled) returned ["second"] from b',
      },
      {
        case: 'a returnedForm that throws, the settled form kept',
        type: {
          ...BODY_HOOKS_TYPE,
          returnedForm: () => {
            throw new Error('bad callouts');
          },
        },
        heading: 'Naming decisions (1 settled)',
      },
      {
        case: 'a settledForm that throws, the whole form kept',
        type: {
          ...BODY_HOOKS_TYPE,
          settledForm: () => {
            throw new Error('bad settle');
          },
          returnedForm: RETURNED_FORM,
        },
        heading: 'Naming decisions',
      },
    ])(
      'a file left open that a reviewer returned reopens through returnedForm: $case',
      async ({ type, heading }) => {
        const record = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
        store.reviewed(record, SETTLE_REVIEW);
        store.sentBack(record, body('a'), ['first']);
        store.sentBack(record, body('b'), ['second']);
        const session = sessionOf({ type });

        void session.collect(record.id, live());
        await vi.advanceTimersByTimeAsync(0);

        expect(presenter.latest()).toMatchObject({
          formId: record.id,
          form: { heading },
        });
      },
    );

    it('a file left open that a reviewer returned, with no saved review, reopens shown, not held', async () => {
      const record = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
      store.sentBack(record, body('a'), ['first']);
      const { session, held } = startRouted(HELD_ROUTE, {
        type: { ...BODY_HOOKS_TYPE, returnedForm: RETURNED_FORM },
      });

      void session.collect(record.id, live());
      await vi.advanceTimersByTimeAsync(0);

      expect(held).toEqual([]);
      expect(presenter.latest()).toMatchObject({
        formId: record.id,
        form: { heading: 'Naming decisions returned ["first"] from a' },
      });
    });

    // Breaks if a file left open reopens without the settles its review
    // holds, or with its body read without shownBody.
    it.each([
      { case: 'the next collect', byId: false },
      { case: 'a collect by id', byId: true },
    ])(
      'a file left open with a settle reopens through settledForm and shownBody: $case',
      async ({ byId }) => {
        const record = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
        store.reviewed(record, SETTLE_REVIEW);
        const session = sessionOf({ type: BODY_HOOKS_TYPE });

        void session.collect(byId ? record.id : null, live());
        await vi.advanceTimersByTimeAsync(0);

        expect(presenter.latest()).toMatchObject({
          formId: record.id,
          form: { heading: 'Naming decisions (1 settled)' },
          draft: body('half done @shown'),
        });
      },
    );

    // Breaks if a form a review passed is held again when it reopens, or its
    // saved draft is read for the settled form more than once, moving the
    // user's pick off its item.
    it.each([
      { case: 'the next collect', byId: false },
      { case: 'a collect by id', byId: true },
    ])(
      'a file left open that a review passed reopens shown, its draft on its items: $case',
      async ({ byId }) => {
        const args = { heading: 'Three', items: ['Q1', 'Q2', 'Q3'] };
        const record = saveEarlier(args, 'open', {
          note: 'half done',
          picks: [null, null, 'c'],
        });
        store.reviewed(record, {
          reviewedBy: 'host-m',
          items: [
            {
              kind: 'question',
              index: 2,
              settle: {
                choice: 1,
                cite: 'R1',
                reason: 'The user picked this last time.',
              },
            },
          ],
          answers: null,
          note: null,
        });
        const { session, held } = startRouted(HELD_ROUTE, {
          type: INDEX_HOOKS_TYPE,
        });

        void session.collect(byId ? record.id : null, live());
        await vi.advanceTimersByTimeAsync(0);

        expect(held).toEqual([]);
        expect(presenter.latest()).toMatchObject({
          formId: record.id,
          sessionId: 'app-m',
          form: { items: ['Q1', 'Q3'] },
          draft: { note: 'half done', picks: [null, 'c'] },
        });
      },
    );

    // Breaks if a re-sent form's draft reads the newest save without
    // shownBody, which drops a reviewer's settled answers.
    it('prefill reads the newest save through shownBody, the re-sent form left unsettled', async () => {
      const record = saveEarlier(NAMING_ARGS, 'cancelled', HALF_BODY);
      store.reviewed(record, SETTLE_REVIEW);
      store.markReturned(record);
      const session = sessionOf({ type: BODY_HOOKS_TYPE });

      void session.open(NAMING_ARGS, null, live());
      await vi.advanceTimersByTimeAsync(0);

      expect(presenter.latest()).toMatchObject({
        form: { heading: 'Naming decisions' },
        draft: body('finished: half done @shown'),
      });
    });
  });
});

describe('a call made while another form is open', () => {
  const PLACEMENT_FINGERPRINT = fingerprintOf(PLACEMENT_ARGS);
  // A naming form left open past its only call's deadline draft.
  async function leaveOpenDraft(session: AgentFormSession<TestPayload>) {
    const first = session.open(NAMING_ARGS, null, live());
    const naming = presenter.latest();
    await expireDeadline();
    expect((await first).outcome).toBe('draft');
    return naming;
  }

  // A naming form left open past its first call's deadline draft, and a
  // placement call queued behind it 100 s after the first.
  async function queueBehindOpenDraft(session: AgentFormSession<TestPayload>) {
    const first = session.open(NAMING_ARGS, null, live());
    const naming = presenter.latest();
    presenter.draft(naming.formId, body('choice 2'));
    await vi.advanceTimersByTimeAsync(100_000);
    const queued = session.open(PLACEMENT_ARGS, null, live());
    await expireDeadline(DEFAULT_DEADLINE_SECONDS - 100);
    return { firstDraft: await first, naming, queued };
  }

  it("keeps waiting past the first call's deadline draft while the form is still open", async () => {
    const session = startSession();
    const { firstDraft, naming, queued } = await queueBehindOpenDraft(session);

    expect(firstDraft.outcome).toBe('draft');
    expect(firstDraft.note).toBe('choice 2');
    expect(watch(queued).settled).toBe(false);
    expect(presenter.shown).toHaveLength(1);
    expect(presenter.closed).toEqual([]);
    expect((await savedFile(naming.formId)).outcome).toBe('open');
  });

  it('returns a draft at its own deadline without opening its form or replacing the open one', async () => {
    const session = startSession();
    const { naming, queued } = await queueBehindOpenDraft(session);

    await expireDeadline(100);
    const payload = await queued;

    expect(payload).toEqual({
      outcome: 'draft',
      heading: 'Placement decisions',
      note: '',
      notShown: true,
      blockingHeading: 'Naming decisions',
    });
    expect(presenter.shown).toHaveLength(1);
    expect(presenter.closed).toEqual([]);
    expect(store.newestFor(PLACEMENT_FINGERPRINT)).toBeNull();
    canWake = true;
    const stillOpen = await session.collect(null, live());
    expect(stillOpen.outcome).toBe('open');
    expect(stillOpen.heading).toBe('Naming decisions');
    expect((await savedFile(naming.formId)).outcome).toBe('open');
  });

  // The placement call's not-shown draft, returned at its own deadline.
  async function refuseBehindOpenDraft(session: AgentFormSession<TestPayload>) {
    const { naming, queued } = await queueBehindOpenDraft(session);
    await expireDeadline(100);
    const refused = await queued;
    expect(refused.notShown).toBe(true);
    return naming;
  }

  // Each way a placement call comes to wait behind the open naming form.
  const WAITING_CALLS: {
    call: string;
    waitBehind: (session: AgentFormSession<TestPayload>) => Promise<{
      naming: Awaited<ReturnType<typeof leaveOpenDraft>>;
      waiting: Promise<TestPayload>;
    }>;
  }[] = [
    {
      call: 'a queued call',
      waitBehind: async (session) => {
        const { naming, queued } = await queueBehindOpenDraft(session);
        return { naming, waiting: queued };
      },
    },
    {
      call: 'a re-send of a refused call',
      waitBehind: async (session) => ({
        naming: await refuseBehindOpenDraft(session),
        waiting: session.open(PLACEMENT_ARGS, null, live()),
      }),
    },
    {
      call: 'a fresh call',
      waitBehind: async (session) => ({
        naming: await leaveOpenDraft(session),
        waiting: session.open(PLACEMENT_ARGS, null, live()),
      }),
    },
  ];

  it.each(WAITING_CALLS)(
    'opens the form of $call once the user submits the open one',
    async ({ waitBehind }) => {
      const session = startSession();
      const { naming, waiting } = await waitBehind(session);

      presenter.submit(naming.formId, body('choice 1'));
      // Collected in the submit's own tick, before the woken call runs, so the
      // call opens its form instead of handing this one back.
      const collected = await session.collect(null, live());
      await vi.advanceTimersByTimeAsync(0);

      expect(collected.outcome).toBe('submitted');
      expect(presenter.shown).toHaveLength(2);
      expect(presenter.latest().form).toEqual(parse(PLACEMENT_ARGS));
      presenter.submit(presenter.latest().formId, body('choice 2'));
      const answered = await waiting;
      expect(answered.outcome).toBe('submitted');
      expect(answered.earlier_heading).toBeUndefined();
      expect(answered.note).toBe('choice 2');
    },
  );

  it.each([
    { call: 'a re-send of a refused call', leaveOpen: refuseBehindOpenDraft },
    { call: 'a fresh call', leaveOpen: leaveOpenDraft },
  ])(
    'makes $call wait behind an open draft and return a not-shown draft at its deadline',
    async ({ leaveOpen }) => {
      const session = startSession();
      const naming = await leaveOpen(session);

      const waiting = session.open(PLACEMENT_ARGS, null, live());
      const settled = watch(waiting);
      await vi.advanceTimersByTimeAsync(1000);

      expect(settled.settled).toBe(false);
      expect(presenter.shown).toHaveLength(1);
      expect(presenter.closed).toEqual([]);
      expect((await savedFile(naming.formId)).outcome).toBe('open');
      await expireDeadline();
      const payload = await waiting;
      expect(payload.outcome).toBe('draft');
      expect(payload.notShown).toBe(true);
      expect(presenter.shown).toHaveLength(1);
      expect(presenter.closed).toEqual([]);
      expect(store.newestFor(PLACEMENT_FINGERPRINT)).toBeNull();
      expect((await savedFile(naming.formId)).outcome).toBe('open');
    },
  );

  it('hands back the open draft to a fresh call woken by its submit, then opens the fresh form on a re-send', async () => {
    const session = startSession();
    const naming = await leaveOpenDraft(session);
    const fresh = session.open(PLACEMENT_ARGS, null, live());

    presenter.submit(naming.formId, body('choice 1'));
    const handed = await fresh;

    expect(handed.outcome).toBe('submitted');
    expect(handed.earlier_heading).toBe('Naming decisions');
    expect(presenter.shown).toHaveLength(1);
    expect((await savedFile(naming.formId)).returned).toBe(true);
    void session.open(PLACEMENT_ARGS, null, live());
    expect(presenter.shown).toHaveLength(2);
    expect(presenter.latest().form).toEqual(parse(PLACEMENT_ARGS));
  });

  it('returns the open draft, not a not-shown draft, to a re-send of the open form whose deadline passes while queued', async () => {
    const session = startSession();
    void session.open(NAMING_ARGS, null, live());
    const resent = session.open(NAMING_ARGS, null, live());
    presenter.draft(presenter.latest().formId, body('choice 2'));

    // Fires the open call's deadline and the re-send's in one step, so the
    // re-send's passes before the open call's turn ends.
    vi.advanceTimersByTime(DEFAULT_DEADLINE_SECONDS * 1000);
    const payload = await resent;

    expect(payload.outcome).toBe('draft');
    expect(payload).not.toHaveProperty('notShown');
    expect(payload.note).toBe('choice 2');
    expect(presenter.shown).toHaveLength(1);
  });

  it('opens at most one form when one submit wakes calls queued behind aborted ones', async () => {
    const TESTING_ARGS = {
      heading: 'Testing decisions',
      items: ['what covers it'],
    };
    const session = startSession();
    const first = session.open(NAMING_ARGS, null, live());
    const naming = presenter.latest();
    const hostB1 = new AbortController();
    const b1 = session.open(SCOPE_ARGS, null, hostB1.signal);
    const placement = session.open(PLACEMENT_ARGS, null, live());
    const hostB2 = new AbortController();
    const b2 = session.open(SCOPE_ARGS, null, hostB2.signal);
    const testing = session.open(TESTING_ARGS, null, live());
    const testingCall = watch(testing);

    hostB1.abort();
    hostB2.abort();
    await expect(b1).rejects.toThrow(/open_form/);
    await expect(b2).rejects.toThrow(/open_form/);
    presenter.submit(naming.formId, body('choice 1'));
    expect((await first).outcome).toBe('submitted');
    await vi.advanceTimersByTimeAsync(0);

    expect(presenter.shown).toHaveLength(2);
    expect(presenter.latest().form).toEqual(parse(PLACEMENT_ARGS));
    expect(testingCall.settled).toBe(false);
    expect((await savedFile(naming.formId)).returned).toBe(true);
    presenter.submit(presenter.latest().formId, body('choice 2'));
    expect((await placement).note).toBe('choice 2');
    await vi.advanceTimersByTimeAsync(0);
    expect(presenter.shown).toHaveLength(3);
    expect(presenter.latest().form).toEqual(parse(TESTING_ARGS));
    presenter.submit(presenter.latest().formId, body('choice 1'));
    const answered = await testing;
    expect(answered.outcome).toBe('submitted');
    expect(answered.earlier_heading).toBeUndefined();
  });

  it('makes a re-send wait when two queued calls were refused behind one open draft', async () => {
    const session = startSession();
    const first = session.open(NAMING_ARGS, null, live());
    const naming = presenter.latest();
    const placement = session.open(PLACEMENT_ARGS, null, live());
    const scope = session.open(SCOPE_ARGS, null, live());
    await expireDeadline();
    expect((await first).outcome).toBe('draft');
    expect((await placement).notShown).toBe(true);
    expect((await scope).notShown).toBe(true);

    const resent = session.open(PLACEMENT_ARGS, null, live());
    const settled = watch(resent);
    await vi.advanceTimersByTimeAsync(1000);

    expect(settled.settled).toBe(false);
    expect(presenter.shown).toHaveLength(1);
    expect(presenter.closed).toEqual([]);
    expect((await savedFile(naming.formId)).outcome).toBe('open');
    await expireDeadline();
    expect((await resent).notShown).toBe(true);
    expect(presenter.closed).toEqual([]);
  });

  it('rejects and opens nothing once its session ends', async () => {
    const session = startSession();
    const first = session.open(NAMING_ARGS, null, live());
    const queued = session.open(PLACEMENT_ARGS, null, live());
    const settled = watch(first);

    session.end();
    await expect(queued).rejects.toThrow(/open_form/);

    expect(settled.settled).toBe(true);
    expect(presenter.shown).toHaveLength(1);
    expect(store.newestFor(PLACEMENT_FINGERPRINT)).toBeNull();
  });

  it('rejects and opens nothing once its signal aborts while queued', async () => {
    const session = startSession();
    void session.open(NAMING_ARGS, null, live());
    const host = new AbortController();
    const queued = session.open(PLACEMENT_ARGS, null, host.signal);

    host.abort();
    await expect(queued).rejects.toThrow(/open_form/);

    expect(presenter.shown).toHaveLength(1);
    expect(presenter.closed).toEqual([]);
    expect(store.newestFor(PLACEMENT_FINGERPRINT)).toBeNull();
  });

  it('rejects a call whose signal is already aborted and replaces nothing', async () => {
    const session = startSession();
    void session.open(NAMING_ARGS, null, live());
    await expireDeadline();
    const host = new AbortController();
    host.abort();

    await expect(
      session.open(PLACEMENT_ARGS, null, host.signal),
    ).rejects.toThrow(/open_form/);

    expect(presenter.shown).toHaveLength(1);
    expect(presenter.closed).toEqual([]);
    expect(store.newestFor(PLACEMENT_FINGERPRINT)).toBeNull();
  });

  describe('with two forms reopened after an app quit', () => {
    let autoAnswerOn: boolean;

    beforeEach(() => {
      autoAnswerOn = false;
    });

    // A session whose auto-answer `autoAnswerOn` turns on, with the naming
    // and placement forms an earlier run left open reopened by one collect,
    // both unfinished.
    async function startWithTwoReopened() {
      const { naming, placement } = saveTwoLeftOpen();
      const session = createAgentFormService({
        type: TEST_FORM_TYPE,
        presenter,
        store,
        wake,
        defaultDeadlineSeconds: () => DEFAULT_DEADLINE_SECONDS,
        timers: globalTimers,
        autoAnswer: {
          isOn: () => autoAnswerOn,
          body: (form) => body(`recommended for ${form.heading}`),
          payload: (form, answered) => ({
            outcome: 'auto_answered',
            heading: form.heading,
            note: answered.note,
          }),
        },
      }).startSession({ id: 'app-1', info: SESSION });
      canWake = true;
      expect((await session.collect(null, live())).outcome).toBe('open');
      canWake = false;
      expect(shownIds()).toEqual([naming.id, placement.id]);
      return { session, naming, placement };
    }

    it('a re-send of the second open form re-attaches to it once the first is finished', async () => {
      const { session, naming, placement } = await startWithTwoReopened();
      const resend = session.open(PLACEMENT_ARGS, null, live());
      const resent = watch(resend);
      await vi.advanceTimersByTimeAsync(0);
      expect(resent.settled).toBe(false);
      expect(shownIds()).toEqual([naming.id, placement.id]);

      presenter.submit(naming.id, body('naming done'));
      await vi.advanceTimersByTimeAsync(0);
      expect(resent.settled).toBe(false);
      expect(shownIds()).toEqual([naming.id, placement.id]);

      presenter.submit(placement.id, body('placement done'));
      expect(await resend).toMatchObject({
        outcome: 'submitted',
        heading: 'Placement decisions',
        note: 'placement done',
      });
    });

    it('a call for a third form waits until every open form is finished', async () => {
      const { session, naming, placement } = await startWithTwoReopened();
      const scope = session.open(SCOPE_ARGS, null, live());
      const asked = watch(scope);

      presenter.submit(naming.id, body('naming done'));
      await vi.advanceTimersByTimeAsync(0);
      expect(asked.settled).toBe(false);
      expect(shownIds()).toEqual([naming.id, placement.id]);

      presenter.submit(placement.id, body('placement done'));
      expect(await scope).toMatchObject({
        earlier_heading: 'Naming decisions',
        note: 'naming done',
      });
      expect(await session.open(SCOPE_ARGS, null, live())).toMatchObject({
        earlier_heading: 'Placement decisions',
        note: 'placement done',
      });
      void session.open(SCOPE_ARGS, null, live());
      expect(presenter.latest().form.heading).toBe('Scope decisions');
    });

    it('hands back the finished form while an older one is unfinished', async () => {
      const { session, naming, placement } = await startWithTwoReopened();
      presenter.submit(placement.id, body('placement done'));
      autoAnswerOn = true;

      const payload = await session.open(SCOPE_ARGS, null, live());

      expect(payload).toMatchObject({
        earlier_heading: 'Placement decisions',
        note: 'placement done',
      });
      expect(presenter.closed).toEqual([placement.id]);
      expect((await savedFile(naming.id)).outcome).toBe('open');
    });

    it('does not replay the last finished form while another form is open', async () => {
      const { session, naming, placement } = await startWithTwoReopened();
      presenter.submit(placement.id, body('placement done'));
      autoAnswerOn = true;
      expect(await session.open(PLACEMENT_ARGS, null, live())).toMatchObject({
        outcome: 'submitted',
        note: 'placement done',
      });
      autoAnswerOn = false;
      const resend = session.open(PLACEMENT_ARGS, null, live());

      presenter.submit(naming.id, body('naming done'));

      expect(await resend).toMatchObject({
        earlier_heading: 'Naming decisions',
        note: 'naming done',
      });
    });
  });
});

describe('saved forms from an earlier app run', () => {
  it('pre-fills a re-sent form from its saved draft', async () => {
    saveEarlier(NAMING_ARGS, 'open', HALF_BODY);

    void startSession().open(NAMING_ARGS, null, live());
    const shown = presenter.latest();

    expect(shown.draft).toEqual(HALF_BODY);
    expect((await savedFile(shown.formId)).body).toEqual(HALF_BODY);
  });

  it('pre-fills a fresh form from an older form already returned', () => {
    const earlier = saveEarlier(NAMING_ARGS, 'submitted', HALF_BODY);
    store.markReturned(earlier);

    void startSession().open(NAMING_ARGS, null, live());

    expect(presenter.latest().formId).not.toBe(earlier.id);
    expect(presenter.latest().draft).toEqual(body('finished: half done'));
  });

  it('returns the saved finished form to collect_last_form and marks it returned', async () => {
    const earlier = saveEarlier(NAMING_ARGS, 'submitted', HALF_BODY);
    const session = startSession();

    const first = await session.collect(null, live());
    const second = await session.collect(null, live());

    expect(first.outcome).toBe('submitted');
    expect(first.note).toBe('half done');
    expect(second).toEqual(first);
    expect(newestSaved(earlier.fingerprint).returned).toBe(true);
  });

  it('hands back the saved finished form to a new form', async () => {
    saveEarlier(NAMING_ARGS, 'submitted', HALF_BODY);

    const handed = await startSession().open(PLACEMENT_ARGS, null, live());

    expect(handed.earlier_heading).toBe('Naming decisions');
    expect(presenter.shown).toEqual([]);
  });

  it('returns the saved finished form plainly when that form is re-sent', async () => {
    saveEarlier(NAMING_ARGS, 'submitted', HALF_BODY);

    const payload = await startSession().open(NAMING_ARGS, null, live());

    expect(payload.outcome).toBe('submitted');
    expect(payload).not.toHaveProperty('earlier_heading');
    expect(presenter.shown).toEqual([]);
  });

  it("never returns another session's saved form", async () => {
    saveEarlier(NAMING_ARGS, 'submitted', HALF_BODY, {
      rowId: 'app-2',
      sessionId: 'session-2',
      projectDir: '/work/wigley',
    });

    expect((await startSession().collect(null, live())).outcome).toBe(
      'no_form',
    );
  });

  it('hands back nothing without a session id or a project folder', async () => {
    const nobody = { sessionId: null, projectDir: null };
    saveEarlier(NAMING_ARGS, 'submitted', HALF_BODY, {
      ...nobody,
      rowId: 'app-1',
    });

    const pending = startSession(nobody).open(PLACEMENT_ARGS, null, live());
    await expireDeadline();
    const payload = await pending;

    expect(payload.outcome).toBe('draft');
    expect(payload).not.toHaveProperty('earlier_heading');
    expect(presenter.shown).toHaveLength(1);
  });

  // Args the test type's parser rejects: an empty item list.
  const OLD_SHAPE_ARGS = { heading: 'Old review', items: [] };

  function saveUnparseable(): SavedAgentForm {
    const record = store.create(
      OWNER,
      'unparseable',
      OLD_SHAPE_ARGS,
      HALF_BODY,
      null,
    );
    store.finish(record, 'submitted', HALF_BODY);
    return record;
  }

  it('reports a saved form that no longer parses to collect_last_form and leaves it unreturned', async () => {
    const record = saveUnparseable();
    const session = startSession();

    const failed = session.collect(null, live());

    await expect(failed).rejects.toThrow(/Old review/);
    await expect(failed).rejects.toThrow(`${record.id}.json`);
    await expect(failed).rejects.toThrow(
      '(Bad form: items must be a non-empty array of strings)',
    );
    expect((await savedFile(record.id)).returned).toBe(false);
  });

  it('passes over a reported unparseable form on the next call, still unreturned', async () => {
    const record = saveUnparseable();
    const session = startSession();
    await session.collect(null, live()).catch(() => {});

    const payload = await session.collect(null, live());

    expect(payload.outcome).toBe('no_form');
    expect((await savedFile(record.id)).returned).toBe(false);
  });

  it('returns a newer readable form behind a reported unparseable one', async () => {
    const unreadable = saveUnparseable();
    nowMs = 2_000_000;
    const newer = saveEarlier(NAMING_ARGS, 'submitted', HALF_BODY);
    const session = startSession();
    await expect(session.collect(null, live())).rejects.toThrow(/Old review/);

    const payload = await session.collect(null, live());

    expect(payload.outcome).toBe('submitted');
    expect(payload.note).toBe('half done');
    expect((await savedFile(newer.id)).returned).toBe(true);
    expect((await savedFile(unreadable.id)).returned).toBe(false);
  });

  it('reports an unparseable saved form to a new form, which opens once re-sent', async () => {
    const record = saveUnparseable();
    const session = startSession();

    await expect(session.open(NAMING_ARGS, null, live())).rejects.toThrow(
      /Old review/,
    );
    expect(presenter.shown).toEqual([]);
    void session.open(NAMING_ARGS, null, live());

    expect(presenter.shown).toHaveLength(1);
    expect((await savedFile(record.id)).returned).toBe(false);
  });
});

describe('pre-fill', () => {
  it('passes finished to prefill: true for a finished save, false for an open draft', () => {
    store.markReturned(saveEarlier(NAMING_ARGS, 'submitted', HALF_BODY));
    void startSession().open(NAMING_ARGS, null, live());
    expect(latestDraft()).toEqual(body('finished: half done'));

    saveEarlier(PLACEMENT_ARGS, 'open', HALF_BODY);
    void startSession({ sessionId: 'session-2' }).open(
      PLACEMENT_ARGS,
      null,
      live(),
    );
    expect(latestDraft()).toEqual(body('half done'));
  });
});

describe("the user's answers on disk", () => {
  it('saves drafts as they arrive, and marks the file returned only once a reply carries it', async () => {
    const session = startSession();
    const first = session.open(NAMING_ARGS, null, live());
    const shown = presenter.latest();
    await expireDeadline();
    await first;

    presenter.draft(shown.formId, body('half'));
    expect(await savedFile(shown.formId)).toMatchObject({
      outcome: 'open',
      body: { note: 'half' },
    });

    presenter.submit(shown.formId, body('done'));
    expect(await savedFile(shown.formId)).toMatchObject({
      outcome: 'submitted',
      returned: false,
      body: { note: 'done' },
    });

    await session.collect(null, live());
    expect((await savedFile(shown.formId)).returned).toBe(true);
  });

  it('keeps the first finish in both the answer and the file', async () => {
    const pending = startSession().open(NAMING_ARGS, null, live());
    const shown = presenter.latest();

    presenter.submit(shown.formId, body('submit'));
    presenter.cancel(shown.formId, body('cancel'));
    const payload = await pending;

    expect(payload).toMatchObject({ outcome: 'submitted', note: 'submit' });
    expect(await savedFile(shown.formId)).toMatchObject({
      outcome: 'submitted',
      body: { note: 'submit' },
    });
    expect(presenter.closed).toEqual([shown.formId]);
  });

  it("rejects the caller with a draft's failed write and keeps the draft for the reply", async () => {
    const pending = startSession().open(NAMING_ARGS, null, live());
    const shown = presenter.latest();
    vi.spyOn(store, 'saveBody').mockRejectedValue(
      new Error('could not save form r: EACCES'),
    );

    await expect(presenter.draft(shown.formId, body('half'))).rejects.toThrow(
      'could not save form r: EACCES',
    );
    await expireDeadline();

    expect(await pending).toMatchObject({ outcome: 'draft', note: 'half' });
  });

  it('drops a draft that arrives after the finish', async () => {
    const pending = startSession().open(NAMING_ARGS, null, live());
    const shown = presenter.latest();
    presenter.submit(shown.formId, body('done'));
    await pending;

    presenter.draft(shown.formId, body('late'));

    expect(await savedFile(shown.formId)).toMatchObject({
      outcome: 'submitted',
      body: { note: 'done' },
    });
  });
});

describe('a session that ends', () => {
  // The open call of the row, which its `wait` may wait on.
  let opening: Promise<TestPayload>;

  it.each<{
    call: string;
    wait(session: AgentFormSession<TestPayload>): Promise<TestPayload>;
  }>([
    { call: 'the open call', wait: () => opening },
    {
      call: 'a collect call',
      wait: (session) => session.collect(null, live()),
    },
  ])(
    'closes its open form, keeps its answers and rejects $call naming the open tool',
    async ({ wait }) => {
      const session = startSession();
      opening = session.open(NAMING_ARGS, null, live());
      const settledOpening = expect(opening).rejects.toThrow(/open_form/);
      const shown = presenter.latest();
      presenter.draft(shown.formId, body('half'));
      const waiting = wait(session);

      session.end();

      expect(presenter.closed).toEqual([shown.formId]);
      await expect(waiting).rejects.toThrow(/open_form/);
      await settledOpening;
      expect(vi.getTimerCount()).toBe(0);
      expect(await savedFile(shown.formId)).toMatchObject({
        outcome: 'open',
        body: { note: 'half' },
      });
    },
  );

  it('still returns the answers of a form the user finished just before it ended', async () => {
    const session = startSession();
    const waiting = session.open(NAMING_ARGS, null, live());
    presenter.submit(presenter.latest().formId, body('done'));

    session.end();

    expect(await waiting).toMatchObject({ outcome: 'submitted', note: 'done' });
  });

  it('rejects every later open call', async () => {
    const session = startSession();
    session.end();

    await expect(session.open(NAMING_ARGS, null, live())).rejects.toThrow(
      /open_form/,
    );
  });

  it('lets the next session re-send the form pre-filled', async () => {
    const session = startSession();
    const waiting = session.open(NAMING_ARGS, null, live());
    presenter.draft(presenter.latest().formId, body('half'));
    session.end();
    await expect(waiting).rejects.toThrow(/open_form/);

    void startSession().open(NAMING_ARGS, null, live());

    expect(presenter.latest().draft).toEqual(body('half'));
  });

  it('closes nothing when no form is open', () => {
    startSession().end();

    expect(presenter.closed).toEqual([]);
  });

  it('closes every open form', async () => {
    const { naming, placement } = saveTwoLeftOpen();
    const session = startSession();
    canWake = true;
    await session.collect(null, live());

    session.end();

    expect(presenter.closed).toEqual([naming.id, placement.id]);
  });
});

describe('a session moved to a new host id', () => {
  // A session whose host id `moveHost` changes in place: as `/clear` does with
  // no past ids, as a restart that carries the work does with them.
  function startMovableSession(more: Parameters<typeof newService>[1] = {}) {
    const info: AgentFormOwnerInfo = { ...SESSION };
    const service = newService(globalTimers, more);
    const session = service.startSession({ id: 'app-1', info });
    const moveHost = (
      sessionId = 'session-2',
      pastSessionIds: readonly string[] = [],
    ) => {
      info.sessionId = sessionId;
      info.pastSessionIds = pastSessionIds;
    };
    return { service, session, moveHost };
  }

  it.each([
    {
      case: 'submitted after the move',
      finishBeforeMove: false,
    },
    {
      case: 'already returned before the move',
      finishBeforeMove: true,
    },
  ])(
    'never returns a form of the old host id to collect: $case',
    async ({ finishBeforeMove }) => {
      const { session, moveHost } = startMovableSession();
      const asking = session.open(NAMING_ARGS, null, live());
      const shown = presenter.latest();
      if (finishBeforeMove) {
        presenter.submit(shown.formId, body('choice 1'));
        await asking;
        moveHost();
      } else {
        await expireDeadline();
        await asking;
        moveHost();
        presenter.submit(shown.formId, body('choice 1'));
      }

      const collected = await session.collect(null, live());

      expect(collected.outcome).toBe('no_form');
      expect(await savedFile(shown.formId)).toMatchObject({
        outcome: 'submitted',
        returned: finishBeforeMove,
        session_id: 'session-1',
      });
    },
  );

  it('opens a new form under the new id, leaving an unfinished old form open on disk', async () => {
    const { session, moveHost } = startMovableSession();
    const asking = session.open(NAMING_ARGS, null, live());
    const old = presenter.latest();
    presenter.draft(old.formId, body('half'));
    moveHost();

    void session.open(PLACEMENT_ARGS, null, live());

    expect((await asking).outcome).toBe('draft');
    await vi.advanceTimersByTimeAsync(0);
    expect(presenter.closed).toEqual([old.formId]);
    expect(await savedFile(old.formId)).toMatchObject({
      outcome: 'open',
      session_id: 'session-1',
    });
    expect(await savedFile(presenter.latest().formId)).toMatchObject({
      fingerprint: fingerprintOf(PLACEMENT_ARGS),
      session_id: 'session-2',
    });
  });

  it('does not wake the session for an old host id form submitted after the move', async () => {
    const { session, moveHost } = startMovableSession();
    const asking = session.open(NAMING_ARGS, null, live());
    const shown = presenter.latest();
    await expireDeadline();
    await asking;
    moveHost();

    presenter.submit(shown.formId, body('choice 1'));

    expect(wakes).toEqual([]);
  });

  it('rejects a call queued under the old id, opening nothing under the new one', async () => {
    const { session, moveHost } = startMovableSession();
    void session.open(NAMING_ARGS, null, live());
    const queued = session.open(PLACEMENT_ARGS, null, live());
    moveHost();

    void session.collect(null, live());

    await expect(queued).rejects.toThrow(/new host id.*open_form/);
    expect(presenter.shown).toHaveLength(1);
    expect(store.newestFor(fingerprintOf(PLACEMENT_ARGS))).toBeNull();
  });

  it('closes every reopened form, leaving each file open on disk', async () => {
    const { naming, placement } = saveTwoLeftOpen();
    const { session, moveHost } = startMovableSession();
    canWake = true;
    await session.collect(null, live());
    moveHost();

    expect((await session.collect(null, live())).outcome).toBe('no_form');

    expect(presenter.closed).toEqual([naming.id, placement.id]);
    expect((await savedFile(naming.id)).outcome).toBe('open');
    expect((await savedFile(placement.id)).outcome).toBe('open');
  });

  it.each([
    { case: 'before the first call', callsBeforeSubmit: false },
    { case: 'after the first call', callsBeforeSubmit: true },
  ])(
    'carried_OpenForm_StaysAndItsAnswerReturns: submitted $case of the new conversation',
    async ({ callsBeforeSubmit }) => {
      const { session, moveHost } = startMovableSession();
      const formId = await openPastDraft(session);
      canWake = true;
      moveHost('session-2', ['session-1']);
      if (callsBeforeSubmit) {
        expect(await session.collect(null, live())).toMatchObject({
          outcome: 'open',
          formId,
        });
      }
      expect(presenter.closed).toEqual([]);

      presenter.submit(formId, body('choice 1'));

      expect(await session.collect(null, live())).toMatchObject({
        outcome: 'submitted',
        note: 'choice 1',
        formId,
      });
      expect(presenter.shown).toHaveLength(1);
    },
  );

  it('carried_SubmitBeforeTheFirstCall_WakesTheRow', async () => {
    const { session, moveHost } = startMovableSession();
    const formId = await openPastDraft(session);
    moveHost('session-2', ['session-1']);

    presenter.submit(formId, body('choice 1'));

    expect(wakes).toEqual([['app-1', expect.stringContaining(formId)]]);
  });

  it('carried_FormOfAnEarlierClearedId_LeavesAndWakesNothing', async () => {
    const { session, moveHost } = startMovableSession();
    const formId = await openPastDraft(session);
    moveHost('session-3', ['session-2']);

    presenter.submit(formId, body('choice 1'));

    expect(wakes).toEqual([]);
    expect((await session.collect(null, live())).outcome).toBe('no_form');
  });

  it('carried_FinishedUnreturned_CollectReturnsIt', async () => {
    const { session, moveHost } = startMovableSession();
    const formId = await openPastDraft(session);
    presenter.submit(formId, body('choice 1'));
    moveHost('session-2', ['session-1']);

    const collected = await session.collect(null, live());

    expect(collected).toMatchObject({
      outcome: 'submitted',
      note: 'choice 1',
      formId,
    });
    expect(await savedFile(formId)).toMatchObject({
      returned: true,
      session_id: 'session-1',
    });
  });

  it('carried_HeldSubmit_ReleaseWakesTheRow', async () => {
    const { service, session, moveHost } = startMovableSession({
      routing: routingTo({ hold: false, holdAnswers: true }),
    });
    const formId = await openPastDraft(session);
    presenter.submit(formId, body('choice 1'));
    moveHost('session-2', ['session-1']);
    expect(wakes).toEqual([]);

    expect(service.releaseAnswers(formId)).toBe('released');

    expect(wakes).toEqual([['app-1', expect.stringContaining(formId)]]);
    expect(await session.collect(null, live())).toMatchObject({
      outcome: 'submitted',
      note: 'choice 1',
      formId,
    });
  });

  it('carriedBack_FormMadeInBetween_IsKept', async () => {
    const { session, moveHost } = startMovableSession();
    moveHost('session-2', ['session-1']);
    const formId = await openPastDraft(session);
    moveHost('session-1', ['session-2']);

    presenter.submit(formId, body('choice 1'));

    expect(await session.collect(null, live())).toMatchObject({
      outcome: 'submitted',
      note: 'choice 1',
      formId,
    });
    expect((await savedFile(formId)).session_id).toBe('session-2');
  });

  it('carried_OldIdOpenAgainInAnotherRow_EachRowCollectsItsOwnForms', async () => {
    const { service, session: carried, moveHost } = startMovableSession();
    const madeBefore = await openPastDraft(carried);
    presenter.submit(madeBefore, body('choice 1'));
    moveHost('session-2', ['session-1']);
    const reopened = service.startSession({ id: 'app-2', info: SESSION });

    expect((await reopened.collect(null, live())).outcome).toBe('no_form');
    expect(await carried.collect(null, live())).toMatchObject({
      outcome: 'submitted',
      note: 'choice 1',
      formId: madeBefore,
    });

    const madeAfter = await sendAtOnce(reopened, PLACEMENT_ARGS);
    presenter.submit(madeAfter, body('choice 2'));

    expect((await carried.collect(madeAfter, live())).outcome).toBe('no_form');
    expect(await reopened.collect(madeAfter, live())).toMatchObject({
      outcome: 'submitted',
      note: 'choice 2',
      formId: madeAfter,
    });
  });

  it('create_SavesTheRowId', async () => {
    const info = { ...SESSION, rowId: 'hello-row' };
    const session = newService().startSession({ id: 'app-1', info });

    const formId = await sendAtOnce(session, NAMING_ARGS);

    expect(await savedFile(formId)).toMatchObject({
      session_id: 'session-1',
      row_id: 'app-1',
    });
  });
});

describe('auto-answer', () => {
  let autoAnswerOn: boolean;

  const autoAnswer: AgentFormAutoAnswer<TestForm, TestBody, TestPayload> = {
    isOn: (sessionId) => autoAnswerOn && sessionId === 'app-1',
    body: (form) => body(`recommended for ${form.heading}`),
    payload: (form, answered) => ({
      outcome: 'auto_answered',
      heading: form.heading,
      note: answered.note,
    }),
  };

  // A session whose host id `moveHost` changes in place, as `/clear` does.
  function startAutoSession() {
    const info: AgentFormOwnerInfo = { ...SESSION };
    const session = createAgentFormService({
      type: TEST_FORM_TYPE,
      presenter,
      store,
      wake,
      defaultDeadlineSeconds: () => DEFAULT_DEADLINE_SECONDS,
      timers: globalTimers,
      autoAnswer,
    }).startSession({ id: 'app-1', info });
    const moveHost = () => {
      info.sessionId = 'session-2';
    };
    return { session, moveHost };
  }

  function autoAnswered(args: unknown): TestPayload {
    const form = parse(args);
    return autoAnswer.payload(form, autoAnswer.body(form), ANY_FORM);
  }

  // Every saved form file, in id order, once every queued write has landed.
  async function savedFiles(): Promise<Record<string, unknown>[]> {
    await store.flushed();
    const names = (await files.list(formsDir))
      .map((entry) => entry.path)
      .filter((name) => name.endsWith('.json'))
      .toSorted();
    return Promise.all(
      names.map((name) => savedFile(name.slice(0, -'.json'.length))),
    );
  }

  beforeEach(() => {
    autoAnswerOn = true;
  });

  it('returns the auto-answered payload without showing a form, and saves one file answered and returned', async () => {
    const { session } = startAutoSession();

    const payload = await session.open(NAMING_ARGS, 'toolu_1', live());

    expect(payload).toEqual(autoAnswered(NAMING_ARGS));
    expect(presenter.shown).toEqual([]);
    expect(await savedFiles()).toEqual([
      expect.objectContaining({
        fingerprint: fingerprintOf(NAMING_ARGS),
        body: body('recommended for Naming decisions'),
        outcome: 'submitted',
        returned: true,
        auto_answered: true,
        tool_use_id: 'toolu_1',
      }),
    ]);
  });

  it('rejects a malformed form with the args error and saves nothing', async () => {
    const { session } = startAutoSession();

    await expect(
      session.open({ heading: 'H' }, null, live()),
    ).rejects.toMatchObject({ name: TEST_FORM_ERROR_NAME });
    expect(await savedFiles()).toEqual([]);
  });

  it('replays the auto-answered payload to collect, and to a re-send of the same form without a second file', async () => {
    const { session } = startAutoSession();
    await session.open(NAMING_ARGS, null, live());

    const collected = await session.collect(null, live());
    const resent = await session.open(NAMING_ARGS, null, live());

    expect(collected).toEqual(autoAnswered(NAMING_ARGS));
    expect(resent).toEqual(autoAnswered(NAMING_ARGS));
    expect(await savedFiles()).toHaveLength(1);
  });

  it('opens the form for a re-send once auto-answer is off', async () => {
    const { session } = startAutoSession();
    await session.open(NAMING_ARGS, null, live());
    autoAnswerOn = false;

    void session.open(NAMING_ARGS, null, live());
    await vi.advanceTimersByTimeAsync(0);

    expect(presenter.shown).toHaveLength(1);
    expect(presenter.latest().form).toEqual(parse(NAMING_ARGS));
  });

  it('answers at once while another form is open, and leaves that form open', async () => {
    const { session } = startAutoSession();
    autoAnswerOn = false;
    void session.open(NAMING_ARGS, null, live());
    autoAnswerOn = true;

    const payload = await session.open(PLACEMENT_ARGS, null, live());

    expect(payload).toEqual(autoAnswered(PLACEMENT_ARGS));
    expect(presenter.shown).toHaveLength(1);
    expect(presenter.closed).toEqual([]);
  });

  it('collects the open form while one is open, and the auto-answered payload once none is', async () => {
    const { session } = startAutoSession();
    await session.open(PLACEMENT_ARGS, null, live());
    const beforeAnyForm = await session.collect(null, live());
    autoAnswerOn = false;
    const asking = session.open(NAMING_ARGS, null, live());
    autoAnswerOn = true;
    await session.open(PLACEMENT_ARGS, null, live());

    canWake = true;
    const whileOpen = await session.collect(null, live());
    presenter.submit(presenter.latest().formId, body('mine'));
    await asking;
    const afterSubmit = await session.collect(null, live());

    expect(beforeAnyForm).toEqual(autoAnswered(PLACEMENT_ARGS));
    expect(whileOpen).toMatchObject({
      outcome: 'open',
      heading: 'Naming decisions',
    });
    expect(afterSubmit).toEqual(
      TEST_FORM_TYPE.payload(
        parse(NAMING_ARGS),
        'submitted',
        body('mine'),
        false,
        'user',
        ANY_FORM,
      ),
    );
  });

  // The user submits NAMING in the window after its call returned a draft.
  async function submitAfterDraftReply(session: AgentFormSession<TestPayload>) {
    autoAnswerOn = false;
    const asking = session.open(NAMING_ARGS, null, live());
    await expireDeadline();
    await asking;
    presenter.submit(presenter.latest().formId, body('mine'));
    autoAnswerOn = true;
  }

  it.each([
    {
      case: 'the same form finished in the window',
      leaveAnswers: submitAfterDraftReply,
      args: NAMING_ARGS,
      expected: TEST_FORM_TYPE.payload(
        parse(NAMING_ARGS),
        'submitted',
        body('mine'),
        false,
        'user',
        ANY_FORM,
      ),
    },
    {
      case: 'another form finished in the window',
      leaveAnswers: submitAfterDraftReply,
      args: PLACEMENT_ARGS,
      expected: TEST_FORM_TYPE.handedBackPayload(
        parse(NAMING_ARGS),
        'submitted',
        body('mine'),
        false,
        'user',
        ANY_FORM,
      ),
    },
    {
      case: 'the same form submitted and returned before auto-answer turned on',
      leaveAnswers: async (session: AgentFormSession<TestPayload>) => {
        autoAnswerOn = false;
        const asking = session.open(NAMING_ARGS, null, live());
        await vi.advanceTimersByTimeAsync(0);
        presenter.submit(presenter.latest().formId, body('mine'));
        await asking;
        autoAnswerOn = true;
      },
      args: NAMING_ARGS,
      expected: TEST_FORM_TYPE.payload(
        parse(NAMING_ARGS),
        'submitted',
        body('mine'),
        false,
        'user',
        ANY_FORM,
      ),
    },
    {
      case: 'the same form finished before a restart',
      leaveAnswers: async () => {
        saveEarlier(NAMING_ARGS, 'submitted', HALF_BODY);
      },
      args: NAMING_ARGS,
      expected: TEST_FORM_TYPE.payload(
        parse(NAMING_ARGS),
        'submitted',
        HALF_BODY,
        false,
        'user',
        ANY_FORM,
      ),
    },
    {
      case: 'another form finished before a restart',
      leaveAnswers: async () => {
        saveEarlier(NAMING_ARGS, 'cancelled', HALF_BODY);
      },
      args: PLACEMENT_ARGS,
      expected: TEST_FORM_TYPE.handedBackPayload(
        parse(NAMING_ARGS),
        'cancelled',
        HALF_BODY,
        false,
        'user',
        ANY_FORM,
      ),
    },
  ])(
    'returns answers no reply has carried before auto-answering: $case',
    async ({ leaveAnswers, args, expected }) => {
      const { session } = startAutoSession();
      await leaveAnswers(session);

      const payload = await session.open(args, null, live());

      expect(payload).toEqual(expected);
      expect(await savedFiles()).not.toContainEqual(
        expect.objectContaining({ auto_answered: true }),
      );
    },
  );

  it('auto-answers a re-send of the form the user cancelled before auto-answer turned on', async () => {
    const { session } = startAutoSession();
    autoAnswerOn = false;
    const asking = session.open(NAMING_ARGS, null, live());
    await vi.advanceTimersByTimeAsync(0);
    presenter.cancel(presenter.latest().formId, body('stop here'));
    await asking;
    autoAnswerOn = true;

    const payload = await session.open(NAMING_ARGS, null, live());

    expect(payload).toEqual(autoAnswered(NAMING_ARGS));
  });

  it("waits on the same form still unfinished in the window, and returns the user's answers", async () => {
    const { session } = startAutoSession();
    autoAnswerOn = false;
    void session.open(NAMING_ARGS, null, live());
    autoAnswerOn = true;

    const resent = session.open(NAMING_ARGS, null, live());
    const state = watch(resent);
    await vi.advanceTimersByTimeAsync(0);
    const settledBeforeSubmit = state.settled;
    const closedBeforeSubmit = [...presenter.closed];
    presenter.submit(presenter.latest().formId, body('mine'));

    expect(settledBeforeSubmit).toBe(false);
    expect(await resent).toEqual(
      TEST_FORM_TYPE.payload(
        parse(NAMING_ARGS),
        'submitted',
        body('mine'),
        false,
        'user',
        ANY_FORM,
      ),
    );
    expect(presenter.shown).toHaveLength(1);
    expect(closedBeforeSubmit).toEqual([]);
    expect(await savedFiles()).not.toContainEqual(
      expect.objectContaining({ auto_answered: true }),
    );
  });

  it('writes a second file for the same form after the host moves', async () => {
    const { session, moveHost } = startAutoSession();
    await session.open(NAMING_ARGS, null, live());
    moveHost();

    const payload = await session.open(NAMING_ARGS, null, live());

    expect(payload).toEqual(autoAnswered(NAMING_ARGS));
    expect(await savedFiles()).toEqual([
      expect.objectContaining({ auto_answered: true, session_id: 'session-1' }),
      expect.objectContaining({ auto_answered: true, session_id: 'session-2' }),
    ]);
  });

  it.each([
    {
      case: 'session ended',
      call: (session: AgentFormSession<TestPayload>) => {
        session.end();
        return session.open(NAMING_ARGS, null, live());
      },
      error: 'The session ended before this open_form ran.',
    },
    {
      case: 'signal already aborted',
      call: (session: AgentFormSession<TestPayload>) => {
        const aborted = new AbortController();
        aborted.abort();
        return session.open(NAMING_ARGS, null, aborted.signal);
      },
      error: 'open_form was cancelled before it ran.',
    },
  ])(
    'rejects a call from an ended session or with an aborted signal, and saves nothing: $case',
    async ({ call, error }) => {
      const { session } = startAutoSession();

      await expect(call(session)).rejects.toThrow(error);
      expect(await savedFiles()).toEqual([]);
    },
  );
});

describe('a collect after an app quit', () => {
  it('reopens the form an earlier run left open, pre-filled, and returns its answers', async () => {
    const earlier = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);

    const pending = startSession().collect(null, live());
    const shown = presenter.latest();
    presenter.submit(shown.formId, body('choice 1'));
    const payload = await pending;

    expect(shown.formId).toBe(earlier.id);
    expect(shown.draft).toEqual(HALF_BODY);
    expect(payload.outcome).toBe('submitted');
    expect(payload.note).toBe('choice 1');
    expect((await savedFile(earlier.id)).returned).toBe(true);
  });

  it('in a session the wake can wake shows the form and returns it open at once', async () => {
    saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
    canWake = true;

    const payload = await startSession().collect(null, live());

    expect(payload.outcome).toBe('open');
    expect(payload.note).toBe('half done');
    expect(presenter.shown).toHaveLength(1);
  });

  it('reopens every form an earlier run left open, and waits on the oldest', async () => {
    const { naming, placement } = saveTwoLeftOpen();

    const pending = startSession().collect(null, live());
    const collected = watch(pending);
    await vi.advanceTimersByTimeAsync(0);

    expect(shownIds()).toEqual([naming.id, placement.id]);
    expect(collected.settled).toBe(false);
    presenter.submit(naming.id, body('choice 1'));
    expect(await pending).toMatchObject({
      outcome: 'submitted',
      heading: 'Naming decisions',
      note: 'choice 1',
    });
    expect((await savedFile(placement.id)).outcome).toBe('open');
  });

  it('reopens an older open form a newer answered form left behind', async () => {
    const older = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
    nowMs = 2_000_000;
    store.markReturned(saveEarlier(PLACEMENT_ARGS, 'submitted', HALF_BODY));
    canWake = true;

    const payload = await startSession().collect(null, live());

    expect(payload).toMatchObject({
      outcome: 'open',
      heading: 'Naming decisions',
    });
    expect(shownIds()).toEqual([older.id]);
  });

  it('reopens only the newer of two open files with one fingerprint', async () => {
    const older = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
    nowMs = 2_000_000;
    const newer = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
    canWake = true;

    await startSession().collect(null, live());

    expect(shownIds()).toEqual([newer.id]);
    expect((await savedFile(older.id)).outcome).toBe('open');
  });

  it('a file that no longer parses throws, and the forms before it stay open', async () => {
    const first = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
    nowMs = 2_000_000;
    const unreadable = store.create(
      OWNER,
      'unparseable',
      { heading: 'Old review', items: [] },
      HALF_BODY,
      null,
    );
    nowMs = 3_000_000;
    const last = saveEarlier(PLACEMENT_ARGS, 'open', HALF_BODY);
    const session = startSession();

    await expect(session.collect(null, live())).rejects.toThrow(
      `${unreadable.id}.json) was left open with no answer`,
    );
    expect(shownIds()).toEqual([first.id]);
    const waiting = session.collect(null, live());
    const collected = watch(waiting);
    await vi.advanceTimersByTimeAsync(0);
    expect(collected.settled).toBe(false);
    expect(shownIds()).toEqual([first.id]);
    presenter.submit(first.id, body('choice 1'));
    expect(await waiting).toMatchObject({
      outcome: 'submitted',
      note: 'choice 1',
    });

    const nextConnection = startSession();
    await expect(nextConnection.collect(null, live())).rejects.toThrow(
      `${unreadable.id}.json)`,
    );
    void nextConnection.collect(null, live());
    expect(shownIds()).toEqual([first.id, last.id]);
  });

  it.each([
    {
      case: "the form is another session's",
      save: () => {
        saveEarlier(NAMING_ARGS, 'open', HALF_BODY, {
          rowId: 'app-2',
          sessionId: 'session-2',
          projectDir: '/work/wigley',
        });
      },
    },
  ])('reopens nothing when $case', async ({ save }) => {
    save();

    const payload = await startSession().collect(null, live());

    expect(payload.outcome).toBe('no_form');
    expect(presenter.shown).toEqual([]);
  });
  it('reopens nothing another live session of the same owner holds open', async () => {
    saveEarlier(NAMING_ARGS, 'open', HALF_BODY, { ...OWNER, rowId: null });
    const service = newService();
    const holder = service.startSession({ id: 'app-1', info: SESSION });
    const other = service.startSession({ id: 'app-2', info: SESSION });
    canWake = true;
    expect((await holder.collect(null, live())).outcome).toBe('open');

    const payload = await other.collect(null, live());

    expect(payload.outcome).toBe('no_form');
    expect(presenter.shown).toHaveLength(1);
  });

  it('reports a form left open that no longer parses as left open', async () => {
    const record = store.create(
      OWNER,
      'unparseable',
      { heading: 'Old review', items: [] },
      HALF_BODY,
      null,
    );

    await expect(startSession().collect(null, live())).rejects.toThrow(
      `${record.id}.json) was left open with no answer`,
    );
    expect(presenter.shown).toEqual([]);
  });
});

describe('the detach at an app quit', () => {
  function startDetachable() {
    const service = newService();
    const session = service.startSession({ id: 'app-1', info: SESSION });
    return { service, session };
  }

  it('leaves a waiting call unanswered and its form open, in the window and on disk, once the session ends', async () => {
    const { service, session } = startDetachable();
    const pending = watch(session.open(NAMING_ARGS, null, live()));
    const { formId } = presenter.latest();

    service.detach();
    session.end();
    await expireDeadline();

    expect(pending.settled).toBe(false);
    expect(presenter.closed).toEqual([]);
    expect((await savedFile(formId)).outcome).toBe('open');
  });

  it('leaves unanswered a call the host cancels after it, closing nothing', async () => {
    const { service, session } = startDetachable();
    const host = new AbortController();
    const pending = watch(session.open(NAMING_ARGS, null, host.signal));

    service.detach();
    host.abort();
    await vi.advanceTimersByTimeAsync(0);

    expect(pending.settled).toBe(false);
    expect(presenter.closed).toEqual([]);
  });

  it('runs no call made after it', async () => {
    const { service, session } = startDetachable();

    service.detach();
    const opened = watch(session.open(NAMING_ARGS, null, live()));
    const collected = watch(session.collect(null, live()));
    await vi.advanceTimersByTimeAsync(0);

    expect(opened.settled).toBe(false);
    expect(collected.settled).toBe(false);
    expect(presenter.shown).toEqual([]);
  });
});

describe('ownedForms', () => {
  it.each<{
    case: string;
    routing: AgentFormRouting<TestForm, TestBody>;
    arrange(sessions: {
      own: AgentFormSession<TestPayload>;
      other: AgentFormSession<TestPayload>;
    }): Promise<void>;
    expected: (formId: string) => { formId: string; isHeld: boolean }[] | null;
  }>([
    {
      case: 'an open form',
      routing: SHOWN_HERE,
      arrange: async ({ own }) => {
        await sendAtOnce(own, NAMING_ARGS);
      },
      expected: (formId) => [{ formId, isHeld: false }],
    },
    {
      case: 'a form held for review',
      routing: routingTo({ hold: true, holdAnswers: false }),
      arrange: async ({ own }) => {
        void own.open(NAMING_ARGS, null, live());
      },
      expected: (formId) => [{ formId, isHeld: true }],
    },
    {
      case: "a user's submit held for review",
      routing: routingTo({ hold: false, holdAnswers: true }),
      arrange: async ({ own }) => {
        presenter.submit(await sendAtOnce(own, NAMING_ARGS), body('user pick'));
      },
      expected: (formId) => [{ formId, isHeld: true }],
    },
    {
      case: 'a finished form',
      routing: SHOWN_HERE,
      arrange: async ({ own }) => {
        presenter.submit(await sendAtOnce(own, NAMING_ARGS), body('done'));
      },
      expected: (formId) => [{ formId, isHeld: false }],
    },
    {
      case: 'no form another row made under the host id both hold',
      routing: SHOWN_HERE,
      arrange: async ({ other }) => {
        await sendAtOnce(other, NAMING_ARGS);
      },
      expected: () => [],
    },
    {
      case: 'null for a row not live',
      routing: SHOWN_HERE,
      arrange: async ({ own }) => {
        await sendAtOnce(own, NAMING_ARGS);
        own.end();
      },
      expected: () => null,
    },
  ])(
    'ownedForms_Row_ListsStates: $case',
    async ({ routing, arrange, expected }) => {
      const service = newService(globalTimers, { routing });
      const own = service.startSession({ id: 'app-1', info: SESSION });
      const other = service.startSession({ id: 'app-2', info: SESSION });

      await arrange({ own, other });
      await vi.advanceTimersByTimeAsync(0);

      const [{ id }] = store.all();
      expect(service.ownedForms('app-1')).toEqual(expected(id));
    },
  );
});

describe('hasOpenForm', () => {
  // Breaks if a closed, finished or ended form still counts, a held form or
  // held submit stops counting, or another owner's form counts for 'app-1'.
  it.each<{
    case: string;
    routing: AgentFormRouting<TestForm, TestBody>;
    arrange(sessions: {
      own: AgentFormSession<TestPayload>;
      other: AgentFormSession<TestPayload>;
    }): Promise<void>;
    isOpen: boolean;
  }>([
    {
      case: 'no form',
      routing: SHOWN_HERE,
      arrange: async () => {},
      isOpen: false,
    },
    {
      case: 'a form opened at once',
      routing: SHOWN_HERE,
      arrange: async ({ own }) => {
        await sendAtOnce(own, NAMING_ARGS);
      },
      isOpen: true,
    },
    {
      case: 'the form submitted',
      routing: SHOWN_HERE,
      arrange: async ({ own }) => {
        presenter.submit(await sendAtOnce(own, NAMING_ARGS), body('done'));
      },
      isOpen: false,
    },
    {
      case: 'the form cancelled',
      routing: SHOWN_HERE,
      arrange: async ({ own }) => {
        presenter.cancel(await sendAtOnce(own, NAMING_ARGS), HALF_BODY);
      },
      isOpen: false,
    },
    {
      case: "another owner's form open",
      routing: SHOWN_HERE,
      arrange: async ({ other }) => {
        await sendAtOnce(other, NAMING_ARGS);
      },
      isOpen: false,
    },
    {
      case: 'a form held for review',
      routing: routingTo({ hold: true, holdAnswers: false }),
      arrange: async ({ own }) => {
        void own.open(NAMING_ARGS, null, live());
      },
      isOpen: true,
    },
    {
      case: "a user's submit held for review",
      routing: routingTo({ hold: false, holdAnswers: true }),
      arrange: async ({ own }) => {
        void own.open(NAMING_ARGS, null, live());
        await vi.advanceTimersByTimeAsync(0);
        presenter.submit(presenter.latest().formId, body('user pick'));
      },
      isOpen: true,
    },
    {
      case: 'the session ended',
      routing: SHOWN_HERE,
      arrange: async ({ own }) => {
        await sendAtOnce(own, NAMING_ARGS);
        own.end();
      },
      isOpen: false,
    },
  ])(
    'hasOpenForm_FollowsTheOwnersOpenForms: $case',
    async ({ routing, arrange, isOpen }) => {
      const service = newService(globalTimers, { routing });
      const own = service.startSession({ id: 'app-1', info: SESSION });
      const other = service.startSession({
        id: 'app-2',
        info: { ...SESSION, sessionId: 'session-2' },
      });

      await arrange({ own, other });
      await vi.advanceTimersByTimeAsync(0);

      expect(service.hasOpenForm('app-1')).toBe(isOpen);
    },
  );
});

function gateOf(
  ready: Promise<void>,
  settled: Promise<void> = Promise.resolve(),
) {
  return { ready, settled: () => settled };
}

describe('afterLoad', () => {
  function startLoadingSession(loaded: Promise<void>) {
    return afterLoad(gateOf(loaded), newService()).startSession({
      id: 'app-1',
      info: SESSION,
    });
  }

  // Breaks if the gate is missing, so a call at start misses the saved forms.
  it('opens no form until the load settles', async () => {
    const loaded = Promise.withResolvers<void>();
    const session = startLoadingSession(loaded.promise);

    void session.open(NAMING_ARGS, null, live());
    await Promise.resolve();
    expect(presenter.shown).toEqual([]);

    loaded.resolve();
    await vi.advanceTimersByTimeAsync(0);

    expect(presenter.shown).toHaveLength(1);
  });

  // Breaks if `end` waits behind the load, so the form shows in an ended
  // session.
  it('ends a session at once while the load is pending', async () => {
    const loaded = Promise.withResolvers<void>();
    const session = startLoadingSession(loaded.promise);

    const pending = session.open(NAMING_ARGS, null, live());
    session.end();
    loaded.resolve();

    await expect(pending).rejects.toThrow(
      'The session ended before this open_form ran.',
    );
    expect(presenter.shown).toEqual([]);
  });
});

describe('the reopen after an app restart', () => {
  // A session of a new run whose saved forms are read when `loaded` settles.
  function restart(
    more: Parameters<typeof newService>[1] = {},
    loaded: Promise<void> = Promise.resolve(),
    info: Partial<AgentFormOwnerInfo> = {},
    settled?: Promise<void>,
  ) {
    const gated = afterLoad(
      gateOf(loaded, settled),
      newService(globalTimers, {
        log: () => {},
        clock: { now: () => nowMs },
        ...more,
      }),
    );
    const session = gated.startSession({
      id: 'app-1',
      info: { ...SESSION, ...info },
    });
    return { gated, session };
  }

  beforeEach(() => {
    canWake = true;
  });

  // Breaks if only a call reopens a saved open form, or reopens them out of
  // order or blank.
  it('reopens every form left open, oldest first with its draft, before any call', async () => {
    const { naming, placement } = saveTwoLeftOpen();

    restart();
    await vi.advanceTimersByTimeAsync(0);

    expect(
      presenter.shown.map(({ formId, draft }) => ({ formId, draft })),
    ).toEqual([
      { formId: naming.id, draft: HALF_BODY },
      { formId: placement.id, draft: HALF_BODY },
    ]);
  });

  // Breaks if a form reopens in a session nothing can wake or that is gone,
  // for another session, or after it was sent again.
  it.each<{
    case: string;
    arrange?: () => void;
    act?: (restarted: ReturnType<typeof restart>) => void;
    loadFails?: boolean;
  }>([
    {
      case: 'the session cannot be woken',
      arrange: () => {
        canWake = false;
      },
    },
    {
      case: 'the session ended before the load',
      act: ({ session }) => session.end(),
    },
    {
      case: 'the service detached before the load',
      act: ({ gated }) => void gated.detach(),
    },
    { case: 'the load fails', loadFails: true },
    {
      case: 'a newer copy was submitted',
      arrange: () => {
        nowMs += 1_000_000;
        saveEarlier(NAMING_ARGS, 'submitted', HALF_BODY);
      },
    },
    {
      case: 'a newer copy was cancelled',
      arrange: () => {
        nowMs += 1_000_000;
        saveEarlier(NAMING_ARGS, 'cancelled', HALF_BODY);
      },
    },
  ])('reopens nothing when $case', async ({ arrange, act, loadFails }) => {
    saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
    arrange?.();
    const loaded = Promise.withResolvers<void>();
    const restarted = restart({}, loaded.promise);

    act?.(restarted);
    if (loadFails === true) {
      loaded.reject(new Error('unread'));
    } else {
      loaded.resolve();
    }
    await vi.advanceTimersByTimeAsync(0);

    expect(presenter.shown).toEqual([]);
  });

  it("reopens nothing of another session's", async () => {
    saveEarlier(NAMING_ARGS, 'open', HALF_BODY, {
      rowId: 'app-2',
      sessionId: 'session-2',
      projectDir: '/work/wigley',
    });

    restart();
    await vi.advanceTimersByTimeAsync(0);

    expect(presenter.shown).toEqual([]);
  });

  it('reopens nothing in a session with no host id, whose folder holds a file with none', async () => {
    saveEarlier(NAMING_ARGS, 'open', HALF_BODY, {
      rowId: null,
      sessionId: null,
      projectDir: SESSION.projectDir,
    });

    restart({}, Promise.resolve(), { sessionId: null });
    await vi.advanceTimersByTimeAsync(0);

    expect(presenter.shown).toEqual([]);
  });

  it('reopens only the newer of two open copies', async () => {
    saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
    nowMs += 1_000_000;
    const newer = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);

    restart();
    await vi.advanceTimersByTimeAsync(0);

    expect(shownIds()).toEqual([newer.id]);
  });

  // Breaks if one unreadable file stops the others, goes unlogged, or is
  // never reported to the agent.
  it('logs a file that no longer parses, reopens the others, and a collect naming it reports it', async () => {
    const first = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
    nowMs = 2_000_000;
    const unreadable = store.create(
      OWNER,
      'unparseable',
      { heading: 'Old review', items: [] },
      HALF_BODY,
      null,
    );
    nowMs = 3_000_000;
    const last = saveEarlier(PLACEMENT_ARGS, 'open', HALF_BODY);
    const logged: string[] = [];

    const { session } = restart({ log: (line) => logged.push(line) });
    await vi.advanceTimersByTimeAsync(0);

    expect(shownIds()).toEqual([first.id, last.id]);
    expect(logged).toEqual([expect.stringContaining(unreadable.id)]);
    await expect(session.collect(unreadable.id, live())).rejects.toThrow(
      `${unreadable.id}.json)`,
    );
  });

  // Breaks if the logged failure counts as reported to the agent.
  it('a later collect with no form named reports a file that alone failed to reopen', async () => {
    const record = store.create(
      OWNER,
      'unparseable',
      { heading: 'Old review', items: [] },
      HALF_BODY,
      null,
    );
    const { session } = restart();
    await vi.advanceTimersByTimeAsync(0);

    await expect(session.collect(null, live())).rejects.toThrow(
      `${record.id}.json) was left open with no answer`,
    );
  });

  it.each<{ case: string; failing: number; showFails?: boolean }>([
    { case: 'two files that no longer parse', failing: 2 },
    { case: 'a form that fails to show', failing: 0, showFails: true },
  ])(
    'collects with no form named report $case once each, ahead of the form reopened beside them',
    async ({ failing, showFails }) => {
      const good = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
      const reported: string[] = [];
      for (let i = 0; i < failing; i++) {
        nowMs += 1_000_000;
        const record = store.create(
          OWNER,
          `unparseable-${i}`,
          { heading: 'Old review', items: [] },
          HALF_BODY,
          null,
        );
        reported.push(`${record.id}.json)`);
      }
      if (showFails === true) {
        nowMs += 1_000_000;
        saveEarlier(PLACEMENT_ARGS, 'open', HALF_BODY);
        reported.push('no window');
      }
      const show = presenter.show.bind(presenter);
      presenter.show = (form, listener) => {
        if (form.form.heading === PLACEMENT_ARGS.heading) {
          throw new Error('no window');
        }
        show(form, listener);
      };
      const { session } = restart();
      await vi.advanceTimersByTimeAsync(0);

      for (const message of reported) {
        await expect(session.collect(null, live())).rejects.toThrow(message);
      }
      const payload = await session.collect(null, live());

      expect(payload).toMatchObject({
        outcome: 'open',
        heading: NAMING_ARGS.heading,
      });
      expect(shownIds()).toEqual([good.id]);
    },
  );

  // Breaks if a later call opens the reopened form a second time.
  it.each<{
    case: string;
    call: (session: AgentFormSession<TestPayload>) => Promise<TestPayload>;
  }>([
    { case: 'a collect', call: (session) => session.collect(null, live()) },
    {
      case: 'a re-send',
      call: (session) => session.open(NAMING_ARGS, null, live()),
    },
  ])('$case after it attaches to the reopened form', async ({ call }) => {
    const earlier = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
    const { session } = restart();

    const payload = await call(session);

    expect(payload.outcome).toBe('open');
    expect(shownIds()).toEqual([earlier.id]);
  });

  it.each<{
    case: string;
    call: (session: AgentFormSession<TestPayload>) => Promise<TestPayload>;
    shown: number;
  }>([
    {
      case: 'a collect',
      call: (session) => session.collect(null, live()),
      shown: 1,
    },
    {
      case: 'a re-send',
      call: (session) => session.open(NAMING_ARGS, null, live()),
      shown: 1,
    },
    {
      case: 'a new form',
      call: (session) => session.open(PLACEMENT_ARGS, null, live()),
      shown: 2,
    },
  ])(
    '$case does not wait for the row to settle, and no form shows twice once it does',
    async ({ call, shown }) => {
      saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
      const settled = Promise.withResolvers<void>();
      const { session } = restart({}, Promise.resolve(), {}, settled.promise);
      await vi.advanceTimersByTimeAsync(0);
      expect(presenter.shown).toEqual([]);

      const payload = await call(session);
      expect(presenter.shown).toHaveLength(1);
      settled.resolve();
      await vi.advanceTimersByTimeAsync(0);

      expect(payload.outcome).toBe('open');
      expect(new Set(shownIds()).size).toBe(shown);
      expect(presenter.shown).toHaveLength(shown);
    },
  );

  // Breaks if answers under review show to the user again, or are lost.
  it('holds answers under review again, not showing the form', async () => {
    const record = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
    await store.holdAnswers(record, body('reviewed'));
    const held: unknown[] = [];

    restart({
      routing: {
        ...routingTo({ hold: false, holdAnswers: true }),
        answersHeld: (answers) => held.push(answers),
      },
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(held).toMatchObject([
      { formId: record.id, body: body('reviewed'), answeredAt: nowMs / 1000 },
    ]);
    expect(presenter.shown).toEqual([]);
    expect((await savedFile(record.id)).outcome).toBe('open');
    expect(wakes).toEqual([]);
  });

  it('shows a form again under a holding route when an earlier run showed it unreviewed', async () => {
    const shownBefore = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
    const { gated } = restart({ routing: SHOWN_HERE });
    await vi.advanceTimersByTimeAsync(0);
    void gated.detach();
    presenter = new ScriptedFormPresenter();
    saveEarlier(PLACEMENT_ARGS, 'open', HALF_BODY);

    restart({ routing: routingTo({ hold: true, holdAnswers: true }) });
    await vi.advanceTimersByTimeAsync(0);

    expect(shownIds()).toEqual([shownBefore.id]);
  });

  const SUBMITTED_BEFORE = body('sent before');

  function saveSubmitted(answered = SUBMITTED_BEFORE): void {
    store.markReturned(saveEarlier(NAMING_ARGS, 'submitted', answered));
    nowMs += 1000;
  }

  it.each<{ case: string; reopen: (formId: string) => Promise<void> }>([
    {
      case: 'reopened with no call',
      reopen: async () => {
        restart();
        await vi.advanceTimersByTimeAsync(0);
      },
    },
    {
      case: 'collected by its id',
      reopen: async (formId) => {
        canWake = false;
        void restart().session.collect(formId, live());
        await vi.advanceTimersByTimeAsync(0);
      },
    },
    {
      case: 'held again, then shown',
      reopen: async () => {
        let hold = true;
        const changed = new Set<() => void>();
        restart({
          routing: {
            ...SHOWN_HERE,
            routeOf: () => ({
              presentIn: 'app-1',
              label: 'Form from gamma 2',
              hold,
              holdAnswers: false,
            }),
            onChanged: (listener) => {
              changed.add(listener);
              return { dispose: () => changed.delete(listener) };
            },
          },
        });
        await vi.advanceTimersByTimeAsync(0);
        expect(presenter.shown).toEqual([]);
        hold = false;
        for (const listener of changed) {
          listener();
        }
      },
    },
  ])(
    'shows a form with the answers submitted before it, apart from its draft: $case',
    async ({ reopen }) => {
      saveSubmitted(body('sent long before'));
      saveSubmitted();
      const left = saveEarlier(NAMING_ARGS, 'open', body('typed since'));

      await reopen(left.id);

      expect(presenter.latest()).toMatchObject({
        formId: left.id,
        draft: body('typed since'),
        lastSubmitted: body('finished: sent before'),
      });
    },
  );

  it('shows a form with no submitted answers when its form was only submitted after it opened', async () => {
    const left = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
    nowMs += 1000;
    store.finish(
      store.create(
        { rowId: 'app-2', sessionId: 'session-2', projectDir: '/work/other' },
        fingerprintOf(NAMING_ARGS),
        NAMING_ARGS,
        HALF_BODY,
        null,
      ),
      'submitted',
      HALF_BODY,
    );

    restart();
    await vi.advanceTimersByTimeAsync(0);

    expect(presenter.latest().formId).toBe(left.id);
    expect(presenter.latest().lastSubmitted).toBeUndefined();
  });

  it('submits held answers with one wake when no route holds them now', async () => {
    const record = saveEarlier(NAMING_ARGS, 'open', HALF_BODY);
    await store.holdAnswers(record, body('reviewed'));

    restart({ routing: SHOWN_HERE });
    await vi.advanceTimersByTimeAsync(0);

    expect(await savedFile(record.id)).toMatchObject({
      outcome: 'submitted',
      body: body('reviewed'),
      answers_held_at: null,
    });
    expect(presenter.shown).toEqual([]);
    expect(wakes).toHaveLength(1);
  });
});

describe("the type's fields hooks", () => {
  type SubmitHooks = Required<
    Pick<
      AgentFormType<TestForm, TestBody, TestPayload>,
      'submitMessage' | 'submitMessageSent'
    >
  >;
  type ApprovalHooks = Required<
    Pick<AgentFormType<TestForm, TestBody, TestPayload>, 'submitApprovals'>
  >;
  type Hooks = ReturnType<typeof recordingFieldsHooks>['hooks'] &
    SubmitHooks &
    ApprovalHooks;

  const OTHER_OWNER: AgentFormOwnerRef = {
    rowId: 'app-2',
    sessionId: 'session-2',
    projectDir: '/work/wigley',
  };

  let logLines: string[];

  // A session of a service whose type carries `hooks`, auto-answering every
  // form when `autoAnswering`, and waking through `options.wake` or `wake`.
  function hookedSession(
    hooks: Partial<Hooks>,
    options: {
      info?: Partial<AgentFormOwnerInfo>;
      autoAnswering?: boolean;
      wake?: AgentFormWake;
    } = {},
  ): AgentFormSession<TestPayload> {
    const autoAnswer: AgentFormAutoAnswer<TestForm, TestBody, TestPayload> = {
      isOn: () => options.autoAnswering === true,
      body: () => body('recommended'),
      payload: (form, answered) => ({
        outcome: 'auto_answered',
        heading: form.heading,
        note: answered.note,
      }),
    };
    return createAgentFormService({
      type: { ...TEST_FORM_TYPE, ...hooks },
      presenter,
      store,
      wake: options.wake ?? wake,
      defaultDeadlineSeconds: () => DEFAULT_DEADLINE_SECONDS,
      timers: globalTimers,
      autoAnswer,
      clock: { now: () => nowMs },
      log: (line) => logLines.push(line),
    }).startSession({ id: 'app-1', info: { ...SESSION, ...options.info } });
  }

  // A form of `owner` an earlier app run left on disk with `fields`; a
  // finished one already returned, so a new form opens rather than taking it.
  function saveEarlierWithFields(
    args: unknown,
    outcome: SavedOutcome,
    fields: Record<string, unknown>,
    owner: AgentFormOwnerRef = OWNER,
  ): SavedAgentForm {
    const record = store.create(
      owner,
      fingerprintOf(args),
      args,
      body('earlier'),
      null,
      fields,
    );
    if (outcome !== 'open') {
      store.finish(record, outcome, body('earlier'));
      store.markReturned(record);
    }
    return record;
  }

  // Puts a form submitted after its deadline draft in the session, so its next
  // new form is handed it back.
  async function submitAfterDraft(session: AgentFormSession<TestPayload>) {
    const first = session.open(NAMING_ARGS, null, live());
    const shown = presenter.latest();
    await expireDeadline();
    await first;
    presenter.submit(shown.formId, body('late'));
  }

  beforeEach(() => {
    logLines = [];
  });

  it.each<{
    case: string;
    autoAnswering?: boolean;
    setup: (session: AgentFormSession<TestPayload>) => Promise<void>;
    act: (session: AgentFormSession<TestPayload>) => Promise<TestPayload>;
    expected: number;
    shownMarks?: unknown;
  }>([
    {
      case: 'a new form',
      setup: async () => {},
      act: (session) => session.open(NAMING_ARGS, null, live()),
      expected: 1,
      shownMarks: ['drawn'],
    },
    {
      case: 'a re-attach',
      setup: async (session) => {
        const first = session.open(NAMING_ARGS, null, live());
        await expireDeadline();
        await first;
      },
      act: (session) => session.open(NAMING_ARGS, null, live()),
      expected: 0,
    },
    {
      case: 'a replay',
      setup: async (session) => {
        const first = session.open(NAMING_ARGS, null, live());
        presenter.submit(presenter.latest().formId, body('done'));
        await first;
      },
      act: (session) => session.open(NAMING_ARGS, null, live()),
      expected: 0,
    },
    {
      case: 'a hand-back',
      setup: submitAfterDraft,
      act: (session) => session.open(PLACEMENT_ARGS, null, live()),
      expected: 0,
    },
    {
      case: 'an auto-answer',
      autoAnswering: true,
      setup: async () => {},
      act: (session) => session.open(NAMING_ARGS, null, live()),
      expected: 0,
    },
    {
      case: 'a reopen after a restart',
      setup: async () => {
        saveEarlierWithFields(NAMING_ARGS, 'open', { marks: ['saved'] });
      },
      act: (session) => session.collect(null, live()),
      expected: 0,
      shownMarks: ['saved'],
    },
  ])(
    'draws fields only when a new form opens: $case',
    async ({ autoAnswering, setup, act, expected, shownMarks }) => {
      const { hooks, calls } = recordingFieldsHooks();
      const session = hookedSession(hooks, { autoAnswering });
      await setup(session);
      const before = calls.openFields.length;

      void act(session);
      await vi.advanceTimersByTimeAsync(0);

      expect(calls.openFields.length - before).toBe(expected);
      if (shownMarks !== undefined) {
        expect(presenter.latest().form.marks).toEqual(shownMarks);
      }
    },
  );

  it("passes the newest same-owner record's fields as resent, and another owner's as null", async () => {
    saveEarlierWithFields(NAMING_ARGS, 'cancelled', { marks: ['older'] });
    nowMs = 2_000_000;
    saveEarlierWithFields(NAMING_ARGS, 'cancelled', { marks: ['mine'] });
    nowMs = 3_000_000;
    saveEarlierWithFields(
      NAMING_ARGS,
      'cancelled',
      { marks: ['theirs'] },
      OTHER_OWNER,
    );
    const { hooks, calls } = recordingFieldsHooks();

    void hookedSession(hooks).open(NAMING_ARGS, null, live());
    void hookedSession(hooks, { info: { sessionId: 'session-3' } }).open(
      NAMING_ARGS,
      null,
      live(),
    );
    await vi.advanceTimersByTimeAsync(0);

    const [mine, stranger] = calls.openFields;
    expect(mine.resent).toEqual({ marks: ['mine'] });
    expect(stranger.resent).toBeNull();
    expect(mine.saved).toContainEqual(
      expect.objectContaining({ session_id: 'session-1', marks: ['mine'] }),
    );
    expect(
      mine.saved.filter((file) => mine.owns(file)).map((file) => file.marks),
    ).toEqual([['older'], ['mine']]);
  });

  it('runs fieldsAfterSave before each draft save and the finish, and saves what it returns', async () => {
    const { hooks, calls } = recordingFieldsHooks();
    const pending = hookedSession(hooks).open(NAMING_ARGS, null, live());
    const { formId } = presenter.latest();

    nowMs = 5_000_000;
    await presenter.draft(formId, body('half'));
    const drafted = await savedFile(formId);
    nowMs = 6_000_000;
    presenter.submit(formId, body('done'));
    await pending;
    const finished = await savedFile(formId);

    expect(calls.fieldsAfterSave).toEqual([
      { body: body('half'), fields: { marks: ['drawn'] }, nowSeconds: 5000 },
      {
        body: body('done'),
        fields: { marks: ['drawn'], saved_note: 'half' },
        nowSeconds: 6000,
      },
    ]);
    expect(drafted).toMatchObject({ body: body('half'), saved_note: 'half' });
    expect(finished).toMatchObject({
      outcome: 'submitted',
      saved_note: 'done',
    });
  });

  it.each<{
    hook: keyof Hooks;
    shownMarks: unknown;
    savedMarks: unknown;
    savedNote: unknown;
  }>([
    {
      hook: 'openFields',
      shownMarks: undefined,
      savedMarks: undefined,
      savedNote: 'done',
    },
    {
      hook: 'shownForm',
      shownMarks: undefined,
      savedMarks: ['drawn'],
      savedNote: 'done',
    },
    {
      hook: 'fieldsAfterSave',
      shownMarks: ['drawn'],
      savedMarks: ['drawn'],
      savedNote: undefined,
    },
    {
      hook: 'submitMessage',
      shownMarks: ['drawn'],
      savedMarks: ['drawn'],
      savedNote: 'done',
    },
  ])(
    'a throwing $hook leaves the form working',
    async ({ hook, shownMarks, savedMarks, savedNote }) => {
      const { hooks } = recordingFieldsHooks();
      const throwing = () => {
        throw new Error('hook broke');
      };
      const pending = hookedSession({ ...hooks, [hook]: throwing }).open(
        NAMING_ARGS,
        null,
        live(),
      );
      const shown = presenter.latest();

      presenter.submit(shown.formId, body('done'));
      const payload = await pending;
      const saved = await savedFile(shown.formId);

      expect(payload).toMatchObject({ outcome: 'submitted', note: 'done' });
      expect(shown.form.marks).toEqual(shownMarks);
      expect({ marks: saved.marks, saved_note: saved.saved_note }).toEqual({
        marks: savedMarks,
        saved_note: savedNote,
      });
      expect(logLines).toEqual([expect.stringContaining(hook)]);
    },
  );

  it('passes the app id as the context session id and the host id as its owner', () => {
    const { hooks, calls } = recordingFieldsHooks();

    void hookedSession(hooks).open(NAMING_ARGS, null, live());

    expect(calls.openFields).toHaveLength(1);
    expect(calls.openFields[0].sessionId).toBe('app-1');
    expect(calls.openFields[0].owner.sessionId).toBe('session-1');
  });

  it('a re-send keeps the picks the shown form reads in the prefilled draft', async () => {
    const { hooks } = recordingFieldsHooks();
    const session = hookedSession(hooks);
    const first = session.open(NAMING_ARGS, null, live());
    const { formId } = presenter.latest();
    presenter.cancel(formId, { note: 'half', picks: [2] });
    await first;

    void session.open(NAMING_ARGS, null, live());

    expect(presenter.latest().formId).not.toBe(formId);
    expect(latestDraft()).toEqual({ note: 'finished: half', picks: [2] });
  });

  // Submit-message hooks that record each context `submitMessage` got and
  // each `queued` `submitMessageSent` got: the message is 'Settle up', and
  // the fields `{ sent_queued: queued }`.
  function recordingSubmitHooks() {
    const contexts: AgentFormSubmitContext[] = [];
    const sent: boolean[] = [];
    const hooks: SubmitHooks = {
      submitMessage: (_form, _body, context) => {
        contexts.push(context);
        return 'Settle up';
      },
      submitMessageSent: (_form, _body, queued) => {
        sent.push(queued);
        return { sent_queued: queued };
      },
    };
    return { hooks, contexts, sent };
  }

  it.each<{
    case: string;
    waits: boolean;
    isQueued: boolean;
    isHeard?: boolean;
    expected: {
      messages: number;
      sent: boolean[];
      field: unknown;
      posted: unknown;
    };
  }>([
    {
      case: 'queued while its call waits',
      waits: true,
      isQueued: true,
      expected: { messages: 1, sent: [true], field: true, posted: true },
    },
    {
      case: 'not queued while its call waits',
      waits: true,
      isQueued: false,
      expected: { messages: 1, sent: [false], field: false, posted: false },
    },
    {
      case: 'submitted after its only call returned a draft, its wake heard',
      waits: false,
      isQueued: false,
      isHeard: true,
      expected: { messages: 1, sent: [true], field: true, posted: true },
    },
    {
      case: 'submitted after its only call returned a draft, its wake unheard',
      waits: false,
      isQueued: true,
      isHeard: false,
      expected: { messages: 1, sent: [false], field: false, posted: false },
    },
  ])(
    'makes the submit message and merges its sent fields: $case',
    async ({ waits, isQueued, isHeard, expected }) => {
      const recorded = recordingSubmitHooks();
      const session = hookedSession(recorded.hooks, {
        wake: {
          canWake: () => canWake,
          formFinishedUnheard: () => Promise.resolve(isHeard === true),
          sendBeforeAnswers: () => Promise.resolve(isQueued),
        },
      });
      const pending = session.open(NAMING_ARGS, null, live());
      const { formId } = presenter.latest();
      if (!waits) {
        await expireDeadline();
        await pending;
      }

      presenter.submit(formId, body('done'));
      await vi.advanceTimersByTimeAsync(0);
      const saved = await savedFile(formId);

      expect({
        messages: recorded.contexts.length,
        sent: recorded.sent,
        field: saved.sent_queued,
        posted: saved.message_posted,
      }).toEqual(expected);
    },
  );

  it('gives the submit message every other saved form, the app id and the host id', async () => {
    const earlier = saveEarlierWithFields(PLACEMENT_ARGS, 'submitted', {});
    const recorded = recordingSubmitHooks();
    const pending = hookedSession(recorded.hooks).open(
      NAMING_ARGS,
      null,
      live(),
    );

    presenter.submit(presenter.latest().formId, body('done'));
    await pending;

    expect(recorded.contexts).toHaveLength(1);
    const [context] = recorded.contexts;
    expect(context.sessionId).toBe('app-1');
    expect(context.owner.sessionId).toBe('session-1');
    expect(context.saved.map((saved) => saved.id)).toEqual([earlier.id]);
  });

  interface RecordedSend {
    via: 'turn' | 'wake';
    text: string;
    approvals: readonly AgentFormPostedApproval[] | undefined;
  }

  function recordingSends() {
    const sends: RecordedSend[] = [];
    const recordingWake: AgentFormWake = {
      canWake: () => canWake,
      formFinishedUnheard: (_sessionId, text, approvals) => {
        sends.push({ via: 'wake', text, approvals });
        return Promise.resolve(true);
      },
      sendBeforeAnswers: (_sessionId, text, approvals) => {
        sends.push({ via: 'turn', text, approvals });
        return Promise.resolve(true);
      },
    };
    return { wake: recordingWake, sends };
  }

  it.each<{ case: string; waits: boolean; via: RecordedSend['via'] }>([
    { case: 'a call waits', waits: true, via: 'turn' },
    { case: 'no call waits', waits: false, via: 'wake' },
  ])(
    'submitApprovals_UserSubmit_ReachTheSend: $case',
    async ({ waits, via }) => {
      const recorded = recordingSends();
      canWake = !waits;
      const session = hookedSession(
        {
          submitMessage: () => 'Settle up',
          submitApprovals: (form, answered) => [
            { action: form.heading, text: 'first line' },
            { action: answered.note, text: 'second line' },
          ],
        },
        { wake: recorded.wake },
      );
      void session.open(NAMING_ARGS, null, live());
      await vi.advanceTimersByTimeAsync(0);
      const { formId } = presenter.latest();

      presenter.submit(formId, body('ship it'));
      await vi.advanceTimersByTimeAsync(0);

      expect(recorded.sends).toEqual([
        {
          via,
          text: expect.stringContaining('Settle up'),
          approvals: [
            {
              roundId: formId,
              action: 'Naming decisions',
              text: 'first line',
            },
            { roundId: formId, action: 'ship it', text: 'second line' },
          ],
        },
      ]);
    },
  );

  it.each<{
    case: string;
    message: string | null;
    isHeld: boolean;
    finish: (service: ReturnType<typeof newService>, formId: string) => void;
  }>([
    {
      case: 'a cancel',
      message: 'Settle up',
      isHeld: false,
      finish: (_service, formId) => presenter.cancel(formId, body('stop')),
    },
    {
      case: "a reviewer's finish",
      message: 'Settle up',
      isHeld: true,
      finish: (service, formId) => {
        service.finishHeld(formId, body('done'), {
          reviewedBy: 'host-manager',
          items: [],
          answers: [],
          note: null,
        });
      },
    },
    {
      case: 'a null submitMessage',
      message: null,
      isHeld: false,
      finish: (_service, formId) => presenter.submit(formId, body('done')),
    },
  ])(
    'submitApprovals_NoMessage_NotAsked: $case',
    async ({ message, isHeld, finish }) => {
      const recorded = recordingSends();
      let asked = 0;
      canWake = true;
      const service = newService(globalTimers, {
        type: {
          ...TEST_FORM_TYPE,
          submitMessage: () => message,
          submitApprovals: () => {
            asked += 1;
            return [{ action: 'push main', text: 'a line' }];
          },
        },
        routing: routingTo({ hold: isHeld, holdAnswers: false }),
        wake: recorded.wake,
        log: () => {},
      });
      await service
        .startSession({ id: 'app-1', info: SESSION })
        .open(NAMING_ARGS, null, live());

      finish(service, newestSaved(fingerprintOf(NAMING_ARGS)).id);
      await vi.advanceTimersByTimeAsync(0);

      expect(asked).toBe(0);
      expect(recorded.sends).toEqual([
        { via: 'wake', text: expect.any(String), approvals: undefined },
      ]);
    },
  );

  it('submitApprovals_Throws_LogsAndSendsTheMessage', async () => {
    const recorded = recordingSends();
    const pending = hookedSession(
      {
        submitMessage: () => 'Settle up',
        submitApprovals: () => {
          throw new Error('hook broke');
        },
      },
      { wake: recorded.wake },
    ).open(NAMING_ARGS, null, live());

    presenter.submit(presenter.latest().formId, body('done'));

    expect(await pending).toMatchObject({ outcome: 'submitted', note: 'done' });
    expect(recorded.sends).toEqual([
      { via: 'turn', text: 'Settle up', approvals: [] },
    ]);
    expect(logLines).toEqual([expect.stringContaining('submitApprovals')]);
  });

  it.each<{
    case: string;
    hooks: Partial<
      Hooks &
        Pick<AgentFormType<TestForm, TestBody, TestPayload>, 'settledForm'>
    >;
    hasLog: boolean;
    hasClock: boolean;
    error: RegExp;
  }>([
    {
      case: 'settledForm and no log',
      hooks: { settledForm: (form) => form },
      hasLog: false,
      hasClock: true,
      error: /needs a log/,
    },
    {
      case: 'fields hooks and no log',
      hooks: { shownForm: recordingFieldsHooks().hooks.shownForm },
      hasLog: false,
      hasClock: true,
      error: /needs a log/,
    },
    {
      case: 'a submit message and no log',
      hooks: { submitMessage: () => null },
      hasLog: false,
      hasClock: true,
      error: /needs a log/,
    },
    {
      case: 'submitApprovals and no log',
      hooks: { submitApprovals: () => [] },
      hasLog: false,
      hasClock: true,
      error: /needs a log/,
    },
    {
      case: 'submitMessageSent and no clock',
      hooks: { submitMessageSent: () => null },
      hasLog: true,
      hasClock: false,
      error: /needs a clock/,
    },
  ])('refuses a type with $case', ({ hooks, hasLog, hasClock, error }) => {
    expect(() =>
      createAgentFormService({
        type: { ...TEST_FORM_TYPE, ...hooks },
        presenter,
        store,
        wake,
        defaultDeadlineSeconds: () => DEFAULT_DEADLINE_SECONDS,
        timers: globalTimers,
        ...(hasLog ? { log: () => {} } : {}),
        ...(hasClock ? { clock: { now: () => nowMs } } : {}),
      }),
    ).toThrow(error);
  });
});
