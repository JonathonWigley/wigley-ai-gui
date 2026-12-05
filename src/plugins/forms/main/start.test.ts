import { describe, expect, it, vi } from 'vitest';
import type { MessageNotice } from '../../../contracts/agent';
import type {
  AgentFormListener,
  AgentFormPresenter,
  PresentedAgentForm,
} from '../../../contracts/agent-forms';
import type { Disposable, Registrations } from '../../../contracts/disposable';
import { readIfPresent } from '../../../contracts/files';
import type { MainPart } from '../../../contracts/plugin';
import type { PresenterRoute } from '../../../contracts/presenter-route';
import { fakeDriveHost } from '../../../shared/fake-drive-host';
import { createMemoryFiles } from '../../../shared/memory-files';
import { posixPaths } from '../../../shared/paths/posix-paths';
import {
  noCounts,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import { createRegistrations } from '../../../shared/registrations';
import {
  chatRow,
  fakeChat,
  fakeEndedEvent,
  fakeSessions,
  previewSessions,
  SUBMITTED,
  toolSessionsFake,
} from '../../agent-form-fakes.test-support';
import { chatSessionSlot } from '../../chat/contract';
import {
  errorResult,
  type SessionsMainExports,
  sessionsMainKey,
  textResult,
  type ToolDefinition,
  type ToolResult,
  type ToolSession,
} from '../../sessions/contract';
import { sessionsMainPart } from '../../sessions/main/start';
import {
  type ConfirmRequest,
  type FormBody,
  formsConfirmsSlot,
  formsHeldSlot,
  type FormsMainExports,
  LOOK_VERDICTS_FILE,
  type Question,
  type Round,
  SAVED_ROUNDS_FOLDER,
} from '../contract';
import { findingOrigins } from '../finding-origins';
import type { formsManifest } from '../manifest';
import { pollKind } from './kinds/poll-kind.test-support';
import {
  addDriveActions,
  formsMainPart,
  registerLayoutsAfter,
  withShownWaits,
} from './start';

describe('forms drive actions', () => {
  it('openRound connects a session with the fixture defaults', async () => {
    const drive = fakeDriveHost();
    const sessions = fakeSessions();
    addDriveActions(drive.host, sessions, fakeEndedEvent().on);

    expect(await drive.run('openRound')).toEqual({
      sessionId: 'drive-forms-1',
      rowId: 'row-drive-forms-1',
    });
    expect(sessions.connectedInfo).toEqual([
      {
        sessionId: 'drive-forms-1',
        projectDir: 'drive',
        harness: 'claude',
        rowId: null,
      },
    ]);
  });

  it('openRound keeps an explicit null projectDir', async () => {
    const drive = fakeDriveHost();
    const sessions = fakeSessions();
    addDriveActions(drive.host, sessions, fakeEndedEvent().on);

    await drive.run('openRound', { projectDir: null });

    expect(sessions.connectedInfo[0]?.projectDir).toBeNull();
  });

  it('openRound reuses a live session and connects a fresh one once it ended', async () => {
    const drive = fakeDriveHost();
    const sessions = fakeSessions();
    const ended = fakeEndedEvent();
    addDriveActions(drive.host, sessions, ended.on);
    await drive.run('openRound', { sessionId: 's' });
    await drive.run('openRound', { sessionId: 's' });
    expect(sessions.connectedInfo).toHaveLength(1);

    ended.emit('row-s');
    await drive.run('openRound', { sessionId: 's' });

    expect(sessions.connectedInfo).toHaveLength(2);
  });

  it('openRound rejects a field of the wrong type', async () => {
    const drive = fakeDriveHost();
    addDriveActions(drive.host, fakeSessions(), fakeEndedEvent().on);

    await expect(drive.run('openRound', { sessionId: 1 })).rejects.toThrow(
      'sessionId',
    );
    await expect(drive.run('openRound', 'x')).rejects.toThrow('args');
  });

  it('answers is pending until the round resolves, then its result', async () => {
    const drive = fakeDriveHost();
    const sessions = fakeSessions();
    addDriveActions(drive.host, sessions, fakeEndedEvent().on);
    await drive.run('openRound', { sessionId: 's' });

    expect(await drive.run('answers', { sessionId: 's' })).toEqual({
      pending: true,
    });
    sessions.answers[0]?.(SUBMITTED);
    await Promise.resolve();

    expect(await drive.run('answers', { sessionId: 's' })).toEqual(SUBMITTED);
    await expect(drive.run('answers', {})).rejects.toThrow('sessionId');
  });
});

// A write the test lands or fails, a register that records each registration
// and its dispose (or throws when `failure` is set), and the log.
function registrationSetup(failure: Error | null = null) {
  let land: () => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  const written = new Promise<void>((resolve, reject) => {
    land = resolve;
    fail = reject;
  });
  const events: string[] = [];
  const logLines: string[] = [];
  const layouts = registerLayoutsAfter(
    written,
    () => {
      if (failure !== null) {
        throw failure;
      }
      events.push('registered');
      return { dispose: () => events.push('disposed') };
    },
    (message) => logLines.push(message),
  );
  return { land, fail, layouts, events, logLines };
}

// Lets the settled promises' handlers run.
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// Forms over `toolSessionsFake` and `chat`, with the main exports a dependent
// gets.
function startWithToolSessions(chat = fakeChat()) {
  const sessions = toolSessionsFake();
  const harness = startMainPart(formsMainPart, {
    dependencies: [chat, sessions.dependency],
    services: {
      homeDir: '/home/user',
      alerts: { setOpenCount() {} },
      git: { originRepoName: () => Promise.resolve(null) } as never,
    },
  });
  const consumer = createRegistrations();
  const forms = harness.started().exports?.(consumer) as FormsMainExports;
  return { harness, sessions, forms, consumer };
}

// What the review tools answer while the app is closed.
const REVIEW_OFFLINE_ANSWER = {
  result: textResult(
    'The app is closed, so no form is held for review. The asking session sends its form again once the app opens.',
  ),
  replay: false,
};

const CONFIRM_REQUEST: ConfirmRequest = {
  title: 'Trash notes.md',
  detail: 'Moves docs/notes.md to the trash.',
  subject: { toolName: 'app command docs.trash', input: 'notes.md' },
};

// The confirm round's one question answered Allow.
const ALLOW_BODY: FormBody = {
  note: '',
  answers: [
    {
      index: 1,
      choice: 1,
      not_applicable: false,
      notes: '',
      dont_ask: false,
      dont_ask_reason: '',
    },
  ],
  finding_answers: [],
  notice_comments: [],
};

// The confirm round's one question answered Deny.
const DENY_BODY: FormBody = {
  ...ALLOW_BODY,
  answers: ALLOW_BODY.answers.map((answer) => ({ ...answer, choice: 2 })),
};

// An agent round of one question, opened ahead of a confirm.
const FIRST_ROUND_ARGS = {
  heading: 'Pick a name',
  overview: 'The file needs a name.',
  questions: [
    {
      title: 'Name',
      summary: 'Which name the file takes.',
      context: 'Two names fit.',
      choices: ['notes.md', 'log.md'],
      recommend: 1,
      rationale: 'It says what the file holds.',
    },
  ],
};

// What a confirmsSlot row's `end` ends the confirm's round with.
interface ConfirmEnd {
  harness: ReturnType<typeof startWithToolSessions>['harness'];
  formId: string;
  abort: AbortController;
  toolSession: ToolSession;
}

function shownRounds(
  sent: readonly { message: string; data: unknown }[],
): PresentedAgentForm<Round, FormBody>[] {
  return sent
    .filter((each) => each.message === 'formShown')
    .map((each) => each.data as PresentedAgentForm<Round, FormBody>);
}

function live(): AbortSignal {
  return new AbortController().signal;
}

describe('forms main part', () => {
  it('stops with nothing live and starts again', async () => {
    const harness = startMainPart(formsMainPart, {
      parts: [sessionsMainPart],
      dependencies: [fakeChat()],
    });
    await flush();
    expect(harness.counts().registrations).toBeGreaterThan(0);

    await harness.stop();
    expect(harness.counts()).toEqual(noCounts);

    // The real sessions part throws on a tool name still contributed.
    await harness.restart();
    await harness.stop();
  });

  it('a start that throws after registering the built-in origins takes them back out', () => {
    const { dependency } = previewSessions();
    const refusing = {
      ...dependency,
      exports: (consumer: Registrations) => ({
        ...(dependency.exports(consumer) as SessionsMainExports),
        contributeTools: () => {
          throw new Error('tools refused');
        },
      }),
    };

    expect(() =>
      startMainPart(formsMainPart, { dependencies: [fakeChat(), refusing] }),
    ).toThrow('tools refused');
    expect(findingOrigins.list()).toEqual([]);
  });

  it("stop ends the open preview's session", async () => {
    const sessions = previewSessions();
    const harness = startMainPart(formsMainPart, {
      dependencies: [fakeChat(), sessions.dependency],
    });
    harness.invoke('openPreview');

    await harness.stop();

    expect(sessions.end).toHaveBeenCalledTimes(1);
  });

  // Breaks if a review tool joins the form tools' contribution, loses its
  // main-agent-only mark or its offline answer, or collect_last_round gains
  // one.
  it('contributes the form tools, and the review tools main-agent-only, each with their offline answers', async () => {
    const sessions = previewSessions();
    const harness = startMainPart(formsMainPart, {
      dependencies: [fakeChat(), sessions.dependency],
    });

    expect(
      sessions.contributions.map(({ tools, options }) => ({
        names: tools.map((tool) => tool.name),
        options,
      })),
    ).toEqual([
      {
        names: ['ask_round', 'collect_last_round'],
        options: {
          offline: {
            ask_round: {
              result: textResult(
                "The app is closed, so no form was shown. Take each item's recommended pick and list every pick as a Decided notice in your reply.",
              ),
              replay: false,
            },
          },
          turnRoles: {
            ask_round: 'waitsOnUser',
            collect_last_round: 'waitsOnUser',
          },
        },
      },
      {
        names: [
          'pass_round',
          'answer_round',
          'release_round',
          'return_round',
          'send_back_round',
        ],
        options: {
          mainAgentOnly: true,
          offline: {
            pass_round: REVIEW_OFFLINE_ANSWER,
            answer_round: REVIEW_OFFLINE_ANSWER,
            release_round: REVIEW_OFFLINE_ANSWER,
            return_round: REVIEW_OFFLINE_ANSWER,
            send_back_round: REVIEW_OFFLINE_ANSWER,
          },
          turnRoles: {
            pass_round: 'waitsOnUser',
            return_round: 'waitsOnUser',
            answer_round: 'reports',
            release_round: 'reports',
            send_back_round: 'reports',
          },
        },
      },
    ]);
    await harness.stop();
  });

  it('stop closes each open round, releases its row and settles its call with the error', async () => {
    const homeDir = '/home/user';
    const released: string[] = [];
    const spied: MainPart<typeof formsManifest> = {
      manifest: formsMainPart.manifest,
      start: (api) =>
        formsMainPart.start({
          ...api,
          dependency: ((key: typeof sessionsMainKey) => {
            const provided = api.dependency(key);
            return key === sessionsMainKey
              ? {
                  ...provided,
                  release(sessionId: string) {
                    released.push(sessionId);
                    provided.release(sessionId);
                  },
                }
              : provided;
          }) as typeof api.dependency,
        }),
    };
    const harness = startMainPart(spied, {
      parts: [sessionsMainPart],
      dependencies: [fakeChat()],
      drive: true,
      services: {
        homeDir,
        alerts: { setOpenCount() {} },
        git: { originRepoName: () => Promise.resolve(null) } as never,
      },
    });
    const answers = harness.drive?.actions.get('answers');
    await harness.drive?.run('openRound', { sessionId: 'a' });
    await harness.drive?.run('openRound', { sessionId: 'b' });
    await flush();
    const shown = harness.sent
      .filter((sent) => sent.message === 'formShown')
      .map((sent) => sent.data as { formId: string; sessionId: string });
    expect(shown).toHaveLength(2);

    await harness.stop();

    expect(
      harness.sent.filter((sent) => sent.message === 'formClosed'),
    ).toEqual(
      expect.arrayContaining(
        shown.map(({ formId }) => ({
          message: 'formClosed',
          data: { formId, byFinish: false },
        })),
      ),
    );
    expect([...released].sort()).toEqual(
      shown.map(({ sessionId }) => sessionId).sort(),
    );
    expect([...(harness.drive?.actions.keys() ?? [])]).toEqual([]);
    await expect(answers?.run({ sessionId: 'a' })).rejects.toThrow(/ask_round/);
    await expect(answers?.run({ sessionId: 'b' })).rejects.toThrow(/ask_round/);
  });

  // Breaks if the quit does not wait for the queued write.
  it('a quit leaves each open round open on disk and in the window, for the relay to send again', async () => {
    const homeDir = '/home/user';
    const harness = startMainPart(formsMainPart, {
      parts: [sessionsMainPart],
      dependencies: [fakeChat()],
      drive: true,
      services: {
        homeDir,
        alerts: { setOpenCount() {} },
        git: { originRepoName: () => Promise.resolve(null) } as never,
      },
    });
    const roundsDir = posixPaths.join(homeDir, SAVED_ROUNDS_FOLDER);
    const held = Promise.withResolvers<void>();
    const write = harness.files.write;
    vi.spyOn(harness.files, 'write').mockImplementation(async (path, text) => {
      if (path.startsWith(roundsDir)) {
        await held.promise;
      }
      await write(path, text);
    });
    await harness.drive?.run('openRound', { sessionId: 'a' });
    await flush();

    let isStopped = false;
    const stopped = harness.stop('quit').then(() => {
      isStopped = true;
    });
    await flush();
    expect(isStopped).toBe(false);
    held.resolve();
    await stopped;

    const outcomes = await Promise.all(
      (await harness.files.list(roundsDir)).map(
        async (entry) =>
          JSON.parse(
            await harness.files.read(posixPaths.join(roundsDir, entry.path)),
          ).outcome,
      ),
    );
    expect(outcomes).toEqual(['open']);
    expect(
      harness.sent.filter((sent) => sent.message === 'formClosed'),
    ).toEqual([]);
  });

  it('mayStop names the open round until it resolves', async () => {
    const homeDir = '/home/user';
    const harness = startMainPart(formsMainPart, {
      parts: [sessionsMainPart],
      dependencies: [fakeChat()],
      drive: true,
      services: {
        homeDir,
        alerts: { setOpenCount() {} },
        git: { originRepoName: () => Promise.resolve(null) } as never,
      },
    });
    await harness.drive?.run('openRound', { sessionId: 'a' });
    await flush();
    const [shown] = harness.sent
      .filter((sent) => sent.message === 'formShown')
      .map((sent) => sent.data as { formId: string; label: string });

    expect(harness.started().mayStop?.()).toBe(
      `Finish or cancel ${shown.label}'s form first`,
    );
    harness.invoke('finish', shown.formId, { kind: 'cancelled', body: {} });
    expect(harness.started().mayStop?.()).toBeNull();

    await harness.stop();
  });

  it("headlessChat_AutoAnswersItsSessionsRounds_ButNotThePreview's", async () => {
    const homeDir = '/home/user';
    const asked: string[] = [];
    const harness = startMainPart(formsMainPart, {
      parts: [sessionsMainPart],
      dependencies: [
        fakeChat((sessionId) => {
          asked.push(sessionId);
          return true;
        }),
      ],
      drive: true,
      services: {
        homeDir,
        alerts: { setOpenCount() {} },
        git: { originRepoName: () => Promise.resolve(null) } as never,
      },
    });
    const shownCount = () =>
      harness.sent.filter((sent) => sent.message === 'formShown').length;

    const opened = (await harness.drive?.run('openRound', {
      sessionId: 'a',
    })) as { rowId: string };
    await flush();
    const answers = (await harness.drive?.run('answers', {
      sessionId: 'a',
    })) as { content: { text: string }[] };

    expect(asked).toEqual([opened.rowId]);
    expect(JSON.parse(answers.content[0]?.text ?? '{}')).toMatchObject({
      outcome: 'auto_answered',
    });
    expect(shownCount()).toBe(0);

    harness.invoke('openPreview');
    await flush();

    expect(shownCount()).toBe(1);
    expect(asked).toEqual([opened.rowId]);
    await harness.stop();
  });

  // Breaks if the confirm service loses the auto-answer.
  it('confirm_HeadlessSession_DeniesWithNoRound', async () => {
    const { harness, sessions, forms } = startWithToolSessions(
      fakeChat(() => true),
    );
    sessions.connect('app-a');

    await expect(
      forms.confirm('app-a', CONFIRM_REQUEST, live(), null),
    ).resolves.toBe(false);
    expect(shownRounds(harness.sent)).toEqual([]);
    await harness.stop();
  });

  // Breaks if the rule does not reach the agents' service, leaks into
  // confirm, a disposal removes another registration, or a rule outlives its
  // consumer.
  it.each([
    {
      case: 'a true rule',
      register: [true],
      dispose: [],
      ask: 'agent',
      opens: true,
    },
    {
      case: 'a false rule',
      register: [false],
      dispose: [],
      ask: 'agent',
      opens: false,
    },
    {
      case: 'a disposed true rule',
      register: [true],
      dispose: [0],
      ask: 'agent',
      opens: false,
    },
    {
      case: 'two rules, the true one disposed',
      register: [true, false],
      dispose: [0],
      ask: 'agent',
      opens: false,
    },
    {
      case: 'two rules, the false one disposed',
      register: [true, false],
      dispose: [1],
      ask: 'agent',
      opens: true,
    },
    {
      case: 'one function twice, one disposed',
      register: ['same', 'same'],
      dispose: [0],
      ask: 'agent',
      opens: true,
    },
    {
      case: 'the consumer stopped',
      register: [true],
      dispose: 'consumer',
      ask: 'agent',
      opens: false,
    },
    {
      case: 'confirm with a true rule',
      register: [true],
      dispose: [],
      ask: 'confirm',
      opens: false,
    },
  ] as const)(
    'sendsAtOnce_RuleNamesSession_OpenReturnsAtOnce: $case',
    async ({ register, dispose, ask, opens }) => {
      const { harness, sessions, forms, consumer } = startWithToolSessions();
      const toolSession = sessions.connect('app-a');
      const same = (sessionId: string) => sessionId === 'app-a';
      const handles = register.map((rule) =>
        forms.sendsAtOnce(
          rule === 'same' ? same : (sessionId) => rule && sessionId === 'app-a',
        ),
      );
      if (dispose === 'consumer') {
        consumer.dispose();
      } else {
        for (const index of dispose) {
          handles[index]?.dispose();
        }
      }

      let isSettled = false;
      const asked =
        ask === 'agent'
          ? callAskRound(toolSession).result
          : forms.confirm('app-a', CONFIRM_REQUEST, live(), null);
      const settle = () => {
        isSettled = true;
      };
      asked.then(settle, settle);
      await flush();

      expect(isSettled).toBe(opens);
      if (opens) {
        expect(payloadOf((await asked) as ToolResult).outcome).toBe('open');
      }
      await harness.stop();
    },
  );

  // Breaks if the agents' round stops counting, a confirm round counts, a
  // source's throw escapes or goes unlogged, or a source outlives its
  // registration or its consumer.
  it.each<{
    case: string;
    ask: 'round' | 'confirm' | 'none';
    source: 'true' | 'throws' | 'none';
    dispose: 'handle' | 'consumer' | 'none';
    isOpen: boolean;
    failures: number;
  }>([
    {
      case: "an open agents' round of the session",
      ask: 'round',
      source: 'none',
      dispose: 'none',
      isOpen: true,
      failures: 0,
    },
    {
      case: 'none',
      ask: 'none',
      source: 'none',
      dispose: 'none',
      isOpen: false,
      failures: 0,
    },
    {
      case: 'a source that throws',
      ask: 'none',
      source: 'throws',
      dispose: 'none',
      isOpen: false,
      failures: 1,
    },
    {
      case: 'a registered source true for the session',
      ask: 'none',
      source: 'true',
      dispose: 'none',
      isOpen: true,
      failures: 0,
    },
    {
      case: 'that source disposed',
      ask: 'none',
      source: 'true',
      dispose: 'handle',
      isOpen: false,
      failures: 0,
    },
    {
      case: 'the consumer stopped',
      ask: 'none',
      source: 'true',
      dispose: 'consumer',
      isOpen: false,
      failures: 0,
    },
    {
      case: 'an open confirm round only',
      ask: 'confirm',
      source: 'none',
      dispose: 'none',
      isOpen: false,
      failures: 0,
    },
  ])(
    'hasOpenForm_AgentsRoundOrARegisteredSource: $case',
    async ({ ask, source, dispose, isOpen, failures }) => {
      const { harness, sessions, forms, consumer } = startWithToolSessions();
      const toolSession = sessions.connect('app-a');
      const sources = {
        true: (sessionId: string) => sessionId === 'app-a',
        throws: (): boolean => {
          throw new Error('source broke');
        },
      };
      const handle =
        source === 'none' ? null : forms.addOpenFormSource(sources[source]);
      if (dispose === 'handle') {
        handle?.dispose();
      } else if (dispose === 'consumer') {
        consumer.dispose();
      }
      if (ask === 'round') {
        callAskRound(toolSession);
      } else if (ask === 'confirm') {
        forms
          .confirm('app-a', CONFIRM_REQUEST, live(), null)
          .catch(() => undefined);
      }
      await flush();

      expect({
        isOpen: forms.hasOpenForm('app-a'),
        failures: harness.logs.filter(({ message }) =>
          message.startsWith('open form source failed'),
        ).length,
      }).toEqual({ isOpen, failures });
      await harness.stop();
    },
  );

  // Breaks if the lookup skips the load wait, or matches on the id alone.
  it('approvedActions_FindsTheFormByHostAndId', async () => {
    const action = 'push main past PR protection';
    const harness = startMainPart(formsMainPart, {
      dependencies: [fakeChat(), toolSessionsFake().dependency],
      services: {
        homeDir: '/home/user',
        alerts: { setOpenCount() {} },
        git: { originRepoName: () => Promise.resolve(null) } as never,
      },
    });
    // The harness's files stamp the form on the harness clock, which the
    // restart's retention prune reads.
    await harness.files.write(
      posixPaths.join('/home/user', SAVED_ROUNDS_FOLDER, 'f1.json'),
      JSON.stringify({
        id: 'f1',
        fingerprint: 'fp',
        args: {
          ...FIRST_ROUND_ARGS,
          questions: [
            {
              ...FIRST_ROUND_ARGS.questions[0],
              approves: [{ choice: 1, action }],
            },
          ],
        },
        body: ALLOW_BODY,
        outcome: 'submitted',
        answered_by: 'user',
        auto_answered: false,
        session_id: 'h1',
      }),
    );
    await harness.restart();
    const forms = harness
      .started()
      .exports?.(createRegistrations()) as FormsMainExports;

    await expect(forms.approvedActions('h1', 'f1')).resolves.toEqual([action]);
    await expect(forms.approvedActions('h2', 'f1')).resolves.toBeNull();
    await expect(forms.approvedActions('h1', 'f9')).resolves.toBeNull();
    await harness.stop();
  });

  // Breaks if `wait` reaches the saved args, a payload loses its round_id,
  // collect by round_id returns another form, or the more-finished count is
  // off.
  it('askRound_WaitFalse_OpensAtOnceAndCollectsByRoundId', async () => {
    const { harness, sessions } = startWithToolSessions();
    const toolSession = sessions.connect('app-a');
    const second = {
      ...FIRST_ROUND_ARGS,
      heading: 'Pick a folder',
      questions: [
        { ...FIRST_ROUND_ARGS.questions[0], choices: ['docs', 'notes'] },
      ],
    };

    const opened = [
      payloadOf(
        await callTool(toolSession, 'ask_round', {
          ...FIRST_ROUND_ARGS,
          wait: false,
        }),
      ),
      payloadOf(
        await callTool(toolSession, 'ask_round', { ...second, wait: false }),
      ),
    ];
    const shown = shownRounds(harness.sent);
    for (const round of shown) {
      harness.invoke('finish', round.formId, {
        kind: 'submitted',
        body: DENY_BODY,
      });
    }
    await flush();
    const oldest = payloadOf(
      await callTool(toolSession, 'collect_last_round', {}),
    );
    const named = payloadOf(
      await callTool(toolSession, 'collect_last_round', {
        round_id: shown[1]?.formId,
      }),
    );
    const savedArgs = await Promise.all(
      shown.map(async (round) => {
        const path = posixPaths.join(
          '/home/user',
          SAVED_ROUNDS_FOLDER,
          `${round.formId}.json`,
        );
        const file = JSON.parse(await harness.files.read(path)) as {
          args: Record<string, unknown>;
        };
        return file.args;
      }),
    );

    expect(opened).toEqual(
      shown.map((round) =>
        expect.objectContaining({
          outcome: 'open',
          round_id: round.formId,
          answers: [],
        }),
      ),
    );
    expect(oldest).toMatchObject({
      outcome: 'submitted',
      round_id: shown[0]?.formId,
      next: '1 more finished form waits: call collect_last_round again.',
    });
    expect(named).toMatchObject({
      outcome: 'submitted',
      round_id: shown[1]?.formId,
      next: '',
    });
    for (const args of savedArgs) {
      expect(args).not.toHaveProperty('wait');
    }
    await harness.stop();
  });

  it("puts a kind registered through its exports in the ask_round schema, and takes it out with the consumer's registrations", async () => {
    const contributed: ToolDefinition[][] = [];
    const spied: MainPart<typeof formsManifest> = {
      manifest: formsMainPart.manifest,
      start: (api) =>
        formsMainPart.start({
          ...api,
          dependency: ((key: typeof sessionsMainKey) => {
            const provided = api.dependency(key);
            return key === sessionsMainKey
              ? {
                  ...provided,
                  contributeTools(
                    ...args: Parameters<typeof provided.contributeTools>
                  ) {
                    contributed.push(args[0]);
                    return provided.contributeTools(...args);
                  },
                }
              : provided;
          }) as typeof api.dependency,
        }),
    };
    const harness = startMainPart(spied, {
      parts: [sessionsMainPart],
      dependencies: [fakeChat()],
    });
    const handles: Disposable[] = [];
    const consumer: Registrations = {
      track: (handle) => {
        handles.push(handle);
        return handle;
      },
    };
    const askRoundFields = () => {
      const askRound = contributed
        .at(-1)
        ?.find((each) => each.name === 'ask_round');
      return Object.keys(
        askRound?.inputSchema.properties as Record<string, unknown>,
      );
    };
    const exports = harness.started().exports?.(consumer) as FormsMainExports;

    exports.registerKind(pollKind);
    expect(askRoundFields()).toContain('polls');

    for (const handle of handles) {
      handle.dispose();
    }
    expect(askRoundFields()).not.toContain('polls');
    await harness.stop();
  });

  it('stop before the fixture write lands registers no layout', async () => {
    let land: () => void = () => undefined;
    const written = new Promise<void>((resolve) => {
      land = resolve;
    });
    const register = vi.fn();
    const spied: MainPart<typeof formsManifest> = {
      manifest: formsMainPart.manifest,
      start: (api) =>
        formsMainPart.start({
          ...api,
          layouts: {
            ...api.layouts,
            register(options) {
              register();
              return api.layouts.register(options);
            },
          },
        }),
    };
    const harness = startMainPart(spied, {
      parts: [sessionsMainPart],
      dependencies: [fakeChat()],
      services: { files: { ...createMemoryFiles(), write: () => written } },
    });

    let isStopped = false;
    const stopping = harness.stop().then(() => {
      isStopped = true;
    });
    await flush();
    expect(isStopped).toBe(false);
    land();
    await stopping;

    expect(register).not.toHaveBeenCalled();
    expect(harness.counts().registrations).toBe(0);
    expect(harness.sent).toEqual([]);
  });

  it.each([
    {
      case: "the caller's own of two sessions",
      connects: ['app-a', 'app-b'],
      endsFirst: false,
      sessionId: 'app-b',
    },
    {
      case: "a newer tool session's, after the older one ended",
      connects: ['app-a', 'app-a'],
      endsFirst: true,
      sessionId: 'app-a',
    },
  ])(
    "confirm opens the round for the caller's live tool session: $case",
    async ({ connects, endsFirst, sessionId }) => {
      const { harness, sessions, forms } = startWithToolSessions();
      const [first] = connects.map((id) => sessions.connect(id));
      if (endsFirst) {
        first?.end();
      }

      const allowed = forms.confirm(sessionId, CONFIRM_REQUEST, live(), null);
      await flush();
      const shown = shownRounds(harness.sent);
      expect(shown.map((round) => round.sessionId)).toEqual([sessionId]);
      expect(shown[0]?.form.heading).toBe(CONFIRM_REQUEST.title);
      harness.invoke('finish', shown[0]?.formId, {
        kind: 'submitted',
        body: ALLOW_BODY,
      });

      await expect(allowed).resolves.toBe(true);
      await harness.stop();
    },
  );

  // Breaks if the confirm queues behind the open form, hands it back, or
  // becomes the round collect_last_round returns in its place.
  it('confirm_BesideAnOpenForm_TheFormKeepsItsAnswers', async () => {
    const sent: { sessionId: string; text: string; into: boolean }[] = [];
    const { harness, sessions, forms } = startWithToolSessions(
      fakeChat(undefined, { sent, profileOf: () => 'p' }),
    );
    const toolSession = sessions.connect('app-a');
    const asked = callTool(toolSession, 'ask_round', FIRST_ROUND_ARGS);
    await flush();
    harness.advance(formsMainPart.manifest.settings.deadlineSeconds * 1000);
    await asked;

    const allowed = forms.confirm('app-a', CONFIRM_REQUEST, live(), null);
    await flush();
    const shown = shownRounds(harness.sent);
    expect(shown.map((round) => round.leads)).toEqual([undefined, true]);
    harness.invoke('finish', shown[0]?.formId, {
      kind: 'submitted',
      body: DENY_BODY,
    });
    await flush();
    expect(
      sent.filter(
        ({ sessionId, text }) =>
          sessionId === 'app-a' && text.includes('collect_last_round'),
      ),
    ).toHaveLength(1);
    const collectedBefore = await callTool(
      toolSession,
      'collect_last_round',
      {},
    );
    harness.invoke('finish', shown[1]?.formId, {
      kind: 'submitted',
      body: ALLOW_BODY,
    });
    await expect(allowed).resolves.toBe(true);
    const collectedAfter = await callTool(
      toolSession,
      'collect_last_round',
      {},
    );

    for (const collected of [collectedBefore, collectedAfter]) {
      expect(payloadOf(collected)).toMatchObject({
        outcome: 'submitted',
        answers: [expect.objectContaining({ title: 'Name', choice: 2 })],
      });
    }
    await harness.stop();
  });

  // Breaks if an Allow outlives its owner's tool session.
  it('confirm_OwnersToolSessionEnds_ClosesTheAllowUnallowed', async () => {
    const { harness, sessions, forms } = startWithToolSessions();
    const toolSession = sessions.connect('app-a');
    const confirmed = forms.confirm('app-a', CONFIRM_REQUEST, live(), null);
    await flush();
    const formId = shownRounds(harness.sent)[0]?.formId;

    toolSession.end();
    const [outcome] = await Promise.allSettled([confirmed]);

    expect(outcome).not.toEqual({ status: 'fulfilled', value: true });
    expect(harness.sent).toContainEqual({
      message: 'formClosed',
      data: { formId, byFinish: false },
    });
    await harness.stop();
  });

  // Breaks if the confirm service gets the folder store.
  it('confirm_SavesNoRound', async () => {
    const { harness, sessions, forms } = startWithToolSessions();
    sessions.connect('app-a');
    const allowed = forms.confirm('app-a', CONFIRM_REQUEST, live(), null);
    await flush();

    harness.invoke('finish', shownRounds(harness.sent)[0]?.formId, {
      kind: 'submitted',
      body: ALLOW_BODY,
    });
    await expect(allowed).resolves.toBe(true);
    await flush();

    const roundsDir = posixPaths.join('/home/user', SAVED_ROUNDS_FOLDER);
    const saved = await harness.files.list(roundsDir, { recursive: true });
    expect(saved).toEqual([]);
    await harness.stop();
  });

  it.each([
    { case: 'an unknown id', sessionId: 'app-unknown', endsFirst: false },
    {
      case: 'an id after its tool session ended',
      sessionId: 'app-a',
      endsFirst: true,
    },
  ])(
    'confirm rejects for a session with no tool session: $case',
    async ({ sessionId, endsFirst }) => {
      const { harness, sessions, forms } = startWithToolSessions();
      const toolSession = sessions.connect('app-a');
      if (endsFirst) {
        toolSession.end();
      }

      await expect(
        forms.confirm(sessionId, CONFIRM_REQUEST, live(), null),
      ).rejects.toThrow(`no forms session for ${sessionId}`);
      await harness.stop();
    },
  );

  // Breaks if the confirm's round matches an earlier one: the service would
  // hand back the Allow at once, or pre-pick it in the new round's draft.
  it('a second identical confirm after an Allow opens a fresh round with no pre-picked choice', async () => {
    const { harness, sessions, forms } = startWithToolSessions();
    sessions.connect('app-a');
    const first = forms.confirm('app-a', CONFIRM_REQUEST, live(), null);
    await flush();
    harness.invoke('finish', shownRounds(harness.sent)[0]?.formId, {
      kind: 'submitted',
      body: ALLOW_BODY,
    });
    await expect(first).resolves.toBe(true);

    const abort = new AbortController();
    let isSettled = false;
    const second = forms
      .confirm('app-a', CONFIRM_REQUEST, abort.signal, null)
      .finally(() => {
        isSettled = true;
      });
    await flush();

    const shown = shownRounds(harness.sent);
    expect(shown).toHaveLength(2);
    expect(isSettled).toBe(false);
    expect(shown[1]?.draft?.answers[0]?.choice ?? 0).toBe(0);
    abort.abort();
    await expect(second).resolves.toBe(false);
    await harness.stop();
  });

  // Breaks if a key outlives its round, or if the key is not the page's round
  // id.
  it.each([
    {
      case: 'submitted Allow',
      end: ({ harness, formId }: ConfirmEnd) =>
        harness.invoke('finish', formId, {
          kind: 'submitted',
          body: ALLOW_BODY,
        }),
    },
    {
      case: 'submitted Deny',
      end: ({ harness, formId }: ConfirmEnd) =>
        harness.invoke('finish', formId, {
          kind: 'submitted',
          body: DENY_BODY,
        }),
    },
    {
      case: 'cancelled',
      end: ({ harness, formId }: ConfirmEnd) =>
        harness.invoke('finish', formId, {
          kind: 'cancelled',
          body: ALLOW_BODY,
        }),
    },
    { case: 'aborted', end: ({ abort }: ConfirmEnd) => abort.abort() },
    {
      case: 'failed',
      end: ({ toolSession }: ConfirmEnd) => toolSession.end(),
    },
  ])(
    'confirmsSlot_HoldsTheRoundWhileOpen_ThenDeletesIt: $case',
    async ({ end }) => {
      const { harness, sessions, forms } = startWithToolSessions();
      const toolSession = sessions.connect('app-a');
      const confirms = harness.state.read(formsConfirmsSlot, 'test');
      const abort = new AbortController();

      const confirmed = forms.confirm(
        'app-a',
        CONFIRM_REQUEST,
        abort.signal,
        null,
      );
      await flush();
      const formId = shownRounds(harness.sent)[0]?.formId ?? '';
      expect(confirms.get(formId)).toEqual({
        sessionId: 'app-a',
        subject: CONFIRM_REQUEST.subject,
      });

      end({ harness, formId, abort, toolSession });
      await Promise.allSettled([confirmed]);

      expect(confirms.all().size).toBe(0);
      await harness.stop();
    },
  );

  it.each([
    {
      case: 'a null subject',
      ask: (forms: FormsMainExports, signal: AbortSignal) =>
        forms.confirm(
          'app-a',
          { ...CONFIRM_REQUEST, subject: null },
          signal,
          null,
        ),
    },
    {
      case: 'confirmSample',
      ask: (forms: FormsMainExports, signal: AbortSignal) =>
        forms.confirmSample('app-a', CONFIRM_REQUEST, signal),
    },
  ])('confirmsSlot_HoldsNothing: $case', async ({ ask }) => {
    const { harness, sessions, forms } = startWithToolSessions();
    sessions.connect('app-a');
    const abort = new AbortController();

    const confirmed = ask(forms, abort.signal);
    await flush();

    expect(shownRounds(harness.sent)).toHaveLength(1);
    expect(harness.state.read(formsConfirmsSlot, 'test').all().size).toBe(0);
    abort.abort();
    await confirmed;
    await harness.stop();
  });

  // Breaks if the tracker keys the wrong round or stops forwarding `show`.
  it('confirmsSlot_ConfirmBesideAnOpenForm_KeysOnlyTheConfirm', async () => {
    const { harness, sessions, forms } = startWithToolSessions();
    const toolSession = sessions.connect('app-a');
    const confirms = harness.state.read(formsConfirmsSlot, 'test');
    // The stop at the end rejects this call (its session ended unanswered), so
    // the test takes its outcome up front to keep the rejection handled.
    const asked = Promise.allSettled([
      toolSession.call('ask_round', FIRST_ROUND_ARGS, {
        toolUseId: null,
        signal: live(),
      }),
    ]);
    await flush();
    const abort = new AbortController();

    const confirmed = forms.confirm(
      'app-a',
      CONFIRM_REQUEST,
      abort.signal,
      null,
    );
    await flush();

    const shown = shownRounds(harness.sent);
    expect(shown).toHaveLength(2);
    expect([...confirms.all()]).toEqual([
      [
        shown[1]?.formId,
        { sessionId: 'app-a', subject: CONFIRM_REQUEST.subject },
      ],
    ]);

    abort.abort();
    await confirmed;
    await harness.stop();
    await asked;
  });

  // Breaks if start stops clearing the keys an earlier start left: that start's
  // writer no longer writes, so nothing else would delete them and the page
  // would draw a verdict for a round that is gone.
  it('confirmsSlot_OpenConfirmAcrossARestart_StartClearsItsKey', async () => {
    const { harness, sessions, forms } = startWithToolSessions();
    sessions.connect('app-a');
    const confirms = harness.state.read(formsConfirmsSlot, 'test');
    const abort = new AbortController();
    const confirmed = forms.confirm(
      'app-a',
      CONFIRM_REQUEST,
      abort.signal,
      null,
    );
    await flush();
    expect(confirms.all().size).toBe(1);

    // The test takes the confirm's outcome before stopping, so a rejection
    // the stop causes is handled, and settles it once the part is down; the
    // key stays standing.
    const settled = Promise.allSettled([confirmed]);
    await harness.stop();
    abort.abort();
    await settled;
    expect(confirms.all().size).toBe(1);

    await harness.restart();
    expect(confirms.all().size).toBe(0);
    await harness.stop();
  });

  it('confirmsSlot_NoFormsSession_PublishesNothing', async () => {
    const { harness, forms } = startWithToolSessions();

    await expect(
      forms.confirm('app-z', CONFIRM_REQUEST, live(), null),
    ).rejects.toThrow('no forms session for app-z');
    expect(harness.state.read(formsConfirmsSlot, 'test').all().size).toBe(0);
    await harness.stop();
  });
});

const WORKER = 'row-w';
const WORKER_2 = 'row-w2';
const PRESENTER = 'row-mgr';

const HOOK_LINE = 'Read the review guide first.';

const AFTER_USER_LINE = 'Check them.';

const ROUTE: PresenterRoute = {
  presentIn: PRESENTER,
  reviews: true,
  hooks: [
    { stop: 'before-user', line: () => HOOK_LINE },
    { stop: 'after-user', line: () => AFTER_USER_LINE },
  ],
};

// A round of two questions, so one answer leaves one for the user.
const TWO_QUESTIONS_ARGS = {
  ...FIRST_ROUND_ARGS,
  questions: [
    ...FIRST_ROUND_ARGS.questions,
    { ...FIRST_ROUND_ARGS.questions[0], title: 'Folder' },
  ],
};

// A round whose one question's first choice approves an action.
const APPROVES_ARGS = {
  ...FIRST_ROUND_ARGS,
  questions: [
    {
      ...FIRST_ROUND_ARGS.questions[0],
      approves: [{ choice: 1, action: 'push main' }],
    },
  ],
};

const NOTICE_ARGS = {
  title: 'Renamed the helper',
  context: '`_load_cfg` is now `_load_config`.',
};

const NOTICES_ONLY_ARGS = {
  heading: 'Done',
  overview: 'Settled.',
  notices: [NOTICE_ARGS],
};

const FINDING_ARGS = {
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
};

// A round whose one item is FINDING_ARGS.
const FINDING_ROUND_ARGS = {
  heading: 'Review',
  overview: 'One finding.',
  findings: [FINDING_ARGS],
};

interface RoutedSetup {
  // The workers' route over ROUTE; null for none.
  route?: Partial<PresenterRoute> | null;
  running?: boolean;
  // The turn each review hand-off resolves with, in send order; 1 once they
  // run out.
  reviewTurns?: readonly (number | null | Promise<number | null>)[];
  profileOf?: (sessionId: string) => string | null;
}

// Forms over `toolSessionsFake` with the workers `row-w` and `row-w2` routed
// to `row-mgr`, whose chat row runs, and a chat that answers a profile for
// every `row-mgr…` row; `sent` records chat's sends and `notices` their
// notices, `held` reads forms' held slot.
function startRouted(setup: RoutedSetup = {}) {
  const routes = new Map<string, PresenterRoute>();
  if (setup.route !== null) {
    routes.set(WORKER, { ...ROUTE, ...setup.route });
    routes.set(WORKER_2, { ...ROUTE, ...setup.route });
  }
  const sessions = toolSessionsFake(routes);
  const sent: { sessionId: string; text: string; into: boolean }[] = [];
  const notices: { sessionId: string; notice: MessageNotice | undefined }[] =
    [];
  const byUser: boolean[] = [];
  const reviewTurns = [...(setup.reviewTurns ?? [])];
  const harness = startMainPart(formsMainPart, {
    dependencies: [
      fakeChat(undefined, {
        sent,
        notices,
        byUser,
        reviewTurn: () => {
          const [turn = 1] = reviewTurns.splice(0, 1);
          return Promise.resolve(turn);
        },
        profileOf:
          setup.profileOf ?? ((id) => (id.startsWith(PRESENTER) ? 'p' : null)),
      }),
      sessions.dependency,
    ],
    services: {
      homeDir: '/home/user',
      alerts: { setOpenCount() {} },
      git: { originRepoName: () => Promise.resolve(null) } as never,
    },
  });
  const chatRows = harness.state.publish(chatSessionSlot);
  chatRows.set(PRESENTER, chatRow(PRESENTER, setup.running ?? true));
  return {
    harness,
    sessions,
    sent,
    notices,
    byUser,
    chatRows,
    held: harness.state.read(formsHeldSlot, 'test'),
    worker: sessions.connect(WORKER),
    worker2: sessions.connect(WORKER_2),
    presenter: sessions.connect(PRESENTER),
  };
}

// A review hand-off's turn that the test settles: with a turn, null, or a
// rejection with an Error.
function lateTurn() {
  let settle: (outcome: number | null | Error) => void = () => undefined;
  const turn = new Promise<number | null>((resolve, reject) => {
    settle = (outcome) =>
      outcome instanceof Error ? reject(outcome) : resolve(outcome);
  });
  return { turn, settle };
}

// Chat's turn end of `sessionId`'s turn `turn`.
function endTurn(
  routed: ReturnType<typeof startRouted>,
  turn: number,
  sessionId: string = PRESENTER,
): void {
  routed.harness.emit('chat.turnFinished', { sessionId, how: 'idle', turn });
}

// The worker's ask_round call, with whether it has settled.
function callAskRound(
  session: ToolSession,
  args: unknown = FIRST_ROUND_ARGS,
  signal: AbortSignal = live(),
) {
  let isSettled = false;
  const result = session
    .call('ask_round', args, { toolUseId: null, signal })
    .finally(() => {
      isSettled = true;
    });
  result.catch(() => undefined);
  return { result, settled: () => isSettled };
}

function callTool(
  session: ToolSession,
  name: string,
  args: unknown,
): Promise<ToolResult> {
  return session.call(name, args, { toolUseId: null, signal: live() });
}

function payloadOf(result: ToolResult): Record<string, unknown> {
  return JSON.parse(result.content[0]?.text ?? '{}') as Record<string, unknown>;
}

// The id of the owner's one held round; '' when none is held.
function heldRoundId(
  routed: ReturnType<typeof startRouted>,
  owner: string = WORKER,
): string {
  return routed.held.get(owner)?.[0]?.roundId ?? '';
}

// The saved file of round `roundId` once its queued writes have landed.
async function savedRound(
  routed: ReturnType<typeof startRouted>,
  roundId: string,
): Promise<Record<string, unknown>> {
  await flush();
  const path = posixPaths.join(
    '/home/user',
    SAVED_ROUNDS_FOLDER,
    `${roundId}.json`,
  );
  return JSON.parse(await routed.harness.files.read(path)) as Record<
    string,
    unknown
  >;
}

function shownIn(routed: ReturnType<typeof startRouted>): string[] {
  return shownRounds(routed.harness.sent).map((round) => round.sessionId);
}

// The worker `owner` asks `args`, the presenter passes it, and the user
// submits it with DENY_BODY in the presenter's popup; `sentBefore` counts
// chat's sends ahead of the submit.
async function submitHeldAnswers(
  routed: ReturnType<typeof startRouted>,
  args: unknown = FIRST_ROUND_ARGS,
  signal?: AbortSignal,
  owner: string = WORKER,
) {
  const worker = owner === WORKER_2 ? routed.worker2 : routed.worker;
  const asked = callAskRound(worker, args, signal);
  await flush();
  const roundId = heldRoundId(routed, owner);
  await callTool(routed.presenter, 'pass_round', { round_id: roundId });
  await flush();
  const sentBefore = routed.sent.length;
  routed.harness.invoke(
    'finish',
    shownRounds(routed.harness.sent).at(-1)?.formId,
    { kind: 'submitted', body: DENY_BODY },
  );
  await flush();
  return { asked, roundId, sentBefore };
}

// What the user's submit of the worker's shown round copies to the presenter.
const ANSWER_COPY = {
  sessionId: PRESENTER,
  text: 'The user answered "row-w title"\'s form "Pick a name": question 1 → 2.',
  into: false,
};

// The notice of forms' send about round `roundId` of the worker's round
// FIRST_ROUND_ARGS, forms' review send number `sendNumber`, in the forms
// start whose first random hex is 00000001 (the review hold's start id).
function formNotice(
  roundId: string,
  sent: 'before-user' | 'after-user' | 'copy',
  sendNumber: number,
): MessageNotice {
  return {
    id: `form:${roundId}:${sent}:00000001-${sendNumber}`,
    from: 'row-w title',
    kind: 'handoff',
    summary:
      sent === 'before-user'
        ? 'form "Pick a name" waits for review'
        : 'the user answered "Pick a name"',
  };
}

const VERDICTS_PATH = posixPaths.join('/home/user', LOOK_VERDICTS_FILE);

// A look question: choice 1 signs its render off against its reference.
const LOOK_QUESTION = {
  title: 'Shop popup',
  summary: 'Does the popup match the mock? ![Reference](/refs/shop.png)',
  context: 'The render: ![Render](/renders/shop.png)',
  choices: ['Sign off', 'Send back'],
  recommend: 1,
  rationale: 'It matches the mock.',
  look: { sign_off: 1 },
};

// The look question first, then a question with no look.
const LOOK_ROUND_ARGS = {
  heading: 'Check the shop popup',
  overview: 'The popup is built.',
  questions: [LOOK_QUESTION, FIRST_ROUND_ARGS.questions[0]],
};

// Two look questions, each with its own title.
const TWO_LOOKS_ARGS = {
  ...LOOK_ROUND_ARGS,
  questions: [LOOK_QUESTION, { ...LOOK_QUESTION, title: 'Shop banner' }],
};

function passOf(index: number) {
  return { index, verdict: 'pass', regions: 'REGIONS: whole popup' };
}

function failOf(index: number, checklist: string[] = ['Title clipped']) {
  return { index, verdict: 'fail', regions: 'REGIONS: title bar', checklist };
}

// A send-back of the worker's look `look` from an earlier round.
function sendBackLine(look: string) {
  return {
    at: 1,
    round: 'r-earlier',
    worker: 'row-w title',
    worker_row: WORKER,
    look,
    verdict: 'fail',
    regions: 'REGIONS: title bar',
    action: 'send_back',
  };
}

async function seedVerdicts(
  routed: ReturnType<typeof startRouted>,
  lines: readonly object[],
): Promise<void> {
  if (lines.length > 0) {
    await routed.harness.files.write(
      VERDICTS_PATH,
      lines.map((line) => `${JSON.stringify(line)}\n`).join(''),
    );
  }
}

// The verdict store's lines once queued writes have landed; [] with no store.
async function storedVerdicts(
  routed: ReturnType<typeof startRouted>,
): Promise<unknown[]> {
  await flush();
  const text = await readIfPresent(routed.harness.files, VERDICTS_PATH);
  return text === null
    ? []
    : text
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as unknown);
}

// Makes `member` reject for the verdict store only.
function failVerdictsFile(
  routed: ReturnType<typeof startRouted>,
  member: 'read' | 'append',
): { mockRestore(): void } {
  const { files } = routed.harness;
  const denied = () => Promise.reject(new Error('EACCES: permission denied'));
  if (member === 'read') {
    const read = files.read;
    return vi
      .spyOn(files, 'read')
      .mockImplementation((path) =>
        path === VERDICTS_PATH ? denied() : read(path),
      );
  }
  const append = files.append;
  return vi
    .spyOn(files, 'append')
    .mockImplementation((path, text) =>
      path === VERDICTS_PATH ? denied() : append(path, text),
    );
}

// pass_round's result once the round shows.
function shownText(roundId: string): string {
  return `Round ${roundId} is shown to the user in this session. The user's answers come back to you for review before they reach "row-w title"'s waiting call.`;
}

// The look question of the round shown last.
function shownLookQuestion(routed: ReturnType<typeof startRouted>): Question {
  return shownRounds(routed.harness.sent).at(-1)?.form.items
    .question?.[0] as Question;
}

describe('presenter route', () => {
  it('heldRound_RunningPresenter_SendsHandOffAndShowsNothing', async () => {
    const handOff = lateTurn();
    const routed = startRouted({ reviewTurns: [handOff.turn] });

    callAskRound(routed.worker);
    await flush();

    const roundId = heldRoundId(routed);
    const entry = {
      roundId,
      presentIn: PRESENTER,
      stop: 'before-user',
      heading: 'Pick a name',
    };
    expect(shownIn(routed)).toEqual([]);
    expect(routed.held.get(WORKER)).toEqual([
      { ...entry, handedOffTurn: null },
    ]);
    expect(routed.sent.map(({ sessionId, into }) => [sessionId, into])).toEqual(
      [[PRESENTER, true]],
    );
    expect(routed.sent[0]?.text).toContain(`round ${roundId}`);
    expect(routed.sent[0]?.text).toContain(
      `${HOOK_LINE}\nNext: call pass_round with round_id ${roundId}`,
    );
    expect(routed.notices).toEqual([
      { sessionId: PRESENTER, notice: formNotice(roundId, 'before-user', 1) },
    ]);

    handOff.settle(3);
    await flush();

    expect(routed.held.get(WORKER)).toEqual([{ ...entry, handedOffTurn: 3 }]);
    expect(shownIn(routed)).toEqual([]);
    await routed.harness.stop();
  });

  it('heldRound_PresenterStops_ShowsInPresenter', async () => {
    const routed = startRouted();
    callAskRound(routed.worker);
    await flush();

    routed.chatRows.set(PRESENTER, chatRow(PRESENTER, false));
    await flush();

    expect(shownRounds(routed.harness.sent)).toEqual([
      expect.objectContaining({
        sessionId: PRESENTER,
        ownerSessionId: WORKER,
        label: 'Form from row-w title',
      }),
    ]);
    expect(routed.held.get(WORKER)).toBeUndefined();
    await routed.harness.stop();
  });

  // Breaks if pass_round shows a round held for another session, takes a bad
  // index, or drops the changed recommend.
  it.each([
    {
      case: 'a caller the round is not held for',
      caller: 'row-other',
      args: (roundId: string) => ({ round_id: roundId }),
      expected: (roundId: string) =>
        errorResult(`Round ${roundId} is held for another session's review.`),
      recommend: null,
    },
    {
      case: 'an unknown round',
      caller: PRESENTER,
      args: () => ({ round_id: 'r-gone' }),
      expected: () =>
        errorResult(
          'Round r-gone is not held for review: it was shown, it ended, or no such round is open.',
        ),
      recommend: null,
    },
    {
      case: 'an index past the round',
      caller: PRESENTER,
      args: (roundId: string) => ({
        round_id: roundId,
        items: [{ kind: 'question', index: 2, recommend: 1 }],
      }),
      expected: () =>
        errorResult('Question 2: is not in the round, which has 1 question.'),
      recommend: null,
    },
    {
      case: 'an index that is no integer',
      caller: PRESENTER,
      args: (roundId: string) => ({
        round_id: roundId,
        items: [{ kind: 'question', index: 1.5 }],
      }),
      expected: () =>
        errorResult(
          'pass_round takes round_id (string), and optional items (list), note (string) and looks (list of {index, verdict, regions, checklist}).',
        ),
      recommend: null,
    },
    {
      case: 'a recommend_action on a question',
      caller: PRESENTER,
      args: (roundId: string) => ({
        round_id: roundId,
        items: [{ kind: 'question', index: 1, recommend_action: 'fix_now' }],
      }),
      expected: () =>
        errorResult(
          'Question 1: unknown field(s) recommend_action. The form draws the not-applicable control and the Notes box itself; do not describe them.',
        ),
      recommend: null,
    },
    {
      case: 'a changed recommend',
      caller: PRESENTER,
      args: (roundId: string) => ({
        round_id: roundId,
        items: [{ kind: 'question', index: 1, recommend: 2 }],
      }),
      expected: (roundId: string) =>
        textResult(
          `Round ${roundId} is shown to the user in this session. The user's answers come back to you for review before they reach "row-w title"'s waiting call.`,
        ),
      recommend: 2,
    },
  ])('passRound_ $case', async ({ caller, args, expected, recommend }) => {
    const routed = startRouted();
    const callerSession =
      caller === PRESENTER ? routed.presenter : routed.sessions.connect(caller);
    callAskRound(routed.worker);
    await flush();
    const roundId = heldRoundId(routed);

    const result = await callTool(callerSession, 'pass_round', args(roundId));
    await flush();

    expect(result).toEqual(expected(roundId));
    const shown = shownRounds(routed.harness.sent);
    expect(
      shown.map(
        (round) => (round.form.items.question?.[0] as Question).recommend,
      ),
    ).toEqual(recommend === null ? [] : [recommend]);
    expect(shown.map((round) => round.sessionId)).toEqual(
      recommend === null ? [] : [PRESENTER],
    );
    await routed.harness.stop();
  });

  // Breaks if pass_round drops the items or the note, saves '' for no note,
  // or records the caller's app id in place of its host session id.
  it.each([
    {
      case: 'items and a padded note',
      args: {
        items: [{ kind: 'question', index: 1, recommend: 2, rationale: 'r' }],
        note: ' check  ',
      },
      review: {
        items: [{ kind: 'question', index: 1, recommend: 2, rationale: 'r' }],
        answers: null,
        note: 'check',
      },
    },
    {
      case: 'only round_id',
      args: {},
      review: { items: [], answers: null, note: null },
    },
  ])('passRound_SavesTheReview: $case', async ({ args, review }) => {
    const routed = startRouted();
    callAskRound(routed.worker);
    await flush();
    const roundId = heldRoundId(routed);

    await callTool(routed.presenter, 'pass_round', {
      round_id: roundId,
      ...args,
    });

    expect(await savedRound(routed, roundId)).toMatchObject({
      reviewed_by: `host-${PRESENTER}`,
      review,
    });
    await routed.harness.stop();
  });

  // Breaks if the review is saved before the tool validates the call.
  it('passRound_Refused_SavesNoReview', async () => {
    const routed = startRouted();
    callAskRound(routed.worker);
    await flush();
    const roundId = heldRoundId(routed);

    const result = await callTool(routed.presenter, 'pass_round', {
      round_id: roundId,
      items: [{ kind: 'question', index: 2, recommend: 1 }],
    });

    expect(result.isError).toBe(true);
    expect(await savedRound(routed, roundId)).toMatchObject({
      reviewed_by: null,
      review: null,
    });
    await routed.harness.stop();
  });

  // Breaks if the user's submit in a running presenting session ends the
  // owner's call at once, sends the copy beside the hand-off, drops the
  // after-user hook line, or release_round sends answers held for another
  // session or already gone.
  it.each([
    {
      case: 'the presenting session',
      caller: PRESENTER,
      args: (roundId: string) => ({ round_id: roundId }),
      releasesFirst: false,
      expected: (roundId: string) =>
        textResult(
          `Round ${roundId}'s answers went to "row-w title"'s waiting call unchanged.`,
        ),
      ownerAnswered: true,
    },
    {
      case: "the owner's session",
      caller: WORKER,
      args: (roundId: string) => ({ round_id: roundId }),
      releasesFirst: false,
      expected: (roundId: string) =>
        errorResult(
          `Round ${roundId}'s answers are held for another session's review.`,
        ),
      ownerAnswered: false,
    },
    {
      case: 'a call after the release',
      caller: PRESENTER,
      args: (roundId: string) => ({ round_id: roundId }),
      releasesFirst: true,
      expected: (roundId: string) =>
        errorResult(
          `Round ${roundId} holds no answers for review: they were released, sent back, or the round ended.`,
        ),
      ownerAnswered: true,
    },
    {
      case: 'no round_id',
      caller: PRESENTER,
      args: () => ({}),
      releasesFirst: false,
      expected: () => errorResult('release_round takes round_id (string).'),
      ownerAnswered: false,
    },
  ])(
    'releaseRound_ $case',
    async ({ caller, args, releasesFirst, expected, ownerAnswered }) => {
      const routed = startRouted();
      const { asked, roundId, sentBefore } = await submitHeldAnswers(routed);
      const handOffs = routed.sent.slice(sentBefore);

      expect(asked.settled()).toBe(false);
      expect(routed.held.get(WORKER)).toEqual([
        {
          roundId,
          presentIn: PRESENTER,
          stop: 'after-user',
          heading: 'Pick a name',
          handedOffTurn: 1,
        },
      ]);
      expect(handOffs.map(({ sessionId, into }) => [sessionId, into])).toEqual([
        [PRESENTER, true],
      ]);
      expect(handOffs[0]?.text).toContain(
        `${AFTER_USER_LINE}\nNext: call release_round with round_id ${roundId}`,
      );
      expect(routed.notices.slice(sentBefore)).toEqual([
        { sessionId: PRESENTER, notice: formNotice(roundId, 'after-user', 2) },
      ]);
      expect(
        handOffs.filter(({ text }) => text.startsWith('The user answered "')),
      ).toEqual([]);

      if (releasesFirst) {
        await callTool(routed.presenter, 'release_round', args(roundId));
      }
      const callerSession =
        caller === PRESENTER ? routed.presenter : routed.worker;
      const result = await callTool(
        callerSession,
        'release_round',
        args(roundId),
      );
      await flush();

      expect(result).toEqual(expected(roundId));
      expect(asked.settled()).toBe(ownerAnswered);
      if (ownerAnswered) {
        const payload = payloadOf(await asked.result);
        expect(payload).toMatchObject({
          outcome: 'submitted',
          answers: [expect.objectContaining({ choice: 2 })],
        });
        expect(payload).not.toHaveProperty('answered_by');
        expect(routed.held.get(WORKER)).toBeUndefined();
      }
      await routed.harness.stop();
    },
  );

  // Breaks if return_round shows the round without the callouts or the
  // user's answers, keeps untrimmed text, or takes a callout on an item
  // missing from the round, on a notice, or with no text.
  it.each([
    {
      case: 'one callout',
      callouts: [{ kind: 'question', index: 2, text: '  Why skip it?  ' }],
      error: null,
    },
    {
      case: 'an unknown kind',
      callouts: [{ kind: 'poll', index: 1, text: 'Why?' }],
      error: 'callouts names no item kind "poll".',
    },
    {
      case: 'an index out of range',
      callouts: [{ kind: 'question', index: 3, text: 'Why?' }],
      error: 'Question 3: is not in the round, which has 2 questions.',
    },
    {
      case: 'a notice',
      callouts: [{ kind: 'notice', index: 1, text: 'Why?' }],
      error: 'Notice 1: takes no callout.',
    },
    {
      case: 'blank text',
      callouts: [{ kind: 'question', index: 1, text: '   ' }],
      error: 'Question 1: has an empty callout.',
    },
    {
      case: 'no callouts',
      callouts: [],
      error:
        'return_round takes round_id (string) and callouts (a list of {kind, index, text}, at least one).',
    },
  ])('returnRound_ $case', async ({ callouts, error }) => {
    const routed = startRouted();
    const { roundId } = await submitHeldAnswers(routed, {
      ...TWO_QUESTIONS_ARGS,
      notices: [NOTICE_ARGS],
    });
    const shownBefore = shownRounds(routed.harness.sent).length;

    const result = await callTool(routed.presenter, 'return_round', {
      round_id: roundId,
      callouts,
    });
    await flush();

    const shownAgain = shownRounds(routed.harness.sent).slice(shownBefore);
    if (error !== null) {
      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toContain(error);
      expect(shownAgain).toEqual([]);
      expect(routed.held.get(WORKER)).toHaveLength(1);
    } else {
      expect(result).toEqual(
        textResult(
          `Round ${roundId} is back with the user in this session with your 1 callout; the user's new answers come back to you for review.`,
        ),
      );
      expect(shownAgain).toEqual([
        expect.objectContaining({
          formId: roundId,
          sessionId: PRESENTER,
          draft: expect.objectContaining({
            answers: expect.arrayContaining([
              expect.objectContaining({ index: 1, choice: 2 }),
            ]),
          }),
        }),
      ]);
      expect(shownAgain[0]?.form.callouts).toEqual([
        { kind: 'question', index: 2, text: 'Why skip it?' },
      ]);
      expect(routed.held.get(WORKER)).toBeUndefined();
    }
    await routed.harness.stop();
  });

  // Breaks if a turn end of the presenting session, the one that took the
  // after-user hand-off in or another, sends the held answers on unreviewed.
  it('answersHeld_TurnEnd_StaysHeld', async () => {
    const routed = startRouted({ reviewTurns: [2, 4] });
    const { asked } = await submitHeldAnswers(routed);

    endTurn(routed, 3);
    endTurn(routed, 4);
    await flush();

    expect(asked.settled()).toBe(false);
    expect(routed.held.get(WORKER)).toEqual([
      expect.objectContaining({ stop: 'after-user', handedOffTurn: 4 }),
    ]);
    await routed.harness.stop();
  });

  // Breaks if answer_round refuses a question it may answer, ignores an
  // approving choice, finishes a round with items left, or shows the user a
  // round with the reviewer's picks filled in.
  it.each([
    {
      case: 'a question whose choice approves an action',
      args: APPROVES_ARGS,
      expected: () =>
        errorResult(
          'Question 1: has a choice that approves an action, so only the user may answer it. Pass the round with pass_round, your pick as its recommend.',
        ),
      finishes: false,
    },
    {
      case: 'every item answered',
      args: FIRST_ROUND_ARGS,
      expected: (roundId: string) =>
        textResult(
          `Round ${roundId} is answered: "row-w title"'s call returns your answers, marked answered_by: reviewer.`,
        ),
      finishes: true,
    },
    {
      case: 'one of two questions answered',
      args: TWO_QUESTIONS_ARGS,
      expected: () =>
        errorResult(
          "answer_round answers every question and finding or none, and 1 item is left. To leave items to the user, call pass_round instead and send your pick for each item you are sure of as its recommend, with your reason in its rationale: an answer filled in the user's form is only ever the user's own.",
        ),
      finishes: false,
    },
  ])('answerRound_ $case', async ({ args, expected, finishes }) => {
    const routed = startRouted();
    const asked = callAskRound(routed.worker, args);
    await flush();
    const roundId = heldRoundId(routed);

    const result = await callTool(routed.presenter, 'answer_round', {
      round_id: roundId,
      answers: [{ kind: 'question', index: 1, entry: { choice: 2 } }],
    });
    await flush();

    expect(result).toEqual(expected(roundId));
    expect(asked.settled()).toBe(finishes);
    if (finishes) {
      expect(payloadOf(await asked.result)).toMatchObject({
        outcome: 'submitted',
        answered_by: 'reviewer',
      });
    }
    expect(shownRounds(routed.harness.sent)).toEqual([]);
    await routed.harness.stop();
  });

  // Breaks if a refused answer still finishes or shows the round, or a
  // refusal loses its item prefix.
  it.each([
    {
      case: 'an untouched entry',
      args: FIRST_ROUND_ARGS,
      call: (roundId: string) => ({
        round_id: roundId,
        answers: [{ kind: 'question', index: 1, entry: {} }],
      }),
      text: 'Question 1: answers nothing: pick a choice, or set not_applicable true.',
    },
    {
      case: 'an answer to a notice',
      args: { ...FIRST_ROUND_ARGS, notices: [NOTICE_ARGS] },
      call: (roundId: string) => ({
        round_id: roundId,
        answers: [{ kind: 'notice', index: 1, entry: { choice: 1 } }],
      }),
      text: 'Notice 1: takes no answer.',
    },
    {
      case: 'an item answered twice',
      args: FIRST_ROUND_ARGS,
      call: (roundId: string) => ({
        round_id: roundId,
        answers: [
          { kind: 'question', index: 1, entry: { choice: 1 } },
          { kind: 'question', index: 1, entry: { choice: 2 } },
        ],
      }),
      text: 'Question 1: is listed twice in answers.',
    },
    {
      case: 'an unknown kind',
      args: FIRST_ROUND_ARGS,
      call: (roundId: string) => ({
        round_id: roundId,
        answers: [{ kind: 'poll', index: 1, entry: { choice: 1 } }],
      }),
      text: 'answers names no item kind "poll".',
    },
    {
      case: 'an index past the round',
      args: FIRST_ROUND_ARGS,
      call: (roundId: string) => ({
        round_id: roundId,
        answers: [{ kind: 'question', index: 3, entry: { choice: 1 } }],
      }),
      text: 'Question 3: is not in the round, which has 1 question.',
    },
    {
      case: 'answers that are no list',
      args: FIRST_ROUND_ARGS,
      call: (roundId: string) => ({ round_id: roundId, answers: 'all' }),
      text: 'answer_round takes round_id (string) and answers (list of {kind, index, entry}).',
    },
    {
      case: 'a notices-only round',
      args: NOTICES_ONLY_ARGS,
      call: (roundId: string) => ({ round_id: roundId, answers: [] }),
      text: 'The round has nothing to answer: pass it with pass_round.',
    },
  ])('answerRound_Refuses: $case', async ({ args, call, text }) => {
    const routed = startRouted();
    const asked = callAskRound(routed.worker, args);
    await flush();

    const result = await callTool(
      routed.presenter,
      'answer_round',
      call(heldRoundId(routed)),
    );
    await flush();

    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain(text);
    expect(asked.settled()).toBe(false);
    expect(shownIn(routed)).toEqual([]);
    await routed.harness.stop();
  });

  // Breaks if the refusal's count of items left leaves out a kind, or a
  // refused partial answer still shows the round or saves the review.
  it('answerRound_SomeAnswered_RefusesAndCountsWhatIsLeft', async () => {
    const routed = startRouted();
    const asked = callAskRound(routed.worker, {
      ...TWO_QUESTIONS_ARGS,
      findings: [FINDING_ARGS],
    });
    await flush();
    const roundId = heldRoundId(routed);

    const result = await callTool(routed.presenter, 'answer_round', {
      round_id: roundId,
      answers: [{ kind: 'question', index: 1, entry: { choice: 2 } }],
    });
    await flush();

    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain(
      'answer_round answers every question and finding or none, and 2 items are left.',
    );
    expect(asked.settled()).toBe(false);
    expect(shownIn(routed)).toEqual([]);
    expect(await savedRound(routed, roundId)).toMatchObject({
      reviewed_by: null,
      review: null,
    });
    await routed.harness.stop();
  });

  // Breaks if a recommendation the reviewer changed reaches the user's form
  // as a picked answer, or comes back answered when the user left the item
  // untouched: a filled answer is only ever the user's own (D52).
  it('passRound_ChangedRecommendation_IsNoPick', async () => {
    const routed = startRouted();
    const asked = callAskRound(routed.worker, TWO_QUESTIONS_ARGS);
    await flush();
    const roundId = heldRoundId(routed);

    await callTool(routed.presenter, 'pass_round', {
      round_id: roundId,
      items: [
        {
          kind: 'question',
          index: 2,
          recommend: 2,
          rationale: 'Manager pick.',
        },
      ],
    });
    await flush();
    const [shown] = shownRounds(routed.harness.sent);

    expect(shown?.draft).toBeNull();
    expect(shown?.form.items.question?.[1]).toMatchObject({
      recommend: 2,
      rationale: 'Manager pick.',
    });

    routed.harness.invoke('finish', shown?.formId, {
      kind: 'submitted',
      body: { ...ALLOW_BODY, answers: [ALLOW_BODY.answers[0]] },
    });
    await flush();
    await callTool(routed.presenter, 'release_round', { round_id: roundId });
    const payload = payloadOf(await asked.result);

    expect(payload).not.toHaveProperty('answered_by');
    expect(payload.answers).toEqual([
      expect.objectContaining({ index: 1, status: 'answered', choice: 1 }),
      expect.objectContaining({
        index: 2,
        status: 'untouched',
        choice: 0,
        took_recommendation: false,
      }),
    ]);
    await routed.harness.stop();
  });

  // Breaks if the reviewer's entry carries the user's own Don't-ask signal.
  it('answerRound_DropsDontAsk', async () => {
    const routed = startRouted();
    const asked = callAskRound(routed.worker);
    await flush();

    await callTool(routed.presenter, 'answer_round', {
      round_id: heldRoundId(routed),
      answers: [
        {
          kind: 'question',
          index: 1,
          entry: { choice: 2, dont_ask: true, dont_ask_reason: 'x' },
        },
      ],
    });

    const [answer] = payloadOf(await asked.result).answers as Record<
      string,
      unknown
    >[];
    expect(answer).toMatchObject({ choice: 2 });
    expect(answer).not.toHaveProperty('dont_ask');
    expect(answer).not.toHaveProperty('dont_ask_reason');
    await routed.harness.stop();
  });

  // Breaks if answer_round finishes the round without saving the review, or
  // saves a reviewer's entry other than the one the saved body holds for its
  // item, which retro reads as the user overriding the reviewer.
  it.each([
    {
      case: 'a question answered with a choice',
      args: FIRST_ROUND_ARGS,
      answer: { kind: 'question', index: 1, entry: { choice: 2 } },
      bodyKey: 'answers',
    },
    {
      case: 'a question answered not applicable',
      args: FIRST_ROUND_ARGS,
      answer: { kind: 'question', index: 1, entry: { not_applicable: true } },
      bodyKey: 'answers',
    },
    {
      case: 'a finding answered with a choice under its action',
      args: FINDING_ROUND_ARGS,
      answer: {
        kind: 'finding',
        index: 1,
        entry: { choice: 1, action: 'fix_now' },
      },
      bodyKey: 'finding_answers',
    },
    {
      case: 'a finding answered not applicable, with no action',
      args: FINDING_ROUND_ARGS,
      answer: { kind: 'finding', index: 1, entry: { not_applicable: true } },
      bodyKey: 'finding_answers',
    },
    {
      case: "a finding answered with an action's header alone",
      args: FINDING_ROUND_ARGS,
      answer: { kind: 'finding', index: 1, entry: { action: 'follow_up' } },
      bodyKey: 'finding_answers',
    },
  ])(
    'answerRound_AllAnswered_SavesTheReviewWithTheBodysEntry: $case',
    async ({ args, answer, bodyKey }) => {
      const routed = startRouted();
      const asked = callAskRound(routed.worker, args);
      await flush();
      const roundId = heldRoundId(routed);

      await callTool(routed.presenter, 'answer_round', {
        round_id: roundId,
        answers: [answer],
      });
      await asked.result;

      const saved = await savedRound(routed, roundId);
      const body = saved.body as Record<string, unknown[]>;
      expect(saved).toMatchObject({
        outcome: 'submitted',
        answered_by: 'reviewer',
        reviewed_by: `host-${PRESENTER}`,
      });
      expect(saved.review).toEqual({
        items: [],
        answers: [
          {
            kind: answer.kind,
            index: answer.index,
            entry: body[bodyKey][answer.index - 1],
          },
        ],
        note: null,
      });
      await routed.harness.stop();
    },
  );

  // Breaks if the copy goes on a cancel, or to an owner answering its own
  // round, or is not marked the user's, which a held manager takes at once.
  it.each([
    {
      case: 'a routed round the user submits',
      route: {},
      kind: 'submitted' as const,
      copies: [ANSWER_COPY],
    },
    {
      case: 'a routed round the user cancels',
      route: {},
      kind: 'cancelled' as const,
      copies: [],
    },
    {
      case: 'an unrouted round the user submits',
      route: null,
      kind: 'submitted' as const,
      copies: [],
    },
  ])('answerCopy_ $case', async ({ route, kind, copies }) => {
    const routed = startRouted({
      route,
      running: false,
      profileOf: () => 'p',
    });
    const asked = callAskRound(routed.worker);
    await flush();
    const sentBefore = routed.sent.length;
    const formId = shownRounds(routed.harness.sent)[0]?.formId ?? '';

    routed.harness.invoke('finish', formId, { kind, body: DENY_BODY });
    await asked.result;

    expect(routed.sent.slice(sentBefore)).toEqual(copies);
    expect(routed.byUser.slice(sentBefore)).toEqual(copies.map(() => true));
    expect(routed.notices.slice(sentBefore)).toEqual(
      copies.map(() => ({
        sessionId: PRESENTER,
        notice: formNotice(formId, 'copy', 1),
      })),
    );
    await routed.harness.stop();
  });

  // Breaks if a round is held without a review, a running presenter or a
  // presenter with a chat profile.
  it.each([
    {
      case: 'reviews, presenter not running',
      setup: { running: false },
      shownIn: [PRESENTER],
      isHeld: false,
    },
    {
      case: 'no review, presenter running',
      setup: { route: { reviews: false } },
      shownIn: [PRESENTER],
      isHeld: false,
    },
    {
      case: 'reviews, presenter running, no chat profile',
      setup: { profileOf: () => null },
      shownIn: [PRESENTER],
      isHeld: false,
    },
  ])(
    'holdDecision_ $case',
    async ({ setup, shownIn: shownSessions, isHeld }) => {
      const routed = startRouted(setup);

      callAskRound(routed.worker);
      await flush();

      expect(shownIn(routed)).toEqual(shownSessions);
      expect(routed.held.get(WORKER)?.length ?? 0).toBe(isHeld ? 1 : 0);
      expect(routed.sent).toEqual([]);
      await routed.harness.stop();
    },
  );

  it('heldRound_OwnerCancels_LeavesTheSlot', async () => {
    const routed = startRouted();
    const abort = new AbortController();
    const asked = callAskRound(routed.worker, FIRST_ROUND_ARGS, abort.signal);
    await flush();
    expect(routed.held.get(WORKER)).toHaveLength(1);

    abort.abort();
    await Promise.allSettled([asked.result]);
    await flush();

    expect(routed.held.get(WORKER)).toBeUndefined();
    expect(shownIn(routed)).toEqual([]);
    await routed.harness.stop();
  });

  // Breaks if an owner's abort while its answers are held leaves the slot
  // set, or lets release_round send answers to a call no longer waiting.
  it('answersHeld_OwnerCancels_ClearsTheSlotAndRefusesRelease', async () => {
    const routed = startRouted();
    const abort = new AbortController();
    const { asked, roundId } = await submitHeldAnswers(
      routed,
      FIRST_ROUND_ARGS,
      abort.signal,
    );
    expect(routed.held.get(WORKER)).toHaveLength(1);

    abort.abort();
    await Promise.allSettled([asked.result]);
    await flush();
    const result = await callTool(routed.presenter, 'release_round', {
      round_id: roundId,
    });

    expect(routed.held.get(WORKER)).toBeUndefined();
    expect(result).toEqual(
      errorResult(
        `Round ${roundId} holds no answers for review: they were released, sent back, or the round ended.`,
      ),
    );
    await routed.harness.stop();
  });

  // Breaks if any turn end, the one that took a hand-off in or another,
  // releases a hold.
  it.each([
    {
      case: 'its turn ends',
      reviewTurns: [3],
      second: 'none' as const,
      endsIn: PRESENTER,
      heldOwners: [WORKER],
    },
    {
      case: 'an earlier turn ends',
      reviewTurns: [4],
      second: 'none' as const,
      endsIn: PRESENTER,
      heldOwners: [WORKER],
    },
    {
      case: 'two rounds on two turns',
      reviewTurns: [3, 4],
      second: 'round' as const,
      endsIn: PRESENTER,
      heldOwners: [WORKER, WORKER_2],
    },
    {
      case: "another worker's held answers",
      reviewTurns: [3, 2, 4],
      second: 'answers' as const,
      endsIn: PRESENTER,
      heldOwners: [WORKER, WORKER_2],
    },
    {
      case: "another session's turn ends",
      reviewTurns: [3],
      second: 'none' as const,
      endsIn: 'row-other',
      heldOwners: [WORKER],
    },
  ])(
    'heldRound_TurnEnds_StaysHeld: $case',
    async ({ reviewTurns, second, endsIn, heldOwners }) => {
      const routed = startRouted({ reviewTurns });
      callAskRound(routed.worker);
      await flush();
      let secondCall: ReturnType<typeof callAskRound> | null = null;
      if (second === 'round') {
        secondCall = callAskRound(routed.worker2);
        await flush();
      } else if (second === 'answers') {
        ({ asked: secondCall } = await submitHeldAnswers(
          routed,
          FIRST_ROUND_ARGS,
          undefined,
          WORKER_2,
        ));
      }
      const shownBefore = shownRounds(routed.harness.sent).length;

      endTurn(routed, 3, endsIn);
      await flush();

      expect(shownRounds(routed.harness.sent).slice(shownBefore)).toEqual([]);
      expect(
        [WORKER, WORKER_2].filter(
          (owner) => routed.held.get(owner) !== undefined,
        ),
      ).toEqual(heldOwners);
      expect(secondCall?.settled() ?? false).toBe(false);
      await routed.harness.stop();
    },
  );

  // Breaks if a hand-off that resolves after its turn finished releases its
  // hold or drops the turn, a hold whose hand-off chat dropped waits with no
  // way out, or a hand-off that settles after its form moved on writes into or
  // releases the hold that replaced it.
  it.each([
    {
      case: 'resolved after its turn finished stays held',
      movesOnFirst: false,
      settlesWith: 3,
      shownSessions: [] as string[],
      held: [['before-user', 3]] as [string, number | null][],
      logged: (): string | null => null,
    },
    {
      case: 'dropped',
      movesOnFirst: false,
      settlesWith: null,
      shownSessions: [PRESENTER],
      held: [] as [string, number | null][],
      logged: (roundId: string): string | null =>
        `review hand-off to ${PRESENTER} not taken in: ${roundId} released`,
    },
    {
      case: 'rejected',
      movesOnFirst: false,
      settlesWith: new Error('chat gone'),
      shownSessions: [PRESENTER],
      held: [] as [string, number | null][],
      logged: (): string | null =>
        `review hand-off not sent to ${PRESENTER}: chat gone`,
    },
    {
      case: 'form shown before the hand-off settles',
      movesOnFirst: true,
      settlesWith: 3,
      shownSessions: [] as string[],
      held: [['after-user', 5]] as [string, number | null][],
      logged: (): string | null => null,
    },
  ])(
    'heldRound_HandOffSettlesLate_KeepsTurnOrReleases: $case',
    async ({ movesOnFirst, settlesWith, shownSessions, held, logged }) => {
      const handOff = lateTurn();
      const routed = startRouted({ reviewTurns: [handOff.turn, 5] });
      let roundId: string;
      if (movesOnFirst) {
        ({ roundId } = await submitHeldAnswers(routed));
      } else {
        callAskRound(routed.worker);
        await flush();
        roundId = heldRoundId(routed);
      }
      endTurn(routed, 3);
      await flush();
      const shownBefore = shownRounds(routed.harness.sent).length;

      handOff.settle(settlesWith);
      await flush();

      expect(
        shownRounds(routed.harness.sent)
          .slice(shownBefore)
          .map(({ sessionId }) => sessionId),
      ).toEqual(shownSessions);
      expect(
        routed.held
          .get(WORKER)
          ?.map(({ stop, handedOffTurn }) => [stop, handedOffTurn]) ?? [],
      ).toEqual(held);
      const expectedLog = logged(roundId);
      expect(
        routed.harness.logs
          .map(({ message }) => message)
          .filter((message) => message.startsWith('review hand-off')),
      ).toEqual(expectedLog === null ? [] : [expectedLog]);
      await routed.harness.stop();
    },
  );

  // Breaks if the Allow is held for the manager or the manager can answer it.
  it('confirm_LinkedWorker_ShowsFirstInTheManagersPopupUnheld', async () => {
    const routed = startRouted();
    const forms = routed.harness
      .started()
      .exports?.(createRegistrations()) as FormsMainExports;

    const allowed = forms.confirm(WORKER, CONFIRM_REQUEST, live(), null);
    await flush();

    const [shown] = shownRounds(routed.harness.sent);
    const formId = shown?.formId ?? '';
    expect(shown).toMatchObject({
      sessionId: PRESENTER,
      ownerSessionId: WORKER,
      label: 'Form from row-w title',
      leads: true,
    });
    expect(routed.held.get(WORKER)).toBeUndefined();
    expect(routed.sent).toEqual([]);
    const notHeld = errorResult(
      `Round ${formId} is not held for review: it was shown, it ended, or no such round is open.`,
    );
    const noAnswers = errorResult(
      `Round ${formId} holds no answers for review: they were released, sent back, or the round ended.`,
    );
    expect(
      await Promise.all([
        callTool(routed.presenter, 'pass_round', { round_id: formId }),
        callTool(routed.presenter, 'answer_round', {
          round_id: formId,
          answers: [{ kind: 'question', index: 1, entry: { choice: 1 } }],
        }),
        callTool(routed.presenter, 'release_round', { round_id: formId }),
        callTool(routed.presenter, 'return_round', {
          round_id: formId,
          callouts: [{ kind: 'question', index: 1, text: 'Why?' }],
        }),
      ]),
    ).toEqual([notHeld, notHeld, noAnswers, noAnswers]);

    routed.harness.invoke('finish', formId, {
      kind: 'submitted',
      body: ALLOW_BODY,
    });
    await expect(allowed).resolves.toBe(true);
    await flush();
    expect(routed.sent).toEqual([]);
    await routed.harness.stop();
  });

  it('heldRound_HoldMoves_TellsTheNewPresenter', async () => {
    const routed = startRouted();
    routed.chatRows.set('row-mgr2', chatRow('row-mgr2', true));
    callAskRound(routed.worker);
    await flush();
    const roundId = heldRoundId(routed);

    routed.sessions.routes.set(WORKER, { ...ROUTE, presentIn: 'row-mgr2' });
    routed.sessions.changed();
    await flush();

    expect(routed.held.get(WORKER)).toEqual([
      {
        roundId,
        presentIn: 'row-mgr2',
        stop: 'before-user',
        heading: 'Pick a name',
        handedOffTurn: 1,
      },
    ]);
    expect(
      routed.sent
        .filter(({ sessionId }) => sessionId === 'row-mgr2')
        .map(({ into }) => into),
    ).toEqual([true]);
    expect(shownIn(routed)).toEqual([]);
    await routed.harness.stop();
  });

  // Breaks if a looks check is skipped, runs out of order, or lets a fail
  // with send-backs left reach the user; if send_back_round sends back a
  // round with no look, no fail or every fail spent; if answer_round answers
  // a look round; or if a refused call ends the round or writes the store.
  it.each([
    {
      case: 'pass_round, an index past the questions',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [passOf(3)] },
      seeded: 0,
      readRejects: false,
      expected: () => 'looks names question 3, but the round has 2 questions.',
    },
    {
      case: 'pass_round, two defects, the index check first',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(5), passOf(2)] },
      seeded: 0,
      readRejects: false,
      expected: () => 'looks names question 5, but the round has 2 questions.',
    },
    {
      case: 'pass_round, a question with no look',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [passOf(1), passOf(2)] },
      seeded: 0,
      readRejects: false,
      expected: () =>
        'looks names question 2, which is not a look sign-off: send looks entries only for questions with a look field.',
    },
    {
      case: 'pass_round, a question named twice',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [passOf(1), failOf(1)] },
      seeded: 0,
      readRejects: false,
      expected: () => 'looks names question 1 twice.',
    },
    {
      case: 'pass_round, a fail with no checklist',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(1, [])] },
      seeded: 0,
      readRejects: false,
      expected: () =>
        'looks entry for question 1 is a fail with no checklist: list each defect the critic found.',
    },
    {
      case: 'pass_round, regions blank once REGIONS: is gone',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [{ ...passOf(1), regions: ' REGIONS:  \n' }] },
      seeded: 0,
      readRejects: false,
      expected: () =>
        "looks entry for question 1 has no regions: send the critic's REGIONS line.",
    },
    {
      case: 'pass_round, no looks for a look round',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: {},
      seeded: 0,
      readRejects: false,
      expected: () =>
        'looks has no entry for question 1 "Shop popup", a look sign-off: send one entry per look question with the critic\'s verdict.',
    },
    {
      case: 'pass_round, a fail with no send-back used',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(1)] },
      seeded: 0,
      readRejects: false,
      expected: (roundId: string) =>
        `Question 1 "Shop popup" failed the look critic with 0 of 2 send-backs used: call send_back_round with round_id ${roundId} so the asking agent fixes it before the user sees it.`,
    },
    {
      case: 'pass_round, a fail with one send-back used',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(1)] },
      seeded: 1,
      readRejects: false,
      expected: (roundId: string) =>
        `Question 1 "Shop popup" failed the look critic with 1 of 2 send-backs used: call send_back_round with round_id ${roundId} so the asking agent fixes it before the user sees it.`,
    },
    {
      case: 'pass_round, a malformed looks entry',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [{ index: 1, verdict: 'maybe', regions: 'x' }] },
      seeded: 0,
      readRejects: false,
      expected: () =>
        'pass_round takes round_id (string), and optional items (list), note (string) and looks (list of {index, verdict, regions, checklist}).',
    },
    {
      case: 'pass_round, the store read rejects',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(1)] },
      seeded: 0,
      readRejects: true,
      expected: () =>
        'The look verdicts file could not be read: EACCES: permission denied. Call pass_round again.',
    },
    {
      case: 'send_back_round, a round with no look',
      tool: 'send_back_round',
      round: FIRST_ROUND_ARGS,
      args: { looks: [failOf(1)] },
      seeded: 0,
      readRejects: false,
      expected: (roundId: string) =>
        `Round ${roundId} holds no look sign-off, so there is nothing to send back: call pass_round, or answer_round when you are sure of every item.`,
    },
    {
      case: 'send_back_round, no entry for the first look',
      tool: 'send_back_round',
      round: TWO_LOOKS_ARGS,
      args: { looks: [failOf(2)] },
      seeded: 0,
      readRejects: false,
      expected: () =>
        'looks has no entry for question 1 "Shop popup", a look sign-off: send one entry per look question with the critic\'s verdict.',
    },
    {
      case: 'send_back_round, no fail entry',
      tool: 'send_back_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [passOf(1)] },
      seeded: 0,
      readRejects: false,
      expected: () =>
        'send_back_round needs at least one fail verdict in looks; for a round whose looks all pass, call pass_round.',
    },
    {
      case: 'send_back_round, the failing look at the cap',
      tool: 'send_back_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(1)] },
      seeded: 2,
      readRejects: false,
      expected: (roundId: string) =>
        `Every failing look in round ${roundId} has used its 2 send-backs: call pass_round with the fail verdicts, and the user judges the look with the critic's checklist.`,
    },
    {
      case: 'send_back_round, the store read rejects',
      tool: 'send_back_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(1)] },
      seeded: 0,
      readRejects: true,
      expected: () =>
        'The look verdicts file could not be read: EACCES: permission denied. Call send_back_round again.',
    },
    {
      case: 'send_back_round, no looks',
      tool: 'send_back_round',
      round: LOOK_ROUND_ARGS,
      args: {},
      seeded: 0,
      readRejects: false,
      expected: () =>
        'send_back_round takes round_id (string), looks (a list of {index, verdict, regions, checklist}, one per look question) and optional note (string).',
    },
    {
      case: 'answer_round, a look round answered whole',
      tool: 'answer_round',
      round: LOOK_ROUND_ARGS,
      args: {
        answers: [
          { kind: 'question', index: 1, entry: { choice: 1 } },
          { kind: 'question', index: 2, entry: { choice: 1 } },
        ],
      },
      seeded: 0,
      readRejects: false,
      expected: (roundId: string) =>
        `Round ${roundId} holds a look sign-off (question 1 "Shop popup"), which only the user may answer: run the look critic, then call pass_round or send_back_round with its verdict in looks.`,
    },
  ])(
    'lookRound_Refusals: $case',
    async ({ tool, round, args, seeded, readRejects, expected }) => {
      const routed = startRouted();
      const seeds = Array.from({ length: seeded }, () =>
        sendBackLine('Shop popup'),
      );
      await seedVerdicts(routed, seeds);
      const asked = callAskRound(routed.worker, round);
      await flush();
      const roundId = heldRoundId(routed);
      const failing = readRejects ? failVerdictsFile(routed, 'read') : null;

      const result = await callTool(routed.presenter, tool, {
        round_id: roundId,
        ...args,
      });
      await flush();
      failing?.mockRestore();

      expect(result).toEqual(errorResult(expected(roundId)));
      expect(heldRoundId(routed)).toBe(roundId);
      expect(shownIn(routed)).toEqual([]);
      expect(asked.settled()).toBe(false);
      expect(await storedVerdicts(routed)).toEqual(seeds);
      await routed.harness.stop();
    },
  );

  // Breaks if the rework drops a field, takes a non-reference image, keeps a
  // blank note, miscounts send-backs, shows the round, or stores the wrong
  // line or time.
  it('sendBackRound_FailLeft_ReturnsReworkToTheWorker', async () => {
    const routed = startRouted();
    const asked = callAskRound(routed.worker, LOOK_ROUND_ARGS);
    await flush();
    const roundId = heldRoundId(routed);
    routed.harness.advance(2500);

    const result = await callTool(routed.presenter, 'send_back_round', {
      round_id: roundId,
      looks: [failOf(1)],
      note: "  Keep the mock's colours. ",
    });
    const payload = payloadOf(await asked.result);

    expect(result).toEqual(
      textResult(
        `Round ${roundId} went back to "row-w title" unanswered with 1 look to fix; the user saw nothing. Send-backs used: 1 of 2. Its next form comes back to you for review.`,
      ),
    );
    expect({
      outcome: payload.outcome,
      rework: payload.rework,
      next: payload.next,
    }).toEqual({
      outcome: 'rework',
      rework: {
        items: [
          {
            index: 1,
            title: 'Shop popup',
            checklist: ['Title clipped'],
            references: ['/refs/shop.png'],
          },
        ],
        note: "Keep the mock's colours.",
        send_backs: { used: 1, of: 2 },
      },
      next: 'Fix each item in rework against its checklist and reference images, render it again, then send the form again with ask_round. If this came back from ask_round for a form you had just sent, that form was not opened: send it again too.',
    });
    expect(shownIn(routed)).toEqual([]);
    expect(await storedVerdicts(routed)).toEqual([
      {
        at: 2.5,
        round: roundId,
        worker: 'row-w title',
        worker_row: WORKER,
        look: 'Shop popup',
        verdict: 'fail',
        regions: 'REGIONS: title bar',
        action: 'send_back',
      },
    ]);
    await routed.harness.stop();
  });

  // Breaks if a spent look's fail is refused, the verdict line or its
  // checklist is dropped or misworded, a line break in regions survives, the
  // saved args take the verdict, or the pass is not stored.
  it('passRound_SendBacksSpent_ShowsTheFailVerdictUnderTheRationale', async () => {
    const routed = startRouted();
    const seeds = [sendBackLine('Shop popup'), sendBackLine('Shop popup')];
    await seedVerdicts(routed, seeds);
    callAskRound(routed.worker, LOOK_ROUND_ARGS);
    await flush();
    const roundId = heldRoundId(routed);
    const fail = {
      index: 1,
      verdict: 'fail',
      regions: 'REGIONS: title bar,\n  footer',
      checklist: ['Title clipped', 'Footer misaligned'],
    };

    const result = await callTool(routed.presenter, 'pass_round', {
      round_id: roundId,
      looks: [fail],
    });
    await flush();

    expect(result).toEqual(textResult(shownText(roundId)));
    expect(shownLookQuestion(routed).rationale).toBe(
      'It matches the mock.\n\n**Look critic:** fail after 2 send-backs — title bar, footer\n- Title clipped\n- Footer misaligned',
    );
    const saved = await savedRound(routed, roundId);
    expect(
      (saved.args as { questions: Question[] }).questions[0]?.rationale,
    ).toBe('It matches the mock.');
    expect((await storedVerdicts(routed)).slice(seeds.length)).toEqual([
      expect.objectContaining({
        look: 'Shop popup',
        verdict: 'fail',
        regions: 'REGIONS: title bar,\n  footer',
        action: 'pass',
      }),
    ]);
    await routed.harness.stop();
  });

  // Breaks if a pass keeps REGIONS:, shows a pass's checklist, or stores
  // regions changed.
  it('passRound_LookPass_AddsThePassLineAndStoresIt', async () => {
    const routed = startRouted();
    callAskRound(routed.worker, LOOK_ROUND_ARGS);
    await flush();
    const roundId = heldRoundId(routed);

    const result = await callTool(routed.presenter, 'pass_round', {
      round_id: roundId,
      looks: [{ ...passOf(1), checklist: ['A note on a pass'] }],
    });
    await flush();

    expect(result).toEqual(textResult(shownText(roundId)));
    expect(shownLookQuestion(routed).rationale).toBe(
      'It matches the mock.\n\n**Look critic:** pass — whole popup',
    );
    expect(await storedVerdicts(routed)).toEqual([
      expect.objectContaining({
        round: roundId,
        look: 'Shop popup',
        verdict: 'pass',
        regions: 'REGIONS: whole popup',
        action: 'pass',
      }),
    ]);
    await routed.harness.stop();
  });

  // Breaks if a mixed form refuses the look below the cap, drops the spent
  // look from the rework or the store, reads used past the cap, or the next
  // round refuses the spent look's fail.
  it('sendBackRound_MixedForm_GoesBackWholeAtTwoOfTwo', async () => {
    const routed = startRouted();
    const seeds = [sendBackLine('Shop popup'), sendBackLine('Shop popup')];
    await seedVerdicts(routed, seeds);
    const asked = callAskRound(routed.worker, TWO_LOOKS_ARGS);
    await flush();
    const roundId = heldRoundId(routed);

    const result = await callTool(routed.presenter, 'send_back_round', {
      round_id: roundId,
      looks: [failOf(2, ['Banner cut off']), failOf(1)],
    });

    expect(result).toEqual(
      textResult(
        `Round ${roundId} went back to "row-w title" unanswered with 2 looks to fix; the user saw nothing. Send-backs used: 2 of 2. Its next form comes back to you for review.`,
      ),
    );
    expect(payloadOf(await asked.result).rework).toEqual({
      items: [
        {
          index: 1,
          title: 'Shop popup',
          checklist: ['Title clipped'],
          references: ['/refs/shop.png'],
        },
        {
          index: 2,
          title: 'Shop banner',
          checklist: ['Banner cut off'],
          references: ['/refs/shop.png'],
        },
      ],
      note: null,
      send_backs: { used: 2, of: 2 },
    });
    expect((await storedVerdicts(routed)).slice(seeds.length)).toEqual([
      expect.objectContaining({
        look: 'Shop popup',
        verdict: 'fail',
        action: 'send_back',
      }),
      expect.objectContaining({
        look: 'Shop banner',
        verdict: 'fail',
        action: 'send_back',
      }),
    ]);

    callAskRound(routed.worker, TWO_LOOKS_ARGS);
    await flush();
    const nextId = heldRoundId(routed);
    const passed = await callTool(routed.presenter, 'pass_round', {
      round_id: nextId,
      looks: [failOf(1), passOf(2)],
    });
    await flush();

    expect(passed).toEqual(textResult(shownText(nextId)));
    expect(shownIn(routed)).toEqual([PRESENTER]);
    await routed.harness.stop();
  });

  // Breaks if a failed store write fails the call, loses the sentence, or
  // stops the round moving on.
  it.each([
    {
      tool: 'pass_round',
      looks: [passOf(1)],
      text: shownText,
      shows: true,
    },
    {
      tool: 'send_back_round',
      looks: [failOf(1)],
      text: (roundId: string) =>
        `Round ${roundId} went back to "row-w title" unanswered with 1 look to fix; the user saw nothing. Send-backs used: 1 of 2. Its next form comes back to you for review.`,
      shows: false,
    },
  ])(
    'reviewTools_AppendRejects_AddsTheNotSavedSentence: $tool',
    async ({ tool, looks, text, shows }) => {
      const routed = startRouted();
      const asked = callAskRound(routed.worker, LOOK_ROUND_ARGS);
      await flush();
      const roundId = heldRoundId(routed);
      failVerdictsFile(routed, 'append');

      const result = await callTool(routed.presenter, tool, {
        round_id: roundId,
        looks,
      });
      await flush();

      expect(result).toEqual(
        textResult(
          `${text(roundId)} The look verdicts were not saved (EACCES: permission denied), so they do not count toward the send-back cap.`,
        ),
      );
      expect(shownIn(routed)).toEqual(shows ? [PRESENTER] : []);
      expect(
        asked.settled() ? payloadOf(await asked.result).outcome : null,
      ).toBe(shows ? null : 'rework');
      await routed.harness.stop();
    },
  );

  // Breaks if the verdict line goes before the reviewer's changed rationale,
  // or the changed rationale is lost.
  it('passRound_ItemsAndLooks_VerdictFollowsTheChangedRationale', async () => {
    const routed = startRouted();
    callAskRound(routed.worker, LOOK_ROUND_ARGS);
    await flush();
    const roundId = heldRoundId(routed);

    await callTool(routed.presenter, 'pass_round', {
      round_id: roundId,
      items: [
        {
          kind: 'question',
          index: 1,
          recommend: 2,
          rationale: 'The title clips at small widths.',
        },
      ],
      looks: [passOf(1)],
    });
    await flush();

    const question = shownLookQuestion(routed);
    expect({
      recommend: question.recommend,
      rationale: question.rationale,
    }).toEqual({
      recommend: 2,
      rationale:
        'The title clips at small widths.\n\n**Look critic:** pass — whole popup',
    });
    await routed.harness.stop();
  });

  // Breaks if a review tool acts on a hold that moved to another presenter
  // while it read the store.
  it.each([
    { tool: 'pass_round', seededSendBacks: 2 },
    { tool: 'send_back_round', seededSendBacks: 0 },
  ])(
    'reviewTools_HoldMovesDuringTheRead_RefusesAndWritesNothing: $tool',
    async ({ tool, seededSendBacks }) => {
      const routed = startRouted();
      routed.chatRows.set('row-mgr2', chatRow('row-mgr2', true));
      const seeds = Array.from({ length: seededSendBacks }, () =>
        sendBackLine('Shop popup'),
      );
      await seedVerdicts(routed, seeds);
      const asked = callAskRound(routed.worker, LOOK_ROUND_ARGS);
      await flush();
      const roundId = heldRoundId(routed);
      const gate = Promise.withResolvers<void>();
      const read = routed.harness.files.read;
      vi.spyOn(routed.harness.files, 'read').mockImplementation(
        async (path) => {
          if (path === VERDICTS_PATH) {
            await gate.promise;
          }
          return read(path);
        },
      );

      const result = callTool(routed.presenter, tool, {
        round_id: roundId,
        looks: [failOf(1)],
      });
      await flush();
      routed.sessions.routes.set(WORKER, { ...ROUTE, presentIn: 'row-mgr2' });
      routed.sessions.changed();
      await flush();
      gate.resolve();

      expect(await result).toEqual(
        errorResult(`Round ${roundId} is held for another session's review.`),
      );
      expect(heldRoundId(routed)).toBe(roundId);
      expect(shownIn(routed)).toEqual([]);
      expect(asked.settled()).toBe(false);
      vi.restoreAllMocks();
      expect((await storedVerdicts(routed)).slice(seeds.length)).toEqual([]);
      await routed.harness.stop();
    },
  );
});

describe('forms layouts registration', () => {
  it('writeLands_ThenDispose_RegistersThenDisposesIt', async () => {
    const { land, layouts, events } = registrationSetup();

    land();
    await flush();
    await layouts.dispose();

    expect(events).toEqual(['registered', 'disposed']);
  });

  it('disposeBeforeTheWriteLands_RegistersNothing', async () => {
    const { land, layouts, events } = registrationSetup();

    const disposed = layouts.dispose();
    land();
    await disposed;

    expect(events).toEqual([]);
  });

  it.each([
    {
      case: 'the register throws',
      setup: () => registrationSetup(new Error('bad types')),
      settle: (setup: ReturnType<typeof registrationSetup>) => setup.land(),
      reason: 'bad types',
    },
    {
      case: 'the write fails',
      setup: () => registrationSetup(),
      settle: (setup: ReturnType<typeof registrationSetup>) =>
        setup.fail(new Error('disk full')),
      reason: 'disk full',
    },
  ])('logsAndDisposeSettles when $case', async ({ setup, settle, reason }) => {
    const subject = setup();

    settle(subject);
    await flush();

    expect(subject.logLines).toEqual([expect.stringContaining(reason)]);
    await expect(subject.layouts.dispose()).resolves.toBeUndefined();
  });
});

// A presenter that records the ids of the forms it shows and closes.
function recordingPresenter() {
  const shownIds: string[] = [];
  const closedIds: string[] = [];
  const presenter: AgentFormPresenter<string, string> = {
    show: (form) => shownIds.push(form.formId),
    close: (formId) => closedIds.push(formId),
  };
  return { presenter, shownIds, closedIds };
}

const NO_LISTENER: AgentFormListener<string> = {
  draft: () => Promise.resolve(),
  finish: () => undefined,
  cancel: () => undefined,
};

function formOf(sessionId: string, formId: string) {
  return {
    formId,
    sessionId,
    ownerSessionId: sessionId,
    label: 'label',
    ownerLabel: 'label',
    form: 'form',
    draft: null,
  };
}

describe('withShownWaits', () => {
  it.each([
    {
      case: 'a form of the session shows',
      shows: 'a',
      aborts: false,
      settles: true,
    },
    {
      case: 'only another session shows',
      shows: 'b',
      aborts: false,
      settles: false,
    },
    {
      case: 'the wait aborted before the show',
      shows: 'a',
      aborts: true,
      settles: false,
    },
  ])(
    'shownSettles_Is_$settles when $case',
    async ({ shows, aborts, settles }) => {
      const waits = withShownWaits(recordingPresenter().presenter);
      const abort = new AbortController();
      let didSettle = false;
      void waits.shown('a', abort.signal).then(() => {
        didSettle = true;
      });

      if (aborts) {
        abort.abort();
      }
      waits.presenter.show(formOf(shows, 'f1'), NO_LISTENER);
      await flush();

      expect(didSettle).toBe(settles);
    },
  );

  it('show_ForwardsToThePresenter', () => {
    const { presenter, shownIds } = recordingPresenter();

    withShownWaits(presenter).presenter.show(formOf('a', 'f1'), NO_LISTENER);

    expect(shownIds).toEqual(['f1']);
  });

  it('close_ForwardsToThePresenter', () => {
    const { presenter, closedIds } = recordingPresenter();

    withShownWaits(presenter).presenter.close('f1');

    expect(closedIds).toEqual(['f1']);
  });
});
