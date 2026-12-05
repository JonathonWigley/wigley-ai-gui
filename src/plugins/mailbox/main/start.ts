import type { Disposable } from '../../../contracts/disposable';
import type {
  ChannelShape,
  MainApi,
  MainPart,
  QualifiedEvents,
} from '../../../contracts/plugin';
import { errorText } from '../../../shared/error-text';
import { createListeners } from '../../../shared/listeners';
import {
  type ChatMainEvents,
  chatMainKey,
  chatSessionSlot,
} from '../../chat/contract';
import {
  EMPTY_MANAGERS_STATE,
  managersStateSlot,
} from '../../managers/contract';
import {
  editableTitle,
  type SessionsMainEvents,
  sessionsMainKey,
  sessionsRowsSlot,
} from '../../sessions/contract';
import {
  type LinesState,
  type MailboxMainEvents,
  type MailboxMainExports,
  type MailMessage,
  mailboxViewsSlot,
  type Receipt,
  type SendRequest,
  type SendResult,
} from '../contract';
import { mailboxManifest } from '../manifest';
import { startAppEvents } from './app-events';
import { createChatTransport } from './chat-transport';
import { createDeliveryQueue, type DeliveryQueue } from './delivery';
import { registerDemoSteps } from './demo-steps';
import { createJsonlMailStore } from './jsonl-mail-store';
import { dayOf, type MailStore } from './mail-store';
import { createMailboxService, type MailboxCore } from './mailbox-service';
import { createMemoryMailStore } from './memory-mail-store';
import { daysToDelete } from './retention';

type MailboxApi = MainApi<
  typeof mailboxManifest,
  ChannelShape,
  MailboxMainEvents,
  QualifiedEvents<'sessions', SessionsMainEvents> &
    QualifiedEvents<'chat', ChatMainEvents>
>;

// How often retention looks for old day files after the one at start.
const RETENTION_INTERVAL_MS = 86_400_000;

// One mailbox: its service and the delivery under it.
interface Mailbox {
  service: MailboxCore;
  delivery: DeliveryQueue & Disposable;
}

// The demo step's mailbox and the rows whose sends and views go to it.
interface Stage {
  rows: ReadonlySet<string>;
  mailbox: Mailbox;
}

// Keeps every message in the store in plugin data and delivers it through
// chat's transport: loads the logs, waits for chat's restore, owes the
// loaded mail again (dropping a closed row's, recording a `record` message
// with no receipt) and tries every row; emits each receipt as
// `mailbox.receipt`; publishes each live row's Messages section to
// `mailbox.views`; holds and releases rows for the stop hold; sends
// `question-unanswered` once a question's deadline passes; deletes old day
// files at start and daily. A demo stage's rows send and show through a
// memory mailbox while it is held.
export const mailboxMainPart: MainPart<typeof mailboxManifest> = {
  manifest: mailboxManifest,
  start(api: MailboxApi) {
    const { services } = api;
    const { log, clock, timers } = services;
    const sessions = api.dependency(sessionsMainKey);
    const chat = api.dependency(chatMainKey);
    const rowsSlot = api.state.read(sessionsRowsSlot);
    const chatSlot = api.state.read(chatSessionSlot);
    const managersSlot = api.state.read(managersStateSlot);
    const viewsSlot = api.state.publish(mailboxViewsSlot);
    const store = createJsonlMailStore({ files: api.data, log });
    const sent = createListeners<MailMessage>();
    let real: Mailbox | null = null;
    let stage: Stage | null = null;
    let appEvents: Disposable | null = null;
    let retentionTimer: number | null = null;
    let isStopped = false;

    const titleOf = (rowId: string): string => {
      const titles = sessions.titles(rowId);
      const title = titles === null ? '' : editableTitle(titles);
      return title !== ''
        ? title
        : (sessions.label(rowId) ?? `session ${rowId}`);
    };
    const liveRows = (): readonly string[] => [...rowsSlot.all().keys()];
    const lines = (): LinesState => managersSlot.get() ?? EMPTY_MANAGERS_STATE;
    const limits = () => {
      const { bodyCap, sendsPerMinute } = api.settings();
      return { bodyCap, sendsPerMinute };
    };

    const mailboxOf = (rowId: string): Mailbox | null =>
      stage !== null && stage.rows.has(rowId) ? stage.mailbox : real;

    const publishView = (rowId: string): void => {
      const mailbox = mailboxOf(rowId);
      const isShown =
        !isStopped &&
        mailbox !== null &&
        mailbox.service.liveRows().includes(rowId);
      if (isShown) {
        viewsSlot.set(rowId, mailbox.service.view(rowId));
      }
    };
    const publishViews = (rowIds: readonly string[]): void =>
      rowIds.forEach(publishView);

    const transport = createChatTransport({
      chat,
      chatState: (rowId) => chatSlot.get(rowId),
      onTurnStarted: (listener) =>
        api.events.on('chat.turnStarted', ({ sessionId, turn }) =>
          listener(sessionId, turn),
        ),
      onTurnFinished: (listener) =>
        api.events.on('chat.turnFinished', ({ sessionId, how }) =>
          listener(sessionId, how),
        ),
    });

    const buildMailbox = (options: {
      store: MailStore;
      loaded: Awaited<ReturnType<MailStore['load']>>;
      liveRows(): readonly string[];
      emitReceipt(receipt: Receipt): void;
      sent(message: MailMessage): void;
    }): Mailbox => {
      const delivery = createDeliveryQueue({
        transport,
        store: options.store,
        holds: options.loaded.holds,
        clock,
        writeReceipt: (receipt) => service.writeReceipt(receipt),
        log,
      });
      const service = createMailboxService({
        store: options.store,
        loaded: options.loaded,
        delivery,
        clock,
        limits,
        lines,
        titleOf,
        liveRows: options.liveRows,
        emitReceipt: options.emitReceipt,
        viewsChanged: publishViews,
        sent: options.sent,
        log,
      });
      return { service, delivery };
    };

    const retain = async (mailbox: Mailbox): Promise<void> => {
      const days = await store.days();
      const doomed = daysToDelete({
        messageDays: days.messages,
        receiptDays: days.receipts,
        today: dayOf(clock.now()),
        keepDays: api.settings().keepDays,
        owedDays: mailbox.service.owedDays(),
      });
      if (doomed.messages.length > 0 || doomed.receipts.length > 0) {
        await store.deleteDays(doomed);
      }
    };
    const runRetention = (mailbox: Mailbox): void => {
      if (isStopped) {
        return;
      }
      retain(mailbox).catch((error: unknown) => {
        log(`old day files not deleted: ${errorText(error)}`);
      });
      retentionTimer = timers.set(
        () => runRetention(mailbox),
        RETENTION_INTERVAL_MS,
      );
    };

    // Settles once the logs are loaded, chat's restore settled and the loaded
    // mail is owed again.
    const ready = (async (): Promise<Mailbox> => {
      const loaded = await store.load();
      if (isStopped) {
        throw new Error('the mailbox stopped');
      }
      const mailbox = buildMailbox({
        store,
        loaded,
        liveRows,
        emitReceipt: (receipt) => api.events.emit('receipt', receipt),
        sent: (message) => sent.tell(message),
      });
      real = mailbox;
      await chat.restored();
      if (isStopped) {
        throw new Error('the mailbox stopped');
      }
      mailbox.service.restore();
      const live = new Set(liveRows());
      for (const rowId of loaded.holds) {
        if (!live.has(rowId)) {
          mailbox.delivery.drop(rowId, 'closed');
        }
      }
      mailbox.delivery.kick();
      publishViews([...live]);
      appEvents = startAppEvents({
        deadlines: () => mailbox.service.openDeadlines(),
        send: (request) => mailbox.service.send(request),
        onSent: (listener) => sent.add(() => listener()),
        clock,
        timers,
        log,
      });
      runRetention(mailbox);
      return mailbox;
    })();
    ready.catch((error: unknown) => {
      if (!isStopped) {
        log(`mailbox not loaded: ${errorText(error)}`);
      }
    });

    // The stage's mailbox for a send whose sender or any recipient is a
    // stage row, else the real one.
    const mailboxForSend = (
      request: SendRequest,
      mailbox: Mailbox,
    ): Mailbox => {
      const sender = 'agent' in request.from ? request.from.agent.rowId : null;
      const isStageSend =
        stage !== null &&
        [...(sender === null ? [] : [sender]), ...request.to].some((rowId) =>
          stage?.rows.has(rowId),
        );
      return isStageSend && stage !== null ? stage.mailbox : mailbox;
    };

    const send = async (request: SendRequest): Promise<SendResult> => {
      let mailbox: Mailbox;
      try {
        mailbox = await ready;
      } catch (error) {
        return { ok: false, refusal: `not stored: ${errorText(error)}` };
      }
      return mailboxForSend(request, mailbox).service.send(request);
    };

    const hold = (mailbox: Mailbox, rowId: string): void => {
      mailbox.delivery.hold(rowId);
      publishView(rowId);
    };

    api.events.on('sessions.ended', ({ sessionId }) => {
      real?.delivery.drop(sessionId, 'closed');
      if (stage?.rows.has(sessionId)) {
        stage.mailbox.delivery.drop(sessionId, 'closed');
      }
      viewsSlot.delete(sessionId);
    });
    managersSlot.on(() => {
      if (real !== null) {
        publishViews(liveRows());
      }
    });

    registerDemoSteps(services, {
      holdStage(rowIds) {
        const rows = new Set(rowIds);
        const mailbox = buildMailbox({
          store: createMemoryMailStore(),
          loaded: { messages: [], receipts: [], holds: [] },
          liveRows: () => [...new Set([...liveRows(), ...rows])],
          emitReceipt: () => undefined,
          sent: () => undefined,
        });
        const held: Stage = { rows, mailbox };
        stage = held;
        return {
          ...mailbox.service,
          dispose() {
            if (stage === held) {
              stage = null;
            }
            mailbox.delivery.dispose();
            rows.forEach((rowId) => viewsSlot.delete(rowId));
          },
        };
      },
    });

    return {
      commands: {},
      exports: (): MailboxMainExports => ({
        send,
        messagesOf: async (rowId, until) =>
          (await ready).service.messagesOf(rowId, until),
        hold(rowId) {
          const mailbox = mailboxOf(rowId);
          if (mailbox !== null) {
            hold(mailbox, rowId);
            return;
          }
          ready
            .then((loaded) => hold(mailboxOf(rowId) ?? loaded, rowId))
            .catch(() => undefined);
        },
        async release(rowId) {
          const mailbox = mailboxOf(rowId) ?? (await ready);
          const waiting = await mailbox.delivery.release(rowId);
          publishView(rowId);
          return waiting;
        },
        heldCount: (rowId) =>
          mailboxOf(rowId)?.delivery.heldCount(rowId) ?? null,
      }),
      async dispose() {
        isStopped = true;
        appEvents?.dispose();
        if (retentionTimer !== null) {
          timers.clear(retentionTimer);
        }
        stage?.mailbox.delivery.dispose();
        real?.delivery.dispose();
        transport.dispose();
        await store.settled();
      },
    };
  },
};
