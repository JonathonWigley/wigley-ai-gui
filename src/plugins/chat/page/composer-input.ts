import type { ChatSessionState } from '../contract';
import type { ChatCommandName } from '../ids';
import type {
  ComposerControlInput,
  ComposerInput,
  ModelEffortInput,
} from '../layouts/layout';
import { valueLabel } from './chat-state';
import { controlCommand } from './control-commands';

// The composer's input for a Chat tab: a turn or a compaction is in progress
// while the process runs and is not idle, or runs a compaction, and the chips
// are enabled only while it runs.
export function composerInputOf(tab: {
  name: string;
  state: Pick<
    ChatSessionState,
    | 'running'
    | 'activity'
    | 'controls'
    | 'repo'
    | 'branch'
    | 'compaction'
    | 'chatOnly'
  >;
  isBoxFocused: boolean;
}): ComposerInput {
  const { running, activity, compaction } = tab.state;
  const controls = tab.state.controls.map((control) => ({
    id: control.id,
    label: control.label,
    value: valueLabel(control),
    enabled: running,
    role: control.role ?? null,
  }));
  const { modelEffort, others } = pairModelAndEffort(controls);
  return {
    session: tab.name,
    repo: tab.state.repo,
    branch: tab.state.branch,
    isBoxFocused: tab.isBoxFocused,
    running,
    working: running && (activity !== 'idle' || compaction !== null),
    modelEffort,
    controls: others,
    chatOnly: tab.state.chatOnly,
  };
}

// The pair as one line of text: `<model> · <effort>`, or the model alone with no
// effort control.
export function modelEffortText({ model, effort }: ModelEffortInput): string {
  return effort === null ? model.value : `${model.value} · ${effort.value}`;
}

// The controls the model and effort pick keys reach, as one pair, and every
// other control in order; with no model control there is no pair, and an
// effort control stays with the others.
function pairModelAndEffort(controls: readonly ComposerControlInput[]): {
  modelEffort: ModelEffortInput | null;
  others: ComposerControlInput[];
} {
  const model = controls.find(
    (control) => controlCommand(control.role) === 'pickModel',
  );
  if (model === undefined) {
    return { modelEffort: null, others: [...controls] };
  }
  const effort =
    controls.find((control) => controlCommand(control.role) === 'pickEffort') ??
    null;
  return {
    modelEffort: { model, effort },
    others: controls.filter(
      (control) => control !== model && control !== effort,
    ),
  };
}

// Per control, the pick command whose keys its chip holds: the command its
// role opens, or null when an earlier chip already holds that command's keys.
export function chipKeyCommands(
  controls: readonly { role: string | null }[],
): (ChatCommandName | null)[] {
  const held = new Set<ChatCommandName>();
  return controls.map((control) => {
    const command = controlCommand(control.role);
    if (held.has(command)) {
      return null;
    }
    held.add(command);
    return command;
  });
}
