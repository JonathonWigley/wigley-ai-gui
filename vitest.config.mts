import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // A sleeping machine stalls the run and times tests out.
    globalSetup: ['./scripts/vitest-global-setup.mts'],
    // Type tests run here too, so a misspelled name in one fails at run time.
    include: [
      'src/**/*.test.ts',
      'src/**/*.test-d.ts',
      'scripts/**/*.test.mts',
    ],
    typecheck: {
      enabled: true,
      include: ['src/**/*.test-d.ts'],
    },
  },
});
