import type { ChecksContribution } from '../../../contracts/contributions';
import type {
  ChannelShape,
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import { isJsonObject } from '../../../shared/json';
import {
  CHAT_PREVIEW_HOST_ID,
  type ChatMainEvents,
  chatEntriesSlot,
} from '../../chat/contract';
import { contributionsMainKey } from '../../contributions/contract';
import {
  type SessionsMainEvents,
  sessionsMainKey,
} from '../../sessions/contract';
import {
  type BashCallHookRequest,
  CHECKS_HOOK_BASH_CALL,
  type ChecksMainExports,
} from '../contract';
import { checksManifest } from '../manifest';
import { createCheckRuns } from './check-runs';
import { checksReader, mergedChecks } from './checks-reader';
import { unpushedCommits } from './commit-push-state';
import { createOwnCommits } from './own-commits';
import { createSessionFacts } from './session-facts';

type ChecksApi = MainApi<
  typeof checksManifest,
  ChannelShape,
  Record<never, never>,
  QualifiedEvents<'chat', ChatMainEvents> &
    QualifiedEvents<'sessions', SessionsMainEvents>
>;

// Registers the `checks` reader with `contributions` and merges every
// strategy's checks; records each session's check runs and roots from chat's
// agent events and entries, its folder from `chat.sessionOpened`, the folder
// each Bash call starts in from the `checks.bashCall` hook, and the
// commits its Bash calls make, those a re-attach replays included, kept in the
// plugin's data folder; forgets a
// session's runs and roots, never its commits, on `sessions.closed`,
// `sessions.ended` and `chat.sessionClosed`, and on `chat.sessionCleared`,
// after which its folder's clone joins again; and exports `factsOf` and
// `pushStateOf`.
export const checksMainPart: MainPart<typeof checksManifest> = {
  manifest: checksManifest,
  start(api: ChecksApi) {
    const { services } = api;
    const contributions = api.dependency(contributionsMainKey);
    // Empty until the first scan settles, then every strategy's, merged.
    let checks: ChecksContribution = { commands: [], testFiles: [] };
    const applyStrategies = () => {
      checks = mergedChecks(
        contributions.strategies<ChecksContribution>('checks'),
      );
    };
    contributions.registerFeature('checks', checksReader);
    contributions.onChanged('checks', applyStrategies);
    void contributions.ready.then(applyStrategies);

    const ownCommits = createOwnCommits({
      git: services.git,
      data: api.data,
      paths: services.paths,
      homeDir: services.homeDir,
      now: () => services.clock.now(),
      log: services.log,
    });
    const runs = createCheckRuns({
      git: services.git,
      files: services.files,
      entries: api.state.read(chatEntriesSlot),
      paths: services.paths,
      homeDir: services.homeDir,
      now: () => services.clock.now(),
      log: services.log,
      commands: () => checks.commands,
      onBashCall: (sessionId, call) => ownCommits.bashCall(sessionId, call),
    });
    const facts = createSessionFacts({
      git: services.git,
      files: services.files,
      runs,
      checks: () => checks,
    });

    api
      .dependency(sessionsMainKey)
      .addHookHandler(CHECKS_HOOK_BASH_CALL, async (session, request) => {
        const call = bashCallRequestOf(request);
        if (call !== null) {
          runs.bashCallCwd(session.id, call.toolUseId, call.cwd);
        }
        return {};
      });

    api.events.on('chat.agentEvent', (event) => runs.agentEvent(event));
    api.events.on(
      'chat.sessionOpened',
      ({ sessionId, hostSessionId, projectDir }) => {
        if (hostSessionId !== CHAT_PREVIEW_HOST_ID) {
          runs.sessionOpened(sessionId, projectDir);
        }
      },
    );
    const forget = ({ sessionId }: { sessionId: string }): void =>
      runs.forget(sessionId);
    api.events.on('sessions.closed', forget);
    api.events.on('sessions.ended', forget);
    api.events.on('chat.sessionClosed', forget);
    api.events.on('chat.sessionCleared', ({ sessionId, projectDir }) => {
      runs.forget(sessionId);
      runs.sessionOpened(sessionId, projectDir);
    });

    return {
      commands: {},
      exports: (): ChecksMainExports => ({
        ...facts,
        async pushStateOf(sessionId, named) {
          await runs.commitCallsHeard(sessionId);
          const commits = await ownCommits.commitsOf(sessionId);
          const unresolved = await ownCommits.unresolvedOf(sessionId);
          const unread = await ownCommits.unreadOf(sessionId);
          const { roots } = await runs.recorded(sessionId);
          const oncePushed = commits.filter(({ pushed }) => pushed === true);
          const isNotOncePushed = (sha: string): boolean =>
            !oncePushed.some((commit) =>
              commit.sha.startsWith(sha.toLowerCase()),
            );
          const { unpushed, pushed } = await unpushedCommits(
            { git: services.git, files: services.files },
            commits.filter((commit) => commit.pushed !== true),
            named.filter(isNotOncePushed),
            unresolved.filter(isNotOncePushed),
            [...roots, ...oncePushed],
          );
          ownCommits.markPushed(sessionId, pushed);
          const isNothingKnown =
            !runs.wasOpened(sessionId) &&
            commits.length === 0 &&
            unresolved.length === 0;
          if (isNothingKnown) {
            unread.push(
              'The app has not watched this session since it last started, and no commit of it is on record.',
            );
          }
          return { unpushed, unread };
        },
      }),
      async dispose() {
        await runs.settled();
        await ownCommits.settled();
      },
    };
  },
};

function bashCallRequestOf(request: unknown): BashCallHookRequest | null {
  if (!isJsonObject(request)) {
    return null;
  }
  const { toolUseId, cwd } = request;
  const isToolUseId = typeof toolUseId === 'string' && toolUseId !== '';
  const isCwd = typeof cwd === 'string' && cwd !== '';
  return isToolUseId && isCwd ? { toolUseId, cwd } : null;
}
