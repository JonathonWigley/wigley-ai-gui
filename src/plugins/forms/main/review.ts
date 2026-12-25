import type {
  AgentFormHolds,
  AgentFormListener,
  AgentFormPresenter,
  AgentFormRouting,
  HeldAgentAnswers,
  HeldAgentForm,
  PagePictures,
  PresentedAgentForm,
} from '../../../contracts/agent-forms';
import type { Clock, Timers } from '../../../contracts/ambient';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import type { PluginEvents } from '../../../contracts/plugin';
import type {
  HandOffItem,
  PresenterFormStop,
  PresenterRoute,
  PresenterSection,
} from '../../../contracts/presenter-route';
import type {
  KeyedSlotReader,
  KeyedSlotWriter,
} from '../../../contracts/state';
import { presenterRouting } from '../../../shared/agent-forms/presenter-routing';
import { appNoteBlock } from '../../../shared/app-note';
import { errorText } from '../../../shared/error-text';
import { isJsonObject } from '../../../shared/json';
import { hookLines } from '../../../shared/presenter-hooks';
import { TIMED_OUT, withinDeadline } from '../../../shared/within-deadline';
import type { ChatMainExports, ChatSessionInfo } from '../../chat/contract';
import {
  type MailboxMainExports,
  type Receipt,
  type SendRequest,
  takenInTurn,
} from '../../mailbox/contract';
import {
  editableTitle,
  type SessionsMainExports,
} from '../../sessions/contract';
import type {
  FormBody,
  FormNote,
  FormsMainEvents,
  HeldRound,
  MainItemKind,
  Round,
  RoundCallout,
  SettledItem,
} from '../contract';
import { lookOf, lookQuestions } from './kinds/question/question-look';
import { researchKindsOf } from './kinds/research-field';
import { MAX_SEND_BACKS } from './look-verdicts';
import {
  oneLine,
  ROUND_ANSWER_TOOL,
  ROUND_PASS_TOOL,
  ROUND_RELEASE_TOOL,
  ROUND_RETURN_TOOL,
  ROUND_SEND_BACK_TOOL,
} from './mcp-wording';
import {
  bodyEntries,
  itemsOf,
  itemTitleOf,
  readFormBody,
  shownItemIndex,
  userAnsweredItemNames,
  wholeOf,
} from './round';

// The most code points a hand-off message writes before it cuts lines (cutToFit).
const HAND_OFF_MAX_POINTS = 4000;

// How long a `before-user` hand-off waits on its route's sections.
const SECTION_DEADLINE_MS = 5000;

const EARLIER_RUN_TURN = 0;

// The abort reason of a section deadline, which tells it from the hold's end.
const DEADLINE_ABORT = Symbol('section deadline');

// The session's title as main reads it: its editable title, else its row
// label, else its id.
export function ownerTitle(
  sessions: Pick<SessionsMainExports, 'titles' | 'label'>,
  sessionId: string,
): string {
  const titles = sessions.titles(sessionId);
  const title = titles === null ? '' : editableTitle(titles);
  return title || sessions.label(sessionId) || sessionId;
}

// One section a route's `before-user` hand-off writes: its heading and lines.
interface HandOffSection {
  heading: string;
  lines: readonly string[];
}

// What a hand-off message names: the owner, the round, the route's hook lines
// for the stop, the route's written sections, the saved round a long message
// points to, the home its image paths expand `~` against, the pictures of its
// live pages, and each look's send-backs used by look title.
interface HandOff {
  ownerTitle: string;
  ownerId: string;
  roundId: string;
  round: Round;
  hookLines: readonly string[];
  sections: readonly HandOffSection[];
  savedPath: string;
  homeDir: string;
  pagePictures: PagePictures;
  sendBacksUsed: ReadonlyMap<string, number>;
}

// One `Images:` line of an item, and whether the item is a look question.
interface ImageLine {
  text: string;
  isLook: boolean;
}

// An item's title as a hand-off names it: its research title for a kind with
// research, else its `title` when that is text, else none.
function handOffTitleOf(kind: MainItemKind, item: unknown): string | undefined {
  if (kind.research !== undefined) {
    return kind.research(item).title;
  }
  return isJsonObject(item) && typeof item.title === 'string'
    ? item.title
    : undefined;
}

// Item `n` of `kind` as a hand-off names it: `<noun> <n>`, then `"<title>"`
// when it has one.
function handOffLabelOf(
  kind: MainItemKind,
  n: number,
  title: string | undefined,
): string {
  return title === undefined
    ? `${kind.noun} ${n}`
    : `${kind.noun} ${n} "${title}"`;
}

// An item's text for a section: its review text, else its title, else empty,
// with the title prefixed to a review text that does not start with it.
function handOffItemText(
  reviewText: string | undefined,
  title: string | undefined,
): string {
  if (title === undefined) {
    return reviewText ?? '';
  }
  if (reviewText === undefined) {
    return title;
  }
  const startsWithTitle =
    reviewText.startsWith(`"${title}"`) || reviewText.startsWith(title);
  return startsWithTitle ? reviewText : `${title} ${reviewText}`;
}

// One HandOffItem per item of every kind, in kind then item order: its label,
// its text and the findings its research cites.
export function handOffItemsOf(
  kinds: readonly MainItemKind[],
  round: Round,
): HandOffItem[] {
  return kinds.flatMap((kind) =>
    itemsOf(round, kind).map((item, i) => {
      const title = handOffTitleOf(kind, item);
      return {
        label: handOffLabelOf(kind, i + 1, title),
        text: handOffItemText(kind.reviewText?.(item), title),
        cited: kind.research?.(item).research?.findings ?? [],
      };
    }),
  );
}

// One line per item that shows images, in kind then item order: each image's
// role and path.
function imageLinesOf(
  kinds: readonly MainItemKind[],
  round: Round,
  homeDir: string,
  pagePictures: PagePictures,
): ImageLine[] {
  return kinds.flatMap((kind) =>
    itemsOf(round, kind).flatMap((item, i) => {
      const images = kind.images?.(item, homeDir, pagePictures) ?? [];
      if (images.length === 0) {
        return [];
      }
      const parts = images.map(
        (image) =>
          `${image.isReference ? 'reference' : 'render'} ${image.path}`,
      );
      const label = handOffLabelOf(kind, i + 1, handOffTitleOf(kind, item));
      return [
        {
          text: `- ${label}: ${parts.join(' · ')}`,
          isLook: lookOf(kind, item) !== null,
        },
      ];
    }),
  );
}

// One `Research:` line per item that carries research, in kind registration
// order then item order, each finding and search on one line.
function researchLinesOf(
  kinds: readonly MainItemKind[],
  round: Round,
): string[] {
  return researchKindsOf(kinds).flatMap((kind) =>
    itemsOf(round, kind).flatMap((item, i) => {
      const { title, research } = kind.research(item);
      if (research === undefined) {
        return [];
      }
      const findings =
        research.findings.length === 0
          ? 'none'
          : research.findings.map(oneLine).join(', ');
      const searches =
        research.searches.length === 0
          ? 'none'
          : research.searches
              .map((search) => `"${oneLine(search)}"`)
              .join('; ');
      return [
        `- ${handOffLabelOf(kind, i + 1, title)}: findings ${findings} · ` +
          `searches ${searches} · forked: ${oneLine(research.forked)}`,
      ];
    }),
  );
}

// The Next line's last sentence on every form hand-off: a manager often picks its review tool from this message before
// it reads any rule, so the broken test check (manager rules, Reviewing a held form step 1) rides here too.
const BROKEN_RUN_SENTENCE =
  ' An item whose choices or evidence rest on a test of agent docs or agent ' +
  'behaviour (a doc-trial or an agent eval) goes back when a run it rests on ' +
  'failed to give its proof, whatever its Research line or recommendation ' +
  'says (step 1).';

// The `before-user` hand-off: the message a reviewing session gets when the owner's round is held for it.
export function handOffText(
  kinds: readonly MainItemKind[],
  hand: HandOff,
): string {
  const { round } = hand;
  const itemLines = kinds.flatMap((kind) =>
    itemsOf(round, kind).map((item, i) => {
      const prefix = `- ${kind.noun} ${i + 1}`;
      const text = kind.reviewText?.(item);
      return text === undefined ? prefix : `${prefix}: ${text}`;
    }),
  );
  const researchLines = researchLinesOf(kinds, round);
  const imageLines = imageLinesOf(
    kinds,
    round,
    hand.homeDir,
    hand.pagePictures,
  );
  const lookLines = lookQuestions(kinds, round).map(
    ({ index, title, look }) =>
      `- question ${index} "${title}": sign off is choice ${look.sign_off}; ` +
      `send-backs used ${hand.sendBacksUsed.get(title) ?? 0} of ` +
      `${MAX_SEND_BACKS}. Pass the critic's report whole in ${ROUND_PASS_TOOL} ` +
      `or ${ROUND_SEND_BACK_TOOL} looks.`,
  );
  const userAnsweredNames = userAnsweredItemNames(kinds, round);
  const answerStep =
    userAnsweredNames.length === 0
      ? `${ROUND_ANSWER_TOOL} when every item settles or you are sure of ` +
        'every item; '
      : '';
  const recommendOnly =
    userAnsweredNames.length === 0
      ? ''
      : ` Only the user answers ${userAnsweredNames.join(', ')}: send your pick ` +
        `for each as its recommend in ${ROUND_PASS_TOOL}.`;
  const nextLine =
    (lookLines.length === 0
      ? `Next: call ${ROUND_PASS_TOOL} with round_id ${hand.roundId}, ` +
        'with one items entry per answerable item, each carrying its ' +
        `research, settling each item a source answers; ${answerStep}` +
        `or ${ROUND_SEND_BACK_TOOL} with a note naming what to research, ` +
        'settle or re-ask.'
      : `Next: call ${ROUND_PASS_TOOL} or ${ROUND_SEND_BACK_TOOL} with ` +
        `round_id ${hand.roundId}, with the look critic's report for each ` +
        'look in looks and one items entry per answerable item but a look, ' +
        'each carrying its research.') +
    recommendOnly +
    BROKEN_RUN_SENTENCE;
  const block = (heading: string, lines: readonly string[]) =>
    lines.length === 0 ? [] : [heading, ...lines];
  const write = (
    items: readonly string[],
    images: readonly string[],
    sections: readonly HandOffSection[],
  ) =>
    [
      `A form from "${hand.ownerTitle}" (row ${hand.ownerId}) waits for your ` +
        `review: round ${hand.roundId}, "${round.heading}".`,
      ...(round.overview === '' ? [] : [round.overview]),
      ...items,
      ...block('Research:', researchLines),
      ...sections.flatMap((section) => block(section.heading, section.lines)),
      ...block('Images:', images),
      ...block('Looks:', lookLines),
      ...hand.hookLines,
      nextLine,
    ].join('\n');
  const isUnderCap = (text: string) =>
    Array.from(text).length <= HAND_OFF_MAX_POINTS;
  const withItems = cutToFit(
    imageLines,
    hand.sections,
    hand.savedPath,
    isUnderCap,
    (line) => !line.isLook,
    (images, sections) => write(['Items:', ...itemLines], images, sections),
  );
  if (isUnderCap(withItems)) {
    return withItems;
  }
  const count = itemLines.length;
  const pointer = [
    `Items: ${count} item${count !== 1 ? 's' : ''}; read them in the saved ` +
      `round ${hand.savedPath}.`,
  ];
  return cutToFit(
    imageLines,
    hand.sections,
    hand.savedPath,
    isUnderCap,
    (line) => !line.isLook,
    (images, sections) => write(pointer, images, sections),
  );
}

// What `write` makes, cut until it fits: cuttable images first, the last first and closing on a count, then last section
// lines first, each section closing on a count.
function cutToFit(
  imageLines: readonly ImageLine[],
  sections: readonly HandOffSection[],
  savedPath: string,
  fits: (text: string) => boolean,
  isCuttableImage: (line: ImageLine) => boolean,
  write: (
    images: readonly string[],
    sections: readonly HandOffSection[],
  ) => string,
): string {
  const sectionCuts = sections.map((section) => ({
    heading: section.heading,
    kept: [...section.lines],
    cut: 0,
  }));
  const keptImages = [...imageLines];
  let droppedImages = 0;
  const textNow = () =>
    write(
      [
        ...keptImages.map((line) => line.text),
        ...(droppedImages === 0
          ? []
          : [
              `- ${droppedImages} more item${droppedImages === 1 ? '' : 's'} ` +
                `with images: read them in the saved round ${savedPath}.`,
            ]),
      ],
      sectionCuts.map(({ heading, kept, cut }) => ({
        heading,
        lines:
          cut === 0
            ? kept
            : [...kept, `- ${cut} more line${cut === 1 ? '' : 's'} not shown`],
      })),
    );
  let text = textNow();
  while (!fits(text)) {
    const image = keptImages.findLastIndex(isCuttableImage);
    const section = sectionCuts.findLast((cuts) => cuts.kept.length > 0);
    if (image !== -1) {
      keptImages.splice(image, 1);
      droppedImages += 1;
    } else if (section !== undefined) {
      section.kept.pop();
      section.cut += 1;
    } else {
      break;
    }
    text = textNow();
  }
  return text;
}

// The fields of an item's result, {} when it is no object.
function resultFields(result: unknown): Record<string, unknown> {
  return isJsonObject(result) ? result : {};
}

// An answered result's pick: its choice number, or its action when the
// choice is 0.
function answeredPick(fields: Record<string, unknown>): string {
  const action = typeof fields.action === 'string' ? fields.action : '';
  return typeof fields.choice === 'number' && fields.choice > 0
    ? String(fields.choice)
    : action;
}

// One item's pick in the user's answers, read from its kind's result.
function pickText(kind: MainItemKind, item: unknown, entry: unknown): string {
  const result = kind.result(item, entry);
  const fields = resultFields(result);
  const notes =
    typeof fields.notes === 'string' && fields.notes !== ''
      ? ` (${oneLine(fields.notes)})`
      : '';
  switch (kind.status?.(result) ?? 'untouched') {
    case 'not_applicable':
      return `n/a${notes}`;
    case 'untouched':
      return `unanswered${notes}`;
    case 'answered':
      return `${answeredPick(fields)}${notes}`;
  }
}

// The user's answers as `<noun> <n> → <pick>`, one per item of each
// answerable kind, in kind then item order.
function answerParts(
  kinds: readonly MainItemKind[],
  round: Round,
  body: FormBody,
): string[] {
  const read = readFormBody(kinds, round, body);
  return kinds
    .filter((kind) => kind.spec.answerable)
    .flatMap((kind) => {
      const entries = bodyEntries(read, kind);
      return itemsOf(round, kind).map(
        (item, i) =>
          `${kind.noun} ${i + 1} → ${pickText(kind, item, entries[i])}`,
      );
    });
}

// The user's answers as `answerParts` writes them, or null after logging
// `<failure>: <error>` when a kind throws while they are read.
export function answerPartsOrNull(
  kinds: readonly MainItemKind[],
  round: Round,
  body: FormBody,
  failure: string,
  log: PluginLog,
): string[] | null {
  try {
    return answerParts(kinds, round, body);
  } catch (error: unknown) {
    log(`${failure}: ${errorText(error)}`);
    return null;
  }
}

// The one-line copy of the user's answers the reviewing session gets when they
// are not held for its review: `parts`, one per item of each answerable kind,
// in kind then item order.
export function answerCopyText(
  owner: string,
  round: Round,
  parts: readonly string[],
): string {
  const head = `The user answered "${owner}"'s form "${round.heading}"`;
  return parts.length === 0 ? `${head}.` : `${head}: ${parts.join(', ')}.`;
}

// The notes the user wrote in `body`, given for the shown `round`: the form
// note first, as `Form note`, then the notes of each item `round` shows, in
// kind then item order, each labelled `<Kind> <n> "<title>"` with `n` its
// number in the whole round (wholeOf). A note of only whitespace counts as
// none.
export function formNotesOf(
  kinds: readonly MainItemKind[],
  round: Round,
  body: FormBody,
): FormNote[] {
  const whole = wholeOf(kinds, round, body);
  const read = readFormBody(kinds, whole.round, whole.body);
  const hasText = (text: unknown): text is string =>
    typeof text === 'string' && text.trim() !== '';
  const itemNotes = kinds
    .filter((kind) => kind.spec.answerable)
    .flatMap((kind) => {
      const entries = bodyEntries(read, kind);
      const noun = kind.noun.charAt(0).toUpperCase() + kind.noun.slice(1);
      return itemsOf(whole.round, kind).flatMap((item, i) => {
        const isShown = shownItemIndex(round, kind.spec.id, i + 1) !== null;
        const { notes } = resultFields(kind.result(item, entries[i]));
        if (!isShown || !hasText(notes)) {
          return [];
        }
        const title = itemTitleOf(kind, item, i + 1);
        return [{ label: `${noun} ${i + 1} "${title}"`, text: notes }];
      });
    });
  return [
    ...(hasText(read.note) ? [{ label: 'Form note', text: read.note }] : []),
    ...itemNotes,
  ];
}

// One `Settled:` line per item the reviewer settled, in sent order: the
// item's number and title in the round the owner sent, its pick and its
// source.
function settledLinesOf(
  kinds: readonly MainItemKind[],
  settled: readonly SettledItem[],
): string[] {
  return settled.map((settle) => {
    const kind = kinds.find((known) => known.spec.id === settle.kind);
    if (kind === undefined) {
      throw new Error(`settled item of unregistered kind ${settle.kind}`);
    }
    const title = itemTitleOf(kind, settle.item, settle.index);
    const cite =
      typeof settle.entry.notes === 'string' ? settle.entry.notes : '';
    const pick = answeredPick(
      resultFields(kind.result(settle.item, settle.entry)),
    );
    return (
      `- ${kind.noun} ${settle.index} "${title}" ` +
      `→ ${pick} (source: ${oneLine(cite)})`
    );
  });
}

// The line naming the items a reviewer returned to the user, `<noun> <n>` in
// the whole round's numbers; null when it returned none.
function returnedLineOf(
  kinds: readonly MainItemKind[],
  returned: readonly RoundCallout[],
): string | null {
  if (returned.length === 0) {
    return null;
  }
  const names = returned.map((callout) => {
    const noun =
      kinds.find((kind) => kind.spec.id === callout.kind)?.noun ?? callout.kind;
    return `${noun} ${callout.index}`;
  });
  return (
    `Returned to the user and answered again: ${names.join(', ')}; every ` +
    'other answer is the one the user gave before.'
  );
}

// The message a reviewing session gets when the user's answers to the owner's
// round are held for it, the `after-user` hand-off: the user's picks `parts` as
// the answer copy reads them, the form note of `body`, the items `returned`
// names when the reviewer had returned the round, the items the reviewer
// settled, the route's `after-user` hook lines and the tools to call next.
// `round`, `parts`, `body` and `returned` are the whole round's (wholeOf).
export function answersHandOffText(
  kinds: readonly MainItemKind[],
  hand: HandOff & {
    parts: readonly string[];
    body: FormBody;
    returned: readonly RoundCallout[];
  },
): string {
  const answerLines = hand.parts.map((part) => `- ${part}`);
  const returnedLine = returnedLineOf(kinds, hand.returned);
  const { note } = hand.body;
  const settledLines = settledLinesOf(kinds, hand.round.settled ?? []);
  const write = (answers: readonly string[]) =>
    [
      `The user answered the form from "${hand.ownerTitle}" (row ` +
        `${hand.ownerId}): round ${hand.roundId}, "${hand.round.heading}".`,
      ...answers,
      ...(returnedLine === null ? [] : [returnedLine]),
      ...(settledLines.length === 0
        ? []
        : [
            "Settled (numbers are the asking agent's, not the Answers numbers):",
            ...settledLines,
          ]),
      ...hand.hookLines,
      `Next: call ${ROUND_RELEASE_TOOL} with round_id ${hand.roundId} to ` +
        `send the answers on unchanged, ${ROUND_RELEASE_TOOL} with answers ` +
        'for items the user left blank and handed to you in a note, or ' +
        `${ROUND_RETURN_TOOL} with ` +
        `round_id ${hand.roundId} and one callout per item you question.`,
    ].join('\n');
  const full = write([
    'Answers:',
    ...answerLines,
    ...(note === '' ? [] : [`Form note: ${oneLine(note)}`]),
  ]);
  if (Array.from(full).length <= HAND_OFF_MAX_POINTS) {
    return full;
  }
  const count = answerLines.length;
  return write([
    `Answers: ${count} item${count !== 1 ? 's' : ''}; read them in the ` +
      `saved round ${hand.savedPath}.`,
  ]);
}

// Where a hold stops the round: before the user sees it, or after the user
// answered it.
type HoldStop = HeldRound['stop'];

// The head of the log line of a hand-off of `formId` that was not built.
function handOffFailure(formId: string): string {
  return `review hand-off of ${formId} not built`;
}

// Each section's lines in route order once it settles or the deadline passes; a skip logs while the hold waits on it.
function sectionLinesOf(
  sections: readonly PresenterSection[],
  event: PresenterFormStop,
  items: readonly HandOffItem[],
  controller: AbortController,
  timers: Timers,
  log: PluginLog,
): Promise<HandOffSection[]> {
  return Promise.all(
    sections.map(async (section): Promise<HandOffSection> => {
      const skipped = (why: string, atDeadline = false) => {
        const { signal } = controller;
        if (
          !signal.aborted ||
          (atDeadline && signal.reason === DEADLINE_ABORT)
        ) {
          log(
            `hand-off section ${section.heading} skipped for ${event.formId}: ` +
              why,
          );
        }
        return { heading: section.heading, lines: [] };
      };
      try {
        const lines = await withinDeadline(
          section.lines(event, items, controller.signal),
          timers,
          SECTION_DEADLINE_MS,
        );
        if (lines === TIMED_OUT) {
          const timedOut = skipped('timed out', true);
          if (!controller.signal.aborted) {
            controller.abort(DEADLINE_ABORT);
          }
          return timedOut;
        }
        return { heading: section.heading, lines };
      } catch (error: unknown) {
        return skipped(errorText(error));
      }
    }),
  );
}

// One held round or held answers: its owner, the session it is held for, its
// stop, and what tells it from another hold of the same round there: when the
// answers were held, null for a round.
interface Hold {
  ownerSessionId: string;
  presentIn: string;
  stop: HoldStop;
  answeredAt: number | null;
}

// One hold's hand-off: its route's sections, started with the round's items, and its send while the hold stands.
interface HoldHandOff {
  sections: readonly PresenterSection[];
  startSections(): Promise<readonly HandOffSection[]> | null;
  sendWhileHeld(
    sendBacksUsed: ReadonlyMap<string, number>,
    sections: readonly HandOffSection[],
  ): void;
}

// The `form-handoff` mail from forms to the presenting session of `hold` that
// carries `text` about round `formId`, saved at `savedPath`. Its key is the
// same after an app restart, so the mailbox takes a hold made again then as the
// message it already has.
function handOffRequest(
  formId: string,
  hold: Hold,
  text: string,
  savedPath: string,
): SendRequest {
  const { presentIn, stop, answeredAt } = hold;
  const key = ['form-handoff', formId, stop, presentIn];
  return {
    from: { app: 'forms' },
    to: [presentIn],
    kind: 'form-handoff',
    body: text,
    refs: [{ type: 'file', value: savedPath }],
    important: false,
    replyTo: null,
    forwardOf: null,
    answerBy: null,
    onNoAnswer: null,
    key: (answeredAt === null ? key : [...key, answeredAt]).join(':'),
    data: {
      kind: 'form-handoff',
      roundId: formId,
      ownerRowId: hold.ownerSessionId,
      stop,
    },
  };
}

// What a hand-off's send came to: the mailbox's refusal, or `presentIn`'s
// first final receipt, null when the receipts hold none for it.
type HandOffOutcome = { refusal: string } | { receipt: Receipt | null };

async function handOffOutcome(
  mailbox: Pick<MailboxMainExports, 'send'>,
  request: SendRequest,
  presentIn: string,
  clock: Clock,
  isStillHeld: () => boolean,
): Promise<HandOffOutcome> {
  for (let attempt = 1; ; attempt += 1) {
    const sentAt = clock.now();
    const key = attempt === 1 ? request.key : `${request.key}:${attempt}`;
    const sent = await mailbox.send({ ...request, key });
    if (!sent.ok) {
      return { refusal: sent.refusal };
    }
    const receipts = await sent.receipts;
    const receipt = receipts.find(({ rowId }) => rowId === presentIn) ?? null;
    const wasLostEarlier =
      receipt !== null &&
      receipt.at < sentAt &&
      takenInTurn(receipt, null) === null;
    if (!wasLostEarlier || !isStillHeld()) {
      return { receipt };
    }
  }
}

// Forms' review hold: holds an owner's round, and the user's answers to it, for its presenting session's review.
export function createReviewHold(deps: {
  sessions: Pick<
    SessionsMainExports,
    'presenterOf' | 'onPresenterChanged' | 'titles' | 'label'
  >;
  chat: Pick<ChatMainExports, 'profileOf' | 'send'>;
  mailbox: Pick<MailboxMainExports, 'send'>;
  chatSessions: KeyedSlotReader<ChatSessionInfo>;
  held: KeyedSlotWriter<readonly HeldRound[]>;
  holds(): AgentFormHolds<Round, FormBody>;
  kinds: () => readonly MainItemKind[];
  savedPath: (roundId: string) => string;
  homeDir: string;
  sendBacksOf(workerRow: string, look: string): Promise<number>;
  onTurnStarted(
    listener: (sessionId: string, turn: number) => void,
  ): Disposable;
  emit: PluginEvents<FormsMainEvents>['emit'];
  timers: Timers;
  clock: Clock;
  log: PluginLog;
}): {
  routing: AgentFormRouting<Round, FormBody>;
  presenter(
    inner: AgentFormPresenter<Round, FormBody>,
  ): AgentFormPresenter<Round, FormBody>;
  // Whether the owner's next round would be held for review now.
  reviewsFormsOf(ownerSessionId: string): boolean;
} & Disposable {
  const { sessions, chat, chatSessions, clock, log } = deps;
  const startedAt = clock.now();
  const holds = new Map<string, Hold>();
  // Each held form's sections' abort, by form id, until its hand-off is sent.
  const sectionAborts = new Map<string, AbortController>();
  const listeners = new Set<() => void>();
  const running = new Map<string, boolean>();
  const latestTurns = new Map<string, number>();
  // Each shown form's notes listener, by form id, until its first end or its
  // close: only that listener's first submit publishes the form's notes.
  const awaitingNotes = new Map<string, AgentFormListener<FormBody>>();
  // Each form's published notes, label to text, by form id: a note the user
  // submits again as it was published is not published again.
  const publishedNotes = new Map<string, Map<string, string>>();
  // The form whose submit is reaching the service now: the service closes a
  // form whose submit it holds for review inside `finish`, and that close
  // keeps the form's published notes.
  let finishingFormId: string | null = null;
  let isDisposed = false;
  for (const [key, info] of chatSessions.all()) {
    running.set(key, info.running);
  }
  const holdChanged = () => {
    // oxlint-disable-next-line unicorn/no-useless-spread -- a listener may unsubscribe while it runs; the copy keeps the Set iteration stable
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const isRunning = (sessionId: string) =>
    chatSessions.get(sessionId)?.running === true;

  const holdsFor = (route: PresenterRoute) =>
    route.reviews &&
    isRunning(route.presentIn) &&
    chat.profileOf(route.presentIn) !== null;

  const leave = (formId: string) => {
    sectionAborts.get(formId)?.abort();
    sectionAborts.delete(formId);
    const hold = holds.get(formId);
    if (hold === undefined) {
      return;
    }
    holds.delete(formId);
    const rest = (deps.held.get(hold.ownerSessionId) ?? []).filter(
      (round) => round.roundId !== formId,
    );
    if (rest.length === 0) {
      deps.held.delete(hold.ownerSessionId);
    } else {
      deps.held.set(hold.ownerSessionId, rest);
    }
  };

  // Shows a held round with the draft it opened with, or sends held answers
  // on to the owner's waiting call; a form that already moved on leaves its
  // hold.
  const release = (formId: string, hold: Hold) => {
    try {
      const service = deps.holds();
      let result: 'shown' | 'released' | 'not-held';
      if (hold.stop === 'before-user') {
        const heldForm = service.heldForm(formId);
        result =
          heldForm === null
            ? 'not-held'
            : service.present(formId, heldForm.form, null);
      } else {
        result = service.releaseAnswers(formId);
      }
      if (result === 'not-held') {
        leave(formId);
      }
    } catch (error: unknown) {
      log(`review release of ${formId} failed: ${errorText(error)}`);
      leave(formId);
    }
  };

  const handOff = (formId: string, hold: Hold, text: string) => {
    if (isDisposed) {
      return;
    }
    const { presentIn } = hold;
    const isStillHeld = () => holds.get(formId) === hold;
    const request = handOffRequest(formId, hold, text, deps.savedPath(formId));
    handOffOutcome(deps.mailbox, request, presentIn, clock, isStillHeld).then(
      (outcome) => {
        if (!isStillHeld()) {
          return;
        }
        if ('refusal' in outcome) {
          log(`review hand-off not sent to ${presentIn}: ${outcome.refusal}`);
          release(formId, hold);
          return;
        }
        const { receipt } = outcome;
        const taken =
          receipt === null
            ? null
            : takenInTurn(receipt, latestTurns.get(presentIn) ?? null);
        if (taken === null) {
          log(
            `review hand-off to ${presentIn} ${receipt?.state ?? 'missing'}: ` +
              `${formId} released`,
          );
          release(formId, hold);
          return;
        }
        const isFromEarlierRun = receipt !== null && receipt.at < startedAt;
        const turn = isFromEarlierRun ? EARLIER_RUN_TURN : taken.turn;
        if (turn === null) {
          return;
        }
        const owner = hold.ownerSessionId;
        deps.held.set(
          owner,
          (deps.held.get(owner) ?? []).map((round) =>
            round.roundId === formId
              ? { ...round, handedOffTurn: turn }
              : round,
          ),
        );
      },
      (error: unknown) => {
        log(`review hand-off not sent to ${presentIn}: ${errorText(error)}`);
        if (isStillHeld()) {
          release(formId, hold);
        }
      },
    );
  };

  // Holds `form` at `stop` for its route's presenting session; an owner with no route logs `noRoute` and gets null.
  const holdAt = (
    form: HeldAgentForm<Round>,
    stop: HoldStop,
    answeredAt: number | null,
    noRoute: string,
    write: (hand: HandOff) => string | null,
  ): HoldHandOff | null => {
    const owner = form.ownerSessionId;
    const route = sessions.presenterOf(owner);
    if (route === null) {
      log(noRoute);
      return null;
    }
    const { presentIn } = route;
    deps.held.set(owner, [
      ...(deps.held.get(owner) ?? []).filter(
        (round) => round.roundId !== form.formId,
      ),
      {
        roundId: form.formId,
        presentIn,
        stop,
        heading: form.form.heading,
        handedOffTurn: null,
      },
    ]);
    const hold: Hold = { ownerSessionId: owner, presentIn, stop, answeredAt };
    sectionAborts.get(form.formId)?.abort();
    const sectionAbort = new AbortController();
    sectionAborts.set(form.formId, sectionAbort);
    holds.set(form.formId, hold);
    const title = ownerTitle(sessions, owner);
    const event: PresenterFormStop = {
      stop,
      ownerSessionId: owner,
      presentIn,
      formId: form.formId,
      heading: form.form.heading,
    };
    const lines = hookLines(route.hooks, event, log);
    const sections = route.sections ?? [];
    const isStillHeld = () => holds.get(form.formId) === hold;
    const releaseIfStillHeld = () => {
      if (isStillHeld()) {
        release(form.formId, hold);
      }
    };
    const stopWaitingOnSections = () => {
      if (sectionAborts.get(form.formId) === sectionAbort) {
        sectionAborts.delete(form.formId);
      }
    };
    const buildOrRelease = <T>(build: () => T): T | null => {
      try {
        return build();
      } catch (error: unknown) {
        log(`${handOffFailure(form.formId)}: ${errorText(error)}`);
        releaseIfStillHeld();
        return null;
      }
    };
    const startSections = () => {
      const items = buildOrRelease(() =>
        handOffItemsOf(deps.kinds(), form.form),
      );
      if (items === null) {
        stopWaitingOnSections();
        return null;
      }
      return sectionLinesOf(
        sections,
        event,
        items,
        sectionAbort,
        deps.timers,
        log,
      );
    };
    const sendWhileHeld = (
      sendBacksUsed: ReadonlyMap<string, number>,
      written: readonly HandOffSection[],
    ) => {
      if (!isStillHeld()) {
        return;
      }
      stopWaitingOnSections();
      buildOrRelease(() => {
        const text = write({
          ownerTitle: title,
          ownerId: owner,
          roundId: form.formId,
          round: form.form,
          hookLines: lines,
          sections: written,
          savedPath: deps.savedPath(form.formId),
          homeDir: deps.homeDir,
          pagePictures: form.pagePictures,
          sendBacksUsed,
        });
        if (text === null) {
          releaseIfStillHeld();
          return;
        }
        const length = Array.from(text).length;
        if (length > HAND_OFF_MAX_POINTS) {
          log(
            `review hand-off of ${form.formId} is ${length} characters, ` +
              `over its ${HAND_OFF_MAX_POINTS} cap: sent whole`,
          );
        }
        handOff(form.formId, hold, text);
      });
    };
    return { sections, startSections, sendWhileHeld };
  };

  // Each title's send-backs used by `owner`; a read that rejects logs and
  // counts 0.
  const sendBacksUsedOf = async (
    formId: string,
    owner: string,
    titles: readonly string[],
  ): Promise<ReadonlyMap<string, number>> => {
    const counted = await Promise.all(
      titles.map(async (title) => {
        try {
          return [title, await deps.sendBacksOf(owner, title)] as const;
        } catch (error: unknown) {
          log(
            `look verdicts not read for the hand-off of ${formId}: ` +
              errorText(error),
          );
          return [title, 0] as const;
        }
      }),
    );
    return new Map(counted);
  };

  const heldRound = (form: HeldAgentForm<Round>) => {
    const holding = holdAt(
      form,
      'before-user',
      null,
      `held form ${form.formId} has no route`,
      (hand) => handOffText(deps.kinds(), hand),
    );
    if (holding === null) {
      return;
    }
    const titles = lookQuestions(deps.kinds(), form.form).map(
      (look) => look.title,
    );
    const hasSections = holding.sections.length > 0;
    if (titles.length === 0 && !hasSections) {
      holding.sendWhileHeld(new Map(), []);
      return;
    }
    const written = hasSections ? holding.startSections() : [];
    if (written === null) {
      return;
    }
    const sendBacksUsed =
      titles.length === 0
        ? new Map<string, number>()
        : sendBacksUsedOf(form.formId, form.ownerSessionId, titles);
    void Promise.all([sendBacksUsed, written]).then(([used, sections]) =>
      holding.sendWhileHeld(used, sections),
    );
  };

  const answersHeld = (answers: HeldAgentAnswers<Round, FormBody>) =>
    holdAt(
      answers,
      'after-user',
      answers.answeredAt,
      `held answers ${answers.formId} have no route`,
      (hand) => {
        const kinds = deps.kinds();
        const whole = wholeOf(kinds, answers.form, answers.body);
        const parts = answerPartsOrNull(
          kinds,
          whole.round,
          whole.body,
          handOffFailure(answers.formId),
          log,
        );
        return parts === null
          ? null
          : answersHandOffText(kinds, {
              ...hand,
              round: whole.round,
              parts,
              body: whole.body,
              returned: answers.form.returned?.callouts ?? [],
            });
      },
    )?.sendWhileHeld(new Map(), []);

  // The service holds a submit for review inside `finish`, before it
  // returns; the after-user hand-off then carries the answers in the copy's
  // place.
  const withAnswerCopy = (
    form: PresentedAgentForm<Round, FormBody>,
    listener: AgentFormListener<FormBody>,
  ): AgentFormListener<FormBody> => ({
    draft: (body) => listener.draft(body),
    cancel: () => listener.cancel(),
    finish: (end) => {
      listener.finish(end);
      const isHeldForReview = holds.get(form.formId)?.stop === 'after-user';
      const hasNoCopy =
        end.kind !== 'submitted' ||
        isHeldForReview ||
        chat.profileOf(form.sessionId) === null;
      if (hasNoCopy) {
        return;
      }
      const whole = wholeOf(deps.kinds(), form.form, end.body);
      const parts = answerPartsOrNull(
        deps.kinds(),
        whole.round,
        whole.body,
        `answer copy of ${form.formId} not built`,
        log,
      );
      if (parts === null) {
        return;
      }
      const title = ownerTitle(sessions, form.ownerSessionId);
      const text = appNoteBlock(
        'forms',
        answerCopyText(title, form.form, parts),
      );
      chat
        .send(form.sessionId, { text, images: [], byUser: true })
        .catch((error: unknown) =>
          log(`answer copy not sent to ${form.sessionId}: ${errorText(error)}`),
        );
    },
  });

  // Publishes the notes of a submit before the service sees it: the service
  // holds a submit for review, and sends its hand-off, inside `finish`. Only
  // the shown form's first end, before it closes, can publish. A first end
  // the service does not hold for review drops the form's published notes.
  const withNotesEvent = (
    form: PresentedAgentForm<Round, FormBody>,
    listener: AgentFormListener<FormBody>,
  ): AgentFormListener<FormBody> => {
    const notesListener: AgentFormListener<FormBody> = {
      draft: (body) => listener.draft(body),
      cancel: () => listener.cancel(),
      finish: (end) => {
        const isFirstEnd = awaitingNotes.get(form.formId) === notesListener;
        if (isFirstEnd) {
          awaitingNotes.delete(form.formId);
        }
        if (isFirstEnd && end.kind === 'submitted') {
          publishNotes(form, end.body);
        }
        finishingFormId = form.formId;
        try {
          listener.finish(end);
        } finally {
          finishingFormId = null;
        }
        const isHeldForReview = holds.get(form.formId)?.stop === 'after-user';
        if (isFirstEnd && !isHeldForReview) {
          publishedNotes.delete(form.formId);
        }
      },
    };
    awaitingNotes.set(form.formId, notesListener);
    return notesListener;
  };

  // Publishes the notes in the submitted `body` not already published for the
  // form, so a returned form's earlier notes, left as they were, are not
  // published again, while a draft's note the user never submitted is.
  const publishNotes = (
    form: PresentedAgentForm<Round, FormBody>,
    body: FormBody,
  ) => {
    const published =
      publishedNotes.get(form.formId) ?? new Map<string, string>();
    let notes: FormNote[];
    try {
      notes = formNotesOf(deps.kinds(), form.form, body).filter(
        (note) => published.get(note.label) !== note.text,
      );
    } catch (error: unknown) {
      log(`form notes of ${form.formId} not read: ${errorText(error)}`);
      return;
    }
    if (notes.length === 0) {
      return;
    }
    for (const note of notes) {
      published.set(note.label, note.text);
    }
    publishedNotes.set(form.formId, published);
    deps.emit('notesSubmitted', {
      roundId: form.formId,
      heading: (form.form.returned?.whole ?? form.form).heading,
      ownerRowId: form.ownerSessionId,
      presenterRowId: form.sessionId,
      notes,
    });
  };

  // Records the notes of the `submitted` answers to `round` as published: they
  // went out when those answers were submitted, so the form shown again, then
  // submitted with them as they were, does not publish them again.
  const seedPublishedNotes = (
    formId: string,
    round: Round,
    submitted: FormBody,
  ) => {
    try {
      publishedNotes.set(
        formId,
        new Map(
          formNotesOf(deps.kinds(), round, submitted).map(
            (note) => [note.label, note.text] as const,
          ),
        ),
      );
    } catch (error: unknown) {
      log(`form notes of ${formId} not read: ${errorText(error)}`);
    }
  };

  const subscriptions: Disposable[] = [
    chatSessions.on((key, info) => {
      const isNowRunning = info?.running === true;
      if ((running.get(key) ?? false) === isNowRunning) {
        return;
      }
      if (info === undefined) {
        running.delete(key);
        latestTurns.delete(key);
      } else {
        running.set(key, isNowRunning);
      }
      holdChanged();
    }),
    deps.onTurnStarted((sessionId, turn) => latestTurns.set(sessionId, turn)),
  ];

  return {
    routing: presenterRouting<Round, FormBody>({
      routes: sessions,
      label: (owner) => `Form from ${ownerTitle(sessions, owner)}`,
      hold: holdsFor,
      held: heldRound,
      holdAnswers: holdsFor,
      answersHeld,
      onHoldChanged: (listener) => {
        listeners.add(listener);
        return { dispose: () => listeners.delete(listener) };
      },
    }),
    presenter: (inner) => ({
      show: (form, listener) => {
        leave(form.formId);
        const { returned } = form.form;
        const isSeeded = publishedNotes.has(form.formId);
        if (!isSeeded && returned !== undefined) {
          seedPublishedNotes(form.formId, returned.whole, returned.body);
        } else if (!isSeeded && form.lastSubmitted !== undefined) {
          seedPublishedNotes(form.formId, form.form, form.lastSubmitted);
        }
        inner.show(
          form,
          withNotesEvent(
            form,
            form.sessionId === form.ownerSessionId
              ? listener
              : withAnswerCopy(form, listener),
          ),
        );
      },
      close: (formId) => {
        leave(formId);
        awaitingNotes.delete(formId);
        if (finishingFormId !== formId) {
          publishedNotes.delete(formId);
        }
        inner.close(formId);
      },
    }),
    reviewsFormsOf: (ownerSessionId) => {
      const route = sessions.presenterOf(ownerSessionId);
      return route !== null && holdsFor(route);
    },
    dispose: () => {
      isDisposed = true;
      for (const subscription of subscriptions) {
        subscription.dispose();
      }
      listeners.clear();
      for (const sectionAbort of sectionAborts.values()) {
        sectionAbort.abort();
      }
      sectionAborts.clear();
      awaitingNotes.clear();
      publishedNotes.clear();
    },
  };
}
