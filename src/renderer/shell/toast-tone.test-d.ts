// Type tests, checked under `vitest --typecheck`.
import { describe, expectTypeOf, it } from 'vitest';
import type {
  ToastAction as PluginToastAction,
  ToastTone as PluginToastTone,
} from '../../contracts/plugin';
import type { ToastAction, ToastTone } from './layouts/layout';

describe('ToastTone', () => {
  // Breaks if a tone is added to or removed from one declaration only.
  it('ToastTone_TwoDeclarations_AreMutuallyAssignable', () => {
    expectTypeOf<ToastTone>().toEqualTypeOf<PluginToastTone>();
    expectTypeOf<PluginToastTone>().toEqualTypeOf<ToastTone>();
  });

  // Breaks if a field is added to, removed from or retyped in one declaration only.
  it('ToastAction_TwoDeclarations_AreMutuallyAssignable', () => {
    expectTypeOf<ToastAction>().toEqualTypeOf<PluginToastAction>();
    expectTypeOf<PluginToastAction>().toEqualTypeOf<ToastAction>();
  });
});
