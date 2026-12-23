import type { RestartPlan } from '../../../contracts/agent';
import type { Files } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';
import type { ProgramCandidate } from '../../../contracts/platform';
import type { ProcessRunner } from '../../../contracts/processes';
import { CARRIED_TEXT_MARKER_START } from '../../../shared/carried-text';

const FIXTURE_DIR = 'dev/own-restart-fixture';
const CARRIED_TEXT_END_LINE = '[end of the carried text]';

export const STAND_IN_PLAN: RestartPlan = {
  tier: 'strong',
  sizes: {
    weakest: 100_000,
    weak: 150_000,
    strong: 200_000,
    strongest: 200_000,
    unplaced: 150_000,
  },
};

export const STAND_IN_NOTE =
  'The plan is half done. Go on with its next step, and ask nothing again.';

export const STAND_IN_NOTE_PROMPT =
  'Write one short note on where the work stands, for the conversation that takes over.';

export async function writeStandIn(
  deps: {
    files: Pick<Files, 'write' | 'makeFolder'>;
    paths: Pick<Paths, 'join'>;
  },
  homeDir: string,
): Promise<string> {
  const { files, paths } = deps;
  const folder = paths.join(homeDir, FIXTURE_DIR);
  await files.makeFolder(folder);
  const script = paths.join(folder, 'carry-over');
  await files.write(script, standInScript());
  return script;
}

export function withStandInCarryOver<
  P extends Pick<ProcessRunner, 'resolveProgram'>,
>(processes: P, script: Promise<string>, prefersReal: () => boolean): P {
  return {
    ...processes,
    async resolveProgram(name): Promise<ProgramCandidate | null> {
      if (name !== 'carry-over') {
        return processes.resolveProgram(name);
      }
      if (prefersReal()) {
        const real = await processes.resolveProgram(name);
        if (real !== null) {
          return real;
        }
      }
      const [path, python] = await Promise.all([
        script,
        processes.resolveProgram('python'),
      ]);
      return python === null
        ? null
        : { command: python.command, args: [...python.args, path] };
    },
  };
}

function standInScript(): string {
  return `import json
import os
import re
import sys

MARKER_START = ${JSON.stringify(CARRIED_TEXT_MARKER_START)}
END_LINE = ${JSON.stringify(CARRIED_TEXT_END_LINE)}
NOTE_PROMPT = ${JSON.stringify(STAND_IN_NOTE_PROMPT)}


def read_input():
    return sys.stdin.buffer.read().decode("utf-8")


def write_line(text):
    sys.stdout.buffer.write((text + "\\n").encode("utf-8"))


def fail(code, message):
    sys.stderr.buffer.write(("self-test carry-over: " + message + "\\n").encode("utf-8"))
    sys.exit(code)


def checked(data, code):
    if not isinstance(data, dict):
        fail(code, "not a JSON object")
    if data.get("version") != 1:
        fail(2, "unknown version")
    return data


def read_live(path, code):
    try:
        with open(path, encoding="utf-8") as file:
            data = json.load(file)
    except (OSError, ValueError):
        fail(code, "bad live JSON")
    return checked(data, code)


def decide():
    try:
        facts = json.loads(read_input())
    except ValueError:
        fail(2, "bad facts")
    checked(facts, 2)
    try:
        tokens = facts["contextTokens"]
        is_due = (
            tokens is not None
            and tokens >= facts["sizes"][facts["tier"]]
            and not facts["noteReady"]
            and not any(facts["busy"].values())
        )
    except (AttributeError, KeyError, TypeError):
        fail(2, "bad facts")
    write_line(json.dumps({
        "version": 1,
        "action": "note" if is_due else "none",
        "reason": "auto" if is_due else "",
        "checkAt": None,
    }))


def note(path):
    read_live(path, 2)
    if not read_input().strip():
        fail(1, "the note is empty")


def build(path):
    live = read_live(path, 1)
    try:
        row = live["row"]
        headings = [form["heading"] for form in live["forms"] if form["state"] == "open"]
    except (KeyError, TypeError):
        fail(1, "bad live JSON")
    folder = os.path.dirname(os.path.abspath(__file__))
    saved = re.compile(re.escape(row) + r"-(\\d+)\\.md")
    numbers = [int(match.group(1)) for match in map(saved.fullmatch, os.listdir(folder)) if match]
    number = max(numbers, default=0) + 1
    lines = [MARKER_START + row + " number " + str(number) + "]", "# Carried over"]
    lines += ["- " + heading for heading in headings]
    lines.append(END_LINE)
    text = "\\n".join(lines)
    target = os.path.join(folder, row + "-" + str(number) + ".md")
    with open(target, "w", encoding="utf-8", newline="\\n") as file:
        file.write(text)
    write_line(json.dumps({
        "version": 1,
        "text": text,
        "path": target,
        "number": number,
        "tokens": len(text) // 4,
        "unread": [],
        "approvals": [],
    }))


def main(args):
    if args == ["decide"]:
        decide()
    elif len(args) == 3 and args[:2] == ["note-prompt", "--role"]:
        write_line(NOTE_PROMPT)
    elif len(args) == 3 and args[:2] == ["note", "--live"]:
        note(args[2])
    elif len(args) == 3 and args[:2] == ["build", "--live"]:
        build(args[2])
    else:
        fail(2, "unknown command " + " ".join(args))


main(sys.argv[1:])
`;
}
