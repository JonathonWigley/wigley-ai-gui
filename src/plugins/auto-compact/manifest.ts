import { definePlugin } from '../../shared/define-plugin';

// Holds a send to an idle session whose prompt cache is cold and whose context
// is above `minTokens`, and compacts first, through chat's send gate; has a
// restart compact a session whose context is above `minTokens`; and
// compacts a workflow session whose main turn ended while its subagents run,
// when its context is above `agentWaitMinTokens`, through chat's `compact`.
// A compaction the app or the agent started by itself and still running after
// `deadlineMinutes` is interrupted by chat, so the messages queued behind it
// go out. It has no surface and no
// layout; its page part only registers the demo step.
export const autoCompactManifest = definePlugin({
  id: 'auto-compact',
  label: 'Auto compact',
  description:
    'Compacts an idle session whose prompt cache is cold before the next message, when its context is large.',
  dependsOn: { main: ['chat'], page: ['sessions'] },
  reads: { main: ['workflow'], page: [] },
  commands: {},
  scopes: {},
  settings: {
    minTokens: 150000,
    agentWaitMinTokens: 200000,
    deadlineMinutes: 10,
  },
  settingInfo: {
    minTokens: {
      label: 'Auto-compact threshold',
      description:
        'Compact a session before a message when its prompt cache is cold and its context is above this many tokens, and at a /restart whatever the cache; 0 turns it off.',
    },
    agentWaitMinTokens: {
      label: 'Agent-wait compact threshold',
      description:
        'Compact a workflow session when its main turn ends while subagents still run and its context is above this many tokens; 0 turns it off.',
    },
    deadlineMinutes: {
      label: 'Auto-compact deadline',
      description:
        'Stop a compaction the app or the agent started by itself once it has run this many minutes, so the messages waiting on it go out; 0 sets no deadline. A /compact you type is never stopped.',
    },
  },
  themeTokens: {},
});
