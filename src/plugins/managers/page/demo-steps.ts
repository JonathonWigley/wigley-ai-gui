import type { DemoPageContext } from '../../../contracts/demo';
import type { Disposable } from '../../../contracts/disposable';
import type { PageServices } from '../../../contracts/plugin';
import { callEach } from '../../../shared/call-each';
import {
  sampleChecklist,
  sampleFlow,
  type SessionFlow,
} from '../../workflow/contract';
import type { Initiative, InitiativeWaits } from '../contract';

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
    rows: [],
    until: null,
    origin: null,
    closed: null,
    unrouted: false,
  };
}

// The first manager's sample initiatives: three open, the first two owned by its first two workers (no one's when it
// has fewer) and the third by no one, the first waiting on the user's review, the second on an answer it names and the
// third on nothing; then one parked.
function sampleInitiatives(workerTitles: readonly string[]): Initiative[] {
  const ownerAt = (index: number) => workerTitles.at(index) ?? null;
  return [
    sampleInitiative(
      'managers/I1',
      'Remove the TUI',
      'Remove the TUI',
      'in progress',
      true,
      ownerAt(0),
      { kind: 'review', text: null },
    ),
    sampleInitiative(
      'managers/I2',
      'Move transport to relay',
      'Transport to relay',
      'routed',
      true,
      ownerAt(1),
      { kind: 'answer', text: 'which retry policy' },
    ),
    sampleInitiative(
      'managers/I3',
      'Write the ACP adapter',
      null,
      'new',
      true,
      null,
      null,
    ),
    sampleInitiative(
      'managers/I4',
      'Theme the settings page',
      'Theme the settings page',
      'parked',
      false,
      null,
      null,
    ),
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
// so its card lists its workers as small cards, and stepping back unfolds it. The samples, the fold and the holds end
// with the stage.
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
      "Manager sessions hold their workers in the Managers section, each worker nested under its manager with its workflow chip; a manager's card is one row of its name, profile and Needs you, and folded it lists its workers as small cards. A manager's hub lists what needs you: the messages your stop holds, then the initiatives, with the workers that have them.",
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
          deps.showHeld(boss, SAMPLE_HELD),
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
