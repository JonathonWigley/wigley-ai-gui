import type { AgentHarnessRegistry } from '../../../contracts/agent';
import type { Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { Files } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';
import type { SelfTestScript } from '../../../contracts/plugin';
import type { UserConfig } from '../../../contracts/user-config';
import {
  CARRIED_TEXT_MARKER_START,
  withoutCarriedText,
} from '../../../shared/carried-text';
import { emptyUserFiles } from '../../../shared/empty-user-files';
import {
  FAKE_COLD_TEXT,
  FAKE_HARNESS_ID,
  type FakeAgentHarness,
  type FakeAgentProcessRecord,
  isFakeAgentHarness,
  markRun,
  projectRecords,
  sendTexts,
} from '../../../shared/fake-agent-harness';
import type { ChatMainExports } from '../../chat/contract';
import { SELF_TEST_MANAGER_TITLE } from '../../managers/contract';
import type {
  SessionsMainExports,
  ToolCallContext,
  ToolResult,
} from '../../sessions/contract';
import { STAND_IN_NOTE, STAND_IN_NOTE_PROMPT, STAND_IN_PLAN } from './stand-in';

const PROJECT_NAME = 'own-restart-selftest';
const MANAGER_PROJECT_NAME = 'own-restart-selftest-manager';
const MANAGER_ROLE = 'manager';
const SETTINGS_FILE = '.config/wigley-ai-gui/settings.json';
const FORM_HEADING = 'Own restart self-test form';
const FORM_SHOWN = new RegExp(
  `^\\[forms\\] form shown: ${PROJECT_NAME} · ${FORM_HEADING}$`,
);
const GO_ON_TEXT = 'Go on with the plan.';
const POLL_MS = 20;

export interface OwnRestartSelfTestDeps {
  homeDir: string;
  files: Pick<Files, 'makeFolder' | 'realPath'>;
  paths: Pick<Paths, 'join'>;
  timers: Timers;
  userConfig: Pick<UserConfig, 'read' | 'writeSettings' | 'writeKeymap'>;
  harnesses: Pick<AgentHarnessRegistry, 'get' | 'list'>;
  chat: Pick<ChatMainExports, 'launch' | 'send' | 'closeSessionsIn'>;
  sessions: Pick<SessionsMainExports, 'connect' | 'activate'>;
  onTurnFinished(
    listener: (finished: { sessionId: string }) => void,
  ): Disposable;
  isCovered(rowId: string): boolean;
}

export interface OwnRestartSelfTestResult {
  opened: ToolResult;
  records: readonly FakeAgentProcessRecord[];
}

export function ownRestartSelfTestScript(
  deps: OwnRestartSelfTestDeps,
): SelfTestScript {
  const { chat, files, paths, sessions, timers } = deps;
  let latestOpen = 0;

  const fakeHarness = (): FakeAgentHarness | null => {
    const harness = deps.harnesses.get(FAKE_HARNESS_ID);
    return harness !== null && isFakeAgentHarness(harness) ? harness : null;
  };

  const runScript = async (
    run: number,
    thisOpen: number,
  ): Promise<OwnRestartSelfTestResult> => {
    const waitUntil = async (holds: () => boolean) => {
      for (;;) {
        if (thisOpen !== latestOpen) {
          throw new Error('a later run began');
        }
        if (holds()) {
          return;
        }
        await new Promise<void>((resolve) => {
          timers.set(resolve, POLL_MS);
        });
      }
    };

    await emptyUserFiles(deps.userConfig);
    const harness = fakeHarness();
    if (harness === null) {
      throw new Error('the self-test needs the fake harness');
    }
    harness.setRestartPlan(STAND_IN_PLAN);
    const home = await files.realPath(deps.homeDir);
    const projectDir = paths.join(home, PROJECT_NAME);
    await files.makeFolder(projectDir);
    await chat.closeSessionsIn(projectDir);
    const managerDir = paths.join(home, MANAGER_PROJECT_NAME);
    await files.makeFolder(managerDir);
    await chat.closeSessionsIn(managerDir);
    await chat.launch({
      projectDir: managerDir,
      profile: 'work',
      role: MANAGER_ROLE,
      message: { text: SELF_TEST_MANAGER_TITLE, images: [] },
    });
    const marks = markRun(deps.harnesses.list());

    const finished = new Set<string>();
    const turns = deps.onTurnFinished(({ sessionId }) => {
      finished.add(sessionId);
    });
    let rowId: string;
    try {
      rowId = await chat.launch({
        projectDir,
        profile: 'work',
        message: { text: FAKE_COLD_TEXT, images: [] },
      });
      sessions.activate(rowId);
      await waitUntil(() => finished.has(rowId));
    } finally {
      turns.dispose();
    }

    const relay = sessions.connect({
      sessionId: null,
      projectDir,
      harness: FAKE_HARNESS_ID,
      rowId,
    });
    const opened = await relay.call(
      'ask_round',
      roundOf(run),
      toolCallContext(),
    );
    relay.end();
    const roundId = roundIdOf(opened);
    if (roundId === null) {
      throw new Error(`ask_round named no round: ${JSON.stringify(opened)}`);
    }

    harness.scriptReply({ text: STAND_IN_NOTE });
    await waitUntil(() => deps.isCovered(rowId));
    await chat.send(rowId, { text: GO_ON_TEXT, images: [] });
    const restartedWith = (
      holds: (record: FakeAgentProcessRecord) => boolean,
    ) =>
      waitUntil(() => projectRecords(marks, projectDir).slice(1).some(holds));
    await restartedWith((record) =>
      sendTexts(record).some((text) => text.includes(GO_ON_TEXT)),
    );
    // The manager's row shows its worker's form until it closes.
    await chat.closeSessionsIn(managerDir);
    sessions.activate(rowId);
    await restartedWith((record) => isWoken(record, roundId));
    return { opened, records: projectRecords(marks, projectDir) };
  };

  return {
    pageBinds: [],
    settings: {},
    scrollsItself: [],
    open(run) {
      const thisOpen = ++latestOpen;
      return {
        shownLine: `[chat] Chat tab shown in ${PROJECT_NAME}`,
        alsoShown: [FORM_SHOWN],
        result: runScript(run, thisOpen),
      };
    },
    groups: [
      {
        name: 'restarts past its size',
        why: 'With the workers switch on, a message to a row past its size with a cold cache restarts it as a fresh conversation in the same row once it is attached to a manager, with no compaction. It asks its form before that, since the form of a worker goes to its manager first.',
        steps: [
          {
            writeFile: {
              path: SETTINGS_FILE,
              text: JSON.stringify({ 'own-restart': { workers: true } }),
            },
            keys: [],
            expect: '[config] applied a new config',
          },
          {
            keys: [' ', 'b', 'a'],
            expect: '[managers] picker shown: Pick a manager',
          },
          {
            keys: ['Enter'],
            expect: `[chat] ${PROJECT_NAME} compaction ended`,
            alsoExpect: [
              new RegExp(
                `^\\[managers\\] worker attached: ${FAKE_COLD_TEXT} → ${SELF_TEST_MANAGER_TITLE}$`,
              ),
              new RegExp(`^\\[chat\\] \\d+ entries read in ${PROJECT_NAME}$`),
              FORM_SHOWN,
            ],
            screenshot: 'restarted',
            timeoutMs: 15_000,
          },
        ],
      },
      {
        name: 'the form is answered after it',
        why: 'A form asked before the restart stays with its row, and its wake reaches the new conversation.',
        steps: [
          { keys: [' ', ' '], expect: '[forms] review opened' },
          {
            keys: ['<D-Enter>'],
            expect: `[chat] Chat tab shown in ${PROJECT_NAME}`,
            alsoExpect: [new RegExp(`^\\[chat\\] ${PROJECT_NAME} is idle$`)],
          },
        ],
      },
      {
        name: 'switch off',
        why: 'No later script runs with the switch on.',
        steps: [
          {
            writeFile: { path: SETTINGS_FILE, text: '{}' },
            keys: [],
            expect: '[config] applied a new config',
          },
        ],
      },
    ],
    problems(result) {
      fakeHarness()?.setRestartPlan(null);
      return restartProblems(result as OwnRestartSelfTestResult);
    },
  };
}

function restartProblems({
  opened,
  records,
}: OwnRestartSelfTestResult): string[] {
  const problems: string[] = [];
  const [first, second] = records;
  if (records.length !== 2) {
    problems.push(`${records.length} processes started, not 2`);
  }
  if (first !== undefined) {
    if (!first.ended) {
      problems.push('the first process never ended');
    }
    const sends = sendTexts(first);
    const isAsExpected =
      sends.length === 2 &&
      sends[0] === FAKE_COLD_TEXT &&
      sends[1].trim() === STAND_IN_NOTE_PROMPT;
    if (!isAsExpected) {
      problems.push(
        `the first process was sent ${JSON.stringify(sends)}, not the cold text and the note prompt`,
      );
    }
  }
  if (second !== undefined) {
    if (second.sessionId === first.sessionId || second.request.resume) {
      problems.push('the second process is no new conversation');
    }
    const [text = ''] = sendTexts(second);
    const isCarried =
      text.startsWith(CARRIED_TEXT_MARKER_START) &&
      withoutCarriedText(text) !== text &&
      text.endsWith(GO_ON_TEXT);
    if (!isCarried) {
      problems.push(
        `the second process was first sent ${JSON.stringify(text)}, not the carried text and then the message`,
      );
    }
  }
  const times = records
    .flatMap(sendTexts)
    .filter((text) => text.includes(GO_ON_TEXT)).length;
  if (times !== 1) {
    problems.push(`the message went out ${times} times, not once`);
  }
  const outcome = opened.structuredContent?.outcome;
  if (outcome !== 'open') {
    problems.push(`ask_round outcome ${String(outcome)}, not open`);
  }
  const roundId = roundIdOf(opened);
  const isSecondWoken =
    roundId !== null && second !== undefined && isWoken(second, roundId);
  const isFirstWoken =
    roundId !== null && first !== undefined && isWoken(first, roundId);
  if (!isSecondWoken || isFirstWoken) {
    problems.push('the form’s wake did not go to the second process alone');
  }
  return problems;
}

function isWoken(record: FakeAgentProcessRecord, roundId: string): boolean {
  return sendTexts(record).some((text) => text.includes(`round_id ${roundId}`));
}

function roundIdOf(result: ToolResult): string | null {
  const roundId = result.structuredContent?.round_id;
  return typeof roundId === 'string' ? roundId : null;
}

function roundOf(run: number) {
  return {
    heading: FORM_HEADING,
    overview: 'Stays open over the restart of its row.',
    questions: [
      {
        title: 'After the restart',
        context: `Run ${run}: submitted untouched.`,
        summary: 'Pick one.',
        choices: ['Yes', 'No'],
        recommend: 1,
        rationale: 'Yes is the default.',
      },
    ],
  };
}

const toolCallContext = (): ToolCallContext => ({
  toolUseId: null,
  signal: new AbortController().signal,
});
