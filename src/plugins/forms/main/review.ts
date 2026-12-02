import type { MessageNotice, UserMessage } from '../../../contracts/agent';
import type {
  AgentFormHolds,
  AgentFormListener,
  AgentFormPresenter,
  AgentFormRouting,
  HeldAgentAnswers,
  HeldAgentForm,
  PresentedAgentForm,
} from '../../../contracts/agent-forms';
import type { Disposable } from '../../../contracts/disposable';
import type { PluginLog } from '../../../contracts/log';
import type { PresenterRoute } from '../../../contracts/presenter-route';
import type {
  KeyedSlotReader,
  KeyedSlotWriter,
} from '../../../contracts/state';
import { presenterRouting } from '../../../shared/agent-forms/presenter-routing';
import { cutToCodePoints } from '../../../shared/cut-to-code-points';
import { errorText } from '../../../shared/error-text';
import { isJsonObject } from '../../../shared/json';
import { hookLines } from '../../../shared/presenter-hooks';
import type { ChatMainExports, ChatSessionInfo } from '../../chat/contract';
import {
  editableTitle,
  type SessionsMainExports,
} from '../../sessions/contract';
import type { FormBody, HeldRound, MainItemKind, Round } from '../contract';
import {
  ROUND_ANSWER_TOOL,
  ROUND_PASS_TOOL,
  ROUND_RELEASE_TOOL,
  ROUND_RETURN_TOOL,
} from './mcp-wording';
import { bodyEntries, itemsOf, readFormBody } from './round';

// The most code points a hand-off message writes with its item lines; a
// longer one points to the saved round instead.
const HAND_OFF_MAX_POINTS = 4000;

// The most code points of the round's heading a review notice's summary quotes.
const NOTICE_HEADING_MAX = 200;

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

// What a hand-off message names: the owner, the round, the route's hook lines
// for the stop, and the saved round a long message points to.
interface HandOff {
  ownerTitle: string;
  ownerId: string;
  roundId: string;
  round: Round;
  hookLines: readonly string[];
  savedPath: string;
}

// The message a reviewing session gets when the owner's round is held for it,
// the `before-user` hand-off: the round, its items through each kind's
// `reviewText`, the route's `before-user` hook lines and the tools to call
// next.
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
  const write = (items: readonly string[]) =>
    [
      `A form from "${hand.ownerTitle}" (row ${hand.ownerId}) waits for your ` +
        `review: round ${hand.roundId}, "${round.heading}".`,
      ...(round.overview === '' ? [] : [round.overview]),
      ...items,
      ...hand.hookLines,
      `Next: call ${ROUND_PASS_TOOL} with round_id ${hand.roundId}, or ` +
        `${ROUND_ANSWER_TOOL} for the items you are sure of.`,
    ].join('\n');
  const full = write(['Items:', ...itemLines]);
  if (Array.from(full).length <= HAND_OFF_MAX_POINTS) {
    return full;
  }
  const count = itemLines.length;
  return write([
    `Items: ${count} item${count !== 1 ? 's' : ''}; read them in the saved ` +
      `round ${hand.savedPath}.`,
  ]);
}

// One item's pick in the user's answers, read from its kind's result.
function pickText(kind: MainItemKind, item: unknown, entry: unknown): string {
  const result = kind.result(item, entry);
  const fields = isJsonObject(result) ? result : {};
  const notes =
    typeof fields.notes === 'string' && fields.notes !== ''
      ? ` (${fields.notes})`
      : '';
  switch (kind.status?.(result) ?? 'untouched') {
    case 'not_applicable':
      return `n/a${notes}`;
    case 'untouched':
      return `unanswered${notes}`;
    case 'answered': {
      const action = typeof fields.action === 'string' ? fields.action : '';
      const pick =
        typeof fields.choice === 'number' && fields.choice > 0
          ? String(fields.choice)
          : action;
      return `${pick}${notes}`;
    }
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

// The one-line copy of the user's answers the reviewing session gets when they
// are not held for its review: one part per item of each answerable kind, in
// kind then item order.
export function answerCopyText(
  kinds: readonly MainItemKind[],
  ownerTitle: string,
  round: Round,
  body: FormBody,
): string {
  const parts = answerParts(kinds, round, body);
  const head = `The user answered "${ownerTitle}"'s form "${round.heading}"`;
  return parts.length === 0 ? `${head}.` : `${head}: ${parts.join(', ')}.`;
}

// The message a reviewing session gets when the user's answers to the owner's
// round are held for it, the `after-user` hand-off: the user's picks as the
// answer copy reads them, the form note, the route's `after-user` hook lines
// and the tools to call next.
export function answersHandOffText(
  kinds: readonly MainItemKind[],
  hand: HandOff & { body: FormBody },
): string {
  const answerLines = answerParts(kinds, hand.round, hand.body).map(
    (part) => `- ${part}`,
  );
  const { note } = hand.body;
  const write = (answers: readonly string[]) =>
    [
      `The user answered the form from "${hand.ownerTitle}" (row ` +
        `${hand.ownerId}): round ${hand.roundId}, "${hand.round.heading}".`,
      ...answers,
      ...hand.hookLines,
      `Next: call ${ROUND_RELEASE_TOOL} with round_id ${hand.roundId} to ` +
        `send the answers on unchanged, or ${ROUND_RETURN_TOOL} with ` +
        `round_id ${hand.roundId} and one callout per item you question.`,
    ].join('\n');
  const full = write([
    'Answers:',
    ...answerLines,
    ...(note === '' ? [] : [`Form note: ${note}`]),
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

// The `handoff` notice of a message forms sends a presenting session about the
// owner's round: a hand-off at its stop, or the answer copy. `sendId` is new
// for each send, and across forms starts: chat keeps a notice id for the row's
// whole app run, so a repeat after a forms restart would pass as already seen.
export function reviewNotice(
  formId: string,
  sent: HoldStop | 'copy',
  sendId: string,
  ownerTitle: string,
  heading: string,
): MessageNotice {
  const quoted = `"${cutToCodePoints(heading, NOTICE_HEADING_MAX)}"`;
  return {
    id: `form:${formId}:${sent}:${sendId}`,
    from: ownerTitle,
    kind: 'handoff',
    summary:
      sent === 'before-user'
        ? `form ${quoted} waits for review`
        : `the user answered ${quoted}`,
  };
}

// One held round or held answers: its owner, the session it is held for, its
// stop, and the turn of that session that took its hand-off in, null until
// the hand-off settles.
interface Hold {
  ownerSessionId: string;
  presentIn: string;
  stop: HoldStop;
  turn: number | null;
}

// Forms' review hold: the agents' service's routing over sessions' presenter
// routes, holding an owner's round, and the user's submit of it, while its
// route reviews and the presenting session has a chat profile and its process
// runs; each held round or held answers go into `held` under its owner with
// their stop, and the presenting session gets that stop's hand-off message
// by `sendForReview`, with its `reviewNotice`. A presenting session whose
// process stops releases every hold it presents; a turn end of it releases
// each hold whose hand-off that turn took in, and a hand-off that no turn took
// in, or whose turn already ended, releases its hold at once. A released round
// shows in the presenting session's popup with the draft it opened with, and
// released answers go to the owner's waiting call unchanged. `presenter` wraps
// the service's presenter: a round leaves `held` when it shows or closes, and
// a routed round the user submits whose answers are not held sends the
// presenting session the answer copy, with its notice. A release that throws
// logs and leaves the other holds to release. `held` starts empty; `holds` is
// read only when a hand-off settles or a turn ends.
export function createReviewHold(deps: {
  sessions: Pick<
    SessionsMainExports,
    'presenterOf' | 'onPresenterChanged' | 'titles' | 'label'
  >;
  chat: Pick<ChatMainExports, 'profileOf' | 'send' | 'sendForReview'>;
  chatSessions: KeyedSlotReader<ChatSessionInfo>;
  held: KeyedSlotWriter<readonly HeldRound[]>;
  // chat's `turnFinished` with the number of the turn it ends.
  onTurnFinished(
    listener: (sessionId: string, turn: number) => void,
  ): Disposable;
  holds(): AgentFormHolds<Round, FormBody>;
  kinds: () => readonly MainItemKind[];
  randomHex: () => string;
  savedPath: (roundId: string) => string;
  log: PluginLog;
}): {
  routing: AgentFormRouting<Round, FormBody>;
  presenter(
    inner: AgentFormPresenter<Round, FormBody>,
  ): AgentFormPresenter<Round, FormBody>;
} & Disposable {
  const { sessions, chat, chatSessions, log } = deps;
  const holds = new Map<string, Hold>();
  // Presenting session → the turn that last finished in it, while its process
  // runs.
  const lastFinishedTurn = new Map<string, number>();
  const listeners = new Set<() => void>();
  const running = new Map<string, boolean>();
  // Names this forms start in its notice ids, which chat keeps across a forms
  // restart; `sendCount` numbers the sends of the start.
  const startId = deps.randomHex();
  let sendCount = 0;
  const notice = (
    formId: string,
    sent: HoldStop | 'copy',
    owner: string,
    heading: string,
  ) => {
    sendCount += 1;
    return reviewNotice(
      formId,
      sent,
      `${startId}-${sendCount}`,
      owner,
      heading,
    );
  };
  for (const [key, info] of chatSessions.all()) {
    running.set(key, info.running);
  }
  const holdChanged = () => {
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
            : service.present(formId, heldForm.form, null, null);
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

  const handOff = (formId: string, hold: Hold, message: UserMessage) => {
    const { presentIn } = hold;
    const isStillHeld = () => holds.get(formId) === hold;
    chat.sendForReview(presentIn, message).then(
      (turn) => {
        if (!isStillHeld()) {
          return;
        }
        if (turn === null) {
          log(
            `review hand-off to ${presentIn} not taken in: ${formId} released`,
          );
          release(formId, hold);
          return;
        }
        hold.turn = turn;
        const hasTurnEnded = turn <= (lastFinishedTurn.get(presentIn) ?? 0);
        if (hasTurnEnded) {
          release(formId, hold);
        }
      },
      (error: unknown) => {
        log(`review hand-off not sent to ${presentIn}: ${errorText(error)}`);
        if (isStillHeld()) {
          release(formId, hold);
        }
      },
    );
  };

  // Holds `form` at `stop` for its route's presenting session: writes its
  // `held` entry and its Hold, then sends that session the hand-off `write`
  // makes with the route's hook lines for `stop`. An owner with no route logs
  // `noRoute` and holds nothing.
  const holdAt = (
    form: HeldAgentForm<Round>,
    stop: HoldStop,
    noRoute: string,
    write: (hand: HandOff) => string,
  ) => {
    const owner = form.ownerSessionId;
    const route = sessions.presenterOf(owner);
    if (route === null) {
      log(noRoute);
      return;
    }
    const { presentIn } = route;
    deps.held.set(owner, [
      ...(deps.held.get(owner) ?? []).filter(
        (round) => round.roundId !== form.formId,
      ),
      { roundId: form.formId, presentIn, stop },
    ]);
    const hold: Hold = {
      ownerSessionId: owner,
      presentIn,
      stop,
      turn: null,
    };
    holds.set(form.formId, hold);
    const title = ownerTitle(sessions, owner);
    const text = write({
      ownerTitle: title,
      ownerId: owner,
      roundId: form.formId,
      round: form.form,
      hookLines: hookLines(
        route.hooks,
        {
          stop,
          ownerSessionId: owner,
          presentIn,
          formId: form.formId,
          heading: form.form.heading,
        },
        log,
      ),
      savedPath: deps.savedPath(form.formId),
    });
    handOff(form.formId, hold, {
      text,
      images: [],
      notice: notice(form.formId, stop, title, form.form.heading),
    });
  };

  const heldRound = (form: HeldAgentForm<Round>) =>
    holdAt(
      form,
      'before-user',
      `held form ${form.formId} has no route`,
      (hand) => handOffText(deps.kinds(), hand),
    );

  const answersHeld = (answers: HeldAgentAnswers<Round, FormBody>) =>
    holdAt(
      answers,
      'after-user',
      `held answers ${answers.formId} have no route`,
      (hand) =>
        answersHandOffText(deps.kinds(), { ...hand, body: answers.body }),
    );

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
      const title = ownerTitle(sessions, form.ownerSessionId);
      const text = answerCopyText(deps.kinds(), title, form.form, end.body);
      chat
        .send(form.sessionId, {
          text,
          images: [],
          notice: notice(form.formId, 'copy', title, form.form.heading),
        })
        .catch((error: unknown) =>
          log(`answer copy not sent to ${form.sessionId}: ${errorText(error)}`),
        );
    },
  });

  const subscriptions: Disposable[] = [
    chatSessions.on((key, info) => {
      const isNowRunning = info?.running === true;
      if ((running.get(key) ?? false) === isNowRunning) {
        return;
      }
      if (info === undefined) {
        running.delete(key);
      } else {
        running.set(key, isNowRunning);
      }
      if (!isNowRunning) {
        lastFinishedTurn.delete(key);
      }
      holdChanged();
    }),
    deps.onTurnFinished((sessionId, turn) => {
      lastFinishedTurn.set(sessionId, turn);
      const ended = [...holds].filter(
        ([, hold]) => hold.presentIn === sessionId && hold.turn === turn,
      );
      for (const [formId, hold] of ended) {
        release(formId, hold);
      }
    }),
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
        inner.show(
          form,
          form.sessionId === form.ownerSessionId
            ? listener
            : withAnswerCopy(form, listener),
        );
      },
      close: (formId) => {
        leave(formId);
        inner.close(formId);
      },
    }),
    dispose: () => {
      for (const subscription of subscriptions) {
        subscription.dispose();
      }
      listeners.clear();
    },
  };
}
