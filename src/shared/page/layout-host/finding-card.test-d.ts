// Type tests, checked under `vitest --typecheck`. The layer check keeps
// `ui/finding-card.ts` from importing `kit.d.ts`, so each declares its own copy
// of the finding card's input types; this fails when a copy drifts.
import { describe, expectTypeOf, it } from 'vitest';
import type { FindingCardInput as AppFindingCardInput } from '../ui/finding-card';
import type { FindingCardInput } from './kit';

describe('finding card kit types', () => {
  it('kitFindingCardTypes_EqualTheAppCopies', () => {
    expectTypeOf<FindingCardInput>().toEqualTypeOf<AppFindingCardInput>();
  });
});
