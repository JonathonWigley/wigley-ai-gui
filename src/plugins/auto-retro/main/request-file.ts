import type { RetroTrigger } from '../../../contracts/contributions';
import type { FileEntry, Files } from '../../../contracts/files';
import { errorText } from '../../../shared/error-text';
import { senderLabelOf } from '../../../shared/mail-envelope';
import type {
  EventData,
  MailKind,
  MailRef,
  Receipt,
  ReceiptState,
  RowMail,
} from '../../mailbox/contract';
import type { ManagerRef, RetroItem } from './retro-queue';

// The plugin data folder that holds one request file per launch.
export const REQUESTS_FOLDER = 'requests';

// One receipt of a request message: `row` the receiving row, `at` ISO 8601 UTC.
export interface RequestReceipt {
  row: string;
  state: ReceiptState;
  at: string;
  turn: number | null;
  copy: boolean;
  reason: string | null;
}

// One mailbox message a session's row sent, was sent or was copied. `at` is ISO 8601 UTC; `from` the sender's title
// at send time or `app:<plugin>`; `to` the recipients' titles at send time, parallel to the row ids in `toRows`;
// `copy` true when the row got it only as its manager's copy.
export interface RequestMessage {
  id: number;
  at: string;
  from: string;
  fromRow: string | null;
  fromAgent: string | null;
  to: string[];
  toRows: string[];
  copy: boolean;
  kind: MailKind;
  subject: string;
  body: string;
  important: boolean;
  replyTo: number | null;
  forwardOf: number | null;
  refs: MailRef[];
  data: EventData | null;
  receipts: RequestReceipt[];
}

// One session a retro run reads: `until` (ISO 8601 UTC) ends its range, null for a close or a clear, which reads to
// the transcript's end; `note` is an asked retro's, `manager` a closed worker's.
export interface RequestSession {
  hostId: string;
  until: string | null;
  trigger: RetroTrigger;
  note: string | null;
  manager: ManagerRef | null;
  messages: RequestMessage[];
}

// The JSON file a strategy's `{request}` names.
export interface RetroRequest {
  version: 1;
  sessions: RequestSession[];
}

// The request file of the run of `items`, relative to the plugin data folder, named by its first item's first host id.
export function requestFilePath(items: readonly RetroItem[]): string {
  return requestsPath(`${items[0].hostIds[0]}.json`);
}

function requestsPath(fileName: string): string {
  return `${REQUESTS_FOLDER}/${fileName}`;
}

// The request files in `requests/` of the plugin data `data`, one per run of items. `write` writes a run's request
// with each item's row mail, `mail[i]` being `items[i]`'s, false when the write fails; `remove` deletes a run's file,
// nothing there no error; `sweep` deletes every file but `keep`'s, a file a quit or a dropped run left. Each failure
// is logged through `log`, never thrown.
export function createRequestFiles(
  data: Files,
  log: (line: string) => void,
): {
  write(
    items: readonly RetroItem[],
    mail: readonly (readonly RowMail[])[],
  ): Promise<boolean>;
  remove(items: readonly RetroItem[]): Promise<void>;
  sweep(keep: readonly RetroItem[] | null): Promise<void>;
} {
  const deleteFile = async (path: string) => {
    try {
      await data.deleteFile(path);
    } catch (error) {
      log(`retro request ${path} not deleted: ${errorText(error)}`);
    }
  };
  return {
    async write(items, mail) {
      try {
        await data.write(
          requestFilePath(items),
          JSON.stringify(retroRequest(items, mail), null, 2),
        );
        return true;
      } catch (error) {
        const hostIds = items.flatMap((item) => item.hostIds);
        log(
          `retro request not written for ${hostIds.join(' ')}: ${errorText(error)}`,
        );
        return false;
      }
    },
    remove: (items) => deleteFile(requestFilePath(items)),
    async sweep(keep) {
      const kept = keep === null ? null : requestFilePath(keep);
      let entries: FileEntry[];
      try {
        entries = await data.list(REQUESTS_FOLDER);
      } catch (error) {
        log(`retro requests not listed: ${errorText(error)}`);
        return;
      }
      for (const entry of entries) {
        const path = requestsPath(entry.path);
        if (entry.kind === 'file' && path !== kept) {
          await deleteFile(path);
        }
      }
    },
  };
}

// The request of the run of `items`: one session per host id, in item order, each built from its own item with that
// item's `mail[i]` in its order.
export function retroRequest(
  items: readonly RetroItem[],
  mail: readonly (readonly RowMail[])[],
): RetroRequest {
  return {
    version: 1,
    sessions: items.flatMap((item, index) =>
      requestSessions(item, mail[index]),
    ),
  };
}

// The sessions of `item`, one per host id, each with `mail` in its order. An item an earlier build queued reads as a
// close with no row, range, note or manager.
function requestSessions(
  item: RetroItem,
  mail: readonly RowMail[],
): RequestSession[] {
  const trigger = item.trigger ?? 'close';
  const readsToTheEnd = trigger === 'close' || trigger === 'clear';
  const requestMessages = mail.map((rowMail) =>
    requestMessage(rowMail, item.rowId ?? null),
  );
  return item.hostIds.map((hostId) => ({
    hostId,
    until: readsToTheEnd ? null : (item.until ?? null),
    trigger,
    note: item.note ?? null,
    manager: item.manager ?? null,
    messages: requestMessages,
  }));
}

function requestMessage(
  { message, receipts }: RowMail,
  rowId: string | null,
): RequestMessage {
  const { from } = message;
  const agent = 'agent' in from ? from.agent : null;
  return {
    id: message.id,
    at: new Date(message.at).toISOString(),
    from: senderLabelOf(from),
    fromRow: agent?.rowId ?? null,
    fromAgent: agent?.agentId ?? null,
    to: [...message.toTitles],
    toRows: [...message.to],
    copy: rowId !== null && message.copies.includes(rowId),
    kind: message.kind,
    subject: message.subject,
    body: message.body,
    important: message.important,
    replyTo: message.replyTo,
    forwardOf: message.forwardOf,
    refs: message.refs.map(({ type, value }) => ({ type, value })),
    data: message.data,
    receipts: receipts.map(requestReceipt),
  };
}

function requestReceipt(receipt: Receipt): RequestReceipt {
  return {
    row: receipt.rowId,
    state: receipt.state,
    at: new Date(receipt.at).toISOString(),
    turn: receipt.turn,
    copy: receipt.copy,
    reason: receipt.reason,
  };
}
