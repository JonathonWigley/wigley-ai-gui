import { definePlugin } from '../../shared/define-plugin';
import { strategyControlKind } from '../contributions/contract';

// Auto retro: each conversation the user ends, by closing its session or a /clear, after it sent a message, each
// finished compaction of a manager, and each `retroNow` a session runs queue the picked retro strategy's command,
// launched one at a time as an unattended chat row in that strategy's folder with a request file in its plugin data,
// shown in the side bar's Retro section and closed once its work ends or it ends before its first turn. Every queued
// retro, asks included, runs batched, one row per profile, `batchLeadMinutes` before the scheduled retro task's run,
// and each launched run's triggers are appended to `runs.jsonl`. It names `chat` for the close, clear, process-end
// and agent events, the profiles, the launch, the session state and entries, a restored row's history read and the close, `sessions` for the rows, their titles and the Retro
// section, `contributions` for the retro strategies and `mailbox` for a row's messages; it reads `managers` for its
// managers, links and `workerClosed`, `scheduling` for the scheduled retro task, and the profiles from
// `core.agentHarnesses`.
export const autoRetroManifest = definePlugin({
  id: 'auto-retro',
  label: 'Auto retro',
  description:
    "Runs a background retro for each conversation the user ends, by a close or a /clear, each manager's compaction and each session's ask, batched before the scheduled retro task, shown in the side bar until it finishes.",
  dependsOn: {
    main: ['chat', 'sessions', 'contributions', 'mailbox'],
    page: ['sessions'],
  },
  reads: { main: ['managers', 'scheduling'], page: [] },
  commands: {
    retroNow: {
      label: 'queue a retro of the calling session up to now',
      group: 'retro',
      runsIn: 'main',
      arg: { note: 'string' },
    },
    removeQueued: {
      label: 'remove read retros from the queue',
      group: 'retro',
      runsIn: 'main',
      arg: { entries: 'string' },
    },
  },
  scopes: {},
  settings: {
    strategy: '',
    layout: 'default',
    settleSeconds: 5,
    batchLeadMinutes: 60,
  },
  settingControls: {
    layout: 'layout',
    strategy: strategyControlKind('retro'),
  },
  settingInfo: {
    strategy: {
      label: 'Retro plugin',
      description:
        'The plugin whose retro runs for each ended conversation. Automatic picks the only one installed.',
    },
    layout: {
      label: 'Layout',
      description:
        "The auto-retro layout the Retro section's queued count draws in: a folder name in auto-retro's layouts folder, or default.",
    },
    settleSeconds: {
      label: 'Settle seconds',
      description:
        'How long a retro row rests idle before it closes. 0 closes it at once.',
    },
    batchLeadMinutes: {
      label: 'Batch lead minutes',
      description:
        "How many minutes before the scheduled retro task's run the queued retros run as one batch.",
    },
  },
  designDocs: ['docs/features/auto-retro/design.md'],
  themeTokens: {},
});
