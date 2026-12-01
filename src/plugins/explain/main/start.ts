import type { MainApi, MainPart } from '../../../contracts/plugin';
import { chatMainKey } from '../../chat/contract';
import { sessionsMainKey } from '../../sessions/contract';
import type { ExplainChannel } from '../contract';
import layoutTypes from '../layouts/layout.d.ts?raw';
import { explainManifest } from '../manifest';
import { registerDemoSteps } from './demo-steps';
import { explainSelfTestScript } from './selftest-script';
import { SESSION_NOTE } from './session-note';
import { sampleTour, tourLines, tourStatus } from './tour-git';

type ExplainApi = MainApi<typeof explainManifest, ExplainChannel>;

// Registers explain's layouts and the explanations demo step's main half,
// hands chat the session note every agent session starts with, answers the
// change tour's git reads over the channel (a relative repo runs no git), and
// hands the self-test the blocks' script.
export const explainMainPart: MainPart<typeof explainManifest> = {
  manifest: explainManifest,
  start(api: ExplainApi) {
    const { services } = api;
    const { git, paths, cloneDir } = services;
    api.layouts.register({ layoutTypes });
    registerDemoSteps(services);
    const chat = api.dependency(chatMainKey);
    chat.addInstructions(SESSION_NOTE);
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
    services.selfTest?.run(
      explainSelfTestScript({
        homeDir: services.homeDir,
        files: services.files,
        paths,
        chat,
        sessions: api.dependency(sessionsMainKey),
      }),
    );
    return { commands: {} };
  },
};
