import type { ChecksContribution } from '../../../contracts/contributions';
import type {
  ChannelShape,
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import {
  CHAT_PREVIEW_HOST_ID,
  type ChatMainEvents,
  chatEntriesSlot,
} from '../../chat/contract';
import { contributionsMainKey } from '../../contributions/contract';
import type { SessionsMainEvents } from '../../sessions/contract';
import type { ChecksMainExports } from '../contract';
import { checksManifest } from '../manifest';
import { createCheckRuns } from './check-runs';
import { checksReader, mergedChecks } from './checks-reader';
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
// agent events and entries, its folder from `chat.sessionOpened`; forgets a
// session on `sessions.closed`, `sessions.ended` and `chat.sessionClosed`, and
// on `chat.sessionCleared`, after which its folder's clone joins again; and
// exports `factsOf`.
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

    const runs = createCheckRuns({
      git: services.git,
      files: services.files,
      entries: api.state.read(chatEntriesSlot),
      paths: services.paths,
      homeDir: services.homeDir,
      now: () => services.clock.now(),
      log: services.log,
      commands: () => checks.commands,
    });
    const facts = createSessionFacts({
      git: services.git,
      files: services.files,
      runs,
      checks: () => checks,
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
      exports: (): ChecksMainExports => facts,
      async dispose() {
        await runs.settled();
      },
    };
  },
};
