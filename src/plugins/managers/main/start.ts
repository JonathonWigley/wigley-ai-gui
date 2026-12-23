import type { Disposable } from '../../../contracts/disposable';
import type {
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import { agentPluginDir } from '../../../shared/agent-plugin';
import { appEndpointDir } from '../../../shared/app-endpoint-dir';
import { errorText } from '../../../shared/error-text';
import { firstLine } from '../../../shared/first-line';
import { isSameJson } from '../../../shared/json';
import { createSerialQueue } from '../../../shared/serial-queue';
import { TIMED_OUT, withinDeadline } from '../../../shared/within-deadline';
import { agentCommandsMainKey } from '../../agent-commands/contract';
import {
  type ChatMainEvents,
  chatControlsSlot,
  chatEntriesSlot,
  chatMainKey,
  chatSessionSlot,
} from '../../chat/contract';
import { checksMainKey, type SessionFacts } from '../../checks/contract';
import {
  formsCardsSlot,
  formsHeldSlot,
  formsMainKey,
  type FormsMainEvents,
} from '../../forms/contract';
import {
  type MailboxMainEvents,
  mailboxMainKey,
  type Receipt,
  type RowMail,
  senderRowOf,
} from '../../mailbox/contract';
import {
  editableTitle,
  NEEDS_YOU_ACTIVITY,
  type SessionRow,
  type SessionsMainEvents,
  sessionsActivitySlot,
  sessionsMainKey,
  sessionsRowsSlot,
  topActivity,
} from '../../sessions/contract';
import { usageSnapshotSlot } from '../../usage/contract';
import {
  CHECKLIST_DECLARED,
  type FlowBase,
  isHeldForReview,
  type SessionFlow,
  type StageReview,
  workflowDeclaredSlot,
  workflowFlowsSlot,
  workflowMainKey,
} from '../../workflow/contract';
import {
  type CardId,
  cardRefOf,
  EMPTY_MANAGERS_STATE,
  type HeldWaits,
  type Initiative,
  type ManagersChannel,
  type ManagersMainEvents,
  type ManagersReleased,
  type ManagersState,
  type ManagersWorkerClosed,
  managersDomainPendingSlot,
  managersDomainsSlot,
  managersInitiativesSlot,
  managersEveryRowSlot,
  managersStateSlot,
  reviewsHeldRound,
  TELL_USER,
} from '../contract';
import layoutTypes from '../layouts/layout.d.ts?raw';
import { managersManifest } from '../manifest';
import { AGENT_GUARD_HOOK, createAgentGuard } from './agent-guard';
import { createBoardWriter } from './board-writer';
import { createCapture, formNotesManager, formNotesText } from './capture';
import {
  type BoardEvent,
  cardChangesOf,
  isFormWithUser,
  WORKER_WAITS,
  WORKER_WAITS_SOURCES,
  type WorkerWaitsSource,
} from './card-moves';
import { type BoardRead, createCardSync, type LedgerState } from './card-sync';
import {
  COMPLETION_CHECK_HOOK,
  createCompletionCheck,
} from './completion-check';
import {
  BEYOND_STANDING,
  createDecisionPins,
  PASSED_DOWN_BEYOND_STANDING,
} from './decision-pins';
import { createDecisionSection } from './decision-section';
import { registerDemoSteps } from './demo-steps';
import { createDomainBlocks, type DomainBlocks } from './domain-blocks';
import {
  attachRefusal,
  CARDS_REFUSAL,
  type DomainStatus,
  domainPendingNote,
  LAUNCH_REFUSAL,
  NO_DOMAIN_STATUS,
  nextDomainStatus,
} from './domain-status';
import { createDomainRebind } from './domain-rebind';
import { nodesOfDomains, type RowNode } from './domain-tree';
import { addDriveActions, DRIVE_MANAGER_TITLE } from './drive-actions';
import { createFormCardWaits } from './form-card-waits';
import { createManagerHooks } from './hooks';
import {
  createInitiativesWatch,
  initiativeOf,
  type InitiativesSnapshot,
  initiativesByRow,
  ledgerByRow,
  ledgersOf,
  writeByRow,
} from './initiatives-watch';
import { installsDone } from './install-asks';
import { createPlanFolders } from './plan-folders';
import { createPlanLinks } from './plan-links';
import { createLinkNotes } from './link-notes';
import { forwardApproval } from './forward-approval';
import { createManagerControls } from './manager-controls';
import { managerExemption } from './manager-exemption';
import { managerBase } from './manager-flow';
import {
  attach,
  everyRowState,
  isHeld,
  keepRows,
  launched,
  type ManagerEnding,
  type ManagersOutcome,
  type ManagersRefusal,
  managerAtStart,
  publishedState,
  reconciled,
  roleApplied,
  rowClosed,
  toggleAnswers,
  withoutStaleEnded,
} from './managers-state';
import {
  createHeldPrefix,
  createHoldReminder,
  HOLD_REMINDER_HOOK,
} from './hold-note';
import { createManagerRowsFile } from './manager-rows-file';
import { createManagersStore } from './managers-store';
import { createMoveOnTool, MOVE_ON, MOVE_ON_TOOLS } from './move-on-tool';
import { ownsOpenForm } from './owns-open-form';
import { RESEARCH_INDEX } from './research-index';
import { createResearchLedgerWatch } from './research-watch';
import { createResetList } from './reset-list';
import {
  closesCards,
  createResultCards,
  installNeededOf,
} from './result-cards';
import { type CardsRead, createResultHold } from './result-hold';
import { createReviewReminder } from './review-reminder';
import { createRoleNotes } from './role-notes';
import { createRouteGate, ROUTE_GATE_HOOK } from './route-gate';
import { createRunStarts } from './run-starts';
import { createSeedStore } from './seed-store';
import { withStandInIntake, writeManagersFixture } from './selftest-fixture';
import { BOSS_TITLE, managersSelfTestScript } from './selftest-script';
import { sendEvent } from './send-event';
import {
  PASSED_DOWN_INSTRUCTIONS,
  STANDING_INSTRUCTIONS,
} from './standing-instructions';
import { createStandingNotes } from './standing-notes';
import { createCoalesced } from './coalesced';
import { createStopGate, STOP_GATE_HOOK } from './stop-gate';
import { createStopReports } from './stop-reports';
import { stoppedLineOf } from './stopped-line';
import {
  setManagerModel,
  setWorkerModel,
  type SetWorkerModelDeps,
} from './set-worker-model';
import { createTakeOver } from './take-over';
import { createTellUserTool, TELL_USER_TOOLS } from './tell-user-tool';
import { createWorkerPackets } from './worker-decisions';
import { workerNote } from './worker-note';
import { createWorkerBriefs, WORKER_RULES } from './worker-rules';

type ManagersApi = MainApi<
  typeof managersManifest,
  ManagersChannel,
  ManagersMainEvents,
  QualifiedEvents<'chat', ChatMainEvents> &
    QualifiedEvents<'sessions', SessionsMainEvents> &
    QualifiedEvents<'mailbox', MailboxMainEvents> &
    QualifiedEvents<'forms', FormsMainEvents>
>;

type ManagersMethod = keyof ManagersChannel['invoke'] & string;

// How long `managers.seed` waits for a row's host session id.
const HOST_SESSION_ID_WAIT_MS = 10_000;

// How long a worker's result waits for its git facts before it counts as not pushed.
const RESULT_FACTS_DEADLINE_MS = 5_000;

// How long a worker's result waits for its manager's fresh ledger read before it closes only the cards already linked.
const RESULT_LINKS_DEADLINE_MS = 5_000;

const CLOSE_READS_DEADLINE_MS = 5_000;
const CARD_LABEL_MAX = 200;

// The drive run's switch to the `intake` on `PATH`, which takes effect only beside a non-empty `DECISION_DOMAINS_ROOT`.
const DRIVE_REAL_INTAKE_ENV = 'MANAGERS_DRIVE_REAL_INTAKE';
const DOMAINS_ROOT_ENV = 'DECISION_DOMAINS_ROOT';

// The app's pinned manager rules: a folder of the `auri` agent plugin and its two files.
const PINNED_RULES_FOLDER = 'rules';
const MANAGER_RULES_FILE = 'manager.md';
const WORKER_OF_MANAGER_RULES_FILE = 'worker-of-manager.md';

type ChangedOutcome = Extract<ManagersOutcome, { kind: 'changed' }>;

function rowTitle(row: SessionRow): string {
  return editableTitle(row.titles) || row.label;
}

function lastSentOf(
  mail: readonly RowMail[],
  fromRow: string,
  toRow: string,
): string | null {
  const last = mail.findLast(
    ({ message }) =>
      senderRowOf(message) === fromRow && message.to.includes(toRow),
  );
  return last?.message.subject ?? null;
}

// Whether the facts hold a root, no root is unknown and no root holds a commit not pushed since its merge base.
function isAllPushed(facts: SessionFacts): boolean {
  return (
    facts.roots.length > 0 &&
    facts.roots.every(
      (root) =>
        root.unknown === null && root.commits.every((commit) => commit.pushed),
    )
  );
}

// The board event a stage review's change makes; null for a change that moves no card.
function reviewEventOf(
  last: StageReview | null,
  review: StageReview | null,
): BoardEvent | null {
  const from = last?.state ?? null;
  const to = review?.state ?? null;
  if (from === to) {
    return null;
  }
  if (to === 'held') {
    return { kind: 'stageHeld' };
  }
  if (to === 'revising') {
    return { kind: 'sentBack' };
  }
  const wasUnderReview = from === 'held' || from === 'revising';
  return wasUnderReview ? { kind: 'stageReleased' } : null;
}

// The receipt's message among the row's mail when this is the row's first receipt of it; null otherwise.
function firstReceiptsMail(
  mail: readonly RowMail[],
  receipt: Receipt,
): RowMail | null {
  const found = mail.find(({ message }) => message.id === receipt.messageId);
  const first = found?.receipts.find(
    ({ rowId, copy }) => rowId === receipt.rowId && !copy,
  );
  const isFirst =
    first !== undefined &&
    first.state === receipt.state &&
    first.at === receipt.at;
  return isFirst ? (found ?? null) : null;
}

// `nodes` split as the decision stores read them: `owned`, each node owned where it appears; `passedDown`, each node
// passed down where it appears. A node owned in one place and passed down in another is in both.
function splitNodes(nodes: readonly RowNode[]): {
  owned: string[];
  passedDown: string[];
} {
  const owned = new Set<string>();
  const passed = new Set<string>();
  for (const node of nodes) {
    (node.owned ? owned : passed).add(node.node);
  }
  return { owned: [...owned], passedDown: [...passed] };
}

// Each listed domain ledger's state: read with its items, unreadable with its logged line, else not yet read.
function ledgerStatesOf(
  snapshot: InitiativesSnapshot,
): Map<string, LedgerState> {
  const states = new Map<string, LedgerState>();
  for (const ledger of Object.keys(snapshot.parents)) {
    const read = snapshot.ledgers.find((each) => each.ledger === ledger);
    if (read !== undefined) {
      states.set(ledger, { kind: 'read', initiatives: read.initiatives });
    } else if (Object.hasOwn(snapshot.unreadable, ledger)) {
      states.set(ledger, {
        kind: 'unreadable',
        reason: snapshot.unreadable[ledger],
      });
    } else {
      states.set(ledger, { kind: 'unread' });
    }
  }
  return states;
}

// Keeps the managers, their workers' links and the ended managers in `managers.json` and `managers.state`, and in
// `managers.json` too the card wants, the last renumber applied per ledger and the token resets sent; the manifest
// names what the part does. Its invariants: every change runs one at a time after the file's load, so none lands on the
// empty state and is lost to the load, and a file it cannot read is never written in that run. The demo step's managers
// and links replace the real ones in `managers.state` and the presenter route until the step ends, and stand beside
// them in `managers.everyRow`, never in the file: a close, the prune, a stop event, the stop gate, a link note, the
// exemptions, the chat-only rows, the stop hold, the review reminder, an approval's forward, a hand-off, a takeover and
// every board write act on the real state only, and a page call naming a demo row is refused. Each real manager and
// each demo manager is on the Manager flow base, a demo manager's with no initiatives, its stage read from the row's
// top activity in `sessions.activity` among the rest, set only when it changed and taken off when the row stops being a
// manager or the part stops. A worker's note at its process start reads the state holding its row, else the one holding
// its starter, the launching manager's before the launch link lands. A real row holds a manager entry exactly while its
// chat role is the `role` setting: every tag and untag runs through `applyRole`, with the row's chat role as the step
// runs: from a role change, the page's toggle, a launch's start or the reconcile.
// Model and effort are set at a tag, never for a manager the file already held and never over a value the row's launch
// named, and by the `setWorkerModel` command on a manager's own worker.
export const managersMainPart: MainPart<typeof managersManifest> = {
  manifest: managersManifest,
  start(api: ManagersApi) {
    const { services } = api;
    const { log } = services;
    // Under the self-test and in a drive run, `intake` is the fixture's stand-in, whose one domain names the manager
    // they start, so workers attach with the domain-pending gate in force and the user's ledgers are never read. A
    // drive run given both the real-intake switch and a domains root runs the `intake` on `PATH` on that root.
    const domainsRoot = services.agentEnvironment[DOMAINS_ROOT_ENV] ?? '';
    const drivesRealIntake =
      services.selfTest === null &&
      api.drive !== null &&
      services.agentEnvironment[DRIVE_REAL_INTAKE_ENV] === '1' &&
      domainsRoot !== '';
    const driveTitle =
      api.drive === null || drivesRealIntake ? null : DRIVE_MANAGER_TITLE;
    const fixtureTitle = services.selfTest === null ? driveTitle : BOSS_TITLE;
    if (drivesRealIntake) {
      log(`drive: real intake on ${domainsRoot}`);
    }
    const processes =
      fixtureTitle === null
        ? services.processes
        : withStandInIntake(
            services.processes,
            writeManagersFixture(services, services.homeDir, fixtureTitle),
          );
    api.layouts.register({ layoutTypes });
    const chat = api.dependency(chatMainKey);
    const mailbox = api.dependency(mailboxMainKey);
    const checks = api.dependency(checksMainKey);
    const sessions = api.dependency(sessionsMainKey);
    const workflow = api.dependency(workflowMainKey);
    const rows = api.state.read(sessionsRowsSlot);
    const chatSessions = api.state.read(chatSessionSlot);
    const chatControls = api.state.read(chatControlsSlot);
    const flows = api.state.read(workflowFlowsSlot);
    const declaredWorkflows = api.state.read(workflowDeclaredSlot);
    const held = api.state.read(formsHeldSlot);
    const activities = api.state.read(sessionsActivitySlot);
    const stateSlot = api.state.publish(managersStateSlot);
    const everyRowSlot = api.state.publish(managersEveryRowSlot);
    const store = createManagersStore(api.data);
    const managerRows = createManagerRowsFile({
      files: services.files,
      paths: services.paths,
      dir: appEndpointDir(
        services.paths,
        services.homeDir,
        services.appInstance.id,
      ),
      log,
    });
    // Every change, in arrival order; the load is its first step.
    const changes = createSerialQueue();
    let real: ManagersState = EMPTY_MANAGERS_STATE;
    // The demo step's managers and links, published in place of the real ones, which return when it ends, and never
    // saved.
    let demo: ManagersState | null = null;
    let published: ManagersState = EMPTY_MANAGERS_STATE;
    // The state that owns the row: the demo's while a demo holds it, else the
    // real one.
    const stateOf = (rowId: string): ManagersState =>
      demo !== null && isHeld(demo, rowId) ? demo : real;
    // Set by a load that failed: the file is the user's state, so this run writes none.
    let savesNothing = false;
    let isStopped = false;
    // Row id → the title its row last had, so a row that left `sessions.rows` keeps its name.
    const titles = new Map<string, string>();
    // Row id → the host session id and profile a real manager's row last had, so its ended entry names them once the
    // row is gone.
    const hosts = new Map<
      string,
      { hostSessionId: string | null; profile: string | null }
    >();
    const lastHostSessionIds = new Map<string, string>();
    const seeHostSessionId = (
      rowId: string,
      row: SessionRow | undefined,
    ): void => {
      const hostSessionId = row?.hostSessionId ?? null;
      if (hostSessionId !== null) {
        lastHostSessionIds.set(rowId, hostSessionId);
      }
    };
    for (const [rowId, row] of rows.all()) {
      seeHostSessionId(rowId, row);
    }
    // Each open manager a takeover is closing: its close records no ended manager.
    const takenOver = new Set<string>();
    // Each manager row's Manager flow base, as last set.
    const bases = new Map<string, FlowBase>();

    stateSlot.set(EMPTY_MANAGERS_STATE);
    everyRowSlot.set(EMPTY_MANAGERS_STATE);

    // A row in the real state's managers; demo managers are left out.
    const isRealManager = (rowId: string): boolean =>
      Object.hasOwn(real.managers, rowId);
    // Whether `row` is a live real worker of `managerRow`; a closed row has lost its link.
    const isWorkerOf = (row: string, managerRow: string): boolean =>
      Object.hasOwn(real.workers, row) && real.workers[row] === managerRow;

    const forms = api.dependency(formsMainKey);

    // The Answers forms switch line reads the manager's state when a hand-off is written.
    const hooks = createManagerHooks({
      answersForms: (managerId) =>
        stateOf(managerId).managers[managerId]?.answersForms ?? false,
    });
    // `realDomainsOf` is declared below; the section reads it only when a hand-off is written.
    const decisionSection = createDecisionSection({
      processes,
      log,
      domainsOf: (rowId) => realDomainsOf(rowId),
      parentOf: (domain) => listedInitiatives.parents[domain] ?? null,
    });
    const route = sessions.addPresenterRoute((ownerSessionId) => {
      const { workers } = stateOf(ownerSessionId);
      if (!Object.hasOwn(workers, ownerSessionId)) {
        return null;
      }
      const managerId = workers[ownerSessionId];
      return {
        presentIn: managerId,
        reviews: true,
        hooks,
        sections: [decisionSection],
      };
    });

    // The row's title now, else the last one read, else its id.
    const titleOf = (rowId: string): string => {
      const row = rows.get(rowId);
      if (row === undefined) {
        return titles.get(rowId) ?? rowId;
      }
      const title = rowTitle(row);
      titles.set(rowId, title);
      return title;
    };

    // The row's host session id and profile now, each else the last one read.
    const hostOf = (
      rowId: string,
    ): { hostSessionId: string | null; profile: string | null } => {
      const last = hosts.get(rowId);
      const host = {
        hostSessionId:
          rows.get(rowId)?.hostSessionId ?? last?.hostSessionId ?? null,
        profile: chat.profileOf(rowId) ?? last?.profile ?? null,
      };
      hosts.set(rowId, host);
      return host;
    };

    // What a manager's close records of its row now.
    const endingOf = (rowId: string): ManagerEnding => ({
      title: titleOf(rowId),
      ...hostOf(rowId),
      endedAt: new Date(services.clock.now()).toISOString(),
    });

    const forward = forwardApproval({
      state: () => real,
      hostSessionIdOf: (rowId) => rows.get(rowId)?.hostSessionId ?? null,
      approvedActions: (hostSessionId, roundId) =>
        forms.approvedActions(hostSessionId, roundId),
      userTyped: (sessionId) => chat.userTyped(sessionId),
      chat,
    });

    // The app's pinned rules as last read, null until read or when unreadable: `manager.md` for a manager row,
    // `worker-of-manager.md` for a worker's note. Read at start and again at each tag, so an edit reaches the next
    // process start after either.
    const pinned: { manager: string | null; workerOfManager: string | null } = {
      manager: null,
      workerOfManager: null,
    };
    const rulesFolder = services.paths.join(
      agentPluginDir(services.appDir, services.paths),
      PINNED_RULES_FOLDER,
    );
    const readPinned = async (file: string): Promise<string | null> => {
      try {
        const text = await services.files.read(
          services.paths.join(rulesFolder, file),
        );
        return text.trimEnd();
      } catch (error) {
        log(`pinned rules ${file} not read: ${errorText(error)}`);
        return null;
      }
    };
    // Counts pinned reads started, so only the latest one stores what it read.
    let pinnedReads = 0;
    // Never rejects: `readPinned` logs a failed read as null. Resolves to this read's manager rules.
    const readPinnedRules = async (): Promise<string | null> => {
      pinnedReads += 1;
      const readNumber = pinnedReads;
      const [manager, workerOfManager] = await Promise.all([
        readPinned(MANAGER_RULES_FILE),
        readPinned(WORKER_OF_MANAGER_RULES_FILE),
      ]);
      // The manager rules link files by relative path, which a session in any folder cannot follow, so the text
      // names the folder it was read from. The worker's rules name no file.
      const managerWithFolder =
        manager === null
          ? null
          : `${manager}\n\nFiles these rules name are in ${rulesFolder}.`;
      if (readNumber === pinnedReads) {
        pinned.manager = managerWithFolder;
        pinned.workerOfManager = workerOfManager;
      }
      return managerWithFolder;
    };
    // The latest read of the pinned rules, which a tag's role note waits on.
    let pinnedRead = readPinnedRules();

    const isManagerRole = (rowId: string): boolean =>
      chat.roleOf(rowId) === api.settings().role;

    // Each node's standing instructions as last read: `standing` for a node a manager owns or a worker's card domain,
    // `passedDown` for an ancestor of one. A change reaches each running manager through `standingNotes`. Each node's
    // decisions beyond its standing instructions as last read, `beyondStanding` and `passedDownBeyond` split as the
    // standing ones are, which `decisionPins` sends a manager after its compaction. A worker's note composes each
    // node's decisions from both, so a change to either runs the rules check. Each owned domain's research index as
    // last read, which nothing pushes to a running session. Each node's worker rules and worker brief as last read,
    // owned or not, whose change reaches each running worker through `linkNotes`, as a decisions change does. Both
    // checks run once a burst of ledger writes and re-reads settles (`coalesced.ts`).
    const standingCheck = createCoalesced({
      run: () => standingNotes.check(),
      timers: services.timers,
    });
    const rulesCheck = createCoalesced({
      run: () => linkNotes.checkRules(),
      timers: services.timers,
    });
    const standing = createDomainBlocks({
      processes,
      log,
      source: STANDING_INSTRUCTIONS,
      changed: () => {
        standingCheck.request();
        rulesCheck.request();
      },
    });
    const beyondStanding = createDomainBlocks({
      processes,
      log,
      source: BEYOND_STANDING,
      changed: () => rulesCheck.request(),
    });
    const passedDownBeyond = createDomainBlocks({
      processes,
      log,
      source: PASSED_DOWN_BEYOND_STANDING,
      changed: () => rulesCheck.request(),
    });
    const passedDown = createDomainBlocks({
      processes,
      log,
      source: PASSED_DOWN_INSTRUCTIONS,
      changed: () => {
        standingCheck.request();
        rulesCheck.request();
      },
    });
    const researchIndex = createDomainBlocks({
      processes,
      log,
      source: RESEARCH_INDEX,
    });
    const workerRulesBlocks = createDomainBlocks({
      processes,
      log,
      source: WORKER_RULES,
      changed: () => rulesCheck.request(),
    });
    const workerBriefs = createWorkerBriefs({
      files: services.files,
      paths: services.paths,
      folderOf: (node) =>
        Object.hasOwn(listedInitiatives.folders, node)
          ? listedInitiatives.folders[node]
          : null,
      log,
      changed: () => rulesCheck.request(),
    });
    // The watch's last snapshot, which the Initiatives view and each manager's base show as it is.
    let initiatives: InitiativesSnapshot = {
      ledgers: [],
      parents: {},
      managerSessions: {},
      folders: {},
      unreadable: {},
      aliases: {},
      listed: false,
      scanned: false,
    };
    // The last good list's snapshot, which domains and nodes read from, so a failed list never says they are gone.
    let listedInitiatives = initiatives;
    // Moves a renamed manager's domains to its new title; the row keeps them while they move.
    const domainRebind = createDomainRebind({
      processes,
      log,
      domainsNamedBy: (title) =>
        listedInitiatives.listed ? ledgersOf(listedInitiatives, title) : null,
      isShownByOther: (rowId, title) =>
        Object.keys(real.managers).some((managerId) => {
          const row = rows.get(managerId);
          return (
            managerId !== rowId && row !== undefined && rowTitle(row) === title
          );
        }),
      settled: () => {
        if (isStopped) {
          return;
        }
        publishInitiatives();
        setBases();
        readManagerNodes();
        followDomainStatus();
      },
    });
    const moving = (rowId: string): readonly string[] | null =>
      domainRebind.movingDomains(rowId);
    // Tells the domain rebind a real manager row's title. A row showing no title, only its folder label, tells nothing,
    // so a row that loses its titles for a moment moves no domain to its label.
    const seeTitle = (row: SessionRow): void => {
      const title = editableTitle(row.titles);
      if (title !== '') {
        domainRebind.titleSeen(row.sessionId, title);
      }
    };
    // Which real managers no domain charter names, (`followDomainStatus`).
    let domainStatus: DomainStatus = NO_DOMAIN_STATUS;

    const isDomainPending = (rowId: string): boolean =>
      domainStatus.pending.includes(rowId);

    // The blocks a node's standing instructions are read through.
    const blocksOf = (node: RowNode): DomainBlocks =>
      node.owned ? standing : passedDown;
    const beyondOf = (node: RowNode): DomainBlocks =>
      node.owned ? beyondStanding : passedDownBeyond;
    const ensureDecisions = (nodes: {
      owned: readonly string[];
      passedDown: readonly string[];
    }): void => {
      standing.ensure(nodes.owned);
      beyondStanding.ensure(nodes.owned);
      passedDown.ensure(nodes.passedDown);
      passedDownBeyond.ensure(nodes.passedDown);
    };
    const refreshDecisions = (nodes: {
      owned: readonly string[];
      passedDown: readonly string[];
    }): void => {
      standing.refresh(nodes.owned);
      beyondStanding.refresh(nodes.owned);
      passedDown.refresh(nodes.passedDown);
      passedDownBeyond.refresh(nodes.passedDown);
    };

    // A manager row's domains in `state`, root first; `[]` for a manager with no domain, or a row `state` does not
    // hold.
    const domainsOf = (
      state: ManagersState,
      rowId: string,
    ): readonly string[] =>
      ledgerByRow(listedInitiatives, state, [...rows.all().values()], moving)[
        rowId
      ] ?? [];

    const rowDomainsOf = (rowId: string): readonly string[] =>
      domainsOf(stateOf(rowId), rowId);

    // The manager's worker rules in `state`: the rules block, then the brief block, of each node on its domains' chains,
    // owned or not, root first, joined with a blank line, `''` when none holds either; `settled` once the first good
    // list landed and every node's rules and brief have been read, so a manager left with no node settles on no rules.
    const composedRulesOf = (
      state: ManagersState,
      managerId: string,
    ): { text: string; settled: boolean } => {
      const nodes = nodesOfDomains(
        listedInitiatives.parents,
        domainsOf(state, managerId),
      );
      const texts = nodes
        .flatMap(({ node }) => [
          workerRulesBlocks.textOf(node),
          workerBriefs.textOf(node),
        ])
        .filter((text) => text !== null);
      return {
        text: texts.join('\n\n'),
        settled:
          listedInitiatives.listed &&
          nodes.every(
            ({ node }) =>
              workerRulesBlocks.isRead(node) && workerBriefs.isRead(node),
          ),
      };
    };

    // Whether the ledgers are listed, or none can be, and every worker-rules node, worker brief and research index the
    // manager's domains pin has ended a read.
    const workerBlocksSettled = (managerId: string): boolean => {
      const domains = rowDomainsOf(managerId);
      return (
        (listedInitiatives.listed || initiatives.scanned) &&
        nodesOfDomains(listedInitiatives.parents, domains).every(
          ({ node }) =>
            workerRulesBlocks.isSettled(node) && workerBriefs.isSettled(node),
        ) &&
        domains.every((domain) => researchIndex.isSettled(domain))
      );
    };

    // The research index blocks of the manager's domains as last read, root first; null when none holds one.
    const researchIndexOf = (managerId: string): string | null => {
      const texts = rowDomainsOf(managerId)
        .map((domain) => researchIndex.textOf(domain))
        .filter((text) => text !== null);
      return texts.length === 0 ? null : texts.join('\n\n');
    };

    // Each card's domain is its ledger's folder, and the card itself comes from the last good list.
    const workerPackets = createWorkerPackets({
      nodesOf: (domains) => nodesOfDomains(listedInitiatives.parents, domains),
      standingOf: blocksOf,
      beyondOf,
      domainOf: (card) => {
        const ref = cardRefOf(card);
        return ref === null ? null : folderOfLedger(ref.ledger);
      },
      labelOf: (card) =>
        listedInitiatives.ledgers
          .flatMap((read) => read.initiatives)
          .find((each) => each.id === card) ?? null,
    });

    // Read from the state holding the row, else its starter's: a demo worker shows the note in a demo, a real one keeps
    // its own meanwhile, and the note grants nothing. A row that starts with the manager role is never a worker, so a
    // manager's launch of one carries no note. The note carries the worker's packet, the research index and the worker
    // rules as last read, and at a start `linkNotes` records the rules and packet a real manager's worker was given. A
    // launch's cards may link to its row only after its first start, so that start reads the cards the
    // launch named; a card node's decisions not read yet are read for the next start or link note. A changed-pins read
    // waits until every block is read.
    const rowInstructions = chat.addRowInstructions(
      ({ rowId, startedBy, cards, start }) => {
        const isInAState = isHeld(real, rowId) || stateOf(rowId) === demo;
        const state = stateOf(isInAState ? rowId : (startedBy ?? rowId));
        const managerId = managerAtStart(state, rowId, startedBy);
        if (managerId === null || isManagerRole(rowId)) {
          return null;
        }
        const composed = composedRulesOf(stateOf(managerId), managerId);
        const rules = composed.text;
        const linkedCards = cardsOfWorker(rowId);
        const workerCards = linkedCards.length > 0 ? linkedCards : cards;
        ensureDecisions(splitNodes(workerPackets.nodesOf(workerCards)));
        const packet = workerPackets.packetOf(workerCards);
        const isSettled = workerBlocksSettled(managerId) && packet.settled;
        if (!start && !isSettled) {
          return undefined;
        }
        if (start && isRealManager(managerId)) {
          linkNotes.pinned(rowId, managerId, rules, packet.packet);
        }
        return workerNote(
          {
            title: titleOf(managerId),
            rowId: managerId,
            rules,
          },
          pinned.workerOfManager,
          researchIndexOf(managerId),
          packet.packet,
        );
      },
    );

    // A manager row carries the app's manager rules at each process start, after its role's own rules, then the
    // standing instructions of each node on its domains' chains, root first, which at a start `standingNotes` records
    // as what the row was given, then the domain pending note while no domain charter names it, each its own block; a
    // row its state does not hold yet has no domain. A changed-pins read waits until every node is read.
    const managerRulesInstructions = chat.addRowInstructions(
      ({ rowId, start }) => {
        if (!isManagerRole(rowId)) {
          return null;
        }
        const rowNodes = nodesOfDomains(
          listedInitiatives.parents,
          rowDomainsOf(rowId),
        );
        if (
          !start &&
          !rowNodes.every((node) => blocksOf(node).isSettled(node.node))
        ) {
          return undefined;
        }
        const nodes = rowNodes.map((node) => ({
          node: node.node,
          text: blocksOf(node).textOf(node.node),
        }));
        if (start) {
          standingNotes.pinned(rowId, nodes);
        }
        const texts = [
          pinned.manager,
          ...nodes.map(({ text }) => text),
          isDomainPending(rowId) ? domainPendingNote(titleOf(rowId)) : null,
        ].filter((text) => text !== null);
        return texts.length === 0 ? null : texts;
      },
    );

    // Every real manager's row is chat-only; `publish` re-asks each row.
    const chatOnlyRows = chat.addChatOnly(({ rowId }) => isRealManager(rowId));

    // A held real manager's next turn opens on the stop hold and how many messages wait.
    const heldPrefix = chat.addSendPrefix(
      createHeldPrefix({
        isManager: isRealManager,
        heldCount: (rowId) => mailbox.heldCount(rowId),
      }),
    );

    // A manager with no domain starts no worker with `start_session`, and a manager's worker start names its cards; a
    // session with the managers role, such as a hand-over's successor, is never its worker, so it still starts, and one
    // in a role of the `cardFreeRoles` setting needs no cards though it is still linked as the manager's worker. A
    // launch that goes ahead starts the decisions reads of each card node not
    // read yet, so its first start rarely meets that read in flight.
    const launchCheck = chat.addLaunchCheck(({ callerRowId, role, cards }) => {
      const launchedRole = role ?? chat.defaultRole();
      const isManagerLaunch = launchedRole === api.settings().role;
      if (isManagerLaunch) {
        return null;
      }
      if (isDomainPending(callerRowId)) {
        log(`start_session refused: ${titleOf(callerRowId)} has no domain`);
        return LAUNCH_REFUSAL;
      }
      const needsCards = !api.settings().cardFreeRoles.includes(launchedRole);
      if (isRealManager(callerRowId) && needsCards && cards.length === 0) {
        log(`start_session refused: ${titleOf(callerRowId)} named no cards`);
        return CARDS_REFUSAL;
      }
      ensureDecisions(splitNodes(workerPackets.nodesOf(cards)));
      return null;
    });

    const processRuns = (rowId: string): boolean =>
      chatSessions.get(rowId)?.running === true;

    // Rows whose running process this app run started, heard from `chat.processStarted`, which an attach to a process
    // already running, one that outlived an app restart, never fires; a row leaves at its process end.
    const startedProcesses = new Set<string>();
    api.events.on('chat.processStarted', ({ sessionId }) => {
      startedProcesses.add(sessionId);
    });
    const attached = (rowId: string): boolean => !startedProcesses.has(rowId);

    // A real manager row's domains, root first; `[]` for one with no domain.
    const realDomainsOf = (rowId: string): readonly string[] =>
      domainsOf(real, rowId);

    const standingNotes = createStandingNotes({
      mailbox,
      managers: () => Object.keys(real.managers),
      nodesOf: (rowId) =>
        nodesOfDomains(listedInitiatives.parents, realDomainsOf(rowId)),
      isRead: (node) => blocksOf(node).isRead(node.node),
      blockOf: (node) => blocksOf(node).textOf(node.node),
      processRuns,
      attached,
      title: titleOf,
      log,
    });

    const decisionPins = createDecisionPins({
      mailbox,
      isManager: isRealManager,
      nodesOf: (rowId) =>
        nodesOfDomains(listedInitiatives.parents, realDomainsOf(rowId)),
      blockOf: (node) => beyondOf(node).textOf(node.node),
      isEmpty: (node) => beyondOf(node).isEmpty(node.node),
      processRuns,
      title: titleOf,
      log,
    });

    const agentGuard = createAgentGuard({
      isManager: isRealManager,
      domainFoldersOf: (rowId) =>
        listedInitiatives.listed
          ? realDomainsOf(rowId).flatMap((domain) =>
              Object.hasOwn(listedInitiatives.folders, domain)
                ? [listedInitiatives.folders[domain]]
                : [],
            )
          : initiatives.scanned
            ? []
            : null,
      files: services.files,
      paths: services.paths,
      homeDir: services.homeDir,
      lookupNudgeAfter: () => api.settings().lookupNudgeAfter,
    });

    const linkNotes = createLinkNotes({
      mailbox,
      state: () => real,
      processRuns,
      attached,
      title: titleOf,
      pinnedRules: () => pinned.workerOfManager,
      rulesOf: composedRulesOf,
      researchIndex: researchIndexOf,
      packetOf: (workerId) => workerPackets.packetOf(cardsOfWorker(workerId)),
      log,
    });

    const roleNotes = createRoleNotes({
      mailbox,
      chat,
      managerRole: () => api.settings().role,
      managerRules: () => pinnedRead,
      processRuns,
      title: titleOf,
      log,
    });

    const agentCommands = api.dependency(agentCommandsMainKey);
    agentCommands.addRiskyExemption(
      managerExemption({ state: () => real, title: titleOf }),
    );

    const managerControls = createManagerControls({
      settings: () => api.settings(),
      isManager: isRealManager,
      chat,
      chatSessions,
      controls: chatControls,
      title: titleOf,
      log,
    });

    // Reads the title of every row the real or demo state holds and the host of every real manager, and forgets the rest.
    const rememberTitles = (): void => {
      const everyRow = everyRowState(real, demo);
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
      for (const rowId of [...titles.keys()]) {
        if (!isHeld(everyRow, rowId)) {
          titles.delete(rowId);
        }
      }
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
      for (const rowId of [...hosts.keys()]) {
        if (!isRealManager(rowId)) {
          hosts.delete(rowId);
        }
      }
      const heldIds = [
        ...Object.keys(everyRow.managers),
        ...Object.keys(everyRow.workers),
      ];
      for (const rowId of heldIds) {
        titleOf(rowId);
      }
      for (const rowId of Object.keys(real.managers)) {
        hostOf(rowId);
      }
    };

    const initiativesSlot = api.state.publish(managersInitiativesSlot);
    const domainsSlot = api.state.publish(managersDomainsSlot);
    // Writes each published manager row's initiatives, and its domains from the last good list.
    const publishInitiatives = (): void => {
      const rowList = [...rows.all().values()];
      writeByRow(
        initiativesSlot,
        initiativesByRow(initiatives, published, rowList, moving),
      );
      writeByRow(
        domainsSlot,
        ledgerByRow(listedInitiatives, published, rowList, moving),
      );
    };

    // The demo step's domain pending rows, published in place of the real ones while not null, and never told.
    let demoPending: readonly string[] | null = null;
    const domainPendingSlot = api.state.publish(managersDomainPendingSlot);
    domainPendingSlot.set([]);

    // Steps the real managers' domain status (`nextDomainStatus`) over the last good list: sends each manager whose
    // pending spell starts the domain note, whether its process runs or rests, logs each whose spell ended, and
    // publishes the pending rows, the demo's in their place while it runs.
    const followDomainStatus = (): void => {
      if (isStopped) {
        return;
      }
      const step = nextDomainStatus(
        domainStatus,
        ledgerByRow(listedInitiatives, real, [...rows.all().values()], moving),
        listedInitiatives.listed,
      );
      domainStatus = step.status;
      for (const rowId of step.tell) {
        const title = titleOf(rowId);
        log(`domain pending: ${title}`);
        sendEvent(
          mailbox,
          rowId,
          domainPendingNote(title),
          { kind: 'domain-pending', title },
          (reason) => log(`domain note not sent to ${title}: ${reason}`),
        );
      }
      for (const rowId of step.ended) {
        log(`domain set: ${titleOf(rowId)}`);
      }
      const pending = demoPending ?? domainStatus.pending;
      if (!isSameJson(domainPendingSlot.get(), pending)) {
        domainPendingSlot.set(pending);
      }
    };

    // Whether the row reviews a held worker form or a worker's stage held for its review.
    const reviews = (rowId: string): boolean =>
      reviewsHeldRound(held.all().values(), rowId) ||
      [...flows.all().values()].some(
        (flow) => isHeldForReview(flow) && flow.review?.reviewer === rowId,
      );

    // Whether the row's top activity in `sessions.activity` is Needs you.
    const needsYou = (rowId: string): boolean =>
      topActivity(activities.get(rowId) ?? [])?.word ===
      NEEDS_YOU_ACTIVITY.word;

    // Each real manager's base, its initiatives read over the real state so a demo leaves them be, then each demo
    // manager's, which has no ledger.
    const wantedBases = (): Map<string, FlowBase> => {
      const realInitiatives = initiativesByRow(
        initiatives,
        real,
        [...rows.all().values()],
        moving,
      );
      const wanted = new Map<string, FlowBase>();
      const add = (
        rowId: string,
        managerInitiatives: readonly Initiative[],
      ): void => {
        wanted.set(
          rowId,
          managerBase({
            initiatives: managerInitiatives,
            reviewing: reviews(rowId),
            waiting: needsYou(rowId),
          }),
        );
      };
      for (const rowId of Object.keys(real.managers)) {
        add(rowId, realInitiatives[rowId] ?? []);
      }
      for (const rowId of Object.keys(demo?.managers ?? {})) {
        add(rowId, []);
      }
      return wanted;
    };

    // Sets each manager row's base that changed, and takes it off each row that is no manager now.
    const setBases = (): void => {
      if (isStopped) {
        return;
      }
      const wanted = wantedBases();
      // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
      for (const rowId of [...bases.keys()]) {
        if (!wanted.has(rowId)) {
          bases.delete(rowId);
          workflow.setBase(rowId, null);
        }
      }
      for (const [rowId, base] of wanted) {
        const last = bases.get(rowId);
        if (last === undefined || !isSameJson(last, base)) {
          bases.set(rowId, base);
          workflow.setBase(rowId, base);
        }
      }
    };

    // Over every real manager: `owned`, each domain one owns; `passedDown`, each node on a manager's chains that it
    // does not own. A node owned by one manager and an ancestor of another's domain is in both.
    const realManagerNodes = (): { owned: string[]; passedDown: string[] } =>
      splitNodes(realManagerRowNodes());

    const realManagerRowNodes = (): RowNode[] =>
      Object.values(
        ledgerByRow(listedInitiatives, real, [...rows.all().values()], moving),
      ).flatMap((domains) =>
        nodesOfDomains(listedInitiatives.parents, domains),
      );

    // Every node on a real manager's chains, owned or not, each once.
    const allNodesOf = (nodes: {
      owned: readonly string[];
      passedDown: readonly string[];
    }): string[] => [...new Set([...nodes.owned, ...nodes.passedDown])];

    // The nodes whose decisions in force are read ahead: each real manager's, then each real worker's card nodes, split
    // by `splitNodes`.
    const decisionNodes = (): { owned: string[]; passedDown: string[] } =>
      splitNodes([
        ...realManagerRowNodes(),
        ...Object.keys(real.workers).flatMap((rowId) =>
          workerPackets.nodesOf(cardSync.cardsOf(rowId)),
        ),
      ]);

    // Reads each real manager's nodes, and each real worker's card nodes' decisions, whose blocks have not been read.
    const ensureManagerNodes = (): void => {
      const nodes = realManagerNodes();
      ensureDecisions(decisionNodes());
      researchIndex.ensure(nodes.owned);
      workerRulesBlocks.ensure(allNodesOf(nodes));
      workerBriefs.ensure(allNodesOf(nodes));
    };

    // A session's cards changed: reads the decisions of each card node not read yet, and checks each running worker's
    // note against its cards now.
    const followWorkerCards = (): void => {
      ensureDecisions(decisionNodes());
      rulesCheck.request();
    };

    const folderOfLedger = (ledger: string): string =>
      Object.hasOwn(listedInitiatives.aliases, ledger)
        ? listedInitiatives.aliases[ledger]
        : ledger;

    // When no domain holds the card's ledger, a linked row that is no real worker leaves it without a manager.
    const managerOfCard = (card: CardId): string | null => {
      const ref = cardRefOf(card);
      if (ref === null) {
        return null;
      }
      const ledger = folderOfLedger(ref.ledger);
      const owners = Object.entries(
        ledgerByRow(listedInitiatives, real, [...rows.all().values()], moving),
      ).filter(([, ledgers]) => ledgers.includes(ledger));
      if (owners.length > 0) {
        return owners.length === 1 ? owners[0][0] : null;
      }
      const workersManagers = new Set(
        cardSync
          .rowsOf(card)
          .map((rowId) =>
            Object.hasOwn(real.workers, rowId) ? real.workers[rowId] : null,
          ),
      );
      const [manager] = workersManagers;
      return workersManagers.size === 1 ? manager : null;
    };

    // The snapshot as the card sync reads it, owned ledgers being those a real manager row of this app owns.
    const boardReadOf = (snapshot: InitiativesSnapshot): BoardRead => ({
      ledgers: ledgerStatesOf(snapshot),
      aliases: new Map(Object.entries(snapshot.aliases)),
      owned: new Set(
        Object.values(
          ledgerByRow(snapshot, real, [...rows.all().values()], moving),
        ).flat(),
      ),
    });

    // The one board writer and the one card sync; every board write of the part goes through them.
    const writer = createBoardWriter({
      processes,
      renumberSeqOf: (ledger) =>
        store.loadedRenamedSeq()[folderOfLedger(ledger)] ?? null,
      log,
    });
    const cardSync = createCardSync({
      writer,
      store,
      managerOf: managerOfCard,
      isWorkerOf,
      mailbox,
      log,
    });
    const closesInstallAsks =
      services.appBuild !== null &&
      api.drive === null &&
      services.selfTest === null;
    const installsClosed = new Set<CardId>();
    const closeDoneInstalls = (snapshot: InitiativesSnapshot): void => {
      if (!closesInstallAsks) {
        return;
      }
      const cards = snapshot.ledgers.flatMap((ledger) => ledger.initiatives);
      for (const card of installsDone(cards, services.appVersion)) {
        if (installsClosed.has(card)) {
          continue;
        }
        installsClosed.add(card);
        void cardSync.event({
          card,
          kind: 'close',
          evidence: `Auri ${services.appVersion} is running`,
          cause: 'installed',
        });
      }
    };

    // Settles once the `firstBasesSet` step ran, so the watch's first renumbers find the restored card wants.
    let settleWantsRestored: () => void = () => undefined;
    const wantsRestored = new Promise<void>((resolve) => {
      settleWantsRestored = resolve;
    });

    const initiativesWatch = createInitiativesWatch({
      processes,
      files: services.files,
      paths: services.paths,
      timers: services.timers,
      log,
      renamed: (renamed) => {
        cardSync.rename(renamed);
        planLinks.rename(renamed);
      },
      renamedSeq: {
        of: (ledger) => store.loadedRenamedSeq()[ledger] ?? null,
        set: (ledger, seq) => {
          store
            .saveRenamedSeq({ ...store.loadedRenamedSeq(), [ledger]: seq })
            .catch((error: unknown) => {
              log(`renumber seq not saved: ${errorText(error)}`);
            });
        },
      },
      ready: wantsRestored,
      changed: (snapshot) => {
        initiatives = snapshot;
        // A good list becomes the listed one before anything is published, so the domains slot and the bases follow
        // it; a failed list, or one naming no domain ledger, leaves every manager's domains, blocks, notes and domain
        // status as the last good list left them.
        if (snapshot.listed) {
          listedInitiatives = snapshot;
          domainRebind.listed();
          cardSync.read(boardReadOf(snapshot));
          closeDoneInstalls(snapshot);
        }
        publishInitiatives();
        setBases();
        if (!snapshot.listed) {
          return;
        }
        // Any change under a domain folder, its `decisions.jsonl`, `worker-rules.md` and `worker-brief.md` included,
        // reads every node's again; a manager's chain or a card's title may change with no block changing, so its
        // workers' notes are checked here too.
        const nodes = realManagerNodes();
        refreshDecisions(decisionNodes());
        researchIndex.refresh(nodes.owned);
        workerRulesBlocks.refresh(allNodesOf(nodes));
        workerBriefs.refresh(allNodesOf(nodes));
        standingCheck.request();
        rulesCheck.request();
        followDomainStatus();
        settleFirstShows();
      },
    });
    // A report filed in the research store reads every domain's research index again.
    const researchWatch = createResearchLedgerWatch({
      processes,
      files: services.files,
      timers: services.timers,
      log,
      changed: () => researchIndex.refresh(realManagerNodes().owned),
    });
    // Reads each real manager's unread nodes, then tells each running manager and worker what its nodes now hold: a
    // change of the nodes a manager holds may add no read, so no `changed` callback would run.
    const readManagerNodes = (): void => {
      ensureManagerNodes();
      standingCheck.request();
      rulesCheck.request();
    };

    // A renamed manager's domains move to its new title (`domain-rebind.ts`); one with no move may have a domain now,
    // or have lost it: it is read without waiting for a file change.
    const renamesHeard = rows.on((rowId, row) => {
      if (isStopped) {
        return;
      }
      if (row === undefined) {
        domainRebind.forget(rowId);
      } else if (isRealManager(rowId)) {
        seeTitle(row);
      }
      publishInitiatives();
      setBases();
      readManagerNodes();
      followDomainStatus();
    });
    // The cards the row works on, when it is a real worker holding any; demo workers hold none.
    const cardsOfWorker = (rowId: string): readonly CardId[] =>
      Object.hasOwn(real.workers, rowId) ? cardSync.cardsOf(rowId) : [];

    const closedRows = new Set<string>();
    const movesItsCards = (rowId: string): boolean =>
      Object.hasOwn(real.workers, rowId) ||
      (!isRealManager(rowId) && !closedRows.has(rowId));

    const cardsOfSession = (rowId: string): readonly CardId[] =>
      movesItsCards(rowId) ? cardSync.cardsOf(rowId) : [];

    const isFormOpenWithUser = (rowId: string): boolean =>
      isFormWithUser(held.get(rowId), forms.hasOpenForm(rowId));

    const isWaitingAs = (source: WorkerWaitsSource, rowId: string): boolean => {
      if (source === 'workerForm') {
        return isFormOpenWithUser(rowId);
      }
      const flow = flows.get(rowId);
      return flow !== undefined && isHeldForReview(flow);
    };

    // The want `source` holds on `card` from every session linked to it but `exceptRow`, a manager and a closed row, as
    // each stands now.
    const workerWaitsOn = (
      source: WorkerWaitsSource,
      card: CardId,
      exceptRow: string | null,
    ): HeldWaits | null => {
      const isWaited = cardSync
        .rowsOf(card)
        .some(
          (rowId) =>
            rowId !== exceptRow &&
            movesItsCards(rowId) &&
            isWaitingAs(source, rowId),
        );
      return isWaited ? WORKER_WAITS[source] : null;
    };

    const setWorkerWaits = (cards: readonly CardId[]): void => {
      for (const source of WORKER_WAITS_SOURCES) {
        for (const card of cards) {
          cardSync.setWaits(source, card, workerWaitsOn(source, card, null));
        }
      }
    };

    // Hands the card sync each change `event` makes on a linked session's cards: a want to set or end, or an event.
    const changeCards = (rowId: string, event: BoardEvent): void => {
      for (const change of cardChangesOf(event, cardsOfSession(rowId))) {
        if (change.kind === 'wants') {
          cardSync.setWaits(
            change.source,
            change.card,
            change.waits ?? workerWaitsOn(change.source, change.card, rowId),
          );
        } else {
          void cardSync.event(change.move);
        }
      }
    };

    const followFormWithUser = (rowId: string): void => {
      changeCards(rowId, {
        kind: 'formWithUser',
        open: isFormOpenWithUser(rowId),
      });
    };

    const heldHeard = held.on((rowId) => {
      setBases();
      followFormWithUser(rowId);
    });
    const activitiesHeard = activities.on(setBases);
    // Each flow's last review record, by session id, so only a review's change sets the bases and moves the cards.
    const flowReviews = new Map<string, StageReview | null>();
    for (const [sessionId, flow] of flows.all()) {
      flowReviews.set(sessionId, flow.review);
    }
    const flowReviewsHeard = flows.on((sessionId, flow) => {
      const last = flowReviews.get(sessionId) ?? null;
      const review = flow?.review ?? null;
      if (flow === undefined) {
        flowReviews.delete(sessionId);
      } else {
        flowReviews.set(sessionId, review);
      }
      if (!isSameJson(last, review)) {
        setBases();
      }
      const reviewEvent = reviewEventOf(last, review);
      if (reviewEvent !== null) {
        changeCards(sessionId, reviewEvent);
      }
    });

    // Tells the domain rebind each real manager's shown title, its first for a newly tagged one, and forgets each row
    // no longer a real manager.
    const followManagerTitles = (): void => {
      for (const row of rows.all().values()) {
        if (isRealManager(row.sessionId)) {
          seeTitle(row);
        } else {
          domainRebind.forget(row.sessionId);
        }
      }
    };

    const publish = (): void => {
      published = publishedState(real, demo);
      everyRowSlot.set(everyRowState(real, demo));
      stateSlot.set(published);
      rememberTitles();
      followManagerTitles();
      publishInitiatives();
      setBases();
      chatOnlyRows.changed();
    };

    const saveFile = (): void => {
      if (savesNothing) {
        return;
      }
      store.save(real).catch((error: unknown) => {
        log(`managers.json not written: ${errorText(error)}`);
      });
    };

    // A linked worker's result reaches its manager once the stop of its turn has landed, that stop under it.
    const resultHold = createResultHold({
      state: () => real,
      mailbox,
      cards: (managerRow) => heldResultCardsOf(managerRow),
      timers: services.timers,
      now: () => services.clock.now(),
      staleCardHours: () => api.settings().staleCardHours,
      log,
    });

    // Sets the real state, its stale ended managers pruned, and brings every reader in line; a row tagged a manager
    // mid-run, a takeover's successor included, has every node on its domains' chains read before its next start.
    const setReal = (state: ManagersState): void => {
      real = withoutStaleEnded(state, services.clock.now());
      managerRows.write(Object.keys(real.managers));
      publish();
      route.changed();
      readManagerNodes();
      followDomainStatus();
      resultHold.linksChanged();
    };

    const commit = (state: ManagersState): void => {
      setReal(state);
      saveFile();
    };

    // Commits a changed outcome and writes its lines; tells every reader of a manager that ended, by the title its
    // row had before the change, and each worker whose link changed, but the row `quietRowId`: a
    // launch's row, whose start carried its note, or a closed row.
    const applied = (
      outcome: ChangedOutcome,
      lines: readonly string[],
      quietRowId: string | null = null,
    ): void => {
      const managerTitle =
        outcome.released === null ? '' : titleOf(outcome.released.managerId);
      linkNotes.changed(real, outcome.state, quietRowId);
      commit(outcome.state);
      for (const line of lines) {
        log(line);
      }
      if (outcome.released === null) {
        return;
      }
      const released: ManagersReleased = {
        managerId: outcome.released.managerId,
        managerTitle,
        workers: outcome.released.workers,
      };
      api.events.emit('released', released);
      api.channel.send('released', released);
    };

    // Runs `change` on the chain once every earlier change settled; a change reaching it after the stop does nothing.
    const queued = (change: () => void): Promise<void> =>
      changes.run(async () => {
        if (!isStopped) {
          change();
        }
      });

    const refuse = (method: ManagersMethod, text: string): never => {
      log(`${method} refused: ${text}`);
      throw new Error(text);
    };

    const refusalText = (
      refusal: ManagersRefusal,
      rowId: string,
      managerId: string,
    ): string => {
      switch (refusal) {
        case 'self':
          return `${titleOf(rowId)} cannot be its own manager`;
        case 'is-a-manager':
          return `${titleOf(rowId)} is a manager, and a manager cannot be a worker`;
        case 'not-a-manager':
          return `${titleOf(managerId)} is not a manager`;
        case 'domain-pending':
          return attachRefusal(titleOf(managerId));
      }
    };

    // A row of the demo step's managers and links: the page's calls leave it alone.
    const isDemoRow = (rowId: string): boolean => stateOf(rowId) === demo;

    // Refuses a page call naming a demo row, then one whose row `sessions.rows` does not hold.
    const refuseDemoOrUnknownRow = (
      method: ManagersMethod,
      rowId: string,
      managerId: string,
    ): void => {
      const demoRowId = [rowId, managerId].find(isDemoRow);
      if (demoRowId !== undefined) {
        refuse(method, `${titleOf(demoRowId)} is a demo session`);
      }
      if (rows.get(rowId) === undefined) {
        refuse(method, `no session row ${rowId}`);
      }
    };

    // Runs the page's call on the chain: refuses a demo or unknown row, then the reducer's refusal, and applies a
    // change with the lines `linesOf` gives for it. `managerId` is the row a `not-a-manager` refusal names.
    const invoked = (
      method: ManagersMethod,
      rowId: string,
      managerId: string,
      reduce: (state: ManagersState) => ManagersOutcome,
      linesOf: (outcome: ChangedOutcome) => string[],
    ): Promise<void> =>
      queued(() => {
        refuseDemoOrUnknownRow(method, rowId, managerId);
        const outcome = reduce(real);
        if (outcome.kind === 'refused') {
          refuse(method, refusalText(outcome.refusal, rowId, managerId));
        }
        if (outcome.kind === 'changed') {
          applied(outcome, linesOf(outcome));
        }
      });

    // Brings the row's entry in line with its role: the tag or untag with its lines, a tagged row's model and effort, a
    // fresh read of the pinned rules at a tag, an untagged manager's stop hold released in the mailbox, and the role
    // note, which `quiet` leaves out: a launch's first start, which carried the role, and the restore's reconcile.
    const applyRole = (
      rowId: string,
      role: string | null,
      quiet: boolean,
    ): void => {
      const outcome = roleApplied(real, rowId, role, api.settings().role);
      if (outcome.kind !== 'changed') {
        return;
      }
      const title = titleOf(rowId);
      const wasWorker = Object.hasOwn(real.workers, rowId);
      if (outcome.released !== null) {
        applied(outcome, [
          `manager untagged: ${title}, released ${outcome.released.workers}`,
        ]);
        // An untagged manager's hold has no Move on left: what waits is delivered.
        void mailbox.release(rowId);
      } else {
        const detachedLines = wasWorker ? [`worker detached: ${title}`] : [];
        applied(outcome, [...detachedLines, `manager tagged: ${title}`]);
        managerControls.tagged(rowId);
        pinnedRead = readPinnedRules();
      }
      roleNotes.changed(rowId, role, quiet);
    };

    // One row of the reconcile: a manager saved with no role takes the `role` setting, which the role listener then
    // finds applied already; every other real row's entry follows its role, with its role note unless `quiet`.
    const reconcileRow = (rowId: string, quiet: boolean): void => {
      if (isDemoRow(rowId)) {
        return;
      }
      const role = chat.roleOf(rowId);
      const managerRole = api.settings().role;
      if (reconciled(real, rowId, role, managerRole).kind === 'takes-role') {
        chat.setRole(rowId, managerRole);
        return;
      }
      applyRole(rowId, role, quiet);
    };

    const reconcile = (quiet: boolean): void => {
      for (const rowId of chatSessions.all().keys()) {
        reconcileRow(rowId, quiet);
      }
    };

    // Each role change, the toggle's, the start prompt's or `start_session`'s, applied on the chain with the row's role
    // as it is when the step runs, so a later change already applied is not undone.
    const roleChanges = chat.onRoleChanged((rowId) => {
      void queued(() => {
        if (!isDemoRow(rowId)) {
          applyRole(rowId, chat.roleOf(rowId), false);
        }
      });
    });

    // A change of the `role` setting reconciles every row against the new one, each changed row sent its role note.
    let managerRoleSetting = api.settings().role;
    api.onSettingsChanged((settings) => {
      if (settings.role === managerRoleSetting) {
        return;
      }
      managerRoleSetting = settings.role;
      void queued(() => reconcile(false));
    });

    // The page's tag, which the drive's `managers.seed` runs too: sets the row's role to the `role` setting, or to
    // chat's default role on a manager, and applies it in the same step; the role listener's later run then finds it
    // applied. It refuses a connected row, which has no chat role, and an untag whose default role is the `role`
    // setting's. A row chat has not written yet may be one its restore brings back, so that row's toggle waits for the
    // restore before the connected check.
    const pageToggleManager = async (rowId: string): Promise<void> => {
      if (
        rows.get(rowId) !== undefined &&
        chatSessions.get(rowId) === undefined
      ) {
        await chat.restored();
      }
      return queued(() => {
        refuseDemoOrUnknownRow('toggleManager', rowId, rowId);
        if (chatSessions.get(rowId) === undefined) {
          refuse(
            'toggleManager',
            `${titleOf(rowId)} is a connected session and has no role`,
          );
        }
        const managerRole = api.settings().role;
        const isUntag = isRealManager(rowId);
        const role = isUntag ? chat.defaultRole() : managerRole;
        if (isUntag && role === managerRole) {
          refuse(
            'toggleManager',
            `${titleOf(rowId)} cannot be untagged: chat's default role ${role} is the managers role`,
          );
        }
        chat.setRole(rowId, role);
        applyRole(rowId, chat.roleOf(rowId), false);
      });
    };

    const pageAttach = (
      rowId: string,
      managerId: string | null,
    ): Promise<void> =>
      invoked(
        'attach',
        rowId,
        managerId ?? rowId,
        (state) => attach(state, rowId, managerId, isDomainPending),
        () => [
          managerId === null
            ? `worker detached: ${titleOf(rowId)}`
            : `worker attached: ${titleOf(rowId)} → ${titleOf(managerId)}`,
        ],
      );

    api.channel.handle('toggleManager', pageToggleManager);
    api.channel.handle('attach', pageAttach);

    api.channel.handle('toggleAnswers', (rowId) =>
      invoked(
        'toggleAnswers',
        rowId,
        rowId,
        (state) => toggleAnswers(state, rowId),
        (outcome) => {
          const isOn = outcome.state.managers[rowId].answersForms;
          return [`answers forms ${isOn ? 'on' : 'off'}: ${titleOf(rowId)}`];
        },
      ),
    );

    // Ends the hold a user's stop put on a real manager in the mailbox, resolving with how many messages wait to be
    // delivered oldest first from its turn's end; null when no hold was up.
    const moveOn = async (managerId: string): Promise<number | null> => {
      const waiting = await mailbox.release(managerId);
      log(
        waiting === null
          ? `move on: ${titleOf(managerId)} not held`
          : `moved on: ${titleOf(managerId)}, ${waiting} waiting`,
      );
      return waiting;
    };

    sessions.contributeTools(
      MOVE_ON_TOOLS,
      createMoveOnTool({ isManager: isRealManager, release: moveOn }),
      { mainAgentOnly: true, turnRoles: { [MOVE_ON]: 'reports' } },
    );

    // Marks a manager's row as holding a message for the user: its `tell_user` call.
    const markManager = (rowId: string): void =>
      sessions.mark(rowId, {
        text: `Message from ${sessions.label(rowId) ?? 'a manager'}`,
        action: 'read it',
      });

    sessions.contributeTools(
      TELL_USER_TOOLS,
      createTellUserTool({
        isManager: isRealManager,
        mark: markManager,
      }),
      {
        mainAgentOnly: true,
        turnRoles: { [TELL_USER]: 'reports' },
        reachesUser: [TELL_USER],
      },
    );

    api.channel.handle('restartAll', async (callerRowId) => {
      const managerIds = Object.keys(real.managers).filter(
        (rowId) => rows.get(rowId) !== undefined && !isDemoRow(rowId),
      );
      const names = managerIds.map(titleOf);
      const text =
        managerIds.length === 0
          ? 'No manager sessions to restart'
          : `Restarting ${managerIds.length} manager${managerIds.length === 1 ? '' : 's'}: ${names.join(', ')}`;
      log(`restart all: ${names.join(', ') || 'none'}`);
      chat.notice(callerRowId, text, 'info');
      const results = await Promise.allSettled(
        managerIds.map((rowId) => chat.restart(rowId)),
      );
      results.forEach((result, index) => {
        if (result.status === 'rejected') {
          chat.notice(
            callerRowId,
            `Restart failed for ${names[index]}: ${errorText(result.reason)}`,
            'error',
          );
        }
      });
    });

    api.channel.handle('moveOn', async (rowId) => {
      if (!isRealManager(rowId)) {
        refuse('moveOn', `${titleOf(rowId)} is not a manager`);
      }
      await moveOn(rowId);
    });

    const takeOver = createTakeOver({
      state: () => real,
      isDemoRow,
      isOpenRow: (rowId) => rows.get(rowId) !== undefined,
      titleOf,
      commit,
      markTakenOver: (rowId) => {
        takenOver.add(rowId);
        return () => {
          takenOver.delete(rowId);
        };
      },
      runStep: (step) =>
        changes.run(async () => {
          if (!isStopped) {
            await step();
          }
        }),
      chat,
      sessions,
      linkNotes,
      log,
    });

    const linkCards = (rowId: string, cards: readonly CardId[]): void => {
      cardSync.link(rowId, cards);
      followWorkerCards();
      changeCards(rowId, { kind: 'turnStarted' });
    };

    const planLinks = createPlanLinks({
      folders: createPlanFolders({
        git: services.git,
        files: services.files,
        paths: services.paths,
        log,
      }),
      wants: cardSync,
      cards: () =>
        listedInitiatives.ledgers.flatMap((ledger) => ledger.initiatives),
      takesCards: (rowId) =>
        !isRealManager(rowId) && !isDemoRow(rowId) && !closingRows.has(rowId),
      link: linkCards,
    });
    const planSignalsHeard = workflow.observe({
      folded({ sessionId, after, signal, origin }) {
        const folder = after.plan?.reported === true ? after.plan.dir : null;
        if (folder === null || origin === 'replay') {
          return;
        }
        if (signal.type === 'planReported' && origin === 'live') {
          planLinks.reported(sessionId, folder);
        } else if (signal.type === 'planGone') {
          planLinks.gone(sessionId);
        } else if (signal.type === 'planChanged') {
          planLinks.back(sessionId, folder);
        }
      },
      opened: () => undefined,
      closed: () => undefined,
      replaying: () => undefined,
    });

    // Links the cards a launch named to the launched row and starts them: the launch's first message starts its first
    // turn, which may begin before the row opens. A launch by a manager links them only once the row is its real worker.
    // Returns whether they were linked.
    const linkLaunchCards = (
      rowId: string,
      startedBy: string | null,
      cards: readonly CardId[],
    ): boolean => {
      const lacksManager = startedBy !== null && !isWorkerOf(rowId, startedBy);
      if (lacksManager) {
        log(`cards not linked: ${titleOf(rowId)} has no manager`);
        return false;
      }
      linkCards(rowId, cards);
      planLinks.linked(rowId, cards);
      return true;
    };

    const linkLaunchedRow = (
      rowId: string,
      startedBy: string | null,
      cards: readonly CardId[],
    ): boolean => {
      if (startedBy !== null) {
        const outcome = launched(real, rowId, startedBy);
        if (outcome.kind === 'changed') {
          applied(
            outcome,
            [
              `worker linked at launch: ${titleOf(rowId)} → ${titleOf(startedBy)}`,
            ],
            rowId,
          );
        }
      }
      return cards.length > 0 && linkLaunchCards(rowId, startedBy, cards);
    };

    // The finished plan's button: the plan row leaves the cards it held at the press only once the build row has them.
    const handOverCards = (
      planRow: string,
      rowId: string,
      startedBy: string | null,
      cards: readonly CardId[],
    ): void => {
      const isRowGone = rows.get(rowId) === undefined || closingRows.has(rowId);
      if (isRowGone) {
        log(`cards not handed over: ${titleOf(rowId)} has closed`);
        return;
      }
      if (linkLaunchedRow(rowId, startedBy, cards)) {
        cardSync.unlink(planRow, cards);
        setWorkerWaits(cards);
      }
    };

    workflow.addLaunchLink((planRow) => {
      const isRealWorker = Object.hasOwn(real.workers, planRow);
      const cards = cardsOfSession(planRow);
      if (!isRealWorker && cards.length === 0) {
        return null;
      }
      const startedBy = isRealWorker ? real.workers[planRow] : null;
      return {
        startedBy,
        cards,
        launched(rowId) {
          void queued(() => handOverCards(planRow, rowId, startedBy, cards));
        },
      };
    });

    // The resumed rows waiting for their kept cards, by row, each with its harness session id; a close drops its row.
    const resumingRows = new Map<string, string>();
    let showFirstList: () => void = () => undefined;
    const firstListShown = new Promise<void>((resolve) => {
      showFirstList = resolve;
    });
    // A resumed row has not worked yet, so its cards are linked and not started.
    const linkResumedRow = (rowId: string): void => {
      const session = resumingRows.get(rowId);
      resumingRows.delete(rowId);
      if (session === undefined || isRealManager(rowId)) {
        return;
      }
      const cards = cardSync
        .takeKept(session)
        .filter((card) => initiativeOf(listedInitiatives, card)?.open === true);
      if (cards.length === 0) {
        return;
      }
      cardSync.link(rowId, cards);
      followWorkerCards();
      setWorkerWaits(cards);
      planLinks.linked(rowId, cards);
    };

    // An opened row's role is reconciled quietly, since its start carried it; a launch by a manager then links the row
    // and the cards it names, and a resumed row takes back the cards kept for its session once a list is shown.
    api.events.on('chat.sessionOpened', (opened) => {
      const { sessionId, hostSessionId, origin, startedBy, cards } = opened;
      if (opened.ephemeral !== undefined) {
        return;
      }
      if (opened.launchPicks !== undefined) {
        managerControls.launched(sessionId, opened.launchPicks);
      }
      void queued(() => {
        reconcileRow(sessionId, true);
        // Only a start as a manager keeps its picks over the settings: a later toggle's tag takes the settings.
        managerControls.forgetLaunch(sessionId);
        if (startedBy === undefined) {
          return;
        }
        linkLaunchedRow(sessionId, startedBy, cards ?? []);
      });
      if (origin === 'resumed') {
        resumingRows.set(sessionId, hostSessionId);
        void firstListShown.then(() => queued(() => linkResumedRow(sessionId)));
      }
    });

    const stageLabelOf = (flow: SessionFlow): string | null => {
      const declared =
        flow.workflow === CHECKLIST_DECLARED.id
          ? CHECKLIST_DECLARED
          : declaredWorkflows.get(flow.workflow);
      const stage = declared?.decl.stages.find(({ id }) => id === flow.stage);
      return stage?.label ?? null;
    };

    const readForClose = async <T>(
      closedTitle: string,
      subject: string,
      work: Promise<T>,
    ): Promise<T | null> => {
      try {
        const read = await withinDeadline(
          work,
          services.timers,
          CLOSE_READS_DEADLINE_MS,
        );
        if (read !== TIMED_OUT) {
          return read;
        }
        log(`close of ${closedTitle}: ${subject} not read: timed out`);
      } catch (error) {
        log(
          `close of ${closedTitle}: ${subject} not read: ${errorText(error)}`,
        );
      }
      return null;
    };

    const tellManagersOfStoppedCards = (
      closedRow: string,
      closedTitle: string,
      line: string,
      managersAtClose: ReadonlyMap<CardId, string | null>,
    ): void => {
      const stoppedByManager = new Map<string, Initiative[]>();
      for (const cardId of cardSync.cardsOf(closedRow)) {
        const card = initiativeOf(listedInitiatives, cardId);
        const isWorkInProgress =
          card !== null &&
          card.open &&
          card.state === 'in progress' &&
          card.ask === null;
        const isHeldByOtherRow = cardSync
          .rowsOf(cardId)
          .some((row) => row !== closedRow);
        if (!isWorkInProgress || isHeldByOtherRow) {
          continue;
        }
        const manager = managersAtClose.get(cardId) ?? managerOfCard(cardId);
        if (manager === null) {
          log(
            `close of ${closedTitle}: cards-stopped on ${cardId} not sent: no manager`,
          );
          continue;
        }
        const stopped = stoppedByManager.get(manager) ?? [];
        stoppedByManager.set(manager, [...stopped, card]);
      }
      for (const [manager, cards] of stoppedByManager) {
        const body = [
          `"${closedTitle}" closed. No session works on these cards now:`,
          ...cards.map(
            ({ id, title, text }) =>
              `- ${id} · ${title ?? firstLine(text, CARD_LABEL_MAX)}: ${line}`,
          ),
        ].join('\n');
        sendEvent(
          mailbox,
          manager,
          body,
          {
            kind: 'cards-stopped',
            workerTitle: closedTitle,
            cards: cards.map(({ id }) => ({ id, stopped: line })),
          },
          (reason) =>
            log(
              `close of ${closedTitle}: cards-stopped to ${manager} not sent: ${reason}`,
            ),
        );
      }
    };

    const closingRows = new Set<string>();
    const unlinkClosedRow = async (rowId: string): Promise<void> => {
      const flow = flows.get(rowId);
      const step = flow === undefined ? null : stageLabelOf(flow);
      const plan = flow?.plan?.dir ?? null;
      const session = lastHostSessionIds.get(rowId) ?? null;
      const title = titleOf(rowId);
      const managerRow = Object.hasOwn(real.workers, rowId)
        ? real.workers[rowId]
        : null;
      const managersAtClose = new Map(
        cardSync
          .cardsOf(rowId)
          .map((card): [CardId, string | null] => [card, managerOfCard(card)]),
      );
      const cardManagers = [...new Set(managersAtClose.values())].filter(
        (manager) => manager !== null,
      );
      const lastSentRead =
        managerRow === null || managersAtClose.size === 0
          ? null
          : readForClose(
              title,
              'last message',
              mailbox
                .messagesOf(rowId, services.clock.now())
                .then((mail) => lastSentOf(mail, rowId, managerRow)),
            );
      await Promise.all(
        cardManagers.map((manager) =>
          readForClose(
            title,
            `cards of ${titleOf(manager)}`,
            freshDomainCardsOf(manager),
          ),
        ),
      );
      const line = stoppedLineOf({ step, plan, lastSent: await lastSentRead });
      await queued(() => {
        tellManagersOfStoppedCards(rowId, title, line, managersAtClose);
        cardSync.forget(rowId, { session, stoppedOf: () => line });
        closingRows.delete(rowId);
        closedRows.delete(rowId);
        if (rows.get(rowId) === undefined) {
          lastHostSessionIds.delete(rowId);
        }
      });
    };

    // A user close, a connected row's included, chat's own closes and a session's end, which is how a connected
    // session's row goes; the second event of one close finds nothing. The closed row hears no link, role or standing
    // note, and what it was told is forgotten. A worker's close is told before its link is dropped, so a listener
    // reading `managers.everyRow` still finds the link, and its cards hear the close before they are unlinked. A
    // manager's close records it as ended, unless a takeover is closing it.
    const closed = ({ sessionId }: { sessionId: string }): void => {
      planLinks.forget(sessionId);
      resumingRows.delete(sessionId);
      if (!closingRows.has(sessionId)) {
        closingRows.add(sessionId);
        void unlinkClosedRow(sessionId);
      }
      void queued(() => {
        linkNotes.forget(sessionId);
        roleNotes.forget(sessionId);
        standingNotes.forget(sessionId);
        decisionPins.forget(sessionId);
        agentGuard.forget(sessionId);
        changeCards(sessionId, { kind: 'closed' });
        closedRows.add(sessionId);
        const ending =
          takenOver.delete(sessionId) || !isRealManager(sessionId)
            ? null
            : endingOf(sessionId);
        const outcome = rowClosed(real, sessionId, ending);
        if (outcome.kind !== 'changed') {
          return;
        }
        const title = titleOf(sessionId);
        if (outcome.released !== null) {
          applied(
            outcome,
            [`manager closed: ${title}, released ${outcome.released.workers}`],
            sessionId,
          );
          return;
        }
        const managerRowId = real.workers[sessionId];
        const workerClosed: ManagersWorkerClosed = {
          workerRowId: sessionId,
          managerRowId,
          managerTitle: titleOf(managerRowId),
        };
        api.events.emit('workerClosed', workerClosed);
        applied(outcome, [`worker closed: ${title}`], sessionId);
      });
    };
    api.events.on('sessions.closed', closed);
    api.events.on('sessions.ended', closed);
    api.events.on('chat.sessionClosed', closed);

    // A row whose process ended rests, and its next process start carries its current note, role and standing
    // instructions: the mailbox drops the `link-changed`, `role-changed` and `standing-changed` mail it still owes the
    // row at that start, a `decisions-pinned` pin still reaching it, and here what the row was told of its link and its
    // standing instructions, and its turn state, are forgotten and a tag's note still reading its rules is dropped.
    // Heard as the row's `chat.session` turning from running, which chat writes at every process end, one with no host
    // session id included and a clear's old process too. A clear's fresh process hears what changes after it starts, so `chat.sessionCleared`
    // forgets nothing.
    const runningRows = new Set<string>();
    for (const [rowId, session] of chatSessions.all()) {
      if (session.running) {
        runningRows.add(rowId);
      }
    }
    const processesHeard = chatSessions.on((rowId, session) => {
      if (session?.running === true) {
        runningRows.add(rowId);
        return;
      }
      startedProcesses.delete(rowId);
      if (runningRows.delete(rowId)) {
        linkNotes.forget(rowId);
        roleNotes.forget(rowId);
        standingNotes.forget(rowId);
        decisionPins.forget(rowId);
        agentGuard.forget(rowId);
      }
    });

    const chatEntries = api.state.read(chatEntriesSlot);
    const reminder = createReviewReminder({
      isManager: isRealManager,
      held,
      flows,
      mailbox,
      title: titleOf,
      chatSessions,
      now: () => services.clock.now(),
      log,
    });
    sessions.addHookHandler(
      HOLD_REMINDER_HOOK,
      createHoldReminder({
        isManager: isRealManager,
        heldCount: (rowId) => mailbox.heldCount(rowId),
      }),
    );
    const completionCheck = createCompletionCheck({
      isManager: isRealManager,
      isMailOnlyTurn: (sessionId) => chat.isMailOnlyTurn(sessionId),
      messagesOf: (rowId, until) => mailbox.messagesOf(rowId, until),
      now: () => services.clock.now(),
      reachesUser: (appTool) => sessions.reachesUser(appTool),
      log,
    });
    sessions.addHookHandler(COMPLETION_CHECK_HOOK, completionCheck.handler);
    const capture = createCapture({
      isManager: isRealManager,
      ledgerOf: (rowId) => realDomainsOf(rowId)[0] ?? null,
      hostSessionId: (rowId) => rows.get(rowId)?.hostSessionId ?? null,
      board: writer,
      now: () => services.clock.now(),
      log,
    });
    api.events.on('chat.typedSent', ({ sessionId, text, images }) => {
      void capture.typed(sessionId, text, images);
    });
    // Forms publishes before it hands the answers on, so the capture joins the manager's settle wait before it wakes.
    api.events.on('forms.notesSubmitted', (event) => {
      const manager = formNotesManager(event, isRealManager);
      if (manager !== null) {
        capture.formNotes(manager, formNotesText(event), event.roundId);
      }
    });
    const takeLedgerLinks = (
      managerId: string,
      cards: readonly Initiative[],
    ): void => {
      const heldBefore = Object.keys(real.workers).map(
        (rowId): [string, readonly CardId[]] => [
          rowId,
          cardSync.cardsOf(rowId),
        ],
      );
      cardSync.takeLedgerLinks(managerId, cards);
      for (const [rowId, cardsBefore] of heldBefore) {
        const taken = cardSync
          .cardsOf(rowId)
          .filter((card) => !cardsBefore.includes(card));
        planLinks.linked(rowId, taken);
      }
    };
    // A fresh read of a real manager's own ledgers: their cards, root first, and each ledger the snapshot holds no
    // read of, unreadable or not listed. The card wants take in each open card's links to the manager's live workers.
    const readDomainLedgers = async (
      managerId: string,
    ): Promise<{ cards: readonly Initiative[]; unread: readonly string[] }> => {
      const ledgers = realDomainsOf(managerId);
      if (ledgers.length === 0) {
        return { cards: [], unread: [] };
      }
      const snapshot = await initiativesWatch.refresh(ledgers);
      const reads = ledgers.map((ledger) => ({
        ledger,
        read: snapshot.ledgers.find((read) => read.ledger === ledger),
      }));
      const cards = reads.flatMap(({ read }) => read?.initiatives ?? []);
      takeLedgerLinks(managerId, cards);
      followWorkerCards();
      return {
        cards,
        unread: reads.flatMap(({ ledger, read }) =>
          read === undefined ? [ledger] : [],
        ),
      };
    };
    // A fresh read of the cards in a real manager's own ledgers, root first, a ledger not read adding none; `[]` for a
    // manager with no ledger.
    const freshDomainCardsOf = async (
      managerId: string,
    ): Promise<readonly Initiative[]> =>
      (await readDomainLedgers(managerId)).cards;
    // The same read for a held result's follow-ups, unavailable when a ledger was not read.
    const heldResultCardsOf = async (managerId: string): Promise<CardsRead> => {
      const { cards, unread } = await readDomainLedgers(managerId);
      return unread.length === 0
        ? { cards }
        : { unavailable: `${unread.join(', ')} not read` };
    };
    // The gate reads the cards of the manager's own ledgers fresh, after the stop.
    const routeGate = createRouteGate({
      isManager: isRealManager,
      settled: (rowId) => capture.settled(rowId),
      cards: freshDomainCardsOf,
      wants: cardSync,
      timers: services.timers,
      log,
    });
    sessions.addHookHandler(ROUTE_GATE_HOOK, routeGate.handler);
    const resultCards = createResultCards({
      isStopping: () => isStopped,
      sync: cardSync,
      mailbox,
      log,
    });
    const formCardWaits = createFormCardWaits({
      isManager: isRealManager,
      wants: cardSync,
    });
    const formsCards = api.state.read(formsCardsSlot);
    const formsCardsHeard = formsCards.on((rowId, rounds) => {
      formCardWaits.changed(rowId, rounds ?? []);
    });

    // Whether every commit of the worker's result is pushed, from its facts read within the deadline; a deadline or a
    // failed read counts as not pushed.
    const resultPushed = async (workerRow: string): Promise<boolean> => {
      let facts: SessionFacts | typeof TIMED_OUT;
      try {
        facts = await withinDeadline(
          checks.factsOf(workerRow, new Map()),
          services.timers,
          RESULT_FACTS_DEADLINE_MS,
        );
      } catch (error) {
        log(
          `result of ${titleOf(workerRow)}: facts not read: ${errorText(error)}`,
        );
        return false;
      }
      if (facts === TIMED_OUT) {
        log(`result of ${titleOf(workerRow)}: facts not read: timed out`);
        return false;
      }
      return isAllPushed(facts);
    };

    // A fresh read of the manager's ledgers within the deadline, so the worker's ledger links reach the card wants; a
    // deadline or a failed read is logged and takes in none.
    const takeResultLedgerLinks = async (
      workerRow: string,
      managerRow: string,
    ): Promise<void> => {
      let read: readonly Initiative[] | typeof TIMED_OUT;
      try {
        read = await withinDeadline(
          freshDomainCardsOf(managerRow),
          services.timers,
          RESULT_LINKS_DEADLINE_MS,
        );
      } catch (error) {
        log(
          `result of ${titleOf(workerRow)}: ledger links not read: ${errorText(error)}`,
        );
        return;
      }
      if (read === TIMED_OUT) {
        log(
          `result of ${titleOf(workerRow)}: ledger links not read: timed out`,
        );
      }
    };

    // A linked worker's `result` to its real manager, at the manager's first receipt of it, records the verdicts its
    // `Judged:` line holds, whatever its status or push, and closes its cards, launch and ledger links both, when the
    // result is done, owes the user nothing beyond installs, and is pushed. The verdicts are sent first, since intake takes
    // no verdict on a closed card; one whose first try fails or waits on its ledger is retried after the close, and its
    // refusal reaches the manager.
    const resultHeard = async (receipt: Receipt): Promise<void> => {
      const managerRow = receipt.rowId;
      const isManagersOwnReceipt =
        !receipt.copy &&
        receipt.state !== 'dropped' &&
        isRealManager(managerRow);
      if (isStopped || !isManagersOwnReceipt) {
        return;
      }
      let mail: readonly RowMail[];
      try {
        mail = await mailbox.messagesOf(managerRow, receipt.at);
      } catch (error) {
        log(
          `result receipt: mail of ${titleOf(managerRow)} not read: ${errorText(error)}`,
        );
        return;
      }
      const message = firstReceiptsMail(mail, receipt)?.message;
      if (message?.kind !== 'result') {
        return;
      }
      const workerRow = senderRowOf(message);
      if (workerRow === null) {
        return;
      }
      const isManagersWorker = isWorkerOf(workerRow, managerRow);
      if (!isManagersWorker) {
        return;
      }
      void resultCards.judge(managerRow, message.body);
      // Read before the ledger read and the facts, so a worker that closes meanwhile still has these cards closed.
      const heldCards = cardSync.cardsOf(workerRow);
      const close = closesCards(message.body);
      const install = installNeededOf(message.body);
      const leftOpen = `result of ${titleOf(workerRow)}: cards left open: not done or owes the user`;
      if (!close && install === null) {
        if (heldCards.length > 0) {
          log(leftOpen);
        }
        return;
      }
      const [, pushed] = await Promise.all([
        takeResultLedgerLinks(workerRow, managerRow),
        resultPushed(workerRow),
      ]);
      const cards = [
        ...new Set([...heldCards, ...cardSync.cardsOf(workerRow)]),
      ];
      if (cards.length === 0) {
        return;
      }
      if (!close) {
        log(leftOpen);
      }
      if (isStopped) {
        return;
      }
      if (!pushed) {
        const kept = close ? 'cards left open' : 'install card not opened';
        log(`result of ${titleOf(workerRow)}: ${kept}: not pushed`);
        return;
      }
      if (!close) {
        resultCards.openInstall(cards[0], message.body);
        return;
      }
      // A card another open row still works on stays open; the wants hold the fresh ledger read's links too.
      const isOtherOpenRow = (row: string) =>
        row !== workerRow && rows.get(row) !== undefined;
      const closing = cards.filter(
        (card) => !cardSync.rowsOf(card).some(isOtherOpenRow),
      );
      const closes = resultCards.close(closing, message.body);
      if (install !== null) {
        void closes.firstWritten.then((written) => {
          resultCards.openInstall(written ?? cards[0], message.body);
        });
      }
      await closes.settled;
    };
    api.events.on('mailbox.receipt', (receipt) => {
      void resultHeard(receipt);
    });

    const runStarts = createRunStarts({ now: () => services.clock.now() });
    const stopGate = createStopGate({
      managerOf: (rowId) =>
        Object.hasOwn(real.workers, rowId) ? real.workers[rowId] : undefined,
      factsOf: (sessionId, since) => checks.factsOf(sessionId, since),
      messagesOf: (rowId, until) => mailbox.messagesOf(rowId, until),
      ownsOpenForm: (rowId) => ownsOpenForm(held, sessions, rowId),
      reviewerAtTurnEnd: (rowId) => workflow.reviewerAtTurnEnd(rowId),
      background: (rowId) => chatSessions.get(rowId)?.background ?? 0,
      checked: (rowId) => flows.get(rowId)?.plan?.progress?.checked ?? null,
      runStartOf: (rowId) => runStarts.of(rowId),
      git: services.git,
      paths: services.paths,
      title: titleOf,
      now: () => services.clock.now(),
      timers: services.timers,
      log,
    });
    sessions.addHookHandler(STOP_GATE_HOOK, stopGate.handler);
    const resultsHeld = mailbox.holdResults((message) =>
      resultHold.take(message),
    );
    const reports = createStopReports({
      state: () => real,
      mailbox,
      chatSessions,
      entries: chatEntries,
      held,
      flows,
      sessions,
      title: titleOf,
      now: () => services.clock.now(),
      timers: services.timers,
      stallMinutes: () => api.settings().stallMinutes,
      flaggedWakeStreak: () => api.settings().flaggedWakeStreak,
      factsOf: (sessionId, since) => checks.factsOf(sessionId, since),
      gate: stopGate,
      runStartOf: (workerId) => runStarts.of(workerId),
      stopped: (workerId, turn, block) =>
        resultHold.stopped(workerId, turn, block),
      log,
    });
    sessions.addHookHandler(AGENT_GUARD_HOOK, agentGuard.handler);
    api.events.on('chat.turnStarted', ({ sessionId, turn }) => {
      resultHold.turnStarted(sessionId, turn);
      completionCheck.note(sessionId, { type: 'turnStarted', turn });
      runStarts.turnStarted(sessionId);
      stopGate.note(sessionId, { type: 'turnStarted' });
      reports.started(sessionId);
      reminder.started({ sessionId });
      decisionPins.turnStarted(sessionId);
      agentGuard.turnStarted(sessionId);
      changeCards(sessionId, { kind: 'turnStarted' });
    });
    api.events.on('chat.messageSent', ({ sessionId }) => {
      runStarts.messageSent(sessionId);
    });
    api.events.on('chat.agentEvent', ({ sessionId, event, replayed }) => {
      if (!replayed) {
        runStarts.agentEvent(sessionId, event);
        completionCheck.note(sessionId, { type: 'agentEvent', event });
        stopGate.note(sessionId, { type: 'agentEvent', event });
        if (event.type === 'toolFinished') {
          followFormWithUser(sessionId);
        }
        if (event.type === 'compactionEnded' && event.outcome === 'done') {
          decisionPins.compacted(sessionId, event.trigger);
        }
      }
    });
    // A restart that loaded no rules by a compaction gets the decisions in force as a finished compaction does.
    api.events.on('chat.sessionRestarted', ({ sessionId, compacted }) => {
      if (!compacted) {
        decisionPins.restarted(sessionId);
      }
    });
    // Claude Code runs Stop hooks before the turn's result line, so the completion check, the stop gate, the route gate
    // and the hold reminder answer before this event, and a block continues the same turn. The stop gate hears it
    // before stop reports, which read its outcome for the turn's event.
    api.events.on('chat.turnFinished', (event) => {
      completionCheck.note(event.sessionId, { type: 'turnFinished' });
      stopGate.note(event.sessionId, { type: 'turnFinished' });
      routeGate.turnFinished(event.sessionId);
      followFormWithUser(event.sessionId);
      // The user stopped a real manager: the mailbox holds its mail, the reminder below included, until it moves on.
      if (event.stopped && isRealManager(event.sessionId)) {
        mailbox.hold(event.sessionId);
        log(`held on stop: ${titleOf(event.sessionId)}`);
      }
      reports.finished(event);
      runStarts.turnFinished(event.sessionId);
      reminder.finished(event);
      managerControls.finished(event);
      decisionPins.turnFinished(event.sessionId);
    });
    const forgetTurns = ({ sessionId }: { sessionId: string }): void => {
      reports.forget(sessionId);
      completionCheck.forget(sessionId);
      stopGate.forget(sessionId);
      runStarts.forget(sessionId);
    };
    api.events.on('sessions.closed', forgetTurns);
    api.events.on('sessions.ended', forgetTurns);
    api.events.on('chat.sessionClosed', forgetTurns);
    api.events.on('chat.sessionCleared', forgetTurns);
    // A closed row's waiting model and effort, which nothing else clears for a set, go with it, and so do its route
    // gate streak and its forms' card waits.
    const forgetClosedRow = ({ sessionId }: { sessionId: string }): void => {
      managerControls.forget(sessionId);
      routeGate.forget(sessionId);
      formCardWaits.forget(sessionId);
    };
    api.events.on('sessions.closed', forgetClosedRow);
    api.events.on('sessions.ended', forgetClosedRow);
    api.events.on('chat.sessionClosed', forgetClosedRow);
    const controlsHeard = chatControls.on((rowId) =>
      managerControls.controlsChanged(rowId),
    );

    const rowHostsHeard = rows.on((rowId, row) => {
      seeHostSessionId(rowId, row);
      if (row !== undefined && isHeld(everyRowState(real, demo), rowId)) {
        titles.set(rowId, rowTitle(row));
      }
      if (row !== undefined && isRealManager(rowId)) {
        hostOf(rowId);
      }
    });

    const loaded = changes.run(async () => {
      if (isStopped) {
        return;
      }
      let state: ManagersState;
      try {
        state = await store.load();
      } catch (error) {
        if (!isStopped) {
          savesNothing = true;
          log(
            `managers.json not read: ${errorText(error)}; this run saves no change`,
          );
        }
        return;
      }
      if (isStopped) {
        return;
      }
      setReal(state);
    });

    // Sets or ends each linked session's form and held-review wants on its cards from what holds now, ends each such
    // want on a card only a manager or no open session holds, then reconciles the managers' form wants.
    const reconcileFormCardWaits = (): void => {
      const linked = new Set<CardId>();
      for (const rowId of rows.all().keys()) {
        const cards = cardsOfSession(rowId);
        setWorkerWaits(cards);
        for (const card of cards) {
          linked.add(card);
        }
      }
      for (const source of WORKER_WAITS_SOURCES) {
        for (const card of cardSync.cardsWaitedBy(source)) {
          if (!linked.has(card)) {
            cardSync.setWaits(source, card, null);
          }
        }
      }
      formCardWaits.reconcile(formsCards.all());
    };

    // Once the bases are set and a first snapshot is listed, reconciles the worker and form wants, starts the card sync
    // on the last good list and starts the reset list.
    let basesSet = false;
    let isFirstShowsAsked = false;
    let resetList: Disposable | null = null;
    const settleFirstShows = (): void => {
      if (isStopped || !basesSet || isFirstShowsAsked) {
        return;
      }
      isFirstShowsAsked = true;
      void initiativesWatch.refresh().then((snapshot) => {
        if (!snapshot.listed) {
          isFirstShowsAsked = false;
          return;
        }
        void queued(() => {
          if (isStopped || resetList !== null) {
            return;
          }
          reconcileFormCardWaits();
          cardSync.start();
          // The sync drops every read before its start, and sends its waiting events after this read's wants.
          cardSync.read(boardReadOf(listedInitiatives));
          showFirstList();
          resetList = startResetList();
        });
      });
    };
    const startResetList = (): Disposable =>
      createResetList({
        store,
        usage: api.state.read(usageSnapshotSlot),
        cardsOf: freshDomainCardsOf,
        listedCardsOf: (managerId) =>
          initiativesByRow(
            listedInitiatives,
            real,
            [...rows.all().values()],
            moving,
          )[managerId] ?? [],
        managers: () => Object.keys(real.managers),
        profileOf: (rowId) => chat.profileOf(rowId),
        mailbox,
        title: titleOf,
        now: () => services.clock.now(),
        timers: services.timers,
        log,
      });

    // Once the load and chat's restore both settle, reminds each manager of the forms already held for it, drops what
    // names a row `sessions.rows` no longer holds, a manager's links with it, restores the saved card wants (unlinking a
    // gone row's cards), then reconciles every row chat holds. A
    // connected manager saved by an earlier run is dropped here: sessions clears its rows at app start, and a connected
    // session joins with a new id. Workflow folds no event before it, so a replayed claim never starts a run on a
    // manager row whose base is not set yet.
    const firstBasesSet = Promise.all([loaded, chat.restored()]).then(() => {
      if (!isStopped) {
        reminder.seed();
      }
      return queued(() => {
        const isOpenRow = (rowId: string): boolean =>
          rows.get(rowId) !== undefined;
        const kept = keepRows(real, isOpenRow);
        if (kept.dropped > 0) {
          commit(kept.state);
          log(`dropped ${kept.dropped} links of rows gone since the last run`);
        }
        cardSync.restore(isOpenRow);
        followWorkerCards();
        reconcile(true);
        basesSet = true;
        settleFirstShows();
      });
    });
    void firstBasesSet.then(settleWantsRestored, settleWantsRestored);
    workflow.holdFoldsUntil(firstBasesSet);

    registerDemoSteps(services, {
      setDemoState(state) {
        if (isStopped) {
          return;
        }
        demo = state;
        publish();
        route.changed();
      },
      setDemoDomainPending(pending) {
        if (isStopped) {
          return;
        }
        demoPending = pending;
        followDomainStatus();
      },
    });

    const workflowSelfTestHooks = workflow.selfTestHooks;
    if (workflowSelfTestHooks !== null) {
      services.selfTest?.run(
        managersSelfTestScript({
          homeDir: services.homeDir,
          files: services.files,
          paths: services.paths,
          chat,
          sessions,
          hooks: workflowSelfTestHooks,
        }),
      );
    }

    // Each pending `hostSessionIdOf` wait's failure, which the stop runs.
    const hostSessionIdWaits = new Set<(error: Error) => void>();

    // Resolves to the row's host session id once `sessions.rows` holds one; rejects past the wait or at the stop.
    const hostSessionIdOf = (rowId: string): Promise<string> =>
      new Promise((resolve, reject) => {
        let timer: number | null = null;
        let heard: Disposable | null = null;
        const end = (): void => {
          if (timer !== null) {
            services.timers.clear(timer);
          }
          heard?.dispose();
          hostSessionIdWaits.delete(fail);
        };
        const fail = (error: Error): void => {
          end();
          reject(error);
        };
        const settled = (): boolean => {
          const hostSessionId = rows.get(rowId)?.hostSessionId ?? null;
          if (hostSessionId === null) {
            return false;
          }
          end();
          resolve(hostSessionId);
          return true;
        };
        if (settled()) {
          return;
        }
        heard = rows.on((changedRowId) => {
          if (changedRowId === rowId) {
            settled();
          }
        });
        timer = services.timers.set(() => {
          timer = null;
          fail(new Error(`row ${rowId} has no host session id`));
        }, HOST_SESSION_ID_WAIT_MS);
        hostSessionIdWaits.add(fail);
      });

    const seeds = createSeedStore(api.data, services.log);
    let driveActions: Disposable | null = null;
    if (api.drive !== null) {
      driveActions = addDriveActions(api.drive, {
        homeDir: services.homeDir,
        paths: services.paths,
        files: services.files,
        launch: (projectDir, title) =>
          chat.launch({
            projectDir,
            profile: 'work',
            message: { text: title, images: [] },
          }),
        closeSessionsIn: (projectDir) => chat.closeSessionsIn(projectDir),
        connect: (info) => sessions.connect(info),
        activate: (rowId) => sessions.activate(rowId),
        hostSessionIdOf,
        tagManager: pageToggleManager,
        attach: pageAttach,
        seeds,
      });
    }

    const modelDeps: SetWorkerModelDeps = {
      state: () => real,
      controls: chatControls,
      isHeld: (rowId) => chatSessions.get(rowId) !== undefined,
      set: (rowId, values) => managerControls.set(rowId, values),
    };

    return {
      commands: {
        forwardFormApproval: ({ arg, callerSessionId }) =>
          forward.forwardFormApproval({ arg, callerSessionId }),
        forwardChatApproval: ({ arg, callerSessionId }) =>
          forward.forwardChatApproval({ arg, callerSessionId }),
        takeOver: ({ arg, callerSessionId }) =>
          takeOver({ arg, callerSessionId }),
        setWorkerModel: ({ arg, callerSessionId }) =>
          setWorkerModel(modelDeps, { arg, callerSessionId }),
        setManagerModel: ({ arg }) => setManagerModel(modelDeps, { arg }),
      },
      async dispose() {
        isStopped = true;
        for (const rowId of bases.keys()) {
          workflow.setBase(rowId, null);
        }
        bases.clear();
        // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
        for (const fail of [...hostSessionIdWaits]) {
          fail(new Error('managers stopped'));
        }
        driveActions?.dispose();
        // Row and slot listeners go before the first await: one heard while seeds settle would publish or start a move
        // after the stop.
        domainRebind.dispose();
        renamesHeard.dispose();
        rowHostsHeard.dispose();
        heldHeard.dispose();
        activitiesHeard.dispose();
        flowReviewsHeard.dispose();
        planSignalsHeard.dispose();
        planLinks.dispose();
        formsCardsHeard.dispose();
        reports.dispose();
        resultHold.dispose();
        resultsHeld.dispose();
        reminder.dispose();
        resetList?.dispose();
        await seeds.settled();
        initiativesWatch.dispose();
        cardSync.dispose();
        writer.dispose();
        researchWatch.dispose();
        standing.dispose();
        beyondStanding.dispose();
        passedDown.dispose();
        passedDownBeyond.dispose();
        researchIndex.dispose();
        workerRulesBlocks.dispose();
        workerBriefs.dispose();
        standingCheck.dispose();
        rulesCheck.dispose();
        controlsHeard.dispose();
        processesHeard.dispose();
        rowInstructions.dispose();
        managerRulesInstructions.dispose();
        chatOnlyRows.dispose();
        heldPrefix.dispose();
        launchCheck.dispose();
        roleChanges.dispose();
        await changes.settled();
        await store.settled();
        await managerRows.settled();
      },
    };
  },
};
