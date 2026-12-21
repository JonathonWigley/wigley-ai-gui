import type { JudgeResult } from '../contract';
import {
  answeredCase,
  type CustomInput,
  type DesignSignature,
  type FunctionSignature,
  type JsonValue,
  parseCustomCases,
  type Problem,
  ProblemError,
} from '../problem';
import type { Judge, JudgeCase } from './judge';
import type { ProblemStore } from './problem-store';
import type { Progress } from './progress';

// The last Run or Submit result of a problem.
export interface LastResult {
  kind: 'run' | 'submit';
  result: JudgeResult;
}

export interface PracticeRunsDeps {
  store: ProblemStore;
  progress: Progress;
  judge: Judge;
}

// Run and Submit over the `solution.cpp` on disk. `run` judges the visible
// cases and the custom cases, whose expected answers come from running
// `reference.cpp` on them, and records nothing; it rejects naming the custom
// case `reference.cpp` fails on. `submit` judges every case, stopping at the
// first failure, and records a submission. `lastResult` is the last result
// either kept since the app started, null when none.
export interface PracticeRuns {
  run(slug: string): Promise<JudgeResult>;
  submit(slug: string): Promise<JudgeResult>;
  lastResult(slug: string): LastResult | null;
}

export function createPracticeRuns(deps: PracticeRunsDeps): PracticeRuns {
  const { store, progress, judge } = deps;
  const lastResults = new Map<string, LastResult>();

  return {
    async run(slug) {
      const problem = await store.readProblem(slug);
      const inputs = readCustomInputs(
        problem,
        (await store.readText(slug, 'custom-cases.json')) ?? '',
      );
      const examples: JudgeCase[] = problem.cases
        .filter((testCase) => testCase.visible)
        .map((testCase) => ({ ...testCase, source: 'example' }));
      const custom = await answeredCustomCases(store, judge, problem, inputs);
      const result = await judge.judge(
        problem,
        store.filePath(slug, 'solution.cpp'),
        [...examples, ...custom],
        { stopAtFirstFailure: false },
      );
      lastResults.set(slug, { kind: 'run', result });
      return result;
    },
    async submit(slug) {
      const problem = await store.readProblem(slug);
      const code = (await store.readText(slug, 'solution.cpp')) ?? '';
      const cases: JudgeCase[] = problem.cases.map((testCase) => ({
        ...testCase,
        source: testCase.visible ? 'example' : 'hidden',
      }));
      const result = await judge.judge(
        problem,
        store.filePath(slug, 'solution.cpp'),
        cases,
        { stopAtFirstFailure: true, code },
      );
      await progress.recordSubmission(slug, result, code);
      lastResults.set(slug, { kind: 'submit', result });
      return result;
    },
    lastResult: (slug) => lastResults.get(slug) ?? null,
  };
}

function readCustomInputs(problem: Problem, text: string): CustomInput[] {
  try {
    return parseCustomCases(text, problem.signature);
  } catch (error) {
    if (error instanceof ProblemError) {
      throw new Error(`custom-cases.json: ${error.message}`, { cause: error });
    }
    throw error;
  }
}

// The custom cases with their expected answers: a codec case's is its own
// value, and the rest come from running `reference.cpp`.
async function answeredCustomCases(
  store: ProblemStore,
  judge: Judge,
  problem: Problem,
  inputs: CustomInput[],
): Promise<JudgeCase[]> {
  if (inputs.length === 0) {
    return [];
  }
  const signature = problem.signature;
  if (signature.kind === 'codec') {
    return inputs.flatMap((input): JudgeCase[] =>
      'value' in input
        ? [{ input: input.value, visible: true, source: 'custom' }]
        : [],
    );
  }
  return answeredByReference(
    store,
    judge,
    problem,
    signature,
    inputs.filter(
      (input): input is Exclude<CustomInput, { value: JsonValue }> =>
        !('value' in input),
    ),
  );
}

// The custom cases with `reference.cpp`'s outputs as their expected answers.
// The reference runs on cases holding a placeholder answer, so its Wrong Answer
// verdicts mean nothing. Each answer is read as `problem.json` reads one.
async function answeredByReference(
  store: ProblemStore,
  judge: Judge,
  problem: Problem,
  signature: FunctionSignature | DesignSignature,
  inputs: Exclude<CustomInput, { value: JsonValue }>[],
): Promise<JudgeCase[]> {
  const placeholders: JudgeCase[] = inputs.map((input) =>
    'input' in input
      ? { input: input.input, expected: null, visible: true, source: 'custom' }
      : {
          ops: input.ops,
          args: input.args,
          expected: [],
          visible: true,
          source: 'custom',
        },
  );
  const reference = await judge.judge(
    problem,
    store.filePath(problem.slug, 'reference.cpp'),
    placeholders,
    { stopAtFirstFailure: false },
  );
  if (reference.verdict === 'compileError') {
    const firstLine = (reference.compileOutput ?? '').split('\n')[0];
    throw new Error(`reference.cpp does not compile: ${firstLine}`);
  }
  return inputs.map((input, index): JudgeCase => {
    const answer = reference.cases[index];
    const hasNoAnswer =
      answer.verdict === 'timeLimit' || answer.verdict === 'runtimeError';
    if (hasNoAnswer) {
      throw new Error(
        `reference.cpp fails on custom case ${index + 1}: ${answer.verdict}; check the input against the constraints.`,
      );
    }
    try {
      const answered = answeredCase(input, answer.output, signature);
      return { ...answered, source: 'custom' };
    } catch (error) {
      if (error instanceof ProblemError) {
        throw new Error(
          `reference.cpp's answer to custom case ${index + 1} does not fit the signature: ${error.message}`,
          { cause: error },
        );
      }
      throw error;
    }
  });
}
