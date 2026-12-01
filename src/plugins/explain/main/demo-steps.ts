import type { Disposable } from '../../../contracts/disposable';
import type { MainServices } from '../../../contracts/plugin';
import { createRegistrations } from '../../../shared/registrations';
import { explainSampleMarkdown } from '../sample-explanations';
import { sampleTour } from './tour-git';

// A phone screen standing in for a look an agent rendered to disk.
const SAMPLE_LOOK = `<svg xmlns="http://www.w3.org/2000/svg" width="390" height="844" viewBox="0 0 390 844">
<rect width="390" height="844" rx="36" fill="#1d2433"/>
<text x="195" y="200" text-anchor="middle" font-family="sans-serif" font-size="30" fill="#ffffff">Sessions</text>
<rect x="45" y="290" width="300" height="64" rx="12" fill="#2d3748"/>
<text x="65" y="330" font-family="sans-serif" font-size="18" fill="#a0aec0">Project cap: default</text>
<rect x="45" y="372" width="300" height="64" rx="12" fill="#2d3748"/>
<text x="65" y="412" font-family="sans-serif" font-size="18" fill="#a0aec0">Warn at cap: on</text>
<rect x="45" y="520" width="300" height="60" rx="30" fill="#4c9aff"/>
<text x="195" y="557" text-anchor="middle" font-family="sans-serif" font-size="20" fill="#ffffff">Save</text>
</svg>
`;

// The explanations step's main half: one demo session whose message holds a
// sample of every format, the lens showing a look written to disk and the
// tour stamped on the app's own clone, unreachable when it runs from none.
export function registerDemoSteps(services: MainServices): Disposable {
  const registrations = createRegistrations();
  registrations.track(
    services.demoSteps.register({
      id: 'explain.explanations',
      enter: async (context) => {
        const look = services.paths.join(
          context.scratchDir,
          'explain-demo',
          'look.svg',
        );
        await services.files.write(look, SAMPLE_LOOK);
        const stamp = await sampleTour(services.git, services.cloneDir);
        return {
          sessions: {
            explanations: await context.launchSession(
              explainSampleMarkdown(stamp, look.replaceAll('\\', '/')),
            ),
          },
          dispose() {},
        };
      },
    }),
  );
  return registrations;
}
