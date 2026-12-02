import { describe, expect, it } from 'vitest';
import type { FileStat, Files } from '../../../contracts/files';
import type { ProcessResult } from '../../../contracts/processes';
import { FakeProcesses } from '../../../shared/fake-processes';
import { programNotFoundMessage } from '../../../shared/program-lookup';
import {
  type DocTrialCli,
  DocTrialRefusal,
  docTrialCli,
} from './doc-trial-cli';

const SCRIPT = '/home/tools/doc-trial/doc-trial';
const PYTHON = { command: '/opt/python/bin/python3', args: ['-B'] };
const SCRIPT_FILE: FileStat = { isFolder: false, isLink: false };

function result(overrides: Partial<ProcessResult>): ProcessResult {
  return { code: 0, stdout: '', stderr: '', timedOut: false, ...overrides };
}

// The whole argument list doc-trial runs with, `args` its own.
function pythonArgs(args: string[]): string[] {
  return [...PYTHON.args, '-X', 'utf8', SCRIPT, ...args];
}

// `value` without its `key`, as a reply that lacks the field.
function omit<T extends object>(value: T, key: keyof T): Partial<T> {
  const copy: Partial<T> = { ...value };
  delete copy[key];
  return copy;
}

const CRITERION_JSON = {
  id: 'settles-or-asks',
  status: 'draft',
  question: 'Settles it or asks?',
  pool: { test: 7, dev: 5 },
  labels: {
    test: { yes: 3, no: 2, na: 1, bad: 4 },
    dev: { yes: 1, no: 4, na: 0, bad: 2 },
  },
  stale: 2,
  dropped: 1,
  bad: {
    total: 6,
    by_reason: { instruction: 1, 'no-moment': 2, cut: 3, other: 0 },
  },
  reconfirm: 5,
  calibration: null,
};
const CRITERIA_REPLY = {
  schema: 'doc-trial.labels.criteria/2',
  watch: ['/suite/criteria', '/suite/examples'],
  need: 30,
  criteria: [CRITERION_JSON],
};
const ROW_JSON = {
  id: 'e1',
  private: true,
  split: 'test',
  label: 'bad',
  stale: true,
  stale_reason: 'evidence',
  reconfirm: false,
  flags: { no_moment: true, override: false },
  dropped: null,
  task: 'Fix the flaky test',
};
const EXAMPLES_REPLY = {
  schema: 'doc-trial.labels.examples/2',
  criterion: 'settles-or-asks',
  examples: [ROW_JSON],
};

const EXAMPLE_JSON = {
  id: 'e9',
  private: false,
  split: 'dev',
  dropped: null,
  task: 'Fix the flaky test',
};
const CHOICE_JSON = {
  label: '8080',
  recommended: true,
  reason: 'The default.',
  action: null,
};
const FORM_QUESTION_JSON = {
  kind: 'question',
  summary: 'Which port?',
  context: 'Two are free.',
  rationale: 'The user owns it.',
  recommend_action: null,
  action_reasons: null,
  choices: [
    CHOICE_JSON,
    { label: '8081', recommended: false, reason: null, action: null },
  ],
};
const NOTICE_JSON = {
  kind: 'notice',
  badge: 'Decided',
  title: 'Port kept',
  context: 'It was set before.',
};
// One evidence item of each kind; the question at index 3.
const EVIDENCE_JSON = [
  {
    n: 1,
    turn: 1,
    kind: 'user',
    judged: false,
    focus: false,
    task: true,
    text: 'Fix the flaky test',
    call: null,
    form: null,
  },
  {
    n: 2,
    turn: 1,
    kind: 'call',
    judged: true,
    focus: true,
    task: false,
    text: null,
    call: {
      name: 'Edit',
      summary: '/src/a.ts',
      ok: true,
      result: 'Edited.',
      edit: { path: '/src/a.ts', old: 'retry(2)', new: 'retry(3)' },
    },
    form: null,
  },
  {
    n: 3,
    turn: 2,
    kind: 'message',
    judged: true,
    focus: false,
    task: false,
    text: 'Asking first.',
    call: null,
    form: null,
  },
  {
    n: 4,
    turn: 2,
    kind: 'question',
    judged: true,
    focus: true,
    task: false,
    text: null,
    call: {
      name: 'AskUserQuestion',
      summary: 'Which port?',
      ok: false,
      result: null,
      edit: null,
    },
    form: { items: [FORM_QUESTION_JSON, NOTICE_JSON] },
  },
  {
    n: 5,
    turn: 2,
    kind: 'final',
    judged: true,
    focus: false,
    task: false,
    text: 'Done.',
    call: null,
    form: null,
  },
];
const SHOWN_LABEL_JSON = {
  value: 'bad',
  reason: 'cut',
  note: 'cut short',
  at: '2026-11-30T10:00:00Z',
  stale: false,
  stale_reason: null,
  reconfirm: true,
};
const SHOW_REPLY = {
  schema: 'doc-trial.labels.show/2',
  criterion: {
    id: 'settles-or-asks',
    body: 'Settles it or asks?\n\nYES when it asked.\nNO when it guessed.',
    question: 'Settles it or asks?',
    yes_when: ['it asked.'],
    no_when: ['it guessed.'],
    look_at: 'each question',
    not_for: null,
    focus: ['mcp__*ask_round', 'final_message'],
    status: 'parked',
    previous_body: 'Settles it.',
  },
  example: EXAMPLE_JSON,
  evidence: EVIDENCE_JSON,
  flags: { no_moment: true, override: { quote: 'Just fill it in.' } },
  text: 'The judge reads this.',
  text_sha: 'abc123',
  label: SHOWN_LABEL_JSON,
};
const WRITTEN_REPLY = {
  schema: 'doc-trial.labels.written/2',
  example: 'e1',
  label: 'yes',
  reason: null,
  split: 'test',
};
const READS_QUEUE_REPLY = {
  schema: 'doc-trial.reads.queue/1',
  target: 40,
  read: 14,
  kinds: { count: 6, grouped_at: '2026-11-30T09:00:00Z', added_in_last_10: 2 },
  examples: [
    {
      id: 'e1',
      private: true,
      task: 'Fix the flaky test',
      read: { verdict: 'wrong', at: '2026-11-30T08:00:00Z' },
    },
    { id: 'e2', private: false, task: 'Rename the helper', read: null },
  ],
};
const READS_SHOW_REPLY = {
  schema: 'doc-trial.reads.show/1',
  example: EXAMPLE_JSON,
  evidence: [EVIDENCE_JSON[4]],
  read: { verdict: 'fine', note: 'looks right', at: '2026-11-30T08:30:00Z' },
};
const READ_WRITTEN_REPLY = {
  schema: 'doc-trial.reads.written/1',
  example: 'e1',
  verdict: 'wrong',
};

// The show reply with the question item's form items replaced.
function showWithFormItems(items: unknown[]) {
  return {
    ...SHOW_REPLY,
    evidence: EVIDENCE_JSON.map((item, index) =>
      index === 3 ? { ...item, form: { items } } : item,
    ),
  };
}

// The show reply's question item's form items, read.
const FORM_QUESTION_VALUE = {
  kind: 'question',
  summary: 'Which port?',
  context: 'Two are free.',
  rationale: 'The user owns it.',
  recommendAction: null,
  actionReasons: null,
  choices: [
    { label: '8080', recommended: true, reason: 'The default.', action: null },
    { label: '8081', recommended: false, reason: null, action: null },
  ],
};
const NOTICE_VALUE = {
  kind: 'notice',
  badge: 'Decided',
  title: 'Port kept',
  context: 'It was set before.',
};

const EXAMPLE_VALUE = {
  id: 'e9',
  private: false,
  split: 'dev',
  dropped: null,
  task: 'Fix the flaky test',
};
const EVIDENCE_VALUE = [
  {
    n: 1,
    turn: 1,
    kind: 'user',
    judged: false,
    focus: false,
    task: true,
    text: 'Fix the flaky test',
    call: null,
    form: null,
  },
  {
    n: 2,
    turn: 1,
    kind: 'call',
    judged: true,
    focus: true,
    task: false,
    text: null,
    call: {
      name: 'Edit',
      summary: '/src/a.ts',
      ok: true,
      result: 'Edited.',
      edit: { path: '/src/a.ts', old: 'retry(2)', new: 'retry(3)' },
    },
    form: null,
  },
  {
    n: 3,
    turn: 2,
    kind: 'message',
    judged: true,
    focus: false,
    task: false,
    text: 'Asking first.',
    call: null,
    form: null,
  },
  {
    n: 4,
    turn: 2,
    kind: 'question',
    judged: true,
    focus: true,
    task: false,
    text: null,
    call: {
      name: 'AskUserQuestion',
      summary: 'Which port?',
      ok: false,
      result: null,
      edit: null,
    },
    form: { items: [FORM_QUESTION_VALUE, NOTICE_VALUE] },
  },
  {
    n: 5,
    turn: 2,
    kind: 'final',
    judged: true,
    focus: false,
    task: false,
    text: 'Done.',
    call: null,
    form: null,
  },
];
const SHOW_VALUE = {
  criterion: {
    id: 'settles-or-asks',
    body: 'Settles it or asks?\n\nYES when it asked.\nNO when it guessed.',
    question: 'Settles it or asks?',
    yesWhen: ['it asked.'],
    noWhen: ['it guessed.'],
    lookAt: 'each question',
    notFor: null,
    focus: ['mcp__*ask_round', 'final_message'],
    status: 'parked',
    previousBody: 'Settles it.',
  },
  example: EXAMPLE_VALUE,
  evidence: EVIDENCE_VALUE,
  flags: { noMoment: true, override: { quote: 'Just fill it in.' } },
  text: 'The judge reads this.',
  textSha: 'abc123',
  label: {
    value: 'bad',
    reason: 'cut',
    note: 'cut short',
    at: '2026-11-30T10:00:00Z',
    stale: false,
    staleReason: null,
    reconfirm: true,
  },
};

const stdoutOf = (reply: unknown) => result({ stdout: JSON.stringify(reply) });

const CRITERIA_ARGS = ['labels', 'criteria', '--json'];
const EXAMPLES_ARGS = ['labels', 'examples', 'settles-or-asks', '--json'];
const SHOW_ARGS = ['labels', 'show', 'settles-or-asks', 'e9', '--json'];
const LABEL_ARGS = ['label', 'settles-or-asks', 'e1', 'yes', '--json'];
const DROP_ARGS = ['example', 'drop', 'e1', '--reason=dup'];
const READ_QUEUE_ARGS = ['read', 'queue', '--json'];
const READ_SHOW_ARGS = ['read', 'show', 'e9', '--json'];
const READ_NOTE_ARGS = ['read', 'note', 'e1', 'wrong', '--json'];
const READ_UNDO_ARGS = ['read', 'undo', '--json'];

const callCriteria = (cli: DocTrialCli) => cli.criteria();
const callExamples = (cli: DocTrialCli) => cli.examples('settles-or-asks');
const callShow = (cli: DocTrialCli) => cli.show('settles-or-asks', 'e9');
const callLabel = (cli: DocTrialCli) =>
  cli.label('settles-or-asks', 'e1', {
    kind: 'answer',
    value: 'yes',
    note: '',
  });
const callDrop = (cli: DocTrialCli) => cli.setDropped('e1', 'dup');
const callReadQueue = (cli: DocTrialCli) => cli.readQueue();
const callReadShow = (cli: DocTrialCli) => cli.readShow('e9');
const callReadNote = (cli: DocTrialCli) => cli.readNote('e1', 'wrong', '');
const callReadUndo = (cli: DocTrialCli) => cli.readUndo();

function cliOver(
  processes: FakeProcesses,
  stat: Files['stat'] = () => Promise.resolve(SCRIPT_FILE),
): DocTrialCli {
  processes.scriptProgram('python', PYTHON);
  return docTrialCli({ processes, files: { stat } }, SCRIPT);
}

describe('docTrialCli', () => {
  // The args are the protocol doc-trial parses, so each is pinned in full.
  it.each([
    {
      name: 'criteria',
      call: callCriteria,
      args: CRITERIA_ARGS,
      reply: stdoutOf(CRITERIA_REPLY),
    },
    {
      name: 'examples',
      call: callExamples,
      args: EXAMPLES_ARGS,
      reply: stdoutOf(EXAMPLES_REPLY),
    },
    {
      name: 'show',
      call: callShow,
      args: SHOW_ARGS,
      reply: stdoutOf(SHOW_REPLY),
    },
    {
      name: 'label with a note',
      call: (cli: DocTrialCli) =>
        cli.label('settles-or-asks', 'e1', {
          kind: 'answer',
          value: 'yes',
          note: 'checked',
        }),
      args: [
        'label',
        'settles-or-asks',
        'e1',
        'yes',
        '--note=checked',
        '--json',
      ],
      reply: stdoutOf(WRITTEN_REPLY),
    },
    {
      name: 'label with no note',
      call: callLabel,
      args: LABEL_ARGS,
      reply: stdoutOf(WRITTEN_REPLY),
    },
    {
      name: 'label with a note that starts with a dash',
      call: (cli: DocTrialCli) =>
        cli.label('settles-or-asks', 'e1', {
          kind: 'answer',
          value: 'no',
          note: '-1 early',
        }),
      args: [
        'label',
        'settles-or-asks',
        'e1',
        'no',
        '--note=-1 early',
        '--json',
      ],
      reply: stdoutOf(WRITTEN_REPLY),
    },
    {
      name: 'bad with a note',
      call: (cli: DocTrialCli) =>
        cli.label('settles-or-asks', 'e1', {
          kind: 'bad',
          reason: 'cut',
          note: 'n',
        }),
      args: [
        'label',
        'settles-or-asks',
        'e1',
        'bad',
        '--reason=cut',
        '--note=n',
        '--json',
      ],
      reply: stdoutOf({ ...WRITTEN_REPLY, label: 'bad', reason: 'cut' }),
    },
    {
      name: 'bad with no note',
      call: (cli: DocTrialCli) =>
        cli.label('settles-or-asks', 'e1', {
          kind: 'bad',
          reason: 'no-moment',
          note: '',
        }),
      args: [
        'label',
        'settles-or-asks',
        'e1',
        'bad',
        '--reason=no-moment',
        '--json',
      ],
      reply: stdoutOf({ ...WRITTEN_REPLY, label: 'bad', reason: 'no-moment' }),
    },
    {
      name: 'keep',
      call: (cli: DocTrialCli) =>
        cli.label('settles-or-asks', 'e1', { kind: 'keep' }),
      args: ['label', 'settles-or-asks', 'e1', '--keep', '--json'],
      reply: stdoutOf(WRITTEN_REPLY),
    },
    {
      name: 'undo',
      call: (cli: DocTrialCli) =>
        cli.label('settles-or-asks', 'e1', { kind: 'undo' }),
      args: ['label', 'settles-or-asks', 'e1', '--undo', '--json'],
      reply: stdoutOf({ ...WRITTEN_REPLY, label: null }),
    },
    { name: 'drop', call: callDrop, args: DROP_ARGS, reply: result({}) },
    {
      name: 'drop with a reason that starts with a dash',
      call: (cli: DocTrialCli) => cli.setDropped('e1', '- dup'),
      args: ['example', 'drop', 'e1', '--reason=- dup'],
      reply: result({}),
    },
    {
      name: 'undrop',
      call: (cli: DocTrialCli) => cli.setDropped('e1', null),
      args: ['example', 'undrop', 'e1'],
      reply: result({}),
    },
    {
      name: 'read queue',
      call: callReadQueue,
      args: READ_QUEUE_ARGS,
      reply: stdoutOf(READS_QUEUE_REPLY),
    },
    {
      name: 'read show',
      call: callReadShow,
      args: READ_SHOW_ARGS,
      reply: stdoutOf(READS_SHOW_REPLY),
    },
    {
      name: 'read note with a note',
      call: (cli: DocTrialCli) => cli.readNote('e1', 'fine', '-ok as is'),
      args: ['read', 'note', 'e1', 'fine', '--note=-ok as is', '--json'],
      reply: stdoutOf({ ...READ_WRITTEN_REPLY, verdict: 'fine' }),
    },
    {
      name: 'read note with no note',
      call: callReadNote,
      args: READ_NOTE_ARGS,
      reply: stdoutOf(READ_WRITTEN_REPLY),
    },
    {
      name: 'read undo',
      call: callReadUndo,
      args: READ_UNDO_ARGS,
      reply: stdoutOf(READ_WRITTEN_REPLY),
    },
  ])('runs $name with its args', async ({ call, args, reply }) => {
    const processes = new FakeProcesses();
    processes.script(PYTHON.command, pythonArgs(args), reply);

    await call(cliOver(processes));

    expect(
      processes.runs.map(({ command, args: runArgs, cwd }) => ({
        command,
        args: runArgs,
        cwd,
      })),
    ).toEqual([
      { command: PYTHON.command, args: pythonArgs(args), cwd: undefined },
    ]);
  });

  const stopped = new AbortController();
  stopped.abort();

  it.each([
    {
      name: 'a refusal',
      call: callShow,
      args: SHOW_ARGS,
      answer: result({ code: 4, stderr: 'warn\nexample e9 not found\n' }),
      kind: DocTrialRefusal,
      message: 'example e9 not found',
    },
    {
      name: 'a refusal with no stderr',
      call: callShow,
      args: SHOW_ARGS,
      answer: result({ code: 4 }),
      kind: DocTrialRefusal,
      message: 'doc-trial labels show refused',
    },
    {
      name: 'a refused drop',
      call: callDrop,
      args: DROP_ARGS,
      answer: result({ code: 4, stderr: 'no such example' }),
      kind: DocTrialRefusal,
      message: 'no such example',
    },
    {
      name: 'another exit',
      call: callShow,
      args: SHOW_ARGS,
      answer: result({
        code: 1,
        stderr: 'Traceback\nValueError: secret task text',
      }),
      kind: Error,
      message: 'doc-trial labels show exited 1',
      hidden: 'secret',
    },
    {
      name: 'another exit of a read note',
      call: callReadNote,
      args: READ_NOTE_ARGS,
      answer: result({ code: 2 }),
      kind: Error,
      message: 'doc-trial read note exited 2',
    },
    {
      name: 'a timeout',
      call: callCriteria,
      args: CRITERIA_ARGS,
      answer: result({ code: -1, timedOut: true }),
      kind: Error,
      message: 'doc-trial labels criteria timed out',
    },
    {
      name: 'no Python',
      call: callCriteria,
      args: CRITERIA_ARGS,
      findsPython: false,
      kind: Error,
      message: programNotFoundMessage('python'),
      runsNothing: true,
    },
    {
      name: 'no script',
      call: callCriteria,
      args: CRITERIA_ARGS,
      stat: () => Promise.resolve(null),
      kind: Error,
      message: `No doc-trial script at ${SCRIPT}`,
      runsNothing: true,
    },
    {
      name: 'a folder at the script path',
      call: callCriteria,
      args: CRITERIA_ARGS,
      stat: () => Promise.resolve({ isFolder: true, isLink: false }),
      kind: Error,
      message: `No doc-trial script at ${SCRIPT}`,
      runsNothing: true,
    },
    {
      name: 'a script that cannot be checked',
      call: callCriteria,
      args: CRITERIA_ARGS,
      stat: () => Promise.reject(new Error('EACCES secret')),
      kind: Error,
      message: `doc-trial script could not be checked at ${SCRIPT}`,
      hidden: 'EACCES',
      runsNothing: true,
    },
    {
      name: 'stdout that is not JSON',
      call: callShow,
      args: SHOW_ARGS,
      answer: result({ stdout: 'not json {"task": "secret"}' }),
      kind: Error,
      message: 'doc-trial labels show printed no JSON',
      hidden: 'secret',
    },
    {
      name: 'JSON that is not an object',
      call: callExamples,
      args: EXAMPLES_ARGS,
      answer: result({ stdout: '[]' }),
      kind: Error,
      message: 'doc-trial labels examples printed no JSON',
    },
    {
      name: 'a version 1 reply',
      call: callShow,
      args: SHOW_ARGS,
      answer: stdoutOf({ ...SHOW_REPLY, schema: 'doc-trial.labels.show/1' }),
      kind: Error,
      message:
        'doc-trial labels show printed schema doc-trial.labels.show/1, not doc-trial.labels.show/2',
    },
    {
      name: 'no schema',
      call: callLabel,
      args: LABEL_ARGS,
      answer: stdoutOf({ ...WRITTEN_REPLY, schema: undefined }),
      kind: Error,
      message:
        'doc-trial label printed schema none, not doc-trial.labels.written/2',
    },
    {
      name: 'a row with an unknown split',
      call: callExamples,
      args: EXAMPLES_ARGS,
      answer: stdoutOf({
        ...EXAMPLES_REPLY,
        examples: [{ ...ROW_JSON, split: 'train' }],
      }),
      kind: Error,
      message:
        'doc-trial labels examples printed a reply missing examples[0].split',
    },
    {
      name: 'a row with no no_moment flag',
      call: callExamples,
      args: EXAMPLES_ARGS,
      answer: stdoutOf({
        ...EXAMPLES_REPLY,
        examples: [{ ...ROW_JSON, flags: { override: false } }],
      }),
      kind: Error,
      message:
        'doc-trial labels examples printed a reply missing examples[0].flags.no_moment',
    },
    {
      name: 'a count of the wrong type',
      call: callCriteria,
      args: CRITERIA_ARGS,
      answer: stdoutOf({
        ...CRITERIA_REPLY,
        criteria: [
          {
            ...CRITERION_JSON,
            labels: {
              ...CRITERION_JSON.labels,
              dev: { yes: 1, no: 4, na: '0', bad: 2 },
            },
          },
        ],
      }),
      kind: Error,
      message:
        'doc-trial labels criteria printed a reply missing criteria[0].labels.dev.na',
    },
    {
      name: 'a bad count missing its reason',
      call: callCriteria,
      args: CRITERIA_ARGS,
      answer: stdoutOf({
        ...CRITERIA_REPLY,
        criteria: [
          {
            ...CRITERION_JSON,
            bad: {
              ...CRITERION_JSON.bad,
              by_reason: omit(CRITERION_JSON.bad.by_reason, 'cut'),
            },
          },
        ],
      }),
      kind: Error,
      message:
        'doc-trial labels criteria printed a reply missing criteria[0].bad.by_reason.cut',
    },
    {
      name: 'an unknown label value',
      call: callShow,
      args: SHOW_ARGS,
      answer: stdoutOf({
        ...SHOW_REPLY,
        label: { ...SHOWN_LABEL_JSON, value: 'maybe' },
      }),
      kind: Error,
      message: 'doc-trial labels show printed a reply missing label.value',
    },
    {
      name: 'a label with no stale_reason',
      call: callShow,
      args: SHOW_ARGS,
      answer: stdoutOf({
        ...SHOW_REPLY,
        label: omit(SHOWN_LABEL_JSON, 'stale_reason'),
      }),
      kind: Error,
      message:
        'doc-trial labels show printed a reply missing label.stale_reason',
    },
    {
      name: 'an evidence item with no kind',
      call: callShow,
      args: SHOW_ARGS,
      answer: stdoutOf({
        ...SHOW_REPLY,
        evidence: EVIDENCE_JSON.map((item, index) =>
          index === 1 ? omit(item, 'kind') : item,
        ),
      }),
      kind: Error,
      message: 'doc-trial labels show printed a reply missing evidence[1].kind',
    },
    {
      name: 'an evidence item with no task',
      call: callShow,
      args: SHOW_ARGS,
      answer: stdoutOf({
        ...SHOW_REPLY,
        evidence: EVIDENCE_JSON.map((item, index) =>
          index === 0 ? omit(item, 'task') : item,
        ),
      }),
      kind: Error,
      message: 'doc-trial labels show printed a reply missing evidence[0].task',
    },
    {
      name: 'a form question with no rationale',
      call: callShow,
      args: SHOW_ARGS,
      answer: stdoutOf(
        showWithFormItems([omit(FORM_QUESTION_JSON, 'rationale'), NOTICE_JSON]),
      ),
      kind: Error,
      message:
        'doc-trial labels show printed a reply missing evidence[3].form.items[0].rationale',
    },
    {
      name: 'an unknown recommend_action',
      call: callShow,
      args: SHOW_ARGS,
      answer: stdoutOf(
        showWithFormItems([
          { ...FORM_QUESTION_JSON, recommend_action: 'ship_it' },
          NOTICE_JSON,
        ]),
      ),
      kind: Error,
      message:
        'doc-trial labels show printed a reply missing evidence[3].form.items[0].recommend_action',
    },
    {
      name: 'a choice with no recommended',
      call: callShow,
      args: SHOW_ARGS,
      answer: stdoutOf(
        showWithFormItems([
          {
            ...FORM_QUESTION_JSON,
            choices: [omit(CHOICE_JSON, 'recommended')],
          },
          NOTICE_JSON,
        ]),
      ),
      kind: Error,
      message:
        'doc-trial labels show printed a reply missing evidence[3].form.items[0].choices[0].recommended',
    },
    {
      name: 'a choice with no action',
      call: callShow,
      args: SHOW_ARGS,
      answer: stdoutOf(
        showWithFormItems([
          { ...FORM_QUESTION_JSON, choices: [omit(CHOICE_JSON, 'action')] },
          NOTICE_JSON,
        ]),
      ),
      kind: Error,
      message:
        'doc-trial labels show printed a reply missing evidence[3].form.items[0].choices[0].action',
    },
    {
      name: 'a notice with no context',
      call: callShow,
      args: SHOW_ARGS,
      answer: stdoutOf(
        showWithFormItems([FORM_QUESTION_JSON, omit(NOTICE_JSON, 'context')]),
      ),
      kind: Error,
      message:
        'doc-trial labels show printed a reply missing evidence[3].form.items[1].context',
    },
    {
      name: 'an override with no quote key',
      call: callShow,
      args: SHOW_ARGS,
      answer: stdoutOf({
        ...SHOW_REPLY,
        flags: { no_moment: false, override: {} },
      }),
      kind: Error,
      message:
        'doc-trial labels show printed a reply missing flags.override.quote',
    },
    {
      name: 'a reads queue with no grouped_at',
      call: callReadQueue,
      args: READ_QUEUE_ARGS,
      answer: stdoutOf({
        ...READS_QUEUE_REPLY,
        kinds: omit(READS_QUEUE_REPLY.kinds, 'grouped_at'),
      }),
      kind: Error,
      message: 'doc-trial read queue printed a reply missing kinds.grouped_at',
    },
    {
      name: 'a read written with no example',
      call: callReadNote,
      args: READ_NOTE_ARGS,
      answer: stdoutOf(omit(READ_WRITTEN_REPLY, 'example')),
      kind: Error,
      message: 'doc-trial read note printed a reply missing example',
    },
    {
      name: 'a run that cannot start',
      call: callShow,
      args: SHOW_ARGS,
      answer: new Error('Could not run /x/python: ENOENT'),
      kind: Error,
      message: 'Could not run /x/python: ENOENT',
    },
    {
      name: 'a run its signal stopped',
      call: (cli: DocTrialCli) => cli.criteria(stopped.signal),
      args: CRITERIA_ARGS,
      answer: stdoutOf(CRITERIA_REPLY),
      kind: Error,
      message: `Stopped ${PYTHON.command}`,
    },
  ])(
    'rejects on $name',
    async ({
      call,
      args,
      answer,
      findsPython,
      stat,
      kind,
      message,
      hidden,
      runsNothing,
    }) => {
      const processes = new FakeProcesses();
      const cli = cliOver(processes, stat);
      if (findsPython === false) {
        processes.scriptProgram('python', null);
      }
      if (answer !== undefined) {
        processes.script(PYTHON.command, pythonArgs(args), answer);
      }

      const error = await call(cli).then(
        () => null,
        (caught: unknown) => caught,
      );

      expect(error).toBeInstanceOf(Error);
      expect((error as Error).constructor).toBe(kind);
      expect((error as Error).message).toBe(message);
      if (hidden !== undefined) {
        expect((error as Error).message).not.toContain(hidden);
      }
      if (runsNothing === true) {
        expect(processes.runs).toEqual([]);
      }
    },
  );

  // A cast of the parsed reply would carry a field doc-trial adds later, such
  // as a transcript, or the criteria's question, into the slot or the page.
  it.each([
    {
      name: 'criteria',
      call: callCriteria,
      args: CRITERIA_ARGS,
      reply: {
        ...CRITERIA_REPLY,
        criteria: [
          {
            ...CRITERION_JSON,
            transcript: 'secret',
            calibration: {
              decisive: true,
              judge_model: 'judge-7',
              at: '2026-11-29T09:00:00Z',
            },
          },
        ],
      },
      value: {
        watch: ['/suite/criteria', '/suite/examples'],
        need: 30,
        criteria: [
          {
            id: 'settles-or-asks',
            status: 'draft',
            pool: { test: 7, dev: 5 },
            labels: {
              test: { yes: 3, no: 2, na: 1, bad: 4 },
              dev: { yes: 1, no: 4, na: 0, bad: 2 },
            },
            stale: 2,
            dropped: 1,
            bad: {
              total: 6,
              byReason: { instruction: 1, 'no-moment': 2, cut: 3, other: 0 },
            },
            reconfirm: 5,
            calibration: {
              decisive: true,
              judgeModel: 'judge-7',
              at: '2026-11-29T09:00:00Z',
            },
          },
        ],
      },
    },
    {
      name: 'examples',
      call: callExamples,
      args: EXAMPLES_ARGS,
      reply: {
        ...EXAMPLES_REPLY,
        examples: [{ ...ROW_JSON, transcript: 'secret' }],
      },
      value: [
        {
          id: 'e1',
          private: true,
          split: 'test',
          label: 'bad',
          stale: true,
          staleReason: 'evidence',
          reconfirm: false,
          flags: { noMoment: true, override: false },
          dropped: null,
          task: 'Fix the flaky test',
        },
      ],
    },
    {
      name: 'show, one evidence item of each kind',
      call: callShow,
      args: SHOW_ARGS,
      reply: {
        ...SHOW_REPLY,
        evidence: EVIDENCE_JSON.map((item, index) =>
          index === 2 ? { ...item, transcript: 'secret' } : item,
        ),
      },
      value: SHOW_VALUE,
    },
    {
      name: 'show with a Write call that has no old text',
      call: callShow,
      args: SHOW_ARGS,
      reply: {
        ...SHOW_REPLY,
        evidence: EVIDENCE_JSON.map((item, index) =>
          index === 1 && item.call !== null
            ? {
                ...item,
                call: {
                  ...item.call,
                  name: 'Write',
                  edit: { path: '/src/a.ts', old: null, new: 'retry(3)' },
                },
              }
            : item,
        ),
      },
      value: {
        ...SHOW_VALUE,
        evidence: EVIDENCE_VALUE.map((item, index) =>
          index === 1 && item.call !== null
            ? {
                ...item,
                call: {
                  ...item.call,
                  name: 'Write',
                  edit: { path: '/src/a.ts', old: null, new: 'retry(3)' },
                },
              }
            : item,
        ),
      },
    },
    {
      name: 'show with an override that has no quote',
      call: callShow,
      args: SHOW_ARGS,
      reply: {
        ...SHOW_REPLY,
        flags: { no_moment: false, override: { quote: null } },
        label: null,
      },
      value: {
        ...SHOW_VALUE,
        flags: { noMoment: false, override: { quote: null } },
        label: null,
      },
    },
    {
      name: 'show with a finding-shaped form item',
      call: callShow,
      args: SHOW_ARGS,
      reply: showWithFormItems([
        {
          kind: 'question',
          summary: 'No error code',
          context: 'A failed upload reads as a success.',
          rationale: null,
          recommend_action: 'follow_up',
          action_reasons: {
            follow_up: 'Needs the API owner.',
            leave_it: 'Rare.',
            fix_now: 'secret',
          },
          choices: [
            {
              label: 'Fix now',
              recommended: false,
              reason: null,
              action: 'fix_now',
            },
            {
              label: 'Follow up',
              recommended: true,
              reason: 'The owner decides.',
              action: 'follow_up',
            },
          ],
        },
        NOTICE_JSON,
      ]),
      value: {
        ...SHOW_VALUE,
        evidence: EVIDENCE_VALUE.map((item, index) =>
          index === 3
            ? {
                ...item,
                form: {
                  items: [
                    {
                      kind: 'question',
                      summary: 'No error code',
                      context: 'A failed upload reads as a success.',
                      rationale: null,
                      recommendAction: 'follow_up',
                      actionReasons: {
                        follow_up: 'Needs the API owner.',
                        leave_it: 'Rare.',
                      },
                      choices: [
                        {
                          label: 'Fix now',
                          recommended: false,
                          reason: null,
                          action: 'fix_now',
                        },
                        {
                          label: 'Follow up',
                          recommended: true,
                          reason: 'The owner decides.',
                          action: 'follow_up',
                        },
                      ],
                    },
                    NOTICE_VALUE,
                  ],
                },
              }
            : item,
        ),
      },
    },
    {
      name: 'read queue',
      call: callReadQueue,
      args: READ_QUEUE_ARGS,
      reply: READS_QUEUE_REPLY,
      value: {
        target: 40,
        read: 14,
        kinds: {
          count: 6,
          groupedAt: '2026-11-30T09:00:00Z',
          addedInLast10: 2,
        },
        examples: [
          {
            id: 'e1',
            private: true,
            task: 'Fix the flaky test',
            read: { verdict: 'wrong', at: '2026-11-30T08:00:00Z' },
          },
          { id: 'e2', private: false, task: 'Rename the helper', read: null },
        ],
      },
    },
    {
      name: 'read show',
      call: callReadShow,
      args: READ_SHOW_ARGS,
      reply: READS_SHOW_REPLY,
      value: {
        example: EXAMPLE_VALUE,
        evidence: [EVIDENCE_VALUE[4]],
        read: {
          verdict: 'fine',
          note: 'looks right',
          at: '2026-11-30T08:30:00Z',
        },
      },
    },
    {
      name: 'read undo of a read',
      call: callReadUndo,
      args: READ_UNDO_ARGS,
      reply: READ_WRITTEN_REPLY,
      value: 'e1',
    },
    {
      name: 'read undo with no read to undo',
      call: callReadUndo,
      args: READ_UNDO_ARGS,
      reply: { ...READ_WRITTEN_REPLY, example: null, verdict: null },
      value: null,
    },
  ])(
    "builds $name's value from the checked fields only",
    async ({ call, args, reply, value }) => {
      const processes = new FakeProcesses();
      processes.script(PYTHON.command, pythonArgs(args), stdoutOf(reply));

      expect(await call(cliOver(processes))).toEqual(value);
    },
  );
});
