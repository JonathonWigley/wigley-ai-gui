import { describe, expect, it, vi } from 'vitest';
import { fakeDriveHost } from '../../../shared/fake-drive-host';
import { posixPaths } from '../../../shared/paths/posix-paths';
import {
  noCounts,
  startMainPart,
} from '../../../shared/plugin-part-harness.test-support';
import {
  fakeChat,
  fakeEndedEvent,
  fakeForms,
  fakeSessions,
  previewSessions,
  SUBMITTED,
  toolSessionsFake,
} from '../../agent-form-fakes.test-support';
import type { ToolResult } from '../../sessions/contract';
import { sessionsMainPart } from '../../sessions/main/start';
import { type PrimerPayload, SAVED_PRIMERS_FOLDER } from '../contract';
import { SAMPLE_PRIMER_ARGS } from './fixtures';
import { parsePrimer, readPrimerBody } from './primer';
import { addDriveActions, primerMainPart } from './start';

describe('primer drive actions', () => {
  it('openPrimer connects a session with the fixture defaults', async () => {
    const drive = fakeDriveHost();
    const sessions = fakeSessions();
    addDriveActions(drive.host, sessions, fakeEndedEvent().on);

    expect(await drive.run('openPrimer')).toEqual({
      sessionId: 'drive-primer-1',
      rowId: 'row-drive-primer-1',
    });
    expect(sessions.connectedInfo).toEqual([
      {
        sessionId: 'drive-primer-1',
        projectDir: 'drive',
        harness: 'claude',
        rowId: null,
      },
    ]);
    expect(sessions.calls).toEqual([['open_primer', SAMPLE_PRIMER_ARGS]]);
  });

  it('openPrimer keeps an explicit null projectDir', async () => {
    const drive = fakeDriveHost();
    const sessions = fakeSessions();
    addDriveActions(drive.host, sessions, fakeEndedEvent().on);

    await drive.run('openPrimer', { projectDir: null });

    expect(sessions.connectedInfo[0]?.projectDir).toBeNull();
  });

  it('openPrimer reuses a live session and connects a fresh one once it ended', async () => {
    const drive = fakeDriveHost();
    const sessions = fakeSessions();
    const ended = fakeEndedEvent();
    addDriveActions(drive.host, sessions, ended.on);
    await drive.run('openPrimer', { sessionId: 's' });
    await drive.run('openPrimer', { sessionId: 's' });
    expect(sessions.connectedInfo).toHaveLength(1);

    ended.emit('row-s');
    await drive.run('openPrimer', { sessionId: 's' });

    expect(sessions.connectedInfo).toHaveLength(2);
  });

  it('openPrimer rejects a field of the wrong type', async () => {
    const drive = fakeDriveHost();
    addDriveActions(drive.host, fakeSessions(), fakeEndedEvent().on);

    await expect(drive.run('openPrimer', { sessionId: 1 })).rejects.toThrow(
      'sessionId',
    );
    await expect(drive.run('openPrimer', 'x')).rejects.toThrow('args');
  });

  it('answers is pending until the primer resolves, then its result', async () => {
    const drive = fakeDriveHost();
    const sessions = fakeSessions();
    addDriveActions(drive.host, sessions, fakeEndedEvent().on);
    await drive.run('openPrimer', { sessionId: 's' });

    expect(await drive.run('answers', { sessionId: 's' })).toEqual({
      pending: true,
    });
    sessions.answers[0]?.(SUBMITTED);
    await Promise.resolve();

    expect(await drive.run('answers', { sessionId: 's' })).toEqual(SUBMITTED);
    await expect(drive.run('answers', {})).rejects.toThrow('sessionId');
  });
});

// Lets an open run once the primer folder's first read settles.
function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('primer main part', () => {
  it('stops with nothing live and starts again', async () => {
    const harness = startMainPart(primerMainPart, {
      parts: [sessionsMainPart],
      dependencies: [fakeChat(), fakeForms().dependency],
    });
    expect(harness.counts().registrations).toBeGreaterThan(0);

    await harness.stop();
    expect(harness.counts()).toEqual(noCounts);

    // The real sessions part throws on a tool name still contributed.
    await harness.restart();
    await harness.stop();
  });

  it('stop removes the drive actions and settles each open primer with the error', async () => {
    const homeDir = '/home/user';
    const harness = startMainPart(primerMainPart, {
      parts: [sessionsMainPart],
      dependencies: [fakeChat(), fakeForms().dependency],
      drive: true,
      services: {
        homeDir,
        alerts: { setOpenCount() {} },
        git: { originRepoName: () => Promise.resolve(null) } as never,
      },
    });
    const answers = harness.drive?.actions.get('answers');
    await harness.drive?.run('openPrimer', { sessionId: 'a' });
    await harness.drive?.run('openPrimer', { sessionId: 'b' });
    await flush();

    await harness.stop();

    expect(
      harness.sent.filter((sent) => sent.message === 'formClosed'),
    ).toHaveLength(2);
    expect([...(harness.drive?.actions.keys() ?? [])]).toEqual([]);
    await expect(answers?.run({ sessionId: 'a' })).rejects.toThrow(
      /open_primer/,
    );
    await expect(answers?.run({ sessionId: 'b' })).rejects.toThrow(
      /open_primer/,
    );
  });

  // Breaks if the quit does not wait for the queued write.
  it('a quit leaves each open primer open on disk and in the window, for the relay to send again', async () => {
    const homeDir = '/home/user';
    const harness = startMainPart(primerMainPart, {
      parts: [sessionsMainPart],
      dependencies: [fakeChat(), fakeForms().dependency],
      drive: true,
      services: {
        homeDir,
        alerts: { setOpenCount() {} },
        git: { originRepoName: () => Promise.resolve(null) } as never,
      },
    });
    const primersDir = posixPaths.join(homeDir, SAVED_PRIMERS_FOLDER);
    const held = Promise.withResolvers<void>();
    const write = harness.files.write;
    vi.spyOn(harness.files, 'write').mockImplementation(async (path, text) => {
      if (path.startsWith(primersDir)) {
        await held.promise;
      }
      await write(path, text);
    });
    await harness.drive?.run('openPrimer', { sessionId: 'a' });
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
      (await harness.files.list(primersDir)).map(
        async (entry) =>
          JSON.parse(
            await harness.files.read(posixPaths.join(primersDir, entry.path)),
          ).outcome,
      ),
    );
    expect(outcomes).toEqual(['open']);
    expect(
      harness.sent.filter((sent) => sent.message === 'formClosed'),
    ).toEqual([]);
  });

  // Breaks if a primer left open waits for a call to come back.
  it('an open primer comes back after a quit and restart, once its row settles', async () => {
    const sessions = toolSessionsFake();
    const settled = Promise.withResolvers<void>();
    const harness = startMainPart(primerMainPart, {
      dependencies: [
        fakeChat(undefined, {
          profileOf: () => 'p',
          settled: () => settled.promise,
        }),
        sessions.dependency,
        fakeForms().dependency,
      ],
      services: {
        homeDir: '/home/user',
        alerts: { setOpenCount() {} },
        git: { originRepoName: () => Promise.resolve(null) } as never,
      },
    });
    const shownIds = () =>
      harness.sent
        .filter((sent) => sent.message === 'formShown')
        .map((sent) => (sent.data as { formId: string }).formId);
    await sessions.connect('a').call('open_primer', SAMPLE_PRIMER_ARGS, {
      toolUseId: null,
      signal: new AbortController().signal,
    });
    const [formId] = shownIds();

    await harness.stop('quit');
    await harness.restart();
    await flush();
    expect(shownIds()).toEqual([formId]);
    settled.resolve();
    await flush();

    expect(shownIds()).toEqual([formId, formId]);
    await harness.stop();
  });

  it('mayStop names the open primer until it resolves', async () => {
    const homeDir = '/home/user';
    const harness = startMainPart(primerMainPart, {
      parts: [sessionsMainPart],
      dependencies: [fakeChat(), fakeForms().dependency],
      drive: true,
      services: {
        homeDir,
        alerts: { setOpenCount() {} },
        git: { originRepoName: () => Promise.resolve(null) } as never,
      },
    });
    await harness.drive?.run('openPrimer', { sessionId: 'a' });
    await flush();
    const [shown] = harness.sent
      .filter((sent) => sent.message === 'formShown')
      .map((sent) => sent.data as { formId: string; label: string });

    expect(harness.started().mayStop?.()).toBe(
      `Finish or cancel ${shown.label}'s primer first`,
    );
    harness.invoke('finish', shown.formId, { kind: 'cancelled', body: {} });
    expect(harness.started().mayStop?.()).toBeNull();

    await harness.stop();
  });

  it("stop ends the open preview's session", async () => {
    const sessions = previewSessions();
    const harness = startMainPart(primerMainPart, {
      dependencies: [fakeChat(), sessions.dependency, fakeForms().dependency],
    });
    harness.invoke('openPreview');

    await harness.stop();

    expect(sessions.end).toHaveBeenCalledTimes(1);
  });

  // Breaks if a preview that refuses to end is swallowed on a quit.
  it('a quit whose preview refuses to end still rejects once stopped', async () => {
    const sessions = previewSessions();
    sessions.end.mockImplementation(() => {
      throw new Error('end refused');
    });
    const harness = startMainPart(primerMainPart, {
      dependencies: [fakeChat(), sessions.dependency, fakeForms().dependency],
    });
    harness.invoke('openPreview');

    await expect(harness.stop('quit')).rejects.toThrow('end refused');

    expect(sessions.end).toHaveBeenCalledTimes(1);
  });

  // Breaks if the primer contribution marks the collect tool as reaching the
  // user, or drops the open tool's mark.
  it('contributes only open_primer as reaching the user', async () => {
    const sessions = previewSessions();
    const harness = startMainPart(primerMainPart, {
      dependencies: [fakeChat(), sessions.dependency, fakeForms().dependency],
      services: { homeDir: '/home/user' },
    });

    const contribution = sessions.contributions.find(({ tools }) =>
      tools.some((tool) => tool.name === 'open_primer'),
    );

    expect(contribution?.options?.reachesUser).toEqual(['open_primer']);
    await harness.stop();
  });

  // Breaks if the primer's service loses its routing, or a reviewing route
  // holds a primer.
  it('routedOwner_PrimerShowsInPresenter', async () => {
    const sessions = toolSessionsFake(
      new Map([
        [
          'row-w',
          {
            presentIn: 'row-mgr',
            reviews: true,
            hooks: [],
          },
        ],
      ]),
    );
    const harness = startMainPart(primerMainPart, {
      dependencies: [fakeChat(), sessions.dependency, fakeForms().dependency],
      services: {
        homeDir: '/home/user',
        alerts: { setOpenCount() {} },
        git: { originRepoName: () => Promise.resolve(null) } as never,
      },
    });

    void sessions
      .connect('row-w')
      .call('open_primer', SAMPLE_PRIMER_ARGS, {
        toolUseId: null,
        signal: new AbortController().signal,
      })
      .catch(() => undefined);
    await flush();

    expect(
      harness.sent
        .filter((sent) => sent.message === 'formShown')
        .map((sent) => sent.data),
    ).toEqual([
      expect.objectContaining({
        sessionId: 'row-mgr',
        ownerSessionId: 'row-w',
        label: 'Primer from row-w title',
      }),
    ]);
    await harness.stop();
  });

  // Breaks if the start registers no source with forms, or one that ignores
  // the primer's session or still counts the primer once it is answered.
  it('registersItsOpenPrimersWithForms', async () => {
    const sessions = toolSessionsFake();
    const forms = fakeForms();
    const harness = startMainPart(primerMainPart, {
      dependencies: [fakeChat(), sessions.dependency, forms.dependency],
      services: {
        homeDir: '/home/user',
        alerts: { setOpenCount() {} },
        git: { originRepoName: () => Promise.resolve(null) } as never,
      },
    });
    void sessions
      .connect('row-a')
      .call('open_primer', SAMPLE_PRIMER_ARGS, {
        toolUseId: null,
        signal: new AbortController().signal,
      })
      .catch(() => undefined);
    await flush();
    const [shown] = harness.sent
      .filter((sent) => sent.message === 'formShown')
      .map((sent) => sent.data as { formId: string });
    const whileOpen = [forms.hasOpenForm('row-a'), forms.hasOpenForm('row-b')];

    harness.invoke('finish', shown.formId, { kind: 'cancelled', body: {} });

    expect({ whileOpen, answered: forms.hasOpenForm('row-a') }).toEqual({
      whileOpen: [true, false],
      answered: false,
    });
    await harness.stop();
  });

  // Breaks if a primer of a session chat owns waits for the user, its finish
  // wakes no session, or the collect after the wake misses the user's edits.
  it('sessionTheAppCanWake_OpenReturnsAtOnceAndTheWakeLeadsToTheAnswers', async () => {
    const sent: { sessionId: string; text: string; into: boolean }[] = [];
    const sessions = toolSessionsFake();
    const harness = startMainPart(primerMainPart, {
      dependencies: [
        fakeChat(undefined, { sent, profileOf: () => 'claude' }),
        sessions.dependency,
        fakeForms().dependency,
      ],
      services: {
        homeDir: '/home/user',
        alerts: { setOpenCount() {} },
        git: { originRepoName: () => Promise.resolve(null) } as never,
      },
    });
    const toolSession = sessions.connect('row-a');
    const outcomeOf = (result: ToolResult) =>
      (result.structuredContent as unknown as PrimerPayload).outcome;
    const context = { toolUseId: null, signal: new AbortController().signal };

    const opened = await toolSession.call(
      'open_primer',
      SAMPLE_PRIMER_ARGS,
      context,
    );
    const [shown] = harness.sent
      .filter((each) => each.message === 'formShown')
      .map((each) => each.data as { formId: string });
    const primer = parsePrimer(SAMPLE_PRIMER_ARGS);
    const edited = readPrimerBody(primer, {
      entries: [{ id: primer.entries[0].id, comment: 'Only after the demo' }],
    });
    harness.invoke('finish', shown.formId, {
      kind: 'submitted',
      body: edited,
    });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    const collected = await toolSession.call(
      'collect_last_primer',
      {},
      context,
    );

    expect({
      opened: outcomeOf(opened),
      woke: sent.map(({ sessionId, into }) => ({ sessionId, into })),
      collected: outcomeOf(collected),
      entries: (collected.structuredContent as unknown as PrimerPayload)
        .entries,
    }).toEqual({
      opened: 'open',
      woke: [{ sessionId: 'row-a', into: true }],
      collected: 'submitted',
      entries: edited.entries,
    });
    await harness.stop();
  });
});
