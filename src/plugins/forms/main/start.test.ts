import { describe, expect, it, vi } from 'vitest';
import type {
  AgentFormListener,
  AgentFormPresenter,
  PresentedAgentForm,
} from '../../../contracts/agent-forms';
import type { Disposable, Registrations } from '../../../contracts/disposable';
import { readIfPresent } from '../../../contracts/files';
import type { MainPart } from '../../../contracts/plugin';
import type { PresenterRoute } from '../../../contracts/presenter-route';
import { appNoteBlock } from '../../../shared/app-note';
import { escapeRegExp } from '../../../shared/escape-reg-exp';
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
  fakeMailbox,
  fakeSessions,
  previewSessions,
  SUBMITTED,
  toolSessionsFake,
} from '../../agent-form-fakes.test-support';
import { chatSessionSlot } from '../../chat/contract';
import type {
  ReceiptState,
  SendRequest,
  SendResult,
} from '../../mailbox/contract';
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
  type FormNote,
  formsConfirmsSlot,
  FORM_SEND_BACKS_FILE,
  formsHeldSlot,
  type FormsMainExports,
  LOOK_VERDICTS_FILE,
  type Question,
  type Round,
  SAVED_ROUNDS_FOLDER,
} from '../contract';
import { findingOrigins } from '../finding-origins';
import type { formsManifest } from '../manifest';
import { memoryReview } from './kinds/memory-review/memory-review.test-support';
import { POLL, pollKind } from './kinds/poll-kind.test-support';
import { REVIEWER_FILLED_BODY_KEY } from './round';
import {
  addDriveActions,
  formsMainPart,
  registerLayoutsAfter,
  withShownWaits,
} from './start';

describe('forms drive actions', () => {
  // The open tool's result for a round it returned at once, still open.
  const OPEN_RESULT = {
    content: [{ type: 'text' as const, text: 'open' }],
    structuredContent: { outcome: 'open' },
  };
  // The open tool's result handing back an earlier round's answers.
  const HANDED_BACK_RESULT = {
    content: [{ type: 'text' as const, text: 'earlier' }],
    structuredContent: { outcome: 'submitted', earlier_heading: 'Earlier' },
  };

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
    await flush();

    expect(await drive.run('answers', { sessionId: 's' })).toEqual(SUBMITTED);
    await expect(drive.run('answers', {})).rejects.toThrow('sessionId');
  });

  // Breaks if a round the app returned at once reads as answered, or its
  // answers never reach `answers` once the user finishes it.
  it('answers sends a round opened at once again until the user finishes it', async () => {
    const drive = fakeDriveHost();
    const sessions = fakeSessions();
    addDriveActions(drive.host, sessions, fakeEndedEvent().on);
    const round = { heading: 'H', questions: [] };
    await drive.run('openRound', { sessionId: 's', round });
    sessions.answers[0]?.(OPEN_RESULT);
    await flush();
    const answerWith = async (result: typeof SUBMITTED) => {
      const reading = drive.run('answers', { sessionId: 's' });
      await flush();
      sessions.answers.at(-1)?.(result);
      return reading;
    };

    expect(await answerWith(OPEN_RESULT)).toEqual({ pending: true });
    expect(await answerWith(SUBMITTED)).toEqual(SUBMITTED);
    expect(await drive.run('answers', { sessionId: 's' })).toEqual(SUBMITTED);
    expect(sessions.calls).toEqual([
      ['ask_round', round],
      ['ask_round', round],
      ['ask_round', round],
    ]);
  });

  // Breaks if the drive reports an earlier round's handed-back answers as its
  // own round's, or leaves its own round unopened after a hand-back.
  it.each([
    {
      case: 'on the open call',
      results: [HANDED_BACK_RESULT, OPEN_RESULT, SUBMITTED],
    },
    {
      case: 'on a re-send',
      results: [OPEN_RESULT, HANDED_BACK_RESULT, SUBMITTED],
    },
  ])(
    'a hand-back sends the round again and answers reports only its own: $case',
    async ({ results }) => {
      const drive = fakeDriveHost();
      const sessions = fakeSessions();
      addDriveActions(drive.host, sessions, fakeEndedEvent().on);
      const round = { heading: 'H', questions: [] };
      await drive.run('openRound', { sessionId: 's', round });
      let reading: Promise<unknown> | null = null;
      for (const [index, result] of results.entries()) {
        await flush();
        sessions.answers[index]?.(result);
        await flush();
        if (result === OPEN_RESULT) {
          reading = drive.run('answers', { sessionId: 's' });
        }
      }

      expect(await reading).toEqual(SUBMITTED);
      expect(sessions.calls).toEqual(results.map(() => ['ask_round', round]));
    },
  );

  // Breaks if two answers reads in flight each send the round again, so the
  // later one opens a duplicate once the first returned the user's answers.
  it('answers reads in flight share one re-send of a round opened at once', async () => {
    const drive = fakeDriveHost();
    const sessions = fakeSessions();
    addDriveActions(drive.host, sessions, fakeEndedEvent().on);
    await drive.run('openRound', { sessionId: 's' });
    sessions.answers[0]?.(OPEN_RESULT);
    await flush();

    const reads = [
      drive.run('answers', { sessionId: 's' }),
      drive.run('answers', { sessionId: 's' }),
    ];
    await flush();
    sessions.answers[1]?.(SUBMITTED);

    expect(await Promise.all(reads)).toEqual([SUBMITTED, SUBMITTED]);
    expect(sessions.calls).toHaveLength(2);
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
    dependencies: [chat, fakeMailbox(), sessions.dependency],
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
};

// The confirm round's one question answered Deny.
const DENY_BODY: FormBody = {
  ...ALLOW_BODY,
  answers: ALLOW_BODY.answers.map((answer) => ({ ...answer, choice: 2 })),
};

// A question with no research, which a routed worker's round must not send
// unless it is a look or approves question.
const NAME_QUESTION = {
  title: 'Name',
  summary: 'Which name the file takes.',
  context: 'Two names fit.',
  choices: ['notes.md', 'log.md'],
  recommend: 1,
  rationale: 'It says what the file holds.',
};

// An agent round of one question, opened ahead of a confirm.
const FIRST_ROUND_ARGS = {
  heading: 'Pick a name',
  overview: 'The file needs a name.',
  questions: [
    {
      ...NAME_QUESTION,
      research: {
        findings: [],
        searches: ['file naming'],
        forked: 'No decision names the file.',
      },
    },
  ],
};

async function saveSubmittedRound(
  harness: ReturnType<typeof startWithToolSessions>['harness'],
  id: string,
  hostSessionId: string,
  fields: Record<string, unknown> = {},
): Promise<void> {
  await harness.files.write(
    posixPaths.join('/home/user', SAVED_ROUNDS_FOLDER, `${id}.json`),
    JSON.stringify({
      id,
      fingerprint: `fp-${id}`,
      session_id: hostSessionId,
      args: APPROVES_ARGS,
      body: ALLOW_BODY,
      outcome: 'submitted',
      ...fields,
    }),
  );
}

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
      dependencies: [fakeChat(), fakeMailbox()],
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
      startMainPart(formsMainPart, {
        dependencies: [fakeChat(), fakeMailbox(), refusing],
      }),
    ).toThrow('tools refused');
    expect(findingOrigins.list()).toEqual([]);
  });

  it("stop ends the open preview's session", async () => {
    const sessions = previewSessions();
    const harness = startMainPart(formsMainPart, {
      dependencies: [fakeChat(), fakeMailbox(), sessions.dependency],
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
      dependencies: [fakeChat(), fakeMailbox(), sessions.dependency],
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
                "The app is closed, so no form was shown. Take each item's recommended pick.",
              ),
              replay: false,
            },
          },
          turnRoles: {
            ask_round: 'waitsOnUser',
            collect_last_round: 'waitsOnUser',
          },
          reachesUser: ['ask_round'],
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
          reachesUser: ['pass_round'],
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
      dependencies: [fakeChat(), fakeMailbox()],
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
    expect([...released].toSorted()).toEqual(
      shown.map(({ sessionId }) => sessionId).toSorted(),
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
      dependencies: [fakeChat(), fakeMailbox()],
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
      dependencies: [fakeChat(), fakeMailbox()],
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
        fakeMailbox(),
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

  // Breaks if a round of a session chat owns waits, a round of any other
  // session returns before its answers, or a confirm returns at once.
  it.each([
    {
      case: 'a session chat owns',
      profile: 'claude',
      ask: 'agent',
      opens: true,
    },
    {
      case: 'a session chat does not own',
      profile: null,
      ask: 'agent',
      opens: false,
    },
    {
      case: 'a confirm in a session chat owns',
      profile: 'claude',
      ask: 'confirm',
      opens: false,
    },
  ] as const)(
    'askRound_SessionTheAppCanWake_ReturnsAtOnce: $case',
    async ({ profile, ask, opens }) => {
      const { harness, sessions, forms } = startWithToolSessions(
        fakeChat(undefined, { profileOf: () => profile }),
      );
      const toolSession = sessions.connect('app-a');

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

  // Breaks if the lookup skips the load wait, matches on the form id alone or
  // the present host id alone, or answers for a row that is not live.
  it.each([
    { case: "the row's form", rowId: 'app-a', roundId: 'own', isFound: true },
    {
      case: 'its form of a past conversation',
      rowId: 'app-a',
      roundId: 'past',
      isFound: true,
    },
    {
      case: "another row's form",
      rowId: 'app-a',
      roundId: 'other',
      isFound: false,
    },
    { case: 'an unknown form', rowId: 'app-a', roundId: 'f9', isFound: false },
    { case: 'a row not live', rowId: 'app-z', roundId: 'gone', isFound: false },
  ])(
    'approvedActions_FindsTheRowsForm: $case',
    async ({ rowId, roundId, isFound }) => {
      const { harness, sessions } = startWithToolSessions();
      sessions.connect('app-a', { pastSessionIds: ['host-before'] });
      sessions.connect('app-b');
      const hostIdByRound = {
        own: 'host-app-a',
        past: 'host-before',
        other: 'host-app-b',
        gone: 'host-app-z',
      };
      for (const [id, hostId] of Object.entries(hostIdByRound)) {
        await saveSubmittedRound(harness, id, hostId);
      }
      await harness.restart();
      const forms = harness
        .started()
        .exports?.(createRegistrations()) as FormsMainExports;

      await expect(forms.approvedActions(rowId, roundId)).resolves.toEqual(
        isFound ? ['push main'] : null,
      );
      await harness.stop();
    },
  );

  // Breaks if either lookup answers before chat's restore has opened the row.
  it('approvedActionsAndFormsOf_BeforeTheRestore_WaitForTheRow', async () => {
    const restored = Promise.withResolvers<void>();
    const { harness, sessions, forms } = startWithToolSessions(
      fakeChat(undefined, { restored: restored.promise }),
    );
    await saveSubmittedRound(harness, 'own', 'host-app-a');
    const actions = forms.approvedActions('app-a', 'own');
    const listed = forms.formsOf('app-a');
    await flush();

    sessions.connect('app-a');
    restored.resolve();

    await expect(actions).resolves.toEqual(['push main']);
    expect((await listed).map(({ roundId }) => roundId)).toEqual(['own']);
    await harness.stop();
  });

  // Breaks if a state reads as another, a form a reply has carried or the app
  // answered is listed, the order is not by `created`, or a kind's titles are
  // left out or out of kind order.
  it('formsOf_Row_ListsItsRounds', async () => {
    const routed = startRouted();
    const forms = routed.harness
      .started()
      .exports?.(createRegistrations()) as FormsMainExports;
    callAskRound(routed.worker);
    await flush();
    const mixedArgs = {
      heading: 'Mixed round',
      overview: 'One of each kind.',
      questions: TWO_QUESTIONS_ARGS.questions,
      memory_reviews: [memoryReview()],
      findings: [FINDING_ARGS],
    };
    const saved = [
      { id: 'finished', created: -100, outcome: 'submitted' },
      { id: 'open', created: -300, outcome: 'open', args: mixedArgs },
      { id: 'cancelled', created: -200, outcome: 'cancelled' },
      { id: 'returned', created: -50, outcome: 'submitted', returned: true },
      { id: 'auto', created: -40, outcome: 'submitted', auto_answered: true },
    ];
    for (const { id, ...fields } of saved) {
      await saveSubmittedRound(routed.harness, id, `host-${WORKER}`, fields);
    }
    await flush();

    const listed = await forms.formsOf(WORKER);

    expect(listed).toEqual([
      {
        roundId: 'open',
        heading: 'Mixed round',
        state: 'open',
        questions: ['Stale cache', 'Ask before every push', 'Name', 'Folder'],
      },
      {
        roundId: 'cancelled',
        heading: 'Pick a name',
        state: 'finished',
        questions: ['Name'],
      },
      {
        roundId: 'finished',
        heading: 'Pick a name',
        state: 'finished',
        questions: ['Name'],
      },
      {
        roundId: heldRoundId(routed),
        heading: 'Pick a name',
        state: 'held',
        questions: ['Name'],
      },
    ]);
    await expect(forms.formsOf('row-gone')).resolves.toEqual([]);
    await routed.harness.stop();
  });

  // Breaks if args an older version saved hide the form or reject the list.
  it.each([
    {
      case: 'a heading over a malformed list',
      args: { heading: 'Old round', questions: 'many' },
      heading: 'Old round',
    },
    { case: 'no round at all', args: 'not a round', heading: '' },
  ])(
    'formsOf_ArgsDoNotParse_ListsWithNoQuestions: $case',
    async ({ args, heading }) => {
      const { harness, sessions, forms } = startWithToolSessions();
      sessions.connect('app-a');
      await saveSubmittedRound(harness, 'old', 'host-app-a', { args });
      await flush();

      await expect(forms.formsOf('app-a')).resolves.toEqual([
        { roundId: 'old', heading, state: 'finished', questions: [] },
      ]);
      await harness.stop();
    },
  );

  // Breaks if a payload loses its round_id, collect by round_id returns
  // another form, or the more-finished count is off.
  it('askRound_SessionTheAppCanWake_OpensAtOnceAndCollectsByRoundId', async () => {
    const { harness, sessions } = startWithToolSessions(
      fakeChat(undefined, { profileOf: () => 'claude' }),
    );
    const toolSession = sessions.connect('app-a');
    const second = {
      ...FIRST_ROUND_ARGS,
      heading: 'Pick a folder',
      questions: [
        { ...FIRST_ROUND_ARGS.questions[0], choices: ['docs', 'notes'] },
      ],
    };

    const opened = [
      payloadOf(await callTool(toolSession, 'ask_round', FIRST_ROUND_ARGS)),
      payloadOf(await callTool(toolSession, 'ask_round', second)),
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
    await harness.stop();
  });

  // Breaks if a call reaches the service before chat's restore settles, when
  // canWake would read a chat row not yet restored and the call would wait.
  it('askRound_ChatRestorePending_WaitsThenOpensAtOnce', async () => {
    let restore: () => void = () => undefined;
    const restored = new Promise<void>((resolve) => {
      restore = resolve;
    });
    const { harness, sessions } = startWithToolSessions(
      fakeChat(undefined, { profileOf: () => 'claude', restored }),
    );
    const toolSession = sessions.connect('app-a');
    let isReturned = false;
    const asking = callTool(toolSession, 'ask_round', FIRST_ROUND_ARGS).then(
      (result) => {
        isReturned = true;
        return result;
      },
    );
    await flush();
    const beforeRestore = {
      isReturned,
      shown: shownRounds(harness.sent).length,
    };

    restore();

    expect(beforeRestore).toEqual({ isReturned: false, shown: 0 });
    expect(payloadOf(await asking)).toMatchObject({ outcome: 'open' });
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
      dependencies: [fakeChat(), fakeMailbox()],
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
      dependencies: [fakeChat(), fakeMailbox()],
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

// A round whose one question's first choice approves an action; it carries
// no research.
const APPROVES_ARGS = {
  ...FIRST_ROUND_ARGS,
  questions: [
    {
      ...NAME_QUESTION,
      approves: [{ choice: 1, action: 'push main' }],
    },
  ],
};

// A round of one memory review, with research.
const MEMORY_REVIEW_ARGS = {
  heading: 'Review a rule',
  overview: 'A recorded rule may be stale.',
  memory_reviews: [
    memoryReview({ research: FIRST_ROUND_ARGS.questions[0].research }),
  ],
};

// FIRST_ROUND_ARGS with its question's research left out.
const NO_RESEARCH_ARGS = {
  ...FIRST_ROUND_ARGS,
  questions: [NAME_QUESTION],
};

// NO_RESEARCH_ARGS with its question tagged an approval that no choice
// carries in approves.
const APPROVAL_NO_RESEARCH_ARGS = {
  ...FIRST_ROUND_ARGS,
  questions: [{ ...NAME_QUESTION, kind: 'approval' }],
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

// How a review hand-off's send settles, given its request.
type HandOffAnswer = (request: SendRequest) => Promise<SendResult>;

// Message 1 stored, with a receipt of `state` at `turn` for each of `to`.
function sendResultOf(
  to: readonly string[],
  state: ReceiptState,
  turn: number | null,
): SendResult {
  return {
    ok: true,
    id: 1,
    receipts: Promise.resolve(
      to.map((rowId) => ({
        messageId: 1,
        rowId,
        state,
        at: 0,
        turn,
        copy: false,
        reason: null,
      })),
    ),
  };
}

// A hand-off delivered into turn `turn` of each recipient.
function deliveredAt(turn: number): HandOffAnswer {
  return (request) =>
    Promise.resolve(sendResultOf(request.to, 'delivered', turn));
}

interface RoutedSetup {
  // The workers' route over ROUTE; null for none.
  route?: Partial<PresenterRoute> | null;
  running?: boolean;
  // How each review hand-off settles, in send order; delivered at turn 1
  // once they run out.
  handOffs?: readonly HandOffAnswer[];
  profileOf?: (sessionId: string) => string | null;
  settled?: (sessionId: string) => Promise<void>;
  settings?: (typeof formsManifest)['settings'];
  // Registers the poll kind with `answerable: false`, so a round's `polls`
  // are items the user alone answers.
  unansweredPoll?: boolean;
}

// The poll kind as a plugin registers an item kind the user does not answer:
// the registry refuses such a kind with a `status`.
const { status: _status, ...pollWithoutStatus } = pollKind;
const UNANSWERED_POLL_KIND = {
  ...pollWithoutStatus,
  spec: { ...pollKind.spec, answerable: false },
};

// `args` with one poll the user alone answers.
function withPoll<T extends object>(args: T) {
  return { ...args, polls: [POLL] };
}

// Forms over `toolSessionsFake` with the workers `row-w` and `row-w2` routed
// to `row-mgr`, whose chat row runs, and a chat that answers a profile for
// every `row-mgr…` row; `sent` records chat's sends, `requests` the hand-offs
// sent to the mailbox, `held` reads forms' held slot.
function startRouted(setup: RoutedSetup = {}) {
  const routes = new Map<string, PresenterRoute>();
  if (setup.route !== null) {
    routes.set(WORKER, { ...ROUTE, ...setup.route });
    routes.set(WORKER_2, { ...ROUTE, ...setup.route });
  }
  const sessions = toolSessionsFake(routes);
  const sent: { sessionId: string; text: string; into: boolean }[] = [];
  const byUser: boolean[] = [];
  const requests: SendRequest[] = [];
  const handOffs = [...(setup.handOffs ?? [])];
  const harness = startMainPart(formsMainPart, {
    dependencies: [
      fakeChat(undefined, {
        sent,
        byUser,
        settled: setup.settled,
        profileOf:
          setup.profileOf ?? ((id) => (id.startsWith(PRESENTER) ? 'p' : null)),
      }),
      fakeMailbox({
        sent: requests,
        answer: (request) => {
          const [next = deliveredAt(1)] = handOffs.splice(0, 1);
          return next(request);
        },
      }),
      sessions.dependency,
    ],
    ...(setup.settings === undefined ? {} : { settings: setup.settings }),
    services: {
      homeDir: '/home/user',
      alerts: { setOpenCount() {} },
      git: { originRepoName: () => Promise.resolve(null) } as never,
      visualPictures: {
        take: (source) =>
          Promise.resolve({
            whole: new TextEncoder().encode(source),
            parts: [],
          }),
      },
    },
  });
  if (setup.unansweredPoll === true) {
    const exports = harness.started().exports?.(createRegistrations());
    (exports as FormsMainExports).registerKind(UNANSWERED_POLL_KIND);
  }
  const chatRows = harness.state.publish(chatSessionSlot);
  chatRows.set(PRESENTER, chatRow(PRESENTER, setup.running ?? true));
  return {
    harness,
    sessions,
    sent,
    requests,
    byUser,
    chatRows,
    held: harness.state.read(formsHeldSlot, 'test'),
    worker: sessions.connect(WORKER),
    worker2: sessions.connect(WORKER_2),
    presenter: sessions.connect(PRESENTER),
  };
}

// A review hand-off whose send the test settles: taken, with a receipt of
// `state` at `turn` for each recipient, or rejected with an Error.
function lateHandOff() {
  const result = Promise.withResolvers<SendResult>();
  let to: readonly string[] = [];
  const answer: HandOffAnswer = (request) => {
    to = request.to;
    return result.promise;
  };
  const settle = (
    outcome: { state: ReceiptState; turn: number | null } | Error,
  ) => {
    if (outcome instanceof Error) {
      result.reject(outcome);
    } else {
      result.resolve(sendResultOf(to, outcome.state, outcome.turn));
    }
  };
  return { answer, settle };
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
// chat's sends and `requestsBefore` the mailbox's ahead of the submit.
// `submit` swaps in the body the user submits, and the items (researched
// items of `args` by default), note and look critic's reports the pass sends.
async function submitHeldAnswers(
  routed: ReturnType<typeof startRouted>,
  args: ReviewedRoundArgs = FIRST_ROUND_ARGS,
  signal?: AbortSignal,
  owner: string = WORKER,
  submit: {
    body?: FormBody;
    items?: readonly object[];
    note?: string;
    looks?: readonly object[];
  } = {},
) {
  const worker = owner === WORKER_2 ? routed.worker2 : routed.worker;
  const asked = callAskRound(worker, args, signal);
  await flush();
  const roundId = heldRoundId(routed, owner);
  await callTool(routed.presenter, 'pass_round', {
    round_id: roundId,
    items: submit.items ?? researchedItemsOf(args),
    ...(submit.note === undefined ? {} : { note: submit.note }),
    ...(submit.looks === undefined ? {} : { looks: submit.looks }),
  });
  await flush();
  const sentBefore = routed.sent.length;
  const requestsBefore = routed.requests.length;
  routed.harness.invoke(
    'finish',
    shownRounds(routed.harness.sent).at(-1)?.formId,
    { kind: 'submitted', body: submit.body ?? DENY_BODY },
  );
  await flush();
  return { asked, roundId, sentBefore, requestsBefore };
}

// A round no other round of a test shares a fingerprint with.
const LATER_ROUND_ARGS = { ...FIRST_ROUND_ARGS, heading: 'A later round' };

// The worker's finished round `roundId` as a collect reads it from its saved
// file: a later finished round first takes its place in memory.
async function collectFromFile(
  routed: ReturnType<typeof startRouted>,
  roundId: string,
) {
  const later = callAskRound(routed.worker, LATER_ROUND_ARGS);
  await flush();
  await callTool(routed.presenter, 'answer_round', {
    round_id: heldRoundId(routed),
    answers: [
      { kind: 'question', index: 1, entry: { choice: 1 }, research: RESEARCH },
    ],
  });
  await later.result;
  return payloadOf(
    await callTool(routed.worker, 'collect_last_round', { round_id: roundId }),
  );
}

// The kind, recipients and data of each hand-off in `requests`.
function handOffsOf(requests: readonly SendRequest[]) {
  return requests.map(({ kind, to, data }) => ({ kind, to, data }));
}

// The data of a `form-handoff` of the worker's round `roundId` at `stop`.
function handOffData(roundId: string, stop: 'before-user' | 'after-user') {
  return { kind: 'form-handoff', roundId, ownerRowId: WORKER, stop };
}

// What the user's submit of the worker's shown round copies to the presenter.
const ANSWER_COPY = {
  sessionId: PRESENTER,
  text: appNoteBlock(
    'forms',
    'The user answered "row-w title"\'s form "Pick a name": question 1 → 2.',
  ),
  into: false,
};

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

const TITLE_WRONG = 'Title: Wrong — clipped at the right edge';
const BANNER_MISSING = 'Banner: Missing — no banner under the title';
const PASS_REGIONS = 'REGIONS: 1 present, 0 wrong, 0 missing, 0 unknown';

function passOf(index: number) {
  return {
    index,
    report: `VERDICT: pass\n${PASS_REGIONS}\n- Popup: Present — the shop popup\nOVERLAP: none`,
  };
}

// The REGIONS line of a report whose region lines are `lines`.
function failRegions(lines: readonly string[]): string {
  const count = (mark: string) =>
    String(lines.filter((line) => line.includes(`: ${mark} `)).length);
  return `REGIONS: 0 present, ${count('Wrong')} wrong, ${count('Missing')} missing, ${count('Unknown')} unknown`;
}

// A critic report failing on `lines`, each a `<region>: <Mark> — <text>`.
function failOf(index: number, lines: string[] = [TITLE_WRONG]) {
  const regionLines = lines.map((line) => `- ${line}`).join('\n');
  return {
    index,
    report: `Compared the render with the mock.\n\nVERDICT: fail\n${failRegions(lines)}\n${regionLines}\nOVERLAP: none`,
  };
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
    regions: failRegions([TITLE_WRONG]),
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

const FORM_SEND_BACKS_PATH = posixPaths.join(
  '/home/user',
  FORM_SEND_BACKS_FILE,
);

// The lines of the store at `path` once queued writes have landed; [] with no
// store.
async function storedLines(
  routed: ReturnType<typeof startRouted>,
  path: string,
): Promise<unknown[]> {
  await flush();
  const text = await readIfPresent(routed.harness.files, path);
  return text === null
    ? []
    : text
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => JSON.parse(line) as unknown);
}

// Makes `member` reject for the stores at `paths` only.
function failStoreFiles(
  routed: ReturnType<typeof startRouted>,
  member: 'read' | 'append',
  paths: readonly string[],
): { mockRestore(): void } {
  const { files } = routed.harness;
  const denied = () => Promise.reject(new Error('EACCES: permission denied'));
  if (member === 'read') {
    const read = files.read;
    return vi
      .spyOn(files, 'read')
      .mockImplementation((path) =>
        paths.includes(path) ? denied() : read(path),
      );
  }
  const append = files.append;
  return vi
    .spyOn(files, 'append')
    .mockImplementation((path, text) =>
      paths.includes(path) ? denied() : append(path, text),
    );
}

// What a review tool's result adds when the store write at each path fails.
const VERDICTS_NOT_SAVED =
  ' The look verdicts were not saved (EACCES: permission denied), so they do not count toward the send-back cap.';
const SEND_BACK_NOT_SAVED =
  ' The send-back was not saved (EACCES: permission denied), so it does not count toward the cap.';

// A form send-back's refusal for want of a note.
const FORM_NOTE_REFUSAL =
  'A form send-back needs a note naming what to research, settle or re-ask: send note, and items for single items.';

// send_back_round's result once round `roundId` of the worker goes back as a
// form send-back.
function formSentBackText(roundId: string, used: number): string {
  return `Round ${roundId} went back to "row-w title" unanswered with your note; the user saw nothing. Send-backs used: ${used} of 2. Its next form comes back to you for review.`;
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

const PASS_ARGS_REFUSAL =
  "pass_round takes round_id (string), items (list of {kind, index, research, recommend?, rationale?, recommend_action?, settle?}, one per answerable item), and optional note (string) and looks (list of {index, report}, report the look critic's final report whole).";

// A well-formed research entry on a review call's item.
const RESEARCH = {
  searches: ['file naming'],
  findings: [],
  outcome: 'no_hits',
};

// A review call's entry carrying RESEARCH alone for item `index` of `kind`.
function researched(kind: string, index: number) {
  return { kind, index, research: RESEARCH };
}

// An ask_round call, with the items a review reads: its questions and
// findings.
interface ReviewedRoundArgs {
  questions?: readonly object[];
  findings?: readonly unknown[];
  [field: string]: unknown;
}

// One research-only entry per item of `round` that needs research: each
// question with no look, then each finding.
function researchedItemsOf(round: ReviewedRoundArgs) {
  const questions = (round.questions ?? []).flatMap((question, at) =>
    'look' in question ? [] : [researched('question', at + 1)],
  );
  const findings = (round.findings ?? []).map((_, at) =>
    researched('finding', at + 1),
  );
  return [...questions, ...findings];
}

// The items of a pass_round or send_back_round call on LOOK_ROUND_ARGS.
const LOOK_ROUND_ITEMS = researchedItemsOf(LOOK_ROUND_ARGS);

// Question 1, then question 2 "Cache key" and finding 1 "Null check", the
// items a refusal for want of research names.
const CACHE_ROUND_ARGS = {
  ...FIRST_ROUND_ARGS,
  questions: [
    ...FIRST_ROUND_ARGS.questions,
    { ...FIRST_ROUND_ARGS.questions[0], title: 'Cache key' },
  ],
  findings: [{ ...FINDING_ARGS, title: 'Null check' }],
};

const SETTLES_EVERY_ITEM_REFUSAL =
  "Every answerable item would be settled: answer the form with answer_round, each answer's notes holding its cite line.";

// A reviewer's settle of a question to its second choice.
const SETTLE_D58 = {
  choice: 2,
  cite: 'D58',
  reason: 'The user chose this for the same case.',
};

// The repeat question the only probe drawn, on every past blind pick.
const REPEAT_SETTINGS = {
  ...formsMainPart.manifest.settings,
  probeBlindEnabled: false,
  probeFormatEnabled: false,
  probeSettleAuditEnabled: false,
  probeRepeatShare: 1,
};

// Saves a form the worker submitted 20 days before the harness clock's 0 and
// whose answers it received, with a blind first pick on its one question and
// the two notes that make the worker engaged, so a form it opens under
// REPEAT_SETTINGS draws the app's repeat question.
async function seedRepeatSource(
  routed: ReturnType<typeof startRouted>,
): Promise<void> {
  await routed.harness.files.write(
    posixPaths.join('/home/user', SAVED_ROUNDS_FOLDER, 'r-past.json'),
    JSON.stringify({
      id: 'r-past',
      fingerprint: 'fp-past',
      session_id: `host-${WORKER}`,
      created: -20 * 24 * 60 * 60,
      outcome: 'submitted',
      returned: true,
      args: FIRST_ROUND_ARGS,
      body: {
        ...ALLOW_BODY,
        note: 'Keep names short.',
        answers: ALLOW_BODY.answers.map((answer) => ({
          ...answer,
          notes: 'Short wins.',
        })),
      },
      probes: [{ probe: 'blind', index: 0, first_pick: 2, revealed_at: 1 }],
    }),
  );
  await flush();
}

// The worker asks TWO_QUESTIONS_ARGS, the presenter passes it with question 1
// settled by SETTLE_D58, the user submits ALLOW_BODY, which picks choice 1 of
// the one question shown, and the presenter releases the answers.
async function settleAndRelease(routed: ReturnType<typeof startRouted>) {
  const asked = callAskRound(routed.worker, TWO_QUESTIONS_ARGS);
  await flush();
  const roundId = heldRoundId(routed);
  const passed = await callTool(routed.presenter, 'pass_round', {
    round_id: roundId,
    items: [
      { kind: 'question', index: 1, settle: SETTLE_D58, research: RESEARCH },
      researched('question', 2),
    ],
  });
  await flush();
  const shown = shownRounds(routed.harness.sent).at(-1);
  routed.harness.invoke('finish', shown?.formId, {
    kind: 'submitted',
    body: ALLOW_BODY,
  });
  await flush();
  await callTool(routed.presenter, 'release_round', { round_id: roundId });
  return { asked, roundId, passed, shown };
}

// The worker's answers once question 1 is settled by SETTLE_D58 and the user
// picks choice 1 of question 2.
const SETTLED_ANSWERS = [
  expect.objectContaining({
    index: 1,
    status: 'answered',
    choice: 2,
    notes: 'D58',
    settled_by: 'reviewer',
  }),
  expect.objectContaining({ index: 2, status: 'answered', choice: 1 }),
];

// The user's answers to TWO_QUESTIONS_ARGS: question 1 → 2, question 2 left
// blank with `notes`.
function blankSecondBody(notes: string): FormBody {
  return {
    ...DENY_BODY,
    answers: [
      ...DENY_BODY.answers,
      {
        index: 2,
        choice: 0,
        not_applicable: false,
        notes,
        dont_ask: false,
        dont_ask_reason: '',
      },
    ],
  };
}

// A release_round answer for question `index`.
function fillOf(index: number, entry: object = { choice: 1 }, cite = 'D12') {
  return { kind: 'question', index, entry, research: RESEARCH, cite };
}

// TWO_QUESTIONS_ARGS with question 2's first choice approving an action.
const APPROVES_SECOND_ARGS = {
  ...TWO_QUESTIONS_ARGS,
  questions: [
    TWO_QUESTIONS_ARGS.questions[0],
    {
      ...TWO_QUESTIONS_ARGS.questions[1],
      approves: [{ choice: 1, action: 'push main' }],
    },
  ],
};

describe('presenter route', () => {
  it('heldRound_RunningPresenter_SendsHandOffAndShowsNothing', async () => {
    const handOff = lateHandOff();
    const routed = startRouted({ handOffs: [handOff.answer] });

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
    expect(handOffsOf(routed.requests)).toEqual([
      {
        kind: 'form-handoff',
        to: [PRESENTER],
        data: handOffData(roundId, 'before-user'),
      },
    ]);
    expect(routed.requests[0]?.body).toContain(`round ${roundId}`);
    expect(routed.requests[0]?.body).toContain(
      `${HOOK_LINE}\nNext: call pass_round with round_id ${roundId}`,
    );

    handOff.settle({ state: 'delivered', turn: 3 });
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
  // index or a malformed settle, drops the changed recommend, shows a form
  // whose every answerable item it settles, or counts the app's repeat
  // question among them.
  it.each<{
    case: string;
    caller: string;
    round?: object;
    repeatDrawn?: boolean;
    args: (roundId: string) => object;
    expected: (roundId: string) => ToolResult;
    recommend: number | null;
  }>([
    {
      case: 'a caller the round is not held for',
      caller: 'row-other',
      args: (roundId: string) => ({
        round_id: roundId,
        items: [researched('question', 1)],
      }),
      expected: (roundId: string) =>
        errorResult(`Round ${roundId} is held for another session's review.`),
      recommend: null,
    },
    {
      case: 'an unknown round',
      caller: PRESENTER,
      args: () => ({ round_id: 'r-gone', items: [researched('question', 1)] }),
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
        items: [
          researched('question', 1),
          { kind: 'question', index: 2, recommend: 1, research: RESEARCH },
        ],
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
        items: [{ kind: 'question', index: 1.5, research: RESEARCH }],
      }),
      expected: () => errorResult(PASS_ARGS_REFUSAL),
      recommend: null,
    },
    {
      case: 'a malformed settle',
      caller: PRESENTER,
      round: TWO_QUESTIONS_ARGS,
      args: (roundId: string) => ({
        round_id: roundId,
        items: [
          {
            kind: 'question',
            index: 1,
            settle: { ...SETTLE_D58, choice: -1 },
            research: RESEARCH,
          },
          researched('question', 2),
        ],
      }),
      expected: () => errorResult(PASS_ARGS_REFUSAL),
      recommend: null,
    },
    {
      case: 'a settle with no reason',
      caller: PRESENTER,
      round: TWO_QUESTIONS_ARGS,
      args: (roundId: string) => ({
        round_id: roundId,
        items: [
          {
            kind: 'question',
            index: 1,
            settle: { choice: 2, cite: 'D58' },
            research: RESEARCH,
          },
          researched('question', 2),
        ],
      }),
      expected: () => errorResult(PASS_ARGS_REFUSAL),
      recommend: null,
    },
    {
      case: 'a settle whose reason is not a string',
      caller: PRESENTER,
      round: TWO_QUESTIONS_ARGS,
      args: (roundId: string) => ({
        round_id: roundId,
        items: [
          {
            kind: 'question',
            index: 1,
            settle: { ...SETTLE_D58, reason: 7 },
            research: RESEARCH,
          },
          researched('question', 2),
        ],
      }),
      expected: () => errorResult(PASS_ARGS_REFUSAL),
      recommend: null,
    },
    {
      case: 'every item settled',
      caller: PRESENTER,
      args: (roundId: string) => ({
        round_id: roundId,
        items: [
          {
            kind: 'question',
            index: 1,
            settle: SETTLE_D58,
            research: RESEARCH,
          },
        ],
      }),
      expected: () => errorResult(SETTLES_EVERY_ITEM_REFUSAL),
      recommend: null,
    },
    {
      case: 'every sent item settled beside a repeat question',
      caller: PRESENTER,
      round: TWO_QUESTIONS_ARGS,
      repeatDrawn: true,
      args: (roundId: string) => ({
        round_id: roundId,
        items: [
          {
            kind: 'question',
            index: 1,
            settle: SETTLE_D58,
            research: RESEARCH,
          },
          {
            kind: 'question',
            index: 2,
            settle: SETTLE_D58,
            research: RESEARCH,
          },
        ],
      }),
      expected: () => errorResult(SETTLES_EVERY_ITEM_REFUSAL),
      recommend: null,
    },
    {
      case: 'a settle on a look question',
      caller: PRESENTER,
      round: LOOK_ROUND_ARGS,
      args: (roundId: string) => ({
        round_id: roundId,
        items: [
          { kind: 'question', index: 1, settle: SETTLE_D58 },
          ...LOOK_ROUND_ITEMS,
        ],
        looks: [passOf(1)],
      }),
      expected: () =>
        errorResult(
          'Question 1: is a look sign-off, which only the user may answer: pass it with its verdict in looks.',
        ),
      recommend: null,
    },
    {
      case: 'a settle with a recommend',
      caller: PRESENTER,
      round: TWO_QUESTIONS_ARGS,
      args: (roundId: string) => ({
        round_id: roundId,
        items: [
          {
            kind: 'question',
            index: 1,
            recommend: 2,
            settle: SETTLE_D58,
            research: RESEARCH,
          },
          researched('question', 2),
        ],
      }),
      expected: () =>
        errorResult(
          'Question 1: has a settle beside a recommend, rationale or recommend_action: send the settle without them.',
        ),
      recommend: null,
    },
    {
      case: 'a recommend_action on a question',
      caller: PRESENTER,
      args: (roundId: string) => ({
        round_id: roundId,
        items: [
          {
            kind: 'question',
            index: 1,
            recommend_action: 'fix_now',
            research: RESEARCH,
          },
        ],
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
        items: [
          { kind: 'question', index: 1, recommend: 2, research: RESEARCH },
        ],
      }),
      expected: (roundId: string) =>
        textResult(
          `Round ${roundId} is shown to the user in this session. The user's answers come back to you for review before they reach "row-w title"'s waiting call.`,
        ),
      recommend: 2,
    },
  ])(
    'passRound_ $case',
    async ({ caller, round, repeatDrawn, args, expected, recommend }) => {
      const routed = startRouted(
        repeatDrawn === true ? { settings: REPEAT_SETTINGS } : {},
      );
      if (repeatDrawn === true) {
        await seedRepeatSource(routed);
      }
      const callerSession =
        caller === PRESENTER
          ? routed.presenter
          : routed.sessions.connect(caller);
      callAskRound(routed.worker, round);
      await flush();
      const roundId = heldRoundId(routed);

      const result = await callTool(callerSession, 'pass_round', args(roundId));
      await flush();

      expect(result).toEqual(expected(roundId));
      const shown = shownRounds(routed.harness.sent);
      expect(
        shown.map(
          (shownRound) =>
            ((shownRound.form.items.question as Question[])[0] as Question)
              .recommend,
        ),
      ).toEqual(recommend === null ? [] : [recommend]);
      expect(shown.map((shownRound) => shownRound.sessionId)).toEqual(
        recommend === null ? [] : [PRESENTER],
      );
      await routed.harness.stop();
    },
  );

  it.each<{
    case: string;
    items: readonly object[];
    note?: string;
    refused: string | null;
  }>([
    {
      case: 'a rationale',
      items: [
        {
          kind: 'question',
          index: 1,
          rationale: 'R68 says so.',
          research: RESEARCH,
        },
        researched('question', 2),
      ],
      refused: 'items[1].rationale (R68)',
    },
    {
      case: 'the note',
      items: [researched('question', 1), researched('question', 2)],
      note: 'See D48.',
      refused: 'note (D48)',
    },
    {
      case: "a settle's reason",
      items: [
        {
          kind: 'question',
          index: 1,
          settle: { ...SETTLE_D58, reason: 'D48 covers it.' },
          research: RESEARCH,
        },
        researched('question', 2),
      ],
      refused: null,
    },
  ])('passRound_RecordId: $case', async ({ items, note, refused }) => {
    const routed = startRouted();
    callAskRound(routed.worker, TWO_QUESTIONS_ARGS);
    await flush();
    const roundId = heldRoundId(routed);

    const result = await callTool(routed.presenter, 'pass_round', {
      round_id: roundId,
      items,
      ...(note === undefined ? {} : { note }),
    });
    await flush();

    expect(result).toEqual(
      refused === null
        ? textResult(
            `${shownText(roundId)} 1 item settled is left out of the form.`,
          )
        : errorResult(
            expect.stringMatching(
              new RegExp(
                `^sent back ${escapeRegExp(refused)}: .*research, or a settle's cite`,
              ),
            ),
          ),
    );
    expect(shownRounds(routed.harness.sent)).toHaveLength(
      refused === null ? 1 : 0,
    );
    expect(routed.held.get(WORKER)?.length ?? 0).toBe(refused === null ? 0 : 1);
    await routed.harness.stop();
  });

  // Breaks if pass_round drops the items, an item's settle, its research or
  // the note, saves '' for no note, or records the caller's app id in place
  // of its host session id.
  it.each<{ case: string; round?: object; args: object; review: object }>([
    {
      case: 'items and a padded note',
      args: {
        items: [
          {
            kind: 'question',
            index: 1,
            recommend: 2,
            rationale: 'r',
            research: RESEARCH,
          },
        ],
        note: ' check  ',
      },
      review: {
        items: [
          {
            kind: 'question',
            index: 1,
            recommend: 2,
            rationale: 'r',
            research: RESEARCH,
          },
        ],
        answers: null,
        note: 'check',
      },
    },
    {
      case: 'research alone',
      args: { items: [researched('question', 1)] },
      review: {
        items: [researched('question', 1)],
        answers: null,
        note: null,
      },
    },
    {
      case: 'a settle beside its research',
      round: TWO_QUESTIONS_ARGS,
      args: {
        items: [
          {
            kind: 'question',
            index: 1,
            settle: SETTLE_D58,
            research: RESEARCH,
          },
          researched('question', 2),
        ],
      },
      review: {
        items: [
          {
            kind: 'question',
            index: 1,
            settle: SETTLE_D58,
            research: RESEARCH,
          },
          researched('question', 2),
        ],
        answers: null,
        note: null,
      },
    },
  ])('passRound_SavesTheReview: $case', async ({ round, args, review }) => {
    const routed = startRouted();
    callAskRound(routed.worker, round);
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
      items: [
        researched('question', 1),
        { kind: 'question', index: 2, recommend: 1, research: RESEARCH },
      ],
    });

    expect(result.isError).toBe(true);
    expect(await savedRound(routed, roundId)).toMatchObject({
      reviewed_by: null,
      review: null,
    });
    await routed.harness.stop();
  });

  // Breaks if a settled question still shows, the settle puts any item in
  // its place, the tool text miscounts the settle, the worker's answers lose
  // the settled one, its place, its cite or its settled_by, or the saved
  // body drops or reorders it.
  it('passRound_Settle_LeavesItOutAndReturnsTheSettledAnswer', async () => {
    const routed = startRouted();

    const { asked, roundId, passed, shown } = await settleAndRelease(routed);
    const payload = payloadOf(await asked.result);
    const saved = await savedRound(routed, roundId);

    expect(passed).toEqual(
      textResult(
        `${shownText(roundId)} 1 item settled is left out of the form.`,
      ),
    );
    expect(shown?.form.items.question).toEqual([
      expect.objectContaining({ title: 'Folder' }),
    ]);
    expect(shown?.form.items.notice).toBeUndefined();
    expect(payload.answers).toEqual(SETTLED_ANSWERS);
    expect(payload).not.toHaveProperty('notices');
    expect((payload.answers as object[])[0]).not.toHaveProperty('override');
    expect((payload.answers as object[])[1]).not.toHaveProperty('settled_by');
    expect((saved.body as { answers: unknown[] }).answers).toEqual([
      expect.objectContaining({
        index: 1,
        choice: 2,
        notes: 'D58',
        settled_by: 'reviewer',
      }),
      expect.objectContaining({ index: 2, choice: 1 }),
    ]);
    await routed.harness.stop();
  });

  // Breaks if a read of the saved file loses the settle: the answer comes
  // back unsettled, at the wrong place, or without its cite.
  it('passRound_Settle_ReturnedAgainKeepsTheSettle', async () => {
    const routed = startRouted();
    const { asked, roundId } = await settleAndRelease(routed);
    await asked.result;

    const again = await collectFromFile(routed, roundId);

    expect(again).toMatchObject({ outcome: 'submitted', round_id: roundId });
    expect(again.answers).toEqual(SETTLED_ANSWERS);
    await routed.harness.stop();
  });

  // Breaks if a routed worker's question with no research opens, a look or
  // approves question is refused for want of research, the check runs
  // for a worker whose forms no reviewer reads first, or the ask_round rules
  // run ahead of it.
  it.each([
    {
      case: 'reviewed and complete',
      args: FIRST_ROUND_ARGS,
      running: true,
      refused: false,
      shownSessions: [] as string[],
    },
    {
      case: 'a look question with no research',
      args: LOOK_ROUND_ARGS,
      running: true,
      refused: false,
      shownSessions: [] as string[],
    },
    {
      case: 'an approves question with no research',
      args: APPROVES_ARGS,
      running: true,
      refused: false,
      shownSessions: [] as string[],
    },
    {
      case: 'a question with no research',
      args: NO_RESEARCH_ARGS,
      running: true,
      refused: true,
      shownSessions: [] as string[],
    },
    {
      case: 'an approval question with no research',
      args: APPROVAL_NO_RESEARCH_ARGS,
      running: true,
      refused: true,
      shownSessions: [] as string[],
    },
    {
      case: 'a question with no research, presenter stopped',
      args: NO_RESEARCH_ARGS,
      running: false,
      refused: false,
      shownSessions: [PRESENTER],
    },
  ])(
    'askRound_RoutedResearch: $case',
    async ({ args, running, refused, shownSessions }) => {
      const routed = startRouted({ running });

      const asked = callAskRound(routed.worker, args);
      await flush();

      expect(asked.settled()).toBe(refused);
      if (refused) {
        const result = await asked.result;
        expect(result.isError).toBe(true);
        expect(result.content[0]?.text).toContain(
          'needs research on question 1 "Name", since a reviewer reads this form first.',
        );
      }
      const isHeld = !refused && running;
      expect(routed.held.get(WORKER)?.length ?? 0).toBe(isHeld ? 1 : 0);
      expect(shownIn(routed)).toEqual(shownSessions);
      await routed.harness.stop();
    },
  );

  // Breaks if the agents' forms tool skips an ask_round rule, runs the rules
  // only for a reviewed owner, keeps refusing the same approval question sent
  // again, or lets a determined fix through on its second send.
  it.each([
    {
      case: 'an approval without approves, sent back once',
      args: APPROVAL_NO_RESEARCH_ARGS,
      problem:
        'sent back question 1 "Name": no choice carries approves, yet the question is tagged kind approval or a choice names a gated action (push, install, deploy, paid run, schedule or settings).',
      againShown: true,
    },
    {
      case: 'a determined fix, sent back every time',
      args: {
        ...FINDING_ROUND_ARGS,
        findings: [{ ...FINDING_ARGS, choices: [FINDING_ARGS.choices[0]] }],
      },
      problem:
        'sent back finding 1 "Stale cache": a caused or pre_existing finding with one fix_now choice, recommended, is a determined fix, which you apply rather than ask.',
      againShown: false,
    },
    {
      case: 'a record id, sent back every time',
      args: { ...TWO_QUESTIONS_ARGS, overview: 'R68 says so.' },
      problem: 'sent back overview (R68)',
      againShown: false,
    },
  ])('askRound_AskRoundRules: $case', async ({ args, problem, againShown }) => {
    const routed = startRouted({ route: null });

    const refusal = await callAskRound(routed.worker, args).result;
    const again = callAskRound(routed.worker, args);
    await flush();

    expect(refusal.isError).toBe(true);
    expect(refusal.content[0]?.text).toContain(problem);
    expect(again.settled()).toBe(!againShown);
    expect(shownRounds(routed.harness.sent)).toHaveLength(againShown ? 1 : 0);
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
      expected: () =>
        errorResult(
          'release_round takes round_id (string) and optional answers (list of {kind, index, entry, research, cite}).',
        ),
      ownerAnswered: false,
    },
  ])(
    'releaseRound_ $case',
    async ({ caller, args, releasesFirst, expected, ownerAnswered }) => {
      const routed = startRouted();
      const { asked, roundId, sentBefore, requestsBefore } =
        await submitHeldAnswers(routed);
      const handOffs = routed.requests.slice(requestsBefore);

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
      expect(handOffsOf(handOffs)).toEqual([
        {
          kind: 'form-handoff',
          to: [PRESENTER],
          data: handOffData(roundId, 'after-user'),
        },
      ]);
      expect(handOffs[0]?.body).toContain(
        `${AFTER_USER_LINE}\nNext: call release_round with round_id ${roundId}`,
      );
      expect(
        routed.sent
          .slice(sentBefore)
          .filter(({ text }) => text.includes('The user answered "')),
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

  // The review answer a fill of item `index` of `kind` saves.
  function filledAnswer(kind: string, index: number, entry: object) {
    return { kind, index, entry, research: RESEARCH };
  }

  // A release_round fill case: the round, the pass, the user's submit, the
  // fills, and the results, saved review and filled list they give.
  interface FillRow {
    case: string;
    args?: ReviewedRoundArgs;
    items?: object[];
    note?: string;
    body: FormBody;
    answers?: object[];
    results: Record<string, Record<string, unknown>[]>;
    filled: object[] | undefined;
    review: object;
  }

  // Question 1 settled by SETTLE_D58, question 2 researched.
  const SETTLE_FIRST_ITEMS = [
    { kind: 'question', index: 1, settle: SETTLE_D58, research: RESEARCH },
    researched('question', 2),
  ];

  // Breaks if release_round's answers miss the blank item, mark the user's
  // answer or the round the reviewer's, drop the user's note or the cite, keep
  // a note of only whitespace, save no review or no list of the filled items,
  // number either in the shown round's space past a settled item, or wipe
  // pass_round's items and note; if a release without answers marks anything;
  // or if a read of the saved file gives the worker other answers than the
  // release did.
  it.each<FillRow>([
    {
      case: 'an untouched item',
      body: blankSecondBody(''),
      answers: [fillOf(2)],
      results: {
        answers: [
          { index: 1, choice: 2 },
          {
            index: 2,
            status: 'answered',
            choice: 1,
            notes: 'D12',
            settled_by: 'reviewer',
          },
        ],
      },
      filled: [{ kind: 'question', index: 2 }],
      review: {
        items: researchedItemsOf(TWO_QUESTIONS_ARGS),
        answers: [filledAnswer('question', 2, { choice: 1, notes: 'D12' })],
        note: null,
      },
    },
    {
      case: 'an untouched item with a user note',
      body: blankSecondBody('You pick.'),
      answers: [fillOf(2)],
      results: {
        answers: [
          { index: 1, choice: 2 },
          {
            index: 2,
            choice: 1,
            notes: 'You pick.\nD12',
            settled_by: 'reviewer',
          },
        ],
      },
      filled: [{ kind: 'question', index: 2 }],
      review: {
        answers: [
          filledAnswer('question', 2, { choice: 1, notes: 'You pick.\nD12' }),
        ],
      },
    },
    {
      case: 'an untouched item with a note of only whitespace',
      body: blankSecondBody('  '),
      answers: [fillOf(2)],
      results: {
        answers: [
          { index: 1, choice: 2 },
          { index: 2, choice: 1, notes: 'D12', settled_by: 'reviewer' },
        ],
      },
      filled: [{ kind: 'question', index: 2 }],
      review: {
        answers: [filledAnswer('question', 2, { choice: 1, notes: 'D12' })],
      },
    },
    {
      case: "pass_round's research and note, kept beside the answers",
      note: 'Check the folder.',
      body: blankSecondBody(''),
      answers: [fillOf(2)],
      results: {
        answers: [
          { index: 1, choice: 2 },
          { index: 2, choice: 1, notes: 'D12', settled_by: 'reviewer' },
        ],
      },
      filled: [{ kind: 'question', index: 2 }],
      review: {
        items: researchedItemsOf(TWO_QUESTIONS_ARGS),
        answers: [filledAnswer('question', 2, { choice: 1, notes: 'D12' })],
        note: 'Check the folder.',
      },
    },
    {
      case: 'the item left after a settled one, numbered as sent',
      items: SETTLE_FIRST_ITEMS,
      body: {
        ...ALLOW_BODY,
        answers: [{ ...ALLOW_BODY.answers[0], choice: 0 }],
      },
      answers: [fillOf(1)],
      results: {
        answers: [
          { index: 1, choice: 2, notes: 'D58', settled_by: 'reviewer' },
          { index: 2, choice: 1, notes: 'D12', settled_by: 'reviewer' },
        ],
      },
      filled: [{ kind: 'question', index: 2 }],
      review: {
        items: SETTLE_FIRST_ITEMS,
        answers: [filledAnswer('question', 2, { choice: 1, notes: 'D12' })],
      },
    },
    {
      case: 'a finding, picked under its action',
      args: FINDING_ROUND_ARGS,
      body: {
        note: '',
        answers: [],
        finding_answers: [
          {
            index: 1,
            choice: 0,
            action: '',
            action_label: '',
            recommend_action_label: 'Fix now',
            not_applicable: false,
            notes: '',
            dont_ask: false,
            dont_ask_reason: '',
          },
        ],
      },
      answers: [
        { ...fillOf(1, { choice: 1, action: 'fix_now' }), kind: 'finding' },
      ],
      results: {
        findings: [
          { index: 1, choice: 1, notes: 'D12', settled_by: 'reviewer' },
        ],
      },
      filled: [{ kind: 'finding', index: 1 }],
      review: {
        items: researchedItemsOf(FINDING_ROUND_ARGS),
        answers: [
          filledAnswer('finding', 1, {
            choice: 1,
            action: 'fix_now',
            notes: 'D12',
          }),
        ],
      },
    },
    {
      case: 'no answers',
      body: blankSecondBody(''),
      answers: undefined,
      results: {
        answers: [
          { index: 1, choice: 2 },
          { index: 2, status: 'untouched' },
        ],
      },
      filled: undefined,
      review: {
        items: researchedItemsOf(TWO_QUESTIONS_ARGS),
        answers: null,
        note: null,
      },
    },
  ])(
    'releaseRound_Answers_FillsTheBlankItems: $case',
    async ({
      args,
      items,
      note,
      body,
      answers,
      results,
      filled,
      review,
    }: FillRow) => {
      const routed = startRouted();
      const { asked, roundId } = await submitHeldAnswers(
        routed,
        args ?? TWO_QUESTIONS_ARGS,
        undefined,
        WORKER,
        { body, items, note },
      );

      const result = await callTool(routed.presenter, 'release_round', {
        round_id: roundId,
        ...(answers === undefined ? {} : { answers }),
      });
      await flush();

      expect(result.isError).toBeFalsy();
      const payload = payloadOf(await asked.result);
      expect(payload).not.toHaveProperty('answered_by');
      for (const [key, expected] of Object.entries(results)) {
        const actual = payload[key] as Record<string, unknown>[];
        expect(actual).toMatchObject(expected);
        expect(actual.map((each) => each.settled_by ?? null)).toEqual(
          expected.map((each) => each.settled_by ?? null),
        );
      }
      const saved = await savedRound(routed, roundId);
      expect(saved).toMatchObject({
        answered_by: 'user',
        reviewed_by: `host-${PRESENTER}`,
        review,
      });
      expect(
        (saved.body as Record<string, unknown>)[REVIEWER_FILLED_BODY_KEY],
      ).toEqual(filled);
      expect(await collectFromFile(routed, roundId)).toEqual(payload);
      await routed.harness.stop();
    },
  );

  // Breaks if release_round fills an item it must not, releases part of a
  // refused call, or names only the first refused item.
  it.each<{
    case: string;
    args?: ReviewedRoundArgs;
    items?: object[];
    looks?: object[];
    polls?: boolean;
    repeat?: boolean;
    answers: object[];
    error: string;
    unnamed?: string;
  }>([
    {
      case: 'an answered item',
      answers: [fillOf(1)],
      error: "Question 1: holds the user's answer, which you never change.",
    },
    {
      case: 'a duplicate',
      answers: [fillOf(2), fillOf(2)],
      error: 'Question 2: is listed twice in answers.',
    },
    {
      case: 'an approving choice',
      args: APPROVES_SECOND_ARGS,
      answers: [fillOf(2)],
      error: 'Question 2: has a choice that approves an action',
    },
    {
      case: 'a kind that takes no answer',
      args: withPoll(TWO_QUESTIONS_ARGS),
      polls: true,
      answers: [{ ...fillOf(1), kind: 'poll' }],
      error: 'Poll 1: takes no answer.',
    },
    {
      case: 'the repeat question',
      repeat: true,
      answers: [fillOf(3)],
      error: "Question 3: is the app's repeat question",
    },
    {
      case: 'a blank cite',
      answers: [fillOf(2, { choice: 1 }, '  ')],
      error: 'Question 2: has a blank cite.',
    },
    {
      case: 'a cite of two lines',
      answers: [fillOf(2, { choice: 1 }, 'D12\nD13')],
      error: 'Question 2: has a cite of more than one line.',
    },
    {
      case: 'an index out of range',
      answers: [fillOf(3)],
      error: 'Question 3: is not in the round, which has 2 questions.',
    },
    {
      case: 'entry notes',
      answers: [fillOf(2, { choice: 1, notes: 'Mine.' })],
      error: 'Question 2: sends entry.notes',
    },
    {
      case: 'a pick of nothing',
      answers: [fillOf(2, { choice: 0 })],
      error: 'Question 2: answers nothing',
    },
    {
      case: 'a look round',
      args: LOOK_ROUND_ARGS,
      looks: [passOf(1)],
      answers: [fillOf(2)],
      error: 'holds a look sign-off (question 1',
    },
    {
      case: 'a round holding a memory review',
      args: {
        ...TWO_QUESTIONS_ARGS,
        memory_reviews: MEMORY_REVIEW_ARGS.memory_reviews,
      },
      items: [
        ...researchedItemsOf(TWO_QUESTIONS_ARGS),
        researched('memory_review', 1),
      ],
      answers: [fillOf(2)],
      error:
        'holds memory review 1, which only the user may answer: call release_round without answers, or return_round.',
    },
    {
      case: 'one valid and one answered',
      answers: [fillOf(2), fillOf(1)],
      error: "Question 1: holds the user's answer",
      unnamed: 'Question 2',
    },
    {
      case: 'two refused',
      answers: [fillOf(1), fillOf(3)],
      error:
        "Question 1: holds the user's answer, which you never change. Leave it out of answers. Question 3: is not in the round",
    },
  ])(
    'releaseRound_Answers_RefusesWholeAndReleasesNothing: $case',
    async ({ args, items, looks, polls, repeat, answers, error, unnamed }) => {
      const routed = startRouted({
        unansweredPoll: polls === true,
        ...(repeat === true ? { settings: REPEAT_SETTINGS } : {}),
      });
      if (repeat === true) {
        await seedRepeatSource(routed);
      }
      const { asked, roundId } = await submitHeldAnswers(
        routed,
        args ?? TWO_QUESTIONS_ARGS,
        undefined,
        WORKER,
        { items, looks },
      );

      const result = await callTool(routed.presenter, 'release_round', {
        round_id: roundId,
        answers,
      });
      await flush();

      expect(result.isError).toBe(true);
      expect(result.content[0]?.text).toContain(error);
      if (unnamed !== undefined) {
        expect(result.content[0]?.text).not.toContain(unnamed);
      }
      expect(asked.settled()).toBe(false);
      expect(routed.held.get(WORKER)).toHaveLength(1);
      await routed.harness.stop();
    },
  );

  // Breaks if a fill on a returned round is not mapped from its Answers
  // number to the item the user answered again, in the reply or in a read of
  // the saved file, or one on an item the return held back goes through.
  it('releaseRound_AnswersOnAReturnedRound_FillsByAnswersNumber', async () => {
    const routed = startRouted();
    const threeQuestions = {
      ...TWO_QUESTIONS_ARGS,
      questions: [
        ...TWO_QUESTIONS_ARGS.questions,
        { ...FIRST_ROUND_ARGS.questions[0], title: 'Owner' },
      ],
    };
    const { asked, roundId } = await submitHeldAnswers(routed, threeQuestions);
    // The user's first answers (DENY_BODY): question 1 → 2, questions 2 and 3
    // left blank; the return calls out question 3 alone.
    await callTool(routed.presenter, 'return_round', {
      round_id: roundId,
      callouts: [{ kind: 'question', index: 3, text: 'Pick one.' }],
    });
    await flush();
    const returned = shownRounds(routed.harness.sent).at(-1);
    routed.harness.invoke('finish', returned?.formId, {
      kind: 'submitted',
      body: {
        ...DENY_BODY,
        answers: [{ ...DENY_BODY.answers[0], index: 1, choice: 0 }],
      },
    });
    await flush();

    const heldBack = await callTool(routed.presenter, 'release_round', {
      round_id: roundId,
      answers: [fillOf(2)],
    });
    const result = await callTool(routed.presenter, 'release_round', {
      round_id: roundId,
      answers: [fillOf(3)],
    });
    await flush();

    expect(heldBack.content[0]?.text).toContain(
      'Question 2: was not returned to the user this time',
    );
    expect(result.isError).toBeFalsy();
    const payload = payloadOf(await asked.result);
    expect(payload.answers).toEqual([
      expect.objectContaining({ index: 1, choice: 2 }),
      expect.objectContaining({ index: 2, status: 'untouched' }),
      expect.objectContaining({
        index: 3,
        choice: 1,
        notes: 'D12',
        settled_by: 'reviewer',
      }),
    ]);
    expect(
      ((await savedRound(routed, roundId)).body as Record<string, unknown>)[
        REVIEWER_FILLED_BODY_KEY
      ],
    ).toEqual([{ kind: 'question', index: 3 }]);
    expect(await collectFromFile(routed, roundId)).toEqual(payload);
    await routed.harness.stop();
  });

  // Breaks if return_round shows an item it does not call out, or the shown
  // item without its callout renumbered to the shown round, keeps untrimmed
  // text, or takes a callout on an item missing from the round or with no
  // text.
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
      case: 'a poll the user alone answers',
      callouts: [{ kind: 'poll', index: 1, text: 'Why?' }],
      polls: true,
      error: 'Poll 1: takes no callout.',
    },
    {
      case: 'blank text',
      callouts: [{ kind: 'question', index: 1, text: '   ' }],
      error: 'Question 1: has an empty callout.',
    },
    {
      case: 'a record id',
      callouts: [{ kind: 'question', index: 1, text: 'Against D48?' }],
      error: 'sent back callouts[1].text (D48)',
    },
    {
      case: 'no callouts',
      callouts: [],
      error:
        'return_round takes round_id (string) and callouts (a list of {kind, index, text}, at least one).',
    },
  ])('returnRound_ $case', async ({ callouts, polls, error }) => {
    const routed = startRouted({ unansweredPoll: polls === true });
    const { roundId } = await submitHeldAnswers(
      routed,
      polls === true ? withPoll(TWO_QUESTIONS_ARGS) : TWO_QUESTIONS_ARGS,
    );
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
          `Round ${roundId} is back with the user in this session, showing only the 1 item you called out; the other 1 answer is held back as the user gave it. The whole answer set comes back to you for review.`,
        ),
      );
      expect(shownAgain).toEqual([
        expect.objectContaining({ formId: roundId, sessionId: PRESENTER }),
      ]);
      const shown = shownAgain[0]?.form;
      expect(
        shown?.items.question?.map((each) => (each as Question).title),
      ).toEqual(['Folder']);
      expect(shown?.callouts).toEqual([
        { kind: 'question', index: 1, text: 'Why skip it?' },
      ]);
      expect(shown?.overview).toBe(
        'The file needs a name. **Returned:** 1 item needs another look; your answers to the other 1 item are kept as you gave them.',
      );
      expect(routed.held.get(WORKER)).toBeUndefined();
    }
    await routed.harness.stop();
  });

  it('returnRound_PossibleRecordId_GoesThroughWhenSentAgain', async () => {
    const routed = startRouted();
    const { roundId } = await submitHeldAnswers(routed, TWO_QUESTIONS_ARGS);
    const sendBack = () =>
      callTool(routed.presenter, 'return_round', {
        round_id: roundId,
        callouts: [
          { kind: 'question', index: 1, text: 'Is D7 retention meant?' },
        ],
      });

    const refusal = await sendBack();
    const again = await sendBack();
    await flush();

    expect(refusal.isError).toBe(true);
    expect(refusal.content[0]?.text).toContain(
      'sent back callouts[1].text (D7)',
    );
    expect(again.isError).not.toBe(true);
    expect(shownRounds(routed.harness.sent).at(-1)).toMatchObject({
      formId: roundId,
      sessionId: PRESENTER,
      form: { callouts: [{ text: 'Is D7 retention meant?' }] },
    });
    await routed.harness.stop();
  });

  // Breaks if return_round's held-back count leaves out the app's repeat
  // question, which the user answered and the return holds back.
  it('returnRound_RepeatDrawn_CountsTheRepeatAsHeldBack', async () => {
    const routed = startRouted({ settings: REPEAT_SETTINGS });
    await seedRepeatSource(routed);
    const { roundId } = await submitHeldAnswers(routed, TWO_QUESTIONS_ARGS);

    const result = await callTool(routed.presenter, 'return_round', {
      round_id: roundId,
      callouts: [{ kind: 'question', index: 2, text: 'Why skip it?' }],
    });

    expect(result.content[0]?.text).toContain(
      'showing only the 1 item you called out; the other 2 answers are held back as the user gave them.',
    );
    await routed.harness.stop();
  });

  // Breaks if a returned round drops a held-back answer, loses the user's
  // earlier answer on the item it shows, answers out of the sent order, or
  // hands the reviewer only the items it showed.
  it('returnRound_ResubmitAndRelease_RejoinsTheHeldBackAnswers', async () => {
    const routed = startRouted();
    const { asked, roundId } = await submitHeldAnswers(
      routed,
      TWO_QUESTIONS_ARGS,
      undefined,
      WORKER,
    );
    // The user's first answers (DENY_BODY): question 1 → 2, question 2 left
    // blank, which the return calls out.
    await callTool(routed.presenter, 'return_round', {
      round_id: roundId,
      callouts: [{ kind: 'question', index: 2, text: 'Pick one.' }],
    });
    await flush();
    const returned = shownRounds(routed.harness.sent).at(-1);
    const requestsBefore = routed.requests.length;

    routed.harness.invoke('finish', returned?.formId, {
      kind: 'submitted',
      body: {
        ...DENY_BODY,
        note: 'second pass',
        answers: [{ ...DENY_BODY.answers[0], index: 1, choice: 1 }],
      },
    });
    await flush();
    const handOff = routed.requests.slice(requestsBefore)[0]?.body ?? '';
    await callTool(routed.presenter, 'release_round', { round_id: roundId });
    await flush();

    expect(handOff).toContain('- question 1 → 2');
    expect(handOff).toContain('- question 2 → 1');
    expect(handOff).toContain(
      'Returned to the user and answered again: question 2; every other answer is the one the user gave before.',
    );
    const payload = payloadOf(await asked.result);
    expect(payload).toMatchObject({
      outcome: 'submitted',
      note: 'second pass',
      answers: [
        expect.objectContaining({ index: 1, choice: 2 }),
        expect.objectContaining({ index: 2, choice: 1 }),
      ],
    });
    await routed.harness.stop();
  });

  // Breaks if a turn end of the presenting session, the one that took the
  // after-user hand-off in or another, sends the held answers on unreviewed.
  it('answersHeld_TurnEnd_StaysHeld', async () => {
    const routed = startRouted({
      handOffs: [deliveredAt(2), deliveredAt(4)],
    });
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
  // approving choice, answers any item of a round holding a memory review,
  // finishes a round with items left, counts the app's repeat question among
  // them, or shows the user a round with the
  // reviewer's picks filled in.
  it.each<{
    case: string;
    args: object;
    repeatDrawn?: boolean;
    answers?: object[];
    expected: (roundId: string) => ToolResult;
    finishes: boolean;
  }>([
    {
      case: 'every sent item answered beside a repeat question',
      args: TWO_QUESTIONS_ARGS,
      repeatDrawn: true,
      answers: [
        {
          kind: 'question',
          index: 1,
          entry: { choice: 2 },
          research: RESEARCH,
        },
        {
          kind: 'question',
          index: 2,
          entry: { choice: 1 },
          research: RESEARCH,
        },
      ],
      expected: (roundId: string) =>
        textResult(
          `Round ${roundId} is answered: "row-w title"'s call returns your answers, marked answered_by: reviewer.`,
        ),
      finishes: true,
    },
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
      case: 'a memory review',
      args: MEMORY_REVIEW_ARGS,
      answers: [
        {
          kind: 'memory_review',
          index: 1,
          entry: { choice: 2 },
          research: RESEARCH,
        },
      ],
      expected: (roundId: string) =>
        errorResult(
          `Round ${roundId} holds memory review 1, which only the user may answer: call pass_round with your pick as its recommend.`,
        ),
      finishes: false,
    },
    {
      case: 'a question beside a memory review',
      args: {
        ...FIRST_ROUND_ARGS,
        memory_reviews: MEMORY_REVIEW_ARGS.memory_reviews,
      },
      expected: (roundId: string) =>
        errorResult(
          `Round ${roundId} holds memory review 1, which only the user may answer: call pass_round with your pick as its recommend.`,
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
          "answer_round answers every answerable item or none, and 1 item is left. To leave items to the user, call pass_round instead and send your pick for each item you are sure of as its recommend, with your reason in its rationale: an answer filled in the user's form is only ever the user's own.",
        ),
      finishes: false,
    },
  ])(
    'answerRound_ $case',
    async ({ args, repeatDrawn, answers, expected, finishes }) => {
      const routed = startRouted(
        repeatDrawn === true ? { settings: REPEAT_SETTINGS } : {},
      );
      if (repeatDrawn === true) {
        await seedRepeatSource(routed);
      }
      const asked = callAskRound(routed.worker, args);
      await flush();
      const roundId = heldRoundId(routed);

      const result = await callTool(routed.presenter, 'answer_round', {
        round_id: roundId,
        answers: answers ?? [
          {
            kind: 'question',
            index: 1,
            entry: { choice: 2 },
            research: RESEARCH,
          },
        ],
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
    },
  );

  // Breaks if a refused answer still finishes or shows the round, a
  // refusal loses its item prefix, or the reviewer answers the app's repeat
  // question in the user's place.
  it.each<{
    case: string;
    args: object;
    repeatDrawn?: boolean;
    unansweredPoll?: boolean;
    call: (roundId: string) => object;
    text: string;
  }>([
    {
      case: 'an answer to a poll the user alone answers',
      args: withPoll(FIRST_ROUND_ARGS),
      unansweredPoll: true,
      call: (roundId: string) => ({
        round_id: roundId,
        answers: [
          { kind: 'poll', index: 1, entry: { choice: 1 }, research: RESEARCH },
        ],
      }),
      text: 'Poll 1: takes no answer.',
    },
    {
      case: 'a round of polls only',
      args: { heading: 'Done', polls: [POLL] },
      unansweredPoll: true,
      call: (roundId: string) => ({ round_id: roundId, answers: [] }),
      text: 'The round has nothing to answer: pass it with pass_round.',
    },
    {
      case: 'an answer to the repeat question',
      args: TWO_QUESTIONS_ARGS,
      repeatDrawn: true,
      call: (roundId: string) => ({
        round_id: roundId,
        answers: [
          {
            kind: 'question',
            index: 1,
            entry: { choice: 2 },
            research: RESEARCH,
          },
          {
            kind: 'question',
            index: 2,
            entry: { choice: 1 },
            research: RESEARCH,
          },
          {
            kind: 'question',
            index: 3,
            entry: { choice: 1 },
            research: RESEARCH,
          },
        ],
      }),
      text: "Question 3: is the app's repeat question, which only the user answers. Leave it out of answers: it stays unanswered.",
    },
    {
      case: 'an untouched entry',
      args: FIRST_ROUND_ARGS,
      call: (roundId: string) => ({
        round_id: roundId,
        answers: [
          { kind: 'question', index: 1, entry: {}, research: RESEARCH },
        ],
      }),
      text: 'Question 1: answers nothing: pick a choice, or set not_applicable true.',
    },
    {
      case: 'an item answered twice',
      args: FIRST_ROUND_ARGS,
      call: (roundId: string) => ({
        round_id: roundId,
        answers: [
          {
            kind: 'question',
            index: 1,
            entry: { choice: 1 },
            research: RESEARCH,
          },
          {
            kind: 'question',
            index: 1,
            entry: { choice: 2 },
            research: RESEARCH,
          },
        ],
      }),
      text: 'Question 1: is listed twice in answers.',
    },
    {
      case: 'an unknown kind',
      args: FIRST_ROUND_ARGS,
      call: (roundId: string) => ({
        round_id: roundId,
        answers: [
          { kind: 'poll', index: 1, entry: { choice: 1 }, research: RESEARCH },
        ],
      }),
      text: 'answers names no item kind "poll".',
    },
    {
      case: 'an index past the round',
      args: FIRST_ROUND_ARGS,
      call: (roundId: string) => ({
        round_id: roundId,
        answers: [
          {
            kind: 'question',
            index: 3,
            entry: { choice: 1 },
            research: RESEARCH,
          },
        ],
      }),
      text: 'Question 3: is not in the round, which has 1 question.',
    },
    {
      case: 'answers that are no list',
      args: FIRST_ROUND_ARGS,
      call: (roundId: string) => ({ round_id: roundId, answers: 'all' }),
      text: 'answer_round takes round_id (string) and answers (list of {kind, index, entry, research}).',
    },
  ])(
    'answerRound_Refuses: $case',
    async ({ args, repeatDrawn, unansweredPoll, call, text }) => {
      const routed = startRouted({
        ...(repeatDrawn === true ? { settings: REPEAT_SETTINGS } : {}),
        unansweredPoll: unansweredPoll === true,
      });
      if (repeatDrawn === true) {
        await seedRepeatSource(routed);
      }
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
    },
  );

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
      answers: [
        {
          kind: 'question',
          index: 1,
          entry: { choice: 2 },
          research: RESEARCH,
        },
      ],
    });
    await flush();

    expect(result.isError).toBe(true);
    expect(result.content[0]?.text).toContain(
      'answer_round answers every answerable item or none, and 2 items are left.',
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
        researched('question', 1),
        {
          kind: 'question',
          index: 2,
          recommend: 2,
          rationale: 'Manager pick.',
          research: RESEARCH,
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
          research: RESEARCH,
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

  // Breaks if answer_round finishes the round without saving the review,
  // saves a reviewer's entry other than the one the saved body holds for its
  // item, which retro reads as the user overriding the reviewer, or drops the
  // answer's research.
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
        answers: [{ ...answer, research: RESEARCH }],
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
            research: RESEARCH,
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
    // The worker alone has no chat profile, so its call waits and its
    // finish wakes no session beside the copy.
    const routed = startRouted({
      route,
      running: false,
      profileOf: (sessionId) => (sessionId === WORKER ? null : 'p'),
    });
    const asked = callAskRound(routed.worker);
    await flush();
    const sentBefore = routed.sent.length;
    const formId = shownRounds(routed.harness.sent)[0]?.formId ?? '';

    routed.harness.invoke('finish', formId, { kind, body: DENY_BODY });
    await asked.result;

    expect(routed.sent.slice(sentBefore)).toEqual(copies);
    expect(routed.byUser.slice(sentBefore)).toEqual(copies.map(() => true));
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
      expect(routed.requests).toEqual([]);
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
      turns: [3],
      second: 'none' as const,
      endsIn: PRESENTER,
      heldOwners: [WORKER],
    },
    {
      case: 'an earlier turn ends',
      turns: [4],
      second: 'none' as const,
      endsIn: PRESENTER,
      heldOwners: [WORKER],
    },
    {
      case: 'two rounds on two turns',
      turns: [3, 4],
      second: 'round' as const,
      endsIn: PRESENTER,
      heldOwners: [WORKER, WORKER_2],
    },
    {
      case: "another worker's held answers",
      turns: [3, 2, 4],
      second: 'answers' as const,
      endsIn: PRESENTER,
      heldOwners: [WORKER, WORKER_2],
    },
    {
      case: "another session's turn ends",
      turns: [3],
      second: 'none' as const,
      endsIn: 'row-other',
      heldOwners: [WORKER],
    },
  ])(
    'heldRound_TurnEnds_StaysHeld: $case',
    async ({ turns, second, endsIn, heldOwners }) => {
      const routed = startRouted({
        handOffs: turns.map((turn) => deliveredAt(turn)),
      });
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

  // Breaks if a hand-off delivered after its turn finished releases its hold
  // or drops the turn, a hold whose hand-off the mailbox dropped waits with no
  // way out, or a hand-off that settles after its form moved on writes into or
  // releases the hold that replaced it.
  it.each<{
    case: string;
    movesOnFirst: boolean;
    settlesWith: { state: ReceiptState; turn: number | null } | Error;
    shownSessions: string[];
    held: [string, number | null][];
    logged: (roundId: string) => string | null;
  }>([
    {
      case: 'delivered after its turn finished stays held',
      movesOnFirst: false,
      settlesWith: { state: 'delivered', turn: 3 },
      shownSessions: [],
      held: [['before-user', 3]],
      logged: () => null,
    },
    {
      case: 'dropped',
      movesOnFirst: false,
      settlesWith: { state: 'dropped', turn: null },
      shownSessions: [PRESENTER],
      held: [],
      logged: (roundId) =>
        `review hand-off to ${PRESENTER} dropped: ${roundId} released`,
    },
    {
      case: 'rejected',
      movesOnFirst: false,
      settlesWith: new Error('mailbox gone'),
      shownSessions: [PRESENTER],
      held: [],
      logged: () => `review hand-off not sent to ${PRESENTER}: mailbox gone`,
    },
    {
      case: 'form shown before the hand-off settles',
      movesOnFirst: true,
      settlesWith: { state: 'delivered', turn: 3 },
      shownSessions: [],
      held: [['after-user', 5]],
      logged: () => null,
    },
  ])(
    'heldRound_HandOffSettlesLate_KeepsTurnOrReleases: $case',
    async ({ movesOnFirst, settlesWith, shownSessions, held, logged }) => {
      const handOff = lateHandOff();
      const routed = startRouted({
        handOffs: [handOff.answer, deliveredAt(5)],
      });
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
    expect(routed.requests).toEqual([]);
    const notHeld = errorResult(
      `Round ${formId} is not held for review: it was shown, it ended, or no such round is open.`,
    );
    const noAnswers = errorResult(
      `Round ${formId} holds no answers for review: they were released, sent back, or the round ended.`,
    );
    expect(
      await Promise.all([
        callTool(routed.presenter, 'pass_round', {
          round_id: formId,
          items: [researched('question', 1)],
        }),
        callTool(routed.presenter, 'answer_round', {
          round_id: formId,
          answers: [
            {
              kind: 'question',
              index: 1,
              entry: { choice: 1 },
              research: RESEARCH,
            },
          ],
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
    expect(routed.requests).toEqual([]);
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
      handOffsOf(routed.requests).filter(({ to }) => to.includes('row-mgr2')),
    ).toEqual([
      {
        kind: 'form-handoff',
        to: ['row-mgr2'],
        data: handOffData(roundId, 'before-user'),
      },
    ]);
    expect(shownIn(routed)).toEqual([]);
    await routed.harness.stop();
  });

  // Breaks if a looks check is skipped, runs out of order, or lets a fail
  // with send-backs left reach the user; if send_back_round sends back a
  // round with no fail and no note, a look question as an item, or every fail
  // spent, or goes on past a store it could not read; if answer_round answers
  // a look round; or if a refused call ends the round or writes the store.
  it.each<{
    case: string;
    tool: string;
    round: ReviewedRoundArgs;
    args: object;
    seeded: number;
    readFails: string | null;
    expected: (roundId: string) => string;
  }>([
    {
      case: 'pass_round, an index past the questions',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [passOf(3)] },
      seeded: 0,
      readFails: null,
      expected: () => 'looks names question 3, but the round has 2 questions.',
    },
    {
      case: 'pass_round, two defects, the index check first',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(5), passOf(2)] },
      seeded: 0,
      readFails: null,
      expected: () => 'looks names question 5, but the round has 2 questions.',
    },
    {
      case: 'pass_round, a question with no look',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [passOf(1), passOf(2)] },
      seeded: 0,
      readFails: null,
      expected: () =>
        'looks names question 2, which is not a look sign-off: send looks entries only for questions with a look field.',
    },
    {
      case: 'pass_round, a question named twice',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [passOf(1), failOf(1)] },
      seeded: 0,
      readFails: null,
      expected: () => 'looks names question 1 twice.',
    },
    {
      case: 'pass_round, a summary in place of the report',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: {
        looks: [{ index: 1, report: 'Fail: the title is clipped.' }],
      },
      seeded: 0,
      readFails: null,
      expected: () =>
        "looks entry for question 1: the report has no VERDICT: pass or VERDICT: fail line. Send the critic's final report as it wrote it: VERDICT: pass|fail, then REGIONS: <n> present, <n> wrong, <n> missing, <n> unknown, then one `- <region>: <Mark> — <text>` line per region, then OVERLAP: none or each overlap.",
    },
    {
      case: 'pass_round, a summarised line among the region lines',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(1, [TITLE_WRONG, 'Footer looks a bit off'])] },
      seeded: 0,
      readFails: null,
      expected: () =>
        'looks entry for question 1: "- Footer looks a bit off" is not a region line; each reads `- <region>: <Present|Wrong|Missing|Unknown> — <text>`.',
    },
    {
      case: 'pass_round, no looks for a look round',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: {},
      seeded: 0,
      readFails: null,
      expected: () =>
        'looks has no entry for question 1 "Shop popup", a look sign-off: send one entry per look question with the critic\'s report.',
    },
    {
      case: 'pass_round, a fail with no send-back used',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(1)] },
      seeded: 0,
      readFails: null,
      expected: (roundId: string) =>
        `Question 1 "Shop popup" failed the look critic with 0 of 2 send-backs used: call send_back_round with round_id ${roundId} so the asking agent fixes it before the user sees it.`,
    },
    {
      case: 'pass_round, a fail with one send-back used',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(1)] },
      seeded: 1,
      readFails: null,
      expected: (roundId: string) =>
        `Question 1 "Shop popup" failed the look critic with 1 of 2 send-backs used: call send_back_round with round_id ${roundId} so the asking agent fixes it before the user sees it.`,
    },
    {
      case: 'pass_round, a malformed looks entry',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [{ index: 1, verdict: 'fail', regions: 'x' }] },
      seeded: 0,
      readFails: null,
      expected: () => PASS_ARGS_REFUSAL,
    },
    {
      case: 'pass_round, the store read rejects',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(1)] },
      seeded: 0,
      readFails: VERDICTS_PATH,
      expected: () =>
        'The look verdicts file could not be read: EACCES: permission denied. Call pass_round again.',
    },
    {
      case: 'send_back_round, a round with no look and no note',
      tool: 'send_back_round',
      round: FIRST_ROUND_ARGS,
      args: {},
      seeded: 0,
      readFails: null,
      expected: () => FORM_NOTE_REFUSAL,
    },
    {
      case: 'send_back_round, looks on a round with no look',
      tool: 'send_back_round',
      round: FIRST_ROUND_ARGS,
      args: { looks: [failOf(1)], note: 'Research it.' },
      seeded: 0,
      readFails: null,
      expected: () =>
        'looks names question 1, which is not a look sign-off: send looks entries only for questions with a look field.',
    },
    {
      case: 'send_back_round, the form send-backs read rejects',
      tool: 'send_back_round',
      round: FIRST_ROUND_ARGS,
      args: { note: 'Research it.' },
      seeded: 0,
      readFails: FORM_SEND_BACKS_PATH,
      expected: () =>
        'The form send-backs file could not be read: EACCES: permission denied. Call send_back_round again.',
    },
    {
      case: 'send_back_round, no entry for the first look',
      tool: 'send_back_round',
      round: TWO_LOOKS_ARGS,
      args: { looks: [failOf(2)] },
      seeded: 0,
      readFails: null,
      expected: () =>
        'looks has no entry for question 1 "Shop popup", a look sign-off: send one entry per look question with the critic\'s report.',
    },
    {
      case: 'send_back_round, a look form with no fail and no note',
      tool: 'send_back_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [passOf(1)] },
      seeded: 0,
      readFails: null,
      expected: () => FORM_NOTE_REFUSAL,
    },
    {
      case: 'send_back_round, an items entry on a look question',
      tool: 'send_back_round',
      round: LOOK_ROUND_ARGS,
      args: {
        looks: [failOf(1)],
        items: [
          { ...researched('question', 1), note: 'Fix the title.' },
          ...LOOK_ROUND_ITEMS,
        ],
      },
      seeded: 0,
      readFails: null,
      expected: () =>
        'Question 1: is a look sign-off: send its verdict in looks instead.',
    },
    {
      case: 'send_back_round, the failing look at the cap',
      tool: 'send_back_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(1)] },
      seeded: 2,
      readFails: null,
      expected: (roundId: string) =>
        `Every failing look in round ${roundId} has used its 2 send-backs: call pass_round with the fail verdicts, and the user judges the look with the critic's checklist.`,
    },
    {
      case: 'send_back_round, the store read rejects',
      tool: 'send_back_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(1)] },
      seeded: 0,
      readFails: VERDICTS_PATH,
      expected: () =>
        'The look verdicts file could not be read: EACCES: permission denied. Call send_back_round again.',
    },
    {
      case: 'send_back_round, no looks on a look form',
      tool: 'send_back_round',
      round: LOOK_ROUND_ARGS,
      args: { note: 'Research it.' },
      seeded: 0,
      readFails: null,
      expected: () =>
        'looks has no entry for question 1 "Shop popup", a look sign-off: send one entry per look question with the critic\'s report.',
    },
    {
      case: 'send_back_round, an items entry with no note',
      tool: 'send_back_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [failOf(1)], items: [{ kind: 'question', index: 2 }] },
      seeded: 0,
      readFails: null,
      expected: () =>
        'send_back_round needs research on question 2 "Name". Send one items entry per answerable item with research { searches, findings, outcome }: searches the research searches you ran, findings the finding and decision ids you kept (at least one search when findings is empty), and outcome settled, forked, send_back or no_hits. An entry needs a note only for an item you send back. A look sign-off and the app\'s repeat question need none.',
    },
    {
      case: 'send_back_round, an items entry whose note is no string',
      tool: 'send_back_round',
      round: LOOK_ROUND_ARGS,
      args: {
        looks: [failOf(1)],
        items: [{ ...researched('question', 2), note: 2 }],
      },
      seeded: 0,
      readFails: null,
      expected: () =>
        "send_back_round takes round_id (string), looks (a list of {index, report}, report the look critic's final report whole, one per look question, on a form with a look question), items (a list of {kind, index, research, note?}, one per answerable item), optional note (string) and optional broken_run (boolean).",
    },
    {
      case: 'answer_round, a look round answered whole',
      tool: 'answer_round',
      round: LOOK_ROUND_ARGS,
      args: {
        answers: [
          {
            kind: 'question',
            index: 1,
            entry: { choice: 1 },
            research: RESEARCH,
          },
          {
            kind: 'question',
            index: 2,
            entry: { choice: 1 },
            research: RESEARCH,
          },
        ],
      },
      seeded: 0,
      readFails: null,
      expected: (roundId: string) =>
        `Round ${roundId} holds a look sign-off (question 1 "Shop popup"), which only the user may answer: run the look critic, then call pass_round or send_back_round with its verdict in looks.`,
    },
  ])(
    'lookRound_Refusals: $case',
    async ({ tool, round, args, seeded, readFails, expected }) => {
      const routed = startRouted();
      const seeds = Array.from({ length: seeded }, () =>
        sendBackLine('Shop popup'),
      );
      await seedVerdicts(routed, seeds);
      const asked = callAskRound(routed.worker, round);
      await flush();
      const roundId = heldRoundId(routed);
      const failing =
        readFails === null ? null : failStoreFiles(routed, 'read', [readFails]);

      const items =
        tool === 'answer_round' ? {} : { items: researchedItemsOf(round) };
      const result = await callTool(routed.presenter, tool, {
        round_id: roundId,
        ...items,
        ...args,
      });
      await flush();
      failing?.mockRestore();

      expect(result).toEqual(errorResult(expected(roundId)));
      expect(heldRoundId(routed)).toBe(roundId);
      expect(shownIn(routed)).toEqual([]);
      expect(asked.settled()).toBe(false);
      expect(await storedLines(routed, VERDICTS_PATH)).toEqual(seeds);
      expect(await storedLines(routed, FORM_SEND_BACKS_PATH)).toEqual([]);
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
      items: LOOK_ROUND_ITEMS,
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
            kind: 'question',
            index: 1,
            title: 'Shop popup',
            checklist: [TITLE_WRONG],
            references: ['/refs/shop.png'],
          },
        ],
        note: "Keep the mock's colours.",
        send_backs: { used: 1, of: 2 },
      },
      next: 'Fix each item in rework against its checklist and reference images, render it again, then send the form again with ask_round. If this came back from ask_round for a form you had just sent, that form was not opened: send it again too.',
    });
    expect(shownIn(routed)).toEqual([]);
    expect(await storedLines(routed, VERDICTS_PATH)).toEqual([
      {
        at: 2.5,
        round: roundId,
        worker: 'row-w title',
        worker_row: WORKER,
        look: 'Shop popup',
        verdict: 'fail',
        regions: failRegions([TITLE_WRONG]),
        action: 'send_back',
      },
    ]);
    await routed.harness.stop();
  });

  // Breaks if a look's pages are sent back by the worker's own file or not at
  // all, or the render's picture is named as a reference.
  it('sendBackRound_LookOfLivePages_NamesTheMocksPicture', async () => {
    const routed = startRouted();
    const mock = '<!-- Mock: shop --><p>mock</p>';
    const page = (source: string) => `\n\`\`\`html\n${source}\n\`\`\`\n`;
    const asked = callAskRound(routed.worker, {
      ...LOOK_ROUND_ARGS,
      questions: [
        {
          ...LOOK_QUESTION,
          summary: 'Does the popup match the mock?',
          context: page(mock) + page('<!-- Render --><p>built</p>'),
        },
      ],
    });
    await vi.waitFor(() => expect(heldRoundId(routed)).not.toBe(''));

    await callTool(routed.presenter, 'send_back_round', {
      round_id: heldRoundId(routed),
      looks: [failOf(1)],
      items: [],
    });
    const { rework } = payloadOf(await asked.result) as {
      rework: { items: { references: string[] }[] };
    };

    const { references } = rework.items[0];
    expect(
      await Promise.all(
        references.map((path) => routed.harness.files.read(path)),
      ),
    ).toEqual([mock]);
    await routed.harness.stop();
  });

  // Breaks if a spent look's fail is refused, the verdict line or a failing
  // line is dropped, reworded or follows the rationale, the saved args take
  // the verdict, or the pass is not stored.
  it('passRound_SendBacksSpent_LeadsTheRationaleWithTheFailVerdict', async () => {
    const routed = startRouted();
    const seeds = [sendBackLine('Shop popup'), sendBackLine('Shop popup')];
    await seedVerdicts(routed, seeds);
    callAskRound(routed.worker, LOOK_ROUND_ARGS);
    await flush();
    const roundId = heldRoundId(routed);
    const failing = [TITLE_WRONG, BANNER_MISSING];
    const fail = failOf(1, failing);

    const result = await callTool(routed.presenter, 'pass_round', {
      round_id: roundId,
      looks: [fail],
      items: LOOK_ROUND_ITEMS,
    });
    await flush();

    expect(result).toEqual(textResult(shownText(roundId)));
    expect(shownLookQuestion(routed).rationale).toBe(
      `**Look critic:** fail after 2 send-backs — 0 present, 1 wrong, 1 missing, 0 unknown\n- ${TITLE_WRONG}\n- ${BANNER_MISSING}\n\nIt matches the mock.`,
    );
    const saved = await savedRound(routed, roundId);
    expect(
      (saved.args as { questions: Question[] }).questions[0]?.rationale,
    ).toBe('It matches the mock.');
    expect(
      (await storedLines(routed, VERDICTS_PATH)).slice(seeds.length),
    ).toEqual([
      expect.objectContaining({
        look: 'Shop popup',
        verdict: 'fail',
        regions: failRegions(failing),
        action: 'pass',
      }),
    ]);
    await routed.harness.stop();
  });

  // Breaks if a pass keeps REGIONS:, shows its Present lines, or stores
  // regions changed.
  it('passRound_LookPass_AddsThePassLineAndStoresIt', async () => {
    const routed = startRouted();
    callAskRound(routed.worker, LOOK_ROUND_ARGS);
    await flush();
    const roundId = heldRoundId(routed);

    const result = await callTool(routed.presenter, 'pass_round', {
      round_id: roundId,
      looks: [passOf(1)],
      items: LOOK_ROUND_ITEMS,
    });
    await flush();

    expect(result).toEqual(textResult(shownText(roundId)));
    expect(shownLookQuestion(routed).rationale).toBe(
      'It matches the mock.\n\n**Look critic:** pass — 1 present, 0 wrong, 0 missing, 0 unknown',
    );
    expect(await storedLines(routed, VERDICTS_PATH)).toEqual([
      expect.objectContaining({
        round: roundId,
        look: 'Shop popup',
        verdict: 'pass',
        regions: PASS_REGIONS,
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
      looks: [failOf(2, [BANNER_MISSING]), failOf(1)],
    });

    expect(result).toEqual(
      textResult(
        `Round ${roundId} went back to "row-w title" unanswered with 2 looks to fix; the user saw nothing. Send-backs used: 2 of 2. Its next form comes back to you for review.`,
      ),
    );
    expect(payloadOf(await asked.result).rework).toEqual({
      items: [
        {
          kind: 'question',
          index: 1,
          title: 'Shop popup',
          checklist: [TITLE_WRONG],
          references: ['/refs/shop.png'],
        },
        {
          kind: 'question',
          index: 2,
          title: 'Shop banner',
          checklist: [BANNER_MISSING],
          references: ['/refs/shop.png'],
        },
      ],
      note: null,
      send_backs: { used: 2, of: 2 },
    });
    expect(
      (await storedLines(routed, VERDICTS_PATH)).slice(seeds.length),
    ).toEqual([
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

  // Breaks if a form send-back drops the note or an item's note, keeps them
  // untrimmed, loses an item's kind or title, miscounts send-backs, shows the
  // round, or stores the wrong line.
  it('sendBackRound_FormSendBack_ReturnsTheNoteAndItems', async () => {
    const routed = startRouted();
    const asked = callAskRound(routed.worker, TWO_QUESTIONS_ARGS);
    await flush();
    const roundId = heldRoundId(routed);
    routed.harness.advance(2500);

    const result = await callTool(routed.presenter, 'send_back_round', {
      round_id: roundId,
      note: ' Research the names. ',
      items: [
        researched('question', 1),
        { ...researched('question', 2), note: '  Cite the folder rule. ' },
      ],
    });
    const payload = payloadOf(await asked.result);

    expect(result).toEqual(textResult(formSentBackText(roundId, 1)));
    expect({ outcome: payload.outcome, rework: payload.rework }).toEqual({
      outcome: 'rework',
      rework: {
        items: [
          {
            kind: 'question',
            index: 2,
            title: 'Folder',
            note: 'Cite the folder rule.',
          },
        ],
        note: 'Research the names.',
        send_backs: { used: 1, of: 2 },
      },
    });
    expect(shownIn(routed)).toEqual([]);
    expect(await storedLines(routed, FORM_SEND_BACKS_PATH)).toEqual([
      {
        at: 2.5,
        round: roundId,
        worker: 'row-w title',
        worker_row: WORKER,
        heading: 'Pick a name',
        action: 'send_back',
      },
    ]);
    expect(await storedLines(routed, VERDICTS_PATH)).toEqual([]);
    await routed.harness.stop();
  });

  // Breaks if the cap is off by one, or a form send-back is not counted
  // toward the next one of the same worker and heading.
  it('sendBackRound_FormSendBack_CapsAtTwoPerHeading', async () => {
    const routed = startRouted();
    const roundIds: string[] = [];
    const results: ToolResult[] = [];

    for (let attempt = 0; attempt < 3; attempt++) {
      callAskRound(routed.worker, TWO_QUESTIONS_ARGS);
      await flush();
      const roundId = heldRoundId(routed);
      roundIds.push(roundId);
      results.push(
        await callTool(routed.presenter, 'send_back_round', {
          round_id: roundId,
          note: 'Research the names.',
          items: researchedItemsOf(TWO_QUESTIONS_ARGS),
        }),
      );
      await flush();
    }

    const [first = '', second = '', third = ''] = roundIds;
    expect(results).toEqual([
      textResult(formSentBackText(first, 1)),
      textResult(formSentBackText(second, 2)),
      errorResult(
        `Round ${third} "Pick a name" has used its 2 send-backs: call pass_round with the findings cited, and the user decides. An item that rests on a broken or oversized test of agent docs or agent behaviour (Reviewing a held form, step 1) never passes: call send_back_round again with broken_run: true.`,
      ),
    ]);
    expect(heldRoundId(routed)).toBe(third);
    expect(await storedLines(routed, FORM_SEND_BACKS_PATH)).toHaveLength(2);
    await routed.harness.stop();
  });

  // Breaks if broken_run does not lift the form send-back cap, or the rework
  // hides that the limit was lifted, or the send-back goes unrecorded.
  it('sendBackRound_BrokenRun_SendsBackPastTheCap', async () => {
    const routed = startRouted();
    let third: Promise<ToolResult> = Promise.resolve(textResult(''));
    let thirdId = '';
    let result: ToolResult = textResult('');

    for (let attempt = 0; attempt < 3; attempt++) {
      const asked = callAskRound(routed.worker, TWO_QUESTIONS_ARGS);
      await flush();
      thirdId = heldRoundId(routed);
      third = asked.result;
      result = await callTool(routed.presenter, 'send_back_round', {
        round_id: thirdId,
        note: 'Fix the trial run.',
        items: researchedItemsOf(TWO_QUESTIONS_ARGS),
        broken_run: attempt === 2,
      });
      await flush();
    }
    const payload = payloadOf(await third);

    expect(result).toEqual(textResult(formSentBackText(thirdId, 3)));
    expect(payload.rework).toMatchObject({ send_backs: { used: 3, of: 2 } });
    expect(await storedLines(routed, FORM_SEND_BACKS_PATH)).toHaveLength(3);
    await routed.harness.stop();
  });

  // Breaks if send_back_round takes an items entry with a blank note,
  // refuses an entry with research and no note, or a refused call ends the
  // round or writes the store.
  it.each([
    {
      case: 'a blank note',
      items: [
        researched('question', 1),
        { ...researched('question', 2), note: '   ' },
      ],
      expected: () => errorResult('Question 2: has an empty note.'),
      sendsBack: false,
    },
    {
      case: 'a poll the user alone answers',
      items: [
        researched('question', 1),
        researched('question', 2),
        { kind: 'poll', index: 1, note: 'Say why.' },
      ],
      polls: true,
      expected: () => errorResult('Poll 1: takes no send-back note.'),
      sendsBack: false,
    },
    {
      case: 'research and no note',
      items: [researched('question', 1), researched('question', 2)],
      expected: (roundId: string) => textResult(formSentBackText(roundId, 1)),
      sendsBack: true,
    },
  ])(
    'sendBackRound_FormItems_Refusals: $case',
    async ({ items, polls, expected, sendsBack }) => {
      const routed = startRouted({ unansweredPoll: polls === true });
      const asked = callAskRound(
        routed.worker,
        polls === true ? withPoll(TWO_QUESTIONS_ARGS) : TWO_QUESTIONS_ARGS,
      );
      await flush();
      const roundId = heldRoundId(routed);

      const result = await callTool(routed.presenter, 'send_back_round', {
        round_id: roundId,
        note: 'Research the names.',
        items,
      });
      await flush();

      expect(result).toEqual(expected(roundId));
      expect(asked.settled()).toBe(sendsBack);
      expect(await storedLines(routed, FORM_SEND_BACKS_PATH)).toHaveLength(
        sendsBack ? 1 : 0,
      );
      await routed.harness.stop();
    },
  );

  // Breaks if a look form whose looks all pass is refused a form send-back,
  // drops a look's pass verdict, or counts it toward the look's send-backs.
  it('sendBackRound_LookFormAllPass_TakesTheFormSendBack', async () => {
    const routed = startRouted();
    const asked = callAskRound(routed.worker, LOOK_ROUND_ARGS);
    await flush();
    const roundId = heldRoundId(routed);

    const result = await callTool(routed.presenter, 'send_back_round', {
      round_id: roundId,
      looks: [passOf(1)],
      items: LOOK_ROUND_ITEMS,
      note: 'Research the name.',
    });

    expect(result).toEqual(textResult(formSentBackText(roundId, 1)));
    expect(payloadOf(await asked.result).rework).toEqual({
      items: [],
      note: 'Research the name.',
      send_backs: { used: 1, of: 2 },
    });
    expect(await storedLines(routed, VERDICTS_PATH)).toEqual([
      expect.objectContaining({
        round: roundId,
        look: 'Shop popup',
        verdict: 'pass',
        action: 'pass',
      }),
    ]);
    expect(await storedLines(routed, FORM_SEND_BACKS_PATH)).toHaveLength(1);

    callAskRound(routed.worker, LOOK_ROUND_ARGS);
    await flush();
    const nextId = heldRoundId(routed);
    const passed = await callTool(routed.presenter, 'pass_round', {
      round_id: nextId,
      looks: [failOf(1)],
      items: LOOK_ROUND_ITEMS,
    });

    expect(passed).toEqual(
      errorResult(
        `Question 1 "Shop popup" failed the look critic with 0 of 2 send-backs used: call send_back_round with round_id ${nextId} so the asking agent fixes it before the user sees it.`,
      ),
    );
    await routed.harness.stop();
  });

  // Breaks if a look send-back drops the items' notes, or orders the rework
  // by call order or index alone in place of the kinds' order, then index.
  it('sendBackRound_MixedRework_OrdersByKindThenIndex', async () => {
    const routed = startRouted();
    const asked = callAskRound(routed.worker, {
      heading: 'Check the shop',
      overview: 'The popup is built.',
      questions: [FIRST_ROUND_ARGS.questions[0], LOOK_QUESTION],
      findings: [FINDING_ARGS],
    });
    await flush();

    await callTool(routed.presenter, 'send_back_round', {
      round_id: heldRoundId(routed),
      looks: [failOf(2)],
      items: [
        { ...researched('question', 1), note: 'Re-ask with the folder.' },
        { ...researched('finding', 1), note: 'Cite the cache rule.' },
      ],
    });

    expect(payloadOf(await asked.result).rework).toMatchObject({
      items: [
        {
          kind: 'finding',
          index: 1,
          title: 'Stale cache',
          note: 'Cite the cache rule.',
        },
        {
          kind: 'question',
          index: 1,
          title: 'Name',
          note: 'Re-ask with the folder.',
        },
        {
          kind: 'question',
          index: 2,
          title: 'Shop popup',
          checklist: [TITLE_WRONG],
          references: ['/refs/shop.png'],
        },
      ],
      send_backs: { used: 1, of: 2 },
    });
    await routed.harness.stop();
  });

  // Breaks if a failed store write fails the call, loses its sentence, puts
  // the two sentences out of order, or stops the round moving on.
  it.each([
    {
      case: 'pass_round',
      tool: 'pass_round',
      args: { looks: [passOf(1)] },
      fails: [VERDICTS_PATH],
      text: (roundId: string) => `${shownText(roundId)}${VERDICTS_NOT_SAVED}`,
      shows: true,
    },
    {
      case: 'send_back_round, a look send-back',
      tool: 'send_back_round',
      args: { looks: [failOf(1)] },
      fails: [VERDICTS_PATH],
      text: (roundId: string) =>
        `Round ${roundId} went back to "row-w title" unanswered with 1 look to fix; the user saw nothing. Send-backs used: 1 of 2. Its next form comes back to you for review.${VERDICTS_NOT_SAVED}`,
      shows: false,
    },
    {
      case: 'send_back_round, a form send-back',
      tool: 'send_back_round',
      args: { looks: [passOf(1)], note: 'Research the name.' },
      fails: [FORM_SEND_BACKS_PATH],
      text: (roundId: string) =>
        `${formSentBackText(roundId, 1)}${SEND_BACK_NOT_SAVED}`,
      shows: false,
    },
    {
      case: 'send_back_round, a form send-back with both stores failing',
      tool: 'send_back_round',
      args: { looks: [passOf(1)], note: 'Research the name.' },
      fails: [VERDICTS_PATH, FORM_SEND_BACKS_PATH],
      text: (roundId: string) =>
        `${formSentBackText(roundId, 1)}${SEND_BACK_NOT_SAVED}${VERDICTS_NOT_SAVED}`,
      shows: false,
    },
  ])(
    'reviewTools_AppendRejects_AddsTheNotSavedSentence: $case',
    async ({ tool, args, fails, text, shows }) => {
      const routed = startRouted();
      const asked = callAskRound(routed.worker, LOOK_ROUND_ARGS);
      await flush();
      const roundId = heldRoundId(routed);
      failStoreFiles(routed, 'append', fails);

      const result = await callTool(routed.presenter, tool, {
        round_id: roundId,
        items: LOOK_ROUND_ITEMS,
        ...args,
      });
      await flush();

      expect(result).toEqual(textResult(text(roundId)));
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
        ...LOOK_ROUND_ITEMS,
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
        'The title clips at small widths.\n\n**Look critic:** pass — 1 present, 0 wrong, 0 missing, 0 unknown',
    });
    await routed.harness.stop();
  });

  // Breaks if a review tool acts on a hold that moved to another presenter
  // while it read the store.
  it.each([
    {
      case: 'pass_round',
      tool: 'pass_round',
      seededSendBacks: 2,
      args: { looks: [failOf(1)] },
      gated: VERDICTS_PATH,
    },
    {
      case: 'send_back_round, a look send-back',
      tool: 'send_back_round',
      seededSendBacks: 0,
      args: { looks: [failOf(1)] },
      gated: VERDICTS_PATH,
    },
    {
      case: 'send_back_round, a form send-back',
      tool: 'send_back_round',
      seededSendBacks: 0,
      args: { looks: [passOf(1)], note: 'Research the name.' },
      gated: FORM_SEND_BACKS_PATH,
    },
  ])(
    'reviewTools_HoldMovesDuringTheRead_RefusesAndWritesNothing: $case',
    async ({ tool, seededSendBacks, args, gated }) => {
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
          if (path === gated) {
            await gate.promise;
          }
          return read(path);
        },
      );

      const result = callTool(routed.presenter, tool, {
        round_id: roundId,
        items: LOOK_ROUND_ITEMS,
        ...args,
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
      expect(
        (await storedLines(routed, VERDICTS_PATH)).slice(seeds.length),
      ).toEqual([]);
      expect(await storedLines(routed, FORM_SEND_BACKS_PATH)).toEqual([]);
      await routed.harness.stop();
    },
  );

  // Breaks if a review call goes through with an item that lacks research,
  // names the items out of kind order, by another noun or title, or in
  // another tool's words, or saves a review for a refused call.
  it.each([
    {
      case: 'pass_round',
      tool: 'pass_round',
      call: (roundId: string) => ({
        round_id: roundId,
        items: [researched('question', 1)],
      }),
      text: 'pass_round needs research on question 2 "Cache key", finding 1 "Null check". Send one items entry per answerable item with research { searches, findings, outcome }: searches the research searches you ran, findings the finding and decision ids you kept (at least one search when findings is empty), and outcome settled, forked, send_back or no_hits. An entry may carry research alone. A look sign-off and the app\'s repeat question need none.',
    },
    {
      case: 'answer_round',
      tool: 'answer_round',
      call: (roundId: string) => ({
        round_id: roundId,
        answers: [
          { ...researched('question', 1), entry: { choice: 1 } },
          { kind: 'question', index: 2, entry: { choice: 1 } },
          {
            kind: 'finding',
            index: 1,
            entry: { choice: 1, action: 'fix_now' },
          },
        ],
      }),
      text: 'answer_round needs research on question 2 "Cache key", finding 1 "Null check". Send research { searches, findings, outcome } beside each answer\'s entry: searches the research searches you ran, findings the finding and decision ids you kept (at least one search when findings is empty), and outcome settled, forked, send_back or no_hits.',
    },
    {
      case: 'send_back_round',
      tool: 'send_back_round',
      call: (roundId: string) => ({
        round_id: roundId,
        note: 'Research the cache.',
        items: [researched('question', 1)],
      }),
      text: 'send_back_round needs research on question 2 "Cache key", finding 1 "Null check". Send one items entry per answerable item with research { searches, findings, outcome }: searches the research searches you ran, findings the finding and decision ids you kept (at least one search when findings is empty), and outcome settled, forked, send_back or no_hits. An entry needs a note only for an item you send back. A look sign-off and the app\'s repeat question need none.',
    },
  ])(
    'reviewCalls_MissingResearch_RefusesNamingEachItem: $case',
    async ({ tool, call, text }) => {
      const routed = startRouted();
      const asked = callAskRound(routed.worker, CACHE_ROUND_ARGS);
      await flush();
      const roundId = heldRoundId(routed);

      const result = await callTool(routed.presenter, tool, call(roundId));
      await flush();

      expect(result).toEqual(errorResult(text));
      expect(heldRoundId(routed)).toBe(roundId);
      expect(asked.settled()).toBe(false);
      expect(await savedRound(routed, roundId)).toMatchObject({
        reviewed_by: null,
        review: null,
      });
      await routed.harness.stop();
    },
  );

  // Breaks if the research check runs ahead of a refusal that names another
  // call: a look still owed a send-back, a partial answer, or a blank note.
  it.each([
    {
      case: 'pass_round, a failing look with send-backs left',
      tool: 'pass_round',
      round: LOOK_ROUND_ARGS,
      call: (roundId: string) => ({ round_id: roundId, looks: [failOf(1)] }),
      text: (roundId: string) =>
        `Question 1 "Shop popup" failed the look critic with 0 of 2 send-backs used: call send_back_round with round_id ${roundId} so the asking agent fixes it before the user sees it.`,
    },
    {
      case: 'answer_round, a partial answer',
      tool: 'answer_round',
      round: TWO_QUESTIONS_ARGS,
      call: (roundId: string) => ({
        round_id: roundId,
        answers: [{ kind: 'question', index: 1, entry: { choice: 2 } }],
      }),
      text: () =>
        "answer_round answers every answerable item or none, and 1 item is left. To leave items to the user, call pass_round instead and send your pick for each item you are sure of as its recommend, with your reason in its rationale: an answer filled in the user's form is only ever the user's own.",
    },
    {
      case: 'send_back_round, a blank note',
      tool: 'send_back_round',
      round: TWO_QUESTIONS_ARGS,
      call: (roundId: string) => ({
        round_id: roundId,
        note: 'Research the names.',
        items: [{ kind: 'question', index: 2, note: '   ' }],
      }),
      text: () => 'Question 2: has an empty note.',
    },
  ])(
    'reviewCalls_ExistingRefusalComesBeforeResearch: $case',
    async ({ tool, round, call, text }) => {
      const routed = startRouted();
      callAskRound(routed.worker, round);
      await flush();
      const roundId = heldRoundId(routed);

      const result = await callTool(routed.presenter, tool, call(roundId));

      expect(result).toEqual(errorResult(text(roundId)));
      await routed.harness.stop();
    },
  );

  // Breaks if a research of the wrong shape passes, or its refusal loses the
  // item prefix or names another field.
  it.each([
    {
      case: 'research as text',
      tool: 'pass_round',
      research: 'searched the store',
      text: 'Question 1: research takes exactly searches, findings and outcome.',
    },
    {
      case: 'an extra key',
      tool: 'pass_round',
      research: { ...RESEARCH, forked: 'Two names fit.' },
      text: 'Question 1: research takes exactly searches, findings and outcome.',
    },
    {
      case: 'a blank search',
      tool: 'pass_round',
      research: { ...RESEARCH, searches: ['  '] },
      text: 'Question 1: research.searches must be a list of non-blank strings.',
    },
    {
      case: 'empty searches and findings',
      tool: 'pass_round',
      research: { ...RESEARCH, searches: [], findings: [] },
      text: 'Question 1: research.searches needs at least one search when research.findings is empty.',
    },
    {
      case: 'pass_round, outcome maybe',
      tool: 'pass_round',
      research: { ...RESEARCH, outcome: 'maybe' },
      text: 'Question 1: research.outcome must be settled, forked, send_back or no_hits.',
    },
    {
      case: 'answer_round, outcome maybe',
      tool: 'answer_round',
      research: { ...RESEARCH, outcome: 'maybe' },
      text: 'Question 1: research.outcome must be settled, forked, send_back or no_hits.',
    },
    {
      case: 'send_back_round, outcome maybe',
      tool: 'send_back_round',
      research: { ...RESEARCH, outcome: 'maybe' },
      text: 'Question 1: research.outcome must be settled, forked, send_back or no_hits.',
    },
  ])(
    'reviewCalls_MalformedResearch_RefusesAtTheItem: $case',
    async ({ tool, research, text }) => {
      const routed = startRouted();
      callAskRound(routed.worker);
      await flush();
      const roundId = heldRoundId(routed);
      const entry = { kind: 'question', index: 1, research };
      const calls: Record<string, object> = {
        pass_round: { round_id: roundId, items: [entry] },
        answer_round: {
          round_id: roundId,
          answers: [{ ...entry, entry: { choice: 1 } }],
        },
        send_back_round: {
          round_id: roundId,
          note: 'Research the name.',
          items: [entry],
        },
      };

      const result = await callTool(routed.presenter, tool, calls[tool]);

      expect(result).toEqual(errorResult(text));
      expect(await savedRound(routed, roundId)).toMatchObject({
        review: null,
      });
      await routed.harness.stop();
    },
  );

  // Breaks if a look sign-off or the app's repeat question is refused for
  // want of research, or research sent on an exempt item goes unchecked.
  it.each<{
    case: string;
    round: object;
    repeatDrawn?: boolean;
    args: object;
    expected: (roundId: string) => ToolResult;
  }>([
    {
      case: 'a look sign-off on pass_round',
      round: LOOK_ROUND_ARGS,
      args: { looks: [passOf(1)], items: LOOK_ROUND_ITEMS },
      expected: (roundId: string) => textResult(shownText(roundId)),
    },
    {
      case: "the app's repeat question on pass_round",
      round: TWO_QUESTIONS_ARGS,
      repeatDrawn: true,
      args: { items: [researched('question', 1), researched('question', 2)] },
      expected: (roundId: string) => textResult(shownText(roundId)),
    },
    {
      case: "a look sign-off's research with outcome maybe",
      round: LOOK_ROUND_ARGS,
      args: {
        looks: [passOf(1)],
        items: [
          {
            kind: 'question',
            index: 1,
            research: { ...RESEARCH, outcome: 'maybe' },
          },
          ...LOOK_ROUND_ITEMS,
        ],
      },
      expected: () =>
        errorResult(
          'Question 1: research.outcome must be settled, forked, send_back or no_hits.',
        ),
    },
  ])(
    'reviewCalls_ExemptItems_NeedNoResearch: $case',
    async ({ round, repeatDrawn, args, expected }) => {
      const routed = startRouted(
        repeatDrawn === true ? { settings: REPEAT_SETTINGS } : {},
      );
      if (repeatDrawn === true) {
        await seedRepeatSource(routed);
      }
      callAskRound(routed.worker, round);
      await flush();
      const roundId = heldRoundId(routed);

      const result = await callTool(routed.presenter, 'pass_round', {
        round_id: roundId,
        ...args,
      });

      expect(result).toEqual(expected(roundId));
      await routed.harness.stop();
    },
  );

  // Breaks if a send-back saves no research, saves an item's note in the
  // review, or lets an entry with no note into the rework.
  it.each([
    {
      case: 'a form send-back',
      round: TWO_QUESTIONS_ARGS,
      args: {
        note: 'Research the names.',
        items: [
          researched('question', 1),
          { ...researched('question', 2), note: 'Cite the folder rule.' },
        ],
      },
      reviewItems: [researched('question', 1), researched('question', 2)],
      reworkItems: [
        {
          kind: 'question',
          index: 2,
          title: 'Folder',
          note: 'Cite the folder rule.',
        },
      ],
      note: 'Research the names.',
    },
    {
      case: 'a look send-back',
      round: LOOK_ROUND_ARGS,
      args: {
        looks: [failOf(1)],
        items: [
          { ...researched('question', 2), note: 'Re-ask with the folder.' },
        ],
      },
      reviewItems: [researched('question', 2)],
      reworkItems: [
        {
          kind: 'question',
          index: 1,
          title: 'Shop popup',
          checklist: [TITLE_WRONG],
          references: ['/refs/shop.png'],
        },
        {
          kind: 'question',
          index: 2,
          title: 'Name',
          note: 'Re-ask with the folder.',
        },
      ],
      note: null,
    },
  ])(
    'sendBackRound_SavesResearchInTheReview: $case',
    async ({ round, args, reviewItems, reworkItems, note }) => {
      const routed = startRouted();
      const asked = callAskRound(routed.worker, round);
      await flush();
      const roundId = heldRoundId(routed);

      await callTool(routed.presenter, 'send_back_round', {
        round_id: roundId,
        ...args,
      });
      const payload = payloadOf(await asked.result);

      expect((payload.rework as { items: unknown }).items).toEqual(reworkItems);
      expect((await savedRound(routed, roundId)).review).toEqual({
        items: reviewItems,
        answers: null,
        note,
      });
      await routed.harness.stop();
    },
  );
});

describe('open forms after an app restart', () => {
  // Quits the app and starts it again; the function returned reads what the
  // new run has shown.
  async function restartApp(routed: ReturnType<typeof startRouted>) {
    await routed.harness.stop('quit');
    const shownBefore = routed.harness.sent.length;
    await routed.harness.restart();
    await flush();
    return () =>
      shownRounds(routed.harness.sent.slice(shownBefore)).map(
        ({ formId, sessionId, draft }) => ({ formId, sessionId, draft }),
      );
  }

  // Every row is one chat holds, so its round returns at once.
  const HELD_BY_CHAT = { profileOf: () => 'p' };

  // Breaks if only a collect reopens a saved open form: a round that returned
  // at once has no waiting call to bring it back.
  it("a session's own form comes back with its draft, and its answers wake the session once", async () => {
    const routed = startRouted({ ...HELD_BY_CHAT, route: null });
    await callAskRound(routed.worker).result;
    const formId = shownRounds(routed.harness.sent)[0]?.formId ?? '';
    await routed.harness.invoke('draft', formId, DENY_BODY);

    const shown = await restartApp(routed);

    expect(shown()).toEqual([
      {
        formId,
        sessionId: WORKER,
        draft: { ...DENY_BODY, memory_review_answers: [] },
      },
    ]);
    routed.harness.invoke('finish', formId, {
      kind: 'submitted',
      body: DENY_BODY,
    });
    await flush();
    expect(
      routed.sent.filter(({ text }) => text.includes(formId)),
    ).toHaveLength(1);
    await routed.harness.stop();
  });

  it('a form held for its manager comes back held, never shown to the user', async () => {
    const routed = startRouted(HELD_BY_CHAT);
    await callAskRound(routed.worker).result;
    const roundId = heldRoundId(routed);
    expect(roundId).not.toBe('');

    const shown = await restartApp(routed);

    expect(heldRoundId(routed)).toBe(roundId);
    expect(shown()).toEqual([]);
    await routed.harness.stop();
  });

  it('a form passed to the user comes back in the manager session', async () => {
    const routed = startRouted(HELD_BY_CHAT);
    await callAskRound(routed.worker).result;
    const formId = heldRoundId(routed);
    await callTool(routed.presenter, 'pass_round', {
      round_id: formId,
      items: researchedItemsOf(FIRST_ROUND_ARGS),
    });

    const shown = await restartApp(routed);

    expect(shown().map((form) => [form.formId, form.sessionId])).toEqual([
      [formId, PRESENTER],
    ]);
    await routed.harness.stop();
  });

  // Breaks if forms reopen before a held route can answer: the user would see
  // the form before its manager is known.
  it('a held form is not shown while its manager is not yet known', async () => {
    const routed = startRouted(HELD_BY_CHAT);
    await callAskRound(routed.worker).result;
    const roundId = heldRoundId(routed);
    const route = routed.sessions.routes.get(WORKER) as PresenterRoute;
    const read = Promise.withResolvers<void>();
    routed.sessions.routes.delete(WORKER);
    routed.sessions.holdPresenters(read.promise);

    const shown = await restartApp(routed);
    expect(shown()).toEqual([]);
    routed.sessions.routes.set(WORKER, route);
    read.resolve();
    await flush();

    expect(shown()).toEqual([]);
    expect(heldRoundId(routed)).toBe(roundId);
    await routed.harness.stop();
  });

  it.each([
    { case: 'an unpassed form', answered: false },
    { case: 'answers under review', answered: true },
  ])(
    '$case waits for its manager to settle, then is held for it again',
    async ({ answered }) => {
      const settled = Promise.withResolvers<void>();
      const routed = startRouted({
        ...HELD_BY_CHAT,
        settled: (id) =>
          id === PRESENTER ? settled.promise : Promise.resolve(),
      });
      await (answered
        ? submitHeldAnswers(routed)
        : callAskRound(routed.worker).result);
      const roundId = heldRoundId(routed);
      const sentBefore = routed.sent.length;
      await routed.harness.stop('quit');
      const shownBefore = shownRounds(routed.harness.sent).length;
      routed.chatRows.set(PRESENTER, chatRow(PRESENTER, false));

      await routed.harness.restart();
      await flush();
      expect(heldRoundId(routed)).toBe('');
      routed.chatRows.set(PRESENTER, chatRow(PRESENTER, true));
      settled.resolve();
      await flush();

      expect(heldRoundId(routed)).toBe(roundId);
      expect(shownRounds(routed.harness.sent)).toHaveLength(shownBefore);
      expect(routed.sent).toHaveLength(sentBefore);
      await routed.harness.stop();
    },
  );

  it.each([
    { case: 'unchanged, are not', typed: 'Sent before.', expected: [] },
    {
      case: 'changed since, are',
      typed: 'Typed since.',
      expected: ['Typed since.'],
    },
  ])(
    'notes a form was pre-filled with, $case published after a restart',
    async ({ typed, expected }) => {
      const routed = startRouted({ ...HELD_BY_CHAT, route: null });
      const published = () =>
        routed.harness.emitted
          .filter(({ event }) => event === 'forms.notesSubmitted')
          .flatMap(({ data }) => (data as { notes: FormNote[] }).notes)
          .map((note) => note.text);
      const newestId = () =>
        shownRounds(routed.harness.sent).at(-1)?.formId ?? '';
      const submit = async (note: string) => {
        routed.harness.invoke('finish', newestId(), {
          kind: 'submitted',
          body: { ...DENY_BODY, note },
        });
        await flush();
      };
      await callAskRound(routed.worker).result;
      await submit('Sent before.');
      await callAskRound(routed.worker2).result;
      const formId = newestId();
      await routed.harness.invoke('draft', formId, {
        ...DENY_BODY,
        note: typed,
      });
      expect(published()).toEqual(['Sent before.']);

      const shown = await restartApp(routed);
      expect(shown().map((form) => form.formId)).toEqual([formId]);
      await submit(typed);

      expect(published().slice(1)).toEqual(expected);
      await routed.harness.stop();
    },
  );

  // Breaks if the submit is not saved as one: the user would be asked again.
  it('answers under review come back to the manager, not to the user', async () => {
    const routed = startRouted(HELD_BY_CHAT);
    const { roundId } = await submitHeldAnswers(routed);
    const handOffKey = routed.requests.at(-1)?.key;
    const requestsBefore = routed.requests.length;

    const shown = await restartApp(routed);
    const keysAfter = routed.requests
      .slice(requestsBefore)
      .map((request) => request.key);
    await callTool(routed.presenter, 'release_round', { round_id: roundId });

    expect(shown()).toEqual([]);
    expect(handOffKey).toContain(roundId);
    expect(keysAfter).toEqual([handOffKey]);
    expect(await savedRound(routed, roundId)).toMatchObject({
      outcome: 'submitted',
      body: DENY_BODY,
    });
    await routed.harness.stop();
  });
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
