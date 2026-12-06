import type { Files } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';
import type { SelfTestGroup, SelfTestScript } from '../../../contracts/plugin';
import type { ChatMainExports } from '../../chat/contract';
import {
  type ConnectedSession,
  DRIVE_SESSION_DEFAULTS,
  type SessionsMainExports,
  stepToSessionRow,
} from '../../sessions/contract';
import { MANAGERS_FIXTURE_DOMAIN } from './selftest-fixture';

// The self-test's project folders, one session each, made under the self-test's home. Each folder's name is its
// row's side bar label.
const WORKER_FOLDER = 'managers-selftest-worker';
const BOSS_FOLDER = 'managers-selftest-boss';
// Also the connected session's host session id, and its title, since it has no first message.
const CONNECTED_FOLDER = 'managers-selftest-connected';
// The first messages, and so each row's title.
const WORKER_TITLE = 'managers self-test worker';
export const BOSS_TITLE = 'managers self-test boss';
// The profile the boss launches under, and so its card's profile tag.
const BOSS_PROFILE = 'work';

// The most presses a step to a row takes: past this script's other rows and the rows earlier scripts left open, once
// round the list.
const STEP_TO_ROW_PRESSES_MAX = 13;

const GROUPS: SelfTestGroup[] = [
  {
    name: 'tag and attach',
    why: "Space b m tags the shown session a manager; Alt+Shift+o steps to the worker's session; Space b a picks the manager from the list, and the worker draws under it.",
    steps: [
      {
        keys: [' ', 'b', 'm'],
        expect: `[managers] manager tagged: ${BOSS_TITLE}`,
        alsoExpect: [
          /^\[managers\] section: managers 1, workers 0$/,
          new RegExp(`^\\[managers\\] card ${BOSS_TITLE}: open$`),
          new RegExp(
            `^\\[managers\\] card tags ${BOSS_TITLE}: ${BOSS_PROFILE}$`,
          ),
        ],
        why: 'The manager draws as a brief card of one row: its title and its profile tag. It has no ledger, no hold and no workers, so no Needs you and no folded workers.',
      },
      stepToSessionRow(
        '<A-S-o>',
        `[sessions] activated ${WORKER_FOLDER}`,
        STEP_TO_ROW_PRESSES_MAX,
      ),
      {
        keys: [' ', 'b', 'a'],
        expect: '[managers] picker shown: Pick a manager',
        screenshot: 'manager-picker',
      },
      {
        keys: ['Enter'],
        expect: `[managers] worker attached: ${WORKER_TITLE} → ${BOSS_TITLE}`,
        alsoExpect: [
          /^\[managers\] section: managers 1, workers 1$/,
          new RegExp(`^\\[managers\\] line ${WORKER_TITLE}: `),
        ],
        screenshot: 'nested-worker',
        why: 'The worker draws slim with its line.',
      },
    ],
  },
  {
    name: 'fold, answers and untag',
    why: "In the Sessions list, za folds the manager over its worker and opens it again; Space b f turns the manager's answers switch on, and Space b m on the cursor row untags it, toasting the released worker.",
    steps: [
      {
        keys: ['<A-h>'],
        expect: `[sessions] list focused on ${WORKER_FOLDER}`,
      },
      {
        keys: ['k'],
        expect: `[sessions] list cursor on ${BOSS_FOLDER}`,
      },
      {
        keys: ['z', 'a'],
        expect: `[sessions] folded ${BOSS_FOLDER}`,
        screenshot: 'folded',
        why: 'The fold hides the worker row while the pane keeps showing the worker.',
      },
      {
        keys: ['z', 'a'],
        expect: `[sessions] unfolded ${BOSS_FOLDER}`,
      },
      {
        keys: ['l'],
        expect: `[sessions] activated ${BOSS_FOLDER}`,
        why: "The hub header carries the Answers forms tag beside the fixture's Domain tag.",
      },
      {
        keys: [' ', 'b', 'f'],
        expect: `[managers] answers forms on: ${BOSS_TITLE}`,
        alsoExpect: [
          new RegExp(
            `^\\[managers\\] tags ${BOSS_TITLE}: Answers forms, Domain: ${MANAGERS_FIXTURE_DOMAIN}$`,
          ),
        ],
        screenshot: 'answers-tag',
      },
      {
        keys: [' ', 'b', 'm'],
        expect: `[managers] manager untagged: ${BOSS_TITLE}, released 1`,
        alsoExpect: [
          new RegExp(
            `^\\[managers\\] toast: Manager "${BOSS_TITLE}" ended: 1 worker back in their projects$`,
          ),
          /^\[managers\] section: managers 0, workers 0$/,
        ],
      },
      {
        keys: ['Escape'],
        expect: '[sessions] list left',
      },
    ],
  },
  {
    name: 'attach a connected session',
    why: 'A connected session, as a relay joins one, attaches to a manager by Space b a as a chat session does.',
    steps: [
      {
        keys: [' ', 'b', 'm'],
        expect: `[managers] manager tagged: ${BOSS_TITLE}`,
        why: "The previous group's l left the boss's row shown, so its tag moves the row into the Managers section.",
      },
      stepToSessionRow(
        '<A-S-o>',
        `[sessions] activated ${CONNECTED_FOLDER}`,
        STEP_TO_ROW_PRESSES_MAX,
      ),
      {
        keys: [' ', 'b', 'a'],
        expect: '[managers] picker shown: Pick a manager',
      },
      {
        keys: ['Enter'],
        expect: `[managers] worker attached: ${CONNECTED_FOLDER} → ${BOSS_TITLE}`,
        alsoExpect: [/^\[managers\] section: managers 1, workers 1$/],
      },
    ],
  },
];

interface Projects {
  workerDir: string;
  bossDir: string;
  connectedDir: string;
}

export interface ManagersSelfTestDeps {
  homeDir: string;
  files: Pick<Files, 'makeFolder' | 'realPath'>;
  paths: Paths;
  chat: Pick<ChatMainExports, 'launch' | 'closeSessionsIn'>;
  sessions: Pick<SessionsMainExports, 'activate' | 'connect'>;
}

// Each run closes the sessions an earlier run left in the two project folders and ends the connected session it left,
// since `open` runs on each page load, launches the worker's session, then the boss's, each with a plain first message,
// connects a session as a relay would and activates it so that it has a row, whose project group, the newest,
// sorts first in Recent, and activates the boss's row so that a pane shows its Chat tab.
export function managersSelfTestScript(
  deps: ManagersSelfTestDeps,
): SelfTestScript {
  const { homeDir, files, paths, chat, sessions } = deps;
  let made: Promise<Projects> | null = null;
  let connected: ConnectedSession | null = null;

  async function makeProjects(): Promise<Projects> {
    const home = await files.realPath(homeDir);
    const workerDir = paths.join(home, WORKER_FOLDER);
    const bossDir = paths.join(home, BOSS_FOLDER);
    const connectedDir = paths.join(home, CONNECTED_FOLDER);
    await files.makeFolder(workerDir);
    await files.makeFolder(bossDir);
    await files.makeFolder(connectedDir);
    return { workerDir, bossDir, connectedDir };
  }

  return {
    pageBinds: [],
    settings: {},
    scrollsItself: [],
    open() {
      made ??= makeProjects().catch((error: unknown) => {
        made = null;
        throw error;
      });
      const result = made.then(async (projects) => {
        const { workerDir, bossDir, connectedDir } = projects;
        await chat.closeSessionsIn(workerDir);
        await chat.closeSessionsIn(bossDir);
        await chat.launch({
          projectDir: workerDir,
          profile: 'work',
          message: { text: WORKER_TITLE, images: [] },
        });
        const bossId = await chat.launch({
          projectDir: bossDir,
          profile: BOSS_PROFILE,
          message: { text: BOSS_TITLE, images: [] },
        });
        connected?.end();
        connected = sessions.connect({
          sessionId: CONNECTED_FOLDER,
          projectDir: connectedDir,
          harness: DRIVE_SESSION_DEFAULTS.harness,
          rowId: null,
        });
        sessions.activate(connected.session.id);
        sessions.activate(bossId);
      });
      return {
        shownLine: `[chat] Chat tab shown in ${BOSS_FOLDER}`,
        alsoShown: [new RegExp(`^\\[chat\\] ${BOSS_FOLDER} is idle$`)],
        result,
      };
    },
    groups: GROUPS,
    problems: () => [],
  };
}
