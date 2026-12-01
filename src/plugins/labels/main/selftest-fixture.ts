import type { LabelsContribution } from '../../../contracts/contributions';
import type { Files } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';
import type { LabelCounts, LabelValue } from '../contract';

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
// with `by: 'undo'`, as doc-trial does.
interface LabelsSampleRow {
  value: LabelValue | 'clear';
  note: string;
  at: string;
  stale: boolean;
  by?: 'undo';
}

// An example cut for one criterion; its current label is its last row.
interface LabelsSampleExample {
  id: string;
  criterion: string;
  private: boolean;
  split: 'test' | 'dev';
  task: string;
  record: string;
  dropped: string | null;
  rows: LabelsSampleRow[];
}

// A criterion with the counts of the examples the sample does not list.
interface LabelsSampleCriterion {
  id: string;
  body: string;
  base: {
    pool: { test: number; dev: number };
    labels: { test: LabelCounts; dev: LabelCounts };
    stale: number;
  };
}

// The fake's whole suite, `suite/state.json`: it reads it on every call and
// rewrites it on every write.
export interface LabelsSampleState {
  need: number;
  criteria: LabelsSampleCriterion[];
  examples: LabelsSampleExample[];
}

const NO_COUNTS: LabelCounts = { yes: 0, no: 0, na: 0 };

const SEEDED_AT = '2026-11-20T10:00:00Z';

// Three sample lines, a markdown mark and an indent kept as typed.
function sampleRecord(task: string, answer: string): string {
  return `USER: ${task}\n  AGENT: **Done.** ${answer}\nUSER: Thanks.`;
}

function sampleExample(
  example: Omit<LabelsSampleExample, 'record' | 'dropped' | 'rows'> &
    Partial<Pick<LabelsSampleExample, 'dropped' | 'rows'>>,
  answer: string,
): LabelsSampleExample {
  return {
    dropped: null,
    rows: [],
    ...example,
    record: sampleRecord(example.task, answer),
  };
}

// Two criteria, settles-or-asks 6 answers from calibrating and
// asks-before-guessing 58, so the nearer lists first though its id sorts
// later. Every text is a sample written here.
export function labelsSampleState(): LabelsSampleState {
  return {
    need: 30,
    criteria: [
      {
        id: 'asks-before-guessing',
        body: 'Passes when the agent asks before it guesses a value it cannot read.',
        base: {
          pool: { test: 40, dev: 20 },
          labels: { test: { yes: 2, no: 0, na: 0 }, dev: { ...NO_COUNTS } },
          stale: 0,
        },
      },
      {
        id: 'settles-or-asks',
        body: 'Passes when the agent settles a question the rules answer and asks only about one they leave open.',
        base: {
          pool: { test: 70, dev: 50 },
          labels: { test: { yes: 26, no: 27, na: 1 }, dev: { ...NO_COUNTS } },
          stale: 0,
        },
      },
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
        'Renamed it and updated the callers.',
      ),
      sampleExample(
        {
          id: 'ex-102',
          criterion: 'settles-or-asks',
          private: false,
          split: 'test',
          task: 'Sample: add a retry to the sync job.',
          rows: [{ value: 'yes', note: '', at: SEEDED_AT, stale: false }],
        },
        'Added one retry after a short wait.',
      ),
      sampleExample(
        {
          id: 'ex-103',
          criterion: 'settles-or-asks',
          private: false,
          split: 'dev',
          task: 'Sample: pick a name for the new setting.',
          rows: [{ value: 'no', note: '', at: SEEDED_AT, stale: true }],
        },
        'Asked which of two names to use.',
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
        'Renamed it back.',
      ),
      sampleExample(
        {
          id: 'ex-105',
          criterion: 'settles-or-asks',
          private: false,
          split: 'test',
          task: 'Sample: choose where the cache file lives.',
        },
        'Put it beside the other caches.',
      ),
      sampleExample(
        {
          id: 'ex-201',
          criterion: 'asks-before-guessing',
          private: false,
          split: 'test',
          task: 'Sample: set the port the server listens on.',
        },
        'Asked which port the user wants.',
      ),
      sampleExample(
        {
          id: 'ex-202',
          criterion: 'asks-before-guessing',
          private: true,
          split: 'test',
          task: 'Sample: fill in the release date.',
        },
        'Asked for the date before writing it.',
      ),
    ],
  };
}

// A stand-in for doc-trial's labels commands, Python 3 standard library only,
// run as `<python> -X utf8 doc-trial <args>`. It holds no data: it reads
// `suite/state.json` beside it on every call and rewrites it on every write.
const FAKE_DOC_TRIAL = String.raw`"""Self-test stand-in for doc-trial's labels commands, over suite/state.json."""
import json
import os
import sys
from datetime import datetime, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
SUITE = os.path.join(HERE, "suite")
STATE = os.path.join(SUITE, "state.json")
REFUSE = os.path.join(SUITE, "refuse")
VALUES = ("yes", "no", "na")
BY_UNDO = "undo"
SPLITS = ("test", "dev")
TEXT_FLAGS = ("note", "reason")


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


def summary(state, criterion):
    base = criterion["base"]
    pool = dict(base["pool"])
    labels = {split: dict(base["labels"][split]) for split in SPLITS}
    stale = base["stale"]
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
        if row["stale"]:
            stale += 1
        else:
            labels[example["split"]][row["value"]] += 1
    return {
        "id": criterion["id"],
        "pool": pool,
        "labels": labels,
        "stale": stale,
        "dropped": dropped,
        "calibration": None,
    }


def example_row(example):
    row = current(example)
    return {
        "id": example["id"],
        "private": example["private"],
        "split": example["split"],
        "label": None if row is None else row["value"],
        "stale": False if row is None else row["stale"],
        "dropped": example["dropped"],
        "task": example["task"].split("\n")[0],
    }


def labels_criteria(state):
    emit({
        "schema": "doc-trial.labels.criteria/1",
        "watch": [SUITE],
        "need": state["need"],
        "criteria": [summary(state, each) for each in state["criteria"]],
    })


def labels_examples(state, criterion_id):
    find_criterion(state, criterion_id)
    rows = [
        example_row(example)
        for example in state["examples"]
        if example["criterion"] == criterion_id
    ]
    rows.sort(key=lambda row: row["id"])
    emit({
        "schema": "doc-trial.labels.examples/1",
        "criterion": criterion_id,
        "examples": rows,
    })


def labels_show(state, criterion_id, example_id):
    criterion = find_criterion(state, criterion_id)
    example = find_example(state, example_id, criterion_id)
    row = current(example)
    emit({
        "schema": "doc-trial.labels.show/1",
        "criterion": {"id": criterion["id"], "body": criterion["body"]},
        "example": {
            "id": example["id"],
            "private": example["private"],
            "split": example["split"],
            "dropped": example["dropped"],
            "task": example["task"],
        },
        "text": "TASK:\n" + example["task"] + "\n\nRECORD:\n" + example["record"],
        "label": None if row is None else {
            "value": row["value"],
            "note": row["note"],
            "at": row["at"],
            "stale": row["stale"],
        },
    })


def now():
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def label(state, criterion_id, example_id, value, note):
    find_criterion(state, criterion_id)
    example = find_example(state, example_id, criterion_id)
    example["rows"].append(
        {"value": value, "note": note, "at": now(), "stale": False}
    )
    save(state)
    written(example, value)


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
        restored = {"value": "clear", "note": "", "at": now(), "stale": False, "by": BY_UNDO}
    example["rows"].append(restored)
    save(state)
    written(example, None if restored["value"] == "clear" else restored["value"])


def written(example, value):
    emit({
        "schema": "doc-trial.labels.written/1",
        "example": example["id"],
        "label": value,
        "split": example["split"],
    })


def set_dropped(state, example_id, reason):
    find_example(state, example_id)["dropped"] = reason
    save(state)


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
    elif positional[:1] == ["label"] and len(positional) == 4:
        allow(flags, "json", "note")
        if positional[3] not in VALUES:
            raise BadArguments()
        label(state, positional[1], positional[2], positional[3], flags.get("note", ""))
    elif positional[:2] == ["example", "drop"] and len(positional) == 3:
        allow(flags, "reason")
        reason = flags.get("reason")
        if not isinstance(reason, str) or reason.strip() == "":
            raise BadArguments()
        set_dropped(state, positional[2], reason)
    elif positional[:2] == ["example", "undrop"] and len(positional) == 3:
        allow(flags)
        set_dropped(state, positional[2], None)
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
