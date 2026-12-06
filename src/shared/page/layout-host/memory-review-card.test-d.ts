// Type tests, checked under `vitest --typecheck`. The layer check keeps
// `ui/memory-review-card.ts` from importing `kit.d.ts`, so each declares its
// own copy of the card's input type; this fails when a copy drifts.
import { describe, expectTypeOf, it } from 'vitest';
import type { MemoryReviewCardInput as AppMemoryReviewCardInput } from '../ui/memory-review-card';
import type { MemoryReviewCardInput } from './kit';

describe('memory review card kit types', () => {
  it('kitMemoryReviewCardTypes_EqualTheAppCopies', () => {
    expectTypeOf<MemoryReviewCardInput>().toEqualTypeOf<AppMemoryReviewCardInput>();
  });
});
