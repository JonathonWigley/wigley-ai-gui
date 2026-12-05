import type { Disposable } from '../../../contracts/disposable';
import type { DriveHost } from '../../../contracts/plugin';
import {
  argsObject,
  optionalBoolean,
  optionalNumber,
  optionalOneOf,
  requiredNumber,
  requiredString,
  stringList,
} from '../../../shared/drive-args';
import { AGENT_KINDS } from '../contract';
import type { MailboxService } from './mailbox-service';
import { sendAsAgent } from './mailbox-tools';

// `mailbox` is the mailbox a row's calls go to, `realMailbox` the one in
// plugin data, each once it is loaded; `hold` and `release` are the exports'.
export interface MailboxDriveDeps {
  mailbox(rowId: string): Promise<MailboxService>;
  realMailbox(): Promise<MailboxService>;
  project(rowId: string): string | null;
  hold(rowId: string): void;
  release(rowId: string): Promise<number | null>;
}

const SEND_DESCRIPTION =
  'Sends a message as the main agent of session row from, as its send_message does: to names sessions by title or row id, kind is an agent kind, answerBy is minutes. Throws with the refusal. Returns { id }.';
const READ_DESCRIPTION =
  'Reads the mailbox as session row row, as its read_messages with no argument does: the messages no transport delivered, marked read. Returns their ids.';
const RECEIPTS_DESCRIPTION =
  'Returns the receipts of message id, in the order written: [{ rowId, state, turn, copy }].';
const HOLD_DESCRIPTION =
  "Holds session row row's mail, as the stop hold does: its messages wait until a release.";
const RELEASE_DESCRIPTION =
  "Releases session row row's hold. Returns the count that was waiting, null when the row was not held.";

// `mailbox.send`, `mailbox.read`, `mailbox.receipts`, `mailbox.hold` and
// `mailbox.release`; the returned `Disposable` removes them.
export function addDriveActions(
  drive: DriveHost,
  deps: MailboxDriveDeps,
): Disposable {
  const added = [
    drive.add('send', {
      description: SEND_DESCRIPTION,
      args: '{ from: string; to: string[]; kind: string; body: string; important?: boolean; replyTo?: number; answerBy?: number }',
      async run(rawArgs) {
        const args = argsObject(rawArgs);
        const from = requiredString(args, 'from');
        const kind = optionalOneOf(args, 'kind', AGENT_KINDS);
        if (kind === undefined) {
          throw new Error('kind must be a string');
        }
        const service = await deps.mailbox(from);
        const result = await sendAsAgent(
          service,
          deps.project,
          { rowId: from, agentId: null, title: service.titleOf(from) },
          {
            to: stringList(args, 'to'),
            kind,
            body: requiredString(args, 'body'),
            important: optionalBoolean(args, 'important') ?? false,
            refs: [],
            replyTo: optionalNumber(args, 'replyTo') ?? null,
            forwardOf: null,
            answerBy: optionalNumber(args, 'answerBy') ?? null,
            onNoAnswer: null,
            key: null,
          },
        );
        if (!result.ok) {
          throw new Error(result.refusal);
        }
        return { id: result.id };
      },
    }),
    drive.add('read', {
      description: READ_DESCRIPTION,
      args: '{ row: string }',
      async run(rawArgs) {
        const row = requiredString(argsObject(rawArgs), 'row');
        const service = await deps.mailbox(row);
        return service.read(row).map(({ message }) => message.id);
      },
    }),
    drive.add('receipts', {
      description: RECEIPTS_DESCRIPTION,
      args: '{ id: number }',
      async run(rawArgs) {
        const id = requiredNumber(argsObject(rawArgs), 'id');
        const service = await deps.realMailbox();
        const message = service.message(id);
        if (message === null) {
          throw new Error(`no message #${id}`);
        }
        const recipient = message.to[0];
        const mail = service
          .messagesOf(recipient, Number.POSITIVE_INFINITY)
          .find((each) => each.message.id === id);
        return (mail?.receipts ?? []).map(({ rowId, state, turn, copy }) => ({
          rowId,
          state,
          turn,
          copy,
        }));
      },
    }),
    drive.add('hold', {
      description: HOLD_DESCRIPTION,
      args: '{ row: string }',
      async run(rawArgs) {
        deps.hold(requiredString(argsObject(rawArgs), 'row'));
      },
    }),
    drive.add('release', {
      description: RELEASE_DESCRIPTION,
      args: '{ row: string }',
      run: (rawArgs) =>
        deps.release(requiredString(argsObject(rawArgs), 'row')),
    }),
  ];
  return {
    dispose() {
      added.forEach((action) => action.dispose());
    },
  };
}
