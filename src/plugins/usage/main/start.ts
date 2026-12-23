import { MAIN_AGENT_ID } from '../../../contracts/agent';
import { coreAgentHarnessesSlot } from '../../../contracts/core-state';
import type { Disposable } from '../../../contracts/disposable';
import type {
  ChannelShape,
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import { isFakeAgentHarness } from '../../../shared/fake-agent-harness';
import {
  listedHarnesses,
  type RegisteredProfile,
  registeredProfiles,
} from '../../../shared/harness-profiles';
import { isSameJson } from '../../../shared/json';
import { type ChatMainEvents, chatMainKey } from '../../chat/contract';
import {
  type SessionsMainEvents,
  sessionsMainKey,
  sessionsSelectionSlot,
} from '../../sessions/contract';
import { type UsageSnapshot, usageSnapshotSlot } from '../contract';
import layoutTypes from '../layouts/layout.d.ts?raw';
import { usageManifest } from '../manifest';
import { registerDemoSteps } from './demo-steps';
import { addDriveActions } from './drive-actions';
import { createPlanPoller, type PlanPoller } from './plan-poller';
import { usageSelfTestScript } from './selftest-script';
import { readSpendCommand } from './spend-command';
import { readSpendLineEntries } from './spend-line-entries';
import { createSpendPoller, type SpendPoller } from './spend-poller';
import {
  EMPTY_USAGE_STATE,
  type UsageState,
  withCarriedConversation,
  withLiveRows,
  withoutCarriedSpend,
  withoutSession,
  withPollResult,
  withProfiles,
  withSessionCompaction,
  withSessionUsage,
  withSpendLines,
  withSpendResult,
} from './usage-store';

type UsageApi = MainApi<
  typeof usageManifest,
  ChannelShape,
  Record<never, never>,
  QualifiedEvents<'chat', ChatMainEvents> &
    QualifiedEvents<'sessions', SessionsMainEvents>
>;

// Registers usage's layouts. Writes the usage snapshot to `usage.snapshot` at
// start when the slot holds none, and on every change. Seeds a plan per registered harness profile, polls each
// through its own harness every `pollIntervalSeconds` (rescheduled on a settings change), runs a round at once when
// `core.agentHarnesses` changes the profiles the last round read, and
// hears `chat.planUsage` (live rows), `chat.sessionOpened` (a session's
// profile), `chat.conversationCarried` (the ended conversation's spend stays on
// its row), `chat.sessionCleared` (a clear drops that carried spend), `chat.agentEvent` (the main agent's `usage`, and each compaction's
// start and end, and a live turn end on a profile with a signed-out row, which polls soon) and `sessions.ended`.
// Each good poll reports the profile's login to `chat.loginWorked`. Reads each due `spendLines` entry on every poll
// round, settings change and `refreshSpendLines`. It hands the self-test its script, and
// in a drive run it adds the drive actions; a seed from either replaces the
// snapshot and stops both pollers for the run, while live rows, usage events and
// compaction events still fold. The script's `sessionUsage` waits for a
// session's first `usage` event in the store, and its `compactions` hold and
// release every fake harness's compactions. The Usage demo step shows a sample
// in the slot over the real snapshot until its dispose or the part's, while
// the poller and the folds keep building the real one, which the script, the
// drive actions and `sessionUsage` read.
export const usageMainPart: MainPart<typeof usageManifest> = {
  manifest: usageManifest,
  start(api: UsageApi) {
    const { services, events } = api;
    api.layouts.register({ layoutTypes });
    const chat = api.dependency(chatMainKey);
    const sessions = api.dependency(sessionsMainKey);
    const writer = api.state.publish(usageSnapshotSlot);
    if (writer.get() === undefined) {
      writer.set(EMPTY_USAGE_STATE.snapshot);
    }
    // The snapshot the folds build; the slot shows `sample` over it while one
    // shows.
    let real = writer.get() ?? EMPTY_USAGE_STATE.snapshot;
    let sample: { snapshot: UsageSnapshot } | null = null;
    const snapshot = () => real;
    const showSample = (shown: UsageSnapshot): Disposable => {
      const handle = { snapshot: shown };
      sample = handle;
      writer.set(shown);
      return {
        dispose() {
          if (sample === handle) {
            sample = null;
            writer.set(real);
          }
        },
      };
    };
    let held = EMPTY_USAGE_STATE.held;
    let spends = EMPTY_USAGE_STATE.spends;
    const currentState = (): UsageState => ({
      snapshot: snapshot(),
      held,
      spends,
    });
    // `sessionUsage` callers still waiting, each for its session's usage.
    const usageWaits: { sessionId: string; resolve: () => void }[] = [];
    const holdsUsage = (sessionId: string) =>
      snapshot().sessions.some(
        (session) => session.sessionId === sessionId && session.usage !== null,
      );
    const resolveUsageWaits = () => {
      const met = usageWaits.filter((wait) => holdsUsage(wait.sessionId));
      for (const wait of met) {
        usageWaits.splice(usageWaits.indexOf(wait), 1);
        wait.resolve();
      }
    };
    const apply = (next: UsageState) => {
      const changed = next.snapshot !== real;
      held = next.held;
      spends = next.spends;
      if (changed) {
        real = next.snapshot;
        if (sample === null) {
          writer.set(real);
        }
        resolveUsageWaits();
      }
    };
    const sessionUsage = (sessionId: string) =>
      holdsUsage(sessionId)
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            usageWaits.push({ sessionId, resolve });
          });
    const harnessSlot = api.state.read(coreAgentHarnessesSlot);
    const profiles = () =>
      registeredProfiles(listedHarnesses(harnessSlot.all()));
    apply(withProfiles(currentState(), profiles()));
    events.on('chat.planUsage', ({ profileDir, update }) =>
      apply(withLiveRows(currentState(), profileDir, update)),
    );
    events.on(
      'chat.sessionOpened',
      ({ sessionId, profileDir, hostSessionId }) =>
        apply(
          withSessionUsage(
            currentState(),
            sessionId,
            profileDir,
            hostSessionId,
            null,
          ),
        ),
    );
    events.on(
      'chat.conversationCarried',
      ({ sessionId, fromHostSessionId, toHostSessionId }) =>
        apply(
          withCarriedConversation(
            currentState(),
            sessionId,
            fromHostSessionId,
            toHostSessionId,
          ),
        ),
    );
    events.on('chat.sessionCleared', ({ sessionId }) =>
      apply(withoutCarriedSpend(currentState(), sessionId)),
    );
    events.on('chat.agentEvent', (agentEvent) => {
      const { sessionId, profileDir, hostSessionId, event } = agentEvent;
      if (event.type === 'usage' && event.agentId === MAIN_AGENT_ID) {
        apply(
          withSessionUsage(
            currentState(),
            sessionId,
            profileDir,
            hostSessionId,
            event,
          ),
        );
      } else if (event.type === 'compactionStarted') {
        apply(
          withSessionCompaction(currentState(), sessionId, profileDir, {
            trigger: event.trigger,
            startedAt: event.at,
          }),
        );
      } else if (event.type === 'compactionEnded') {
        apply(
          withSessionCompaction(currentState(), sessionId, profileDir, null),
        );
      }
    });
    events.on('chat.agentEvent', ({ profileDir, event, replayed }) => {
      const endsALiveTurn = event.type === 'turnEnded' && !replayed;
      if (!endsALiveTurn || profileDir === null) {
        return;
      }
      if (chat.isSignedOut(profileDir)) {
        poller?.pollSoon();
      }
    });
    events.on('sessions.ended', ({ sessionId }) =>
      apply(withoutSession(currentState(), sessionId)),
    );
    const spendEntries = () => readSpendLineEntries(api.settings().spendLines);
    let spendPoller: SpendPoller | null = createSpendPoller({
      clock: services.clock,
      entries: spendEntries,
      read: (entry) => readSpendCommand(services, entry.command, entry.args),
      polled: (entry, result) => {
        if (!result.ok) {
          services.log(`spend line ${entry.label} failed: ${result.error}`);
        }
        apply(withSpendResult(currentState(), entry.key, result));
      },
    });
    const refreshSpendLines = () => {
      if (spendPoller !== null) {
        apply(withSpendLines(currentState(), spendEntries()));
        void spendPoller.pollDue();
      }
    };
    // The profiles the last round read, from its `roundStarted`.
    let lastRoundProfiles: readonly RegisteredProfile[] = [];
    let poller: PlanPoller | null = createPlanPoller({
      timers: services.timers,
      clock: services.clock,
      profiles,
      intervalSeconds: () => api.settings().pollIntervalSeconds,
      planUsage: (profile) => {
        const harness = services.agentHarnesses.get(profile.harnessId);
        return harness === null
          ? Promise.reject(new Error(`no agent harness "${profile.harnessId}"`))
          : harness.planUsage(profile.configDir);
      },
      roundStarted: (roundProfiles) => {
        lastRoundProfiles = roundProfiles;
        apply(withProfiles(currentState(), roundProfiles));
        refreshSpendLines();
      },
      polled: (profile, result) => {
        if (result.ok) {
          chat.loginWorked(profile.configDir, result.usage.at);
        } else {
          services.log(`poll ${profile.name} failed: ${result.error}`);
        }
        apply(withPollResult(currentState(), profile.configDir, result));
      },
    });
    const seed = (fixture: UsageSnapshot) => {
      poller?.dispose();
      poller = null;
      spendPoller?.dispose();
      spendPoller = null;
      apply({ ...EMPTY_USAGE_STATE, snapshot: fixture });
    };
    const pollNow = () =>
      poller === null
        ? Promise.reject(
            new Error('usage.seed stopped the poller for this run'),
          )
        : poller.pollNow();
    api.onSettingsChanged(() => {
      poller?.reschedule();
      refreshSpendLines();
    });
    harnessSlot.on(() => {
      if (poller !== null && !isSameJson(profiles(), lastRoundProfiles)) {
        void poller.pollNow();
      }
    });
    poller.start();
    registerDemoSteps(services, { clock: services.clock, showSample });
    const fakeHarnesses = services.agentHarnesses
      .list()
      .filter(isFakeAgentHarness);
    services.selfTest?.run(
      usageSelfTestScript({
        homeDir: services.homeDir,
        files: services.files,
        paths: services.paths,
        chat,
        sessions,
        clock: services.clock,
        snapshot,
        seed,
        sessionUsage,
        compactions: {
          hold() {
            for (const fake of fakeHarnesses) {
              fake.holdCompactions();
            }
          },
          release() {
            for (const fake of fakeHarnesses) {
              fake.releaseCompactions();
            }
          },
        },
      }),
    );
    if (api.drive !== null) {
      addDriveActions(api.drive, {
        clock: services.clock,
        selectedSessionId: () =>
          api.state.read(sessionsSelectionSlot).get() ?? null,
        snapshot,
        seed,
        pollNow,
        harnesses: services.agentHarnesses,
      });
    }
    return {
      commands: { refreshSpendLines },
      dispose() {
        poller?.dispose();
        spendPoller?.dispose();
        if (sample !== null) {
          sample = null;
          writer.set(real);
        }
      },
    };
  },
};
