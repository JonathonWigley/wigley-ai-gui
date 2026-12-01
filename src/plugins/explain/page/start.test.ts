import { describe, expect, it } from 'vitest';
import { startPagePart } from '../../../shared/plugin-part-harness.test-support';
import { explainPagePart } from './start';

describe('explain page part', () => {
  it('start_AddsTheFourFences_StopRemovesThem', async () => {
    const harness = startPagePart(explainPagePart);

    expect(harness.fences.map((fence) => [fence.language, fence.live])).toEqual(
      [
        ['explain-lens', false],
        ['explain-compare', false],
        ['explain-walk', false],
        ['explain-tour', false],
      ],
    );

    await harness.stop();

    expect(harness.fences).toEqual([]);
  });
});
