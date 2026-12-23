import type { AgentHarnessInfo, ChatImage } from '../../../contracts/agent';
import type { EncodableImage, ImageEncoder } from '../../../contracts/images';
import type { PluginLog } from '../../../contracts/log';
import type { Paths } from '../../../contracts/paths';
import type { PluginEvents } from '../../../contracts/plugin';
import { errorText } from '../../../shared/error-text';
import { SHRINK_REFUSED, shrinkToFit } from '../../../shared/shrink-image';
import { writtenBy } from '../../../shared/written-by';
import type {
  BacklogMainExports,
  BacklogWriteResult,
  NoteTarget,
} from '../../backlog/contract';
import type { ChatMainExports } from '../../chat/contract';
import type {
  FollowupRequest,
  NoteDraft,
  NoteSendResult,
  NotesMainEvents,
} from '../contract';
import { sendRefusal } from '../draft';
import { notesManifest } from '../manifest';
import { sessionLine } from '../session-ref';
import type { DraftStore } from './draft-store';
import { firstSentence, followupText, launchText } from './note-text';

// `homeDir` is the real home path, its links resolved. `images` shrinks each
// image over the API's cap before a session send; a follow-up files them as
// they are.
export interface NoteSenderDeps {
  store: DraftStore;
  images: ImageEncoder;
  backlog: Pick<BacklogMainExports, 'fileNote'>;
  chat: Pick<ChatMainExports, 'launch' | 'defaultProfile'>;
  launchBrief(): string;
  paths: Paths;
  homeDir: Promise<string>;
  log: PluginLog;
  emit: PluginEvents<NotesMainEvents>['emit'];
  // Each registered harness's info by id, which the session line's label reads.
  harnesses(): ReadonlyMap<string, AgentHarnessInfo>;
}

// Sends the kept draft, clears it once the send succeeded and emits the send's
// event; a refused or failed send keeps it and emits nothing. `flattened` holds
// one entry per draft image, in strip order: the PNG with its markup drawn in,
// or null to send the stored image.
// A follow-up files the images at full size, on disk where no API cap
// applies. A session send shrinks each image over the API's cap first; one
// that will not shrink under it, or that the encoder rejects, refuses the send
// with SHRINK_REFUSED.
// Each throws when `flattened` and the draft hold different image counts.
export interface NoteSender {
  toFollowup(
    request: FollowupRequest,
    flattened: readonly (Uint8Array | null)[],
  ): Promise<NoteSendResult>;
  toSession(
    projectDir: string,
    flattened: readonly (Uint8Array | null)[],
  ): Promise<NoteSendResult>;
}

function refused(reason: string): NoteSendResult {
  return { type: 'refused', reason };
}

// The PNG bytes of each draft image, in strip order: the flattened PNG, else
// the stored one. Throws when `flattened` and the draft differ in count.
async function draftPngs(
  store: DraftStore,
  draft: NoteDraft,
  flattened: readonly (Uint8Array | null)[],
): Promise<Uint8Array[]> {
  if (flattened.length !== draft.images.length) {
    throw new Error(
      `flattened holds ${String(flattened.length)} images; the draft holds ${String(draft.images.length)}`,
    );
  }
  return Promise.all(
    draft.images.map(
      (image, index) => flattened[index] ?? store.image(image.id),
    ),
  );
}

// Each PNG shrunk under the API's cap; null when one will not shrink under it
// or the encoder rejects one, logging the rejection.
async function fitToCap(
  pngs: readonly Uint8Array[],
  encoder: ImageEncoder,
  log: PluginLog,
): Promise<Uint8Array[] | null> {
  let fitted: (EncodableImage | null)[];
  try {
    fitted = await Promise.all(
      pngs.map((bytes) =>
        shrinkToFit({ bytes, mediaType: 'image/png' }, encoder),
      ),
    );
  } catch (error) {
    log(`image not shrunk: ${errorText(error)}`);
    return null;
  }
  const sent: Uint8Array[] = [];
  for (const image of fitted) {
    if (image === null) {
      return null;
    }
    sent.push(image.bytes);
  }
  return sent;
}

function followupTarget(
  draft: NoteDraft,
  request: FollowupRequest,
): NoteTarget {
  return request.type === 'create'
    ? {
        type: 'create',
        title: draft.title.trim(),
        oneLine: firstSentence(draft.body),
        tags: draft.tags,
      }
    : { type: 'append', path: request.path, title: request.title };
}

// The refusal a non-applied write gives, or the toast an applied one shows.
function followupOutcome(
  result: BacklogWriteResult,
  target: NoteTarget,
): { refusal: string } | { toast: string } {
  switch (result.type) {
    case 'applied':
      return {
        toast:
          target.type === 'create'
            ? `Follow-up added: ${target.title}`
            : `Added to ${target.title}`,
      };
    case 'missing':
      return { refusal: `No follow-up named ${result.title}` };
    case 'titleTaken':
      return { refusal: `A follow-up named ${result.title} already exists` };
    case 'refused':
      return { refusal: result.reason };
    case 'changed':
      return { refusal: `${target.title} changed on disk; send again` };
  }
}

function asPng(bytes: Uint8Array): ChatImage {
  return {
    mediaType: 'image/png',
    data: Buffer.from(bytes).toString('base64'),
  };
}

export function createNoteSender(deps: NoteSenderDeps): NoteSender {
  const { store, backlog, chat, paths, log } = deps;

  async function lineOf(draft: NoteDraft): Promise<string | null> {
    return draft.session === null
      ? null
      : sessionLine(draft.session, deps.harnesses(), paths, await deps.homeDir);
  }

  return {
    async toFollowup(request, flattened) {
      const draft = await store.draft();
      const refusal = sendRefusal(
        draft,
        request.type === 'create' ? 'followup' : 'append',
      );
      if (refusal !== null) {
        return refused(refusal);
      }
      const home = draft.target;
      if (home === null) {
        throw new Error('sendRefusal passed a draft with no target');
      }
      const images = await draftPngs(store, draft, flattened);
      const line = await lineOf(draft);
      const target = followupTarget(draft, request);
      let result: BacklogWriteResult;
      try {
        result = await backlog.fileNote(
          home,
          target,
          followupText(draft, line, request.type),
          images,
        );
      } catch (error) {
        log(`follow-up not filed: ${errorText(error)}`);
        return refused(errorText(error));
      }
      const outcome = followupOutcome(result, target);
      if ('refusal' in outcome) {
        return refused(outcome.refusal);
      }
      const cleared = await store.clear();
      deps.emit('noteFiled', { request });
      return { type: 'sent', draft: cleared, toast: outcome.toast };
    },

    async toSession(projectDir, flattened) {
      const draft = await store.draft();
      const refusal = sendRefusal(draft, 'session');
      if (refusal !== null) {
        return refused(refusal);
      }
      const pngs = await draftPngs(store, draft, flattened);
      const images = await fitToCap(pngs, deps.images, log);
      if (images === null) {
        return refused(SHRINK_REFUSED);
      }
      const profile = chat.defaultProfile(draft.session?.sessionId ?? null);
      if (profile === null) {
        return refused('Chat has no profiles');
      }
      const line = await lineOf(draft);
      const message = {
        text: writtenBy(
          { app: notesManifest.id },
          launchText(deps.launchBrief(), draft, line),
        ),
        images: images.map(asPng),
      };
      try {
        await chat.launch({ projectDir, profile, message });
      } catch (error) {
        log(`session not started: ${errorText(error)}`);
        return refused(errorText(error));
      }
      const home = await deps.homeDir;
      const cleared = await store.clear();
      deps.emit('noteSent', { projectDir });
      return {
        type: 'sent',
        draft: cleared,
        toast: `Session started in ${paths.tilde(projectDir, home)}`,
      };
    },
  };
}
