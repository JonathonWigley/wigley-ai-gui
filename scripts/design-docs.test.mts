// An agent finds how a feature is meant to work through its plugin's manifest,
// so each built-in names its design docs, and each design doc is named by a
// manifest or, for the core's own, by `AGENTS.md`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { manifests } from '../src/plugins/manifests.ts';

const APP_ROOT = fileURLToPath(new URL('..', import.meta.url));
const FEATURES = 'docs/features';

describe('design docs', () => {
  it('every built-in manifest names its design docs, each a file in the repo', () => {
    const problems = manifests.flatMap(({ id, designDocs }) =>
      designDocs === undefined
        ? [`${id} declares no designDocs`]
        : designDocs
            .filter(
              (doc) =>
                !doc.endsWith('.md') || !existsSync(path.join(APP_ROOT, doc)),
            )
            .map((doc) => `${id} names "${doc}", which is no design doc`),
    );

    expect(problems).toEqual([]);
  });

  it('every design doc is named by a manifest or by AGENTS.md', () => {
    const guide = readFileSync(path.join(APP_ROOT, 'AGENTS.md'), 'utf8');
    const named = new Set(
      manifests.flatMap(({ designDocs = [] }) => designDocs),
    );
    const docs = readdirSync(path.join(APP_ROOT, FEATURES))
      .map((feature) => `${FEATURES}/${feature}/design.md`)
      .filter((doc) => existsSync(path.join(APP_ROOT, doc)));

    expect(docs.length).toBeGreaterThan(0);
    expect(
      docs.filter((doc) => !named.has(doc) && !guide.includes(doc)),
    ).toEqual([]);
  });
});
