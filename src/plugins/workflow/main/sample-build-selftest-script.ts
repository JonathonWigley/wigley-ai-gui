import path from 'node:path';
import type { AgentHarnessRegistry } from '../../../contracts/agent';
import type { Disposable } from '../../../contracts/disposable';
import { type Files, isMissingFile } from '../../../contracts/files';
import type { SelfTestGroup, SelfTestScript } from '../../../contracts/plugin';
import { errorText } from '../../../shared/error-text';
import { sampleQualified } from '../../../shared/sample-plugin';
import {
  FAKE_WORKFLOW_FEATURE_TEXT,
  FAKE_WORKFLOW_PLAN_PATH,
  FAKE_WORKFLOW_STEP_TEXT,
  fakeWorkflowPlan,
  markRun,
  projectRecords,
  type RunMark,
  sendTexts,
} from '../../../shared/fake-agent-harness';
import type { ChatMainExports } from '../../chat/contract';
import type { SessionsMainExports } from '../../sessions/contract';
import { CHECKLIST_STAGE, type WorkflowSelfTestHooks } from '../contract';
import { sampleDeclared } from '../declared/sample-workflows';

// The self-test's project folder, made under the self-test's home. Its name
// names the session in every page line.
const SELFTEST_PROJECT_NAME = 'workflow-selftest';

// Relative to the self-test's temp home, as `writeFile` takes it.
const SETTINGS_FILE = '.config/wigley-ai-gui/settings.json';
const BUILD_WORKFLOW = sampleQualified('build');
const BUILD_SEND = `/${sampleQualified('build')}`;

// 30 s outlasts every step's wait, so the countdown never runs out mid-group.
const AUTO_START_SETTINGS = JSON.stringify({
  workflow: { autoStart: [{ workflow: BUILD_WORKFLOW, seconds: 30 }] },
});
const NO_SETTINGS = '{}';

const FEATURE_SEND = `${BUILD_SEND} ${FAKE_WORKFLOW_FEATURE_TEXT}`;

// A send the fake answers as any other, whose turn end makes the
// `set_workflow_step` call this step would come with from a real agent.
const REPORT_SEND_PREFIX = 'fake: report ';
const reportSend = (step: string) => `${REPORT_SEND_PREFIX}${step}`;
const NEXT_TURN_SEND = 'fake: next turn';
// A send whose turn end writes the session's plan report file, naming
// `REPORTED_PLAN_FOLDER`.
const REPORT_PLAN_SEND = 'fake: plan report';
// Relative to the self-test's temp home: a plan folder outside the project.
const REPORTED_PLAN_FOLDER = 'workflow-selftest-reported/plan-reported';

export interface SampleBuildSelfTestDeps {
  homeDir: string;
  files: Pick<Files, 'append' | 'makeFolder' | 'realPath' | 'trash' | 'write'>;
  chat: Pick<ChatMainExports, 'launch' | 'closeSessionsIn'>;
  sessions: Pick<SessionsMainExports, 'activate'>;
  harnesses: AgentHarnessRegistry;
  hooks: WorkflowSelfTestHooks;
  // The folder the report watch watches.
  planRunsFolder: string;
}

// The launched session's id, or the launch's error; `turnEnds` holds the
// session id of each main turn end main heard during the run, and
// `planReportErrors` each plan report file write that failed.
interface SampleBuildSelfTestResult {
  project: string;
  sessionId: string | null;
  launchError: string | null;
  turnEnds: readonly string[];
  planReportErrors: readonly string[];
}

// Types the text in insert mode, Esc to normal mode, where Enter in the box
// sends.
const sendKeys = (text: string) => ['i', ...text, 'Escape', 'Enter'];

const FEATURE_KEYS = sendKeys(FEATURE_SEND);
const REPORT_PLAN_STEP_KEYS = sendKeys(reportSend('plan'));
const NEXT_TURN_KEYS = sendKeys(NEXT_TURN_SEND);

const line = (text: string) => `[workflow] ${SELFTEST_PROJECT_NAME} ${text}`;
// `text` holds no regex metacharacter.
const anchored = (text: string) =>
  new RegExp(`^\\[workflow\\] ${SELFTEST_PROJECT_NAME} ${text}$`);

const GROUPS: SelfTestGroup[] = [
  {
    name: 'Build: answer only',
    why: 'A session that only answers goes from Explore to Answered, a neutral end with no step of the trail done, with the B badge and the trail.',
    steps: [
      {
        width: 1200,
        keys: sendKeys(BUILD_SEND),
        expect: line('shows explore'),
        alsoExpect: [
          anchored('level B'),
          anchored(
            'trail Explore › Interview › Cold read › Make › Review › Fix › Close',
          ),
        ],
        screenshot: 'build-explore',
      },
      {
        keys: sendKeys(reportSend('answered')),
        expect: line('shows answered'),
        screenshot: 'build-answered',
      },
    ],
  },
  {
    name: 'Build: feature to plan ready',
    why: 'A build-skill turn that writes a plan, a reported plan step and the next turn end move the session to plan ready on the chip, the strip and the side pane, and ws hides and shows the pane.',
    steps: [
      {
        keys: FEATURE_KEYS,
        expect: line('shows explore'),
        alsoExpect: [anchored('progress 0/3 wave 1')],
      },
      { keys: REPORT_PLAN_STEP_KEYS, expect: line('shows plan') },
      {
        keys: NEXT_TURN_KEYS,
        expect: line('shows planReady'),
        screenshot: 'strip-plan-ready',
      },
      {
        keys: [' ', 'w', 's'],
        expect: '[workflow] side pane hidden',
        screenshot: 'side-pane-hidden',
      },
      {
        width: 'start',
        keys: [' ', 'w', 's'],
        expect: '[workflow] side pane shown',
      },
    ],
  },
  {
    name: 'Build: clear and make',
    why: 'ww runs Clear & build: the session clears and sends the build command with the plan folder, which enters explore, and the first ticked box moves it to make with progress.',
    steps: [
      {
        keys: [' ', 'w', 'w'],
        expect: line('shows make'),
        alsoExpect: [
          anchored('shows explore'),
          anchored('progress 1/3 wave 1'),
        ],
      },
      {
        keys: sendKeys(FAKE_WORKFLOW_STEP_TEXT),
        expect: line('progress 2/3 wave 2'),
        screenshot: 'strip-make',
      },
    ],
  },
  {
    name: 'Build: review',
    why: 'A review round in the Run log lights review.',
    steps: [
      {
        keys: sendKeys(FAKE_WORKFLOW_STEP_TEXT),
        expect: line('shows review'),
        alsoExpect: [anchored('progress 3/3 review 1')],
      },
    ],
  },
  {
    name: 'Build: reported fix',
    why: 'set_workflow_step calls move the session from review to fix, back to review and to fix again, and the strip draws the trail at Fix with its cycle.',
    steps: [
      {
        keys: sendKeys(reportSend('fix')),
        expect: line('shows fix'),
        screenshot: 'strip-fix',
      },
      { keys: sendKeys(reportSend('review')), expect: line('shows review') },
      { keys: sendKeys(reportSend('fix')), expect: line('shows fix') },
    ],
  },
  {
    name: 'Build: close and dismiss',
    why: 'The plan folder deleted closes the run, from fix too, and wd returns the session to idle.',
    steps: [
      {
        keys: sendKeys(FAKE_WORKFLOW_STEP_TEXT),
        expect: line('shows closed'),
        screenshot: 'strip-closed',
      },
      { keys: [' ', 'w', 'd'], expect: line('shows idle') },
    ],
  },
  {
    name: 'Build: reported close and done',
    why: 'Reports move a run with no plan to make, close and done.',
    steps: [
      { keys: sendKeys(reportSend('make')), expect: line('shows make') },
      { keys: sendKeys(reportSend('close')), expect: line('shows land') },
      {
        keys: sendKeys(reportSend('done')),
        expect: line('shows done'),
        screenshot: 'strip-done',
      },
    ],
  },
  {
    name: 'Build: auto-start countdown',
    why: 'With auto-start on, plan ready counts down, and ww during it cancels without clearing.',
    steps: [
      {
        writeFile: { path: SETTINGS_FILE, text: AUTO_START_SETTINGS },
        keys: [],
        expect: `[workflow] settings: autoStart ${BUILD_WORKFLOW} 30s`,
      },
      { keys: FEATURE_KEYS, expect: line('shows explore') },
      { keys: REPORT_PLAN_STEP_KEYS, expect: line('shows plan') },
      {
        keys: NEXT_TURN_KEYS,
        expect: `[workflow] countdown shown in ${SELFTEST_PROJECT_NAME}`,
        alsoExpect: [anchored('shows planReady')],
        screenshot: 'strip-countdown',
      },
      {
        keys: [' ', 'w', 'w'],
        expect: `[workflow] countdown stopped in ${SELFTEST_PROJECT_NAME}`,
      },
      {
        writeFile: { path: SETTINGS_FILE, text: NO_SETTINGS },
        keys: [],
        expect: '[workflow] settings: autoStart none',
      },
    ],
  },
  {
    name: 'Build: reported plan',
    why: 'A report file moves the checklist to the reported copy.',
    steps: [
      {
        writeFile: {
          path: `${REPORTED_PLAN_FOLDER}/plan.md`,
          text: fakeWorkflowPlan(1, 0),
        },
        keys: sendKeys(REPORT_PLAN_SEND),
        expect: line('progress 1/3 wave 1'),
      },
    ],
  },
];

function expectedSends(project: string): string[] {
  const planFolder = `${project}/${FAKE_WORKFLOW_PLAN_PATH}`.slice(
    0,
    -'/plan.md'.length,
  );
  const planReadySends = [FEATURE_SEND, reportSend('plan'), NEXT_TURN_SEND];
  return [
    'hello',
    BUILD_SEND,
    reportSend('answered'),
    ...planReadySends,
    `${BUILD_SEND} ${planFolder}\n\n[written by app:workflow]`,
    FAKE_WORKFLOW_STEP_TEXT,
    FAKE_WORKFLOW_STEP_TEXT,
    reportSend('fix'),
    reportSend('review'),
    reportSend('fix'),
    FAKE_WORKFLOW_STEP_TEXT,
    reportSend('make'),
    reportSend('close'),
    reportSend('done'),
    ...planReadySends,
    REPORT_PLAN_SEND,
  ];
}

function runProblems(
  result: SampleBuildSelfTestResult,
  marks: readonly RunMark[],
): string[] {
  if (result.sessionId === null) {
    return [`no workflow session: ${result.launchError}`];
  }
  const records = projectRecords(marks, result.project);
  const problems: string[] = [];
  const sends = records.flatMap(sendTexts);
  if (JSON.stringify(sends) !== JSON.stringify(expectedSends(result.project))) {
    problems.push(`sends were ${JSON.stringify(sends)}`);
  }
  const makeAt = records.findIndex((record) =>
    sendTexts(record).some((text) =>
      text.startsWith(`${BUILD_SEND} ${result.project}/`),
    ),
  );
  const earlierRecordRuns = records
    .slice(0, Math.max(makeAt, 0))
    .some((record) => !record.ended);
  if (makeAt === 0 || earlierRecordRuns) {
    problems.push('make was not sent after a clear');
  }
  const turnEnds = result.turnEnds.filter((id) => id === result.sessionId);
  if (turnEnds.length < sends.length - 1) {
    problems.push(
      `${String(turnEnds.length)} main turn ends for ${String(sends.length)} sends`,
    );
  }
  for (const error of result.planReportErrors) {
    problems.push(`plan report not written: ${error}`);
  }
  return problems;
}

// The sample Build workflow's script. Its first open adds the sample
// declaration through the self-test hooks for the rest of the app's run, since
// the self-test home has no installed agent plugin. Each run first undoes what
// an earlier run left: the fake's plan under the project's `docs`, an
// auto-start `settings.json`, every session still open in the project, waiting
// for their rows to go so the new row takes the first label, and the flows of
// the project's sessions. It then launches one session in the project, counting
// the main turn ends main hears until the next run opens, and at the launched
// session's turn ends makes the step call a report send asks for, or writes the
// session's plan report file after a plan report send, a failed write counted
// among the run's problems.
// The fake writes, ticks and deletes the plan itself; problems reads its records,
// which the steps keep changing in place, when it runs.
export function sampleBuildSelfTestScript(
  deps: SampleBuildSelfTestDeps,
): SelfTestScript {
  const { homeDir, files, chat, sessions, harnesses, hooks, planRunsFolder } =
    deps;
  let added: Disposable | null = null;
  let made: Promise<string> | null = null;
  let marks: RunMark[] = [];
  let turnEndListener: Disposable | null = null;

  async function makeProject(): Promise<string> {
    const project = path.join(
      await files.realPath(homeDir),
      SELFTEST_PROJECT_NAME,
    );
    await files.makeFolder(project);
    return project;
  }

  // The plan report naming the reported plan folder, in a new file. Appended
  // rather than renamed into place: macOS FSEvents can report a rename under
  // the temp file's name alone.
  async function writePlanReport(sessionId: string): Promise<void> {
    const planDir = path.join(
      await files.realPath(homeDir),
      REPORTED_PLAN_FOLDER,
    );
    await files.append(
      path.join(planRunsFolder, `${sessionId}.json`),
      `${JSON.stringify({ planDir })}\n`,
    );
  }

  async function undoEarlierRun(project: string): Promise<void> {
    try {
      await files.trash(path.join(project, 'docs'));
    } catch (error) {
      if (!isMissingFile(error)) {
        throw error;
      }
    }
    await files.write(path.join(homeDir, SETTINGS_FILE), NO_SETTINGS);
    await chat.closeSessionsIn(project);
    hooks.forgetFlows(project);
  }

  async function openSession(): Promise<SampleBuildSelfTestResult> {
    made ??= makeProject().catch((error: unknown) => {
      made = null;
      throw error;
    });
    const project = await made;
    await undoEarlierRun(project);
    const turnEnds: string[] = [];
    const planReportErrors: string[] = [];
    let launched: string | null = null;
    turnEndListener = hooks.onMainTurnEnded((sessionId) => {
      turnEnds.push(sessionId);
      if (sessionId !== launched) {
        return;
      }
      const lastSend = projectRecords(marks, project).flatMap(sendTexts).at(-1);
      if (lastSend?.startsWith(REPORT_SEND_PREFIX) === true) {
        hooks.callStepTool(
          sessionId,
          lastSend.slice(REPORT_SEND_PREFIX.length),
        );
      }
      if (lastSend === REPORT_PLAN_SEND) {
        writePlanReport(sessionId).catch((error: unknown) => {
          planReportErrors.push(errorText(error));
        });
      }
    });
    try {
      const sessionId = await chat.launch({
        projectDir: project,
        profile: 'work',
        message: { text: 'hello', images: [] },
      });
      launched = sessionId;
      sessions.activate(sessionId);
      return {
        project,
        sessionId,
        launchError: null,
        turnEnds,
        planReportErrors,
      };
    } catch (error) {
      return {
        project,
        sessionId: null,
        launchError: errorText(error),
        turnEnds,
        planReportErrors,
      };
    }
  }

  return {
    pageBinds: [],
    settings: {},
    // The strip wraps, and the chip's one tag keeps its width.
    scrollsItself: [],
    open() {
      added ??= hooks.addDeclared(sampleDeclared('build'));
      marks = markRun(harnesses.list());
      turnEndListener?.dispose();
      turnEndListener = null;
      // A new session starts on the Checklist flow.
      return {
        shownLine: line(`shows ${CHECKLIST_STAGE}`),
        result: openSession(),
      };
    },
    groups: GROUPS,
    problems: (result) =>
      runProblems(result as SampleBuildSelfTestResult, marks),
  };
}
