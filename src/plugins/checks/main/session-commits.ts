import type { ChecksMainExports } from '../contract';
import type { CheckRuns } from './check-runs';
import { judgedCommits, type PushStateDeps } from './commit-push-state';
import type { OwnCommits } from './own-commits';

export interface SessionCommitsDeps extends PushStateDeps {
  runs: Pick<CheckRuns, 'commitCallsHeard' | 'recorded' | 'wasOpened'>;
  ownCommits: Pick<
    OwnCommits,
    | 'commitsOf'
    | 'unresolvedOf'
    | 'retryUnread'
    | 'resolveUnresolved'
    | 'unreadOf'
    | 'markPushed'
  >;
}

// Answers `commitsOf`: waits for the session's commit calls, reads again those
// git failed for, looks its unresolved shas up again, judges its commits and
// the named ones, and saves those newly pushed.
export function createSessionCommits({
  git,
  paths,
  runs,
  ownCommits,
}: SessionCommitsDeps): Pick<ChecksMainExports, 'commitsOf'> {
  return {
    async commitsOf(sessionId, named) {
      await runs.commitCallsHeard(sessionId);
      const { roots } = await runs.recorded(sessionId);
      await ownCommits.retryUnread(sessionId);
      await ownCommits.resolveUnresolved(sessionId, roots);
      const recorded = await ownCommits.commitsOf(sessionId);
      const unresolved = await ownCommits.unresolvedOf(sessionId);
      const unread = await ownCommits.unreadOf(sessionId);
      const commits = await judgedCommits(
        { git, paths },
        recorded,
        unresolved,
        named,
        roots,
      );
      ownCommits.markPushed(
        sessionId,
        commits.filter(({ state }) => state === 'pushed'),
      );
      const isNothingKnown =
        !runs.wasOpened(sessionId) &&
        recorded.length === 0 &&
        unresolved.length === 0;
      if (isNothingKnown) {
        unread.push(
          'The app has not watched this session since it last started, and no commit of it is on record.',
        );
      }
      return { commits, unread };
    },
  };
}
