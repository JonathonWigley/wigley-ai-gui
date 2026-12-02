import type { Files } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';
import type { SelfTestGroup, SelfTestScript } from '../../../contracts/plugin';
import type { ChatMainExports } from '../../chat/contract';
import type { SessionsMainExports } from '../../sessions/contract';
import { explainSelfTestMarkdown } from '../sample-explanations';

// The self-test's project folder, made under the self-test's home. Its name
// names the session in every page line.
const SELFTEST_PROJECT_NAME = 'explain-selftest';

export interface ExplainSelfTestDeps {
  homeDir: string;
  files: Pick<Files, 'makeFolder' | 'realPath'>;
  paths: Paths;
  chat: Pick<ChatMainExports, 'launch' | 'closeSessionsIn'>;
  sessions: Pick<SessionsMainExports, 'activate'>;
}

const GROUPS: SelfTestGroup[] = [
  {
    name: 'blocks in chat',
    why: 'A user message holding the four blocks draws each through the explain layout, and a click on a lens tab shows that tab.',
    steps: [
      {
        width: 1200,
        // The fake harness echoes the message, so the chat draws the lens
        // twice; the reply's lens is the last block, nearest the composer,
        // while the user message's lens sits far above the window.
        click: '.chat-assistant .explain-lens-tabs .ui-tab',
        keys: [],
        expect: '[explain] lens tab 0',
        checksFit: true,
        screenshot: 'chat-blocks',
        why: 'The lens opens on its recommended option, so a click on its first tab, Today, changes the shown tab.',
      },
    ],
  },
  {
    name: 'preview',
    why: 'Space z l e opens the preview of every format over the window, and Esc closes it.',
    steps: [
      {
        keys: [' ', 'z', 'l', 'e'],
        expect: '[explain] preview opened',
        screenshot: 'preview',
      },
      { keys: ['Escape'], expect: '[explain] preview closed' },
    ],
  },
];

// Each run closes an earlier run's sessions and launches a new chat session in
// the project folder whose first message holds a sample of every format, so
// each block draws in the chat once it shows.
export function explainSelfTestScript(
  deps: ExplainSelfTestDeps,
): SelfTestScript {
  const { homeDir, files, paths, chat, sessions } = deps;
  let made: Promise<string> | null = null;

  async function makeProject(): Promise<string> {
    const projectDir = paths.join(
      await files.realPath(homeDir),
      SELFTEST_PROJECT_NAME,
    );
    await files.makeFolder(projectDir);
    return projectDir;
  }

  return {
    pageBinds: [],
    settings: {},
    // A tour's code and the preview sheet scroll in their own box, and the
    // lens's tab strip scrolls sideways.
    scrollsItself: [
      '.explain-code',
      '.explain-preview-sheet',
      '.explain-lens-tabs',
    ],
    open() {
      made ??= makeProject().catch((error: unknown) => {
        made = null;
        throw error;
      });
      const result = made.then(async (projectDir) => {
        await chat.closeSessionsIn(projectDir);
        const sessionId = await chat.launch({
          projectDir,
          profile: 'work',
          message: {
            text: explainSelfTestMarkdown(),
            images: [],
          },
        });
        sessions.activate(sessionId);
      });
      return {
        shownLine: `[chat] Chat tab shown in ${SELFTEST_PROJECT_NAME}`,
        alsoShown: [
          /\[explain\] drew explain-lens/,
          /\[explain\] drew explain-compare/,
          /\[explain\] drew explain-walk/,
          /\[explain\] drew explain-tour/,
        ],
        result,
      };
    },
    groups: GROUPS,
    problems: () => [],
  };
}
