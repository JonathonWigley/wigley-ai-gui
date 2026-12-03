import type {
  MainItemKind,
  Question,
  QuestionLook,
  Round,
} from '../../../contract';
import { BUILT_IN_KIND_SPECS } from '../../../item-kinds';

// A question of the built-in question kind that carries a look; `index` is
// 1-based among the round's questions.
export interface LookQuestion {
  index: number;
  title: string;
  item: Question;
  look: QuestionLook;
  kind: MainItemKind;
}

// The registered built-in question kind, or undefined when none is.
export function questionKindOf(
  kinds: readonly MainItemKind[],
): MainItemKind | undefined {
  return kinds.find((kind) => kind.spec.id === BUILT_IN_KIND_SPECS.question.id);
}

// The item's look when `kind` is the built-in question kind and the question
// carries one; null for every other item, a registered kind's included.
export function lookOf(kind: MainItemKind, item: unknown): QuestionLook | null {
  if (kind.spec.id !== BUILT_IN_KIND_SPECS.question.id) {
    return null;
  }
  return (item as Question).look ?? null;
}

// The round's look questions, in question order.
export function lookQuestions(
  kinds: readonly MainItemKind[],
  round: Pick<Round, 'items'>,
): LookQuestion[] {
  const kind = questionKindOf(kinds);
  if (kind === undefined) {
    return [];
  }
  return (round.items[kind.spec.id] ?? []).flatMap((item, i) => {
    const look = lookOf(kind, item);
    if (look === null) {
      return [];
    }
    const question = item as Question;
    return [
      { index: i + 1, title: question.title, item: question, look, kind },
    ];
  });
}
