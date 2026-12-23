import type { CommandSessions } from '../../../contracts/commands';
import { coreAgentHarnessesSlot } from '../../../contracts/core-state';
import { DEMO_HARNESS_ID } from '../../../contracts/demo';
import type { Disposable } from '../../../contracts/disposable';
import type {
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import { activeMsAt } from '../../../shared/active-time';
import { appEndpointDir } from '../../../shared/app-endpoint-dir';
import { callEach } from '../../../shared/call-each';
import { errorText } from '../../../shared/error-text';
import { registeredProfiles } from '../../../shared/harness-profiles';
import { startRun } from '../../../shared/intake/session-tasks';
import layoutTypes from '../layouts/layout.d.ts?raw';
import {
  type ChatMainEvents,
  chatMainKey,
  chatSessionSlot,
} from '../../chat/contract';
import { contributionsMainKey } from '../../contributions/contract';
import { demoRunSlot } from '../../demo/contract';
import { formsMainKey } from '../../forms/contract';
import { type MailboxMainEvents, mailboxMainKey } from '../../mailbox/contract';
import {
  type SessionsMainEvents,
  sessionsMainKey,
  sessionsRowsSlot,
} from '../../sessions/contract';
import {
  CHECKLIST_HOOK,
  CHECKLIST_DECLARED,
  type ChecklistItem,
  type DeclaredWorkflow,
  type LaunchLinkReader,
  type FlowBase,
  type FoldEvent,
  isClaimed,
  MANAGER_DECLARED,
  type MainWorkflow,
  type SessionFlow,
  type SignalOrigin,
  type WorkflowChannel,
  workflowDeclaredSlot,
  workflowFlowsSlot,
  type WorkflowMainExports,
  type WorkflowObserver,
  type WorkflowSelfTestHooks,
  type WorkflowSignal,
  WORKFLOW_OFFLINE_ANSWER,
} from '../contract';
import { createDeclaredActions } from '../declared/actions';
import { buildMainWorkflow } from '../declared/build-main';
import {
  type ChecklistHookDeps,
  checklistHookHandler,
  checklistReplyOf,
  hasOpenWork,
} from '../declared/checklist-hook';
import { autoStartSettingsLine, createAutoStart } from '../declared/countdown';
import {
  createDeclaredRegistry,
  mergeDeclared,
  publishDeclared,
} from '../declared/declared-set';
import { createEnabledWorkflows } from '../declared/enabled-workflows';
import { planFormatReader } from '../declared/plan-format-reader';
import {
  type SampleWorkflowId,
  sampleDeclared,
} from '../declared/sample-workflows';
import {
  declaredWorkflows,
  workflowsReader,
} from '../declared/workflows-reader';
import { foldFlow, foldRunningState, markUnclaimedWork } from '../flow';
import { workflowManifest } from '../manifest';
import {
  type PlanCapability,
  startPlanCapability,
} from '../plan/plan-capability';
import { createPlanFold } from '../plan/plan-fold';
import { PLAN_RUNS_FOLDER } from '../plan/plan-reports';
import { planIsList, planTasksMoved } from '../running-items';
import { createStageList } from '../stage-list';
import { isInWorkFolder, signalOf } from './agent-signals';
import { APPROVAL_STOP_HOOK, createApprovalStop } from './approval-stop';
import { registerDemoSteps } from './demo-steps';
import { addDriveActions } from './drive-actions';
import { createFlowStore, isDroppedWorkflow } from './flow-store';
import { createHeadlessLines } from './headless-line';
import { createRunLog } from './run-log';
import { createRunMeter } from './run-meter';
import { createRunWriter } from './run-writer';
import { sampleBuildSelfTestScript } from './sample-build-selftest-script';
import { sampleSpikeSelfTestScript } from './sample-selftest-scripts';
import { SESSION_NOTE } from './session-note';
import { createStaleListGate, STALE_LIST_GATE_HOOK } from './stale-list-gate';
import { createStageReviews, type ReviewOutcome } from './stage-reviews';
import {
  reportedSteps,
  SET_WORKFLOW_STEP_TOOL,
  startStepTool,
  stepToolDefinition,
} from './step-tool';
import { createTaskLedgerWatch, intakeRunOf } from './task-ledger-watch';
import { createTurnWork } from './turn-work';

type WorkflowApi = MainApi<
  typeof workflowManifest,
  WorkflowChannel,
  Record<never, never>,
  QualifiedEvents<'chat', ChatMainEvents> &
    QualifiedEvents<'sessions', SessionsMainEvents> &
    QualifiedEvents<'mailbox', MailboxMainEvents>
>;

export const PLAN_READ_WAIT_MS = 5_000;

// Folds each owned Chat-tab session's agent events and session events into its
// flow through the registered workflows, keeps the flows in `flows.json` keyed
// by host session id, opens at start each row chat already holds as its open
// events would have, folds a re-attach's replay only past the flow's last save,
// marks a live turn with agent work on the Checklist flow as unclaimed work
// while a registered workflow `flagsUnclaimedWork`, folds `workResumed` at the
// first work of a live turn that started on a finishing stage, tells each
// observer every fold, open, close and replay, contributes `set_workflow_step`
// while a workflow has a reportable stage, which lists every workflow's stages'
// `reportedAs` and moves a flow only by its own workflow's, watches each open
// flow's `intake` task ledger and folds each read that changed it as
// `tasksChanged`, a live one touching the turn's list, folds only the tasks an
// unwritten run switch carries, hands each switch the fold decides to the run
// writer and folds its re-read as `runWritten`, a task changed in the turn
// touching the turn's list, writes a saved unwritten switch when its session
// opens, folds no event before every `holdFoldsUntil` taken at start settles,
// hands chat the session note naming `intake task` and the step tool, meters
// each session's active time and spend and appends a line to `runs.jsonl` when
// a fold enters a stage that finishes its workflow, writes each open session's
// flow to `workflow.flows`, and offers a drive run a step report, a task list
// fold and a sample workflow's enable as drive actions. A demo session (an
// ephemeral open, or a row on the demo harness) opens no flow, so nothing of it
// reaches `flows.json`; registers the main halves of the `workflow.engine` demo
// step and the two sample workflows' steps. Exports `addWorkflow`, `signal`,
// `observe`, and `stageFinishes` for whether a flow sits in a stage that
// finishes its run. Under the self-test, hands the two sample workflows'
// scripts, each adding its sample declaration. Registers the `workflows` and
// `planFormat` readers with contributions, runs the built-in Checklist and
// Manager flows and every declared workflow `workflow.off` leaves on (published
// in `workflow.declared`), holds each session's `setBase` base for the app run,
// folding it into every flow the session opens until its flow goes, folds a
// `/clear` (chat's `sessionCleared`) as `conversationCleared`, ends the running
// subagents and turn of a flow whose turn chat lost (`turnLost`), leaving it
// cut unless that turn finished unseen or the flow is under review revision,
// answers the `workflow.checklist` hook and the `workflow.approvalStop` hook (a
// classifier-denied turn that ends with no form open, sent back once) and the
// `workflow.staleListGate` hook, runs declared actions for the page and the
// auto-start countdown, and logs the `autoStart` setting on each settings
// change. Folds each declared workflow's plan through the plan capability, and
// once flows load runs its plan watch, `set_workflow_plan` and plan report
// files. A live turn end of a flow that follows a plan folds once the plan
// watch read the plan again, so a plan written in the turn is in the flow the
// turn end folds into, or after `PLAN_READ_WAIT_MS` without it, logged; the
// session's later agent events and clears fold after it, in arrival order.
// Holds a flow on a stage that declares `review` for the reviewer its presenter
// route names (`stage-reviews.ts`): every full fold runs the review step before
// it is saved, each open, presenter change and the demo's end re-checks
// reviewers, a declared-workflow sync re-checks the flows that have one, every
// main-run action ends the record first, and the
// `approveReview`, `sendBackReview` and `handReviewToUser` commands carry the
// reviewer's decision.
export const workflowMainPart: MainPart<typeof workflowManifest> = {
  manifest: workflowManifest,
  start(api: WorkflowApi) {
    const { services, events } = api;
    const { log, clock } = services;
    const chat = api.dependency(chatMainKey);
    const sessions = api.dependency(sessionsMainKey);
    const forms = api.dependency(formsMainKey);
    const mailbox = api.dependency(mailboxMainKey);
    const rows = api.state.read(sessionsRowsSlot);
    const demoRun = api.state.read(demoRunSlot);
    const isDemoRunning = () => demoRun.get()?.running === true;
    const chatSessions = api.state.read(chatSessionSlot);
    const harnesses = api.state.read(coreAgentHarnessesSlot);
    const workflows = createStageList<MainWorkflow>();
    const store = createFlowStore({
      flows: api.state.publish(workflowFlowsSlot),
      files: api.data,
      log,
      paths: services.paths,
      clock,
    });
    const contributions = api.dependency(contributionsMainKey);
    contributions.registerFeature('workflows', workflowsReader);
    contributions.registerFeature('planFormat', planFormatReader);
    let isStopped = false;
    const enabled = createEnabledWorkflows();
    const planFold = createPlanFold();
    const declaredSlot = api.state.publish(workflowDeclaredSlot);
    // Every `addDeclared` entry, in call order.
    const addedDeclared: DeclaredWorkflow[] = [];
    const declaredRegistry = createDeclaredRegistry((entry) =>
      addWorkflow(
        buildMainWorkflow(entry, { planFold, paths: services.paths }),
      ),
    );
    // The enabled set again: the contributed declarations `workflow.off`
    // leaves on, then each `addDeclared` one. Publishes it, hands it to
    // `enabled`, registers each changed entry, and re-checks the flows that have
    // a reviewer once the flows load.
    const syncDeclared = () => {
      if (isStopped) {
        return;
      }
      const list = mergeDeclared(
        declaredWorkflows(
          contributions.strategies('workflows'),
          contributions.strategies('planFormat'),
          api.settings().off,
        ),
        addedDeclared,
      );
      publishDeclared(declaredSlot, list);
      enabled.set(list);
      declaredRegistry.syncList(list);
      void whenReady(() => reviews.workflowsChanged(), undefined);
    };
    const flowsLoaded = store.load().catch((error: unknown) => {
      log(`flows.json not read: ${errorText(error)}; starting with no flows`);
    });
    const declaredRead = contributions.ready.then(
      () => syncDeclared(),
      (error: unknown) => {
        log(
          `contributions not read: ${errorText(error)}; no declared workflows`,
        );
      },
    );
    // Each `holdFoldsUntil` promise.
    const holds: Promise<unknown>[] = [];
    const retireDroppedFlows = () => {
      if (isStopped) {
        return;
      }
      const declared = declaredWorkflows(
        contributions.strategies('workflows'),
        contributions.strategies('planFormat'),
        [],
      );
      store.retire(
        (id) =>
          isDroppedWorkflow(id, declared) &&
          !addedDeclared.some((entry) => entry.id === id),
      );
    };
    // The flows loaded, the first enabled set registered and the holds settled,
    // so no signal folds before the declared workflows can claim it or before a
    // manager row has its base.
    const ready = Promise.all([flowsLoaded, declaredRead])
      .then(retireDroppedFlows)
      .then(() => Promise.allSettled(holds))
      .then(() => undefined);
    // Runs `work` once the flows load, unless the part stopped by then;
    // resolves to its result, else to `onceStopped`.
    const whenReady = <T>(work: () => T, onceStopped: T): Promise<T> =>
      ready.then(() => (isStopped ? onceStopped : work()));
    const turnEndedListeners = new Set<(sessionId: string) => void>();
    const turnWork = createTurnWork({
      roleOf: (appTool) => sessions.turnRoleOf(appTool),
    });
    const runLog = createRunLog({ files: api.data, log });
    const runMeter = createRunMeter({
      activeMsOf: (sessionId) => {
        const time = chat.activeTime(sessionId);
        return time === null ? 0 : activeMsAt(time, clock.now());
      },
    });
    const observers: WorkflowObserver[] = [];
    const bases = new Map<string, FlowBase>();
    const titleOf = (sessionId: string) =>
      sessions.label(sessionId) ?? sessionId;

    const putFlow = (next: SessionFlow, origin: SignalOrigin) => {
      if (origin === 'live') {
        store.put(next);
      } else {
        store.putKeepingSavedAt(next);
      }
    };

    const tellObservers = (call: (observer: WorkflowObserver) => void) =>
      callEach([...observers], call);

    const tellFolded = (event: FoldEvent) =>
      tellObservers((observer) => observer.folded(event));

    // The registered workflow holding `flow`; undefined with no flow or a
    // workflow no plugin holds.
    const workflowOf = (flow: SessionFlow | null) =>
      workflows.all().find((held) => held.id === flow?.workflow);

    const stageFinishes = (flow: SessionFlow) =>
      workflowOf(flow)?.stages.find((held) => held.id === flow.stage)
        ?.finishes === true;

    // The review of the flow's stage in its registered workflow; null for none.
    const reviewSpecOf = (flow: SessionFlow) =>
      workflowOf(flow)?.stages.find((held) => held.id === flow.stage)?.review ??
      null;

    // Writes the run's line when the fold entered a stage that finishes its
    // workflow, and starts the meter's next run.
    const logFinishedRun = (before: SessionFlow, after: SessionFlow) => {
      const workflow = workflowOf(after);
      const entered = after.stage !== before.stage;
      if (workflow === undefined || !entered || !stageFinishes(after)) {
        return;
      }
      const { sessionId, projectDir, movedUpFrom } = after;
      const { activeMs, costUsd } = runMeter.read(sessionId);
      runLog.append({
        at: clock.now(),
        sessionId,
        projectDir,
        workflow: workflow.id,
        movedUpFrom,
        activeMs,
        costUsd,
        fixCycles: workflow.fixCycles?.(after) ?? 0,
      });
      runMeter.finished(sessionId);
    };

    // The flow `signal` folds `before` into, its stage review included. Pure:
    // stores and tells nothing.
    function foldWhole(
      before: SessionFlow,
      signal: WorkflowSignal,
    ): SessionFlow {
      return reviews.afterFold(
        before,
        foldFlow(before, signal, workflows.all()),
        signal,
      );
    }

    // The reviewer a turn end now would begin a hold for, by the fold a real
    // turn end takes; null when it begins none, a hold from an earlier turn
    // included.
    function reviewerAtTurnEnd(sessionId: string): string | null {
      const before = store.get(sessionId);
      if (before === null) {
        return null;
      }
      const { review } = foldWhole(before, { type: 'turnEnded' });
      const holdBegins =
        review?.state === 'held' &&
        (before.review?.state !== 'held' ||
          before.review.heldAt !== review.heldAt);
      return holdBegins ? review.reviewer : null;
    }

    // The one change path every full fold takes.
    function apply(
      sessionId: string,
      signal: WorkflowSignal,
      origin: SignalOrigin,
    ): void {
      const before = store.get(sessionId);
      if (before === null) {
        return;
      }
      const after = foldWhole(before, signal);
      if (after !== before) {
        putFlow(after, origin);
        if (!isClaimed(before) && isClaimed(after)) {
          runMeter.claimed(sessionId);
        }
        logFinishedRun(before, after);
      }
      tellFolded({ sessionId, before, after, signal, origin, whole: true });
      runWriter.folded(sessionId, before, after, signal);
      reviews.folded(before, after);
    }

    // A replayed event at or before the flow's last save is already in the flow,
    // apart from the running state a loaded flow drops.
    function applyReplayed(
      sessionId: string,
      signal: WorkflowSignal,
      at: number,
    ): void {
      if (at > store.savedAtOf(sessionId)) {
        apply(sessionId, signal, 'replay');
        return;
      }
      const before = store.get(sessionId);
      if (before === null) {
        return;
      }
      const after = foldRunningState(before, signal);
      if (after !== before) {
        putFlow(after, 'replay');
      }
      tellFolded({
        sessionId,
        before,
        after,
        signal,
        origin: 'replay',
        whole: false,
      });
    }

    const applyUnclaimedWork = (sessionId: string) => {
      const flow = store.get(sessionId);
      if (flow === null || !turnWork.worked(sessionId)) {
        return;
      }
      const isFlagged = workflows
        .all()
        .some((workflow) => workflow.flagsUnclaimedWork === true);
      const next = markUnclaimedWork(flow, isFlagged);
      if (next !== flow) {
        putFlow(next, 'live');
      }
    };

    // The registered workflow holding the session's flow, as `workflowOf` says.
    const heldWorkflowOf = (sessionId: string) =>
      workflowOf(store.get(sessionId));

    // Folds a reported step as a live event; resolves whether the flow is now in
    // the stage its own workflow reports as `step`. No such stage, a stage rule
    // that ignores it, or a stopped part resolves false.
    const reportStep = (sessionId: string, step: string) =>
      whenReady(() => {
        const stage = heldWorkflowOf(sessionId)?.stages.find(
          (held) => held.reportedAs === step,
        );
        if (stage === undefined) {
          return false;
        }
        apply(sessionId, { type: 'stepReported', step: stage.id }, 'live');
        return store.get(sessionId)?.stage === stage.id;
      }, false);
    // One headless-line state per session.
    const headlessLines = createHeadlessLines({
      isHeadless: (sessionId) => chat.isHeadless(sessionId),
      launchedHeadless: (sessionId) => chat.launchedHeadless(sessionId),
    });
    const startStepToolSession = startStepTool({
      workflows: () => workflows.all(),
      reportStep,
      lines: headlessLines,
    });

    // Touches the turn's list unless a plan is it.
    const touchListOf = (flow: SessionFlow) => {
      if (!planIsList(flow)) {
        turnWork.touchList(flow.sessionId);
      }
    };
    // Folds a ledger read; a live one touches the turn's list.
    const foldTaskRead = (
      sessionId: string,
      items: readonly ChecklistItem[],
      live: boolean,
    ) => {
      const flow = store.get(sessionId);
      if (flow === null) {
        return;
      }
      apply(sessionId, { type: 'tasksChanged', items, live }, 'observed');
      if (live) {
        touchListOf(flow);
      }
    };
    const intakeRun = intakeRunOf(services.processes);
    const taskLedger = createTaskLedgerWatch({
      run: intakeRun,
      files: services.files,
      paths: services.paths,
      timers: services.timers,
      log,
      taskLedgerOf: (sessionId) => store.get(sessionId)?.taskLedger ?? null,
      carrySinceOf: (sessionId) => {
        const runStart = store.get(sessionId)?.runStart ?? null;
        return runStart === null || runStart.written
          ? null
          : runStart.carrySince;
      },
      fold: (sessionId, items, live) => {
        if (!runWriter.writing(sessionId)) {
          foldTaskRead(sessionId, items, live);
        }
      },
    });
    const runWriter = createRunWriter({
      flowOf: (sessionId) => store.get(sessionId),
      startRun: (sessionId, label, carrySince) =>
        startRun(intakeRun, sessionId, label, carrySince),
      read: (sessionId) => taskLedger.read(sessionId),
      written: (sessionId, seq, items, listChanged) => {
        apply(sessionId, { type: 'runWritten', seq, items }, 'observed');
        const flow = store.get(sessionId);
        if (listChanged && flow !== null) {
          touchListOf(flow);
        }
      },
      log,
      isStopped: () => isStopped,
    });
    // Each open flow's ledger watch, by session id.
    const ledgerWatches = new Map<string, Disposable>();
    const closeLedgerWatch = (sessionId: string) => {
      ledgerWatches.get(sessionId)?.dispose();
      ledgerWatches.delete(sessionId);
    };
    // Folds `items` as a live ledger read; false for no flow or a stopped part.
    const foldTasks = (sessionId: string, items: readonly ChecklistItem[]) =>
      whenReady(() => {
        if (store.get(sessionId) === null) {
          return false;
        }
        foldTaskRead(sessionId, items, true);
        return true;
      }, false);
    if (api.drive !== null) {
      addDriveActions(api.drive, {
        reportStep,
        foldTasks,
        addSample: addSampleForDrive,
      });
    }
    chat.addInstructions(SESSION_NOTE);
    registerDemoSteps(services);

    // Contributes the tool again when the reportable stages change, so its
    // schema lists a stage a workflow added; with none left, no tool.
    let stepTool: Disposable | null = null;
    const contributeStepTool = () => {
      stepTool?.dispose();
      stepTool =
        reportedSteps(workflows.all()).length === 0
          ? null
          : sessions.contributeTools(
              [stepToolDefinition(workflows.all())],
              startStepToolSession,
              {
                mainAgentOnly: true,
                offline: { [SET_WORKFLOW_STEP_TOOL]: WORKFLOW_OFFLINE_ANSWER },
                turnRoles: { [SET_WORKFLOW_STEP_TOOL]: 'reports' },
              },
            );
    };
    const addWorkflow = (workflow: MainWorkflow): Disposable => {
      const stages = [...workflow.stages].toSorted((a, b) => a.order - b.order);
      const added = workflows.add({ ...workflow, stages });
      if (!stages.some((stage) => stage.reportedAs !== undefined)) {
        return added;
      }
      contributeStepTool();
      return {
        dispose() {
          callEach<() => void>(
            [() => added.dispose(), contributeStepTool],
            (step) => step(),
          );
        },
      };
    };

    const observe = (observer: WorkflowObserver): Disposable => {
      observers.push(observer);
      return {
        dispose() {
          const index = observers.indexOf(observer);
          if (index !== -1) {
            observers.splice(index, 1);
          }
        },
      };
    };

    addWorkflow(
      buildMainWorkflow(CHECKLIST_DECLARED, {
        planFold,
        paths: services.paths,
      }),
    );
    // A manager's list is its intake ledger: no edit gate, reminder or re-show.
    addWorkflow({
      ...buildMainWorkflow(MANAGER_DECLARED, {
        planFold,
        paths: services.paths,
      }),
      tracksChecklist: false,
    });
    contributions.onChanged('workflows', syncDeclared);
    contributions.onChanged('planFormat', syncDeclared);

    // The plan format of the declared workflow holding `flow`.
    const planFormatOf = (flow: SessionFlow) =>
      enabled.workflowOf(flow)?.planFormat ?? null;

    // Folds a plan signal, touching the turn's list.
    const applyPlanSignal = (
      sessionId: string,
      signal: WorkflowSignal,
      origin: SignalOrigin,
    ) => {
      const before = store.get(sessionId);
      apply(sessionId, signal, origin);
      const after = store.get(sessionId);
      if (
        signal.type === 'planChanged' &&
        before !== null &&
        after !== null &&
        planTasksMoved(before, after, planFormatOf(after))
      ) {
        turnWork.touchList(sessionId);
      }
    };

    // Whether the flow sits in a stage that a busy plan change reopens.
    const stageReopens = (flow: SessionFlow) =>
      enabled
        .workflowOf(flow)
        ?.decl.stages.find((held) => held.id === flow.stage)?.reopens === true;

    // Replaces fields of the session's flow with no fold, keeping the save
    // time.
    const setFlowFields = (sessionId: string, patch: Partial<SessionFlow>) => {
      const flow = store.get(sessionId);
      if (flow !== null) {
        store.putKeepingSavedAt({ ...flow, ...patch });
      }
    };
    const autoStart = createAutoStart({
      clock,
      timers: services.timers,
      log,
      flowOf: (sessionId) => store.get(sessionId),
      flows: () => store.all(),
      workflowOf: (flow) => enabled.workflowOf(flow),
      autoStart: () => api.settings().autoStart,
      setCountdownEndsAt: (sessionId, countdownEndsAt) =>
        setFlowFields(sessionId, { countdownEndsAt }),
      runAction: (sessionId, action) => actions.run(sessionId, action, null),
      sessionName: (flow) =>
        sessions.label(flow.sessionId) ?? services.paths.base(flow.projectDir),
      waitsForReview: (flow) => isDemoRunning() && reviewSpecOf(flow) !== null,
      isStopped: () => isStopped,
    });
    const launchLinks = new Set<LaunchLinkReader>();
    const addLaunchLink = (linkOf: LaunchLinkReader): Disposable => {
      launchLinks.add(linkOf);
      return {
        dispose() {
          launchLinks.delete(linkOf);
        },
      };
    };
    const launchLinkOf: LaunchLinkReader = (sessionId) => {
      for (const linkOf of launchLinks) {
        const link = linkOf(sessionId);
        if (link !== null) {
          return link;
        }
      }
      return null;
    };
    const actions = createDeclaredActions({
      chat,
      log,
      workflows: () => enabled.enabledWorkflows(),
      flowOf: (sessionId) => store.get(sessionId),
      signal: (sessionId, signal) => apply(sessionId, signal, 'live'),
      cancelCountdown: (sessionId) => autoStart.cancel(sessionId),
      launchLinkOf,
      reviewActed: (sessionId, callerSessionId) =>
        reviews.acted(sessionId, callerSessionId),
      isStopped: () => isStopped,
    });
    const reviews = createStageReviews({
      log,
      clock,
      flowOf: (sessionId) => store.get(sessionId),
      flows: () => store.all(),
      setReview: (sessionId, patch) => setFlowFields(sessionId, patch),
      setReviewNow: (sessionId, patch) => {
        const flow = store.get(sessionId);
        if (flow !== null) {
          store.put({ ...flow, ...patch });
        }
      },
      cancelCountdown: (sessionId) => autoStart.cancel(sessionId),
      specOf: reviewSpecOf,
      declOf: (flow) => {
        const workflow = enabled.workflowOf(flow);
        const stage = workflow?.decl.stages.find(
          (held) => held.id === flow.stage,
        );
        return workflow === null || stage === undefined
          ? null
          : { workflow, stage };
      },
      reviewerOf: (sessionId) => {
        const route = sessions.presenterOf(sessionId);
        return route !== null && route.reviews ? route.presentIn : null;
      },
      isDemoRunning,
      title: titleOf,
      mailbox,
      inOrder: (sessionId, run) => foldInOrder(sessionId, run),
      onReceipt: (listener) => events.on('mailbox.receipt', listener),
      onTurnStarted: (listener) =>
        events.on('chat.turnStarted', ({ sessionId, turn }) =>
          listener(sessionId, turn),
        ),
      runAction: (sessionId, shortId, callerSessionId) =>
        actions.run(sessionId, shortId, callerSessionId),
    });
    // A route's removal is its plugin stopping (managers stops before workflow at quit), not an unlink: it changes
    // no record. The next open, route change or demo end re-checks it, as does a declared-workflow sync once a route
    // answers for it. A real unlink comes as a `changed()`.
    sessions.onPresenterChanged(({ removed }) => {
      if (!removed) {
        void whenReady(() => reviews.reviewersChanged(), undefined);
      }
    });
    // The demo's end re-checks every reviewer the demo left alone, then arms
    // each countdown it held.
    let wasDemoRunning = isDemoRunning();
    demoRun.on((run) => {
      const isRunning = run?.running === true;
      const demoEnded = wasDemoRunning && !isRunning;
      wasDemoRunning = isRunning;
      if (demoEnded) {
        void whenReady(() => {
          reviews.reviewersChanged();
          autoStart.resume();
        }, undefined);
      }
    });
    // Runs one of the reviewer's commands on its target, the worker, for its
    // caller, the reviewer; a refusal throws for `run_command` to hand back.
    const runReviewCommand = async (
      command: string,
      run: CommandSessions,
      decide: (
        callerId: string,
        sessionId: string,
      ) => ReviewOutcome | Promise<ReviewOutcome>,
    ): Promise<void> => {
      const qualified = `${workflowManifest.id}.${command}`;
      const { targetSessionId, callerSessionId } = run;
      if (targetSessionId === undefined) {
        throw new Error(
          `Name the worker: run ${qualified} with session set to the worker's row id.`,
        );
      }
      if (callerSessionId === undefined) {
        throw new Error(
          `${qualified} runs from a manager's agent, through run_command.`,
        );
      }
      await ready;
      if (isStopped) {
        throw new Error('The workflow plugin stopped: nothing was decided.');
      }
      const outcome = await decide(callerSessionId, targetSessionId);
      if (!outcome.ok) {
        throw new Error(outcome.refusal);
      }
      log(outcome.text);
    };
    observe(autoStart);
    // Started once flows load, so its follow of every held flow sees them.
    let planCapability: PlanCapability | null = null;
    void ready.then(() => {
      if (isStopped) {
        return;
      }
      planCapability = startPlanCapability({
        git: services.git,
        files: services.files,
        paths: services.paths,
        log,
        homeDir: services.homeDir,
        appInstance: services.appInstance,
        sessions,
        signal: applyPlanSignal,
        flowOf: (sessionId) => store.get(sessionId),
        flows: () => store.all(),
        observe,
        ready,
        enabledWorkflows: () => enabled.enabledWorkflows(),
        onWorkflowsChanged: (listener) => enabled.onWorkflowsChanged(listener),
        workflowOf: (flow) => enabled.workflowOf(flow),
      });
    });
    api.channel.handle('runAction', ({ sessionId, action, callerSessionId }) =>
      ready.then(async () => {
        if (isStopped) {
          return;
        }
        await actions.run(sessionId, action, callerSessionId);
      }),
    );
    const checklistDeps: ChecklistHookDeps = {
      ready,
      flowOf: (sessionId) => store.get(sessionId),
      workflowOf: (flow) => enabled.workflowOf(flow),
      // The claimed run's workflow, else the Checklist flow's.
      trackingWorkflowOf: (flow) => workflowOf(flow) ?? null,
      baseWorkflowOf: (flow) =>
        workflows.all().find((held) => held.id === flow.base?.workflow) ?? null,
      runFinished: (flow) => stageFinishes(flow),
      planFormatOf,
      reminderDue: (sessionId) => turnWork.reminderDue(sessionId),
      formOpen: (sessionId) => forms.hasOpenForm(sessionId),
      // A check inside a run write reads the new run.
      refreshTasks: async (sessionId) => {
        await runWriter.settled(sessionId);
        await taskLedger.refresh(sessionId);
      },
      tasksReadable: (sessionId) => taskLedger.readable(sessionId),
    };
    sessions.addHookHandler(
      CHECKLIST_HOOK,
      checklistHookHandler(checklistDeps),
    );
    // The approval stop check, with the live agent events that clear its marks.
    const approvalStop = createApprovalStop({
      formOpen: (sessionId) => forms.hasOpenForm(sessionId),
      roleOf: (appTool) => sessions.turnRoleOf(appTool),
    });
    sessions.addHookHandler(APPROVAL_STOP_HOOK, approvalStop.handler);
    events.on('chat.agentEvent', ({ sessionId, event, replayed }) => {
      if (!replayed) {
        approvalStop.note(sessionId, event);
      }
    });
    const forgetApprovalStop = ({ sessionId }: { sessionId: string }) =>
      approvalStop.forget(sessionId);
    events.on('sessions.closed', forgetApprovalStop);
    events.on('sessions.ended', forgetApprovalStop);
    events.on('chat.sessionClosed', forgetApprovalStop);
    events.on('chat.sessionCleared', forgetApprovalStop);
    // The stale-list gate, with the live writes it reads and its streak resets.
    const staleListGate = createStaleListGate({
      checklist: (sessionId) =>
        checklistReplyOf(checklistDeps, sessionId, 'stop'),
      flowOf: (sessionId) => store.get(sessionId),
      stageFinishes,
      pendingResumedWork: (sessionId) => resumedWorkWaits(sessionId),
      didWork: (sessionId) => turnWork.didWork(sessionId),
      formOpen: (sessionId) => forms.hasOpenForm(sessionId),
      inWorkFolder: (sessionId, path) => {
        const flow = store.get(sessionId);
        return (
          flow !== null &&
          isInWorkFolder(
            path,
            flow.projectDir,
            chat.workFolders(sessionId),
            services.paths,
          )
        );
      },
    });
    sessions.addHookHandler(STALE_LIST_GATE_HOOK, staleListGate.handler);
    events.on('chat.agentEvent', ({ sessionId, event, replayed }) => {
      if (!replayed) {
        staleListGate.note(sessionId, event);
      }
    });
    events.on('chat.turnFinished', ({ sessionId }) =>
      staleListGate.turnFinished(sessionId),
    );
    const forgetStaleListGate = ({ sessionId }: { sessionId: string }) =>
      staleListGate.forget(sessionId);
    events.on('sessions.closed', forgetStaleListGate);
    events.on('sessions.ended', forgetStaleListGate);
    events.on('chat.sessionClosed', forgetStaleListGate);
    events.on('chat.sessionCleared', forgetStaleListGate);
    api.layouts.register({ layoutTypes });
    api.onSettingsChanged(() => {
      void ready.then(() => {
        if (isStopped) {
          return;
        }
        log(autoStartSettingsLine(api.settings().autoStart));
        syncDeclared();
        autoStart.settingsChanged();
      });
    });

    const openFlow = (
      sessionId: string,
      hostSessionId: string,
      projectDir: string,
    ) => {
      const flow = store.open(sessionId, hostSessionId, projectDir);
      ledgerWatches.set(sessionId, taskLedger.watch(sessionId));
      runWriter.write(sessionId);
      tellObservers((observer) => observer.opened(flow));
      const base = bases.get(sessionId);
      if (base !== undefined) {
        apply(sessionId, { type: 'baseSet', base }, 'observed');
      }
      const opened = store.get(sessionId);
      if (opened !== null) {
        reviews.opened(opened);
      }
    };

    // Folds at once into an open flow; a flow that opens later takes it from
    // `bases`.
    const setBase = (sessionId: string, base: FlowBase | null) => {
      if (base === null) {
        bases.delete(sessionId);
      } else {
        bases.set(sessionId, base);
      }
      apply(sessionId, { type: 'baseSet', base }, 'observed');
    };

    // A start while chat runs hears no `sessionOpened` for the rows it already
    // holds, so each row chat holds under a registered harness's profile opens here
    // under its row's host id, as that event would have opened it. A row an
    // event opened first is left, and a demo row opens no flow.
    const openRowsAlreadyOpen = () => {
      const profileNames = new Set(
        registeredProfiles(harnesses.all()).map(({ name }) => name),
      );
      for (const [sessionId, info] of chatSessions.all()) {
        const row = rows.get(sessionId);
        const hostSessionId = row?.hostSessionId ?? null;
        const projectDir = row?.projectDir ?? null;
        if (hostSessionId === null || projectDir === null) {
          continue;
        }
        const isHeld = store.hostIdOf(sessionId) !== null;
        const isDemo = info.harness === DEMO_HARNESS_ID;
        if (isHeld || isDemo || !profileNames.has(info.profile)) {
          continue;
        }
        openFlow(sessionId, hostSessionId, projectDir);
        // A row still attaching has no pid, and its replay tells its own turn
        // end. A process restarted since the cut has ended no turn, so its rest
        // says nothing of the cut one.
        const isHeldAtRest =
          info.endedTurn &&
          info.running &&
          info.pid !== null &&
          info.activity === 'idle' &&
          info.background === 0;
        if (store.get(sessionId)?.turnCut === true && isHeldAtRest) {
          apply(sessionId, { type: 'turnEnded' }, 'replay');
        }
      }
    };

    // Chat's open carries the host id and folder: a session chat adopts across
    // its own restart fires no `sessions.connected`. A row already held under
    // that host id is left, and an ephemeral (demo) session opens no flow.
    events.on(
      'chat.sessionOpened',
      ({ sessionId, hostSessionId, projectDir, ephemeral }) => {
        if (ephemeral === true) {
          return;
        }
        void whenReady(() => {
          if (store.hostIdOf(sessionId) === hostSessionId) {
            return;
          }
          openFlow(sessionId, hostSessionId, projectDir);
        }, undefined);
      },
    );
    // Per session, the folds behind a turn end still waiting on its plan read;
    // a later agent event or clear of the session folds after them.
    const foldsWaiting = new Map<string, Promise<void>>();
    const waitBehind = (sessionId: string, folding: Promise<void>) => {
      const folded = folding.catch((error: unknown) => {
        log(`fold of ${sessionId} not applied: ${errorText(error)}`);
      });
      foldsWaiting.set(sessionId, folded);
      void folded.then(() => {
        if (foldsWaiting.get(sessionId) === folded) {
          foldsWaiting.delete(sessionId);
        }
      });
    };
    // Runs `fold` once the session's waiting folds settle, at once with none,
    // and not after a stop; a wait `fold` returns holds the session's later
    // folds behind it.
    const foldInOrder = (
      sessionId: string,
      fold: () => Promise<void> | null,
    ) => {
      const waiting = foldsWaiting.get(sessionId);
      const folding =
        waiting === undefined
          ? fold()
          : waiting.then(() => (isStopped ? undefined : (fold() ?? undefined)));
      if (folding !== null) {
        waitBehind(sessionId, folding);
      }
    };
    // Live turns started on a finishing stage with no resumed work folded yet.
    const turnsStartedFinished = new Map<
      string,
      { planReadStarted: boolean; planReadAfterWrite: boolean }
    >();
    events.on('sessions.hostSessionChanged', ({ id, info, carried }) => {
      const hostSessionId = info.sessionId;
      void whenReady(
        () =>
          foldInOrder(id, () => {
            if (carried === true) {
              const { restoredReloadsDue } =
                hostSessionId === null
                  ? { restoredReloadsDue: null }
                  : store.carry(id, hostSessionId);
              runMeter.carried(id);
              apply(id, { type: 'carried', restoredReloadsDue }, 'live');
              return null;
            }
            if (hostSessionId !== null) {
              store.rekey(id, hostSessionId);
            }
            turnWork.forget(id);
            turnsStartedFinished.delete(id);
            runMeter.cleared(id);
            apply(id, { type: 'cleared' }, 'live');
            return null;
          }),
        undefined,
      );
    });
    // Heard after `sessions.hostSessionChanged`; `sessionId` is the flow's key.
    events.on('chat.sessionCleared', ({ sessionId }) => {
      void whenReady(
        () =>
          foldInOrder(sessionId, () => {
            turnWork.forget(sessionId);
            turnsStartedFinished.delete(sessionId);
            apply(
              sessionId,
              { type: 'conversationCleared', at: clock.now() },
              'live',
            );
            return null;
          }),
        undefined,
      );
    });
    events.on('chat.turnLost', ({ sessionId, hostSessionId, finished }) => {
      void whenReady(
        () =>
          foldInOrder(sessionId, () => {
            const flow = store.get(sessionId);
            const isLostRevision = flow?.review?.state === 'revising';
            const endsTheTurn = finished || isLostRevision;
            const isOfThisHost = store.hostIdOf(sessionId) === hostSessionId;
            if (flow === null || !isOfThisHost) {
              return null;
            }
            if (!endsTheTurn) {
              apply(sessionId, { type: 'turnCut' }, 'replay');
              return null;
            }
            for (const agentId of flow.runningSubagents) {
              apply(sessionId, { type: 'subagentFinished', agentId }, 'replay');
            }
            apply(sessionId, { type: 'turnEnded' }, 'replay');
            return null;
          }),
        undefined,
      );
    });
    events.on('sessions.ended', ({ sessionId }) => {
      void whenReady(() => {
        turnWork.forget(sessionId);
        turnsStartedFinished.delete(sessionId);
        runMeter.forget(sessionId);
        bases.delete(sessionId);
        closeLedgerWatch(sessionId);
        tellObservers((observer) => observer.closed(sessionId));
        store.drop(sessionId);
      }, undefined);
    });
    // Notes a live turn that starts on a finishing stage; its end drops it.
    const noteTurnStart = (sessionId: string, signal: WorkflowSignal) => {
      const flow = store.get(sessionId);
      const startsFinished =
        signal.type === 'turnStarted' && flow !== null && stageFinishes(flow);
      if (startsFinished) {
        turnsStartedFinished.set(sessionId, {
          planReadStarted: false,
          planReadAfterWrite: false,
        });
      } else if (signal.type === 'turnStarted' || signal.type === 'turnEnded') {
        turnsStartedFinished.delete(sessionId);
      }
    };

    const didResumeWork = (sessionId: string, flow: SessionFlow) =>
      turnWork.didResumeWork(sessionId) || wroteInTurn(flow);

    // Whether a live turn started on a finishing stage did work whose
    // `workResumed` has not folded yet.
    const resumedWorkWaits = (sessionId: string) => {
      const flow = store.get(sessionId);
      return (
        flow !== null &&
        turnsStartedFinished.has(sessionId) &&
        didResumeWork(sessionId, flow)
      );
    };

    // Folds `workResumed` at a turn's first work on a finishing stage.
    const foldResumedWork = (
      sessionId: string,
      at: number,
      turnEnds: boolean,
    ) => {
      const flow = store.get(sessionId);
      const resumedTurn = turnsStartedFinished.get(sessionId);
      if (flow === null || resumedTurn === undefined) {
        return;
      }
      if (!didResumeWork(sessionId, flow)) {
        return;
      }
      const waitsForThePlanRead =
        stageReopens(flow) && !turnEnds && !resumedTurn.planReadAfterWrite;
      if (waitsForThePlanRead) {
        return;
      }
      turnsStartedFinished.delete(sessionId);
      if (stageFinishes(flow)) {
        apply(
          sessionId,
          { type: 'workResumed', at: flow.turnStartedAt ?? at },
          'live',
        );
      }
    };

    // At the first kept write of a live turn started on a finishing stage,
    // reads the plan again: only a read started after the write lets its
    // resumed work fold before the turn end.
    const readPlanAfterWrite = (sessionId: string) => {
      const resumedTurn = turnsStartedFinished.get(sessionId);
      const flow = store.get(sessionId);
      const startsThePlanRead =
        resumedTurn !== undefined &&
        !resumedTurn.planReadStarted &&
        flow !== null &&
        wroteInTurn(flow);
      const reading = startsThePlanRead
        ? (planCapability?.readPlanNow(sessionId) ?? null)
        : null;
      if (resumedTurn === undefined || reading === null) {
        return;
      }
      resumedTurn.planReadStarted = true;
      void reading.then(() => {
        if (isStopped || turnsStartedFinished.get(sessionId) !== resumedTurn) {
          return;
        }
        resumedTurn.planReadAfterWrite = true;
        foldResumedWork(sessionId, clock.now(), false);
      });
    };

    // Folds one signal of an agent event; a turn end also marks unclaimed work
    // and tells the turn-end listeners.
    const foldAgentSignal = (
      sessionId: string,
      signal: WorkflowSignal,
      at: number,
      replayed: boolean,
    ) => {
      if (replayed) {
        applyReplayed(sessionId, signal, at);
      } else {
        apply(sessionId, signal, 'live');
        noteTurnStart(sessionId, signal);
        if (signal.type === 'fileWritten') {
          readPlanAfterWrite(sessionId);
        }
      }
      if (signal.type === 'turnEnded') {
        if (!replayed) {
          applyUnclaimedWork(sessionId);
        }
        for (const listener of turnEndedListeners) {
          listener(sessionId);
        }
      }
    };

    // The wait-limit timers still pending, which a stop clears so none logs after it.
    const planReadLimits = new Set<ReturnType<typeof services.timers.set>>();

    // Resolves once `planRead` settles, or after `PLAN_READ_WAIT_MS`, logged.
    const planReadOrWaitLimit = (sessionId: string, planRead: Promise<void>) =>
      new Promise<void>((resolve) => {
        const limit = services.timers.set(() => {
          planReadLimits.delete(limit);
          log(
            `plan read for ${titleOf(sessionId)} still running after ${PLAN_READ_WAIT_MS / 1000}s: turn end folds without it`,
          );
          resolve();
        }, PLAN_READ_WAIT_MS);
        planReadLimits.add(limit);
        void planRead.then(() => {
          planReadLimits.delete(limit);
          services.timers.clear(limit);
          resolve();
        });
      });

    // Folds the agent event's signals in order, a live event's resumed work
    // last and a live turn end's first. A live turn end waits for the plan
    // watch's read of the plan its flow follows, within the wait limit, then
    // folds with the signals after it: returns that wait, else null once all
    // folded. A read that fails is logged by the plan watch, and the turn end
    // still folds; a read past the limit signals its plan when it lands.
    const foldAgentEvent = ({
      sessionId,
      hostSessionId,
      event,
      replayed,
    }: ChatMainEvents['agentEvent']): Promise<void> | null => {
      const flow = store.get(sessionId);
      if (isStopped || flow === null) {
        return null;
      }
      runMeter.note(sessionId, event);
      if (replayed) {
        tellObservers((observer) => observer.replaying(sessionId));
      } else {
        turnWork.note(sessionId, event);
      }
      const fromCurrentHost = store.hostIdOf(sessionId) === hostSessionId;
      const signals = signalOf(
        event,
        flow,
        fromCurrentHost,
        services.paths,
        event.type === 'fileWritten' ? chat.workFolders(sessionId) : [],
      );
      for (const [index, signal] of signals.entries()) {
        const endsALiveTurn = signal.type === 'turnEnded' && !replayed;
        const planRead = endsALiveTurn
          ? (planCapability?.readPlanBeforeTurnEnd(sessionId) ?? null)
          : null;
        if (planRead !== null) {
          return planReadOrWaitLimit(sessionId, planRead).then(() => {
            if (isStopped || store.get(sessionId) === null) {
              return;
            }
            foldResumedWork(sessionId, event.at, true);
            for (const rest of signals.slice(index)) {
              foldAgentSignal(sessionId, rest, event.at, replayed);
            }
          });
        }
        if (endsALiveTurn) {
          foldResumedWork(sessionId, event.at, true);
        }
        foldAgentSignal(sessionId, signal, event.at, replayed);
      }
      if (!replayed) {
        foldResumedWork(sessionId, event.at, false);
      }
      const isLiveTurnStart = event.type === 'turnStarted' && !replayed;
      if (isLiveTurnStart && fromCurrentHost) {
        store.dropCopies(sessionId);
      }
      return null;
    };

    events.on('chat.agentEvent', (heard) => {
      void whenReady(
        () => foldInOrder(heard.sessionId, () => foldAgentEvent(heard)),
        undefined,
      );
    });

    // The tool session a self-test call stands for, under the flow's host id.
    const selfTestToolSession = (sessionId: string) => ({
      id: sessionId,
      info: {
        sessionId: store.hostIdOf(sessionId),
        projectDir: null,
        harness: null,
        rowId: null,
      },
    });
    const selfTestHooks: WorkflowSelfTestHooks = {
      forgetFlows(projectDir) {
        for (const sessionId of store.forgetFlows(projectDir)) {
          turnWork.forget(sessionId);
          runMeter.forget(sessionId);
          bases.delete(sessionId);
          closeLedgerWatch(sessionId);
          tellObservers((observer) => observer.closed(sessionId));
        }
      },
      callStepTool(sessionId, step) {
        void startStepToolSession(selfTestToolSession(sessionId)).call(
          SET_WORKFLOW_STEP_TOOL,
          { step },
          { toolUseId: null, signal: new AbortController().signal },
        );
      },
      foldTasks(sessionId, items) {
        void foldTasks(sessionId, items);
      },
      onMainTurnEnded(listener) {
        const registered = (sessionId: string) => listener(sessionId);
        turnEndedListeners.add(registered);
        return { dispose: () => turnEndedListeners.delete(registered) };
      },
      addDeclared(workflow) {
        addedDeclared.push(workflow);
        syncDeclared();
        return {
          dispose() {
            const index = addedDeclared.indexOf(workflow);
            if (index !== -1) {
              addedDeclared.splice(index, 1);
              syncDeclared();
            }
          },
        };
      },
      addSample: (id) => selfTestHooks.addDeclared(sampleDeclared(id)),
    };
    // Enables the sample `id` for the rest of the run, once however often it
    // is called; `shadowed` when the enabled declaration of its id is a
    // contributed one, not an added one.
    function addSampleForDrive(id: SampleWorkflowId): {
      workflow: string;
      shadowed: boolean;
    } {
      const sample = sampleDeclared(id);
      const isAdded = addedDeclared.some((entry) => entry.id === sample.id);
      if (!isAdded) {
        selfTestHooks.addDeclared(sample);
      }
      const shadowed = enabled
        .enabledWorkflows()
        .some(
          (entry) => entry.id === sample.id && !addedDeclared.includes(entry),
        );
      return { workflow: sample.id, shadowed };
    }
    if (services.selfTest !== null) {
      const selfTest = services.selfTest;
      const deps = {
        homeDir: services.homeDir,
        files: services.files,
        paths: services.paths,
        chat,
        sessions,
        harnesses: services.agentHarnesses,
        hooks: selfTestHooks,
      };
      selfTest.run(
        sampleBuildSelfTestScript({
          ...deps,
          planRunsFolder: services.paths.join(
            appEndpointDir(
              services.paths,
              services.homeDir,
              services.appInstance.id,
            ),
            PLAN_RUNS_FOLDER,
          ),
        }),
      );
      selfTest.run(sampleSpikeSelfTestScript(deps));
    }
    return {
      commands: {
        approveReview: (run) =>
          runReviewCommand('approveReview', run, (callerId, sessionId) =>
            reviews.approve(
              callerId,
              sessionId,
              run.arg === '' ? null : run.arg,
            ),
          ),
        sendBackReview: (run) =>
          runReviewCommand('sendBackReview', run, (callerId, sessionId) =>
            reviews.sendBack(callerId, sessionId, run.arg),
          ),
        handReviewToUser: (run) =>
          runReviewCommand('handReviewToUser', run, (callerId, sessionId) =>
            reviews.handToUser(callerId, sessionId),
          ),
      },
      ready() {
        void whenReady(openRowsAlreadyOpen, undefined);
      },
      dispose: () => {
        isStopped = true;
        for (const limit of planReadLimits) {
          services.timers.clear(limit);
        }
        planReadLimits.clear();
        autoStart.stop();
        planCapability?.dispose();
        // oxlint-disable-next-line unicorn/no-useless-spread -- a snapshot: the body changes the collection while the loop runs
        for (const sessionId of [...ledgerWatches.keys()]) {
          closeLedgerWatch(sessionId);
        }
        return store.flushed();
      },
      exports: (consumer): WorkflowMainExports => ({
        signal: (sessionId, signal, origin) => apply(sessionId, signal, origin),
        flowOf: (sessionId) => store.get(sessionId),
        flows: () => store.all(),
        reviewerAtTurnEnd,
        hasOpenWork: (sessionId) => hasOpenWork(checklistDeps, sessionId),
        setBase,
        stageFinishes,
        ready,
        holdFoldsUntil: (until) => {
          holds.push(until);
        },
        addWorkflow: (workflow) => consumer.track(addWorkflow(workflow)),
        addLaunchLink: (linkOf) => consumer.track(addLaunchLink(linkOf)),
        observe: (observer) => consumer.track(observe(observer)),
        layoutTypes,
        selfTestHooks: services.selfTest === null ? null : selfTestHooks,
      }),
    };
  },
};

// Whether the main agent wrote a file in the flow's current turn.
function wroteInTurn(flow: SessionFlow): boolean {
  return flow.turnFacts.some((fact) => fact.type === 'fileWritten');
}
