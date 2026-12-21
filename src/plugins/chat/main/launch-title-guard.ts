import {
  SET_SESSION_TITLE_TOOL_NAME,
  type SessionsMainExports,
  type ToolCallGuard,
  type ToolCallVerdict,
} from '../../sessions/contract';

export interface LaunchTitleGuardDeps {
  // True for a held row whose launch gave it its title.
  isTitledAtLaunch(sessionId: string): boolean;
  titles: SessionsMainExports['titles'];
}

// The answer to a titled-at-launch row's set_session_title call.
function launchTitleKeptText(title: string): string {
  return `The row's title "${title}" was set when it was launched and stays; this call changed nothing.`;
}

// Answers a set_session_title call from a row its launch titled with
// launchTitleKeptText, storing nothing, and runs every other call.
export function launchTitleGuard(deps: LaunchTitleGuardDeps): ToolCallGuard {
  return ({ sessionId, tool }) => {
    const isLaunchTitledRowsTitleCall =
      tool === SET_SESSION_TITLE_TOOL_NAME && deps.isTitledAtLaunch(sessionId);
    const launchTitle = isLaunchTitledRowsTitleCall
      ? (deps.titles(sessionId)?.agent ?? null)
      : null;
    const verdict: ToolCallVerdict =
      launchTitle === null
        ? { kind: 'run' }
        : { kind: 'skip', text: launchTitleKeptText(launchTitle) };
    return Promise.resolve(verdict);
  };
}
