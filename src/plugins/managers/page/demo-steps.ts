import type { DemoPageContext } from '../../../contracts/demo';
import type { Disposable } from '../../../contracts/disposable';
import type { PageServices } from '../../../contracts/plugin';
import { callEach } from '../../../shared/call-each';
import {
  sampleChecklist,
  sampleFlow,
  type SessionFlow,
} from '../../workflow/contract';
import { cardIdOf, type Initiative, isOpenState } from '../contract';
import { localMidnightOf } from './initiatives-model';

export interface ManagersPageDemoDeps {
  // sessions.showOnly
  showOnly(sectionId: string): Disposable;
  // sessions.activate
  activate(sessionId: string): void;
  // The workers linked to the manager whose rows `sessions.rows` holds.
  workersOf(managerId: string): string[];
  // Calls `listener` on each change of the managers state or the session rows, until the dispose.
  workersChanged(listener: () => void): Disposable;
  // workflow.showSample
  showSample(flow: SessionFlow): Disposable;
  // Shows `initiatives` in the manager's hub in place of its ledger's until the dispose.
  showInitiatives(
    managerId: string,
    initiatives: readonly Initiative[],
  ): Disposable;
  // Shows a stop hold of `waiting` messages on the manager, in its hub and card, in place of the mailbox's until the
  // dispose.
  showHeld(managerId: string, waiting: number): Disposable;
  // chat.showHubForNow
  showHubForNow(sectionId: string): Disposable;
  // sessions.foldRowAt: folds the row, or unfolds a folded one.
  toggleFold(rowId: string): void;
}

const INITIATIVES_SECTION = 'managers.initiatives';
// The messages the first manager's sample stop hold keeps.
const SAMPLE_HELD = 2;

// The demo manager's ledger, which its sample card ids name.
const SAMPLE_LEDGER = 'managers';

// Sample card `I<n>` of the demo manager's ledger, its title its request, waiting on nothing unless `fields` say so.
function sampleInitiative(
  id: string,
  title: string,
  state: Initiative['state'],
  fields: Partial<Initiative> = {},
): Initiative {
  return {
    id: cardIdOf(SAMPLE_LEDGER, id),
    text: title,
    title,
    state,
    open: isOpenState(state),
    owner: null,
    waits: [],
    updated: '2026-12-02T09:00:00Z',
    rows: [],
    decisions: [],
    until: null,
    origin: null,
    closed: null,
    unrouted: false,
    route: null,
    rank: null,
    when: null,
    due: null,
    verdict: null,
    note: null,
    goal: null,
    doneWhen: [],
    plan: null,
    ask: null,
    for: [],
    ...fields,
  };
}

// The titles of the sample cards ranked after the first one that starts next.
const NEXT_TITLES = [
  'Search in past sessions',
  'Theme the forms popup',
  'Shorter build log',
  'Pin a session to the top',
  'Rename a worker in place',
  'Copy a card as text',
];

// The first manager's sample cards, one or more in every group and fold of its hub, worker 1 and 2 being its first two
// worker rows (left out of `rows` when it has fewer); the last was done the day before `now`, so it shows nowhere.
function sampleInitiatives(
  workerIds: readonly string[],
  now: number,
): Initiative[] {
  const rowsAt = (index: number) => workerIds.slice(index, index + 1);
  return [
    sampleInitiative('I52', 'Retro build: stop-hook check', 'offered', {
      waits: [{ kind: 'pick', text: null }],
      origin: {
        ledger: 'software-factory',
        id: cardIdOf('software-factory', 'I12'),
        words: 'check the stop hook in the retro build',
      },
    }),
    sampleInitiative('I29', 'Shop popup layout', 'in progress', {
      route: 'worker',
      waits: [{ kind: 'answer', text: 'Which of the two layouts to build' }],
      rows: rowsAt(0),
    }),
    sampleInitiative('I60', 'Install Auri 1.131.0', 'routed', {
      route: 'follow-up',
      waits: [{ kind: 'install', text: 'Auri 1.131.0' }],
      ask: { kind: 'install', target: 'Auri 1.131.0' },
      for: [
        { id: cardIdOf(SAMPLE_LEDGER, 'I70'), name: 'Faster app start' },
        { id: cardIdOf(SAMPLE_LEDGER, 'I71'), name: 'Session search' },
      ],
    }),
    sampleInitiative('I61', 'Send the audio brief', 'routed', {
      route: 'follow-up',
      waits: [{ kind: 'owed', text: 'The audio brief to the sound team' }],
      ask: { kind: 'send', target: 'The audio brief to the sound team' },
      for: [{ id: cardIdOf(SAMPLE_LEDGER, 'I72'), name: 'Shop sounds' }],
    }),
    sampleInitiative('I48', 'Worker status fix', 'in progress', {
      route: 'worker',
      rows: rowsAt(0),
      verdict: {
        kind: 'confirmed',
        measured: 'status matches on 12 of 12 runs',
        source: 'metrics/worker-status/report.md item 1',
        at: now,
      },
    }),
    sampleInitiative('I31', 'Weekly cost report', 'in progress', {
      route: 'worker',
      rows: rowsAt(1),
    }),
    sampleInitiative('I33', 'Quieter build alerts', 'routed', {
      route: 'worker',
      rank: 1,
      note: 'Stopped after the plan, build not started',
    }),
    ...NEXT_TITLES.map((title, index) =>
      sampleInitiative(`I${62 + index}`, title, 'routed', {
        route: 'follow-up',
        rank: index + 2,
      }),
    ),
    sampleInitiative('I20', 'Check the usage limits on Mondays', 'routed', {
      route: 'duty',
      when: 'every Monday',
    }),
    sampleInitiative('I40', 'Queue the weekly retro', 'parked', {
      until: 'reset',
    }),
    sampleInitiative('I41', 'Theme the settings page', 'parked'),
    sampleInitiative('I45', 'Wake rule fix', 'done', { closed: now }),
    sampleInitiative('I19', 'Old capture fix', 'done', {
      closed: localMidnightOf(now) - 1,
    }),
  ];
}

// The checklist each demo worker shows, in turn by its place among the workers: its items, how many are done, and
// whether a turn runs.
const WORKER_CHECKLISTS: readonly {
  items: readonly string[];
  done: number;
  turnRunning: boolean;
}[] = [
  {
    items: ['Drop the TUI entry point', 'Move its keys', 'Run the tests'],
    done: 1,
    turnRunning: true,
  },
  {
    items: [
      'Read the transport spec',
      'Build the relay',
      'Wire the reconnect',
      'Run the self-test',
    ],
    done: 2,
    turnRunning: false,
  },
  {
    items: ['Map the ACP calls', 'Write the adapter'],
    done: 0,
    turnRunning: true,
  },
];

// Each worker's sample flow on the Checklist flow, which every app holds.
function workerSample(
  sessionId: string,
  index: number,
  context: DemoPageContext,
): SessionFlow {
  const { items, done, turnRunning } =
    WORKER_CHECKLISTS[index % WORKER_CHECKLISTS.length];
  return sampleFlow(sessionId, context.scratchDir, {
    checklist: sampleChecklist(items, done),
    turnRunning,
  });
}

// Step `managers.section`: shows the Managers section alone for the step's length, holding main's demo managers and
// their workers, and expands the hub's Initiatives section. The beat shows each worker's sample flow, so its entry
// draws its workflow chip, and the first manager's sample initiatives, then that manager; the next folds that manager,
// so its card lists its workers as small cards, and stepping back unfolds it. Shown samples are shown again when the
// demo managers' workers change. The samples, the fold and the holds end with the stage.
export function registerDemoSteps(
  services: PageServices,
  deps: ManagersPageDemoDeps,
): Disposable {
  return services.demoSteps.register({
    id: 'managers.section',
    section: 'sessions',
    order: 25,
    title: 'Managers',
    caption:
      "Manager sessions hold their workers in the Managers section, each worker nested under its manager with its workflow chip; a manager's card is one row of its name, profile and Needs you, and folded it lists its workers as small cards. A manager's hub lists what needs you, each with why, then the work in progress with the workers on it, then the folds At token reset, Parked and Done today.",
    files: [
      'src/plugins/managers/page/start.ts',
      'src/plugins/managers/page/hub-sections.ts',
      'src/plugins/managers/page/initiatives-model.ts',
      'src/plugins/managers/main/start.ts',
      'src/plugins/managers/main/managers-state.ts',
      'src/plugins/managers/layouts/default/layout.js',
    ],
    async enter(context) {
      const { boss, audit } = context.sessions;
      if (boss === undefined) {
        throw new Error('managers.section: no demo session');
      }
      const hold = deps.showOnly('managers');
      const hubHold = deps.showHubForNow(INITIATIVES_SECTION);
      let isFolded = false;
      const setFolded = (next: boolean) => {
        if (isFolded !== next) {
          isFolded = next;
          deps.toggleFold(boss);
        }
      };
      let samples: Disposable[] = [];
      // The workers the shown samples were built from, as JSON; null while none are shown.
      let shownWorkers: string | null = null;
      const workersNow = () => {
        const managers = audit === undefined ? [boss] : [boss, audit];
        return managers.flatMap((managerId) => deps.workersOf(managerId));
      };
      const disposeSamples = () => {
        const shown = samples;
        samples = [];
        shownWorkers = null;
        callEach(shown, (sample) => sample.dispose());
      };
      const showSamples = () => {
        disposeSamples();
        const workers = workersNow();
        shownWorkers = JSON.stringify(workers);
        samples = [
          ...workers.map((workerId, index) =>
            deps.showSample(workerSample(workerId, index, context)),
          ),
          deps.showInitiatives(
            boss,
            sampleInitiatives(deps.workersOf(boss), services.clock.now()),
          ),
          deps.showHeld(boss, SAMPLE_HELD),
        ];
      };
      const workersFollow = deps.workersChanged(() => {
        const isShownOfOtherWorkers =
          shownWorkers !== null &&
          shownWorkers !== JSON.stringify(workersNow());
        if (isShownOfOtherWorkers) {
          showSamples();
        }
      });
      return {
        beats: [
          {
            name: 'Managers and workers',
            show() {
              setFolded(false);
              showSamples();
              deps.activate(boss);
            },
          },
          {
            name: 'A folded manager',
            show() {
              setFolded(true);
            },
          },
        ],
        dispose() {
          callEach<() => void>(
            [
              () => workersFollow.dispose(),
              () => setFolded(false),
              disposeSamples,
              () => hubHold.dispose(),
              () => hold.dispose(),
            ],
            (step) => step(),
          );
        },
      };
    },
  });
}
