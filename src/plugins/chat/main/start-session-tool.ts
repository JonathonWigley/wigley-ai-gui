import { CONTROL_ROLES, type SessionControl } from '../../../contracts/agent';
import type { Disposable } from '../../../contracts/disposable';
import type { FileStat } from '../../../contracts/files';
import { errorText } from '../../../shared/error-text';
import { writtenBy } from '../../../shared/written-by';
import {
  type AgentSession,
  errorResult,
  textResult,
  type ToolDefinition,
  type ToolResult,
  type ToolSession,
} from '../../sessions/contract';
import type {
  ChatProject,
  LaunchCheck,
  LaunchCheckInput,
  LaunchRequest,
  RoleEntry,
} from '../contract';

export const START_SESSION_TOOL: ToolDefinition = {
  name: 'start_session',
  description:
    "Start a new, independent chat session in the Auri app with `prompt` as its first message. It opens in the background as a new row in the side bar, without taking focus. It is a full agent session running the user's whole agent setup, not a lightweight subagent: even a one-word prompt spends tens of thousands of tokens of the user's plan, so start one only when the work needs its own session. It runs on the agent harness of the profile it starts under: this session's harness when the app started this session, else the app's default harness. It runs on its own: its output does not come back here, and this tool cannot message or end it. Name where it starts with `folder` or `project`, not both; with neither it starts in this session's folder when there is one. `folder` must be an absolute path to a folder that exists. The folder it starts in, named or this session's, must not be one of a project's extra working folders (a folder a project's own agent settings add to its sessions, such as an app clone a repo works beside) unless it also lies inside a project of its own: such a folder is refused, naming the project to start in. `project` names one of the app's projects: a folder project starts in its folder, and a Unity pool project starts in the pool's lowest-numbered clone and claims no clone, so name the branch in `prompt` when the work needs one. `profile` defaults to the project's own profile when it has one, else to this session's when the app started this session, else to the first profile of the app's default harness; a named profile wins over a project's own. `model` and `effort` set the model and effort the session starts on, from its profile's choices; left out, the profile's defaults. Name them on the call whenever the work should run on a particular model: a model asked for in the prompt does nothing. `role` picks the role the new session starts as; left out, it takes the default role. `cards` names the cards the session works on; the app links the session to them. `title` names the session's row; given, the session starts with it, keeps it, and is not told to name itself. Returns the new session's id, with the profile it starts under and the model and effort the call named.",
  inputSchema: {
    type: 'object',
    properties: {
      prompt: {
        type: 'string',
        description: "The new session's first message.",
      },
      folder: {
        type: 'string',
        description:
          "The absolute path of an existing folder to start in, in place of project. Defaults to this session's folder, when it has one.",
      },
      project: {
        type: 'string',
        description:
          "The name of one of the app's projects to start in, in place of folder.",
      },
      profile: {
        type: 'string',
        description:
          "The name of the chat profile to start under, over a project's own. Defaults to the project's own profile, else this session's when the app started this session, else the first profile of the app's default harness.",
      },
      model: {
        type: 'string',
        description:
          "The model the session starts on: a choice of its profile's model setting; an unknown value fails the call with the choices. Left out, the profile's default.",
      },
      effort: {
        type: 'string',
        description:
          "The effort the session starts at: a choice of its profile's effort setting; an unknown value fails the call with the choices. Left out, the profile's default.",
      },
      role: {
        type: 'string',
        description:
          "The role the new session starts as: a role folder name in the app's roles folder, such as worker or manager. Left out, the default role.",
      },
      cards: {
        type: 'array',
        items: { type: 'string' },
        description:
          "Ids of the Initiatives cards the new session works on, each `<ledger>/I<n>` (managers/I29), `<ledger>` being the ledger name `intake ledgers` lists, not an alias; a manager's worker is linked to them, and a manager must name at least one, unless it starts a manager or a role in the managers setting `cardFreeRoles`.",
      },
      title: {
        type: 'string',
        description:
          "A 2 to 4 word heading for the new session's row, under the session-title length setting. Given, the session starts with that title, keeps it, and is not told to name itself.",
      },
    },
    required: ['prompt'],
    additionalProperties: false,
  },
};

export interface StartSessionToolDeps {
  // Resolves once the roles catalog is refreshed and the session launched.
  launch(request: LaunchRequest): Promise<string>;
  // Whether the calling session is headless; its launch copies the flag.
  isHeadless(sessionId: string): boolean;
  // The calling session's name, as the written-by mark of its prompt takes it.
  callerTitle(sessionId: string): string;
  // The start controls of the profile's harness, [] for a profile no
  // registered harness holds.
  startControls(profile: string): SessionControl[];
  // The profile of the calling session when chat owns it, else the first
  // profile of chat's default harness.
  defaultProfile(sessionId: string | null): string | null;
  // Every registered harness's profile names, in registration order.
  profileNames(): string[];
  // Chat's checked projects, read at each call for a project's own profile.
  projects(): readonly ChatProject[];
  // The roles folder's roles, read afresh, by name.
  roles(): Promise<RoleEntry[]>;
  // The session-title rule's problem with `title` at the current setting; null when it fits.
  titleProblem(title: string): string | null;
  isAbsolute(path: string): boolean;
  stat(path: string): Promise<FileStat | null>;
  // The project whose extra working folders hold `folder` while no project
  // covers `folder` itself, else null (`extraFolderOwner`).
  extraFolderOwner(folder: string): Promise<ChatProject | null>;
  // The text that refuses a launch with valid arguments, null to let it go on.
  launchRefusal(input: LaunchCheckInput): string | null;
  log(line: string): void;
}

// The launch checks `start_session` asks (`ChatMainExports.addLaunchCheck`):
// `refusal` asks them in registration order and returns the first text, asking
// no later check; a check that throws is logged and counts as null.
export function createLaunchChecks(log: (line: string) => void): {
  add(check: LaunchCheck): Disposable;
  refusal(input: LaunchCheckInput): string | null;
} {
  // One object per `add` call, in registration order.
  const registrations = new Set<{ check: LaunchCheck }>();
  return {
    add(check) {
      const registration = { check };
      registrations.add(registration);
      return {
        dispose() {
          registrations.delete(registration);
        },
      };
    },
    refusal(input) {
      for (const { check } of registrations) {
        try {
          const text = check(input);
          if (text !== null) {
            return text;
          }
        } catch (error) {
          log(`launch check threw: ${errorText(error)}`);
        }
      }
      return null;
    },
  };
}

interface StartSessionArgs {
  prompt?: unknown;
  folder?: unknown;
  profile?: unknown;
  project?: unknown;
  role?: unknown;
  model?: unknown;
  effort?: unknown;
  cards?: unknown;
  title?: unknown;
}

// The arguments that name a start control, each with the control role it names.
const CONTROL_ARGS = [
  { arg: 'model', role: CONTROL_ROLES.model },
  { arg: 'effort', role: CONTROL_ROLES.effort },
] as const;

// The project the args name, null when absent.
type ProjectChoice = { project: string | null } | { problem: string };

// A value an argument settled on, or the problem that stops the call.
type Choice = { value: string } | { problem: string };

function isNonBlankString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isAbsent(value: unknown): value is undefined | null {
  return value === undefined || value === null;
}

function isCardList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isNonBlankString);
}

// The named profile, which wins over the project's own; else the project's,
// else the caller's default.
function chooseProfile(
  deps: StartSessionToolDeps,
  sessionId: string,
  named: unknown,
  project: string | null,
): Choice {
  if (isAbsent(named)) {
    const own = deps.projects().find((each) => each.name === project)?.profile;
    const profile = own ?? deps.defaultProfile(sessionId);
    return profile === null
      ? { problem: 'Chat has no profiles.' }
      : { value: profile };
  }
  if (!isNonBlankString(named)) {
    return { problem: 'profile must be a non-empty string.' };
  }
  const names = deps.profileNames();
  if (!names.includes(named)) {
    const known = names.length === 0 ? 'none' : names.join(', ');
    return { problem: `Unknown profile "${named}". Profiles: ${known}.` };
  }
  return { value: named };
}

// The first process's controls the call's `model` and `effort` name, keyed by
// the id of the profile harness's control of that role; empty when neither is
// named. A value its control offers no choice of, or an argument whose control
// the harness lacks, is the problem.
function chooseControls(
  deps: StartSessionToolDeps,
  named: StartSessionArgs,
  profile: string,
): { controls: Record<string, string> } | { problem: string } {
  const controls: Record<string, string> = {};
  for (const { arg, role } of CONTROL_ARGS) {
    const value = named[arg];
    if (isAbsent(value)) {
      continue;
    }
    if (!isNonBlankString(value)) {
      return { problem: `${arg} must be a non-empty string.` };
    }
    const control = deps
      .startControls(profile)
      .find((candidate) => candidate.role === role);
    if (control === undefined) {
      return { problem: `Profile ${profile} has no ${arg} setting.` };
    }
    const choices = control.choices.map((choice) => choice.value);
    if (!choices.includes(value)) {
      return {
        problem: `Unknown ${arg} "${value}" for profile ${profile}. Choices: ${choices.join(', ')}.`,
      };
    }
    controls[control.id] = value;
  }
  return { controls };
}

// The launch reply's words for the named model and effort, '' when neither is
// named.
function controlsText(named: StartSessionArgs): string {
  return CONTROL_ARGS.filter(({ arg }) => isNonBlankString(named[arg]))
    .map(({ arg }) => `, ${arg} ${named[arg] as string}`)
    .join('');
}

// The named role, or null when left out so the launch's default role applies.
async function chooseRole(
  deps: StartSessionToolDeps,
  named: unknown,
): Promise<{ role: string | null } | { problem: string }> {
  if (isAbsent(named)) {
    return { role: null };
  }
  if (!isNonBlankString(named)) {
    return { problem: 'role must be a non-empty string.' };
  }
  let entries: RoleEntry[];
  try {
    entries = await deps.roles();
  } catch (error) {
    deps.log(`roles not read: ${errorText(error)}`);
    return { problem: `Roles not read: ${errorText(error)}` };
  }
  const names = entries.map((entry) => entry.name);
  if (!names.includes(named)) {
    const known =
      names.length === 0
        ? 'No roles are set up.'
        : `Roles: ${names.join(', ')}.`;
    return { problem: `Unknown role "${named}". ${known}` };
  }
  return { role: named };
}

// The card ids the call names, [] when absent. Only the shape is checked: what
// a card id is belongs to managers.
function chooseCards(
  named: unknown,
): { cards: readonly string[] } | { problem: string } {
  if (isAbsent(named)) {
    return { cards: [] };
  }
  if (!isCardList(named)) {
    return {
      problem: 'cards must be a list of card ids, such as managers/I29.',
    };
  }
  return { cards: named };
}

// The launch title the call names, null when absent; a title the title rule
// refuses is the problem, in that rule's text.
function chooseTitle(
  deps: StartSessionToolDeps,
  named: unknown,
): { title: string | null } | { problem: string } {
  if (isAbsent(named)) {
    return { title: null };
  }
  if (typeof named !== 'string') {
    return { problem: 'title must be a string.' };
  }
  const problem = deps.titleProblem(named);
  return problem === null ? { title: named } : { problem };
}

function chooseProject(named: StartSessionArgs): ProjectChoice {
  const isFolderNamed = !isAbsent(named.folder);
  const isProjectNamed = !isAbsent(named.project);
  if (isFolderNamed && isProjectNamed) {
    return { problem: 'Name folder or project, not both.' };
  }
  if (isProjectNamed && !isNonBlankString(named.project)) {
    return { problem: 'project must be a non-empty string.' };
  }
  return { project: isProjectNamed ? (named.project as string) : null };
}

async function chooseFolder(
  deps: StartSessionToolDeps,
  session: AgentSession,
  named: unknown,
): Promise<Choice> {
  const isNamed = named !== undefined && named !== null;
  if (isNamed && !isNonBlankString(named)) {
    return { problem: 'folder must be a non-empty string.' };
  }
  const folder = isNamed ? (named as string) : session.info.projectDir;
  if (folder === null) {
    return { problem: 'This session has no folder; name one with `folder`.' };
  }
  if (!deps.isAbsolute(folder)) {
    return { problem: `folder must be an absolute path: ${folder}` };
  }
  let found: FileStat | null;
  try {
    found = await deps.stat(folder);
  } catch (error) {
    deps.log(`folder ${folder} not read: ${errorText(error)}`);
    return { problem: `Could not read ${folder}: ${errorText(error)}` };
  }
  if (found === null || !found.isFolder) {
    return { problem: `No folder at ${folder}.` };
  }
  let owner: ChatProject | null;
  try {
    owner = await deps.extraFolderOwner(folder);
  } catch (error) {
    deps.log(`extra folders of ${folder} not read: ${errorText(error)}`);
    owner = null;
  }
  if (owner !== null) {
    return {
      problem: `${folder} is an extra working folder of project ${owner.name}, not a project of its own: start the session in that project with \`project: "${owner.name}"\`.`,
    };
  }
  return { value: folder };
}

// Starts a session from valid args that no launch check refuses; a bad
// argument, a check's refusal or a failed launch is an error result, and a bad
// argument or a refusal starts nothing; a folder that is another project's
// extra working folder is a bad argument. A failed launch, a rejected stat or
// a rejected extra-folder read also writes a log line, and the read's failure
// lets the start go on. A call naming a project checks no folder. The
// request names the caller's row as its `startedBy`, and the call's cards
// and title when it names them; a title the title rule refuses is a bad
// argument.
async function startSession(
  deps: StartSessionToolDeps,
  session: AgentSession,
  args: unknown,
): Promise<ToolResult> {
  const named = (args ?? {}) as StartSessionArgs;
  if (!isNonBlankString(named.prompt)) {
    return errorResult('prompt must be a non-empty string.');
  }
  const target = chooseProject(named);
  if ('problem' in target) {
    return errorResult(target.problem);
  }
  const { project } = target;
  const profile = chooseProfile(deps, session.id, named.profile, project);
  if ('problem' in profile) {
    return errorResult(profile.problem);
  }
  const controls = chooseControls(deps, named, profile.value);
  if ('problem' in controls) {
    return errorResult(controls.problem);
  }
  const cards = chooseCards(named.cards);
  if ('problem' in cards) {
    return errorResult(cards.problem);
  }
  const title = chooseTitle(deps, named.title);
  if ('problem' in title) {
    return errorResult(title.problem);
  }
  const role = await chooseRole(deps, named.role);
  if ('problem' in role) {
    return errorResult(role.problem);
  }
  const isControlled = Object.keys(controls.controls).length > 0;
  const fields = {
    profile: profile.value,
    ...(role.role === null ? {} : { role: role.role }),
    ...(isControlled ? { controls: controls.controls } : {}),
    message: {
      text: writtenBy({ session: deps.callerTitle(session.id) }, named.prompt),
      images: [],
    },
    headless: deps.isHeadless(session.id),
    startedBy: session.id,
    ...(cards.cards.length === 0 ? {} : { cards: cards.cards }),
    ...(title.title === null ? {} : { title: title.title }),
  };
  const startsOn = controlsText(named);
  let request: LaunchRequest;
  let launchedText: (id: string) => string;
  if (project !== null) {
    request = { project, ...fields };
    launchedText = (id) =>
      `Launched session ${id} in project ${project} under profile ${profile.value}${startsOn}. A failure to start shows on its row.`;
  } else {
    const folder = await chooseFolder(deps, session, named.folder);
    if ('problem' in folder) {
      return errorResult(folder.problem);
    }
    request = { projectDir: folder.value, ...fields };
    launchedText = (id) =>
      `Launched session ${id} in ${folder.value} under profile ${profile.value}${startsOn}. A failure to start shows on its row.`;
  }
  const refusal = deps.launchRefusal({
    callerRowId: session.id,
    role: role.role,
    cards: cards.cards,
  });
  if (refusal !== null) {
    return errorResult(refusal);
  }
  let id: string;
  try {
    id = await deps.launch(request);
  } catch (error) {
    deps.log(`session not started: ${errorText(error)}`);
    return errorResult(`Session not started: ${errorText(error)}`);
  }
  return textResult(launchedText(id));
}

// The `start` chat hands sessions' `contributeTools` with START_SESSION_TOOL:
// each session's calls default to that session's folder, and to its profile
// when the app started it. A call naming a project starts there, under the
// project's profile when it has one.
export function startSessionToolSession(
  deps: StartSessionToolDeps,
): (session: AgentSession) => ToolSession {
  return (session) => ({
    call(name, args) {
      if (name !== START_SESSION_TOOL.name) {
        return Promise.reject(new Error(`no chat tool "${name}"`));
      }
      return startSession(deps, session, args);
    },
    end: () => undefined,
  });
}
