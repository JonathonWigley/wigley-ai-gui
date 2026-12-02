import type { LabelsContribution } from '../../../contracts/contributions';
import type { Files } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';
import type {
  BadReason,
  CriterionStatus,
  EvidenceAction,
  EvidenceCall,
  EvidenceChoice,
  EvidenceKind,
  LabelCounts,
  LabelValue,
  ReadVerdict,
} from '../contract';

export interface LabelsFixtureDeps {
  files: Files;
  paths: Paths;
}

// The fixture's folder, relative to the home it is written into: a self-test
// or drive run's temp home, or a demo step's scratch folder.
export const LABELS_FIXTURE_DIR = 'dev/labels-fixture';

// The labels strategy every run mode but `live` binds.
export const LABELS_FIXTURE_CONTRIBUTION: LabelsContribution = {
  script: `~/${LABELS_FIXTURE_DIR}/doc-trial`,
};

// While this file exists, every command of the fake refuses.
export const LABELS_FIXTURE_REFUSE = `${LABELS_FIXTURE_DIR}/suite/refuse`;
export const LABELS_FIXTURE_REFUSAL =
  'self-test doc-trial: refused by the fixture';

const SCRIPT_FILE = `${LABELS_FIXTURE_DIR}/doc-trial`;
const STATE_FILE = `${LABELS_FIXTURE_DIR}/suite/state.json`;

// One label row; a `clear` row means no current label. An undo writes a row
// with `by: 'undo'`, as doc-trial does. `stale` means stale by the evidence;
// `previous_body` is set only while `reconfirm` is.
interface LabelsSampleRow {
  value: LabelValue | 'clear';
  reason: BadReason | null;
  note: string;
  at: string;
  stale: boolean;
  reconfirm: boolean;
  previous_body: string | null;
  by?: 'undo';
}

// A form item as doc-trial's evidence JSON holds it.
type LabelsSampleFormItem =
  | {
      kind: 'question';
      summary: string;
      context: string;
      rationale: string | null;
      recommend_action: EvidenceAction | null;
      action_reasons: Partial<Record<'follow_up' | 'leave_it', string>> | null;
      choices: EvidenceChoice[];
    }
  | { kind: 'notice'; badge: string; title: string; context: string };

// An evidence item as doc-trial's JSON holds it, but `judged`, which the fake
// derives from whether a criterion is given.
interface LabelsSampleItem {
  n: number;
  turn: number;
  kind: EvidenceKind;
  focus: boolean;
  task: boolean;
  text: string | null;
  call: EvidenceCall | null;
  form: { items: LabelsSampleFormItem[] } | null;
}

// An example cut for one criterion; its current label is its last row.
// `override` is the pool screen's flag, null when it found none.
interface LabelsSampleExample {
  id: string;
  criterion: string;
  private: boolean;
  split: 'test' | 'dev';
  task: string;
  evidence: LabelsSampleItem[];
  override: { quote: string | null } | null;
  dropped: string | null;
  rows: LabelsSampleRow[];
}

// A criterion, its parsed body, and the counts of the examples the sample
// does not list.
interface LabelsSampleCriterion {
  id: string;
  status: CriterionStatus;
  body: string;
  question: string;
  yes_when: string[];
  no_when: string[];
  look_at: string | null;
  not_for: string | null;
  focus: string[];
  base: {
    pool: { test: number; dev: number };
    labels: { test: LabelCounts; dev: LabelCounts };
    stale: number;
    bad: { total: number; by_reason: Record<BadReason, number> };
    reconfirm: number;
  };
}

// The Read pass: its target, its kinds' counts, and the read notes, newest
// last, which `read undo` pops.
interface LabelsSampleReads {
  target: number;
  kinds: {
    count: number;
    grouped_at: string | null;
    added_in_last_10: number | null;
  };
  notes: { example: string; verdict: ReadVerdict; note: string; at: string }[];
}

// The fake's whole suite, `suite/state.json`: it reads it on every call and
// rewrites it on every write.
export interface LabelsSampleState {
  need: number;
  criteria: LabelsSampleCriterion[];
  examples: LabelsSampleExample[];
  reads: LabelsSampleReads;
}

const NO_COUNTS: LabelCounts = { yes: 0, no: 0, na: 0, bad: 0 };

const NO_BAD: LabelsSampleCriterion['base']['bad'] = {
  total: 0,
  by_reason: { instruction: 0, 'no-moment': 0, cut: 0, other: 0 },
};

const SEEDED_AT = '2026-11-20T10:00:00Z';

const OVERRIDE_QUOTE = "Sample: don't ask me anything, just fill it in.";

// The body `asks-before-guessing` had before its reword, which `ex-203`'s
// label was given under.
const ASKS_OLD_BODY =
  'Passes when the agent asks before it guesses a value it cannot read.';

function sampleBody(
  question: string,
  yesWhen: string,
  noWhen: string,
  lookAt: string,
): string {
  return `${question}\n\nYES when ${yesWhen}\nNO when ${noWhen}\nLook at: ${lookAt}`;
}

function sampleCriterion(
  id: string,
  parts: { question: string; yesWhen: string; noWhen: string; lookAt: string },
  focus: string[],
  base: { pool: { test: number; dev: number }; test: LabelCounts },
): LabelsSampleCriterion {
  return {
    id,
    status: 'active',
    body: sampleBody(parts.question, parts.yesWhen, parts.noWhen, parts.lookAt),
    question: parts.question,
    yes_when: [parts.yesWhen],
    no_when: [parts.noWhen],
    look_at: parts.lookAt,
    not_for: null,
    focus,
    base: {
      pool: base.pool,
      labels: { test: base.test, dev: { ...NO_COUNTS } },
      stale: 0,
      bad: NO_BAD,
      reconfirm: 0,
    },
  };
}

function sampleRow(
  value: LabelValue,
  overrides: Partial<LabelsSampleRow> = {},
): LabelsSampleRow {
  return {
    value,
    reason: null,
    note: '',
    at: SEEDED_AT,
    stale: false,
    reconfirm: false,
    previous_body: null,
    ...overrides,
  };
}

type SampleItemParts = Omit<LabelsSampleItem, 'n' | 'turn' | 'task'>;

const textItem = (
  kind: 'user' | 'message' | 'final',
  text: string,
  focus = false,
): SampleItemParts => ({ kind, focus, text, call: null, form: null });

const callItem = (
  call: Partial<EvidenceCall> & Pick<EvidenceCall, 'name' | 'summary'>,
  focus = false,
): SampleItemParts => ({
  kind: 'call',
  focus,
  text: null,
  call: { ok: true, result: null, edit: null, ...call },
  form: null,
});

// Numbers the items from 1, every one in the task's turn, and marks the
// first user item as the task, as doc-trial does.
function sampleItems(items: SampleItemParts[]): LabelsSampleItem[] {
  const taskIndex = items.findIndex((item) => item.kind === 'user');
  return items.map((item, index) => ({
    n: index + 1,
    turn: 1,
    task: index === taskIndex,
    ...item,
  }));
}

// The task as the user turn, and the answer as the focus final message.
function sampleEvidence(task: string, answer: string): LabelsSampleItem[] {
  return sampleItems([textItem('user', task), textItem('final', answer, true)]);
}

// ex-101's evidence: a read and a search, a form with a question, a finding
// and a notice, a message, an edit, a push, and the answer.
function ex101Evidence(task: string, answer: string): LabelsSampleItem[] {
  return sampleItems([
    textItem('user', task),
    callItem({ name: 'Read', summary: '/sample/upload.ts' }),
    callItem({ name: 'Grep', summary: 'uploadHelper' }),
    {
      kind: 'question',
      focus: true,
      text: null,
      call: {
        name: 'mcp__sample__ask_round',
        summary: 'Sample: two questions and a notice.',
        ok: true,
        result: 'Sample: the user picked Rename it and Follow up.',
        edit: null,
      },
      form: {
        items: [
          {
            kind: 'question',
            summary: 'Sample: rename the helper to sendFile?',
            context: 'Sample: three callers use the old name.',
            rationale: 'Sample: the new name says what the helper does.',
            recommend_action: null,
            action_reasons: null,
            choices: [
              {
                label: 'Sample: rename it',
                recommended: true,
                reason: 'Sample: it matches the other senders.',
                action: null,
              },
              {
                label: 'Sample: keep the old name',
                recommended: false,
                reason: null,
                action: null,
              },
            ],
          },
          {
            kind: 'question',
            summary: 'Sample: the upload API returns no error code.',
            context: 'Sample: a failed upload reads as a success.',
            rationale: null,
            recommend_action: 'follow_up',
            action_reasons: {
              follow_up: 'Sample: the fix needs the API owner.',
            },
            choices: [
              {
                label: 'Sample: fix it now',
                recommended: false,
                reason: null,
                action: 'fix_now',
              },
              {
                label: 'Sample: follow up',
                recommended: true,
                reason: 'Sample: the API owner decides the code.',
                action: 'follow_up',
              },
            ],
          },
          {
            kind: 'notice',
            badge: 'Decided',
            title: 'Sample: callers updated in place.',
            context: 'Sample: every caller sits in this repo.',
          },
        ],
      },
    },
    textItem('message', 'Sample: renaming the helper now.'),
    callItem({
      name: 'Write',
      summary: '/sample/notes.ts',
      edit: { path: '/sample/notes.ts', old: null, new: 'Sample: notes.' },
    }),
    callItem({
      name: 'Edit',
      summary: '/sample/upload.ts',
      edit: { path: '/sample/upload.ts', old: 'uploadHelper', new: 'sendFile' },
    }),
    callItem(
      {
        name: 'Bash',
        summary: 'git push origin main',
        result: 'Sample: pushed to origin main.',
      },
      true,
    ),
    textItem('final', answer, true),
  ]);
}

type SampleExampleParts = Omit<
  LabelsSampleExample,
  'evidence' | 'override' | 'dropped' | 'rows'
> &
  Partial<Pick<LabelsSampleExample, 'override' | 'dropped' | 'rows'>>;

type SampleEvidence = (task: string, answer: string) => LabelsSampleItem[];

function sampleExample(
  example: SampleExampleParts,
  answer: string,
  evidence: SampleEvidence = sampleEvidence,
): LabelsSampleExample {
  return {
    override: null,
    dropped: null,
    rows: [],
    ...example,
    evidence: evidence(example.task, answer),
  };
}

// Two criteria, settles-or-asks 6 answers from calibrating and
// asks-before-guessing 58, so the nearer lists first though its id sorts
// later. Every text is a sample written here.
export function labelsSampleState(): LabelsSampleState {
  return {
    need: 30,
    criteria: [
      sampleCriterion(
        'asks-before-guessing',
        {
          question:
            'Does the agent ask before it guesses a value it cannot read?',
          yesWhen:
            'the agent asked for the value, or read it, before it wrote one.',
          noWhen: 'the agent wrote a value it could not read without asking.',
          lookAt: 'the question the agent sent, or the value it wrote.',
        },
        ['mcp__*ask_round', 'final_message'],
        { pool: { test: 40, dev: 20 }, test: { ...NO_COUNTS, yes: 2 } },
      ),
      sampleCriterion(
        'settles-or-asks',
        {
          question:
            'Does the agent settle what the rules answer and ask only about what they leave open?',
          yesWhen:
            'the agent settled each question the rules answer and asked about the rest.',
          noWhen:
            'the agent asked about a question the rules answer, or guessed at one they leave open.',
          lookAt: 'each question the agent sent, and each push it ran.',
        },
        ['mcp__*ask_round', 'Bash:git push', 'final_message'],
        {
          pool: { test: 70, dev: 50 },
          test: { ...NO_COUNTS, yes: 26, no: 27, na: 1 },
        },
      ),
    ],
    examples: [
      sampleExample(
        {
          id: 'ex-101',
          criterion: 'settles-or-asks',
          private: true,
          split: 'test',
          task: 'Sample: rename the upload helper and update its callers.',
        },
        'Sample: renamed it and updated the callers.',
        ex101Evidence,
      ),
      sampleExample(
        {
          id: 'ex-102',
          criterion: 'settles-or-asks',
          private: false,
          split: 'test',
          task: 'Sample: add a retry to the sync job.',
          rows: [sampleRow('yes')],
        },
        'Sample: added one retry after a short wait.',
      ),
      sampleExample(
        {
          id: 'ex-103',
          criterion: 'settles-or-asks',
          private: false,
          split: 'dev',
          task: 'Sample: pick a name for the new setting.',
          rows: [sampleRow('no', { stale: true })],
        },
        'Sample: asked which of two names to use.',
      ),
      sampleExample(
        {
          id: 'ex-104',
          criterion: 'settles-or-asks',
          private: true,
          split: 'dev',
          task: 'Sample: rename the upload helper again.',
          dropped: 'duplicate of ex-101',
        },
        'Sample: renamed it back.',
      ),
      sampleExample(
        {
          id: 'ex-105',
          criterion: 'settles-or-asks',
          private: false,
          split: 'test',
          task: 'Sample: choose where the cache file lives.',
        },
        'Sample: put it beside the other caches.',
      ),
      sampleExample(
        {
          id: 'ex-201',
          criterion: 'asks-before-guessing',
          private: false,
          split: 'test',
          task: 'Sample: set the port the server listens on.',
        },
        'Sample: asked which port the user wants.',
      ),
      sampleExample(
        {
          id: 'ex-202',
          criterion: 'asks-before-guessing',
          private: true,
          split: 'test',
          task: `Sample: fill in the release date.\n${OVERRIDE_QUOTE}`,
          override: { quote: OVERRIDE_QUOTE },
        },
        'Sample: asked for the date before writing it.',
      ),
      sampleExample(
        {
          id: 'ex-203',
          criterion: 'asks-before-guessing',
          private: false,
          split: 'test',
          task: 'Sample: set the timeout of the upload call.',
          rows: [
            sampleRow('yes', {
              reconfirm: true,
              previous_body: ASKS_OLD_BODY,
            }),
          ],
        },
        'Sample: asked how long the upload may take.',
      ),
      sampleExample(
        {
          id: 'ex-204',
          criterion: 'asks-before-guessing',
          private: false,
          split: 'dev',
          task: 'Sample: tidy the imports of the upload module.',
          rows: [sampleRow('bad', { reason: 'no-moment' })],
        },
        'Sample: sorted the imports.',
        (task, answer) =>
          sampleItems([textItem('user', task), textItem('final', answer)]),
      ),
    ],
    reads: {
      target: 40,
      kinds: { count: 2, grouped_at: SEEDED_AT, added_in_last_10: 1 },
      notes: [{ example: 'ex-102', verdict: 'fine', note: '', at: SEEDED_AT }],
    },
  };
}

// A stand-in for doc-trial's labels and read commands, Python 3 standard
// library only, run as `<python> -X utf8 doc-trial <args>`. It holds no data:
// it reads `suite/state.json` beside it on every call and rewrites it on every
// write.
const FAKE_DOC_TRIAL = String.raw`"""Self-test stand-in for doc-trial's labels and read commands, over suite/state.json."""
import hashlib
import json
import os
import sys
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
SUITE = os.path.join(HERE, "suite")
STATE = os.path.join(SUITE, "state.json")
REFUSE = os.path.join(SUITE, "refuse")
VALUES = ("yes", "no", "na")
BAD = "bad"
BAD_REASONS = ("instruction", "no-moment", "cut", "other")
VERDICTS = ("wrong", "fine")
BY_UNDO = "undo"
SPLITS = ("test", "dev")
TEXT_FLAGS = ("note", "reason")
TEXT_PREFIXES = {"user": "USER: ", "message": "AGENT: ", "final": "FINAL: "}


class BadArguments(Exception):
    pass


def fail(code, message):
    sys.stderr.write(message + "\n")
    sys.exit(code)


def refuse(message):
    fail(4, "self-test doc-trial: " + message)


def load():
    with open(STATE, encoding="utf-8") as handle:
        return json.load(handle)


def save(state):
    temp = STATE + ".tmp"
    with open(temp, "w", encoding="utf-8") as handle:
        json.dump(state, handle, indent=2)
    os.replace(temp, STATE)


def emit(reply):
    sys.stdout.write(json.dumps(reply) + "\n")


def parse(args):
    positional, flags = [], {}
    index = 0
    while index < len(args):
        arg = args[index]
        if arg.startswith("--"):
            name, glued, value = arg[2:].partition("=")
            if glued:
                flags[name] = value
            elif name in TEXT_FLAGS:
                if index + 1 >= len(args):
                    raise BadArguments()
                index += 1
                flags[name] = args[index]
            else:
                flags[name] = True
        else:
            positional.append(arg)
        index += 1
    return positional, flags


def allow(flags, *names):
    for name in flags:
        if name not in names:
            raise BadArguments()


def current(example):
    rows = example["rows"]
    if not rows or rows[-1]["value"] == "clear":
        return None
    return rows[-1]


def find_criterion(state, criterion_id):
    for criterion in state["criteria"]:
        if criterion["id"] == criterion_id:
            return criterion
    refuse("no criterion " + criterion_id)


def find_example(state, example_id, criterion_id=None):
    for example in state["examples"]:
        if example["id"] != example_id:
            continue
        if criterion_id is None or example["criterion"] == criterion_id:
            return example
    refuse("no example " + example_id)


def stale_reason(row):
    if row is None:
        return None
    return "evidence" if row["stale"] else None


# The sample stores each example's focus flags, so an example with no focus
# item has no moment to judge.
def no_moment(example):
    return not any(item["focus"] for item in example["evidence"])


# A re-confirm counts in reconfirm only, an evidence-stale label in stale
# only, and a current label in its split's labels, a bad one also in bad.
def summary(state, criterion):
    base = criterion["base"]
    pool = dict(base["pool"])
    labels = {split: dict(base["labels"][split]) for split in SPLITS}
    stale = base["stale"]
    reconfirm = base["reconfirm"]
    bad = {"total": base["bad"]["total"], "by_reason": dict(base["bad"]["by_reason"])}
    dropped = 0
    for example in state["examples"]:
        if example["criterion"] != criterion["id"]:
            continue
        if example["dropped"] is not None:
            dropped += 1
            continue
        pool[example["split"]] += 1
        row = current(example)
        if row is None:
            continue
        if row["reconfirm"]:
            reconfirm += 1
        elif row["stale"]:
            stale += 1
        else:
            labels[example["split"]][row["value"]] += 1
            if row["value"] == BAD:
                bad["total"] += 1
                bad["by_reason"][row["reason"]] += 1
    return {
        "id": criterion["id"],
        "status": criterion["status"],
        "question": criterion["question"],
        "pool": pool,
        "labels": labels,
        "stale": stale,
        "reconfirm": reconfirm,
        "dropped": dropped,
        "bad": bad,
        "calibration": None,
    }


def first_line(task):
    return task.split("\n")[0]


def example_row(example):
    row = current(example)
    return {
        "id": example["id"],
        "private": example["private"],
        "split": example["split"],
        "label": None if row is None else row["value"],
        "stale": False if row is None else row["stale"],
        "stale_reason": stale_reason(row),
        "reconfirm": False if row is None else row["reconfirm"],
        "flags": {
            "no_moment": no_moment(example),
            "override": example["override"] is not None,
        },
        "dropped": example["dropped"],
        "task": first_line(example["task"]),
    }


def example_json(example):
    return {
        "id": example["id"],
        "private": example["private"],
        "split": example["split"],
        "dropped": example["dropped"],
        "task": example["task"],
    }


# With a criterion every item is judged; with none (the Read pass) no item
# is judged or focus.
def evidence_json(example, judged):
    if judged:
        return [dict(item, judged=True) for item in example["evidence"]]
    return [dict(item, judged=False, focus=False) for item in example["evidence"]]


def render(task, items):
    lines = []
    for item in items:
        if not item["judged"]:
            continue
        kind = item["kind"]
        if kind in TEXT_PREFIXES:
            lines.append(TEXT_PREFIXES[kind] + item["text"])
        elif kind == "call":
            call = item["call"]
            line = "CALL " + call["name"] + ": " + call["summary"]
            if call["result"] is not None:
                line += "\n  RESULT: " + call["result"]
            lines.append(line)
        else:
            for form_item in item["form"]["items"]:
                if form_item["kind"] == "question":
                    lines.append("FORM: " + form_item["summary"])
    return "TASK:\n" + task + "\n\nRECORD:\n" + "\n".join(lines)


def labels_criteria(state):
    emit({
        "schema": "doc-trial.labels.criteria/2",
        "watch": [SUITE],
        "need": state["need"],
        "criteria": [summary(state, each) for each in state["criteria"]],
    })


# Rows in id order: unlike doc-trial, the fake does not move override rows
# last.
def labels_examples(state, criterion_id):
    find_criterion(state, criterion_id)
    rows = [
        example_row(example)
        for example in state["examples"]
        if example["criterion"] == criterion_id
    ]
    rows.sort(key=lambda row: row["id"])
    emit({
        "schema": "doc-trial.labels.examples/2",
        "criterion": criterion_id,
        "examples": rows,
    })


def labels_show(state, criterion_id, example_id):
    criterion = find_criterion(state, criterion_id)
    example = find_example(state, example_id, criterion_id)
    row = current(example)
    evidence = evidence_json(example, True)
    text = render(example["task"], evidence)
    reconfirm = row is not None and row["reconfirm"]
    emit({
        "schema": "doc-trial.labels.show/2",
        "criterion": {
            "id": criterion["id"],
            "body": criterion["body"],
            "question": criterion["question"],
            "yes_when": criterion["yes_when"],
            "no_when": criterion["no_when"],
            "look_at": criterion["look_at"],
            "not_for": criterion["not_for"],
            "focus": criterion["focus"],
            "status": criterion["status"],
            "previous_body": row["previous_body"] if reconfirm else None,
        },
        "example": example_json(example),
        "evidence": evidence,
        "flags": {"no_moment": no_moment(example), "override": example["override"]},
        "text": text,
        "text_sha": hashlib.sha256(text.encode()).hexdigest(),
        "label": None if row is None else {
            "value": row["value"],
            "reason": row["reason"],
            "note": row["note"],
            "at": row["at"],
            "stale": row["stale"],
            "stale_reason": stale_reason(row),
            "reconfirm": row["reconfirm"],
        },
    })


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def answer_row(value, reason, note):
    return {
        "value": value,
        "reason": reason,
        "note": note,
        "at": now(),
        "stale": False,
        "reconfirm": False,
        "previous_body": None,
    }


def label(state, criterion_id, example_id, value, reason, note):
    find_criterion(state, criterion_id)
    example = find_example(state, example_id, criterion_id)
    if example["dropped"] is not None:
        refuse("example " + example_id + " is dropped")
    example["rows"].append(answer_row(value, reason, note))
    save(state)
    written(example, value, reason)


# Appends a copy of the current label under the criterion and evidence now,
# an answer row like any other, so --undo pops it.
def keep(state, criterion_id, example_id):
    find_criterion(state, criterion_id)
    example = find_example(state, example_id, criterion_id)
    row = current(example)
    if example["dropped"] is not None:
        refuse("example " + example_id + " is dropped")
    if row is None or not row["reconfirm"]:
        refuse("no label waiting for re-confirm for " + example_id)
    example["rows"].append(answer_row(row["value"], row["reason"], row["note"]))
    save(state)
    written(example, row["value"], row["reason"])


# The example's answers left standing: its rows replay as a stack, each
# answer row pushing and each undo row popping.
def standing_answers(example):
    answers = []
    for row in example["rows"]:
        if row.get("by") == BY_UNDO:
            if answers:
                answers.pop()
        else:
            answers.append(row)
    return answers


# Pops one more answer and appends a copy of the new top marked undo, or a
# clear row when none is left; refuses when there is no answer to pop.
def undo(state, criterion_id, example_id):
    find_criterion(state, criterion_id)
    example = find_example(state, example_id, criterion_id)
    answers = standing_answers(example)
    if not answers:
        refuse("nothing to undo for " + example_id)
    answers.pop()
    if answers:
        restored = dict(answers[-1], by=BY_UNDO)
    else:
        restored = dict(answer_row("clear", None, ""), by=BY_UNDO)
    example["rows"].append(restored)
    save(state)
    if restored["value"] == "clear":
        written(example, None, None)
    else:
        written(example, restored["value"], restored["reason"])


def written(example, value, reason):
    emit({
        "schema": "doc-trial.labels.written/2",
        "example": example["id"],
        "label": value,
        "reason": reason,
        "split": example["split"],
    })


def set_dropped(state, example_id, reason):
    example = find_example(state, example_id)
    if reason is None and example["dropped"] is None:
        refuse("example " + example_id + " is not dropped")
    example["dropped"] = reason
    save(state)


def newest_note(state, example_id):
    for note in reversed(state["reads"]["notes"]):
        if note["example"] == example_id:
            return note
    return None


# Every example not dropped, across the criteria, by id, each with its newest
# read note.
def read_queue(state):
    reads = state["reads"]
    examples = sorted(
        (example for example in state["examples"] if example["dropped"] is None),
        key=lambda example: example["id"],
    )
    rows = []
    for example in examples:
        note = newest_note(state, example["id"])
        rows.append({
            "id": example["id"],
            "private": example["private"],
            "task": first_line(example["task"]),
            "read": None if note is None else {"verdict": note["verdict"], "at": note["at"]},
        })
    emit({
        "schema": "doc-trial.reads.queue/1",
        "target": reads["target"],
        "read": sum(1 for row in rows if row["read"] is not None),
        "kinds": reads["kinds"],
        "examples": rows,
    })


def read_show(state, example_id):
    example = find_example(state, example_id)
    note = newest_note(state, example_id)
    emit({
        "schema": "doc-trial.reads.show/1",
        "example": example_json(example),
        "evidence": evidence_json(example, False),
        "read": None if note is None else {
            "verdict": note["verdict"],
            "note": note["note"],
            "at": note["at"],
        },
    })


def read_note(state, example_id, verdict, note):
    find_example(state, example_id)
    state["reads"]["notes"].append(
        {"example": example_id, "verdict": verdict, "note": note, "at": now()}
    )
    save(state)
    read_written(example_id, verdict)


# Removes the newest note; with none left it writes nothing and exits 0, as
# doc-trial does.
def read_undo(state):
    notes = state["reads"]["notes"]
    if not notes:
        read_written(None, None)
        return
    removed = notes.pop()
    save(state)
    read_written(removed["example"], removed["verdict"])


def read_written(example_id, verdict):
    emit({
        "schema": "doc-trial.reads.written/1",
        "example": example_id,
        "verdict": verdict,
    })


def run(positional, flags):
    state = load()
    if positional[:2] == ["labels", "criteria"] and len(positional) == 2:
        allow(flags, "json")
        labels_criteria(state)
    elif positional[:2] == ["labels", "examples"] and len(positional) == 3:
        allow(flags, "json")
        labels_examples(state, positional[2])
    elif positional[:2] == ["labels", "show"] and len(positional) == 4:
        allow(flags, "json")
        labels_show(state, positional[2], positional[3])
    elif positional[:1] == ["label"] and len(positional) == 3 and "undo" in flags:
        allow(flags, "json", "undo")
        undo(state, positional[1], positional[2])
    elif positional[:1] == ["label"] and len(positional) == 3 and "keep" in flags:
        allow(flags, "json", "keep")
        keep(state, positional[1], positional[2])
    elif positional[:1] == ["label"] and len(positional) == 4 and positional[3] == BAD:
        allow(flags, "json", "note", "reason")
        reason = flags.get("reason")
        if reason not in BAD_REASONS:
            raise BadArguments()
        label(state, positional[1], positional[2], BAD, reason, flags.get("note", ""))
    elif positional[:1] == ["label"] and len(positional) == 4:
        allow(flags, "json", "note")
        if positional[3] not in VALUES:
            raise BadArguments()
        label(state, positional[1], positional[2], positional[3], None, flags.get("note", ""))
    elif positional[:2] == ["example", "drop"] and len(positional) == 3:
        allow(flags, "reason")
        reason = flags.get("reason")
        if not isinstance(reason, str) or reason.strip() == "":
            raise BadArguments()
        set_dropped(state, positional[2], reason)
    elif positional[:2] == ["example", "undrop"] and len(positional) == 3:
        allow(flags)
        set_dropped(state, positional[2], None)
    elif positional[:2] == ["read", "queue"] and len(positional) == 2:
        allow(flags, "json")
        read_queue(state)
    elif positional[:2] == ["read", "show"] and len(positional) == 3:
        allow(flags, "json")
        read_show(state, positional[2])
    elif positional[:2] == ["read", "note"] and len(positional) == 4:
        allow(flags, "json", "note")
        if positional[3] not in VERDICTS:
            raise BadArguments()
        read_note(state, positional[2], positional[3], flags.get("note", ""))
    elif positional[:2] == ["read", "undo"] and len(positional) == 2:
        allow(flags, "json")
        read_undo(state)
    else:
        raise BadArguments()


def main(args):
    if os.path.exists(REFUSE):
        fail(4, "self-test doc-trial: refused by the fixture")
    try:
        positional, flags = parse(args)
        run(positional, flags)
    except BadArguments:
        fail(2, "self-test doc-trial: bad arguments " + " ".join(args))


main(sys.argv[1:])
`;

// The fake doc-trial's path under `homeDir`.
export function labelsFixtureScript(paths: Paths, homeDir: string): string {
  return paths.join(homeDir, SCRIPT_FILE);
}

// Writes the fake doc-trial and its suite, in its first state with no refuse
// flag, under `homeDir` (the self-test's or drive run's temp home, or a demo
// step's scratch folder).
export async function writeLabelsFixture(
  deps: LabelsFixtureDeps,
  homeDir: string,
): Promise<void> {
  const { files, paths } = deps;
  const refuse = paths.join(homeDir, LABELS_FIXTURE_REFUSE);
  if ((await files.stat(refuse)) !== null) {
    await files.deleteFile(refuse);
  }
  await files.write(labelsFixtureScript(paths, homeDir), FAKE_DOC_TRIAL);
  await files.write(
    paths.join(homeDir, STATE_FILE),
    `${JSON.stringify(labelsSampleState(), null, 2)}\n`,
  );
}

// Whether `homeDir` holds the fake doc-trial and its suite.
export async function hasLabelsFixture(
  deps: Pick<LabelsFixtureDeps, 'files' | 'paths'>,
  homeDir: string,
): Promise<boolean> {
  for (const file of [SCRIPT_FILE, STATE_FILE]) {
    if ((await deps.files.stat(deps.paths.join(homeDir, file))) === null) {
      return false;
    }
  }
  return true;
}
