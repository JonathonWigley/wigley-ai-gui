import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { recordingAnchors } from '../../../shared/page/layout-host/test-layouts';
import { noLayoutState } from '../../../shared/page/layout-host/fake-layout-state.test-support';
import { NO_FENCES } from '../../../shared/page/markdown-mount.test-support';
import {
  asHtml,
  FakeElement,
  fakeWindow,
  findAll,
  installFakeDom,
} from '../../../shared/page/test-dom';
import type { MailMessage, MailView, ReceiptState } from '../contract';
import { MESSAGES_SHOWN } from './messages-model';
import { createMessagesSection } from './messages-section';

const WORKER = 'row-worker';
const OTHER = 'row-other';

// A note from Ann to `rowId` for each of `subjects`, ids from 1, each with
// one receipt in `state`.
function viewOf(
  rowId: string,
  subjects: readonly string[],
  state: ReceiptState = 'delivered',
): MailView {
  const mail = subjects.map((subject, index) => {
    const message: MailMessage = {
      id: index + 1,
      at: 0,
      from: { agent: { rowId: 'row-ann', agentId: null, title: 'Ann' } },
      to: [rowId],
      toTitles: ['Worker'],
      copies: [],
      kind: 'note',
      subject,
      body: subject,
      refs: [],
      important: false,
      replyTo: null,
      forwardOf: null,
      answerBy: null,
      onNoAnswer: null,
      key: null,
      data: null,
    };
    return {
      message,
      receipts: [
        {
          messageId: message.id,
          rowId,
          state,
          at: 0,
          turn: null,
          copy: false,
          reason: null,
        },
      ],
    };
  });
  return { mail, held: null, replies: {} };
}

// More notes than the section shows until the user asks for all.
const PAST_THE_WINDOW = Array.from(
  { length: MESSAGES_SHOWN + 1 },
  (_, index) => `note ${index + 1}`,
);

const EMPTY_VIEW: MailView = { mail: [], held: null, replies: {} };

// A section over views the test sets; every row is titled `Worker` unless
// `titles` says otherwise; `viewReads` counts the views the section modelled.
function setUp(initial: Readonly<Record<string, MailView>>) {
  const views = new Map(Object.entries(initial));
  const titles = new Map<string, string | null>();
  const counts = { viewReads: 0 };
  const logged: string[] = [];
  // Each command a click ran, as `<id> <arg> <target session>`.
  const runs: string[] = [];
  const section = createMessagesSection({
    kit: {
      markdown: {
        block: (text) => text,
        inline: (text) => text,
        document: async (text) => text,
        ...NO_FENCES,
      },
      keys: recordingAnchors().keys,
      commands: {
        exists: () => true,
        argShape: () => undefined,
        run: () => undefined,
      },
      platform: 'macos',
      state: noLayoutState,
    },
    log: (message) => logged.push(message),
    view: (sessionId) => {
      counts.viewReads += 1;
      return views.get(sessionId) ?? null;
    },
    titleOf: (rowId) => {
      const title = titles.get(rowId);
      return title === undefined ? 'Worker' : title;
    },
    now: () => 0,
    runFor: async (id, arg, sessions) => {
      runs.push(`${id} ${String(arg)} ${sessions.targetSessionId}`);
    },
  });
  const summaries: string[] = [];
  const build = (sessionId: string) => {
    const parent = new FakeElement('div');
    section.part.build(asHtml(parent), sessionId, {
      setSummary: (text, tone) =>
        summaries.push(`${text} ${tone ?? ''}`.trim()),
    });
    return parent;
  };
  const setView = (sessionId: string, view: MailView) => {
    views.set(sessionId, view);
    section.viewChanged(sessionId);
  };
  return { section, summaries, logged, runs, build, setView, titles, counts };
}

function subjectsIn(parent: FakeElement): string[] {
  return findAll(parent, 'mailbox-messages-subject').map(
    (subject) => subject.textContent,
  );
}

beforeEach(() => {
  installFakeDom(vi.stubGlobal);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('messages section', () => {
  it('build_RowWithNoMail_DrawsNothing', () => {
    const { summaries, logged, build } = setUp({ [WORKER]: EMPTY_VIEW });

    const parent = build(WORKER);

    expect(parent.children).toHaveLength(0);
    expect(summaries).toEqual(['null']);
    expect(logged).toEqual([]);
  });

  it('changed_ReceiptTurnsDelivered_SetsThenClearsTheSummary', () => {
    const { summaries, logged, build, setView } = setUp({
      [WORKER]: viewOf(WORKER, ['Which branch?'], 'queued'),
    });
    const parent = build(WORKER);

    setView(WORKER, viewOf(WORKER, ['Which branch?'], 'delivered'));

    expect(subjectsIn(parent)).toEqual(['Which branch?']);
    expect(parent.children[0].dataset.layoutOwner).toBe('mailbox');
    expect(summaries).toEqual(['1 accent', 'null']);
    expect(logged).toEqual([
      'messages Worker: 1 shown, 1 not taken in',
      'messages Worker: 1 shown, 0 not taken in',
    ]);
  });

  it('viewChanged_UnchangedInput_KeepsTheDrawnPart', () => {
    const { section, logged, build } = setUp({
      [WORKER]: viewOf(WORKER, ['Which branch?']),
    });
    const parent = build(WORKER);
    const drawn = parent.children[0];

    section.viewChanged(WORKER);

    expect(parent.children[0]).toBe(drawn);
    expect(logged).toHaveLength(1);
  });

  // Breaks if a toggle or show-all redraws every session's section, or reaches none.
  it.each<{
    case: string;
    act(section: ReturnType<typeof setUp>['section']): void;
  }>([
    { case: 'toggle', act: (section) => section.toggle(WORKER, 2) },
    { case: 'showAll', act: (section) => section.showAll(WORKER) },
  ])('act_RedrawsOnlyItsSession ($case)', ({ act }) => {
    const { section, build } = setUp({
      [WORKER]: viewOf(WORKER, PAST_THE_WINDOW),
      [OTHER]: viewOf(OTHER, PAST_THE_WINDOW),
    });
    const worker = build(WORKER);
    const other = build(OTHER);
    const [workerDrawn, otherDrawn] = [worker.children[0], other.children[0]];

    act(section);

    expect(worker.children[0]).not.toBe(workerDrawn);
    expect(other.children[0]).toBe(otherDrawn);
  });

  // Breaks if a click on a link or one ending a text selection toggles the message, or a plain click toggles none.
  it.each<{
    case: string;
    click(bubble: FakeElement): void;
    expected: string[];
  }>([
    {
      case: 'a plain click',
      click: (bubble) => bubble.click(),
      expected: ['mailbox.toggleMessage 1 row-worker'],
    },
    {
      case: 'a click inside a link',
      click: (bubble) => {
        const link = new FakeElement('a');
        const label = new FakeElement('span');
        link.append(label);
        bubble.append(link);
        bubble.fire('click', { target: label });
      },
      expected: [],
    },
    {
      case: 'a click that ends a text selection',
      click: (bubble) => {
        fakeWindow().isSelectionCollapsed = false;
        bubble.click();
      },
      expected: [],
    },
  ])('bubbleClick_TogglesOnlyAPlainClick ($case)', ({ click, expected }) => {
    const { runs, build } = setUp({
      [WORKER]: viewOf(WORKER, ['Which branch?']),
    });
    const parent = build(WORKER);

    click(findAll(parent, 'mailbox-messages-bubble')[0]);

    expect(runs).toEqual(expected);
  });

  it('viewChanged_ModelsOnlyItsSession', () => {
    const { build, setView, counts } = setUp({
      [WORKER]: viewOf(WORKER, ['Which branch?']),
      [OTHER]: viewOf(OTHER, ['Which branch?']),
    });
    build(WORKER);
    build(OTHER);
    counts.viewReads = 0;

    setView(WORKER, viewOf(WORKER, ['Which branch?', 'Main.']));

    expect(counts.viewReads).toBe(1);
  });

  // Breaks if a row change that leaves its title alone re-models every section, or a title change re-models none.
  it('rowChanged_RemodelsEverySectionOnlyWhenTheTitleChanged', () => {
    const { section, build, titles, counts } = setUp({
      [WORKER]: viewOf(WORKER, ['Which branch?']),
      [OTHER]: viewOf(OTHER, ['Which branch?']),
    });
    build(WORKER);
    build(OTHER);
    section.rowChanged('row-ann');
    counts.viewReads = 0;

    section.rowChanged('row-ann');
    const readsForSameTitle = counts.viewReads;
    titles.set('row-ann', null);
    section.rowChanged('row-ann');

    expect(readsForSameTitle).toBe(0);
    expect(counts.viewReads).toBe(2);
  });

  it('showSamples_Dispose_RestoresTheRowsView', () => {
    const { section, build } = setUp({
      [WORKER]: viewOf(WORKER, ['Which branch?']),
    });
    const parent = build(WORKER);

    const samples = section.showSamples(WORKER, viewOf(WORKER, ['A sample']));
    const shown = subjectsIn(parent);
    samples.dispose();

    expect(shown).toEqual(['A sample']);
    expect(subjectsIn(parent)).toEqual(['Which branch?']);
  });
});
