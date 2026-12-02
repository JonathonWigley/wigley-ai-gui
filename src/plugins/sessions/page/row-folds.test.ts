import { describe, expect, it } from 'vitest';
import { uiStateOver } from '../../../shared/fake-ui-state.test-support';
import { createRowFolds, type RowFolds } from './row-folds';

describe('row folds', () => {
  it.each<{
    case: string;
    saved: unknown;
    act: (folds: RowFolds) => unknown;
    expectedReturn?: unknown;
    expectedFolded: string[];
    // Each list `folded` was saved as, in order.
    expectedSaves: unknown[];
  }>([
    {
      case: 'a missing value reads as none',
      saved: undefined,
      act: () => undefined,
      expectedFolded: [],
      expectedSaves: [],
    },
    {
      case: 'a value that is no string array reads as none',
      saved: ['a', 3],
      act: () => undefined,
      expectedFolded: [],
      expectedSaves: [],
    },
    {
      case: 'toggle folds an unfolded row and saves',
      saved: ['a'],
      act: (folds) => folds.toggle('b'),
      expectedReturn: true,
      expectedFolded: ['a', 'b'],
      expectedSaves: [['a', 'b']],
    },
    {
      case: 'toggle unfolds a folded row and saves',
      saved: ['a', 'b'],
      act: (folds) => folds.toggle('a'),
      expectedReturn: false,
      expectedFolded: ['b'],
      expectedSaves: [['b']],
    },
    {
      case: 'forget drops the ids and saves',
      saved: ['a', 'b'],
      act: (folds) => folds.forget(['a', 'x']),
      expectedFolded: ['b'],
      expectedSaves: [['b']],
    },
    {
      case: 'forget of ids not folded saves nothing',
      saved: ['a'],
      act: (folds) => folds.forget(['x']),
      expectedFolded: ['a'],
      expectedSaves: [],
    },
    {
      case: 'keepOnly drops every id it does not hold and saves',
      saved: ['a', 'b', 'c'],
      act: (folds) => folds.keepOnly((id) => id === 'b'),
      expectedFolded: ['b'],
      expectedSaves: [['b']],
    },
    {
      case: 'keepOnly that drops nothing saves nothing',
      saved: ['a', 'b'],
      act: (folds) => folds.keepOnly(() => true),
      expectedFolded: ['a', 'b'],
      expectedSaves: [],
    },
  ])(
    'rowFolds_ReadsSavesAndPrunesTheFoldedRows: $case',
    ({ saved, act, expectedReturn, expectedFolded, expectedSaves }) => {
      const saves: unknown[] = [];
      const uiState = uiStateOver(
        new Map(saved === undefined ? [] : [['folded', saved]]),
        (key, value) => {
          if (key === 'folded') {
            saves.push(value);
          }
        },
      );
      const folds = createRowFolds(uiState);

      const returned = act(folds);

      expect({
        returned,
        folded: [...folds.folded()],
        saves,
        reloaded: [...createRowFolds(uiState).folded()],
      }).toEqual({
        returned: expectedReturn,
        folded: expectedFolded,
        saves: expectedSaves,
        reloaded: expectedFolded,
      });
    },
  );
});
