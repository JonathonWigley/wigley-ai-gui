import type { DemoPageContext } from '../../../contracts/demo';
import type { Disposable } from '../../../contracts/disposable';
import type { PageServices } from '../../../contracts/plugin';
import { callEach } from '../../../shared/call-each';
import {
  sampleChecklist,
  sampleFlow,
  type SessionFlow,
} from '../../workflow/contract';
import type {
  Initiative,
  InitiativeWaits,
  ManagerNotification,
} from '../contract';

export interface ManagersPageDemoDeps {
  // sessions.showOnly
  showOnly(sectionId: string): Disposable;
  // sessions.activate
  activate(sessionId: string): void;
  // The workers linked to the manager whose rows `sessions.rows` holds.
  workersOf(managerId: string): string[];
  // A row's title.
  titleOf(rowId: string): string;
  // workflow.showSample
  showSample(flow: SessionFlow): Disposable;
  // Shows `initiatives` in the manager's hub in place of its ledger's until the dispose.
  showInitiatives(
    managerId: string,
    initiatives: readonly Initiative[],
  ): Disposable;
  // Shows `notifications` (newest first) in the manager's hub in place of its own until the dispose.
  showNotifications(
    managerId: string,
    notifications: readonly ManagerNotification[],
  ): Disposable;
  // chat.showHubForNow
  showHubForNow(sectionId: string): Disposable;
  // sessions.foldRowAt: folds the row, or unfolds a folded one.
  toggleFold(rowId: string): void;
}

const INITIATIVES_SECTION = 'managers.initiatives';
const WORKER_CHAT_SECTION = 'managers.workerChat';
const MINUTE_MS = 60_000;

function sampleInitiative(
  id: string,
  text: string,
  title: string | null,
  state: Initiative['state'],
  open: boolean,
  owner: string | null,
  waits: InitiativeWaits | null,
): Initiative {
  return {
    id,
    text,
    title,
    state,
    open,
    owner,
    waits,
    updated: '2026-12-02T09:00:00Z',
  };
}

// The first manager's sample initiatives: three open, the first two owned by its first two workers (no one's when it
// has fewer) and the third by no one, the first waiting on the user's review, the second on an answer it names and the
// third on nothing; then one parked.
function sampleInitiatives(workerTitles: readonly string[]): Initiative[] {
  const ownerAt = (index: number) => workerTitles.at(index) ?? null;
  return [
    sampleInitiative(
      'i1',
      'Remove the TUI',
      'Remove the TUI',
      'in progress',
      true,
      ownerAt(0),
      { kind: 'review', text: null },
    ),
    sampleInitiative(
      'i2',
      'Move transport to relay',
      'Transport to relay',
      'routed',
      true,
      ownerAt(1),
      { kind: 'answer', text: 'which retry policy' },
    ),
    sampleInitiative(
      'i3',
      'Write the ACP adapter',
      null,
      'new',
      true,
      null,
      null,
    ),
    sampleInitiative(
      'i4',
      'Theme the settings page',
      'Theme the settings page',
      'parked',
      false,
      null,
      null,
    ),
  ];
}

// The first manager's sample notifications in time order, each with the place among its workers of the one that sent
// it and how many minutes before the show it came: every one taken in but the last.
const SAMPLE_NOTIFICATIONS: readonly {
  kind: ManagerNotification['kind'];
  summary: string;
  worker: number;
  minutesAgo: number;
}[] = [
  {
    kind: 'result',
    summary: 'Dropped the TUI entry point',
    worker: 0,
    minutesAgo: 95,
  },
  {
    kind: 'result',
    summary: 'Read the transport spec; the relay is next',
    worker: 1,
    minutesAgo: 80,
  },
  {
    kind: 'result',
    summary: 'Moved the TUI keys to the shell keymap',
    worker: 0,
    minutesAgo: 62,
  },
  {
    kind: 'handoff',
    summary: 'Form for review: pick the reconnect backoff',
    worker: 1,
    minutesAgo: 45,
  },
  {
    kind: 'stopped',
    summary: 'Stopped after mapping the ACP calls',
    worker: 2,
    minutesAgo: 30,
  },
  {
    kind: 'question',
    summary: "Keep the TUI's --json flag for scripts?",
    worker: 0,
    minutesAgo: 12,
  },
  {
    kind: 'result',
    summary: 'The relay builds and its self-test passes',
    worker: 1,
    minutesAgo: 3,
  },
];

// The first manager's sample notifications, newest first as the slot holds them, each from its worker's title in turn
// (`chatroom` when it has no workers).
function sampleNotifications(
  workerTitles: readonly string[],
  now: number,
): ManagerNotification[] {
  const lastIndex = SAMPLE_NOTIFICATIONS.length - 1;
  return SAMPLE_NOTIFICATIONS.map(
    ({ kind, summary, worker, minutesAgo }, index) => ({
      id: `sample-${index + 1}`,
      at: now - minutesAgo * MINUTE_MS,
      from:
        workerTitles.length === 0
          ? 'chatroom'
          : workerTitles[worker % workerTitles.length],
      kind,
      summary,
      takenIn: index !== lastIndex,
    }),
  ).reverse();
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
// their workers, and expands the hub's Initiatives and Worker chat sections. The beat shows each worker's sample flow,
// so its entry draws its workflow chip, and the first manager's sample initiatives and notifications, then that
// manager; the next folds that manager, so its card lists its workers as small cards, and stepping back unfolds it.
// The samples, the fold and the holds end with the stage.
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
      "Manager sessions hold their workers in the Managers section, each worker nested under its manager with its workflow chip; a manager's card is one row of its name, profile and Needs you, and folded it lists its workers as small cards. A manager's hub lists the initiatives that need you, with the workers that have them, and its Worker chat: what its workers sent it, newest at the bottom.",
    files: [
      'src/plugins/managers/page/start.ts',
      'src/plugins/managers/page/hub-sections.ts',
      'src/plugins/managers/page/initiatives-model.ts',
      'src/plugins/managers/page/worker-chat-model.ts',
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
      const hubHolds = [
        deps.showHubForNow(INITIATIVES_SECTION),
        deps.showHubForNow(WORKER_CHAT_SECTION),
      ];
      let isFolded = false;
      const setFolded = (next: boolean) => {
        if (isFolded !== next) {
          isFolded = next;
          deps.toggleFold(boss);
        }
      };
      let samples: Disposable[] = [];
      const disposeSamples = () => {
        const shown = samples;
        samples = [];
        callEach(shown, (sample) => sample.dispose());
      };
      const showSamples = () => {
        disposeSamples();
        const managers = audit === undefined ? [boss] : [boss, audit];
        const workers = managers.flatMap((managerId) =>
          deps.workersOf(managerId),
        );
        const bossTitles = deps
          .workersOf(boss)
          .map((workerId) => deps.titleOf(workerId));
        samples = [
          ...workers.map((workerId, index) =>
            deps.showSample(workerSample(workerId, index, context)),
          ),
          deps.showInitiatives(boss, sampleInitiatives(bossTitles)),
          deps.showNotifications(
            boss,
            sampleNotifications(bossTitles, services.clock.now()),
          ),
        ];
      };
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
              () => setFolded(false),
              disposeSamples,
              ...hubHolds.map((hubHold) => () => hubHold.dispose()),
              () => hold.dispose(),
            ],
            (step) => step(),
          );
        },
      };
    },
  });
}
