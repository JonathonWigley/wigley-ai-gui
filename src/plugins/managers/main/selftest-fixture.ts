import type { Files } from '../../../contracts/files';
import type { Paths } from '../../../contracts/paths';
import type { ProgramCandidate } from '../../../contracts/platform';
import type { ProcessRunner } from '../../../contracts/processes';

// The fixture's folder under the run's temp home.
const FIXTURE_DIR = 'dev/managers-fixture';
const SCRIPT_FILE = `${FIXTURE_DIR}/intake`;
// The folder holding the fixture's one domain folder, which the initiatives watch watches.
const DOMAINS_DIR = `${FIXTURE_DIR}/domains`;
// The stand-in's write log, outside the watched domains folder so a write does not wake the initiatives watch.
const WRITES_FILE = `${FIXTURE_DIR}/writes.jsonl`;

// The one domain the stand-in `intake` lists.
export const MANAGERS_FIXTURE_DOMAIN = 'managers-selftest';

export interface ManagersFixtureDeps {
  files: Pick<Files, 'write' | 'makeFolder'>;
  paths: Pick<Paths, 'join'>;
}

// Writes the stand-in `intake` under `homeDir`, the temp home of a self-test or drive run: one domain ledger,
// `MANAGERS_FIXTURE_DOMAIN`, whose charter names `managerTitle` and which holds no items, so the run's manager has a
// domain and takes workers, while the domain-pending gate stays as it is. Returns the script's path.
export async function writeManagersFixture(
  deps: ManagersFixtureDeps,
  homeDir: string,
  managerTitle: string,
): Promise<string> {
  const { files, paths } = deps;
  const domainDir = paths.join(homeDir, DOMAINS_DIR, MANAGERS_FIXTURE_DOMAIN);
  await files.makeFolder(domainDir);
  const ledgerPath = paths.join(domainDir, 'intake.jsonl');
  await files.write(ledgerPath, '');
  await files.write(
    paths.join(domainDir, 'domain.json'),
    `${JSON.stringify({ manager_session: managerTitle, parent: null }, null, 2)}\n`,
  );
  const script = paths.join(homeDir, SCRIPT_FILE);
  await files.write(
    script,
    standInIntake(ledgerPath, paths.join(homeDir, WRITES_FILE), managerTitle),
  );
  return script;
}

// `processes` with `intake` resolved to the stand-in at `script`, run by the platform's Python, once `script` is
// written; every other program resolves as `processes` resolves it.
export function withStandInIntake<
  P extends Pick<ProcessRunner, 'resolveProgram'>,
>(processes: P, script: Promise<string>): P {
  return {
    ...processes,
    async resolveProgram(name): Promise<ProgramCandidate | null> {
      if (name !== 'intake') {
        return processes.resolveProgram(name);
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

// Answers `ledgers --json` (version 1) and `show <ledger> --json` (version 3) as `intake` does, for the one fixture
// domain; `show` of any other ledger exits 2, as `intake` does for a ledger it does not know. Every write command exits
// 0 and appends its argument list as one JSON line to `writes.jsonl` beside the domains folder, changing nothing
// `show` prints; `capture`, `add`, `update`, `close`, `link` and `unlink` print intake's version 1 `written` outcome
// line, on the id they name, or for `capture` and `add` on `I<n>`, n one more than the captures and adds already
// written. A `batch` appends its ops after its arguments and prints one such outcome per op.
function standInIntake(
  ledgerPath: string,
  writesPath: string,
  managerTitle: string,
): string {
  return `import json
import os
import sys

LEDGER = ${JSON.stringify(MANAGERS_FIXTURE_DOMAIN)}
PATH = ${JSON.stringify(ledgerPath)}
WRITES = ${JSON.stringify(writesPath)}
MANAGER = ${JSON.stringify(managerTitle)}
WRITE_COMMANDS = {"capture", "link", "unlink", "update", "close", "add", "relay", "pick", "park"}
OUTCOME_COMMANDS = {"capture", "add", "update", "close", "link", "unlink"}
NEW_ID_COMMANDS = {"capture", "add"}


def ops_of(line):
    if line[:1] == ["batch"]:
        return [op["op"] for op in line[-1]]
    return line[:1]


def outcome(ledger, command, item):
    event = "add" if command in NEW_ID_COMMANDS else command
    return {"version": 1, "outcome": "written", "ledger": ledger, "id": item, "events": [event], "reasons": []}


def written():
    if not os.path.exists(WRITES):
        return []
    with open(WRITES, encoding="utf-8") as lines:
        return [json.loads(line) for line in lines if line.strip()]


def main(args):
    if args == ["ledgers", "--json"]:
        print(json.dumps({"version": 1, "ledgers": [
            {"ledger": LEDGER, "kind": "domain", "manager_session": MANAGER,
             "parent": None, "aliases": [], "path": PATH}]}))
        return 0
    if len(args) == 3 and args[0] == "show" and args[2] == "--json":
        if args[1] != LEDGER:
            print("self-test intake: unknown ledger " + args[1], file=sys.stderr)
            return 2
        print(json.dumps({"version": 3, "ledger": LEDGER,
                          "manager_session": MANAGER, "items": [],
                          "renamed": []}))
        return 0
    made = sum(1 for line in written() for op in ops_of(line) if op in NEW_ID_COMMANDS)
    if args and args[0] == "batch":
        ops = json.load(sys.stdin)
        with open(WRITES, "a", encoding="utf-8") as lines:
            lines.write(json.dumps([*args, ops]) + "\\n")
        outcomes = []
        for op in ops:
            made += op["op"] in NEW_ID_COMMANDS
            outcomes.append(outcome(args[1], op["op"], op.get("id", "I" + str(made))))
        print(json.dumps({"version": 1, "outcomes": outcomes}))
        return 0
    if args and args[0] in WRITE_COMMANDS:
        with open(WRITES, "a", encoding="utf-8") as lines:
            lines.write(json.dumps(args) + "\\n")
        if args[0] in OUTCOME_COMMANDS:
            item = "I" + str(made + 1) if args[0] in NEW_ID_COMMANDS else args[2]
            print(json.dumps(outcome(args[1], args[0], item)))
        return 0
    print("self-test intake: unknown command " + " ".join(args), file=sys.stderr)
    return 1


sys.exit(main(sys.argv[1:]))
`;
}
