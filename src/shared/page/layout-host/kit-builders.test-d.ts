// Type tests, checked under `vitest --typecheck`. The layer check keeps
// `ui/step-line.ts`, `ui/tool-row.ts` and `ui/question-card.ts` from importing
// `kit.d.ts`, so each declares its own copy of its kit types; this fails when a
// copy drifts.
import { describe, expectTypeOf, it } from 'vitest';
import type {
  FindingAction,
  NoticeLine,
  QuestionCardInput,
  QuestionChoice,
} from '../ui/question-card';
import type {
  StepLineHandle,
  StepLineInput,
  StepLineOptions,
  StepLineStep,
} from '../ui/step-line';
import type { ToolRowCall, ToolRowHandle, ToolStatus } from '../ui/tool-row';
import type {
  KitFindingAction,
  KitNoticeLine,
  KitQuestionCardInput,
  KitQuestionChoice,
  KitStep,
  KitStepLine,
  KitStepLineInput,
  KitStepLineOptions,
  KitToolCall,
  KitToolRow,
  KitToolStatus,
} from './kit';

describe('kit builder types', () => {
  it('kitBuilderTypes_EqualTheUiCopies', () => {
    expectTypeOf<KitToolStatus>().toEqualTypeOf<ToolStatus>();
    expectTypeOf<KitToolCall>().toEqualTypeOf<ToolRowCall>();
    expectTypeOf<KitToolRow>().toEqualTypeOf<ToolRowHandle>();
    expectTypeOf<KitStep>().toEqualTypeOf<StepLineStep>();
    expectTypeOf<KitStepLineInput>().toEqualTypeOf<StepLineInput>();
    expectTypeOf<KitStepLineOptions>().toEqualTypeOf<StepLineOptions>();
    expectTypeOf<KitStepLine>().toEqualTypeOf<StepLineHandle>();
    expectTypeOf<KitFindingAction>().toEqualTypeOf<FindingAction>();
    expectTypeOf<KitQuestionChoice>().toEqualTypeOf<QuestionChoice>();
    expectTypeOf<KitNoticeLine>().toEqualTypeOf<NoticeLine>();
    expectTypeOf<KitQuestionCardInput>().toEqualTypeOf<QuestionCardInput>();
  });
});
