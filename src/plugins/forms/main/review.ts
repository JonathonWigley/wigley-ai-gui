import type { UserMessage } from '../../../contracts/agent';
import type {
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

// One held round or held answers: its owner, the session it is held for and
// its stop. `armed` once the hand-off reached that session's turn;
// `armsOnTurnStart` once the hand-off went by `send`, until the turn it
// starts.
interface Hold {
  ownerSessionId: string;
  presentIn: string;
  stop: HoldStop;
  armed: boolean;
  armsOnTurnStart: boolean;
}

// Forms' review hold: the agents' service's routing over sessions' presenter
// routes, holding an owner's round, and the user's submit of it, while its
// route reviews and the presenting session's process runs; each held round or
// held answers go into `held` under its owner with their stop, and the
// presenting session gets that stop's hand-off message. A presenting session
// whose process stops, or whose turn that had a hand-off ends, releases its
// held rounds to its popup and its held answers to the owner's waiting call
// unchanged. `presenter` wraps the service's presenter: a round leaves `held`
// when it shows or closes, and a routed round the user submits whose answers
// are not held sends the presenting session the answer copy. `held` starts
// empty.
export function createReviewHold(deps: {
  sessions: Pick<
    SessionsMainExports,
    'presenterOf' | 'onPresenterChanged' | 'titles' | 'label'
  >;
  chat: Pick<ChatMainExports, 'profileOf' | 'send' | 'sendIntoTurn'>;
  chatSessions: KeyedSlotReader<ChatSessionInfo>;
  held: KeyedSlotWriter<readonly HeldRound[]>;
  // chat's `turnStarted` and `turnFinished`, as chatroom's delivery takes `onTurnFinished`.
  onTurnStarted(listener: (sessionId: string) => void): Disposable;
  onTurnFinished(listener: (sessionId: string) => void): Disposable;
  kinds: () => readonly MainItemKind[];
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
  const released = new Set<string>();
  const listeners = new Set<() => void>();
  const running = new Map<string, boolean>();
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
    !released.has(route.presentIn);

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

  const handOff = (hold: Hold, message: UserMessage) => {
    const { presentIn } = hold;
    chat
      .sendIntoTurn(presentIn, message)
      .then((joined) => {
        if (joined) {
          hold.armed = true;
          return undefined;
        }
        hold.armsOnTurnStart = true;
        return chat.send(presentIn, message);
      })
      .catch((error: unknown) =>
        log(`review hand-off not sent to ${presentIn}: ${errorText(error)}`),
      );
  };

  // Holds `form` at `stop` for its route's presenting session: writes its
  // `held` entry and its Hold, then sends that session the hand-off `write`
  // makes with the route's hook lines for `stop`, unless the session has no
  // chat. An owner with no route logs `noRoute` and holds nothing.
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
      armed: false,
      armsOnTurnStart: false,
    };
    holds.set(form.formId, hold);
    if (chat.profileOf(presentIn) === null) {
      return;
    }
    const text = write({
      ownerTitle: ownerTitle(sessions, owner),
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
    handOff(hold, { text, images: [] });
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
      const text = answerCopyText(
        deps.kinds(),
        ownerTitle(sessions, form.ownerSessionId),
        form.form,
        end.body,
      );
      chat
        .send(form.sessionId, { text, images: [] })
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
      holdChanged();
    }),
    deps.onTurnStarted((sessionId) => {
      for (const hold of holds.values()) {
        if (hold.presentIn === sessionId && hold.armsOnTurnStart) {
          hold.armed = true;
          hold.armsOnTurnStart = false;
        }
      }
    }),
    deps.onTurnFinished((sessionId) => {
      const hasArmedHold = [...holds.values()].some(
        (hold) => hold.presentIn === sessionId && hold.armed,
      );
      if (!hasArmedHold) {
        return;
      }
      released.add(sessionId);
      try {
        holdChanged();
      } finally {
        released.delete(sessionId);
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
