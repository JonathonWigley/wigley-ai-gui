import type { AgentFormType } from '../../../../contracts/agent-forms';
import type { Disposable } from '../../../../contracts/disposable';
import type { PluginLog } from '../../../../contracts/log';
import { errorText } from '../../../../shared/error-text';
import { createAgentFormPreview } from '../../../../shared/agent-forms/agent-form-preview';
import type {
  SessionInfo,
  SessionsMainExports,
} from '../../../sessions/contract';
import {
  type AnswersPayload,
  type FormBody,
  type FormsService,
  type MainItemKind,
  type Round,
  roundErrorOf,
} from '../../contract';
import { roundErrorText } from '../mcp-wording';
import { parseRound, requireKnownLayouts } from '../round';
import { withFixedProbes } from '../round-type';
import { PREVIEW_ROUND_ARGS, PREVIEW_ROUND_PROBES } from './preview-round';

// The preview service's form type: `type` with the sample's fixed probes
// (PREVIEW_ROUND_PROBES) on a round with the sample's fingerprint, the demo's
// sample under its own heading included, and none on any other, so a saved
// round replayed in the preview shows as it was asked.
export function previewRoundType(
  type: AgentFormType<Round, FormBody, AnswersPayload>,
): AgentFormType<Round, FormBody, AnswersPayload> {
  return withFixedProbes(type, (round) => {
    const sample = type.parse(PREVIEW_ROUND_ARGS);
    const isSample = type.fingerprint(round) === type.fingerprint(sample);
    return isSample ? PREVIEW_ROUND_PROBES : [];
  });
}

// No project, so the row and its title bar carry the label alone.
const PREVIEW_SESSION: SessionInfo = {
  sessionId: 'layout-preview',
  projectDir: null,
  harness: null,
  rowId: null,
  label: 'Layout preview',
};

// What `cursor` holds while the sample shows.
const SAMPLE = -1;

// The sample when `cursor` is past the last saved round, else the first saved
// round after `cursor` that parses with `kinds` and names only layouts in
// `layoutNames`, logging each one skipped.
function nextRound(
  cursor: number,
  saved: unknown[],
  kinds: readonly MainItemKind[],
  layoutNames: readonly string[],
  log: PluginLog,
): { cursor: number; args: unknown } {
  for (let index = cursor + 1; index < saved.length; index++) {
    try {
      requireKnownLayouts(kinds, parseRound(kinds, saved[index]), layoutNames);
      return { cursor: index, args: saved[index] };
    } catch (error) {
      // A RoundError's message drops the item location its round text names.
      const roundError = roundErrorOf(error);
      const text =
        roundError === null
          ? errorText(error)
          : roundErrorText(kinds, roundError);
      log(`preview skipped a saved form: ${text}`);
    }
  }
  return { cursor: SAMPLE, args: PREVIEW_ROUND_ARGS };
}

// A round source over its own FormsService: the first open shows the sample in
// a session of its own, and each further open swaps in the next saved round,
// wrapping back to the sample. Every open selects the session's row. A submit
// or cancel ends the session, and `dispose` ends one still open.
export function createLayoutPreview(deps: {
  sessions: Pick<SessionsMainExports, 'connect' | 'activate'>;
  forms: FormsService;
  savedArgs(): unknown[];
  // The registered item kinds now.
  kinds(): readonly MainItemKind[];
  // The layouts folder's layout names now.
  layoutNames(): readonly string[];
  log: PluginLog;
}): { open(): void } & Disposable {
  const preview = createAgentFormPreview({
    session: PREVIEW_SESSION,
    sessions: deps.sessions,
    forms: deps.forms,
    log: deps.log,
    noun: 'form',
  });
  let cursor = SAMPLE;
  return {
    open() {
      if (preview.show()) {
        cursor = SAMPLE;
        preview.ask(PREVIEW_ROUND_ARGS);
        return;
      }
      const next = nextRound(
        cursor,
        deps.savedArgs(),
        deps.kinds(),
        deps.layoutNames(),
        deps.log,
      );
      cursor = next.cursor;
      preview.ask(next.args);
    },
    dispose: () => preview.dispose(),
  };
}
