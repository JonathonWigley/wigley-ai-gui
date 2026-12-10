import type { TurnBlock } from '../../../contracts/agent';
import type { PluginLog } from '../../../contracts/log';
import type { ShownLayouts } from '../../../contracts/plugin';
import { callEach } from '../../../shared/call-each';
import {
  createBaseKit,
  type OwnerKitServices,
  ownerBaseKitDeps,
} from '../../../shared/page/layout-host/base-kit';
import type { DrawnPart } from '../../../shared/page/layout-host/draw-part';
import { createLayoutParts } from '../../../shared/page/layout-host/layout-parts';
import type { SessionPart } from '../../sessions/contract';
import defaultLayout from '../layouts/default/layout.js';
import type {
  BlockInput,
  CompleteLayout,
  Layout,
  MailboxPart,
} from '../layouts/layout';
import { mailboxManifest } from '../manifest';
import { blockInput } from './block-line-model';

// `blockOf` is what blocks a session's turns, null for none; `waitingOf` how
// many messages its agent has not taken in; `nameOf` its name in the log.
export interface BlockLineDeps {
  kit: OwnerKitServices;
  log: PluginLog;
  blockOf(sessionId: string): TurnBlock | null;
  waitingOf(sessionId: string): number;
  nameOf(sessionId: string): string;
  now(): number;
}

// `part` draws under a blocked session's row, and nothing under any other.
// `changed` redraws the session's rows whose text differs from what they show.
export interface BlockLine {
  part: SessionPart;
  changed(sessionId: string): void;
  setLayouts(shown: ShownLayouts<Layout>): void;
  forget(sessionId: string): void;
}

// A card's line under its title, or the tag on a slim row's title line.
type BlockForm = 'blockLine' | 'blockTag';

interface HeldRow {
  sessionId: string;
  form: BlockForm;
  wrapper: HTMLElement;
  drawn: DrawnPart<MailboxPart> | null;
  text: string | null;
}

// Logs what a session's row shows when it changes.
export function createBlockLine(deps: BlockLineDeps): BlockLine {
  const layoutParts = createLayoutParts<Layout, CompleteLayout>({
    owner: mailboxManifest.id,
    defaultLayout,
    log: deps.log,
  });
  const held = new Set<HeldRow>();
  const loggedTexts = new Map<string, string>();

  const inputOf = (sessionId: string): BlockInput | null => {
    const block = deps.blockOf(sessionId);
    return block === null
      ? null
      : blockInput(block, deps.waitingOf(sessionId), deps.now());
  };

  const logText = (sessionId: string, text: string | null) => {
    if ((loggedTexts.get(sessionId) ?? null) === text) {
      return;
    }
    if (text === null) {
      loggedTexts.delete(sessionId);
    } else {
      loggedTexts.set(sessionId, text);
    }
    deps.log(`block ${deps.nameOf(sessionId)}: ${text ?? 'none'}`);
  };

  const clear = (row: HeldRow) => {
    const { drawn } = row;
    row.drawn = null;
    try {
      drawn?.dispose();
    } finally {
      row.wrapper.replaceChildren();
    }
  };

  const draw = (row: HeldRow) => {
    const input = inputOf(row.sessionId);
    clear(row);
    row.text = input?.text ?? null;
    if (input !== null) {
      row.drawn = layoutParts.draw(
        row.form,
        row.wrapper,
        (part, slot, rollback) =>
          part(
            slot,
            input,
            createBaseKit(
              ownerBaseKitDeps(mailboxManifest, deps.kit, null, rollback),
            ),
          ),
      );
    }
    logText(row.sessionId, row.text);
  };

  const buildAs =
    (form: BlockForm) => (wrapper: HTMLElement, sessionId: string) => {
      const row: HeldRow = {
        sessionId,
        form,
        wrapper,
        drawn: null,
        text: null,
      };
      held.add(row);
      draw(row);
      return {
        dispose() {
          held.delete(row);
          const { drawn } = row;
          row.drawn = null;
          drawn?.dispose();
        },
      };
    };

  return {
    part: {
      id: 'mailbox.block',
      build: buildAs('blockLine'),
      slimBuild: buildAs('blockTag'),
      briefBuild: buildAs('blockLine'),
      tooltip: (sessionId) => inputOf(sessionId)?.text ?? null,
    },
    changed(sessionId) {
      const text = inputOf(sessionId)?.text ?? null;
      callEach(
        [...held].filter(
          (row) => row.sessionId === sessionId && row.text !== text,
        ),
        draw,
      );
    },
    setLayouts(shown) {
      layoutParts.setLayouts(shown);
      callEach([...held], draw);
    },
    forget(sessionId) {
      loggedTexts.delete(sessionId);
    },
  };
}
