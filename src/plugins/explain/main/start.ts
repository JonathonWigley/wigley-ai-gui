import type { MainApi, MainPart } from '../../../contracts/plugin';
import { chatMainKey } from '../../chat/contract';
import type { ExplainChannel } from '../contract';
import layoutTypes from '../layouts/layout.d.ts?raw';
import { explainManifest } from '../manifest';
import { SESSION_NOTE } from './session-note';
import { sampleTour, tourLines, tourStatus } from './tour-git';

type ExplainApi = MainApi<typeof explainManifest, ExplainChannel>;

// Registers explain's layouts, hands chat the session note every agent
// session starts with, and answers the change tour's git reads over the
// channel; a relative repo runs no git.
export const explainMainPart: MainPart<typeof explainManifest> = {
  manifest: explainManifest,
  start(api: ExplainApi) {
    const { git, paths, cloneDir } = api.services;
    api.layouts.register({ layoutTypes });
    api.dependency(chatMainKey).addInstructions(SESSION_NOTE);
    api.channel.handle('tourStatus', async (request) => {
      if (!paths.isAbsolute(request.repo)) {
        return {
          state: 'unreachable',
          reason: `repo ${request.repo} is not an absolute path`,
        };
      }
      return tourStatus(git, request);
    });
    api.channel.handle('tourLines', async (request) =>
      paths.isAbsolute(request.repo) ? tourLines(git, request) : null,
    );
    api.channel.handle('sampleTour', () => sampleTour(git, cloneDir));
    return { commands: {} };
  },
};
