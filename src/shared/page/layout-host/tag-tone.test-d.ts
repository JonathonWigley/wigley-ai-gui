// Type tests, checked under `vitest --typecheck`.
import { describe, expectTypeOf, it } from 'vitest';
import type { TagTone as ContractTagTone } from '../../../contracts/tag-tone';
import type { TagTone as KitTagTone } from './kit';

describe('TagTone', () => {
  // Breaks if a tone is added to or removed from one declaration only.
  it('TagTone_TwoDeclarations_AreMutuallyAssignable', () => {
    expectTypeOf<ContractTagTone>().toEqualTypeOf<KitTagTone>();
    expectTypeOf<KitTagTone>().toEqualTypeOf<ContractTagTone>();
  });
});
