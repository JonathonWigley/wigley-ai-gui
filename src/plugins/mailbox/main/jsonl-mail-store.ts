import { type Files, readIfPresent } from '../../../contracts/files';
import type { PluginLog } from '../../../contracts/log';
import { errorText } from '../../../shared/error-text';
import {
  isIndex,
  isJsonObject,
  isStringArray,
  type JsonObject,
} from '../../../shared/json';
import { createSerialQueue } from '../../../shared/serial-queue';
import {
  AGENT_KINDS,
  EVENT_KINDS,
  type EventData,
  type MailMessage,
  type Receipt,
  RECEIPT_STATES,
} from '../contract';
import {
  dayOf,
  HOLDS_FILE,
  type MailStore,
  MESSAGES_FOLDER,
  RECEIPTS_FOLDER,
  SEQUENCE_FILE,
} from './mail-store';

const DAY_FILE = /^(\d{4}-\d{2}-\d{2})\.jsonl$/;
const MAIL_KINDS: readonly string[] = [...AGENT_KINDS, ...EVENT_KINDS];
const EVENT_KIND_NAMES: readonly string[] = EVENT_KINDS;
const RECEIPT_STATE_NAMES: readonly string[] = RECEIPT_STATES;
const REF_TYPES: readonly string[] = [
  'file',
  'branch',
  'commit',
  'plan',
  'message',
];

function isStringOrNull(value: unknown): boolean {
  return value === null || typeof value === 'string';
}

function isNumberOrNull(value: unknown): boolean {
  return value === null || typeof value === 'number';
}

function isSender(value: unknown): boolean {
  if (!isJsonObject(value)) {
    return false;
  }
  if (!isJsonObject(value.agent)) {
    return typeof value.app === 'string';
  }
  const agent: JsonObject = value.agent;
  return (
    typeof agent.rowId === 'string' &&
    isStringOrNull(agent.agentId) &&
    typeof agent.title === 'string'
  );
}

function isMailRef(value: unknown): boolean {
  return (
    isJsonObject(value) &&
    REF_TYPES.includes(value.type as string) &&
    typeof value.value === 'string'
  );
}

function isWholeMessage(
  value: unknown,
): value is JsonObject & { id: number; kind: string } {
  if (!isJsonObject(value)) {
    return false;
  }
  const hasRecipients =
    isStringArray(value.to) &&
    isStringArray(value.toTitles) &&
    isStringArray(value.copies);
  const hasRefs = Array.isArray(value.refs) && value.refs.every(isMailRef);
  const hasData =
    value.data === null ||
    (isJsonObject(value.data) && value.data.kind === value.kind);
  return (
    isIndex(value.id) &&
    typeof value.at === 'number' &&
    isSender(value.from) &&
    hasRecipients &&
    typeof value.kind === 'string' &&
    typeof value.subject === 'string' &&
    typeof value.body === 'string' &&
    hasRefs &&
    typeof value.important === 'boolean' &&
    isNumberOrNull(value.replyTo) &&
    isNumberOrNull(value.forwardOf) &&
    isNumberOrNull(value.answerBy) &&
    isStringOrNull(value.onNoAnswer) &&
    isStringOrNull(value.key) &&
    hasData
  );
}

function isMailMessage(value: unknown): value is MailMessage {
  return (
    isWholeMessage(value) &&
    MAIL_KINDS.includes(value.kind) &&
    (value.data === null || EVENT_KIND_NAMES.includes(value.kind))
  );
}

// A worker event saved before stop events carried facts or a refusal, read back
// with none.
function withWorkerFields(message: MailMessage): MailMessage {
  const data: unknown = message.data;
  if (!isJsonObject(data) || !isJsonObject(data.worker)) {
    return message;
  }
  const lacksFacts = !Object.hasOwn(data.worker, 'flagged');
  const lacksRefusal =
    data.kind === 'worker-stopped' && !Object.hasOwn(data, 'refusal');
  if (!lacksFacts && !lacksRefusal) {
    return message;
  }
  const worker = lacksFacts
    ? { ...data.worker, facts: null, gate: null, flagged: 0 }
    : data.worker;
  const refusal = lacksRefusal ? { refusal: null } : {};
  const filled: unknown = { ...data, ...refusal, worker };
  return { ...message, data: filled as EventData };
}

function isReceipt(value: unknown): value is Receipt {
  return (
    isJsonObject(value) &&
    isIndex(value.messageId) &&
    typeof value.rowId === 'string' &&
    RECEIPT_STATE_NAMES.includes(value.state as string) &&
    typeof value.at === 'number' &&
    isNumberOrNull(value.turn) &&
    typeof value.copy === 'boolean' &&
    isStringOrNull(value.reason)
  );
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function dayPath(folder: string, day: string): string {
  return `${folder}/${day}.jsonl`;
}

// The store over day files in plugin data, every call run in call order.
export function createJsonlMailStore(deps: {
  files: Pick<Files, 'read' | 'write' | 'append' | 'list' | 'deleteFile'>;
  log: PluginLog;
}): MailStore {
  const queue = createSerialQueue();
  // Files whose last append ended its line; others lead with a newline.
  const wholeTails = new Set<string>();
  let highestId = 0;
  let next: number | null = null;
  let isLoaded = false;

  const dayFiles = async (folder: string): Promise<string[]> =>
    (await deps.files.list(folder))
      .filter((entry) => entry.kind === 'file')
      .map((entry) => DAY_FILE.exec(entry.path)?.[1])
      .filter((day) => day !== undefined)
      .toSorted();

  const records = async <T>(
    folder: string,
    isRecord: (value: unknown) => value is T,
    noun: string,
    isPassedOver: (value: unknown) => boolean = () => false,
  ): Promise<T[]> => {
    const read: T[] = [];
    for (const day of await dayFiles(folder)) {
      const path = dayPath(folder, day);
      const text = (await readIfPresent(deps.files, path)) ?? '';
      for (const [index, line] of text.split('\n').entries()) {
        if (line.trim() === '') {
          continue;
        }
        const value = parsedJson(line);
        if (isRecord(value)) {
          read.push(value);
        } else if (!isPassedOver(value)) {
          deps.log(`${path} line ${index + 1} skipped: not a whole ${noun}`);
        }
      }
    }
    return read;
  };

  // The messages in id order, the first of two with one id kept, each worker
  // event saved before facts or a refusal given none. The messages of a kind
  // the app does not have share one log line, and no new message takes the id
  // of one.
  const loadedMessages = async (): Promise<MailMessage[]> => {
    const byId = new Map<number, MailMessage>();
    let unknownKinds = 0;
    const isOfUnknownKind = (value: unknown): boolean => {
      if (!isWholeMessage(value) || MAIL_KINDS.includes(value.kind)) {
        return false;
      }
      unknownKinds += 1;
      highestId = Math.max(highestId, value.id);
      return true;
    };
    const messages = await records(
      MESSAGES_FOLDER,
      isMailMessage,
      'message',
      isOfUnknownKind,
    );
    if (unknownKinds > 0) {
      deps.log(
        `${unknownKinds} messages of kinds the app no longer has skipped`,
      );
    }
    for (const message of messages) {
      if (byId.has(message.id)) {
        deps.log(`message #${message.id} skipped: its id is already loaded`);
      } else {
        byId.set(message.id, withWorkerFields(message));
      }
    }
    return [...byId.values()].toSorted((a, b) => a.id - b.id);
  };

  const loadedHolds = async (): Promise<string[]> => {
    let value: unknown;
    try {
      const text = await readIfPresent(deps.files, HOLDS_FILE);
      if (text === null) {
        return [];
      }
      value = parsedJson(text);
    } catch (error) {
      deps.log(`holds.json unreadable; no messages held: ${errorText(error)}`);
      return [];
    }
    if (!isStringArray(value)) {
      deps.log('holds.json unreadable; no messages held');
      return [];
    }
    return value;
  };

  const loadedSequence = async (): Promise<number> => {
    let value: unknown;
    try {
      const text = await readIfPresent(deps.files, SEQUENCE_FILE);
      if (text === null) {
        return 1;
      }
      value = parsedJson(text);
    } catch (error) {
      deps.log(
        `sequence.json unreadable; ids continue from the messages: ${errorText(error)}`,
      );
      return 1;
    }
    const stored = isJsonObject(value) ? value.next : undefined;
    if (!isIndex(stored)) {
      deps.log('sequence.json unreadable; ids continue from the messages');
      return 1;
    }
    return stored;
  };

  const appendLine = async (path: string, record: unknown): Promise<void> => {
    const line = JSON.stringify(record) + '\n';
    const isTailWhole = wholeTails.has(path);
    wholeTails.delete(path);
    await deps.files.append(path, isTailWhole ? line : '\n' + line);
    wholeTails.add(path);
  };

  return {
    load() {
      return queue.run(async () => {
        const messages = await loadedMessages();
        const receipts = await records(RECEIPTS_FOLDER, isReceipt, 'receipt');
        const holds = await loadedHolds();
        wholeTails.clear();
        highestId = Math.max(highestId, messages.at(-1)?.id ?? 0);
        isLoaded = true;
        return { messages, receipts, holds };
      });
    },
    nextId() {
      return queue.run(async () => {
        if (!isLoaded) {
          throw new Error('nextId called before load: it could reuse an id');
        }
        next ??= await loadedSequence();
        const id = Math.max(next, highestId + 1, 1);
        await deps.files.write(SEQUENCE_FILE, JSON.stringify({ next: id + 1 }));
        next = id + 1;
        return id;
      });
    },
    appendMessage(message) {
      return queue.run(async () => {
        await appendLine(dayPath(MESSAGES_FOLDER, dayOf(message.at)), message);
        highestId = Math.max(highestId, message.id);
      });
    },
    appendReceipt(receipt) {
      return queue.run(() =>
        appendLine(dayPath(RECEIPTS_FOLDER, dayOf(receipt.at)), receipt),
      );
    },
    writeHolds(rowIds) {
      return queue.run(() =>
        deps.files.write(HOLDS_FILE, JSON.stringify(rowIds)),
      );
    },
    days() {
      return queue.run(async () => ({
        messages: await dayFiles(MESSAGES_FOLDER),
        receipts: await dayFiles(RECEIPTS_FOLDER),
      }));
    },
    deleteDays(days) {
      return queue.run(async () => {
        const paths = [
          ...days.messages.map((day) => dayPath(MESSAGES_FOLDER, day)),
          ...days.receipts.map((day) => dayPath(RECEIPTS_FOLDER, day)),
        ];
        for (const path of paths) {
          await deps.files.deleteFile(path);
          wholeTails.delete(path);
        }
      });
    },
    settled() {
      return queue.settled();
    },
  };
}
