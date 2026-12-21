import { describe, expect, it } from 'vitest';
import type { ToolCallVerdict } from '../../sessions/contract';
import { launchTitleGuard } from './launch-title-guard';

describe('launchTitleGuard', () => {
  it.each<{
    case: string;
    tool: string;
    titledAtLaunch: boolean;
    // The row's agent title; `ended` makes the session not connected.
    agentTitle: string | null;
    ended: boolean;
    verdict: ToolCallVerdict;
  }>([
    {
      case: 'TitledRowNamesItself_KeepsTheLaunchTitle',
      tool: 'set_session_title',
      titledAtLaunch: true,
      agentTitle: 'Launch Title',
      ended: false,
      verdict: {
        kind: 'skip',
        text: 'The row\'s title "Launch Title" was set when it was launched and stays; this call changed nothing.',
      },
    },
    {
      case: 'UntitledRowNamesItself_Runs',
      tool: 'set_session_title',
      titledAtLaunch: false,
      agentTitle: 'Own Title',
      ended: false,
      verdict: { kind: 'run' },
    },
    {
      case: 'TitledRowCallsAnotherTool_Runs',
      tool: 'set_workflow_step',
      titledAtLaunch: true,
      agentTitle: 'Launch Title',
      ended: false,
      verdict: { kind: 'run' },
    },
    {
      case: 'TitledRowEnded_RunsSoTheToolReportsTheEnd',
      tool: 'set_session_title',
      titledAtLaunch: true,
      agentTitle: 'Launch Title',
      ended: true,
      verdict: { kind: 'run' },
    },
  ])(
    'launchTitleGuard_$case',
    async ({ tool, titledAtLaunch, agentTitle, ended, verdict }) => {
      const guard = launchTitleGuard({
        isTitledAtLaunch: (sessionId) => sessionId === 'r1' && titledAtLaunch,
        titles: (sessionId) =>
          ended || sessionId !== 'r1'
            ? null
            : { user: null, agent: agentTitle, firstMessage: null },
      });

      await expect(
        guard({
          sessionId: 'r1',
          tool,
          toolUseId: 't1',
          mainAgentOnly: true,
          replayed: false,
        }),
      ).resolves.toEqual(verdict);
    },
  );
});
