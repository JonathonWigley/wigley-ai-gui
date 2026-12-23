import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommandSessions } from '../../../contracts/commands';
import type {
  ListPicker,
  ListPickerRequest,
} from '../../../contracts/list-picker';
import {
  asFake,
  type FakeElement,
  findAll,
  installFakeDom,
} from '../../../shared/page/test-dom';
import {
  fakeDependency,
  noCounts,
  startPagePart,
} from '../../../shared/plugin-part-harness.test-support';
import { chatRow } from '../../agent-form-fakes.test-support';
import {
  type AppSlashCommand,
  type ChatPageExports,
  type ChatSidePart,
  chatControlsSlot,
  chatPageKey,
  chatSessionSlot,
} from '../../chat/contract';
import { formsHeldSlot } from '../../forms/contract';
import { type MailView, mailboxViewsSlot } from '../../mailbox/contract';
import {
  NEEDS_YOU_ACTIVITY,
  type RowActivity,
  type RowTag,
  type SessionPart,
  type SessionsPageExports,
  type SidebarSection,
  sessionsActivitySlot,
  sessionsPageKey,
  sessionsRowsSlot,
} from '../../sessions/contract';
import { sessionRow } from '../../sessions/contract.test-support';
import { usageSnapshotSlot } from '../../usage/contract';
import {
  type WorkflowPageExports,
  workflowPageKey,
} from '../../workflow/contract';
import {
  EMPTY_MANAGERS_STATE,
  type Initiative,
  type InitiativeWaits,
  type ManagersState,
  managersDomainPendingSlot,
  managersDomainsSlot,
  managersInitiativesSlot,
  managersStateSlot,
} from '../contract';
import { intakeOpen } from '../contract.test-support';
import { managersPagePart } from './start';

// The literal the part marks a worker with while its form waits on the manager.
const AT_MANAGER_ACTIVITY: RowActivity = {
  word: 'at manager',
  tone: 'idle',
  rank: 25,
};
const ANSWERS_TAG: RowTag = { text: 'Answers forms', tone: 'accent-outline' };
const DOMAIN_PENDING_TAG: RowTag = {
  text: 'Domain: none yet',
  tone: 'warning',
};

// Each row's user title.
const TITLES: Record<string, string> = {
  m1: 'Docs',
  m2: 'Alpha',
  w1: 'Fix login',
  w2: 'Gone boss work',
  p1: 'Plain',
};

function titledRow(sessionId: string) {
  return sessionRow(sessionId, {
    titles: {
      user: TITLES[sessionId] ?? null,
      agent: null,
      firstMessage: null,
    },
  });
}

const MANAGER_ENTRY = { answersForms: false };

// Initiative `managers/<name>`, its request `ask <name>`, with `fields` over it.
function initiative(
  name: string,
  state: Initiative['state'],
  owner: string | null = null,
  waits: readonly InitiativeWaits[] = [],
  fields: Partial<Initiative> = {},
): Initiative {
  return {
    id: `managers/${name}`,
    text: `ask ${name}`,
    title: null,
    state,
    open: intakeOpen(state),
    owner,
    waits,
    updated: '2026-12-02T10:00:00Z',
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
    ...fields,
  };
}

const REVIEW: readonly InitiativeWaits[] = [{ kind: 'review', text: null }];

// Manager `m1` with worker `w1`.
const LINKED: ManagersState = {
  managers: { m1: { answersForms: false } },
  workers: { w1: 'm1' },
  ended: {},
};

// The part on the harness over a fake sessions that records each section added, each row tag and activity by
// `<row>|<source>`, each row part by id, and answers `rowInFocus` with `focus`; a fake chat that records each side part
// by id and each header tag by `<session>|<source>`; a fake picker that records each request opened. `invoke` answers
// main's channel, each call recorded in `invoked`.
function startOnHarness(
  invoke: (method: string, ...args: unknown[]) => Promise<unknown> = () =>
    Promise.resolve(),
) {
  const sections: SidebarSection[] = [];
  const tags = new Map<string, RowTag | null>();
  const headerTags = new Map<string, RowTag | null>();
  const activities = new Map<string, RowActivity | null>();
  const parts = new Map<string, SessionPart>();
  const sideParts = new Map<string, ChatSidePart>();
  const messageTools = new Set<string>();
  const slashCommands = new Map<string, AppSlashCommand>();
  const opened: ListPickerRequest<unknown>[] = [];
  const invoked: unknown[][] = [];
  const fake = { focus: null as string | null, profile: 'p' as string | null };
  const tagOrders: string[][] = [];
  const picker = {
    open: (request: ListPickerRequest<unknown>) => opened.push(request),
  } as unknown as ListPicker;
  const harness = startPagePart(managersPagePart, {
    invoke: (method, ...args) => {
      invoked.push([method, ...args]);
      return invoke(method, ...args);
    },
    services: { picker: { create: () => picker } },
    dependencies: [
      fakeDependency(
        sessionsPageKey,
        (consumer) =>
          ({
            addSection(section: SidebarSection) {
              sections.push(section);
              return consumer.track({ dispose() {} });
            },
            addRowPart(part: SessionPart) {
              parts.set(part.id, part);
              return consumer.track({ dispose() {} });
            },
            setRowTag(sessionId: string, sourceId: string, tag: RowTag | null) {
              tags.set(`${sessionId}|${sourceId}`, tag);
            },
            orderRowTags(sourceIds: readonly string[]) {
              tagOrders.push([...sourceIds]);
            },
            setActivity(
              sessionId: string,
              sourceId: string,
              activity: RowActivity | null,
            ) {
              activities.set(`${sessionId}|${sourceId}`, activity);
            },
            rowInFocus: () => fake.focus,
            showOnly: () => consumer.track({ dispose() {} }),
            activate: () => undefined,
            drawSlimParts: () => ({ dispose() {} }),
          }) as unknown as SessionsPageExports,
      ),
      fakeDependency(
        chatPageKey,
        (consumer) =>
          ({
            addSidePart(part: ChatSidePart) {
              sideParts.set(part.id, part);
              return consumer.track({ dispose() {} });
            },
            showHubForNow: () => consumer.track({ dispose() {} }),
            addSlashCommand(command: AppSlashCommand) {
              slashCommands.set(command.name, command);
              return consumer.track({ dispose() {} });
            },
            addMessageTool(toolName: string) {
              messageTools.add(toolName);
              return consumer.track({
                dispose() {
                  messageTools.delete(toolName);
                },
              });
            },
            setHeaderTag(
              sessionId: string,
              sourceId: string,
              tag: RowTag | null,
            ) {
              headerTags.set(`${sessionId}|${sourceId}`, tag);
            },
            rowProfileName: () => fake.profile,
          }) as unknown as ChatPageExports,
      ),
      fakeDependency(
        workflowPageKey,
        (consumer) =>
          ({
            showSample: () => consumer.track({ dispose() {} }),
          }) as unknown as WorkflowPageExports,
      ),
    ],
  });
  const rows = harness.state.publish(sessionsRowsSlot);
  const state = harness.state.publish(managersStateSlot);
  const held = harness.state.publish(formsHeldSlot);
  const chatSessions = harness.state.publish(chatSessionSlot);
  const mailViews = harness.state.publish(mailboxViewsSlot);
  const controls = harness.state.publish(chatControlsSlot);
  const usage = harness.state.publish(usageSnapshotSlot);
  const initiatives = harness.state.publish(managersInitiativesSlot);
  const domains = harness.state.publish(managersDomainsSlot);
  const domainPending = harness.state.publish(managersDomainPendingSlot);
  const activitySlot = harness.state.publish(sessionsActivitySlot);
  return {
    harness,
    activitySlot,
    sections,
    sideParts,
    messageTools,
    slashCommands,
    initiatives,
    domains,
    domainPending,
    tags,
    tagOrders,
    headerTags,
    activities,
    parts,
    opened,
    invoked,
    fake,
    rows,
    held,
    chatSessions,
    mailViews,
    controls,
    usage,
    setRows: (rowIds: readonly string[]) => {
      for (const rowId of rowIds) {
        rows.set(rowId, titledRow(rowId));
      }
    },
    setState: (next: ManagersState) => state.set(next),
    lastSection: () => {
      const last = sections.at(-1);
      if (last === undefined) {
        throw new Error('managers added no section');
      }
      return last;
    },
    lines: () =>
      harness.logs
        .filter(({ source }) => source === 'managers')
        .map(({ message }) => message),
  };
}

type Test = ReturnType<typeof startOnHarness>;

// `LINKED` with `m1`'s answers switch on.
const ANSWERING: ManagersState = {
  ...LINKED,
  managers: { m1: { answersForms: true } },
};

// A step that publishes `managers.state`.
const setState = (next: ManagersState) => (test: Test) => test.setState(next);

// A step that publishes `managers.domainPending`.
const setPending = (rows: readonly string[]) => (test: Test) =>
  test.domainPending.set(rows);

// A step that publishes the row's `managers.domains` key.
const setDomains = (rowId: string, names: readonly string[]) => (test: Test) =>
  test.domains.set(rowId, names);

// A row's Messages view with `held` messages waiting on its stop hold, null for no hold.
function mailView(held: number | null): MailView {
  return { mail: [], held, replies: {} };
}

// `w1`'s chat session with its clock at `activeTime`.
function publishClock(
  test: Test,
  activeTime: { totalMs: number; since: number | null },
) {
  test.chatSessions.set('w1', { ...chatRow('w1', true), activeTime });
}

// The line the section's `nestedLine` builds on `rowId`, in a fresh wrapper.
function buildLine(test: Test, rowId: string): HTMLElement {
  const line = test.lastSection().nestedLine;
  if (line === undefined) {
    throw new Error('the section has no nested line');
  }
  const wrapper = document.createElement('div');
  line.build(wrapper, rowId);
  return wrapper;
}

// The hub's Initiatives section built for `sessionId` in a fresh frame.
function buildHub(test: Test, sessionId: string): FakeElement {
  const part = test.sideParts.get('managers.initiatives');
  if (part === undefined) {
    throw new Error('managers added no Initiatives section');
  }
  const parent = document.createElement('div');
  part.build(parent, sessionId, { setSummary: () => undefined });
  return asFake(parent);
}

function foldedTexts(frame: FakeElement): string[] {
  return findAll(frame, 'managers-initiative-folded').map(
    (item) => item.textContent,
  );
}

describe('managersPagePart', () => {
  beforeEach(() => {
    installFakeDom(vi.stubGlobal);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('stop_LeavesNoLiveRegistration', async () => {
    const test = startOnHarness();
    test.setRows(['m1', 'w1']);
    test.setState({
      ...LINKED,
      managers: { m1: { answersForms: true } },
    });
    test.held.set('w1', [
      {
        roundId: 'r1',
        presentIn: 'm1',
        stop: 'before-user',
        heading: 'Pick a name',
        handedOffTurn: null,
      },
    ]);
    publishClock(test, { totalMs: 0, since: 0 });
    test.domainPending.set(['m1']);
    buildLine(test, 'w1');
    const before = {
      answers: test.headerTags.get('m1|managers.answers'),
      domain: test.headerTags.get('m1|managers.domain'),
      atManager: test.activities.get('w1|managers'),
    };

    await test.harness.stop();

    expect({
      before,
      after: {
        answers: test.headerTags.get('m1|managers.answers'),
        domain: test.headerTags.get('m1|managers.domain'),
        atManager: test.activities.get('w1|managers'),
      },
      counts: test.harness.counts(),
    }).toEqual({
      before: {
        answers: ANSWERS_TAG,
        domain: DOMAIN_PENDING_TAG,
        atManager: AT_MANAGER_ACTIVITY,
      },
      after: { answers: null, domain: null, atManager: null },
      counts: noCounts,
    });
  });

  // Breaks if a manager's tell_user call stops drawing as its message in chat, or the registration outlives the page.
  it('messageTool_RegistersTellUserAndLeavesOnStop', async () => {
    const test = startOnHarness();
    const started = [...test.messageTools];

    await test.harness.stop();

    expect({ started, stopped: [...test.messageTools] }).toEqual({
      started: ['mcp__plugin_auri_auri__tell_user'],
      stopped: [],
    });
  });

  // Breaks if Tab on `/rest` in a manager row picks chat's one-row /restart over /restart-all (the user restarted only
  // the manager they typed in), or /restart-all leads in a row that is no manager.
  it('restartAll_LeadsTheCompletionOnlyInManagerRows', () => {
    const test = startOnHarness();
    test.setRows(['m1', 'w1', 'p1']);
    test.setState(LINKED);
    const restartAll = test.slashCommands.get('restart-all');

    expect(
      ['m1', 'w1', 'p1'].map((rowId) => restartAll?.leadsIn?.(rowId)),
    ).toEqual([true, false, false]);
  });

  // Breaks if the page adds a part that draws on a plain row or a slim worker row, or a second part onto the card.
  it('rowParts_OnlyTheCardLine_BriefOnly', () => {
    const test = startOnHarness();
    test.setRows(['m1', 'w1', 'p1']);
    test.setState(LINKED);
    const wrapper = document.createElement('div');

    const part = test.parts.get('managers.cardLine');
    part?.build(wrapper, 'p1');

    expect({
      ids: [...test.parts.keys()],
      slim: part?.slimBuild,
      plain: wrapper.textContent,
    }).toEqual({ ids: ['managers.cardLine'], slim: undefined, plain: '' });
  });

  // Breaks if a card tag misses a slot it is drawn from, stays after its cause ends, says Needs you twice beside the
  // row's own label, lands on a worker, or stays on a row that is no manager now.
  it('cardTags_FollowTheManager', () => {
    const test = startOnHarness();
    test.setRows(['m1', 'w1']);
    test.setState(LINKED);
    const tagsOf = (rowId: string) =>
      [...test.tags]
        .filter(([key, tag]) => key.startsWith(`${rowId}|`) && tag !== null)
        .map(([, tag]) => tag?.text);
    const seen: Record<string, (string | undefined)[]> = {};

    test.chatSessions.set('m1', { ...chatRow('m1', false), headless: true });
    seen.session = tagsOf('m1');
    test.chatSessions.set('m1', chatRow('m1', false));
    test.mailViews.set('m1', mailView(0));
    seen.held = tagsOf('m1');
    test.mailViews.set('m1', mailView(null));
    test.initiatives.set('m1', [initiative('1', 'new', null, REVIEW)]);
    seen.asks = tagsOf('m1');
    test.activitySlot.set('m1', [
      { sourceId: 'chat', activity: NEEDS_YOU_ACTIVITY },
    ]);
    seen.ownLabel = tagsOf('m1');
    test.activitySlot.set('m1', [
      {
        sourceId: 'chat',
        activity: { word: 'error', tone: 'error', rank: 30 },
      },
    ]);
    seen.error = tagsOf('m1');
    seen.worker = tagsOf('w1');
    test.setState(EMPTY_MANAGERS_STATE);
    seen.gone = tagsOf('m1');

    expect({
      order: test.tagOrders,
      seen,
      needsYou: test.tags.get('m1|managers.needsYou') ?? null,
      logged: test.lines().filter((line) => line.startsWith('card tags ')),
    }).toEqual({
      order: [
        [
          'managers.headless',
          'managers.profile',
          'managers.error',
          'managers.limit',
          'managers.needsYou',
        ],
      ],
      seen: {
        session: ['Headless', 'p'],
        held: ['p', 'Needs you'],
        asks: ['p', 'Needs you'],
        ownLabel: ['p'],
        error: ['p', 'Error', 'Needs you'],
        worker: [],
        gone: [],
      },
      needsYou: null,
      logged: [
        'card tags Docs: p',
        'card tags Docs: Headless, p',
        'card tags Docs: p',
        'card tags Docs: p, Needs you',
        'card tags Docs: p',
        'card tags Docs: p, Needs you',
        'card tags Docs: p',
        'card tags Docs: p, Error, Needs you',
      ],
    });
  });

  // Breaks if a folded card misses a hidden worker or its chip, lists a row that left, draws while the card is open
  // or on a worker, or logs the same list twice.
  it('cardLine_ListsTheWorkersItsFoldHides', () => {
    const test = startOnHarness();
    test.setRows(['m1', 'w1']);
    test.setState(LINKED);
    const part = test.parts.get('managers.cardLine');
    const folded = document.createElement('div');
    const open = document.createElement('div');
    const worker = document.createElement('div');

    part?.briefBuild?.(folded, 'm1', { folded: ['w1', 'w9'] });
    part?.briefBuild?.(worker, 'w1', { folded: ['w1'] });
    const listed = {
      workers: findAll(asFake(folded), 'managers-card-worker-title').map(
        (title) => title.textContent,
      ),
      chips: findAll(asFake(folded), 'managers-worker-chip').length,
    };
    part?.briefBuild?.(open, 'm1', { folded: [] });

    expect({
      listed,
      open: open.textContent,
      worker: worker.textContent,
      logged: test.lines().filter((line) => line.startsWith('card Docs')),
    }).toEqual({
      listed: { workers: ['Fix login'], chips: 1 },
      open: '',
      worker: '',
      logged: ['card Docs: folded Fix login', 'card Docs: open'],
    });
  });

  // Breaks on the line missing, drawn on a manager or a plain row, or a slot it reads left unwired.
  it.each([
    { rowId: 'w1', text: '3s · 126k · Opus · High' },
    { rowId: 'm1', text: null },
    { rowId: 'p1', text: null },
  ])('nestedLine_DrawsOnlyAWorkersLine: $rowId', ({ rowId, text }) => {
    const test = startOnHarness();
    test.setRows(['m1', 'w1', 'p1']);
    test.setState(LINKED);
    for (const sessionId of ['m1', 'w1', 'p1']) {
      test.chatSessions.set(sessionId, {
        ...chatRow(sessionId, true),
        activeTime: { totalMs: 3000, since: 0 },
      });
      test.controls.set(sessionId, [
        {
          id: 'model',
          label: 'Model',
          choices: [{ value: 'opus', label: 'Opus' }],
          value: 'opus',
          role: 'model',
        },
        {
          id: 'effort',
          label: 'Effort',
          choices: [{ value: 'high', label: 'High' }],
          value: 'high',
          role: 'effort',
        },
      ]);
    }
    test.usage.set({
      plans: [],
      spendLines: [],
      sessions: ['m1', 'w1', 'p1'].map((sessionId) => ({
        sessionId,
        profileDir: null,
        compaction: null,
        usage: {
          type: 'usage',
          agentId: 'main',
          at: 0,
          contextTokens: 126_000,
          contextWindow: null,
          autocompact: { configured: null, reported: null },
          cacheExpiresAt: null,
          spendUsd: 0.42,
        },
      })),
    });

    const wrapper = buildLine(test, rowId);

    expect(wrapper.children.length === 0 ? null : wrapper.textContent).toEqual(
      text,
    );
  });

  // Breaks on a tick that logs each second, or one that keeps running once the worker stops.
  it('workerLine_Running_TicksWithoutLogging', () => {
    const test = startOnHarness();
    test.setRows(['m1', 'w1']);
    test.setState(LINKED);
    publishClock(test, { totalMs: 0, since: 0 });
    const wrapper = buildLine(test, 'w1');
    const lineLogs = () =>
      test.lines().filter((line) => line.startsWith('line Fix login: '));

    test.harness.advance(1000);
    const ticked = { text: wrapper.textContent, logs: lineLogs().length };
    publishClock(test, { totalMs: 1000, since: null });
    const paused = wrapper.textContent;
    test.harness.advance(1000);

    expect({
      ticked,
      paused,
      afterPause: wrapper.textContent,
      timers: test.harness.counts().timers,
    }).toEqual({
      ticked: { text: '1s', logs: 1 },
      paused: 'idle',
      afterPause: 'idle',
      timers: 0,
    });
  });

  it.each([
    { given: 'a manager', rowId: 'm1', claims: true, parentOf: null },
    {
      given: 'a worker with its manager present',
      rowId: 'w1',
      claims: true,
      parentOf: 'm1',
    },
    {
      given: 'a worker with its manager absent',
      rowId: 'w2',
      claims: false,
      parentOf: null,
    },
    { given: 'a plain row', rowId: 'p1', claims: false, parentOf: null },
  ])('section_ClaimsAndParents: $given', ({ rowId, claims, parentOf }) => {
    const test = startOnHarness();
    test.setRows(['m1', 'w1', 'w2', 'p1']);
    test.setState({
      managers: {
        m1: { answersForms: false },
        gone: { answersForms: false },
      },
      workers: { w1: 'm1', w2: 'gone' },
      ended: {},
    });
    const section = test.lastSection();
    const row = titledRow(rowId);

    expect({
      claims: section.claims(row),
      parentOf: section.parentOf?.(row),
      placement: section.placement,
      briefTopRows: section.briefTopRows,
    }).toEqual({ claims, parentOf, placement: 'top', briefTopRows: true });
  });

  it.each([
    {
      given: 'a link change',
      change: (test: Test) => test.setState({ ...LINKED, workers: {} }),
      adds: 1,
      workerClaimed: false,
    },
    {
      given: 'an answers switch flip',
      change: (test: Test) =>
        test.setState({
          ...LINKED,
          managers: { m1: { answersForms: true } },
        }),
      adds: 0,
      workerClaimed: true,
    },
    {
      given: 'a title change of a row',
      change: (test: Test) =>
        test.rows.set('w1', {
          ...titledRow('w1'),
          titles: { user: 'Renamed', agent: null, firstMessage: null },
        }),
      adds: 0,
      workerClaimed: true,
    },
    {
      given: 'a plain row added',
      change: (test: Test) => test.setRows(['p1']),
      adds: 0,
      workerClaimed: true,
    },
    {
      given: "the manager's row removed",
      change: (test: Test) => test.rows.delete('m1'),
      adds: 1,
      workerClaimed: false,
    },
  ])(
    'section_ReAddedOnShapeChangeOnly: $given',
    ({ change, adds, workerClaimed }) => {
      const test = startOnHarness();
      test.setRows(['m1', 'w1']);
      test.setState(LINKED);
      const before = test.sections.length;

      change(test);

      expect({
        adds: test.sections.length - before,
        workerClaimed: test.lastSection().claims(titledRow('w1')),
      }).toEqual({ adds, workerClaimed });
    },
  );

  // Breaks if the switch or the domain misses the hub header, a tag outlives the switch, the pending state or the
  // manager, a non-manager gets a Domain tag, a row tag comes back on the side bar, or the log misses a change.
  it.each<{
    given: string;
    steps: ((test: Test) => void)[];
    answers: RowTag | null;
    domain: RowTag | null;
    logged: string[];
  }>([
    {
      given: 'switch off',
      steps: [setState(LINKED)],
      answers: null,
      domain: null,
      logged: [],
    },
    {
      given: 'switch on',
      steps: [setState(LINKED), setState(ANSWERING)],
      answers: ANSWERS_TAG,
      domain: null,
      logged: ['tags Docs: Answers forms'],
    },
    {
      given: 'untagged',
      steps: [setState(ANSWERING), setState(EMPTY_MANAGERS_STATE)],
      answers: null,
      domain: null,
      logged: ['tags Docs: Answers forms', 'tags Docs: none'],
    },
    {
      given: 'domain pending',
      steps: [setState(LINKED), setPending(['m1'])],
      answers: null,
      domain: DOMAIN_PENDING_TAG,
      logged: ['tags Docs: Domain: none yet'],
    },
    {
      given: 'switch on and domain pending',
      steps: [setState(ANSWERING), setPending(['m1'])],
      answers: ANSWERS_TAG,
      domain: DOMAIN_PENDING_TAG,
      logged: [
        'tags Docs: Answers forms',
        'tags Docs: Answers forms, Domain: none yet',
      ],
    },
    {
      given: 'pending, then bound to two domains',
      steps: [
        setState(LINKED),
        setPending(['m1']),
        setDomains('m1', ['managers', 'docs']),
        setPending([]),
      ],
      answers: null,
      domain: { text: 'Domain: managers, docs', tone: 'neutral' },
      logged: [
        'tags Docs: Domain: none yet',
        'tags Docs: Domain: managers, docs',
      ],
    },
    {
      given: 'untagged while pending',
      steps: [
        setState(LINKED),
        setPending(['m1']),
        setState(EMPTY_MANAGERS_STATE),
      ],
      answers: null,
      domain: null,
      logged: ['tags Docs: Domain: none yet', 'tags Docs: none'],
    },
    {
      given: 'pending row that is no manager',
      steps: [setState(EMPTY_MANAGERS_STATE), setPending(['m1'])],
      answers: null,
      domain: null,
      logged: [],
    },
  ])('tags_FollowTheState: $given', ({ steps, answers, domain, logged }) => {
    const test = startOnHarness();
    test.setRows(['m1', 'w1']);

    for (const step of steps) {
      step(test);
    }

    // A tag never set reads as no tag, as a tag set to null does.
    expect({
      answers: test.headerTags.get('m1|managers.answers') ?? null,
      domain: test.headerTags.get('m1|managers.domain') ?? null,
      rowTags: [...test.tags.values()].filter(
        (tag) =>
          tag?.text === ANSWERS_TAG.text || tag?.text.startsWith('Domain'),
      ).length,
      logged: test.lines().filter((line) => line.startsWith('tags ')),
    }).toEqual({ answers, domain, rowTags: 0, logged });
  });

  // Breaks if the activity misses a form held at either stop.
  it.each([{ stop: 'before-user' as const }, { stop: 'after-user' as const }])(
    'atManager_FollowsHeldForms: $stop',
    ({ stop }) => {
      const test = startOnHarness();
      test.setRows(['m1', 'w1']);
      test.setState(LINKED);

      test.held.set('w1', [
        {
          roundId: 'r1',
          presentIn: 'm1',
          stop,
          heading: 'Pick a name',
          handedOffTurn: null,
        },
      ]);
      const whileHeld = test.activities.get('w1|managers');
      test.held.delete('w1');

      expect({
        whileHeld,
        afterwards: test.activities.get('w1|managers'),
      }).toEqual({ whileHeld: AT_MANAGER_ACTIVITY, afterwards: null });
    },
  );

  // Breaks if an agent's own run acts on the row the user has in focus.
  it.each([
    {
      given: 'target, caller and focus',
      run: { targetSessionId: 't1', callerSessionId: 'c1' },
      focus: 'f1',
      acted: 't1',
    },
    {
      given: 'caller and focus',
      run: { callerSessionId: 'c1' },
      focus: 'f1',
      acted: 'c1',
    },
    { given: 'focus only', run: {}, focus: 'f1', acted: 'f1' },
    {
      given: 'caller only',
      run: { callerSessionId: 'c1' },
      focus: null,
      acted: 'c1',
    },
    { given: 'none', run: {}, focus: null, acted: null },
  ])(
    'commands_ResolveTheirRow: $given',
    async ({
      run,
      focus,
      acted,
    }: {
      run: CommandSessions;
      focus: string | null;
      acted: string | null;
    }) => {
      const test = startOnHarness();
      test.fake.focus = focus;

      await test.harness.started().commands.toggleManager({
        ...run,
        arg: undefined,
      });

      expect({
        invoked: test.invoked,
        noRow: test.lines().includes('no session to act on'),
      }).toEqual({
        invoked: acted === null ? [] : [['toggleManager', acted]],
        noRow: acted === null,
      });
    },
  );

  it.each([
    {
      given: "'' opens the picker",
      rowId: 'w1',
      arg: '',
      invoked: [],
      picker: {
        title: 'Pick a manager',
        labels: ['Alpha', 'Docs', 'No manager'],
        selected: 1,
      },
      toasted: false,
    },
    {
      given: "'none' detaches",
      rowId: 'w1',
      arg: 'none',
      invoked: [['attach', 'w1', null]],
      picker: null,
      toasted: false,
    },
    {
      given: 'a row id attaches to it',
      rowId: 'w1',
      arg: 'm1',
      invoked: [['attach', 'w1', 'm1']],
      picker: null,
      toasted: false,
    },
    {
      given: "'' with no other manager",
      rowId: 'm2',
      arg: '',
      invoked: [],
      picker: null,
      toasted: true,
      onlyManager: true,
    },
  ])('attach_ArgOutcome: $given', async (test) => {
    const part = startOnHarness();
    part.setRows(['m1', 'm2', 'w1']);
    part.setState(
      test.onlyManager === true
        ? {
            managers: { m2: { answersForms: false } },
            workers: {},
            ended: {},
          }
        : {
            managers: {
              m1: { answersForms: false },
              m2: { answersForms: false },
            },
            workers: { w1: 'm1' },
            ended: {},
          },
    );

    await part.harness
      .started()
      .commands.attach({ arg: test.arg, targetSessionId: test.rowId });

    const request = part.opened.at(-1);
    expect({
      invoked: part.invoked,
      picker:
        request === undefined
          ? null
          : {
              title: request.title,
              labels: request.items.map((item) => request.label(item)),
              selected: request.selected,
            },
      toasted: part.lines().includes('toast info: No manager to attach to'),
    }).toEqual({
      invoked: test.invoked,
      picker: test.picker,
      toasted: test.toasted,
    });
  });

  // Breaks on a fold toggle that reaches another manager's session, another fold or none, or on a fold id the hub has
  // no fold for passing without the error that names the folds.
  it.each([
    { arg: 'reset', expected: { m1: ['ask r1'], m2: [], error: null } },
    { arg: 'parked', expected: { m1: ['ask p1'], m2: [], error: null } },
    { arg: 'done', expected: { m1: ['ask d1'], m2: [], error: null } },
    {
      arg: 'x',
      expected: { m1: [], m2: [], error: 'no fold x: reset, parked, done' },
    },
  ])(
    'toggleHubFold_WithATarget_FlipsOnlyThatSessionsFold ($arg)',
    async ({ arg, expected }) => {
      const test = startOnHarness();
      test.setRows(['m1', 'm2']);
      test.setState({
        managers: { m1: MANAGER_ENTRY, m2: MANAGER_ENTRY },
        workers: {},
        ended: {},
      });
      // The harness clock reads 0, so a card closed at 0 is done today.
      const folds = (suffix: string) => [
        initiative(`r${suffix}`, 'parked', null, [], { until: 'reset' }),
        initiative(`p${suffix}`, 'parked'),
        initiative(`d${suffix}`, 'done', null, [], { closed: 0 }),
      ];
      test.initiatives.set('m1', folds('1'));
      test.initiatives.set('m2', folds('2'));
      const m1 = buildHub(test, 'm1');
      const m2 = buildHub(test, 'm2');

      const error = await Promise.resolve()
        .then(() =>
          test.harness
            .started()
            .commands.toggleHubFold({ arg, targetSessionId: 'm1' }),
        )
        .then(
          () => null,
          (thrown: unknown) => (thrown as Error).message,
        );

      expect({ m1: foldedTexts(m1), m2: foldedTexts(m2), error }).toEqual(
        expected,
      );
    },
  );

  // Breaks if a change of the manager's mailbox view leaves the built hub without its hold, or a release leaves it.
  it('initiativesHub_FollowsTheStopHold', () => {
    const test = startOnHarness();
    test.setRows(['m1']);
    test.setState({ managers: { m1: MANAGER_ENTRY }, workers: {}, ended: {} });
    const m1 = buildHub(test, 'm1');
    const heads = () =>
      findAll(m1, 'managers-initiative-group-head').map(
        (head) => head.textContent,
      );

    test.mailViews.set('m1', mailView(2));
    const held = heads();
    test.mailViews.set('m1', mailView(null));

    expect({ held, released: heads() }).toEqual({
      held: ['Held messages2'],
      released: [],
    });
  });

  // Breaks on the hub showing a linked worker of another manager, matching a worker by the card's owner rather than its
  // rows, drawing on a session that is no manager, or missing a change of `managers.initiatives`.
  it('initiativesHub_MatchesOnlyTheManagersWorkers', () => {
    const test = startOnHarness();
    test.setRows(['m1', 'm2', 'w1', 'w2', 'p1']);
    test.setState({
      managers: { m1: MANAGER_ENTRY, m2: MANAGER_ENTRY },
      workers: { w1: 'm1', w2: 'm2' },
      ended: {},
    });
    const m1 = buildHub(test, 'm1');
    const p1 = buildHub(test, 'p1');

    test.initiatives.set('m1', [
      initiative('a', 'in progress', null, [], { rows: ['w1', 'w2'] }),
      initiative('b', 'routed', 'Gone boss work', REVIEW),
      initiative('c', 'in progress', 'Fix login'),
    ]);

    expect({
      cards: findAll(m1, 'managers-initiative').map((card) => [
        findAll(card, 'managers-initiative-title')[0].textContent,
        ...findAll(card, 'managers-initiative-worker-title').map(
          (title) => title.textContent,
        ),
      ]),
      p1: p1.children.length,
    }).toEqual({
      cards: [['ask b'], ['ask a', 'Fix login'], ['ask c']],
      p1: 0,
    });
  });

  // Breaks if the from line ignores `managers.domains`, names a row whose domains miss the origin ledger, takes a later
  // row over the first in row order, or misses a change of the slot.
  it('initiativesHub_FromLineFollowsTheDomains', () => {
    const test = startOnHarness();
    test.setRows(['m1', 'm2']);
    test.setState({
      managers: { m1: MANAGER_ENTRY, m2: MANAGER_ENTRY },
      workers: {},
      ended: {},
    });
    test.domains.set('m2', ['software-factory']);
    test.initiatives.set('m1', [
      initiative('a', 'offered', null, [], {
        waits: [{ kind: 'pick', text: null }],
        origin: {
          ledger: 'software-factory',
          id: 'software-factory/I7',
          words: 'w',
        },
      }),
    ]);
    const m1 = buildHub(test, 'm1');
    const fromText = () =>
      findAll(m1, 'managers-initiative-from').map((line) => line.textContent);

    const lines = [fromText()];
    test.domains.set('m2', []);
    lines.push(fromText());
    test.domains.set('m2', ['software-factory']);
    test.domains.set('m1', ['managers', 'software-factory']);
    lines.push(fromText());

    expect(lines).toEqual([
      ['from Alpha'],
      ['from software-factory'],
      ['from Docs'],
    ]);
  });

  it('refusal_ToastsAndRejects', async () => {
    const test = startOnHarness(() =>
      Promise.reject(new Error('Docs is not a manager')),
    );

    await expect(
      test.harness
        .started()
        .commands.toggleAnswers({ arg: undefined, targetSessionId: 'p1' }),
    ).rejects.toThrow('Docs is not a manager');
    expect(test.lines()).toContain('toast error: Docs is not a manager');
  });

  it.each([
    {
      workers: 2,
      toasts: [
        'toast info: Manager "Docs" ended: 2 workers back in their projects',
      ],
    },
    {
      workers: 1,
      toasts: [
        'toast info: Manager "Docs" ended: 1 worker back in their projects',
      ],
    },
    { workers: 0, toasts: [] },
  ])('released_Toasts: $workers workers', ({ workers, toasts }) => {
    const test = startOnHarness();

    test.harness.send('released', {
      managerId: 'm1',
      managerTitle: 'Docs',
      workers,
    });

    expect(
      test.lines().filter((line) => line.startsWith('toast info:')),
    ).toEqual(toasts);
  });
});
