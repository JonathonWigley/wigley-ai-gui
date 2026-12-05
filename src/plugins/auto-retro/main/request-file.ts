import type { RetroTrigger } from '../../../contracts/contributions';
import type { FileEntry, Files } from '../../../contracts/files';
import { errorText } from '../../../shared/error-text';
import type {
  EventData,
  MailKind,
  MailMessage,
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

// The request file of `item`, relative to the plugin data folder, named by its first host id.
export function requestFilePath(item: RetroItem): string {
  return requestsPath(`${item.hostIds[0]}.json`);
}

function requestsPath(fileName: string): string {
  return `${REQUESTS_FOLDER}/${fileName}`;
}

// The request files in `requests/` of the plugin data `data`. `write` writes an item's request with its row's mail, false when the write fails; `remove` deletes an item's file, nothing there no error; `sweep` deletes every
// file but `keep`'s, a file a quit or a dropped run left. Each failure is logged through `log`, never thrown.
export function createRequestFiles(
  data: Files,
  log: (line: string) => void,
): {
  write(item: RetroItem, mail: readonly RowMail[]): Promise<boolean>;
  remove(item: RetroItem): Promise<void>;
  sweep(keep: RetroItem | null): Promise<void>;
} {
  const deleteFile = async (path: string) => {
    try {
      await data.deleteFile(path);
    } catch (error) {
      log(`retro request ${path} not deleted: ${errorText(error)}`);
    }
  };
  return {
    async write(item, mail) {
      try {
        await data.write(
          requestFilePath(item),
          JSON.stringify(retroRequest(item, mail), null, 2),
        );
        return true;
      } catch (error) {
        log(
          `retro request not written for ${item.hostIds.join(' ')}: ${errorText(error)}`,
        );
        return false;
      }
    },
    remove: (item) => deleteFile(requestFilePath(item)),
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

// The request of `item`, one session per host id, each with `mail` in its order. An item an earlier build queued reads
// as a close with no row, range, note or manager.
export function retroRequest(
  item: RetroItem,
  mail: readonly RowMail[],
): RetroRequest {
  const trigger = item.trigger ?? 'close';
  const readsToTheEnd = trigger === 'close' || trigger === 'clear';
  const requestMessages = mail.map((rowMail) =>
    requestMessage(rowMail, item.rowId ?? null),
  );
  return {
    version: 1,
    sessions: item.hostIds.map((hostId) => ({
      hostId,
      until: readsToTheEnd ? null : (item.until ?? null),
      trigger,
      note: item.note ?? null,
      manager: item.manager ?? null,
      messages: requestMessages,
    })),
  };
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
    from: 'agent' in from ? from.agent.title : `app:${from.app}`,
    fromRow: agent?.rowId ?? null,
    fromAgent: agent?.agentId ?? null,
    to: [...message.toTitles],
    toRows: [...message.to],
    copy: rowId !== null && isCopyTo(message, receipts, rowId),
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

// True when `rowId` got `message` only as its manager's copy: neither its sender nor a recipient.
function isCopyTo(
  message: MailMessage,
  receipts: readonly Receipt[],
  rowId: string,
): boolean {
  const isSender =
    'agent' in message.from && message.from.agent.rowId === rowId;
  const isRecipient = message.to.includes(rowId);
  const hasCopyReceipt = receipts.some(
    (receipt) => receipt.rowId === rowId && receipt.copy,
  );
  return !isSender && !isRecipient && hasCopyReceipt;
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
