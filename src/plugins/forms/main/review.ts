import type { UserMessage } from '../../../contracts/agent';
import type {
  AgentFormListener,
  AgentFormPresenter,
  AgentFormRouting,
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
import { ROUND_ANSWER_TOOL, ROUND_PASS_TOOL } from './mcp-wording';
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

// The message a reviewing session gets when the owner's round is held for it,
// the `before-user` hand-off: the round, its items through each kind's
// `reviewText`, the route's `before-user` hook lines and the tools to call
// next.
export function handOffText(
  kinds: readonly MainItemKind[],
  hand: {
    ownerTitle: string;
    ownerId: string;
    roundId: string;
    round: Round;
    hookLines: readonly string[];
    savedPath: string;
  },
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

// One item's pick in an answer copy, read from its kind's result.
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

// The one-line copy of the user's answers the reviewing session gets: one part
// per item of each answerable kind, in kind then item order.
export function answerCopyText(
  kinds: readonly MainItemKind[],
  ownerTitle: string,
  round: Round,
  body: FormBody,
): string {
  const read = readFormBody(kinds, round, body);
  const parts = kinds
    .filter((kind) => kind.spec.answerable)
    .flatMap((kind) => {
      const entries = bodyEntries(read, kind);
      return itemsOf(round, kind).map(
        (item, i) =>
          `${kind.noun} ${i + 1} → ${pickText(kind, item, entries[i])}`,
      );
    });
  const head = `The user answered "${ownerTitle}"'s form "${round.heading}"`;
  return parts.length === 0 ? `${head}.` : `${head}: ${parts.join(', ')}.`;
}

// One held round: its owner and the session it is held for. `armed` once the
// hand-off reached that session's turn; `armsOnTurnStart` once the hand-off
// went by `send`, until the turn it starts.
interface Hold {
  ownerSessionId: string;
  presentIn: string;
  armed: boolean;
  armsOnTurnStart: boolean;
}

// Forms' review hold: the agents' service's routing over sessions' presenter
// routes, holding an owner's round while its route reviews and the presenting
// session's process runs; each held round goes into `held` under its owner and
// the presenting session gets the hand-off message. A presenting session whose
// process stops, or whose turn that had the hand-off ends, releases its held
// rounds to its popup. `presenter` wraps the service's presenter: a round
// leaves `held` when it shows or closes, and a routed round the user submits
// sends the presenting session the answer copy. `held` starts empty.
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

  const heldRound = (form: HeldAgentForm<Round>) => {
    const owner = form.ownerSessionId;
    const route = sessions.presenterOf(owner);
    if (route === null) {
      log(`held form ${form.formId} has no route`);
      return;
    }
    deps.held.set(owner, [
      ...(deps.held.get(owner) ?? []).filter(
        (round) => round.roundId !== form.formId,
      ),
      { roundId: form.formId, presentIn: route.presentIn },
    ]);
    const hold: Hold = {
      ownerSessionId: owner,
      presentIn: route.presentIn,
      armed: false,
      armsOnTurnStart: false,
    };
    holds.set(form.formId, hold);
    if (chat.profileOf(route.presentIn) === null) {
      return;
    }
    const text = handOffText(deps.kinds(), {
      ownerTitle: ownerTitle(sessions, owner),
      ownerId: owner,
      roundId: form.formId,
      round: form.form,
      hookLines: hookLines(
        route.hooks,
        {
          stop: 'before-user',
          ownerSessionId: owner,
          presentIn: route.presentIn,
          formId: form.formId,
          heading: form.form.heading,
        },
        log,
      ),
      savedPath: deps.savedPath(form.formId),
    });
    handOff(hold, { text, images: [] });
  };

  const withAnswerCopy = (
    form: PresentedAgentForm<Round, FormBody>,
    listener: AgentFormListener<FormBody>,
  ): AgentFormListener<FormBody> => ({
    draft: (body) => listener.draft(body),
    cancel: () => listener.cancel(),
    finish: (end) => {
      listener.finish(end);
      if (end.kind !== 'submitted' || chat.profileOf(form.sessionId) === null) {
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
